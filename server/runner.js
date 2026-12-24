import { db } from './db.js'
import { config } from './config.js'
import { decryptSecret } from './crypto.js'
import { SERVERS, fetchLiveServers } from './data/servers.js'
import { BotSession } from '../worker/bot-session.js'
import { GOLD_CAP, buildRequirements, decideDropAction, evaluateCondition, extractScriptItemNames } from '../worker/condition-engine.js'
import { emitBotEvent } from './events.js'
import { notifyEvent } from './notifier.js'

const MAX_LOG_RETENTION = 500
const activeTimers = new Map()
const liveSessions = new Map()

function formatTimeStamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function appendLog(runId, text, botId = null) {
  const last = db.prepare('SELECT COALESCE(MAX(seq), 0) AS max_seq FROM bot_logs WHERE run_id = ?').get(runId)
  const seq = (last?.max_seq || 0) + 1
  const time = formatTimeStamp()
  db.prepare('INSERT INTO bot_logs (run_id, seq, text, time) VALUES (?, ?, ?, ?)').run(runId, seq, text, time)

  if (seq > MAX_LOG_RETENTION && seq % 25 === 0) {
    db.prepare('DELETE FROM bot_logs WHERE run_id = ? AND seq <= ?').run(runId, seq - MAX_LOG_RETENTION)
  }
  const line = { seq, text, time }
  if (botId) {
    emitBotEvent(botId, 'log', { run_id: runId, line })
  }
  return line
}

function parseJsonSafe(raw, fallback) {
  try {
    return JSON.parse(raw)
  } catch {
    return fallback
  }
}

export function getLatestRun(botId) {
  const row = db
    .prepare('SELECT * FROM bot_runs WHERE bot_id = ? ORDER BY id DESC LIMIT 1')
    .get(botId)
  if (!row) return null
  return {
    id: row.id,
    bot_id: row.bot_id,
    script_name: row.script_name,
    aqw_user: row.aqw_user,
    server: row.server,
    state: row.state,
    stop_reason: row.stop_reason,
    error: row.error,
    started_at: row.started_at,
    finished_at: row.finished_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
    summary: parseJsonSafe(row.summary_json, {}),
  }
}

export function buildBotPayload(botRow) {
  if (!botRow) return null
  const script = botRow.script_id
    ? db.prepare('SELECT id, name, command_count FROM scripts WHERE id = ?').get(botRow.script_id)
    : null
  const character = botRow.character_id
    ? db.prepare('SELECT id, username, gold, acs, bag_slots, bank_slots, bank_json, inventory_json FROM characters WHERE id = ?').get(botRow.character_id)
    : null
  const bankItems = character ? parseJsonSafe(character.bank_json, []) : []
  const invItems = character ? parseJsonSafe(character.inventory_json, []) : []
  const latestRun = getLatestRun(botRow.id)
  const runningSeconds =
    botRow.status === 'running' && latestRun?.started_at
      ? Math.max(0, Math.floor((Date.now() - Date.parse(latestRun.started_at)) / 1000))
      : latestRun?.summary?.duration_seconds || 0

  return {
    id: botRow.id,
    user_id: botRow.user_id,
    label: botRow.label,
    status: botRow.status,
    server: botRow.server,
    script_id: botRow.script_id,
    script_name: script?.name || latestRun?.script_name || '-',
    character_id: botRow.character_id,
    aqw_user: character?.username || latestRun?.aqw_user || '-',
    auto_reconnect: Boolean(botRow.auto_reconnect),
    loop_script: Boolean(botRow.loop_script),
    allow_sell: Boolean(botRow.allow_sell),
    selected_class: botRow.selected_class || '',
    combat_mode: botRow.combat_mode || 'auto',
    auto_enhance: Boolean(botRow.auto_enhance),
    enhance_type: botRow.enhance_type || 'auto',
    stop_item: botRow.stop_item || '',
    stop_qty: Number(botRow.stop_qty || 1),
    drop_mode: botRow.drop_mode === 'whitelist' ? 'whitelist' : 'all',
    drop_whitelist: botRow.drop_whitelist || '',
    drop_blacklist: botRow.drop_blacklist || '',
    auto_bank_ac: Boolean(botRow.auto_bank_ac),
    watchdog_timeout_sec: Number(botRow.watchdog_timeout_sec || 180),
    auto_server_hop: botRow.auto_server_hop !== undefined ? Boolean(botRow.auto_server_hop) : true,
    gold: Number(character?.gold || 0),
    gold_cap: GOLD_CAP,
    acs: Number(character?.acs || 0),
    bag_count: invItems.length,
    bag_slots: Number(character?.bag_slots || 60),
    bank_count: bankItems.length,
    bank_slots: Number(character?.bank_slots || 100),
    uptime_seconds: runningSeconds,
    engine_mode: config.engineMode,
    created_at: botRow.created_at,
    updated_at: botRow.updated_at,
    latest_run: latestRun,
  }
}

async function notifyExternalWorker(action, payload) {
  if (config.engineMode !== 'external' || !config.externalWorkerUrl) return null
  const res = await fetch(`${config.externalWorkerUrl.replace(/\/$/, '')}/${action}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(config.externalWorkerToken ? { Authorization: `Bearer ${config.externalWorkerToken}` } : {}),
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(5000),
  })
  if (!res.ok) {
    throw new Error(`External worker error (${res.status})`)
  }
  return res.json().catch(() => null)
}

function createInitialSummary(runId, commands, character, scriptName = '', botRow = null) {
  const inventory = character ? parseJsonSafe(character.inventory_json, []) : []
  const bank = character ? parseJsonSafe(character.bank_json, []) : []
  const tempInventory = character ? parseJsonSafe(character.temp_inventory_json, []) : []
  const reputation = character ? parseJsonSafe(character.reputation_json, []) : []
  const classes = inventory
    .filter((i) => i.type === 'Class')
    .map((i) => ({ name: i.name, equipped: Boolean(i.equipped) }))

  const requirements = buildRequirements(commands, scriptName, {
    inventory,
    bank,
    tempInventory,
    reputation,
    gold: character?.gold || 0,
    stopItem: botRow?.stop_item || '',
    stopQty: botRow?.stop_qty || 1,
  })

  return {
    id: `run-${runId}`,
    state: 'running',
    stage: commands[0]?.label || 'Mempersiapkan koneksi',
    step: 1,
    steps: Math.max(1, commands.length),
    loop: true,
    gold: 0,
    exp: 0,
    kills: 0,
    deaths: 0,
    quests_completed: 0,
    duration_seconds: 0,
    reconnects: 0,
    script_restarts: 0,
    stuck_restarts: 0,
    server_hops: 0,
    skipped_steps: 0,
    drops_accepted: 0,
    drops_rejected: 0,
    bag_slots: Number(character?.bag_slots || 60),
    bank_slots: Number(character?.bank_slots || 100),
    bank_count: bank.length,
    gold_cap: GOLD_CAP,
    active_server: botRow?.server || 'Artix',
    requirements,
    classes,
    items: [],
    reputation: [],
    target: null,
    items_count: inventory.length,
    reputation_count: reputation.length,
  }
}

function runSimulationTick(botId, runId) {
  const bot = db.prepare('SELECT * FROM bots WHERE id = ?').get(botId)
  const run = db.prepare('SELECT * FROM bot_runs WHERE id = ?').get(runId)
  if (!bot || !run || bot.status !== 'running' || run.state !== 'running') {
    stopTimer(botId)
    return
  }

  const script = bot.script_id
    ? db.prepare('SELECT commands_json, name FROM scripts WHERE id = ?').get(bot.script_id)
    : null
  const character = bot.character_id
    ? db.prepare('SELECT * FROM characters WHERE id = ?').get(bot.character_id)
    : null
  const commands = script ? parseJsonSafe(script.commands_json, []) : []
  const totalSteps = Math.max(1, commands.length)
  const summary = parseJsonSafe(run.summary_json, {})
  const invList = character ? parseJsonSafe(character.inventory_json, []) : []
  const bankList = character ? parseJsonSafe(character.bank_json, []) : []
  const repList = character ? parseJsonSafe(character.reputation_json, []) : []
  const tempList = character ? parseJsonSafe(character.temp_inventory_json, []) : []
  const condState = {
    inventory: invList,
    bank: bankList,
    tempInventory: tempList,
    reputation: repList,
    gold: character?.gold || summary.gold || 0,
    stopItem: bot.stop_item || '',
    stopQty: bot.stop_qty || 1,
  }

  const currentIdx = Math.max(0, (summary.step || 1) - 1) % totalSteps
  const cmd = commands[currentIdx] || { type: 'kill', target: '*', label: 'Farm monster' }
  let nextStep = currentIdx + 1 >= totalSteps ? 1 : currentIdx + 2
  let nextCmd = commands[nextStep - 1] || cmd

  summary.duration_seconds = Math.max(
    0,
    Math.floor((Date.now() - Date.parse(run.started_at)) / 1000),
  )

  let goldDelta = 0
  let expDelta = 0
  let logLine = `[step ${currentIdx + 1}/${totalSteps}] ${cmd.label}`

  if (['if_item', 'if_bank', 'if_rep', 'if_gold', 'if_class', 'if_map'].includes(cmd.type)) {
    const ev = evaluateCondition(cmd, condState)
    if (ev.matched) {
      summary.skipped_steps = (summary.skipped_steps || 0) + 1
      const skip = Math.max(1, Number(cmd.skip || 1))
      nextStep = ((currentIdx + skip + 1) % totalSteps) + 1
      nextCmd = commands[nextStep - 1] || cmd
      logLine = `[cond] TRUE (${ev.label}) → skip ${skip} step`
    } else {
      logLine = `[cond] FALSE (${ev.label}) → lanjut`
    }
  } else if (cmd.type === 'require') {
    logLine = `[req] cek ${cmd.label}`
  } else if (cmd.type === 'bank_load') {
    logLine = `[bank] loaded ${bankList.length} item dari Bank`
  } else if (cmd.type === 'join') {
    logLine = `%xt%zm%cmd%1%tfer%${run.aqw_user}%${cmd.map}%`
  } else if (cmd.type === 'move') {
    logLine = `%xt%zm%moveToCell%1%${cmd.cell}%${cmd.pad}%`
  } else if (cmd.type === 'quest_accept') {
    logLine = `[quest] Accepting quest #${cmd.quest_id} (%xt%zm%acceptQuest%1%${cmd.quest_id}%)`
  } else if (cmd.type === 'quest_complete') {
    summary.quests_completed = (summary.quests_completed || 0) + 1
    goldDelta = 1250 + Math.floor(Math.random() * 800)
    expDelta = 2400 + Math.floor(Math.random() * 1400)
    logLine = `[quest] Turn-in #${cmd.quest_id} selesai (+${goldDelta} gold, +${expDelta} exp)`
    recordSessionRep(summary, 'Chaos', 250 + Math.floor(Math.random() * 150))
  } else if (cmd.type === 'kill' || cmd.type === 'kill_for') {
    const killsNow = 1 + Math.floor(Math.random() * 2)
    summary.kills = (summary.kills || 0) + killsNow
    goldDelta = 420 * killsNow + Math.floor(Math.random() * 250)
    expDelta = 960 * killsNow + Math.floor(Math.random() * 520)
    summary.target = {
      id: '1',
      name: cmd.target && cmd.target !== '*' ? cmd.target : 'Frost Spirit',
      cell: 'r3c',
      hp: Math.floor(Math.random() * 900) + 150,
      hp_max: 1400,
    }
    logLine = `[combat] Kalahin ${killsNow}x ${cmd.target || 'monster'} (+${goldDelta} gold, +${expDelta} exp)`
    if (cmd.item) {
      const hitQty = recordSessionDrop(summary, cmd.item, 1)
      if (bot.stop_item && cmd.item.toLowerCase() === bot.stop_item.toLowerCase() && hitQty >= Number(bot.stop_qty || 1)) {
        summary.gold = (summary.gold || 0) + goldDelta
        summary.exp = (summary.exp || 0) + expDelta
        appendLog(runId, `[stop-cond] Target tercapai: ${cmd.item} (${hitQty}/${bot.stop_qty})`)
        stopBot(botId, `Target item tercapai: ${cmd.item} (${hitQty}x)`)
        return
      }
    }
  } else if (cmd.type === 'skill') {
    logLine = `%xt%zm%gar%1%0%a${cmd.index || 1}>m:1%wvz%`
  } else if (cmd.type === 'get_drop') {
    const decision = decideDropAction(cmd.item, {
      dropMode: bot.drop_mode,
      whitelist: bot.drop_whitelist,
      blacklist: bot.drop_blacklist,
      scriptNeededItems: extractScriptItemNames(commands),
      stopItem: bot.stop_item,
    })
    if (decision.action === 'reject') {
      summary.drops_rejected = (summary.drops_rejected || 0) + 1
      logLine = `[drop] tolak (${decision.reason}): ${cmd.item}`
    } else {
      summary.drops_accepted = (summary.drops_accepted || 0) + 1
      logLine = `[drop] mengambil item (${decision.reason}): ${cmd.item}`
      incrementDropIfExists(bot.character_id, cmd.item)
      const hitQty = recordSessionDrop(summary, cmd.item, 1)
      if (bot.stop_item && cmd.item.toLowerCase() === bot.stop_item.toLowerCase() && hitQty >= Number(bot.stop_qty || 1)) {
        appendLog(runId, `[stop-cond] Target tercapai: ${cmd.item} (${hitQty}/${bot.stop_qty})`, botId)
        stopBot(botId, `Target item tercapai: ${cmd.item} (${hitQty}x)`)
        return
      }
    }
  } else if (cmd.type === 'delay') {
    logLine = `[wait] Delay ${cmd.ms || 500}ms selesai`
  } else if (cmd.type === 'goto' || cmd.type === 'label') {
    if (nextStep === 1) summary.script_restarts = (summary.script_restarts || 0) + 1
    logLine = `[flow] ${cmd.label}`
  }

  summary.gold = (summary.gold || 0) + goldDelta
  summary.exp = (summary.exp || 0) + expDelta
  summary.step = nextStep
  summary.steps = totalSteps
  summary.stage = nextCmd?.label || cmd.label
  summary.loop = Boolean(bot.loop_script)
  summary.requirements = buildRequirements(commands, script?.name || '', condState)
  summary.bank_count = bankList.length
  summary.bag_slots = Number(character?.bag_slots || 60)
  summary.bank_slots = Number(character?.bank_slots || 100)

  if (nextStep === 1 && !bot.loop_script) {
    stopBot(botId, 'Script selesai (mode non-loop)')
    return
  }

  const now = new Date().toISOString()
  db.prepare('UPDATE bot_runs SET summary_json = ?, updated_at = ? WHERE id = ?').run(
    JSON.stringify(summary),
    now,
    runId,
  )

  if (goldDelta > 0 && bot.character_id) {
    db.prepare('UPDATE characters SET gold = gold + ?, updated_at = ? WHERE id = ?').run(
      goldDelta,
      now,
      bot.character_id,
    )
  }

  appendLog(runId, logLine, botId)
  emitBotEvent(botId, 'summary', { bot_id: botId, run_id: runId, summary, status: 'running' })
}

function recordSessionDrop(summary, name, qty = 1) {
  if (!name || name === '*') return 0
  if (!Array.isArray(summary.items)) summary.items = []
  let entry = summary.items.find((i) => i.name.toLowerCase() === name.toLowerCase())
  if (!entry) {
    entry = { item_id: name, name, quantity: 0 }
    summary.items.push(entry)
  }
  entry.quantity += qty
  return entry.quantity
}

function recordSessionRep(summary, factionName, gained) {
  if (!Array.isArray(summary.reputation)) summary.reputation = []
  let entry = summary.reputation.find((r) => r.name.toLowerCase() === factionName.toLowerCase())
  if (!entry) {
    entry = { name: factionName, rank: 10, total: 302500, gained: 0 }
    summary.reputation.push(entry)
  }
  entry.gained += gained
}

function incrementDropIfExists(characterId, itemName) {
  if (!characterId || !itemName || itemName === '*') return
  const row = db.prepare('SELECT inventory_json FROM characters WHERE id = ?').get(characterId)
  if (!row) return
  const items = parseJsonSafe(row.inventory_json, [])
  const hit = items.find((i) => i.name.toLowerCase() === itemName.toLowerCase())
  if (hit && hit.quantity < hit.max_stack) {
    hit.quantity += 1
    db.prepare('UPDATE characters SET inventory_json = ?, updated_at = ? WHERE id = ?').run(
      JSON.stringify(items),
      new Date().toISOString(),
      characterId,
    )
  }
}

function startTimer(botId, runId) {
  stopTimer(botId)
  const timer = setInterval(() => {
    try {
      runSimulationTick(botId, runId)
    } catch (err) {
      console.error(`[runner] tick error for bot ${botId}:`, err)
    }
  }, 2500)
  timer.unref?.()
  activeTimers.set(botId, timer)
}

function stopTimer(botId) {
  const existing = activeTimers.get(botId)
  if (existing) {
    clearInterval(existing)
    activeTimers.delete(botId)
  }
}

export async function startBot(botId, options = {}) {
  const bot = db.prepare('SELECT * FROM bots WHERE id = ?').get(botId)
  if (!bot) throw new Error('Bot tidak ditemukan.')

  const now = new Date().toISOString()
  const serverName = options.server || bot.server || 'Artix'
  const scriptId = options.script_id !== undefined ? options.script_id : bot.script_id
  const characterId = options.character_id !== undefined ? options.character_id : bot.character_id
  const script = scriptId ? db.prepare('SELECT * FROM scripts WHERE id = ?').get(scriptId) : null
  const character = characterId ? db.prepare('SELECT * FROM characters WHERE id = ?').get(characterId) : null
  const autoReconnect = options.auto_reconnect !== undefined ? (options.auto_reconnect ? 1 : 0) : bot.auto_reconnect
  const forceLoopCategory = script?.category === 'Reputation' || script?.category === 'Class'
  const loopScript = forceLoopCategory
    ? 1
    : (options.loop_script !== undefined ? (options.loop_script ? 1 : 0) : bot.loop_script)
  const allowSell = options.allow_sell !== undefined ? (options.allow_sell ? 1 : 0) : bot.allow_sell
  const selectedClass = options.selected_class !== undefined ? String(options.selected_class || '') : (bot.selected_class || '')
  const combatMode = ['auto', 'farm', 'boss'].includes(options.combat_mode) ? options.combat_mode : (bot.combat_mode || 'auto')
  const autoEnhance = options.auto_enhance !== undefined ? (options.auto_enhance ? 1 : 0) : (bot.auto_enhance || 0)
  const enhanceType = options.enhance_type !== undefined ? String(options.enhance_type || 'auto') : (bot.enhance_type || 'auto')
  const stopItem = options.stop_item !== undefined ? String(options.stop_item || '').trim() : (bot.stop_item || '')
  const stopQty = options.stop_qty !== undefined ? Math.max(1, Number(options.stop_qty) || 1) : Number(bot.stop_qty || 1)
  const dropMode = options.drop_mode === 'whitelist' ? 'whitelist' : (options.drop_mode === 'all' ? 'all' : (bot.drop_mode || 'all'))
  const dropWhitelist = options.drop_whitelist !== undefined ? String(options.drop_whitelist || '') : (bot.drop_whitelist || '')
  const dropBlacklist = options.drop_blacklist !== undefined ? String(options.drop_blacklist || '') : (bot.drop_blacklist || '')
  const autoBankAc = options.auto_bank_ac !== undefined ? (options.auto_bank_ac ? 1 : 0) : (bot.auto_bank_ac || 0)
  const watchdogTimeoutSec = options.watchdog_timeout_sec !== undefined ? Math.max(30, Number(options.watchdog_timeout_sec) || 180) : Number(bot.watchdog_timeout_sec || 180)
  const autoServerHop = options.auto_server_hop !== undefined ? (options.auto_server_hop ? 1 : 0) : (bot.auto_server_hop !== undefined ? bot.auto_server_hop : 1)
  const commands = Array.isArray(options.inline_commands) && options.inline_commands.length > 0
    ? options.inline_commands
    : (script ? parseJsonSafe(script.commands_json, []) : [])
  const scriptName = options.inline_script_name || script?.name || 'No Script'
  const { servers: liveServers } = await fetchLiveServers(false)
  const serverPool = liveServers.length > 0 ? liveServers : SERVERS
  const serverObj = serverPool.find((s) => s.name === serverName) || serverPool[0]

  // Stop any previous in-process session BEFORE inserting the new bot_runs row
  const prevLive = liveSessions.get(botId)
  if (prevLive) {
    liveSessions.delete(botId)
    await prevLive.stop('Restarted').catch(() => {})
  }

  db.prepare(`
    UPDATE bots
    SET status = 'running', server = ?, script_id = ?, character_id = ?, auto_reconnect = ?, loop_script = ?,
        allow_sell = ?, selected_class = ?, combat_mode = ?, auto_enhance = ?, enhance_type = ?, stop_item = ?, stop_qty = ?,
        drop_mode = ?, drop_whitelist = ?, drop_blacklist = ?, auto_bank_ac = ?, watchdog_timeout_sec = ?, auto_server_hop = ?, updated_at = ?
    WHERE id = ?
  `).run(
    serverObj.name, scriptId || null, characterId || null, autoReconnect, loopScript, allowSell, selectedClass,
    combatMode, autoEnhance, enhanceType, stopItem, stopQty, dropMode, dropWhitelist, dropBlacklist,
    autoBankAc, watchdogTimeoutSec, autoServerHop, now, botId,
  )

  // Close any stale running run
  db.prepare(`
    UPDATE bot_runs SET state = 'stopped', stop_reason = 'Restarted', finished_at = ?, updated_at = ?
    WHERE bot_id = ? AND state = 'running'
  `).run(now, now, botId)

  const runInfo = db.prepare(`
    INSERT INTO bot_runs (bot_id, script_name, aqw_user, server, state, summary_json, started_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'running', '{}', ?, ?, ?)
  `).run(
    botId,
    scriptName,
    character?.username || 'LocalAccount',
    serverObj.name,
    now,
    now,
    now,
  )
  const runId = Number(runInfo.lastInsertRowid)
  const updatedBotRow = db.prepare('SELECT * FROM bots WHERE id = ?').get(botId)
  const summary = createInitialSummary(runId, commands, character, scriptName, updatedBotRow)
  summary.loop = Boolean(loopScript)

  db.prepare('UPDATE bot_runs SET summary_json = ? WHERE id = ?').run(JSON.stringify(summary), runId)

  appendLog(runId, `[engine] mode=${config.engineMode} | script="${scriptName}" (${commands.length} steps)`, botId)
  if (selectedClass) appendLog(runId, `[class] target class: ${selectedClass}`, botId)
  appendLog(runId, `[combat] mode rotasi skill: ${combatMode} | drop=${dropMode}${autoBankAc ? ' | auto-bank AC' : ''}`, botId)
  if (autoEnhance) appendLog(runId, `[enhance] auto-enhance aktif (tipe=${enhanceType})`, botId)
  if (stopItem) appendLog(runId, `[stop-cond] stop setelah dapat ${stopItem} ×${stopQty}`, botId)
  if (allowSell) appendLog(runId, `[warn] izin jual item (CmdSell) aktif`, botId)
  if (config.engineMode === 'simulator') {
    appendLog(runId, `[net] connecting ${serverObj.name} (${serverObj.host}:${serverObj.port})...`, botId)
    appendLog(runId, `[auth] session initialized for ${character?.username || 'LocalAccount'}`, botId)
    appendLog(runId, `%xt%zm%getQuests%1%2857%4849%`, botId)
  }

  if (config.engineMode === 'external' || config.engineMode === 'live') {
    const password = options.direct_password || (character?.password_enc ? decryptSecret(character.password_enc) : '')
    const username = options.direct_username || character?.username || ''
    if (!username || !password || password === 'placeholder-not-real') {
      await stopBot(botId, 'Username dan password AQW wajib diisi')
      throw new Error('Isi Username & Password AQW dulu di form Login Akun AQW.')
    }

    const jobPayload = {
      bot_id: botId,
      run_id: runId,
      server: serverObj,
      script_name: scriptName,
      script_category: script?.category || '',
      commands,
      username,
      password,
      loop_script: Boolean(loopScript),
      auto_reconnect: Boolean(autoReconnect),
      allow_sell: Boolean(allowSell),
      selected_class: selectedClass,
      combat_mode: combatMode,
      auto_enhance: Boolean(autoEnhance),
      enhance_type: enhanceType,
      stop_item: stopItem,
      stop_qty: stopQty,
      drop_mode: dropMode,
      drop_whitelist: dropWhitelist,
      drop_blacklist: dropBlacklist,
      auto_bank_ac: Boolean(autoBankAc),
      watchdog_timeout_sec: watchdogTimeoutSec,
      auto_server_hop: Boolean(autoServerHop),
      available_servers: serverPool,
    }

    if (config.engineMode === 'live') {
      const session = new BotSession(jobPayload, {
        panelUrl: `http://${config.host}:${config.port}`,
        workerToken: config.externalWorkerToken,
        aqwLoginUrl: config.aqwLoginUrl,
      })
      liveSessions.set(botId, session)
      session.start()
    } else {
      try {
        await notifyExternalWorker('start', jobPayload)
      } catch (err) {
        await stopBot(botId, err.message)
        throw err
      }
    }
  } else {
    startTimer(botId, runId)
  }

  const payload = buildBotPayload(db.prepare('SELECT * FROM bots WHERE id = ?').get(botId))
  emitBotEvent(botId, 'status', { bot: payload })
  return payload
}

export async function stopBot(botId, reason = 'Dihentikan oleh operator') {
  const bot = db.prepare('SELECT * FROM bots WHERE id = ?').get(botId)
  if (!bot) throw new Error('Bot tidak ditemukan.')

  stopTimer(botId)
  const now = new Date().toISOString()

  const activeRun = db
    .prepare("SELECT * FROM bot_runs WHERE bot_id = ? AND state = 'running' ORDER BY id DESC LIMIT 1")
    .get(botId)

  if (activeRun) {
    const summary = parseJsonSafe(activeRun.summary_json, {})
    summary.state = 'stopped'
    summary.duration_seconds = Math.max(
      0,
      Math.floor((Date.now() - Date.parse(activeRun.started_at)) / 1000),
    )
    db.prepare(`
      UPDATE bot_runs
      SET state = 'stopped', stop_reason = ?, summary_json = ?, finished_at = ?, updated_at = ?
      WHERE id = ?
    `).run(reason, JSON.stringify(summary), now, now, activeRun.id)
    appendLog(activeRun.id, `[engine] bot stopped: ${reason}`, botId)
  }

  db.prepare("UPDATE bots SET status = 'stopped', updated_at = ? WHERE id = ?").run(now, botId)

  const liveSession = liveSessions.get(botId)
  if (liveSession) {
    liveSessions.delete(botId)
    await liveSession.stop(reason).catch(() => {})
  }

  if (config.engineMode === 'external') {
    await notifyExternalWorker('stop', { bot_id: botId, reason }).catch(() => {})
  }

  const payload = buildBotPayload(db.prepare('SELECT * FROM bots WHERE id = ?').get(botId))
  emitBotEvent(botId, 'status', { bot: payload })
  if (reason && !['Restarted', 'App shutdown'].includes(reason)) {
    notifyEvent(bot.user_id, 'bot_stopped', {
      botId,
      botLabel: bot.label,
      title: `Bot Berhenti: ${bot.label}`,
      message: reason,
      details: { Script: payload.script_name, Server: payload.server },
    }).catch(() => {})
  }
  return payload
}

export function resumeRunningBotsOnBoot() {
  if (config.engineMode === 'external') return
  const runningBots = db.prepare("SELECT * FROM bots WHERE status = 'running'").all()
  if (config.engineMode === 'live') {
    const now = new Date().toISOString()
    for (const bot of runningBots) {
      db.prepare("UPDATE bots SET status = 'stopped', updated_at = ? WHERE id = ?").run(now, bot.id)
      db.prepare(
        "UPDATE bot_runs SET state = 'stopped', stop_reason = 'App restarted — isi password untuk mulai lagi', finished_at = ?, updated_at = ? WHERE bot_id = ? AND state = 'running'",
      ).run(now, now, bot.id)
    }
    return
  }
  for (const bot of runningBots) {
    const activeRun = db
      .prepare("SELECT * FROM bot_runs WHERE bot_id = ? AND state = 'running' ORDER BY id DESC LIMIT 1")
      .get(bot.id)
    if (activeRun) {
      startTimer(bot.id, activeRun.id)
    } else {
      startBot(bot.id).catch((err) => console.error('[runner] failed to boot bot:', bot.id, err))
    }
  }
}

export async function requestExternalInventoryRefresh(botId) {
  const liveSession = liveSessions.get(botId)
  if (liveSession) {
    return liveSession.refreshInventory()
  }
  if (config.engineMode !== 'external' || !config.externalWorkerUrl) return false
  await notifyExternalWorker('refresh-inventory', { bot_id: botId })
  return true
}

export async function performBotBankAction(botId, action, payload = {}) {
  const bot = db.prepare('SELECT * FROM bots WHERE id = ?').get(botId)
  if (!bot) throw new Error('Bot tidak ditemukan.')
  const liveSession = liveSessions.get(botId)

  if (liveSession) {
    if (action === 'load_bank') return { ok: liveSession.requestBankLoad(), live: true }
    if (action === 'to_bank') return { ok: liveSession.moveItemToBank(payload.item_id, payload.char_item_id), live: true }
    if (action === 'to_inv') return { ok: liveSession.moveItemToInventory(payload.item_id, payload.char_item_id), live: true }
    if (action === 'auto_bank_ac') {
      const moved = await liveSession.autoBankAcItems()
      return { ok: true, moved, live: true }
    }
    throw new Error(`Aksi bank tidak dikenal: ${action}`)
  }

  // When stopped / simulator mode, persist direct DB bank move for convenience & testing
  if (!bot.character_id) throw new Error('Bot belum terhubung ke karakter AQW.')
  const ch = db.prepare('SELECT * FROM characters WHERE id = ?').get(bot.character_id)
  if (!ch) throw new Error('Karakter tidak ditemukan.')
  const inv = parseJsonSafe(ch.inventory_json, [])
  const bank = parseJsonSafe(ch.bank_json, [])
  const now = new Date().toISOString()

  if (action === 'load_bank') {
    return { ok: true, live: false, message: 'Menampilkan cache Bank lokal (nyalakan bot untuk sync live dari server AQW).' }
  }
  if (action === 'to_bank') {
    const idx = inv.findIndex((i) => String(i.char_item_id) === String(payload.char_item_id) || String(i.item_id) === String(payload.item_id))
    if (idx === -1) throw new Error('Item tidak ditemukan di inventory.')
    const [moved] = inv.splice(idx, 1)
    if (moved.equipped) throw new Error('Item sedang dipakai (equipped), lepas dulu sebelum masuk Bank.')
    bank.push({ ...moved, equipped: false })
    db.prepare('UPDATE characters SET inventory_json = ?, bank_json = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(inv), JSON.stringify(bank), now, ch.id)
    emitBotEvent(botId, 'inventory', { character_id: ch.id })
    return { ok: true, live: false, moved: moved.name }
  }
  if (action === 'to_inv') {
    const idx = bank.findIndex((i) => String(i.char_item_id) === String(payload.char_item_id) || String(i.item_id) === String(payload.item_id))
    if (idx === -1) throw new Error('Item tidak ditemukan di Bank.')
    const [moved] = bank.splice(idx, 1)
    inv.push({ ...moved, equipped: false })
    db.prepare('UPDATE characters SET inventory_json = ?, bank_json = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(inv), JSON.stringify(bank), now, ch.id)
    emitBotEvent(botId, 'inventory', { character_id: ch.id })
    return { ok: true, live: false, moved: moved.name }
  }
  if (action === 'auto_bank_ac') {
    const script = bot.script_id ? db.prepare('SELECT commands_json FROM scripts WHERE id = ?').get(bot.script_id) : null
    const scriptItems = script ? extractScriptItemNames(parseJsonSafe(script.commands_json, [])) : new Set()
    const keepInv = []
    let moved = 0
    for (const item of inv) {
      const nl = String(item.name || '').toLowerCase()
      const needed = scriptItems.has(nl) || (bot.stop_item && nl.includes(bot.stop_item.toLowerCase()))
      if (item.ac && !item.equipped && item.type !== 'Class' && !needed) {
        bank.push({ ...item, equipped: false })
        moved += 1
      } else {
        keepInv.push(item)
      }
    }
    db.prepare('UPDATE characters SET inventory_json = ?, bank_json = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(keepInv), JSON.stringify(bank), now, ch.id)
    emitBotEvent(botId, 'inventory', { character_id: ch.id })
    return { ok: true, live: false, moved }
  }

  throw new Error(`Aksi bank tidak dikenal: ${action}`)
}

export function shutdownAllTimers() {
  for (const timer of activeTimers.values()) {
    clearInterval(timer)
  }
  activeTimers.clear()
  for (const s of liveSessions.values()) {
    s.stop('App shutdown').catch(() => {})
  }
  liveSessions.clear()
}
