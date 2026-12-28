import { db } from './db.js'
import { decryptSecret, encryptSecret } from './crypto.js'

export const DEFAULT_NOTIFY_EVENTS = {
  class_unlocked: true,
  rank10: true,
  rare_drop: true,
  bot_stopped: true,
  schedule_started: true,
  watchdog_hop: true,
  gold_cap: true,
  bag_full: true,
}

const EVENT_COLORS = {
  class_unlocked: 0x22c55e,
  rank10: 0xe6b333,
  rare_drop: 0x38bdf8,
  bot_stopped: 0x94a3b8,
  schedule_started: 0x22c55e,
  watchdog_hop: 0xf59e0b,
  gold_cap: 0xef4444,
  bag_full: 0xf97316,
  test: 0xe6b333,
}

const cooldownMap = new Map()
const COOLDOWN_MS_BY_EVENT = {
  gold_cap: 5 * 60 * 1000,
  bag_full: 5 * 60 * 1000,
}

function parseEvents(raw) {
  try {
    const parsed = JSON.parse(raw || '{}')
    return { ...DEFAULT_NOTIFY_EVENTS, ...parsed }
  } catch {
    return { ...DEFAULT_NOTIFY_EVENTS }
  }
}

function safeDecrypt(raw) {
  if (!raw) return ''
  try {
    return decryptSecret(raw)
  } catch {
    return ''
  }
}

export function getRawNotificationSettings(userId) {
  const row = db
    .prepare('SELECT * FROM notification_settings WHERE user_id = ?')
    .get(Number(userId))
  if (!row) {
    return {
      user_id: Number(userId),
      discord_webhook_url: '',
      telegram_bot_token: '',
      telegram_chat_id: '',
      events: { ...DEFAULT_NOTIFY_EVENTS },
      updated_at: null,
    }
  }
  return {
    user_id: row.user_id,
    discord_webhook_url: safeDecrypt(row.discord_webhook_enc),
    telegram_bot_token: safeDecrypt(row.telegram_token_enc),
    telegram_chat_id: String(row.telegram_chat_id || ''),
    events: parseEvents(row.events_json),
    updated_at: row.updated_at,
  }
}

const DISCORD_HOSTS = new Set(['discord.com', 'discordapp.com', 'canary.discord.com', 'ptb.discord.com'])
const DISCORD_PATH = /^\/api(?:\/v[0-9]+)?\/webhooks\/[0-9]+\/[A-Za-z0-9_-]+$/
const TELEGRAM_TOKEN = /^[0-9]+:[A-Za-z0-9_-]+$/

function parseDiscordWebhook(raw) {
  let url
  try {
    url = new URL(raw)
  } catch {
    throw new Error('URL webhook Discord tidak valid.')
  }
  if (url.protocol !== 'https:' || !DISCORD_HOSTS.has(url.hostname) || url.port ||
      url.username || url.password || url.hash || !DISCORD_PATH.test(url.pathname)) {
    throw new Error('URL webhook Discord harus memakai HTTPS dan path /api/webhooks/ID/TOKEN.')
  }
  return url
}

export function getPublicNotificationSettings(userId) {
  const row = db.prepare('SELECT * FROM notification_settings WHERE user_id = ?').get(userId)
  return {
    has_discord: Boolean(row?.discord_webhook_enc),
    discord_preview: row?.discord_webhook_enc ? '••••••••' : '',
    has_telegram: Boolean(row?.telegram_token_enc),
    telegram_preview: row?.telegram_token_enc ? '••••••••' : '',
    telegram_chat_id: row?.telegram_chat_id || '',
    events: parseEvents(row?.events_json),
    updated_at: row?.updated_at || null,
  }
}

export function saveNotificationSettings(userId, input = {}) {
  const current = db.prepare('SELECT * FROM notification_settings WHERE user_id = ?').get(userId)
  let discordCiphertext = current?.discord_webhook_enc || ''
  let telegramCiphertext = current?.telegram_token_enc || ''
  let telegramChatId = current?.telegram_chat_id || ''

  if (input.clear_discord) discordCiphertext = ''
  else if (typeof input.discord_webhook_url === 'string' && input.discord_webhook_url.trim()) {
    discordCiphertext = encryptSecret(parseDiscordWebhook(input.discord_webhook_url.trim()).href)
  }

  if (input.clear_telegram) {
    telegramCiphertext = ''
    telegramChatId = ''
  } else {
    if (typeof input.telegram_bot_token === 'string' && input.telegram_bot_token.trim()) {
      const token = input.telegram_bot_token.trim()
      if (!TELEGRAM_TOKEN.test(token)) throw new Error('Token bot Telegram tidak valid.')
      telegramCiphertext = encryptSecret(token)
    }
    if (typeof input.telegram_chat_id === 'string') telegramChatId = input.telegram_chat_id.trim()
  }

  const events = parseEvents(current?.events_json)
  if (input.events && typeof input.events === 'object') {
    for (const key of Object.keys(DEFAULT_NOTIFY_EVENTS)) {
      if (typeof input.events[key] === 'boolean') events[key] = input.events[key]
    }
  }

  db.prepare(`
    INSERT INTO notification_settings (user_id, discord_webhook_enc, telegram_token_enc, telegram_chat_id, events_json, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET discord_webhook_enc = excluded.discord_webhook_enc,
      telegram_token_enc = excluded.telegram_token_enc, telegram_chat_id = excluded.telegram_chat_id,
      events_json = excluded.events_json, updated_at = excluded.updated_at
  `).run(userId, discordCiphertext, telegramCiphertext, telegramChatId, JSON.stringify(events), new Date().toISOString())

  return getPublicNotificationSettings(userId)
}

async function postNotification(url, body, channel) {
  let response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(6000),
    })
  } catch {
    throw new Error(`${channel} gagal dihubungi atau pengiriman melewati batas waktu.`)
  }
  await response.body?.cancel().catch(() => {})
  if (!response.ok) throw new Error(`${channel} HTTP ${response.status}`)
}

async function postDiscord(webhookUrl, { eventType, title, message, botLabel, details }) {
  const fields = []
  if (botLabel) fields.push({ name: 'Bot', value: String(botLabel), inline: true })
  if (eventType) fields.push({ name: 'Event', value: String(eventType), inline: true })
  if (details && typeof details === 'object') {
    for (const [k, v] of Object.entries(details)) {
      if (v === undefined || v === null || v === '') continue
      fields.push({ name: String(k), value: String(v).slice(0, 200), inline: true })
    }
  }

  await postNotification(parseDiscordWebhook(webhookUrl), {
    username: 'AQW Bot Panel',
    allowed_mentions: { parse: [] },
    embeds: [
      {
        title: String(title || 'AQW Bot Notification').slice(0, 256),
        description: String(message || '').slice(0, 4096),
        color: EVENT_COLORS[eventType] || 0xe6b333,
        fields: fields.slice(0, 8),
        timestamp: new Date().toISOString(),
      },
    ],
  }, 'Discord')
}

async function postTelegram(botToken, chatId, { title, message, botLabel }) {
  if (!TELEGRAM_TOKEN.test(botToken)) throw new Error('Token bot Telegram tidak valid.')
  const lines = [`<b>${escapeHtml(title || 'AQW Bot')}</b>`]
  if (botLabel) lines.push(`Bot: <code>${escapeHtml(botLabel)}</code>`)
  if (message) lines.push(escapeHtml(message))

  await postNotification(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    chat_id: chatId,
    text: lines.join('\n'),
    parse_mode: 'HTML',
    disable_web_page_preview: true,
  }, 'Telegram')
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

export async function notifyEvent(userId, eventType, payload = {}) {
  const settings = getRawNotificationSettings(userId)
  if (!settings.discord_webhook_url && !(settings.telegram_bot_token && settings.telegram_chat_id)) {
    return { sent: false, skipped: 'no_channels' }
  }
  if (eventType !== 'test' && !settings.events[eventType]) {
    return { sent: false, skipped: 'event_disabled' }
  }

  const cdMs = COOLDOWN_MS_BY_EVENT[eventType] || 0
  if (cdMs > 0) {
    const key = `${userId}:${payload.botId || 0}:${eventType}`
    const last = cooldownMap.get(key) || 0
    if (Date.now() - last < cdMs) {
      return { sent: false, skipped: 'cooldown' }
    }
    cooldownMap.set(key, Date.now())
  }

  const out = {
    sent: false,
    discord: { attempted: false, ok: false, error: null },
    telegram: { attempted: false, ok: false, error: null },
  }

  if (settings.discord_webhook_url) {
    out.discord.attempted = true
    try {
      await postDiscord(settings.discord_webhook_url, { eventType, ...payload })
      out.discord.ok = true
      out.sent = true
    } catch (err) {
      out.discord.error = err.message
    }
  }

  if (settings.telegram_bot_token && settings.telegram_chat_id) {
    out.telegram.attempted = true
    try {
      await postTelegram(settings.telegram_bot_token, settings.telegram_chat_id, payload)
      out.telegram.ok = true
      out.sent = true
    } catch (err) {
      out.telegram.error = err.message
    }
  }

  return out
}

export async function sendTestNotification(userId) {
  return notifyEvent(userId, 'test', {
    title: 'Test Alert â€” AQW Bot Panel',
    message: 'Koneksi webhook berhasil! Notifikasi drop, Rank 10, class unlock, dan watchdog akan dikirim ke sini.',
    botLabel: 'System Test',
    details: { Waktu: new Date().toISOString() },
  })
}
