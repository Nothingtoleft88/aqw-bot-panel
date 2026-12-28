import { DatabaseSync } from 'node:sqlite'
import { config } from './config.js'
import { encryptSecret, hashPassword } from './crypto.js'
import { buildInitialInventory } from './data/items.js'
import { buildInitialReputation } from './data/factions.js'
import { getAllStarterScripts, inferScriptCategory, resolveStarterScriptRecord } from './gbot.js'

export const db = new DatabaseSync(config.dbPath)
db.exec('PRAGMA journal_mode = WAL;')
db.exec('PRAGMA foreign_keys = ON;')

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      is_admin INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS characters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      username TEXT NOT NULL,
      password_enc TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      gold INTEGER NOT NULL DEFAULT 4280500,
      acs INTEGER NOT NULL DEFAULT 2450,
      inventory_json TEXT NOT NULL,
      reputation_json TEXT NOT NULL,
      bank_json TEXT NOT NULL DEFAULT '[]',
      temp_inventory_json TEXT NOT NULL DEFAULT '[]',
      bag_slots INTEGER NOT NULL DEFAULT 60,
      bank_slots INTEGER NOT NULL DEFAULT 100,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS scripts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Custom',
      description TEXT NOT NULL DEFAULT '',
      source_format TEXT NOT NULL DEFAULT 'simple-json',
      raw_content TEXT NOT NULL,
      commands_json TEXT NOT NULL,
      command_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      label TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'stopped',
      server TEXT NOT NULL DEFAULT 'Sepulchure',
      script_id INTEGER REFERENCES scripts(id) ON DELETE SET NULL,
      character_id INTEGER REFERENCES characters(id) ON DELETE SET NULL,
      auto_reconnect INTEGER NOT NULL DEFAULT 1,
      loop_script INTEGER NOT NULL DEFAULT 1,
      allow_sell INTEGER NOT NULL DEFAULT 0,
      selected_class TEXT NOT NULL DEFAULT '',
      combat_mode TEXT NOT NULL DEFAULT 'auto',
      auto_enhance INTEGER NOT NULL DEFAULT 0,
      enhance_type TEXT NOT NULL DEFAULT 'auto',
      stop_item TEXT NOT NULL DEFAULT '',
      stop_qty INTEGER NOT NULL DEFAULT 1,
      drop_mode TEXT NOT NULL DEFAULT 'all',
      drop_whitelist TEXT NOT NULL DEFAULT '',
      drop_blacklist TEXT NOT NULL DEFAULT '',
      auto_bank_ac INTEGER NOT NULL DEFAULT 0,
      watchdog_timeout_sec INTEGER NOT NULL DEFAULT 180,
      auto_server_hop INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bot_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bot_id INTEGER NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
      script_name TEXT NOT NULL,
      aqw_user TEXT NOT NULL,
      server TEXT NOT NULL,
      state TEXT NOT NULL DEFAULT 'running',
      stop_reason TEXT,
      error TEXT,
      summary_json TEXT NOT NULL,
      started_at TEXT NOT NULL,
      finished_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bot_ingest_batches (
      run_id INTEGER NOT NULL REFERENCES bot_runs(id) ON DELETE CASCADE,
      sequence INTEGER NOT NULL,
      batch_id TEXT NOT NULL,
      PRIMARY KEY (run_id, sequence),
      UNIQUE (run_id, batch_id)
    );

    CREATE TABLE IF NOT EXISTS bot_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id INTEGER NOT NULL REFERENCES bot_runs(id) ON DELETE CASCADE,
      seq INTEGER NOT NULL,
      text TEXT NOT NULL,
      time TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_bot_logs_run_seq ON bot_logs(run_id, seq);
    CREATE INDEX IF NOT EXISTS idx_bot_runs_bot ON bot_runs(bot_id, id DESC);

    CREATE TABLE IF NOT EXISTS schedules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      bot_id INTEGER NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
      script_id INTEGER REFERENCES scripts(id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      schedule_type TEXT NOT NULL DEFAULT 'daily',
      run_time TEXT NOT NULL DEFAULT '05:00',
      day_of_week INTEGER,
      interval_minutes INTEGER,
      enabled INTEGER NOT NULL DEFAULT 1,
      last_run_at TEXT,
      next_run_at TEXT,
      last_status TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notification_settings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      discord_webhook_enc TEXT NOT NULL DEFAULT '',
      telegram_token_enc TEXT NOT NULL DEFAULT '',
      telegram_chat_id TEXT NOT NULL DEFAULT '',
      events_json TEXT NOT NULL DEFAULT '{"class_unlocked":true,"rank10":true,"rare_drop":true,"bot_stopped":true,"watchdog_hop":true,"gold_cap":true,"bag_full":true}',
      updated_at TEXT NOT NULL
    );
  `)

  const runCols = new Set(db.prepare('PRAGMA table_info(bot_runs)').all().map((c) => c.name))
  if (!runCols.has('character_id')) db.exec('ALTER TABLE bot_runs ADD COLUMN character_id INTEGER REFERENCES characters(id) ON DELETE SET NULL;')
  db.exec('CREATE INDEX IF NOT EXISTS idx_bot_runs_character ON bot_runs(character_id, id DESC);')

  const charCols = new Set(db.prepare('PRAGMA table_info(characters)').all().map((c) => c.name))
  if (!charCols.has('bank_json')) db.exec("ALTER TABLE characters ADD COLUMN bank_json TEXT NOT NULL DEFAULT '[]';")
  if (!charCols.has('temp_inventory_json')) db.exec("ALTER TABLE characters ADD COLUMN temp_inventory_json TEXT NOT NULL DEFAULT '[]';")
  if (!charCols.has('bag_slots')) db.exec('ALTER TABLE characters ADD COLUMN bag_slots INTEGER NOT NULL DEFAULT 60;')
  if (!charCols.has('bank_slots')) db.exec('ALTER TABLE characters ADD COLUMN bank_slots INTEGER NOT NULL DEFAULT 100;')
  if (!charCols.has('level')) db.exec('ALTER TABLE characters ADD COLUMN level INTEGER;')
  if (!charCols.has('exp')) db.exec('ALTER TABLE characters ADD COLUMN exp INTEGER;')
  if (!charCols.has('exp_to_level')) db.exec('ALTER TABLE characters ADD COLUMN exp_to_level INTEGER;')
  if (!charCols.has('house_json')) db.exec("ALTER TABLE characters ADD COLUMN house_json TEXT NOT NULL DEFAULT '[]';")
  if (!charCols.has('house_slots')) db.exec('ALTER TABLE characters ADD COLUMN house_slots INTEGER NOT NULL DEFAULT 100;')
  if (!charCols.has('sold_items_json')) db.exec("ALTER TABLE characters ADD COLUMN sold_items_json TEXT NOT NULL DEFAULT '[]';")

  const scriptCols = new Set(db.prepare('PRAGMA table_info(scripts)').all().map((c) => c.name))
  if (!scriptCols.has('category')) {
    db.exec("ALTER TABLE scripts ADD COLUMN category TEXT NOT NULL DEFAULT 'Custom';")
  }
  if (!scriptCols.has('akiwek_meta_json')) {
    db.exec("ALTER TABLE scripts ADD COLUMN akiwek_meta_json TEXT NOT NULL DEFAULT '{}';")
    const legacyMeta = Array.from(scriptCols).find((c) => c.endsWith('_meta_json') && c !== 'akiwek_meta_json')
    if (legacyMeta) {
      db.exec(`UPDATE scripts SET akiwek_meta_json = ${legacyMeta} WHERE akiwek_meta_json = '{}' AND ${legacyMeta} != '{}';`)
    }
  }
  db.exec("UPDATE scripts SET source_format = 'akiwek-cs' WHERE source_format LIKE '%-cs' AND source_format != 'akiwek-cs';")

  const botCols = new Set(db.prepare('PRAGMA table_info(bots)').all().map((c) => c.name))
  if (!botCols.has('allow_sell')) db.exec('ALTER TABLE bots ADD COLUMN allow_sell INTEGER NOT NULL DEFAULT 0;')
  if (!botCols.has('selected_class')) db.exec("ALTER TABLE bots ADD COLUMN selected_class TEXT NOT NULL DEFAULT '';")
  if (!botCols.has('combat_mode')) db.exec("ALTER TABLE bots ADD COLUMN combat_mode TEXT NOT NULL DEFAULT 'auto';")
  if (!botCols.has('auto_enhance')) db.exec('ALTER TABLE bots ADD COLUMN auto_enhance INTEGER NOT NULL DEFAULT 0;')
  if (!botCols.has('enhance_type')) db.exec("ALTER TABLE bots ADD COLUMN enhance_type TEXT NOT NULL DEFAULT 'auto';")
  if (!botCols.has('stop_item')) db.exec("ALTER TABLE bots ADD COLUMN stop_item TEXT NOT NULL DEFAULT '';")
  if (!botCols.has('stop_qty')) db.exec('ALTER TABLE bots ADD COLUMN stop_qty INTEGER NOT NULL DEFAULT 1;')
  if (!botCols.has('drop_mode')) db.exec("ALTER TABLE bots ADD COLUMN drop_mode TEXT NOT NULL DEFAULT 'all';")
  if (!botCols.has('drop_whitelist')) db.exec("ALTER TABLE bots ADD COLUMN drop_whitelist TEXT NOT NULL DEFAULT '';")
  if (!botCols.has('drop_blacklist')) db.exec("ALTER TABLE bots ADD COLUMN drop_blacklist TEXT NOT NULL DEFAULT '';")
  if (!botCols.has('auto_bank_ac')) db.exec('ALTER TABLE bots ADD COLUMN auto_bank_ac INTEGER NOT NULL DEFAULT 0;')
  if (!botCols.has('watchdog_timeout_sec')) db.exec('ALTER TABLE bots ADD COLUMN watchdog_timeout_sec INTEGER NOT NULL DEFAULT 180;')
  if (!botCols.has('auto_server_hop')) db.exec('ALTER TABLE bots ADD COLUMN auto_server_hop INTEGER NOT NULL DEFAULT 1;')
  if (!botCols.has('auto_boost_xp')) db.exec('ALTER TABLE bots ADD COLUMN auto_boost_xp INTEGER NOT NULL DEFAULT 0;')
  if (!botCols.has('auto_boost_gold')) db.exec('ALTER TABLE bots ADD COLUMN auto_boost_gold INTEGER NOT NULL DEFAULT 0;')
  if (!botCols.has('auto_boost_rep')) db.exec('ALTER TABLE bots ADD COLUMN auto_boost_rep INTEGER NOT NULL DEFAULT 0;')
  if (!botCols.has('auto_boost_cp')) db.exec('ALTER TABLE bots ADD COLUMN auto_boost_cp INTEGER NOT NULL DEFAULT 0;')
  if (!botCols.has('pull_boost_from_bank')) db.exec('ALTER TABLE bots ADD COLUMN pull_boost_from_bank INTEGER NOT NULL DEFAULT 1;')
  if (!botCols.has('auto_potion')) db.exec('ALTER TABLE bots ADD COLUMN auto_potion INTEGER NOT NULL DEFAULT 0;')
  if (!botCols.has('potion_name')) db.exec("ALTER TABLE bots ADD COLUMN potion_name TEXT NOT NULL DEFAULT 'Potent Revitalize Elixir';")
  if (!botCols.has('potion_hp_percent')) db.exec('ALTER TABLE bots ADD COLUMN potion_hp_percent INTEGER NOT NULL DEFAULT 55;')
  if (!botCols.has('potion_cooldown_sec')) db.exec('ALTER TABLE bots ADD COLUMN potion_cooldown_sec INTEGER NOT NULL DEFAULT 15;')
  if (!botCols.has('reactive_combat')) db.exec('ALTER TABLE bots ADD COLUMN reactive_combat INTEGER NOT NULL DEFAULT 1;')
  if (!botCols.has('heal_hp_percent')) db.exec('ALTER TABLE bots ADD COLUMN heal_hp_percent INTEGER NOT NULL DEFAULT 60;')
  if (!botCols.has('pause_on_reflect')) db.exec('ALTER TABLE bots ADD COLUMN pause_on_reflect INTEGER NOT NULL DEFAULT 1;')
  if (!botCols.has('combat_rules_json')) db.exec("ALTER TABLE bots ADD COLUMN combat_rules_json TEXT NOT NULL DEFAULT '[]';")
  if (!botCols.has('packet_sniffer')) db.exec('ALTER TABLE bots ADD COLUMN packet_sniffer INTEGER NOT NULL DEFAULT 0;')
  if (!botCols.has('room_mode')) db.exec("ALTER TABLE bots ADD COLUMN room_mode TEXT NOT NULL DEFAULT 'private';")
  if (!botCols.has('private_room_number')) db.exec('ALTER TABLE bots ADD COLUMN private_room_number INTEGER NOT NULL DEFAULT 99999;')
  if (!botCols.has('pacing_jitter_ms')) db.exec('ALTER TABLE bots ADD COLUMN pacing_jitter_ms INTEGER NOT NULL DEFAULT 0;')
  if (!botCols.has('anti_afk')) db.exec('ALTER TABLE bots ADD COLUMN anti_afk INTEGER NOT NULL DEFAULT 1;')
  if (!botCols.has('safe_room_evade')) db.exec('ALTER TABLE bots ADD COLUMN safe_room_evade INTEGER NOT NULL DEFAULT 0;')
  if (!botCols.has('safe_room_threshold')) db.exec('ALTER TABLE bots ADD COLUMN safe_room_threshold INTEGER NOT NULL DEFAULT 1;')
  if (!botCols.has('target_level')) db.exec('ALTER TABLE bots ADD COLUMN target_level INTEGER NOT NULL DEFAULT 0;')
  if (!botCols.has('stop_on_target_level')) db.exec('ALTER TABLE bots ADD COLUMN stop_on_target_level INTEGER NOT NULL DEFAULT 0;')
  if (!botCols.has('resume_from_checkpoint')) db.exec('ALTER TABLE bots ADD COLUMN resume_from_checkpoint INTEGER NOT NULL DEFAULT 1;')
  if (!botCols.has('task_queue_json')) db.exec("ALTER TABLE bots ADD COLUMN task_queue_json TEXT NOT NULL DEFAULT '[]';")
  if (!botCols.has('akiwek_options_json')) {
    db.exec("ALTER TABLE bots ADD COLUMN akiwek_options_json TEXT NOT NULL DEFAULT '{}';")
    const legacyOpts = Array.from(botCols).find((c) => c.endsWith('_options_json') && c !== 'akiwek_options_json')
    if (legacyOpts) {
      db.exec(`UPDATE bots SET akiwek_options_json = ${legacyOpts} WHERE akiwek_options_json = '{}' AND ${legacyOpts} != '{}';`)
    }
  }

  const userCount = db.prepare('SELECT COUNT(*) AS c FROM users').get().c
  if (userCount === 0) {
    const now = new Date().toISOString()
    const info = db
      .prepare(
        'INSERT INTO users (username, email, name, password_hash, is_admin, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)',
      )
      .run(
        config.adminUsername,
        config.adminEmail,
        'Operator',
        hashPassword(config.adminPassword),
        now,
        now,
      )
    const userId = Number(info.lastInsertRowid)

    if (config.seedSampleData) {
      seedUserWorkspace(userId, now)
    }
  } else if (config.seedSampleData) {
    // Sync categories and unedited starter scripts on existing DBs
    const existingUsers = db.prepare('SELECT id FROM users').all()
    const now = new Date().toISOString()
    const starterRecords = getAllStarterScripts().map(resolveStarterScriptRecord)
    const insertScript = db.prepare(`
      INSERT INTO scripts (user_id, name, category, description, source_format, raw_content, commands_json, command_count, akiwek_meta_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    const updateStarter = db.prepare(`
      UPDATE scripts
      SET category = ?, description = ?, source_format = ?, raw_content = ?, commands_json = ?, command_count = ?, akiwek_meta_json = ?
      WHERE id = ? AND created_at = updated_at
    `)
    const updateCategory = db.prepare('UPDATE scripts SET category = ? WHERE id = ?')
    withTransaction(() => {
      for (const u of existingUsers) {
        const userScripts = db.prepare('SELECT id, name, category, description, created_at, updated_at FROM scripts WHERE user_id = ?').all(u.id)
        const byName = new Map(userScripts.map((s) => [s.name, s]))
        for (const s of userScripts) {
          const inferred = inferScriptCategory(s.name, s.description)
          if (!s.category || s.category === 'Custom') {
            if (inferred !== s.category) {
              updateCategory.run(inferred, s.id)
            }
          }
        }
        for (const rec of starterRecords) {
          const akiwekMetaJson = JSON.stringify(rec.akiwek_meta || {})
          const commandsJson = JSON.stringify(rec.commands || [])
          const existing = byName.get(rec.name)
          if (existing) {
            updateStarter.run(
              rec.category,
              rec.description,
              rec.source_format,
              rec.raw_content,
              commandsJson,
              rec.command_count,
              akiwekMetaJson,
              existing.id,
            )
            continue
          }
          insertScript.run(
            u.id,
            rec.name,
            rec.category,
            rec.description,
            rec.source_format,
            rec.raw_content,
            commandsJson,
            rec.command_count,
            akiwekMetaJson,
            now,
            now,
          )
        }
      }
    })
  }
}

function seedUserWorkspace(userId, now) {
  const starterRecords = getAllStarterScripts().map(resolveStarterScriptRecord)
  const insertScript = db.prepare(`
    INSERT INTO scripts (user_id, name, category, description, source_format, raw_content, commands_json, command_count, akiwek_meta_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)

  const scriptIds = []
  withTransaction(() => {
    for (const rec of starterRecords) {
      const r = insertScript.run(
        userId,
        rec.name,
        rec.category,
        rec.description,
        rec.source_format,
        rec.raw_content,
        JSON.stringify(rec.commands || []),
        rec.command_count,
        JSON.stringify(rec.akiwek_meta || {}),
        now,
        now,
      )
      scriptIds.push(Number(r.lastInsertRowid))
    }
  })

  const insertChar = db.prepare(`
    INSERT INTO characters (user_id, username, password_enc, note, gold, acs, inventory_json, reputation_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)

  const char1 = Number(
    insertChar.run(
      userId,
      'ShadowKnight_ID',
      encryptSecret('placeholder-not-real'),
      'Akun utama farming legion & exp',
      4825400,
      2450,
      JSON.stringify(buildInitialInventory()),
      JSON.stringify(buildInitialReputation()),
      now,
      now,
    ).lastInsertRowid,
  )

  const char2 = Number(
    insertChar.run(
      userId,
      'ArcaneAlt_ID',
      encryptSecret('placeholder-not-real'),
      'Akun alt buat grind Spirit Orb',
      1290800,
      600,
      JSON.stringify(buildInitialInventory().slice(0, 14)),
      JSON.stringify(buildInitialReputation()),
      now,
      now,
    ).lastInsertRowid,
  )

  const insertBot = db.prepare(`
    INSERT INTO bots (user_id, label, status, server, script_id, character_id, auto_reconnect, loop_script, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 1, 1, ?, ?)
  `)

  // Bot 1 seeded as running so dashboard & monitor feel alive immediately
  insertBot.run(userId, 'Bot 1', 'running', 'Sepulchure', scriptIds[1], char1, now, now)
  // Bot 2 seeded as stopped so the start/config form is immediately accessible
  insertBot.run(userId, 'Bot 2', 'stopped', 'Artix', scriptIds[0], char2, now, now)
}

export function withTransaction(action) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = action()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}
