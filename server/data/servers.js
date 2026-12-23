export const SERVERS = [
  { name: 'Artix', host: 'sock7.aq.com', port: 5588, count: 0, max: 1500, live: false, member: false, muted: false },
  { name: 'Gravelyn', host: 'sock7.aq.com', port: 5589, count: 0, max: 1500, live: false, member: false, muted: false },
  { name: 'Sir Ver', host: 'sock7.aq.com', port: 5590, count: 0, max: 1000, live: false, member: true, muted: false },
  { name: 'Sepulchure', host: 'sock7.aq.com', port: 5591, count: 0, max: 1500, live: false, member: false, muted: false },
  { name: 'Alteon', host: 'sock7.aq.com', port: 5592, count: 0, max: 1500, live: false, member: false, muted: false },
  { name: 'Yorumi', host: 'sock7.aq.com', port: 5593, count: 0, max: 1500, live: false, member: false, muted: false },
  { name: 'Twilly', host: 'sock7.aq.com', port: 5593, count: 0, max: 1000, live: false, member: false, muted: true },
  { name: 'Twig', host: 'sock8.aq.com', port: 5589, count: 0, max: 1000, live: false, member: false, muted: true },
  { name: 'Zorbak', host: 'sock7.aq.com', port: 5596, count: 0, max: 1000, live: false, member: false, muted: true },
  { name: 'Galanoth', host: 'sock7.aq.com', port: 5597, count: 0, max: 1500, live: false, member: false, muted: false },
  { name: 'Swordhaven (EU)', host: 'sock7.aq.com', port: 5598, count: 0, max: 1500, live: false, member: false, muted: false },
  { name: 'Safiria', host: 'sock7.aq.com', port: 5599, count: 0, max: 1500, live: false, member: false, muted: false },
  { name: 'Espada', host: 'sock7.aq.com', port: 5600, count: 0, max: 1500, live: false, member: false, muted: false },
]

const SERVERS_API_URL = process.env.AQW_SERVERS_URL || 'https://game.aq.com/game/api/data/servers'
const CACHE_TTL_MS = 30_000

let cachedServers = null
let cachedAt = 0

export async function fetchLiveServers(force = false) {
  const now = Date.now()
  if (!force && cachedServers && now - cachedAt < CACHE_TTL_MS) {
    return { servers: cachedServers, live: true, cached_at: new Date(cachedAt).toISOString() }
  }

  try {
    const res = await fetch(SERVERS_API_URL, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AQWBotPanel/1.0',
      },
      signal: AbortSignal.timeout(6000),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = await res.json()
    if (!Array.isArray(data) || data.length === 0) throw new Error('Empty server list')

    const mapped = data.map((s) => ({
      name: String(s.sName || ''),
      host: String(s.sIP || 'sock7.aq.com'),
      port: Number(s.iPort || 5588),
      count: Number(s.iCount || 0),
      max: Number(s.iMax || 1500),
      online: Boolean(Number(s.bOnline ?? 1)),
      live: true,
      member: Boolean(Number(s.bUpg ?? 0)),
      muted: Number(s.iChat ?? 2) === 0,
      lang: String(s.sLang || ''),
    })).filter((s) => s.name)

    cachedServers = mapped
    cachedAt = now
    return { servers: mapped, live: true, cached_at: new Date(cachedAt).toISOString() }
  } catch {
    return {
      servers: cachedServers || SERVERS,
      live: Boolean(cachedServers),
      cached_at: cachedAt ? new Date(cachedAt).toISOString() : null,
    }
  }
}
