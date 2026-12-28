import { db, withTransaction } from './db.js'
import { config } from './config.js'
import { decryptSecret } from './crypto.js'
import { SERVERS, fetchLiveServers } from './data/servers.js'
import { BotSession } from '../worker/bot-session.js'
import { GOLD_CAP, buildRequirements, decideDropAction, evaluateCondition, extractScriptItemNames, normalizeClassProgress, pickActiveClass } from '../worker/condition-engine.js'
import { emitBotEvent } from './events.js'
import { notifyEvent } from './notifier.js'

const MAX_LOG_RETENTION = 500
const activeTimers = new Map()
const liveSessions = new Map()
const operations = new Map()
let shuttingDown = false
let externalStatusTimer = null
let externalStatusCheck = null

export class BotOperationError extends Error {
  constructor(message, status = 409, code = undefined) {
    super(message)
    this.status = status
    this.code = code
  }
}

export function withBotOperation(botId, action) {
  const previous = operations.get(botId) || Promise.resolve()
  const result = previous.catch(() => {}).then(action)
  operations.set(botId, result)
  return result.finally(() => {
    if (operations.get(botId) === result) operations.delete(botId)
  })
}

export function ownedBotReference(table, id, userId) {
  if (id === null || id === undefined || id === '') return null
  if (typeof id !== 'number' && typeof id !== 'string') throw new BotOperationError('Referensi tidak valid.', 400)
  const numeric = Number(id)
  const message = table === 'scripts' ? 'Script tidak ditemukan.' : 'Akun karakter tidak ditemukan.'
  if (!Number.isSafeInteger(numeric) || numeric < 1) throw new BotOperationError(message, 400)
  const sql = table === 'scripts'
    ? 'SELECT * FROM scripts WHERE id = ? AND user_id = ?'
    : 'SELECT * FROM characters WHERE id = ? AND user_id = ?'
  const row = db.prepare(sql).get(numeric, userId)
  if (!row) throw new BotOperationError(message, 400)
  return row
}

export function acknowledgeWorkerTermination(botId, runId) {
  if (liveSessions.get(botId)?.runId === runId) liveSessions.delete(botId)
}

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
    ? db.prepare('SELECT id, name, command_count FROM scripts WHERE id = ? AND user_id = ?').get(botRow.script_id, botRow.user_id)
    : null
  const character = botRow.character_id
    ? db.prepare('SELECT id, username, gold, acs, level, exp, exp_to_level, bag_slots, bank_slots, bank_json, inventory_json FROM characters WHERE id = ? AND user_id = ?').get(botRow.character_id, botRow.user_id)
    : null
  const bankItems = character ? parseJsonSafe(character.bank_json, []) : []
  const invItems = character ? parseJsonSafe(character.inventory_json, []) : []
  const latestRun = getLatestRun(botRow.id)
  const fallbackActiveClass = pickActiveClass(invItems, botRow.selected_class || '')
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
    script_id: script?.id || null,
    script_name: script?.name || latestRun?.script_name || '-',
    character_id: character?.id || null,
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
    player_level: latestRun?.summary?.player_level ?? character?.level ?? null,
    player_exp: latestRun?.summary?.player_exp ?? character?.exp ?? null,
    player_exp_to_level: latestRun?.summary?.player_exp_to_level ?? character?.exp_to_level ?? null,
    active_class: latestRun?.summary?.active_class || fallbackActiveClass,
    uptime_seconds: runningSeconds,
    engine_mode: config.engineMode,
    created_at: botRow.created_at,
    updated_at: botRow.updated_at,
    latest_run: latestRun,
  }
}

async function notifyExternalWorker(action, payload, { method = 'POST', timeout = 15_000 } = {}) {
  if (!config.externalWorkerUrl) throw new BotOperationError('EXTERNAL_WORKER_URL belum diatur.', 503)
  const url = new URL(`${config.externalWorkerUrl.replace(/\/$/, '')}/${action}`)
  if (method === 'GET') url.search = new URLSearchParams(payload).toString()
  let res
  try {
    res = await fetch(url, {
      method,
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        ...(config.externalWorkerToken ? { Authorization: `Bearer ${config.externalWorkerToken}` } : {}),
      },
      ...(method === 'POST' ? { body: JSON.stringify(payload) } : {}),
      signal: AbortSignal.timeout(timeout),
    })
  } catch {
    throw new BotOperationError('Worker eksternal tidak dapat dihubungi.', 502)
  }
  const body = await res.json().catch(() => null)
  const acknowledged = action === 'status'
    ? !body?.error && (typeof body?.active === 'boolean' || Array.isArray(body?.sessions))
    : body?.ok === true
  if (!res.ok || !acknowledged) {
    const status = [400, 404, 409, 422, 503, 504].includes(res.status) ? res.status : 502
    throw new BotOperationError(body?.error || `Worker eksternal gagal mengonfirmasi ${action} (HTTP ${res.status}).`, status)
  }
  return body
}

function createInitialSummary(runId, commands, character, scriptName = '', botRow = null) {
  const inventory = character ? parseJsonSafe(character.inventory_json, []) : []
  const bank = character ? parseJsonSafe(character.bank_json, []) : []
  const tempInventory = character ? parseJsonSafe(character.temp_inventory_json, []) : []
  const reputation = character ? parseJsonSafe(character.reputation_json, []) : []
  const classes = inventory
    .filter((i) => i.type === 'Class' || String(i.slot || '').toLowerCase() === 'ar')
    .map((i) => normalizeClassProgress(i.name, i.quantity || 0, { equipped: i.equipped }))
  const activeClass = pickActiveClass(inventory, botRow?.selected_class || '')
  const isSim = config.engineMode === 'simulator'
  const initLevel = character?.level ?? (isSim ? 85 : null)
  const initExp = character?.exp ?? (isSim ? 412500 : null)
  const initExpToLevel = character?.exp_to_level ?? (isSim ? 625000 : null)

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
    player_level: initLevel,
    player_exp: initExp,
    player_exp_to_level: initExpToLevel,
    active_class: activeClass,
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
    ? db.prepare('SELECT commands_json, name FROM scripts WHERE id = ? AND user_id = ?').get(bot.script_id, bot.user_id)
    : null
  const character = bot.character_id
    ? db.prepare('SELECT * FROM characters WHERE id = ? AND user_id = ?').get(bot.character_id, bot.user_id)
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
  if (expDelta > 0 && summary.player_exp != null && summary.player_exp_to_level != null) {
    let nextExp = Number(summary.player_exp) + expDelta
    let nextLvl = Number(summary.player_level || 85)
    let nextCap = Number(summary.player_exp_to_level)
    while (nextLvl < 100 && nextExp >= nextCap) {
      nextExp -= nextCap
      nextLvl += 1
      nextCap = Math.round(nextCap * 1.15)
    }
    summary.player_level = nextLvl
    summary.player_exp = nextExp
    summary.player_exp_to_level = nextCap
  }
  if (expDelta > 0 && summary.active_class) {
    const cpGain = Math.max(80, Math.round(expDelta * 0.22))
    const prev = summary.active_class
    summary.active_class = normalizeClassProgress(prev.name, Number(prev.cp || 0) + cpGain, {
      equipped: true,
      gained: Number(prev.gained || 0) + cpGain,
    })
  }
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

export function startBot(botId, options = {}) {
  return withBotOperation(botId, () => startBotUnlocked(botId, options))
}

async function startBotUnlocked(botId, options) {
  if (shuttingDown) throw new BotOperationError('Panel sedang dimatikan.', 503)
  const { servers: liveServers } = config.engineMode === 'simulator'
    ? { servers: SERVERS }
    : await fetchLiveServers(false)
  const bot = db.prepare('SELECT * FROM bots WHERE id = ?').get(botId)
  if (!bot) throw new Error('Bot tidak ditemukan.')

  if (options.skipIfRunning && bot.status === 'running') {
    throw new BotOperationError('Bot sudah berjalan.', 409, 'BOT_RUNNING')
  }
  const now = new Date().toISOString()
  const serverName = options.server || bot.server || 'Artix'
  const scriptId = options.script_id !== undefined ? options.script_id : bot.script_id
  const characterId = options.character_id !== undefined ? options.character_id : bot.character_id
  const script = ownedBotReference('scripts', scriptId, bot.user_id)
  const character = ownedBotReference('characters', characterId, bot.user_id)
  const isRemote = config.engineMode !== 'simulator'
  const username = options.direct_username || character?.username || ''
  let password = options.direct_password || ''
  if (isRemote && !password && character?.password_enc) {
    try {
      password = decryptSecret(character.password_enc)
    } catch {
      throw new BotOperationError('Password Vault tidak dapat dibaca. Isi ulang password AQW.', 400)
    }
  }
  if (isRemote && (!username || !password || password === 'placeholder-not-real')) {
    throw new BotOperationError('Isi Username & Password AQW dulu di form Login Akun AQW.', 400)
  }
  if (config.engineMode === 'external' && !config.externalWorkerUrl) {
    throw new BotOperationError('EXTERNAL_WORKER_URL belum diatur.', 503)
  }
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
  const serverPool = liveServers.length > 0 ? liveServers : SERVERS
  const serverObj = serverPool.find((s) => s.name === serverName) || serverPool[0]

  if (bot.status === 'running' || liveSessions.has(botId)) {
    await stopBotUnlocked(botId, 'Restarted')
  }
  if (shuttingDown) throw new BotOperationError('Panel sedang dimatikan.', 503)

  const runId = withTransaction(() => {
    // A reference may have changed while the previous session was stopping.
    if (script) ownedBotReference('scripts', script.id, bot.user_id)
    if (character) {
      const current = ownedBotReference('characters', character.id, bot.user_id)
      if (current.username !== character.username) throw new BotOperationError('Nama karakter berubah. Mulai ulang permintaan.')
    }
    db.prepare(`
      UPDATE bots
      SET status = 'running', server = ?, script_id = ?, character_id = ?, auto_reconnect = ?, loop_script = ?,
          allow_sell = ?, selected_class = ?, combat_mode = ?, auto_enhance = ?, enhance_type = ?, stop_item = ?, stop_qty = ?,
          drop_mode = ?, drop_whitelist = ?, drop_blacklist = ?, auto_bank_ac = ?, watchdog_timeout_sec = ?, auto_server_hop = ?, updated_at = ?
      WHERE id = ?
    `).run(
      serverObj.name, script?.id || null, character?.id || null, autoReconnect, loopScript, allowSell, selectedClass,
      combatMode, autoEnhance, enhanceType, stopItem, stopQty, dropMode, dropWhitelist, dropBlacklist,
      autoBankAc, watchdogTimeoutSec, autoServerHop, now, botId,
    )

    db.prepare(`
      UPDATE bot_runs SET state = 'stopped', stop_reason = 'Restarted', finished_at = ?, updated_at = ?
      WHERE bot_id = ? AND state = 'running'
    `).run(now, now, botId)

    const runInfo = db.prepare(`
      INSERT INTO bot_runs (bot_id, character_id, script_name, aqw_user, server, state, summary_json, started_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'running', '{}', ?, ?, ?)
    `).run(botId, character?.id || null, scriptName, username || 'LocalAccount', serverObj.name, now, now, now)
    const id = Number(runInfo.lastInsertRowid)
    const updatedBotRow = db.prepare('SELECT * FROM bots WHERE id = ?').get(botId)
    const summary = createInitialSummary(id, commands, character, scriptName, updatedBotRow)
    summary.loop = Boolean(loopScript)
    db.prepare('UPDATE bot_runs SET summary_json = ? WHERE id = ?').run(JSON.stringify(summary), id)
    return id
  })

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

  if (isRemote) {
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
        panelUrl: `http://${['0.0.0.0', '127.0.0.1'].includes(config.host) ? '127.0.0.1' : config.host === '::' ? '[::1]' : config.host.includes(':') ? `[${config.host}]` : config.host}:${config.port}`,
        workerToken: config.externalWorkerToken,
        aqwLoginUrl: config.aqwLoginUrl,
      })
      liveSessions.set(botId, session)
      try {
        session.start()
      } catch (error) {
        liveSessions.delete(botId)
        finishBotRun(botId, error.message, { error: error.message })
        throw error
      }
    } else {
      try {
        await notifyExternalWorker('start', jobPayload)
      } catch (error) {
        try {
          await stopBotUnlocked(botId, 'Worker gagal mengonfirmasi Start')
        } catch {
          // A transport failure does not establish whether the worker accepted Start.
          // Keep the run eligible for a future Stop, status check or terminal ingest.
          const row = db.prepare('SELECT * FROM bots WHERE id = ?').get(botId)
          emitBotEvent(botId, 'status', { bot: buildBotPayload(row) })
        }
        throw error
      }
    }
  } else {
    startTimer(botId, runId)
  }

  const payload = buildBotPayload(db.prepare('SELECT * FROM bots WHERE id = ?').get(botId))
  emitBotEvent(botId, 'status', { bot: payload })
  return payload
}

export function stopBot(botId, reason = 'Dihentikan oleh operator') {
  return withBotOperation(botId, () => stopBotUnlocked(botId, reason))
}

export async function stopBotUnlocked(botId, reason) {
  const bot = db.prepare('SELECT * FROM bots WHERE id = ?').get(botId)
  if (!bot) throw new BotOperationError('Bot tidak ditemukan.', 404)
  const run = getLatestRun(botId)

  const liveSession = liveSessions.get(botId)
  if (liveSession) {
    await liveSession.stop(reason)
    acknowledgeWorkerTermination(botId, liveSession.runId)
  } else if (config.engineMode === 'external' && bot.status === 'running' && run) {
    await notifyExternalWorker('stop', { bot_id: botId, run_id: run.id, reason })
  }

  stopTimer(botId)
  const payload = finishBotRun(botId, reason)
  if (bot.status === 'running' && reason && !['Restarted', 'App shutdown', 'Bot dihapus'].includes(reason)) {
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

function finishBotRun(botId, reason, { error = null } = {}) {
  const now = new Date().toISOString()
  const lines = withTransaction(() => {
    const active = db.prepare("SELECT * FROM bot_runs WHERE bot_id = ? AND state = 'running'").all(botId)
    const entries = []
    for (const run of active) {
      const summary = parseJsonSafe(run.summary_json, {})
      summary.state = 'stopped'
      summary.duration_seconds = Math.max(0, Math.floor((Date.now() - Date.parse(run.started_at)) / 1000))
      db.prepare(`
        UPDATE bot_runs SET state = 'stopped', stop_reason = ?, error = ?, summary_json = ?, finished_at = ?, updated_at = ?
        WHERE id = ?
      `).run(reason, error, JSON.stringify(summary), now, now, run.id)
      entries.push({ run_id: run.id, line: appendLog(run.id, `[engine] bot stopped: ${reason}`) })
    }
    db.prepare("UPDATE bots SET status = 'stopped', updated_at = ? WHERE id = ? AND status <> 'stopped'").run(now, botId)
    return entries
  })
  for (const entry of lines) emitBotEvent(botId, 'log', entry)
  const payload = buildBotPayload(db.prepare('SELECT * FROM bots WHERE id = ?').get(botId))
  emitBotEvent(botId, 'status', { bot: payload })
  return payload
}

async function reconcileExternalRuns() {
  if (shuttingDown || !config.externalWorkerUrl) return
  const bots = db.prepare("SELECT id FROM bots WHERE status = 'running'").all()
  const candidates = bots
    .filter(({ id }) => !operations.has(id))
    .map(({ id }) => ({ botId: id, runId: getLatestRun(id)?.id }))
    .filter(({ runId }) => runId)
  if (!candidates.length) return
  const status = await notifyExternalWorker('status', {}, { method: 'GET', timeout: 5000 })
  if (!Array.isArray(status.sessions) || shuttingDown) return

  const activeRuns = new Map(status.sessions.map(({ bot_id, run_id }) => [bot_id, run_id]))
  await Promise.all(candidates.map(({ botId, runId }) => withBotOperation(botId, () => {
    const current = getLatestRun(botId)
    if (current?.id === runId && current.state === 'running' && activeRuns.get(botId) !== runId) {
      finishBotRun(botId, 'Worker eksternal tidak memiliki run aktif')
    }
  })))
}

export async function resumeRunningBotsOnBoot() {
  const rows = db.prepare(`
    SELECT * FROM bots WHERE status = 'running'
    OR EXISTS (SELECT 1 FROM bot_runs WHERE bot_id = bots.id AND state = 'running')
  `).all()
  await Promise.all(rows.map((bot) => withBotOperation(bot.id, async () => {
    if (shuttingDown) return
    const activeRun = getLatestRun(bot.id)
    if (config.engineMode === 'live' || bot.status !== 'running') {
      finishBotRun(bot.id, 'Panel dimulai ulang')
      return
    }
    if (config.engineMode === 'simulator') {
      if (activeRun?.state === 'running') startTimer(bot.id, activeRun.id)
      else await startBotUnlocked(bot.id, {})
      return
    }
    if (!config.externalWorkerUrl || activeRun?.state !== 'running') {
      finishBotRun(bot.id, 'Worker eksternal tidak memiliki run aktif')
    }
  })))
  if (config.engineMode !== 'external' || !config.externalWorkerUrl || shuttingDown) return
  await reconcileExternalRuns().catch((error) => {
    console.error(`[runner] status worker belum terkonfirmasi: ${error.message}`)
  })
  if (shuttingDown) return
  externalStatusTimer = setInterval(() => {
    if (externalStatusCheck) return
    externalStatusCheck = reconcileExternalRuns()
      .catch(() => {})
      .finally(() => { externalStatusCheck = null })
  }, 30_000)
  externalStatusTimer.unref()
}

export function requestExternalInventoryRefresh(botId) {
  return withBotOperation(botId, async () => {
    const liveSession = liveSessions.get(botId)
    if (liveSession) return liveSession.refreshInventory()
    const run = getLatestRun(botId)
    if (config.engineMode !== 'external' || run?.state !== 'running') return false
    await notifyExternalWorker('refresh-inventory', { bot_id: botId, run_id: run.id })
    return true
  })
}

const BANK_ACTIONS = new Map([
  ['load_bank', 'load'],
  ['to_bank', 'to_bank'],
  ['to_inv', 'to_inventory'],
  ['auto_bank_ac', 'auto_bank_ac'],
])

export async function submitPurchaseDecision(botId, { purchase_id, approve } = {}) {
  const bot = db.prepare('SELECT * FROM bots WHERE id = ?').get(botId)
  if (!bot) throw new BotOperationError('Bot tidak ditemukan.', 404)
  const run = getLatestRun(botId)
  if (bot.status !== 'running' || run?.state !== 'running') {
    throw new BotOperationError('Bot tidak sedang berjalan.', 409)
  }
  const liveSession = liveSessions.get(botId)
  if (liveSession) {
    const result = liveSession.resolvePurchaseDecision({ purchase_id, approve: Boolean(approve) })
    if (!result.ok) throw new BotOperationError(result.error || 'Keputusan pembelian gagal.', 409)
    return result
  }
  if (config.engineMode === 'external') {
    return await notifyExternalWorker('purchase-decision', {
      bot_id: botId,
      run_id: run.id,
      purchase_id,
      approve: Boolean(approve),
    })
  }
  throw new BotOperationError('Sesi live/external tidak aktif.', 409)
}

export async function performBotBankAction(botId, action, payload = {}) {
  if (!BANK_ACTIONS.has(action)) throw new BotOperationError('Aksi bank tidak dikenal.', 400)
  if (action === 'to_bank' || action === 'to_inv') {
    for (const key of ['item_id', 'char_item_id']) {
      const value = payload[key]
      if (value === undefined || value === null || value === '') continue
      const simulatorId = config.engineMode === 'simulator' && key === 'char_item_id' && /^ci-\d+$/.test(value)
      if (!['string', 'number'].includes(typeof value) || (!simulatorId && !/^[1-9]\d*$/.test(value))) {
        throw new BotOperationError('ID item tidak valid.', 400)
      }
      payload[key] = String(value)
    }
    if (config.engineMode === 'simulator' ? !payload.item_id && !payload.char_item_id : !payload.item_id || !payload.char_item_id) {
      throw new BotOperationError('ID item wajib diisi.', 400)
    }
  }
  const bot = db.prepare('SELECT * FROM bots WHERE id = ?').get(botId)
  if (!bot) throw new BotOperationError('Bot tidak ditemukan.', 404)
  const liveSession = liveSessions.get(botId)
  const run = getLatestRun(botId)

  if (config.engineMode !== 'simulator') {
    if (bot.status === 'running' && run?.state === 'running') {
      const req = { ...payload, bot_id: botId, run_id: run.id, action: BANK_ACTIONS.get(action) }
      const result = liveSession
        ? await liveSession.bankAction(req.action, req)
        : config.engineMode === 'external'
          ? await notifyExternalWorker('bank-action', req, { timeout: 120_000 })
          : null
      if (result?.ok === true) return result
      if (result) throw new BotOperationError(result.error || 'Worker gagal mengonfirmasi aksi Bank.')
    }
    if (action === 'load_bank') {
      return { ok: true, live: false, message: 'Menampilkan cache Bank lokal. Nyalakan bot untuk memperbarui data dari AQW.' }
    }
    throw new BotOperationError('Nyalakan bot dan hubungkan ke AQW untuk memindahkan item.')
  }

  if (!bot.character_id) throw new BotOperationError('Bot belum terhubung ke karakter AQW.')
  const ch = ownedBotReference('characters', bot.character_id, bot.user_id)
  const inv = parseJsonSafe(ch.inventory_json, [])
  const bank = parseJsonSafe(ch.bank_json, [])
  const now = new Date().toISOString()

  if (action === 'load_bank') {
    return { ok: true, live: false, message: 'Menampilkan cache Bank lokal (nyalakan bot untuk sync live dari server AQW).' }
  }
  if (action === 'to_bank') {
    if (bank.length >= ch.bank_slots) throw new BotOperationError('Slot Bank penuh.')
    const idx = inv.findIndex((i) => matchesBankItem(i, payload))
    if (idx === -1) throw new Error('Item tidak ditemukan di inventory.')
    const [moved] = inv.splice(idx, 1)
    if (moved.equipped) throw new Error('Item sedang dipakai (equipped), lepas dulu sebelum masuk Bank.')
    bank.push({ ...moved, equipped: false })
    db.prepare('UPDATE characters SET inventory_json = ?, bank_json = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(inv), JSON.stringify(bank), now, ch.id)
    emitBotEvent(botId, 'inventory', { character_id: ch.id })
    return { ok: true, live: false, moved: moved.name }
  }
  if (action === 'to_inv') {
    if (inv.length >= ch.bag_slots) throw new BotOperationError('Slot inventory penuh.')
    const idx = bank.findIndex((i) => matchesBankItem(i, payload))
    if (idx === -1) throw new Error('Item tidak ditemukan di Bank.')
    const [moved] = bank.splice(idx, 1)
    inv.push({ ...moved, equipped: false })
    db.prepare('UPDATE characters SET inventory_json = ?, bank_json = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(inv), JSON.stringify(bank), now, ch.id)
    emitBotEvent(botId, 'inventory', { character_id: ch.id })
    return { ok: true, live: false, moved: moved.name }
  }
  if (action === 'auto_bank_ac') {
    const script = bot.script_id ? db.prepare('SELECT commands_json FROM scripts WHERE id = ? AND user_id = ?').get(bot.script_id, bot.user_id) : null
    const scriptItems = script ? extractScriptItemNames(parseJsonSafe(script.commands_json, [])) : new Set()
    const keepInv = []
    let moved = 0
    for (const item of inv) {
      const nl = String(item.name || '').toLowerCase()
      const needed = scriptItems.has(nl) || (bot.stop_item && nl.includes(bot.stop_item.toLowerCase()))
      if (item.ac && !item.equipped && item.type !== 'Class' && !needed && bank.length < ch.bank_slots) {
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

function matchesBankItem(item, { item_id, char_item_id }) {
  return (!char_item_id || String(item.char_item_id) === char_item_id)
    && (!item_id || String(item.item_id) === item_id)
}

export async function shutdownAllTimers() {
  shuttingDown = true
  clearInterval(externalStatusTimer)
  for (const botId of activeTimers.keys()) stopTimer(botId)
  await Promise.allSettled(operations.values())
  if (config.engineMode === 'simulator') return
  const running = db.prepare("SELECT id FROM bots WHERE status = 'running'").all()
  const results = await Promise.allSettled(running.map(({ id }) => stopBot(id, 'App shutdown')))
  for (const result of results) {
    if (result.status === 'rejected') console.error('[runner] Stop saat shutdown gagal:', result.reason.message)
  }
}
