import { Router } from 'express'
import crypto from 'node:crypto'
import { db } from '../db.js'
import { config } from '../config.js'
import { SERVERS, fetchLiveServers } from '../data/servers.js'
import { INVENTORY_CATEGORIES } from '../data/items.js'
import { buildBotPayload, getLatestRun, performBotBankAction, requestExternalInventoryRefresh, startBot, stopBot } from '../runner.js'
import { GOLD_CAP, isBagNearFull, isNearGoldCap } from '../../worker/condition-engine.js'
import { emitBotEvent, subscribeBot, writeSse } from '../events.js'
import { notifyEvent } from '../notifier.js'
import { encryptSecret, decryptSecret } from '../crypto.js'
import { fetchAqwCharacterSnapshot } from '../../worker/fetch-classes.js'
import { parseGbot } from '../gbot.js'
import { requireAuth } from './auth.js'

const router = Router()

function parseJsonSafe(raw, fallback) {
  try {
    return JSON.parse(raw)
  } catch {
    return fallback
  }
}

function getOwnedBot(userId, botId) {
  return db
    .prepare('SELECT * FROM bots WHERE id = ? AND user_id = ?')
    .get(Number(botId), userId)
}

function checkIngestToken(req) {
  if (!config.externalWorkerToken) {
    const ip = req.socket?.remoteAddress || ''
    return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1'
  }
  const auth = String(req.headers.authorization || '')
  const provided = auth.startsWith('Bearer ') ? auth.slice(7).trim() : ''
  const a = Buffer.from(provided)
  const b = Buffer.from(config.externalWorkerToken)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

// External worker push endpoint (used when ENGINE_MODE=external)
router.post('/:id/ingest', (req, res) => {
  if (!checkIngestToken(req)) return res.status(401).json({ error: 'Unauthorized worker token.' })
  const botId = Number(req.params.id)
  const bot = db.prepare('SELECT * FROM bots WHERE id = ?').get(botId)
  if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' })
  const latestRun = db
    .prepare('SELECT * FROM bot_runs WHERE bot_id = ? ORDER BY id DESC LIMIT 1')
    .get(botId)
  const requestedRunId = req.body?.run_id ? Number(req.body.run_id) : null
  const run = requestedRunId
    ? db.prepare('SELECT * FROM bot_runs WHERE id = ? AND bot_id = ?').get(requestedRunId, botId)
    : latestRun
  if (!run) return res.status(409).json({ error: 'Run tidak ditemukan.' })
  const isLatestRun = latestRun && run.id === latestRun.id

  const now = new Date().toISOString()
  if (req.body?.summary && typeof req.body.summary === 'object') {
    db.prepare('UPDATE bot_runs SET summary_json = ?, updated_at = ? WHERE id = ?').run(
      JSON.stringify(req.body.summary),
      now,
      run.id,
    )
    emitBotEvent(botId, 'summary', { bot_id: botId, run_id: run.id, summary: req.body.summary, status: bot.status })
  }

  if (Array.isArray(req.body?.logs) && req.body.logs.length > 0) {
    const last = db.prepare('SELECT COALESCE(MAX(seq), 0) AS max_seq FROM bot_logs WHERE run_id = ?').get(run.id)
    let seq = last?.max_seq || 0
    const insertLog = db.prepare('INSERT INTO bot_logs (run_id, seq, text, time) VALUES (?, ?, ?, ?)')
    const inserted = []
    for (const entry of req.body.logs) {
      seq += 1
      const time = entry.time || new Date().toTimeString().slice(0, 8)
      const text = String(entry.text || entry)
      insertLog.run(run.id, seq, text, time)
      inserted.push({ seq, text, time })
    }
    emitBotEvent(botId, 'logs', { run_id: run.id, lines: inserted, next: seq })
  }

  if (bot.character_id) {
    const updates = []
    const params = []
    if (req.body?.gold !== undefined && Number.isFinite(Number(req.body.gold))) {
      updates.push('gold = ?')
      params.push(Number(req.body.gold))
    }
    if (req.body?.acs !== undefined && Number.isFinite(Number(req.body.acs))) {
      updates.push('acs = ?')
      params.push(Number(req.body.acs))
    }
    if (Array.isArray(req.body?.inventory)) {
      updates.push('inventory_json = ?')
      params.push(JSON.stringify(req.body.inventory))
    }
    if (Array.isArray(req.body?.reputation)) {
      updates.push('reputation_json = ?')
      params.push(JSON.stringify(req.body.reputation))
    }
    if (Array.isArray(req.body?.bank)) {
      updates.push('bank_json = ?')
      params.push(JSON.stringify(req.body.bank))
    }
    if (Array.isArray(req.body?.temp_inventory)) {
      updates.push('temp_inventory_json = ?')
      params.push(JSON.stringify(req.body.temp_inventory))
    }
    if (req.body?.bag_slots !== undefined && Number.isFinite(Number(req.body.bag_slots))) {
      updates.push('bag_slots = ?')
      params.push(Math.max(10, Number(req.body.bag_slots)))
    }
    if (req.body?.bank_slots !== undefined && Number.isFinite(Number(req.body.bank_slots))) {
      updates.push('bank_slots = ?')
      params.push(Math.max(10, Number(req.body.bank_slots)))
    }
    if (updates.length > 0) {
      updates.push('updated_at = ?')
      params.push(now, bot.character_id)
      db.prepare(`UPDATE characters SET ${updates.join(', ')} WHERE id = ?`).run(...params)
      emitBotEvent(botId, 'inventory', { character_id: bot.character_id })
    }
  }

  if (Array.isArray(req.body?.events)) {
    for (const ev of req.body.events) {
      if (!ev?.type) continue
      notifyEvent(bot.user_id, String(ev.type), {
        botId,
        botLabel: bot.label,
        title: ev.title || `Bot ${bot.label}: ${ev.type}`,
        message: ev.message || '',
        details: ev.details || {},
      }).catch(() => {})
    }
  }

  if (req.body?.state === 'stopped') {
    const reason = String(req.body.stop_reason || 'Worker stopped')
    const errText = req.body.error ? String(req.body.error) : null
    db.prepare(
      "UPDATE bot_runs SET state = 'stopped', stop_reason = ?, error = ?, finished_at = ?, updated_at = ? WHERE id = ?",
    ).run(reason, errText, now, now, run.id)
    if (isLatestRun) {
      db.prepare("UPDATE bots SET status = 'stopped', updated_at = ? WHERE id = ?").run(now, bot.id)
      emitBotEvent(botId, 'status', { bot: buildBotPayload(db.prepare('SELECT * FROM bots WHERE id = ?').get(bot.id)) })
    }
  }

  res.json({ ok: true })
})

router.use(requireAuth)

router.get('/', (req, res) => {
  const rows = db
    .prepare('SELECT * FROM bots WHERE user_id = ? ORDER BY id ASC')
    .all(req.user.id)
  res.json({
    bots: rows.map(buildBotPayload),
    engine_mode: config.engineMode,
  })
})

router.post('/', (req, res) => {
  const count = db.prepare('SELECT COUNT(*) AS c FROM bots WHERE user_id = ?').get(req.user.id).c
  const label = String(req.body?.label || `Bot ${count + 1}`).trim()
  const server = String(req.body?.server || SERVERS[0].name)
  const scriptId = req.body?.script_id ? Number(req.body.script_id) : null
  const characterId = req.body?.character_id ? Number(req.body.character_id) : null
  const autoReconnect = req.body?.auto_reconnect !== undefined ? (req.body.auto_reconnect ? 1 : 0) : 1
  const loopScript = req.body?.loop_script !== undefined ? (req.body.loop_script ? 1 : 0) : 1

  if (!label) return res.status(400).json({ error: 'Nama bot wajib diisi.' })
  if (scriptId) {
    const ok = db.prepare('SELECT id FROM scripts WHERE id = ? AND user_id = ?').get(scriptId, req.user.id)
    if (!ok) return res.status(400).json({ error: 'Script tidak ditemukan.' })
  }
  if (characterId) {
    const ok = db.prepare('SELECT id FROM characters WHERE id = ? AND user_id = ?').get(characterId, req.user.id)
    if (!ok) return res.status(400).json({ error: 'Akun karakter tidak ditemukan.' })
  }

  const now = new Date().toISOString()
  const info = db
    .prepare(`
      INSERT INTO bots (user_id, label, status, server, script_id, character_id, auto_reconnect, loop_script, created_at, updated_at)
      VALUES (?, ?, 'stopped', ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(req.user.id, label, server, scriptId, characterId, autoReconnect, loopScript, now, now)

  const created = db.prepare('SELECT * FROM bots WHERE id = ?').get(Number(info.lastInsertRowid))
  res.status(201).json({ bot: buildBotPayload(created) })
})

router.get('/:id', async (req, res) => {
  const bot = getOwnedBot(req.user.id, req.params.id)
  if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' })

  const { servers: liveServers, live: serversLive } = await fetchLiveServers(false)

  const scripts = db
    .prepare('SELECT id, name, category, description, source_format, command_count, commands_json, updated_at FROM scripts WHERE user_id = ? ORDER BY category ASC, name ASC')
    .all(req.user.id)
    .map((s) => ({
      id: s.id,
      name: s.name,
      category: s.category || 'Custom',
      description: s.description,
      source_format: s.source_format,
      command_count: s.command_count,
      commands: parseJsonSafe(s.commands_json, []),
      updated_at: s.updated_at,
    }))

  const characters = db
    .prepare('SELECT id, username, note, gold, acs, password_enc, inventory_json, updated_at FROM characters WHERE user_id = ? ORDER BY username ASC')
    .all(req.user.id)
    .map((ch) => {
      const inv = parseJsonSafe(ch.inventory_json, [])
      const classes = inv
        .filter((i) => i.type === 'Class')
        .map((i) => ({ name: i.name, equipped: Boolean(i.equipped), rank: i.quantity || 1 }))
      const decrypted = ch.password_enc ? (() => { try { return decryptSecret(ch.password_enc) } catch { return '' } })() : ''
      return {
        id: ch.id,
        username: ch.username,
        note: ch.note,
        gold: ch.gold,
        acs: ch.acs,
        has_password: Boolean(decrypted && decrypted !== 'placeholder-not-real'),
        classes,
        updated_at: ch.updated_at,
      }
    })

  res.json({
    bot: buildBotPayload(bot),
    servers: liveServers,
    servers_live: serversLive,
    scripts,
    characters,
    categories: INVENTORY_CATEGORIES,
  })
})

router.patch('/:id', (req, res) => {
  const bot = getOwnedBot(req.user.id, req.params.id)
  if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' })

  const label = req.body?.label !== undefined ? String(req.body.label).trim() : bot.label
  const server = req.body?.server !== undefined ? String(req.body.server) : bot.server
  const scriptId = req.body?.script_id !== undefined ? (req.body.script_id ? Number(req.body.script_id) : null) : bot.script_id
  const characterId = req.body?.character_id !== undefined ? (req.body.character_id ? Number(req.body.character_id) : null) : bot.character_id
  const autoReconnect = req.body?.auto_reconnect !== undefined ? (req.body.auto_reconnect ? 1 : 0) : bot.auto_reconnect
  const loopScript = req.body?.loop_script !== undefined ? (req.body.loop_script ? 1 : 0) : bot.loop_script
  const dropMode = req.body?.drop_mode !== undefined ? (req.body.drop_mode === 'whitelist' ? 'whitelist' : 'all') : (bot.drop_mode || 'all')
  const dropWhitelist = req.body?.drop_whitelist !== undefined ? String(req.body.drop_whitelist || '') : (bot.drop_whitelist || '')
  const dropBlacklist = req.body?.drop_blacklist !== undefined ? String(req.body.drop_blacklist || '') : (bot.drop_blacklist || '')
  const autoBankAc = req.body?.auto_bank_ac !== undefined ? (req.body.auto_bank_ac ? 1 : 0) : (bot.auto_bank_ac || 0)
  const watchdogTimeoutSec = req.body?.watchdog_timeout_sec !== undefined ? Math.max(30, Number(req.body.watchdog_timeout_sec) || 180) : Number(bot.watchdog_timeout_sec || 180)
  const autoServerHop = req.body?.auto_server_hop !== undefined ? (req.body.auto_server_hop ? 1 : 0) : (bot.auto_server_hop !== undefined ? bot.auto_server_hop : 1)

  if (!label) return res.status(400).json({ error: 'Nama bot wajib diisi.' })
  db.prepare(`
    UPDATE bots
    SET label = ?, server = ?, script_id = ?, character_id = ?, auto_reconnect = ?, loop_script = ?,
        drop_mode = ?, drop_whitelist = ?, drop_blacklist = ?, auto_bank_ac = ?, watchdog_timeout_sec = ?, auto_server_hop = ?, updated_at = ?
    WHERE id = ?
  `).run(label, server, scriptId, characterId, autoReconnect, loopScript, dropMode, dropWhitelist, dropBlacklist, autoBankAc, watchdogTimeoutSec, autoServerHop, new Date().toISOString(), bot.id)

  res.json({ bot: buildBotPayload(db.prepare('SELECT * FROM bots WHERE id = ?').get(bot.id)) })
})

router.delete('/:id', async (req, res) => {
  const bot = getOwnedBot(req.user.id, req.params.id)
  if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' })
  if (bot.status === 'running') {
    await stopBot(bot.id, 'Bot dihapus')
  }
  db.prepare('DELETE FROM bots WHERE id = ?').run(bot.id)
  res.json({ ok: true })
})

function upsertCharacterFromSnapshot(userId, snapshot, plainPassword = '', saveToVault = false) {
  const now = new Date().toISOString()
  const existing = db
    .prepare('SELECT * FROM characters WHERE user_id = ? AND lower(username) = lower(?)')
    .get(userId, snapshot.username)

  const itemsJson = JSON.stringify(snapshot.items || [])
  const repJson = snapshot.reputation ? JSON.stringify(snapshot.reputation) : (existing?.reputation_json || '[]')
  const gold = snapshot.gold !== null && snapshot.gold !== undefined ? Number(snapshot.gold) : (existing?.gold || 0)
  const acs = snapshot.acs !== null && snapshot.acs !== undefined ? Number(snapshot.acs) : (existing?.acs || 0)

  if (existing) {
    const passEnc = saveToVault && plainPassword ? encryptSecret(plainPassword) : existing.password_enc
    db.prepare(`
      UPDATE characters
      SET username = ?, password_enc = ?, gold = ?, acs = ?, inventory_json = ?, reputation_json = ?, updated_at = ?
      WHERE id = ?
    `).run(snapshot.username, passEnc, gold, acs, itemsJson, repJson, now, existing.id)
    return existing.id
  }

  const info = db
    .prepare(`
      INSERT INTO characters (user_id, username, password_enc, note, gold, acs, inventory_json, reputation_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      userId,
      snapshot.username,
      saveToVault && plainPassword ? encryptSecret(plainPassword) : '',
      'Sinkron otomatis dari AQW',
      gold,
      acs,
      itemsJson,
      repJson,
      now,
      now,
    )
  return Number(info.lastInsertRowid)
}

router.post('/:id/classes', async (req, res) => {
  const bot = getOwnedBot(req.user.id, req.params.id)
  if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' })

  const rawUser = String(req.body?.username || '').trim()
  const rawPass = String(req.body?.password || '')
  const server = String(req.body?.server || bot.server || '')
  const saveToVault = Boolean(req.body?.save_to_vault)

  // If username & password are provided directly, do a real live fetch from AQW!
  if (rawUser && rawPass) {
    try {
      let snapshot
      if (config.engineMode === 'external' && config.externalWorkerUrl) {
        const wRes = await fetch(`${config.externalWorkerUrl.replace(/\/$/, '')}/fetch-classes`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(config.externalWorkerToken ? { Authorization: `Bearer ${config.externalWorkerToken}` } : {}),
          },
          body: JSON.stringify({ username: rawUser, password: rawPass, server }),
          signal: AbortSignal.timeout(30000),
        })
        const wData = await wRes.json().catch(() => ({}))
        if (!wRes.ok) throw new Error(wData?.error || `Worker fetch-classes error (${wRes.status})`)
        snapshot = wData
      } else {
        snapshot = await fetchAqwCharacterSnapshot({
          username: rawUser,
          password: rawPass,
          preferredServer: server,
        })
      }

      const charId = upsertCharacterFromSnapshot(req.user.id, snapshot, rawPass, saveToVault)
      db.prepare('UPDATE bots SET character_id = ?, updated_at = ? WHERE id = ?').run(
        charId,
        new Date().toISOString(),
        bot.id,
      )
      return res.json({
        live: true,
        character_id: charId,
        username: snapshot.username,
        server: snapshot.server,
        gold: snapshot.gold,
        acs: snapshot.acs,
        items_count: snapshot.items?.length || 0,
        classes: snapshot.classes || [],
      })
    } catch (err) {
      return res.status(502).json({ error: `Gagal login/ambil class dari AQW: ${err.message}` })
    }
  }

  // Otherwise fallback to cached classes from saved character
  const characterId = req.body?.character_id ? Number(req.body.character_id) : bot.character_id
  const character = characterId
    ? db
        .prepare('SELECT id, username, password_enc, inventory_json FROM characters WHERE id = ? AND user_id = ?')
        .get(characterId, req.user.id)
    : null
  if (!character) {
    return res.status(400).json({ error: 'Isi username dan password AQW dulu.' })
  }

  // If saved character has a real encrypted password, do a live fetch in both live and external modes!
  const savedPass = character.password_enc ? decryptSecret(character.password_enc) : ''
  if (savedPass && savedPass !== 'placeholder-not-real' && (config.engineMode === 'live' || config.engineMode === 'external')) {
    try {
      let snapshot
      if (config.engineMode === 'external' && config.externalWorkerUrl) {
        const wRes = await fetch(`${config.externalWorkerUrl.replace(/\/$/, '')}/fetch-classes`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(config.externalWorkerToken ? { Authorization: `Bearer ${config.externalWorkerToken}` } : {}),
          },
          body: JSON.stringify({ username: character.username, password: savedPass, server }),
          signal: AbortSignal.timeout(30000),
        })
        const wData = await wRes.json().catch(() => ({}))
        if (!wRes.ok) throw new Error(wData?.error || `Worker fetch-classes error (${wRes.status})`)
        snapshot = wData
      } else {
        snapshot = await fetchAqwCharacterSnapshot({
          username: character.username,
          password: savedPass,
          preferredServer: server,
        })
      }
      upsertCharacterFromSnapshot(req.user.id, snapshot, savedPass, false)
      return res.json({
        live: true,
        character_id: character.id,
        username: snapshot.username,
        server: snapshot.server,
        gold: snapshot.gold,
        acs: snapshot.acs,
        items_count: snapshot.items?.length || 0,
        classes: snapshot.classes || [],
      })
    } catch (err) {
      return res.status(502).json({ error: `Gagal login/ambil class dari AQW: ${err.message}` })
    }
  }

  const inv = parseJsonSafe(character.inventory_json, [])
  const classes = inv
    .filter((i) => i.type === 'Class')
    .map((i) => ({ name: i.name, equipped: Boolean(i.equipped), rank: i.quantity || 1 }))
  res.json({ live: false, character_id: character.id, username: character.username, classes })
})

router.post('/:id/start', async (req, res) => {
  const bot = getOwnedBot(req.user.id, req.params.id)
  if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' })

  const scriptId = req.body?.script_id !== undefined ? (req.body.script_id ? Number(req.body.script_id) : null) : bot.script_id
  let characterId = req.body?.character_id !== undefined ? (req.body.character_id ? Number(req.body.character_id) : null) : bot.character_id
  const rawUser = String(req.body?.username || '').trim()
  const rawPass = String(req.body?.password || '')
  const saveToVault = Boolean(req.body?.save_to_vault)

  if (rawUser) {
    const existing = db
      .prepare('SELECT * FROM characters WHERE user_id = ? AND lower(username) = lower(?)')
      .get(req.user.id, rawUser)
    const now = new Date().toISOString()
    if (existing) {
      if (saveToVault && rawPass) {
        db.prepare('UPDATE characters SET password_enc = ?, updated_at = ? WHERE id = ?').run(
          encryptSecret(rawPass),
          now,
          existing.id,
        )
      }
      characterId = existing.id
    } else {
      const info = db
        .prepare(`
          INSERT INTO characters (user_id, username, password_enc, note, gold, acs, inventory_json, reputation_json, created_at, updated_at)
          VALUES (?, ?, ?, 'Dari form Start', 0, 0, '[]', '[]', ?, ?)
        `)
        .run(req.user.id, rawUser, saveToVault && rawPass ? encryptSecret(rawPass) : '', now, now)
      characterId = Number(info.lastInsertRowid)
    }
  }

  if (scriptId && !db.prepare('SELECT id FROM scripts WHERE id = ? AND user_id = ?').get(scriptId, req.user.id)) {
    return res.status(400).json({ error: 'Script tidak ditemukan.' })
  }
  if (characterId && !db.prepare('SELECT id FROM characters WHERE id = ? AND user_id = ?').get(characterId, req.user.id)) {
    return res.status(400).json({ error: 'Akun karakter tidak ditemukan.' })
  }

  let inlineCommands = null
  let inlineScriptName = ''
  if (req.body?.inline_raw_content) {
    try {
      const parsed = parseGbot(String(req.body.inline_raw_content))
      inlineCommands = parsed.commands
      inlineScriptName = String(req.body?.inline_filename || 'Uploaded.gbot').replace(/\.(gbot|json|txt)$/i, '')
    } catch (err) {
      return res.status(400).json({ error: err.message })
    }
  }

  try {
    const updated = await startBot(bot.id, {
      server: req.body?.server || bot.server,
      script_id: inlineCommands ? null : scriptId,
      inline_commands: inlineCommands,
      inline_script_name: inlineScriptName,
      character_id: characterId,
      direct_username: rawUser,
      direct_password: rawPass,
      auto_reconnect: req.body?.auto_reconnect,
      loop_script: req.body?.loop_script,
      allow_sell: req.body?.allow_sell,
      selected_class: req.body?.selected_class,
      combat_mode: req.body?.combat_mode,
      auto_enhance: req.body?.auto_enhance,
      enhance_type: req.body?.enhance_type,
      stop_item: req.body?.stop_item,
      stop_qty: req.body?.stop_qty,
      drop_mode: req.body?.drop_mode,
      drop_whitelist: req.body?.drop_whitelist,
      drop_blacklist: req.body?.drop_blacklist,
      auto_bank_ac: req.body?.auto_bank_ac,
      watchdog_timeout_sec: req.body?.watchdog_timeout_sec,
      auto_server_hop: req.body?.auto_server_hop,
    })
    res.json({ bot: updated })
  } catch (err) {
    res.status(502).json({ error: err.message })
  }
})

router.post('/:id/stop', async (req, res) => {
  const bot = getOwnedBot(req.user.id, req.params.id)
  if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' })
  const updated = await stopBot(bot.id, String(req.body?.reason || 'Dihentikan oleh operator'))
  res.json({ bot: updated })
})

router.get('/:id/live', (req, res) => {
  const bot = getOwnedBot(req.user.id, req.params.id)
  if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' })

  const payload = buildBotPayload(bot)
  const latestRun = payload.latest_run
  const requestedRunId = req.query.run ? Number(req.query.run) : latestRun?.id
  const after = Math.max(0, Number.parseInt(String(req.query.after || '0'), 10) || 0)

  let lines = []
  let next = after

  if (latestRun) {
    const targetRunId = requestedRunId === latestRun.id ? latestRun.id : latestRun.id
    const resetAfter = requestedRunId && requestedRunId !== latestRun.id ? 0 : after
    lines = db
      .prepare('SELECT seq, text, time FROM bot_logs WHERE run_id = ? AND seq > ? ORDER BY seq ASC LIMIT 200')
      .all(targetRunId, resetAfter)
    next = lines.length > 0 ? lines[lines.length - 1].seq : resetAfter
  }

  res.json({
    bot: payload,
    lines,
    next,
    warning:
      config.engineMode === 'external' && !config.externalWorkerUrl
        ? 'ENGINE_MODE=external tetapi EXTERNAL_WORKER_URL belum diatur.'
        : null,
  })
})

router.post('/:id/refresh-inventory', async (req, res) => {
  const bot = getOwnedBot(req.user.id, req.params.id)
  if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' })
  try {
    const sent = await requestExternalInventoryRefresh(bot.id)
    res.json({ ok: true, worker_notified: sent })
  } catch (err) {
    res.status(502).json({ error: err.message })
  }
})

router.get('/:id/inventory', (req, res) => {
  const bot = getOwnedBot(req.user.id, req.params.id)
  if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' })
  const character = bot.character_id
    ? db
        .prepare('SELECT id, username, gold, acs, inventory_json, reputation_json FROM characters WHERE id = ? AND user_id = ?')
        .get(bot.character_id, req.user.id)
    : null

  if (!character) {
    return res.json({
      gold: 0,
      acs: 0,
      items: [],
      reputation: [],
      username: null,
    })
  }

  res.json({
    username: character.username,
    gold: character.gold,
    acs: character.acs,
    items: parseJsonSafe(character.inventory_json, []),
    reputation: parseJsonSafe(character.reputation_json, []),
  })
})

router.get('/:id/bank', (req, res) => {
  const bot = getOwnedBot(req.user.id, req.params.id)
  if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' })
  const character = bot.character_id
    ? db
        .prepare('SELECT id, username, gold, acs, bag_slots, bank_slots, inventory_json, bank_json, temp_inventory_json FROM characters WHERE id = ? AND user_id = ?')
        .get(bot.character_id, req.user.id)
    : null

  if (!character) {
    return res.json({
      username: null,
      gold: 0,
      gold_cap: GOLD_CAP,
      acs: 0,
      bag_slots: 60,
      bank_slots: 100,
      items: [],
      bank: [],
      temp_inventory: [],
      near_gold_cap: false,
      near_bag_full: false,
    })
  }

  const items = parseJsonSafe(character.inventory_json, [])
  const bank = parseJsonSafe(character.bank_json, [])
  const tempInventory = parseJsonSafe(character.temp_inventory_json, [])
  const bagSlots = Number(character.bag_slots || 60)
  const bankSlots = Number(character.bank_slots || 100)

  res.json({
    username: character.username,
    gold: Number(character.gold || 0),
    gold_cap: GOLD_CAP,
    acs: Number(character.acs || 0),
    bag_slots: bagSlots,
    bank_slots: bankSlots,
    items,
    bank,
    temp_inventory: tempInventory,
    near_gold_cap: isNearGoldCap(character.gold),
    near_bag_full: isBagNearFull(items.length, bagSlots),
  })
})

router.post('/:id/bank-action', async (req, res) => {
  const bot = getOwnedBot(req.user.id, req.params.id)
  if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' })
  const action = String(req.body?.action || '')
  try {
    const result = await performBotBankAction(bot.id, action, {
      item_id: req.body?.item_id,
      char_item_id: req.body?.char_item_id,
    })
    res.json(result)
  } catch (err) {
    res.status(400).json({ error: err.message })
  }
})

// Real-time Server-Sent Events (SSE) stream for logs, summary, status, and inventory updates
router.get('/:id/stream', (req, res) => {
  const bot = getOwnedBot(req.user.id, req.params.id)
  if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' })

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
  res.setHeader('Cache-Control', 'no-cache, no-transform')
  res.setHeader('Connection', 'keep-alive')
  res.setHeader('X-Accel-Buffering', 'no')
  res.flushHeaders?.()

  const payload = buildBotPayload(bot)
  const latestRun = payload.latest_run
  let lines = []
  let next = 0
  if (latestRun) {
    lines = db
      .prepare('SELECT seq, text, time FROM bot_logs WHERE run_id = ? ORDER BY seq DESC LIMIT 200')
      .all(latestRun.id)
      .reverse()
    next = lines.length > 0 ? lines[lines.length - 1].seq : 0
  }

  writeSse(res, 'snapshot', { bot: payload, lines, next })

  const unsub = subscribeBot(bot.id, ({ event, data }) => {
    writeSse(res, event, data)
  })
  const ping = setInterval(() => {
    res.write(': ping\n\n')
  }, 25_000)

  req.on('close', () => {
    clearInterval(ping)
    unsub()
  })
})

export default router
