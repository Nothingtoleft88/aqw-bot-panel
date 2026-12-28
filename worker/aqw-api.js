/**
 * HTTP login client for AdventureQuest Worlds (game.aq.com).
 * Configurable via AQW_LOGIN_URL for testing against a local mock or future API shifts.
 * Handles both nested (`data.login`) and flat top-level response formats.
 */
export async function aqwHttpLogin({ username, password, loginUrl, timeoutMs = 15000, signal }) {
  const url = loginUrl || process.env.AQW_LOGIN_URL || 'https://game.aq.com/game/api/login/now'
  if (!username || !password) {
    throw new Error('Username dan password AQW wajib diisi untuk mode external.')
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AQWBotPanel/1.0',
    },
    body: JSON.stringify({
      user: username,
      pass: password,
      option: 1,
    }),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
  })

  if (!res.ok) {
    throw new Error(`AQW login API HTTP ${res.status}`)
  }

  const data = await res.json()
  const login = data?.login && typeof data.login === 'object' ? data.login : data
  const rawSuccess = login?.bSuccess ?? data?.bSuccess
  const isOk = rawSuccess === 1 || rawSuccess === '1' || rawSuccess === true

  if (!isOk) {
    const msg =
      login?.sMsg ||
      data?.sMsg ||
      data?.message ||
      data?.error ||
      `Login AQW gagal (bSuccess=${String(rawSuccess)}).`
    throw new Error(String(msg).replaceAll(String(password), '[REDACTED]'))
  }

  const token = String(login.sToken ?? login.strToken ?? data?.sToken ?? '')
  if (!token) throw new Error('Login AQW tidak mengembalikan token sesi.')

  const rawServers = Array.isArray(data?.servers)
    ? data.servers
    : Array.isArray(login?.servers)
      ? login.servers
      : []

  const servers = rawServers.map((s) => ({
    name: String(s.sName || ''),
    ip: String(s.sIP || ''),
    port: Number(s.iPort || 5588),
    count: Number(s.iCount || 0),
    max: Number(s.iMax || 1500),
    online: Boolean(Number(s.bOnline ?? 1)),
    upgradeOnly: Boolean(Number(s.bUpg ?? 0)),
    chatMode: Number(s.iChat || 0),
  }))

  return {
    userId: String(login.userid ?? login.UserID ?? data?.userid ?? ''),
    username: String(login.unm ?? login.strUsername ?? username),
    token,
    access: Number(login.iAccess ?? 0),
    upgradeDays: Number(login.iUpgDays ?? 0),
    servers,
  }
}
