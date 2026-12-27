import { Router } from 'express'
import { db } from '../db.js'
import { config } from '../config.js'
import { createSessionToken, hashPassword, hashToken, verifyPassword } from '../crypto.js'

function parseCookies(header) {
  const out = {}
  if (!header) return out
  for (const part of header.split(';')) {
    const idx = part.indexOf('=')
    if (idx === -1) continue
    const k = part.slice(0, idx).trim()
    const v = part.slice(idx + 1).trim()
    try {
      out[k] = decodeURIComponent(v)
    } catch {
      // Ignore autofill or proxy cookies with malformed encoding.
    }
  }
  return out
}

export function extractToken(req) {
  const auth = req.headers.authorization || ''
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim()
  const cookies = parseCookies(req.headers.cookie)
  return cookies[config.sessionCookieName] || ''
}

export function publicUser(row) {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    name: row.name,
    is_admin: Boolean(row.is_admin),
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

export function requireAuth(req, res, next) {
  const token = extractToken(req)
  if (!token) return res.status(401).json({ error: 'Belum login.' })
  const tokenHash = hashToken(token)
  const session = db
    .prepare('SELECT * FROM sessions WHERE token_hash = ? AND expires_at > ?')
    .get(tokenHash, Date.now())
  if (!session) return res.status(401).json({ error: 'Sesi tidak valid atau sudah habis.' })
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(session.user_id)
  if (!user) return res.status(401).json({ error: 'Akun tidak ditemukan.' })
  req.user = user
  req.sessionTokenHash = tokenHash
  next()
}

function issueSession(res, userId) {
  const token = createSessionToken()
  const now = Date.now()
  const expiresAt = now + config.sessionTtlMs
  db.prepare(
    'INSERT INTO sessions (user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?)',
  ).run(userId, hashToken(token), expiresAt, new Date(now).toISOString())

  res.setHeader(
    'Set-Cookie',
    `${config.sessionCookieName}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(config.sessionTtlMs / 1000)}`,
  )
  return token
}

const router = Router()

router.get('/config', (_req, res) => {
  res.json({
    allow_register: config.allowRegister,
    engine_mode: config.engineMode,
    quest_verifier: true,
    demo_hint: config.demoHint && config.engineMode === 'simulator' &&
      ['127.0.0.1', 'localhost', '::1'].includes(config.host) &&
      config.adminUsername === 'operator' && config.adminPassword === 'changeme123'
      ? { username: config.adminUsername, password: config.adminPassword }
      : null,
  })
})

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: publicUser(req.user) })
})

router.post('/login', (req, res) => {
  const identity = String(req.body?.identity || req.body?.username || req.body?.email || '').trim()
  const password = String(req.body?.password || '')
  if (!identity || !password) {
    return res.status(400).json({ error: 'Username/email dan password wajib diisi.' })
  }

  const user = db
    .prepare('SELECT * FROM users WHERE lower(username) = lower(?) OR lower(email) = lower(?)')
    .get(identity, identity)

  if (!user || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: 'Username atau password salah.' })
  }

  issueSession(res, user.id)
  res.json({ user: publicUser(user) })
})

router.post('/register', (req, res) => {
  if (!config.allowRegister) {
    return res.status(403).json({ error: 'Registrasi publik dimatikan. Aktifkan ALLOW_REGISTER=true di .env.' })
  }
  const username = String(req.body?.username || '').trim()
  const email = String(req.body?.email || '').trim().toLowerCase()
  const name = String(req.body?.name || username).trim()
  const password = String(req.body?.password || '')

  if (username.length < 3 || !/^[a-zA-Z0-9._-]+$/.test(username)) {
    return res.status(400).json({ error: 'Username minimal 3 karakter (huruf, angka, . _ -).' })
  }
  if (!email.includes('@')) {
    return res.status(400).json({ error: 'Email tidak valid.' })
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Password minimal 6 karakter.' })
  }

  const exists = db
    .prepare('SELECT id FROM users WHERE lower(username) = lower(?) OR lower(email) = lower(?)')
    .get(username, email)
  if (exists) {
    return res.status(409).json({ error: 'Username atau email sudah terdaftar.' })
  }

  const now = new Date().toISOString()
  const info = db
    .prepare(
      'INSERT INTO users (username, email, name, password_hash, is_admin, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)',
    )
    .run(username, email, name, hashPassword(password), now, now)
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(info.lastInsertRowid))
  issueSession(res, user.id)
  res.status(201).json({ user: publicUser(user) })
})

router.post('/logout', (req, res) => {
  const token = extractToken(req)
  if (token) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token))
  }
  res.setHeader(
    'Set-Cookie',
    `${config.sessionCookieName}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`,
  )
  res.json({ ok: true })
})

router.patch('/profile', requireAuth, (req, res) => {
  const name = String(req.body?.name || '').trim()
  const email = String(req.body?.email || req.user.email).trim().toLowerCase()
  if (!name) return res.status(400).json({ error: 'Nama wajib diisi.' })
  if (!email.includes('@')) return res.status(400).json({ error: 'Email tidak valid.' })

  const dup = db
    .prepare('SELECT id FROM users WHERE lower(email) = lower(?) AND id != ?')
    .get(email, req.user.id)
  if (dup) return res.status(409).json({ error: 'Email sudah dipakai akun lain.' })

  const now = new Date().toISOString()
  db.prepare('UPDATE users SET name = ?, email = ?, updated_at = ? WHERE id = ?').run(
    name,
    email,
    now,
    req.user.id,
  )
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id)
  res.json({ user: publicUser(updated) })
})

router.patch('/password', requireAuth, (req, res) => {
  const currentPassword = String(req.body?.current_password || '')
  const newPassword = String(req.body?.new_password || '')
  if (!verifyPassword(currentPassword, req.user.password_hash)) {
    return res.status(400).json({ error: 'Password lama tidak cocok.' })
  }
  if (newPassword.length < 6) {
    return res.status(400).json({ error: 'Password baru minimal 6 karakter.' })
  }
  db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
    hashPassword(newPassword),
    new Date().toISOString(),
    req.user.id,
  )
  // Invalidate other sessions
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(
    req.user.id,
    req.sessionTokenHash,
  )
  res.json({ ok: true })
})

export default router
