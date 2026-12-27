import { Router } from 'express'
import { db } from '../db.js'
import { encryptSecret } from '../crypto.js'
import { buildInitialInventory } from '../data/items.js'
import { buildInitialReputation } from '../data/factions.js'
import { requireAuth } from './auth.js'

const router = Router()
router.use(requireAuth)

function publicCharacter(row) {
  return {
    id: row.id,
    username: row.username,
    note: row.note,
    gold: row.gold,
    acs: row.acs,
    has_password: Boolean(row.password_enc),
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

function hasActiveBot(characterId) {
  return Boolean(db.prepare(`
    SELECT 1 FROM bot_runs WHERE character_id = ? AND state = 'running'
    UNION ALL
    SELECT 1 FROM bots WHERE character_id = ? AND status = 'running'
    LIMIT 1
  `).get(characterId, characterId))
}

router.get('/', (req, res) => {
  const rows = db
    .prepare('SELECT * FROM characters WHERE user_id = ? ORDER BY username ASC')
    .all(req.user.id)
  res.json({ characters: rows.map(publicCharacter) })
})

router.post('/', (req, res) => {
  const username = String(req.body?.username || '').trim()
  const password = String(req.body?.password || '')
  const note = String(req.body?.note || '').trim()

  if (!username) return res.status(400).json({ error: 'Username karakter AQW wajib diisi.' })

  const now = new Date().toISOString()
  const info = db
    .prepare(`
      INSERT INTO characters (user_id, username, password_enc, note, gold, acs, inventory_json, reputation_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, 0, 0, ?, ?, ?, ?)
    `)
    .run(
      req.user.id,
      username,
      password ? encryptSecret(password) : '',
      note,
      JSON.stringify(buildInitialInventory().slice(0, 6)),
      JSON.stringify(buildInitialReputation()),
      now,
      now,
    )

  const created = db.prepare('SELECT * FROM characters WHERE id = ?').get(Number(info.lastInsertRowid))
  res.status(201).json({ character: publicCharacter(created) })
})

router.patch('/:id', (req, res) => {
  const row = db
    .prepare('SELECT * FROM characters WHERE id = ? AND user_id = ?')
    .get(Number(req.params.id), req.user.id)
  if (!row) return res.status(404).json({ error: 'Akun karakter tidak ditemukan.' })

  const username = req.body?.username !== undefined ? String(req.body.username).trim() : row.username
  const note = req.body?.note !== undefined ? String(req.body.note).trim() : row.note
  const passwordEnc =
    typeof req.body?.password === 'string' && req.body.password.length > 0
      ? encryptSecret(req.body.password)
      : row.password_enc

  if (!username) return res.status(400).json({ error: 'Username karakter wajib diisi.' })

  db.prepare(`
    UPDATE characters
    SET username = ?, password_enc = ?, note = ?, updated_at = ?
    WHERE id = ?
  `).run(username, passwordEnc, note, new Date().toISOString(), row.id)

  const updated = db.prepare('SELECT * FROM characters WHERE id = ?').get(row.id)
  res.json({ character: publicCharacter(updated) })
})

router.delete('/:id', (req, res) => {
  const row = db
    .prepare('SELECT id FROM characters WHERE id = ? AND user_id = ?')
    .get(Number(req.params.id), req.user.id)
  if (!row) return res.status(404).json({ error: 'Akun karakter tidak ditemukan.' })
  if (hasActiveBot(row.id)) return res.status(409).json({ error: 'Hentikan bot sebelum menghapus karakter.' })
  db.prepare('DELETE FROM characters WHERE id = ?').run(row.id)
  res.json({ ok: true })
})

export default router
