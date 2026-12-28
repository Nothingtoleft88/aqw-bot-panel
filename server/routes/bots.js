import { Router } from 'express'
import crypto from 'node:crypto'
import { db } from '../db.js'
import { config } from '../config.js'
import { SERVERS, fetchLiveServers } from '../data/servers.js'
import { INVENTORY_CATEGORIES } from '../data/items.js'
import { buildBotPayload, craftBotShopItem, loadBotShop, ownedBotReference, performBotBankAction, requestExternalInventoryRefresh, setBotSniffer, startBot, stopBot, stopBotUnlocked, submitPurchaseDecision, toggleBotPause, withBotOperation } from '../runner.js'
import { GOLD_CAP, buildPreStartReadiness, isBagNearFull, isNearGoldCap } from '../../worker/condition-engine.js'
import { openBotStream } from '../events.js'
import { ingestWorkerBatch } from '../ingest.js'
import { encryptSecret, decryptSecret } from '../crypto.js'
import { fetchAqwCharacterSnapshot } from '../../worker/fetch-classes.js'
import { normalizeClassProgress, pickActiveClass } from '../../worker/condition-engine.js'
import { CATEGORY_GROUP_ORDER, inferScriptSubGroup, parseGbot, STORY_SAGA_ORDER } from '../gbot.js'
import { checkAkiwekScript, isAkiwekSource } from '../akiwek.js'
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

router.post('/:id/ingest', (req, res) => {
  if (config.engineMode === 'simulator' || !checkIngestToken(req)) {
    return res.status(401).json({ error: 'Unauthorized worker token.' })
  }
  const { status, error, code, duplicate, expected_sequence } = ingestWorkerBatch(Number(req.params.id), req.body)
  if (error) return res.status(status).json({ error, code, expected_sequence })
  res.json({ ok: true, ...(duplicate ? { duplicate: true } : {}) })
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
  const autoReconnect = req.body?.auto_reconnect !== undefined ? (req.body.auto_reconnect ? 1 : 0) : 1
  const loopScript = req.body?.loop_script !== undefined ? (req.body.loop_script ? 1 : 0) : 1

  if (!label) return res.status(400).json({ error: 'Nama bot wajib diisi.' })
  let scriptId, characterId
  try {
    scriptId = ownedBotReference('scripts', req.body?.script_id, req.user.id)?.id || null
    characterId = ownedBotReference('characters', req.body?.character_id, req.user.id)?.id || null
  } catch (error) {
    return res.status(error.status || 400).json({ error: error.message })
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
    .prepare('SELECT id, name, category, description, source_format, command_count, commands_json, akiwek_meta_json, updated_at FROM scripts WHERE user_id = ? ORDER BY category ASC, name ASC')
    .all(req.user.id)
    .map((s) => {
      const category = s.category || 'Custom'
      const akiwekMeta = parseJsonSafe(s.akiwek_meta_json, {})
      const subGroup = inferScriptSubGroup({ name: s.name, category, akiwek_meta: akiwekMeta })
      return {
        id: s.id,
        name: s.name,
        category,
        saga: subGroup,
        sub_group: subGroup,
        member_only: Boolean(akiwekMeta.member_only || /\[(mem|member|upholder|\d+y\s*mem)\]/i.test(s.name || '')),
        description: s.description,
        source_format: s.source_format,
        command_count: s.command_count,
        commands: parseJsonSafe(s.commands_json, []),
        akiwek_meta: akiwekMeta,
        updated_at: s.updated_at,
      }
    })

  const characters = db
    .prepare('SELECT id, username, note, gold, acs, level, exp, exp_to_level, password_enc, inventory_json, updated_at FROM characters WHERE user_id = ? ORDER BY username ASC')
    .all(req.user.id)
    .map((ch) => {
      const inv = parseJsonSafe(ch.inventory_json, [])
      const classes = inv
        .filter((i) => i.type === 'Class' || String(i.slot || '').toLowerCase() === 'ar')
        .map((i) => normalizeClassProgress(i.name, i.quantity || 0, { equipped: i.equipped }))
      const decrypted = ch.password_enc ? (() => { try { return decryptSecret(ch.password_enc) } catch { return '' } })() : ''
      return {
        id: ch.id,
        username: ch.username,
        note: ch.note,
        gold: ch.gold,
        acs: ch.acs,
        player_level: ch.level ?? null,
        player_exp: ch.exp ?? null,
        player_exp_to_level: ch.exp_to_level ?? null,
        active_class: pickActiveClass(inv),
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
    story_sagas: STORY_SAGA_ORDER,
    category_groups: CATEGORY_GROUP_ORDER,
  })
})

router.patch('/:id', async (req, res) => {
  try {
    await withBotOperation(Number(req.params.id), () => {
      const bot = getOwnedBot(req.user.id, req.params.id)
      if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' })

      const label = req.body?.label !== undefined ? String(req.body.label).trim() : bot.label
      const server = req.body?.server !== undefined ? String(req.body.server) : bot.server
      const scriptId = ownedBotReference('scripts', req.body?.script_id === undefined ? bot.script_id : req.body.script_id, req.user.id)?.id || null
      const characterId = ownedBotReference('characters', req.body?.character_id === undefined ? bot.character_id : req.body.character_id, req.user.id)?.id || null
      if (bot.status === 'running' && bot.character_id !== characterId) return res.status(409).json({ error: 'Hentikan bot sebelum mengganti karakter.' })
      const autoReconnect = req.body?.auto_reconnect !== undefined ? (req.body.auto_reconnect ? 1 : 0) : bot.auto_reconnect
      const loopScript = req.body?.loop_script !== undefined ? (req.body.loop_script ? 1 : 0) : bot.loop_script
      const dropMode = req.body?.drop_mode !== undefined ? (req.body.drop_mode === 'whitelist' ? 'whitelist' : 'all') : (bot.drop_mode || 'all')
      const dropWhitelist = req.body?.drop_whitelist !== undefined ? String(req.body.drop_whitelist || '') : (bot.drop_whitelist || '')
      const dropBlacklist = req.body?.drop_blacklist !== undefined ? String(req.body.drop_blacklist || '') : (bot.drop_blacklist || '')
      const autoBankAc = req.body?.auto_bank_ac !== undefined ? (req.body.auto_bank_ac ? 1 : 0) : (bot.auto_bank_ac || 0)
      const watchdogTimeoutSec = req.body?.watchdog_timeout_sec !== undefined ? Math.max(30, Number(req.body.watchdog_timeout_sec) || 180) : Number(bot.watchdog_timeout_sec || 180)
      const autoServerHop = req.body?.auto_server_hop !== undefined ? (req.body.auto_server_hop ? 1 : 0) : (bot.auto_server_hop !== undefined ? bot.auto_server_hop : 1)
      const autoBoostXp = req.body?.auto_boost_xp !== undefined ? (req.body.auto_boost_xp ? 1 : 0) : (bot.auto_boost_xp ? 1 : 0)
      const autoBoostGold = req.body?.auto_boost_gold !== undefined ? (req.body.auto_boost_gold ? 1 : 0) : (bot.auto_boost_gold ? 1 : 0)
      const autoBoostRep = req.body?.auto_boost_rep !== undefined ? (req.body.auto_boost_rep ? 1 : 0) : (bot.auto_boost_rep ? 1 : 0)
      const autoBoostCp = req.body?.auto_boost_cp !== undefined ? (req.body.auto_boost_cp ? 1 : 0) : (bot.auto_boost_cp ? 1 : 0)
      const pullBoostFromBank = req.body?.pull_boost_from_bank !== undefined ? (req.body.pull_boost_from_bank ? 1 : 0) : (bot.pull_boost_from_bank !== undefined ? (bot.pull_boost_from_bank ? 1 : 0) : 1)
      const autoPotion = req.body?.auto_potion !== undefined ? (req.body.auto_potion ? 1 : 0) : (bot.auto_potion ? 1 : 0)
      const potionName = req.body?.potion_name !== undefined ? String(req.body.potion_name || '') : (bot.potion_name || '')
      const potionHpPercent = req.body?.potion_hp_percent !== undefined ? Math.max(10, Math.min(95, Number(req.body.potion_hp_percent) || 55)) : Number(bot.potion_hp_percent || 55)
      const potionCooldownSec = req.body?.potion_cooldown_sec !== undefined ? Math.max(3, Math.min(120, Number(req.body.potion_cooldown_sec) || 15)) : Number(bot.potion_cooldown_sec || 15)
      const reactiveCombat = req.body?.reactive_combat !== undefined ? (req.body.reactive_combat ? 1 : 0) : (bot.reactive_combat !== undefined ? (bot.reactive_combat ? 1 : 0) : 1)
      const healHpPercent = req.body?.heal_hp_percent !== undefined ? Math.max(10, Math.min(95, Number(req.body.heal_hp_percent) || 60)) : Number(bot.heal_hp_percent || 60)
      const pauseOnReflect = req.body?.pause_on_reflect !== undefined ? (req.body.pause_on_reflect ? 1 : 0) : (bot.pause_on_reflect !== undefined ? (bot.pause_on_reflect ? 1 : 0) : 1)
      let combatRulesJson = bot.combat_rules_json || '[]'
      if (req.body?.combat_rules_json !== undefined) {
        combatRulesJson = typeof req.body.combat_rules_json === 'string' ? req.body.combat_rules_json : JSON.stringify(req.body.combat_rules_json || [])
      } else if (Array.isArray(req.body?.combat_rules)) {
        combatRulesJson = JSON.stringify(req.body.combat_rules)
      }
      const packetSniffer = req.body?.packet_sniffer !== undefined ? (req.body.packet_sniffer ? 1 : 0) : (bot.packet_sniffer ? 1 : 0)
      const roomModeRaw = String(req.body?.room_mode ?? bot.room_mode ?? 'private').toLowerCase()
      const roomMode = ['private', 'public', 'auto'].includes(roomModeRaw) ? roomModeRaw : 'private'
      const privateRoomNumber = Number(String(req.body?.private_room_number ?? bot.private_room_number ?? '99999').replace(/[^0-9]/g, '') || 99999)
      const pacingJitterMs = req.body?.pacing_jitter_ms !== undefined ? Math.max(0, Math.min(2500, Number(req.body.pacing_jitter_ms) || 0)) : Number(bot.pacing_jitter_ms || 0)
      const antiAfk = req.body?.anti_afk !== undefined ? (req.body.anti_afk ? 1 : 0) : (bot.anti_afk !== undefined ? (bot.anti_afk ? 1 : 0) : 1)
      const safeRoomEvade = req.body?.safe_room_evade !== undefined ? (req.body.safe_room_evade ? 1 : 0) : (bot.safe_room_evade ? 1 : 0)
      const safeRoomThreshold = req.body?.safe_room_threshold !== undefined ? Math.max(1, Number(req.body.safe_room_threshold) || 3) : Number(bot.safe_room_threshold || 3)
      const targetLevel = req.body?.target_level !== undefined ? Math.min(100, Math.max(0, Number(req.body.target_level) || 0)) : Number(bot.target_level || 0)
      const stopOnTargetLevel = req.body?.stop_on_target_level !== undefined ? (req.body.stop_on_target_level ? 1 : 0) : (bot.stop_on_target_level ? 1 : 0)
      const resumeFromCheckpoint = req.body?.resume_from_checkpoint !== undefined ? (req.body.resume_from_checkpoint ? 1 : 0) : (bot.resume_from_checkpoint !== undefined ? (bot.resume_from_checkpoint ? 1 : 0) : 1)
      let taskQueueJson = bot.task_queue_json || '[]'
      if (req.body?.task_queue_json !== undefined) {
        taskQueueJson = typeof req.body.task_queue_json === 'string' ? req.body.task_queue_json : JSON.stringify(req.body.task_queue_json || [])
      } else if (Array.isArray(req.body?.task_queue)) {
        taskQueueJson = JSON.stringify(req.body.task_queue)
      }

      if (!label) return res.status(400).json({ error: 'Nama bot wajib diisi.' })
      db.prepare(`
        UPDATE bots
        SET label = ?, server = ?, script_id = ?, character_id = ?, auto_reconnect = ?, loop_script = ?,
            drop_mode = ?, drop_whitelist = ?, drop_blacklist = ?, auto_bank_ac = ?, watchdog_timeout_sec = ?, auto_server_hop = ?,
            auto_boost_xp = ?, auto_boost_gold = ?, auto_boost_rep = ?, auto_boost_cp = ?, pull_boost_from_bank = ?,
            auto_potion = ?, potion_name = ?, potion_hp_percent = ?, potion_cooldown_sec = ?,
            reactive_combat = ?, heal_hp_percent = ?, pause_on_reflect = ?, combat_rules_json = ?,
            packet_sniffer = ?, room_mode = ?, private_room_number = ?, pacing_jitter_ms = ?,
            anti_afk = ?, safe_room_evade = ?, safe_room_threshold = ?,
            target_level = ?, stop_on_target_level = ?, resume_from_checkpoint = ?, task_queue_json = ?,
            updated_at = ?
        WHERE id = ?
      `).run(
        label, server, scriptId, characterId, autoReconnect, loopScript, dropMode, dropWhitelist, dropBlacklist,
        autoBankAc, watchdogTimeoutSec, autoServerHop,
        autoBoostXp, autoBoostGold, autoBoostRep, autoBoostCp, pullBoostFromBank,
        autoPotion, potionName, potionHpPercent, potionCooldownSec,
        reactiveCombat, healHpPercent, pauseOnReflect, combatRulesJson,
        packetSniffer, roomMode, privateRoomNumber, pacingJitterMs, antiAfk, safeRoomEvade, safeRoomThreshold,
        targetLevel, stopOnTargetLevel, resumeFromCheckpoint, taskQueueJson,
        new Date().toISOString(), bot.id,
      )
      if (req.body?.packet_sniffer !== undefined && bot.status === 'running') {
        setBotSniffer(bot.id, Boolean(packetSniffer)).catch(() => {})
      }

      res.json({ bot: buildBotPayload(db.prepare('SELECT * FROM bots WHERE id = ?').get(bot.id)) })
    })
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message })
  }
})


router.delete('/:id', async (req, res) => {
  try {
    await withBotOperation(Number(req.params.id), async () => {
      const bot = getOwnedBot(req.user.id, req.params.id)
      if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' })
      if (bot.status === 'running') await stopBotUnlocked(bot.id, 'Bot dihapus')
      db.prepare('DELETE FROM bots WHERE id = ?').run(bot.id)
      res.json({ ok: true })
    })
  } catch (error) {
    res.status(error.status || 502).json({ error: error.message })
  }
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
  const level = snapshot.player_level ?? existing?.level ?? null
  const exp = snapshot.player_exp ?? existing?.exp ?? null
  const expToLevel = snapshot.player_exp_to_level ?? existing?.exp_to_level ?? null

  if (existing) {
    const passEnc = saveToVault && plainPassword ? encryptSecret(plainPassword) : existing.password_enc
    const active = db.prepare("SELECT 1 FROM bot_runs WHERE character_id = ? AND state = 'running' LIMIT 1").get(existing.id)
    if (active) {
      if (passEnc !== existing.password_enc) {
        db.prepare('UPDATE characters SET password_enc = ?, updated_at = ? WHERE id = ?').run(passEnc, now, existing.id)
      }
    } else {
      db.prepare(`
        UPDATE characters
        SET username = ?, password_enc = ?, gold = ?, acs = ?, level = ?, exp = ?, exp_to_level = ?, inventory_json = ?, reputation_json = ?, updated_at = ?
        WHERE id = ?
      `).run(snapshot.username, passEnc, gold, acs, level, exp, expToLevel, itemsJson, repJson, now, existing.id)
    }
    return existing.id
  }

  const info = db
    .prepare(`
      INSERT INTO characters (user_id, username, password_enc, note, gold, acs, level, exp, exp_to_level, inventory_json, reputation_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      userId,
      snapshot.username,
      saveToVault && plainPassword ? encryptSecret(plainPassword) : '',
      'Sinkron otomatis dari AQW',
      gold,
      acs,
      level,
      exp,
      expToLevel,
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
      if (config.engineMode === 'external') {
        if (!config.externalWorkerUrl) return res.status(503).json({ error: 'EXTERNAL_WORKER_URL belum diatur.' })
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
      await withBotOperation(bot.id, () => {
        db.prepare("UPDATE bots SET character_id = ?, updated_at = ? WHERE id = ? AND status = 'stopped' AND character_id IS ?")
          .run(charId, new Date().toISOString(), bot.id, bot.character_id)
      })
      return res.json({
        live: true,
        character_id: charId,
        username: snapshot.username,
        server: snapshot.server,
        gold: snapshot.gold,
        acs: snapshot.acs,
        player_level: snapshot.player_level ?? null,
        player_exp: snapshot.player_exp ?? null,
        player_exp_to_level: snapshot.player_exp_to_level ?? null,
        active_class: snapshot.classes?.find((c) => c.equipped) || snapshot.classes?.[0] || null,
        items_count: snapshot.items?.length || 0,
        classes: snapshot.classes || [],
      })
    } catch (err) {
      return res.status(502).json({ error: `Gagal login/ambil class dari AQW: ${err.message}` })
    }
  }

  // Otherwise fallback to cached classes from saved character
  let character
  try {
    const characterId = req.body?.character_id === undefined ? bot.character_id : req.body.character_id
    character = ownedBotReference('characters', characterId, req.user.id)
  } catch (error) {
    return res.status(error.status || 400).json({ error: error.message })
  }
  if (!character) {
    return res.status(400).json({ error: 'Isi username dan password AQW dulu.' })
  }

  // If saved character has a real encrypted password, do a live fetch in both live and external modes!
  let savedPass
  try {
    savedPass = character.password_enc ? decryptSecret(character.password_enc) : ''
  } catch {
    return res.status(400).json({ error: 'Password Vault tidak dapat dibaca. Isi ulang password AQW.' })
  }
  if (savedPass && savedPass !== 'placeholder-not-real' && (config.engineMode === 'live' || config.engineMode === 'external')) {
    try {
      let snapshot
      if (config.engineMode === 'external') {
        if (!config.externalWorkerUrl) return res.status(503).json({ error: 'EXTERNAL_WORKER_URL belum diatur.' })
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
        player_level: snapshot.player_level ?? null,
        player_exp: snapshot.player_exp ?? null,
        player_exp_to_level: snapshot.player_exp_to_level ?? null,
        active_class: snapshot.classes?.find((c) => c.equipped) || snapshot.classes?.[0] || null,
        items_count: snapshot.items?.length || 0,
        classes: snapshot.classes || [],
      })
    } catch (err) {
      return res.status(502).json({ error: `Gagal login/ambil class dari AQW: ${err.message}` })
    }
  }

  const inv = parseJsonSafe(character.inventory_json, [])
  const classes = inv
    .filter((i) => i.type === 'Class' || String(i.slot || '').toLowerCase() === 'ar')
    .map((i) => normalizeClassProgress(i.name, i.quantity || 0, { equipped: i.equipped }))
  res.json({
    live: false,
    character_id: character.id,
    username: character.username,
    player_level: character.level ?? null,
    player_exp: character.exp ?? null,
    player_exp_to_level: character.exp_to_level ?? null,
    active_class: pickActiveClass(inv),
    classes,
  })
})

router.post('/:id/start', async (req, res) => {
  const bot = getOwnedBot(req.user.id, req.params.id)
  if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' })

  let scriptId, characterId
  try {
    scriptId = ownedBotReference('scripts', req.body?.script_id === undefined ? bot.script_id : req.body.script_id, req.user.id)?.id || null
    characterId = ownedBotReference('characters', req.body?.character_id === undefined ? bot.character_id : req.body.character_id, req.user.id)?.id || null
  } catch (error) {
    return res.status(error.status || 400).json({ error: error.message })
  }
  const rawUser = String(req.body?.username || '').trim()
  const rawPass = String(req.body?.password || '')
  const saveToVault = Boolean(req.body?.save_to_vault)

  let inlineCommands = null
  let inlineScriptName = ''
  let inlineAkiwekRaw = ''
  if (req.body?.inline_raw_content) {
    const rawInline = String(req.body.inline_raw_content)
    const inlineFile = String(req.body?.inline_filename || 'Uploaded.gbot')
    if (isAkiwekSource(rawInline, inlineFile)) {
      try {
        const rep = checkAkiwekScript(rawInline, inlineFile.endsWith('.cs') ? inlineFile : `${inlineFile}.cs`)
        if (!rep.ok) return res.status(400).json({ error: rep.reason || 'Kompilasi C# Akiwek gagal.' })
        inlineAkiwekRaw = rawInline
        inlineScriptName = inlineFile.replace(/\.cs$/i, '')
      } catch (err) {
        return res.status(400).json({ error: err.message })
      }
    } else {
      try {
        const parsed = parseGbot(rawInline)
        inlineCommands = parsed.commands
        inlineScriptName = inlineFile.replace(/\.(gbot|json|txt)$/i, '')
      } catch (err) {
        return res.status(400).json({ error: err.message })
      }
    }
  }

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

  try {
    const updated = await startBot(bot.id, {
      server: req.body?.server,
      script_id: (inlineCommands || inlineAkiwekRaw) ? null : scriptId,
      inline_commands: inlineCommands,
      inline_akiwek_raw: inlineAkiwekRaw,
      inline_script_name: inlineScriptName,
      akiwek_options: req.body?.akiwek_options,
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
      target_level: req.body?.target_level,
      stop_on_target_level: req.body?.stop_on_target_level,
      resume_from_checkpoint: req.body?.resume_from_checkpoint,
      resume_checkpoint_idx: req.body?.resume_checkpoint_idx,
      start_stage_label: req.body?.start_stage_label,
    })
    res.json({ bot: updated })
  } catch (err) {
    res.status(err.status || 502).json({ error: err.message })
  }
})

router.post('/:id/pause', async (req, res) => {
  const bot = getOwnedBot(req.user.id, req.params.id)
  if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' })
  try {
    res.json(await toggleBotPause(bot.id, true))
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message })
  }
})

router.post('/:id/resume', async (req, res) => {
  const bot = getOwnedBot(req.user.id, req.params.id)
  if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' })
  try {
    res.json(await toggleBotPause(bot.id, false))
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message })
  }
})

router.post('/:id/readiness', (req, res) => {
  const bot = getOwnedBot(req.user.id, req.params.id)
  if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' })
  const scriptId = req.body?.script_id ?? bot.script_id
  const charId = req.body?.character_id ?? bot.character_id
  const script = scriptId ? db.prepare('SELECT * FROM scripts WHERE id = ? AND user_id = ?').get(Number(scriptId), req.user.id) : null
  const ch = charId ? db.prepare('SELECT * FROM characters WHERE id = ? AND user_id = ?').get(Number(charId), req.user.id) : null
  let commands = script ? parseJsonSafe(script.commands_json, []) : []
  let scriptName = script?.name || ''
  let isAkiwek = script?.source_format === 'akiwek-cs'
  if (req.body?.inline_raw_content) {
    const rawInline = String(req.body.inline_raw_content)
    const inlineFile = String(req.body?.inline_filename || 'Uploaded')
    if (isAkiwekSource(rawInline, inlineFile)) {
      isAkiwek = true
      commands = []
      scriptName = inlineFile
    } else {
      try {
        commands = parseGbot(rawInline).commands
        scriptName = inlineFile
      } catch {}
    }
  }
  const state = {
    inventory: parseJsonSafe(ch?.inventory_json, []),
    bank: parseJsonSafe(ch?.bank_json, []),
    tempInventory: parseJsonSafe(ch?.temp_inventory_json, []),
    reputation: parseJsonSafe(ch?.reputation_json, []),
    gold: Number(ch?.gold || 0),
    playerLevel: Number(ch?.level || 0),
    stopItem: String(req.body?.stop_item ?? bot.stop_item ?? '').trim(),
    stopQty: Number(req.body?.stop_qty ?? bot.stop_qty ?? 1),
  }
  const checks = buildPreStartReadiness(commands, scriptName, state)
  if (isAkiwek) {
    checks.unshift({ id: 'akiwek_cs', label: 'Akiwek C# (.cs)', status: 'ok', detail: 'Dieksekusi oleh AkiwekRunner (Roslyn)' })
  }
  res.json({ checks })
})

router.post('/:id/bag-move-batch', async (req, res) => {
  const bot = getOwnedBot(req.user.id, req.params.id)
  if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' })
  const list = Array.isArray(req.body?.items) ? req.body.items : []
  if (list.length === 0) return res.status(400).json({ error: 'Pilih minimal 1 item untuk dipindah ke Bank.' })
  let moved = 0
  const failed = []
  for (const it of list.slice(0, 25)) {
    try {
      await performBotBankAction(bot.id, 'to_bank', { item_id: it.item_id, char_item_id: it.char_item_id })
      moved += 1
    } catch (err) {
      failed.push({ name: it.name || it.item_id, error: err.message })
    }
  }
  res.json({ ok: moved > 0, moved, failed })
})

router.post('/:id/stop', async (req, res) => {
  const bot = getOwnedBot(req.user.id, req.params.id)
  if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' })
  try {
    const updated = await stopBot(bot.id, String(req.body?.reason || 'Dihentikan oleh operator').slice(0, 4096))
    res.json({ bot: updated })
  } catch (error) {
    res.status(error.status || 502).json({ error: error.message })
  }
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
    const resetAfter = requestedRunId && requestedRunId !== latestRun.id ? 0 : after
    lines = db
      .prepare('SELECT seq, text, time FROM bot_logs WHERE run_id = ? AND seq > ? ORDER BY seq ASC LIMIT 200')
      .all(latestRun.id, resetAfter)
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
        .prepare('SELECT id, username, gold, acs, bag_slots, bank_slots, house_slots, inventory_json, reputation_json, bank_json, house_json, sold_items_json, temp_inventory_json FROM characters WHERE id = ? AND user_id = ?')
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
      house_slots: 20,
      items: [],
      bank: [],
      house: [],
      sold_items: [],
      temp_inventory: [],
      reputation: [],
      near_gold_cap: false,
      near_bag_full: false,
    })
  }

  const items = parseJsonSafe(character.inventory_json, [])
  const bank = parseJsonSafe(character.bank_json, [])
  const house = parseJsonSafe(character.house_json, [])
  const soldItems = parseJsonSafe(character.sold_items_json, [])
  const tempInventory = parseJsonSafe(character.temp_inventory_json, [])
  const bagSlots = Number(character.bag_slots || 60)
  const bankSlots = Number(character.bank_slots || 100)
  const houseSlots = Number(character.house_slots || 20)

  res.json({
    username: character.username,
    gold: Number(character.gold || 0),
    gold_cap: GOLD_CAP,
    acs: Number(character.acs || 0),
    bag_slots: bagSlots,
    bank_slots: bankSlots,
    house_slots: houseSlots,
    items,
    bank,
    house,
    sold_items: soldItems,
    temp_inventory: tempInventory,
    reputation: parseJsonSafe(character.reputation_json, []),
    near_gold_cap: isNearGoldCap(character.gold),
    near_bag_full: isBagNearFull(items.length, bagSlots),
  })
})

router.post('/:id/sniffer', async (req, res) => {
  const bot = getOwnedBot(req.user.id, req.params.id)
  if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' })
  try {
    const result = await setBotSniffer(bot.id, Boolean(req.body?.enabled))
    res.json(result)
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message })
  }
})

router.post('/:id/shop', async (req, res) => {
  const bot = getOwnedBot(req.user.id, req.params.id)
  if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' })
  try {
    const shop = await loadBotShop(bot.id, Number(req.body?.shop_id))
    res.json({ shop })
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message })
  }
})

router.post('/:id/craft', async (req, res) => {
  const bot = getOwnedBot(req.user.id, req.params.id)
  if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' })
  try {
    const result = await craftBotShopItem(bot.id, {
      shop_id: Number(req.body?.shop_id),
      item: req.body?.item,
      qty: Number(req.body?.qty || 1),
      approve_ac: Boolean(req.body?.approve_ac),
    })
    res.json(result)
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message })
  }
})

router.post('/:id/purchase-decision', async (req, res) => {
  const bot = getOwnedBot(req.user.id, req.params.id)
  if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' })
  try {
    const result = await submitPurchaseDecision(bot.id, {
      purchase_id: req.body?.purchase_id,
      approve: Boolean(req.body?.approve),
    })
    res.json(result)
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message })
  }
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
    res.status(err.status || 400).json({ error: err.message })
  }
})

// Real-time Server-Sent Events (SSE) stream for logs, summary, status, and inventory updates
router.get('/:id/stream', (req, res) => {
  const bot = getOwnedBot(req.user.id, req.params.id)
  if (!bot) return res.status(404).json({ error: 'Bot tidak ditemukan.' })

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

  openBotStream(res, bot.id, { bot: payload, lines, next })
})

export default router
