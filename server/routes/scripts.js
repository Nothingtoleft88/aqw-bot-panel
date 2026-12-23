import { Router } from 'express'
import { db } from '../db.js'
import { inferScriptCategory, parseGbot, SCRIPT_CATEGORIES } from '../gbot.js'
import { requireAuth } from './auth.js'

const router = Router()
router.use(requireAuth)

function formatScript(row, includeRaw = false) {
  let commands = []
  try {
    commands = JSON.parse(row.commands_json)
  } catch {
    commands = []
  }
  const base = {
    id: row.id,
    name: row.name,
    category: row.category || inferScriptCategory(row.name, row.description),
    description: row.description,
    source_format: row.source_format,
    command_count: row.command_count,
    commands,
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
  res.json({ scripts: rows.map((r) => formatScript(r, false)), categories: SCRIPT_CATEGORIES })
})

router.post('/check', (req, res) => {
  const rawContent = String(req.body?.raw_content || '')
  const filename = String(req.body?.filename || 'script.gbot')
  if (rawContent.length > 1024 * 1024) {
    return res.status(400).json({ rejected: true, reason: 'Ukuran file maksimal 1 MB.' })
  }
  if (!/\.(gbot|json|txt)$/i.test(filename)) {
    return res.status(400).json({ rejected: true, reason: 'Pilih file .gbot, .json, atau .txt.' })
  }
  try {
    const parsed = parseGbot(rawContent)
    res.json({
      ok: true,
      rejected: false,
      filename,
      format: parsed.meta.format,
      command_count: parsed.commands.length,
      commands: parsed.commands.slice(0, 20),
    })
  } catch (err) {
    res.status(422).json({
      ok: false,
      rejected: true,
      reason: err.message,
    })
  }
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
  if (!name) return res.status(400).json({ error: 'Nama script wajib diisi.' })

  let parsed
  try {
    parsed = parseGbot(rawContent)
  } catch (err) {
    return res.status(400).json({ error: err.message })
  }

  const now = new Date().toISOString()
  const info = db
    .prepare(`
      INSERT INTO scripts (user_id, name, category, description, source_format, raw_content, commands_json, command_count, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      req.user.id,
      name,
      category,
      description,
      parsed.meta.format,
      rawContent,
      JSON.stringify(parsed.commands),
      parsed.commands.length,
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

  let parsed
  try {
    parsed = parseGbot(rawContent)
  } catch (err) {
    return res.status(400).json({ error: err.message })
  }

  db.prepare(`
    UPDATE scripts
    SET name = ?, category = ?, description = ?, source_format = ?, raw_content = ?, commands_json = ?, command_count = ?, updated_at = ?
    WHERE id = ?
  `).run(
    name,
    category,
    description,
    parsed.meta.format,
    rawContent,
    JSON.stringify(parsed.commands),
    parsed.commands.length,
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
