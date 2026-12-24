import { db } from './db.js'
import { decryptSecret, encryptSecret } from './crypto.js'

export const DEFAULT_NOTIFY_EVENTS = {
  class_unlocked: true,
  rank10: true,
  rare_drop: true,
  bot_stopped: true,
  watchdog_hop: true,
  gold_cap: true,
  bag_full: true,
}

const EVENT_COLORS = {
  class_unlocked: 0x22c55e,
  rank10: 0xe6b333,
  rare_drop: 0x38bdf8,
  bot_stopped: 0x94a3b8,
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

export function getPublicNotificationSettings(userId) {
  const s = getRawNotificationSettings(userId)
  const discordPreview = s.discord_webhook_url
    ? `${s.discord_webhook_url.slice(0, 38)}...${s.discord_webhook_url.slice(-6)}`
    : ''
  const telegramPreview = s.telegram_bot_token
    ? `${s.telegram_bot_token.slice(0, 6)}...${s.telegram_bot_token.slice(-4)}`
    : ''
  return {
    has_discord: Boolean(s.discord_webhook_url),
    discord_preview: discordPreview,
    has_telegram: Boolean(s.telegram_bot_token),
    telegram_preview: telegramPreview,
    telegram_chat_id: s.telegram_chat_id,
    events: s.events,
    updated_at: s.updated_at,
  }
}

export function saveNotificationSettings(userId, input = {}) {
  const current = getRawNotificationSettings(userId)
  let discordUrl = current.discord_webhook_url
  let telegramToken = current.telegram_bot_token
  let telegramChatId = current.telegram_chat_id

  if (input.clear_discord) discordUrl = ''
  else if (typeof input.discord_webhook_url === 'string' && input.discord_webhook_url.trim()) {
    const candidate = input.discord_webhook_url.trim()
    if (!/^https:\/\/(discord\.com|discordapp\.com|canary\.discord\.com|ptb\.discord\.com)\/api\/webhooks\//i.test(candidate)) {
      throw new Error('URL Discord Webhook harus diawali https://discord.com/api/webhooks/...')
    }
    discordUrl = candidate
  }

  if (input.clear_telegram) {
    telegramToken = ''
    telegramChatId = ''
  } else {
    if (typeof input.telegram_bot_token === 'string' && input.telegram_bot_token.trim()) {
      telegramToken = input.telegram_bot_token.trim()
    }
    if (typeof input.telegram_chat_id === 'string') {
      telegramChatId = input.telegram_chat_id.trim()
    }
  }

  const events = { ...DEFAULT_NOTIFY_EVENTS }
  if (input.events && typeof input.events === 'object') {
    for (const k of Object.keys(DEFAULT_NOTIFY_EVENTS)) {
      if (input.events[k] !== undefined) events[k] = Boolean(input.events[k])
    }
  } else {
    Object.assign(events, current.events)
  }

  const now = new Date().toISOString()
  const existing = db
    .prepare('SELECT id FROM notification_settings WHERE user_id = ?')
    .get(Number(userId))
  if (existing) {
    db.prepare(`
      UPDATE notification_settings
      SET discord_webhook_enc = ?, telegram_token_enc = ?, telegram_chat_id = ?, events_json = ?, updated_at = ?
      WHERE user_id = ?
    `).run(
      discordUrl ? encryptSecret(discordUrl) : '',
      telegramToken ? encryptSecret(telegramToken) : '',
      telegramChatId,
      JSON.stringify(events),
      now,
      Number(userId),
    )
  } else {
    db.prepare(`
      INSERT INTO notification_settings (user_id, discord_webhook_enc, telegram_token_enc, telegram_chat_id, events_json, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      Number(userId),
      discordUrl ? encryptSecret(discordUrl) : '',
      telegramToken ? encryptSecret(telegramToken) : '',
      telegramChatId,
      JSON.stringify(events),
      now,
    )
  }

  return getPublicNotificationSettings(userId)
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

  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: 'AQW Bot Panel',
      embeds: [
        {
          title: String(title || 'AQW Bot Notification'),
          description: String(message || ''),
          color: EVENT_COLORS[eventType] || 0xe6b333,
          fields: fields.slice(0, 8),
          timestamp: new Date().toISOString(),
        },
      ],
    }),
    signal: AbortSignal.timeout(6000),
  })
  if (!res.ok) {
    throw new Error(`Discord HTTP ${res.status}`)
  }
}

async function postTelegram(botToken, chatId, { title, message, botLabel }) {
  const lines = [`<b>${escapeHtml(title || 'AQW Bot')}</b>`]
  if (botLabel) lines.push(`Bot: <code>${escapeHtml(botLabel)}</code>`)
  if (message) lines.push(escapeHtml(message))

  const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text: lines.join('\n'),
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    }),
    signal: AbortSignal.timeout(6000),
  })
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new Error(`Telegram HTTP ${res.status}: ${body.slice(0, 120)}`)
  }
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
    title: 'Test Alert — AQW Bot Panel',
    message: 'Koneksi webhook berhasil! Notifikasi drop, Rank 10, class unlock, dan watchdog akan dikirim ke sini.',
    botLabel: 'System Test',
    details: { Waktu: new Date().toISOString() },
  })
}
