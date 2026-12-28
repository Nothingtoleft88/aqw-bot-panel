import { Router } from 'express'
import { db } from '../db.js'
import { decryptSecret } from '../crypto.js'
import { verifyQuestIdsLive } from '../../worker/verify-quests.js'
import { DAILY_WEEKLY_CATALOG } from '../data/daily-weekly.js'
import { CLASS_UNLOCK_ROUTES } from '../data/class-routes.js'
import { analyzeGbotReport, CATEGORY_GROUP_ORDER, inferScriptCategory, inferScriptSubGroup, parseGbot, SCRIPT_CATEGORIES, STORY_SAGA_ORDER } from '../gbot.js'
import {
  checkAkiwekScript,
  deleteAkiwekLibraryFile,
  isAkiwekSource,
  listAkiwekLibraryFiles,
  saveAkiwekLibraryFile,
  getAkiwekLibraryDir,
} from '../akiwek.js'
import fs from 'node:fs'
import path from 'node:path'
import { requireAuth } from './auth.js'

const router = Router()
router.use(requireAuth)

function formatScript(row, includeRaw = false) {
  let commands = []
  let akiwekMeta = {}
  try {
    commands = JSON.parse(row.commands_json)
    if (!Array.isArray(commands)) commands = []
  } catch {
    commands = []
  }
  try {
    akiwekMeta = row.akiwek_meta_json ? JSON.parse(row.akiwek_meta_json) : {}
  } catch {
    akiwekMeta = {}
  }
  const category = row.category || inferScriptCategory(row.name, row.description)
  const subGroup = inferScriptSubGroup({ name: row.name, category, akiwek_meta: akiwekMeta })
  const base = {
    id: row.id,
    name: row.name,
    category,
    saga: subGroup,
    sub_group: subGroup,
    member_only: Boolean(akiwekMeta.member_only || /\[(mem|member|upholder|\d+y\s*mem)\]/i.test(row.name || '')),
    description: row.description,
    source_format: row.source_format,
    command_count: row.command_count,
    commands,
    akiwek_meta: akiwekMeta,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
  if (includeRaw) base.raw_content = row.raw_content
  return base
}

router.get('/', (req, res) => {
  const rows = db
    .prepare('SELECT * FROM scripts WHERE user_id = ? ORDER BY category ASC, name ASC')
    .all(req.user.id)
  res.json({
    scripts: rows.map((r) => formatScript(r, false)),
    categories: SCRIPT_CATEGORIES,
    story_sagas: STORY_SAGA_ORDER,
    category_groups: CATEGORY_GROUP_ORDER,
  })
})

router.get('/class-routes', (_req, res) => {
  res.json({ routes: CLASS_UNLOCK_ROUTES })
})

router.post('/class-route', (req, res) => {
  const routeId = String(req.body?.route_id || '')
  const route = CLASS_UNLOCK_ROUTES.find((r) => r.id === routeId)
  if (!route) return res.status(404).json({ error: 'Rute class tidak ditemukan.' })
  const row = db
    .prepare('SELECT * FROM scripts WHERE user_id = ? AND name = ?')
    .get(req.user.id, route.script_name)
  if (!row) return res.status(404).json({ error: `Script "${route.script_name}" belum ditemukan di library.` })
  res.json({
    route,
    script: formatScript(row, true),
    start_stage_label: String(req.body?.start_stage_label || ''),
  })
})

router.get('/dailies', (req, res) => {
  const items = DAILY_WEEKLY_CATALOG.map((d) => ({
    ...d,
    status: 'unknown',
    step_count: Array.isArray(d.steps) ? d.steps.length : 0,
  }))
  res.json({ dailies: items })
})

router.post('/daily-queue', (req, res) => {
  const selectedIds = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : []
  const selected = DAILY_WEEKLY_CATALOG.filter((d) => selectedIds.includes(d.id))
  if (selected.length === 0) {
    return res.status(400).json({ error: 'Pilih minimal 1 misi Daily atau Weekly.' })
  }
  const cmds = []
  for (let i = 0; i < selected.length; i++) {
    const entry = selected[i]
    const nextLabel = i + 1 < selected.length ? `daily_next_${selected[i + 1].id}` : 'daily_end'
    const guard = { type: 'if_quest', match: 'completed', goto: nextLabel }
    if (entry.field && Number.isInteger(entry.index)) {
      guard.slot = -1
      guard.field = entry.field
      guard.index = entry.index
    } else if (Number.isInteger(entry.slot) && entry.slot >= 0) {
      guard.slot = entry.slot
      guard.value = Number(entry.value || 1)
    } else {
      guard.quest_id = Number(entry.quest_id)
    }
    cmds.push({ type: 'label', name: `daily_${entry.id}` })
    if (entry.quest_id || entry.field) {
      cmds.push(guard)
    }
    for (const step of entry.steps || []) cmds.push(step)
    cmds.push({ type: 'label', name: nextLabel })
  }
  const raw = JSON.stringify(cmds, null, 2)
  const parsed = parseGbot(raw)
  const name = String(req.body?.name || `Daily & Weekly Queue (${selected.length} misi)`).trim()
  const desc = `Antrean otomatis: ${selected.map((s) => s.name).join(', ')}`
  const now = new Date().toISOString()
  const existing = db.prepare('SELECT id FROM scripts WHERE user_id = ? AND name = ?').get(req.user.id, name)
  let scriptId
  if (existing) {
    db.prepare(`
      UPDATE scripts
      SET category = 'Daily', description = ?, source_format = 'json', raw_content = ?, commands_json = ?, command_count = ?, updated_at = ?
      WHERE id = ?
    `).run(desc, raw, JSON.stringify(parsed.commands), parsed.commands.length, now, existing.id)
    scriptId = existing.id
  } else {
    const info = db.prepare(`
      INSERT INTO scripts (user_id, name, category, description, source_format, raw_content, commands_json, command_count, created_at, updated_at)
      VALUES (?, ?, 'Daily', ?, 'json', ?, ?, ?, ?, ?)
    `).run(req.user.id, name, desc, raw, JSON.stringify(parsed.commands), parsed.commands.length, now, now)
    scriptId = info.lastInsertRowid
  }
  const created = db.prepare('SELECT * FROM scripts WHERE id = ?').get(scriptId)
  res.status(201).json({ script: formatScript(created, true) })
})

router.post('/verify-quests', async (req, res) => {
  const rows = db
    .prepare('SELECT id, name, category, commands_json FROM scripts WHERE user_id = ?')
    .all(req.user.id)

  const usageMap = new Map()
  for (const row of rows) {
    let cmds = []
    try {
      cmds = JSON.parse(row.commands_json)
    } catch {
      cmds = []
    }
    for (const c of cmds) {
      if ((c.type === 'quest_accept' || c.type === 'quest_complete') && /^\d+$/.test(String(c.quest_id || ''))) {
        const qid = String(c.quest_id)
        if (!usageMap.has(qid)) usageMap.set(qid, new Set())
        usageMap.get(qid).add(row.name)
      }
    }
  }

  const requestedIds = Array.isArray(req.body?.quest_ids) && req.body.quest_ids.length > 0
    ? req.body.quest_ids.map((x) => String(x).trim()).filter((x) => /^\d+$/.test(x))
    : Array.from(usageMap.keys())

  let username = String(req.body?.username || '').trim()
  let password = String(req.body?.password || '')
  const server = String(req.body?.server || '')

  if ((!username || !password) && req.body?.character_id) {
    const ch = db
      .prepare('SELECT username, password_enc FROM characters WHERE id = ? AND user_id = ?')
      .get(Number(req.body.character_id), req.user.id)
    if (ch) {
      username = username || ch.username
      if (!password && ch.password_enc) {
        try {
          const dec = decryptSecret(ch.password_enc)
          if (dec && dec !== 'placeholder-not-real') password = dec
        } catch {
          password = ''
        }
      }
    }
  }

  if (!username || !password) {
    return res.status(400).json({
      error: 'Isi Username & Password AQW (atau pilih karakter Vault yang sudah menyimpan password).',
    })
  }

  try {
    const report = await verifyQuestIdsLive({
      username,
      password,
      preferredServer: server,
      questIds: requestedIds,
    })
    report.results = report.results.map((r) => ({
      ...r,
      used_in: Array.from(usageMap.get(r.quest_id) || []),
    }))
    res.json(report)
  } catch (err) {
    res.status(502).json({ error: `Gagal verifikasi quest ID: ${err.message}` })
  }
})

router.get('/library', (_req, res) => {
  res.json({ files: listAkiwekLibraryFiles() })
})

router.post('/library', (req, res) => {
  const relPath = String(req.body?.path || req.body?.filename || '').trim()
  const content = String(req.body?.content || '')
  if (!relPath) return res.status(400).json({ error: 'Path file library .cs wajib diisi.' })
  if (content.length > 4 * 1024 * 1024) return res.status(400).json({ error: 'Ukuran file maksimal 4 MB.' })
  try {
    const saved = saveAkiwekLibraryFile(relPath, content)
    res.status(201).json({ ok: true, file: saved })
  } catch (err) {
    res.status(400).json({ error: err.message })
  }
})

router.delete('/library', (req, res) => {
  try {
    const ok = deleteAkiwekLibraryFile(String(req.query?.path || req.body?.path || ''))
    res.json({ ok })
  } catch (err) {
    res.status(400).json({ error: err.message })
  }
})

router.post('/library/import', (req, res) => {
  try {
    const relPath = String(req.body?.path || '').replace(/^scripts\//i, '')
    const root = getAkiwekLibraryDir()
    const target = path.resolve(root, relPath)
    if (!target.startsWith(path.resolve(root) + path.sep) || !fs.existsSync(target)) {
      return res.status(404).json({ error: 'File .cs tidak ditemukan di library.' })
    }
    const content = fs.readFileSync(target, 'utf8')
    const baseName = path.basename(target, '.cs')
    const check = checkAkiwekScript(content, path.basename(target))
    res.json({ filename: path.basename(target), name: baseName, content, check })
  } catch (err) {
    res.status(400).json({ error: err.message })
  }
})

router.post('/check', (req, res) => {
  const rawContent = String(req.body?.raw_content || '')
  const filename = String(req.body?.filename || 'script.gbot')
  if (rawContent.length > 4 * 1024 * 1024) {
    return res.status(400).json({ ok: false, rejected: true, reason: 'Ukuran file maksimal 4 MB.' })
  }
  if (!/\.(gbot|json|txt|cs)$/i.test(filename)) {
    return res.status(400).json({ ok: false, rejected: true, reason: 'Pilih file .gbot, .json, .txt, atau .cs.' })
  }
  if (isAkiwekSource(rawContent, filename)) {
    try {
      const report = checkAkiwekScript(rawContent, filename.endsWith('.cs') ? filename : `${filename}.cs`)
      return res.status(report.ok ? 200 : 422).json({
        ...report,
        rejected: !report.ok,
        filename,
      })
    } catch (err) {
      return res.status(422).json({
        ok: false,
        rejected: true,
        source_format: 'akiwek-cs',
        reason: err.message,
        unsupported: [],
        broken_jumps: [],
        warnings: [],
        suggestions: [],
        diagnostics: [{ severity: 'error', id: 'AKIWEK999', file: filename, line: 1, column: 1, message: err.message }],
        filename,
      })
    }
  }
  const report = analyzeGbotReport(rawContent)
  res.status(report.ok ? 200 : 422).json({
    ...report,
    rejected: !report.ok,
    filename,
  })
})

router.get('/:id', (req, res) => {
  const row = db
    .prepare('SELECT * FROM scripts WHERE id = ? AND user_id = ?')
    .get(Number(req.params.id), req.user.id)
  if (!row) return res.status(404).json({ error: 'Script tidak ditemukan.' })
  res.json({ script: formatScript(row, true) })
})

router.post('/', (req, res) => {
  const name = String(req.body?.name || '').trim()
  const description = String(req.body?.description || '').trim()
  const category = SCRIPT_CATEGORIES.includes(req.body?.category)
    ? req.body.category
    : inferScriptCategory(name, description)
  const rawContent = String(req.body?.raw_content || '')
  const filename = String(req.body?.filename || '')
  if (!name) return res.status(400).json({ error: 'Nama script wajib diisi.' })

  let sourceFormat = 'simple-json'
  let commandsJson = '[]'
  let commandCount = 0
  let akiwekMetaJson = '{}'

  if (req.body?.source_format === 'akiwek-cs' || isAkiwekSource(rawContent, filename || `${name}.gbot`)) {
    try {
      const rep = checkAkiwekScript(rawContent, filename || `${name}.cs`)
      if (!rep.ok) return res.status(400).json({ error: rep.reason || 'Kompilasi C# Akiwek gagal.' })
      sourceFormat = 'akiwek-cs'
      commandCount = 1
      akiwekMetaJson = JSON.stringify({
        mainType: rep.mainType,
        includes: rep.includes,
        options: rep.options,
        dontPreconfigure: rep.dontPreconfigure,
      })
    } catch (err) {
      return res.status(400).json({ error: err.message })
    }
  } else {
    try {
      const parsed = parseGbot(rawContent)
      sourceFormat = parsed.meta.format
      commandsJson = JSON.stringify(parsed.commands)
      commandCount = parsed.commands.length
    } catch (err) {
      return res.status(400).json({ error: err.message })
    }
  }

  const now = new Date().toISOString()
  const info = db
    .prepare(`
      INSERT INTO scripts (user_id, name, category, description, source_format, raw_content, commands_json, command_count, akiwek_meta_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      req.user.id,
      name,
      category,
      description,
      sourceFormat,
      rawContent,
      commandsJson,
      commandCount,
      akiwekMetaJson,
      now,
      now,
    )

  const created = db.prepare('SELECT * FROM scripts WHERE id = ?').get(Number(info.lastInsertRowid))
  res.status(201).json({ script: formatScript(created, true) })
})

router.patch('/:id', (req, res) => {
  const row = db
    .prepare('SELECT * FROM scripts WHERE id = ? AND user_id = ?')
    .get(Number(req.params.id), req.user.id)
  if (!row) return res.status(404).json({ error: 'Script tidak ditemukan.' })

  const name = req.body?.name !== undefined ? String(req.body.name).trim() : row.name
  const description = req.body?.description !== undefined ? String(req.body.description).trim() : row.description
  const category = req.body?.category !== undefined
    ? (SCRIPT_CATEGORIES.includes(req.body.category) ? req.body.category : 'Custom')
    : (row.category || inferScriptCategory(name, description))
  const rawContent = req.body?.raw_content !== undefined ? String(req.body.raw_content) : row.raw_content

  if (!name) return res.status(400).json({ error: 'Nama script wajib diisi.' })

  let sourceFormat = row.source_format
  let commandsJson = row.commands_json
  let commandCount = row.command_count
  let akiwekMetaJson = row.akiwek_meta_json || '{}'

  if (req.body?.raw_content !== undefined || req.body?.source_format === 'akiwek-cs') {
    if (req.body?.source_format === 'akiwek-cs' || row.source_format === 'akiwek-cs' || isAkiwekSource(rawContent, `${name}.gbot`)) {
      try {
        const rep = checkAkiwekScript(rawContent, `${name}.cs`)
        if (!rep.ok) return res.status(400).json({ error: rep.reason || 'Kompilasi C# Akiwek gagal.' })
        sourceFormat = 'akiwek-cs'
        commandsJson = '[]'
        commandCount = 1
        akiwekMetaJson = JSON.stringify({
          mainType: rep.mainType,
          includes: rep.includes,
          options: rep.options,
          dontPreconfigure: rep.dontPreconfigure,
        })
      } catch (err) {
        return res.status(400).json({ error: err.message })
      }
    } else {
      try {
        const parsed = parseGbot(rawContent)
        sourceFormat = parsed.meta.format
        commandsJson = JSON.stringify(parsed.commands)
        commandCount = parsed.commands.length
        akiwekMetaJson = '{}'
      } catch (err) {
        return res.status(400).json({ error: err.message })
      }
    }
  }

  db.prepare(`
    UPDATE scripts
    SET name = ?, category = ?, description = ?, source_format = ?, raw_content = ?, commands_json = ?, command_count = ?, akiwek_meta_json = ?, updated_at = ?
    WHERE id = ?
  `).run(
    name,
    category,
    description,
    sourceFormat,
    rawContent,
    commandsJson,
    commandCount,
    akiwekMetaJson,
    new Date().toISOString(),
    row.id,
  )

  const updated = db.prepare('SELECT * FROM scripts WHERE id = ?').get(row.id)
  res.json({ script: formatScript(updated, true) })
})

router.delete('/:id', (req, res) => {
  const row = db
    .prepare('SELECT id FROM scripts WHERE id = ? AND user_id = ?')
    .get(Number(req.params.id), req.user.id)
  if (!row) return res.status(404).json({ error: 'Script tidak ditemukan.' })
  db.prepare('DELETE FROM scripts WHERE id = ?').run(row.id)
  res.json({ ok: true })
})

export default router
