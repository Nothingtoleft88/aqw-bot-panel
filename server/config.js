import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
export const ROOT_DIR = path.resolve(__dirname, '..')
export const DATA_DIR = path.join(ROOT_DIR, 'data')
export const DIST_DIR = path.join(ROOT_DIR, 'dist')

function loadEnvFile() {
  const envPath = path.join(ROOT_DIR, '.env')
  if (!fs.existsSync(envPath)) return
  const raw = fs.readFileSync(envPath, 'utf8')
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq === -1) continue
    const key = trimmed.slice(0, eq).trim()
    let val = trimmed.slice(eq + 1).trim()
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1)
    }
    if (!(key in process.env)) {
      process.env[key] = val
    }
  }
}

loadEnvFile()
fs.mkdirSync(DATA_DIR, { recursive: true })

function loadOrCreateSecret() {
  const envSecret = process.env.APP_SECRET?.trim()
  if (envSecret && envSecret.length >= 32) {
    return crypto.createHash('sha256').update(envSecret).digest()
  }
  const secretPath = path.join(DATA_DIR, '.secret.key')
  if (fs.existsSync(secretPath)) {
    const hex = fs.readFileSync(secretPath, 'utf8').trim()
    if (/^[0-9a-f]{64}$/i.test(hex)) {
      return Buffer.from(hex, 'hex')
    }
  }
  const generated = crypto.randomBytes(32)
  fs.writeFileSync(secretPath, generated.toString('hex'), { mode: 0o600 })
  return generated
}

export const config = {
  port: Number.parseInt(process.env.PANEL_PORT || '3100', 10),
  host: process.env.HOST || '127.0.0.1',
  dbPath: process.env.DB_PATH || path.join(DATA_DIR, 'panel.db'),
  secretKey: loadOrCreateSecret(),
  sessionCookieName: 'aqw_panel_session',
  sessionTtlMs: 1000 * 60 * 60 * 24 * 14,
  adminUsername: process.env.ADMIN_USERNAME || 'operator',
  adminEmail: process.env.ADMIN_EMAIL || 'operator@local.dev',
  adminPassword: process.env.ADMIN_PASSWORD || 'changeme123',
  allowRegister: String(process.env.ALLOW_REGISTER || 'false').toLowerCase() === 'true',
  seedSampleData: String(process.env.SEED_SAMPLE_DATA ?? 'true').toLowerCase() !== 'false',
  demoHint: String(process.env.DEMO_HINT ?? 'true').toLowerCase() !== 'false',
  engineMode:
    process.env.ENGINE_MODE === 'external'
      ? 'external'
      : process.env.ENGINE_MODE === 'simulator'
        ? 'simulator'
        : 'live',
  aqwLoginUrl: process.env.AQW_LOGIN_URL || 'https://game.aq.com/game/api/login/now',
  externalWorkerUrl: process.env.EXTERNAL_WORKER_URL || '',
  externalWorkerToken: process.env.EXTERNAL_WORKER_TOKEN || '',
}
