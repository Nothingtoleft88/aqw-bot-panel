import { aqwHttpLogin } from './aqw-api.js'
import { SmartFoxClient } from './sfs-client.js'

const RANK_THRESHOLDS = [0, 900, 3600, 10000, 22500, 44100, 78400, 129600, 202500, 302500]

function mapType(raw) {
  const s = String(raw || '').toLowerCase()
  const lookup = {
    class: 'Class', armor: 'Armor', helm: 'Helm', cape: 'Cape',
    sword: 'Sword', axe: 'Axe', dagger: 'Dagger', mace: 'Mace',
    polearm: 'Polearm', staff: 'Staff', pet: 'Pet',
    'quest item': 'Quest Item', resource: 'Resource',
  }
  return lookup[s] || (raw ? String(raw) : 'Item')
}

function normalizeItem(raw, idx) {
  return {
    char_item_id: String(raw.CharItemID ?? raw.char_item_id ?? `ci-${idx}`),
    item_id: String(raw.ItemID ?? raw.item_id ?? idx),
    name: String(raw.sName ?? raw.name ?? 'Unknown Item'),
    type: mapType(raw.sType ?? raw.type),
    slot: String(raw.sES ?? raw.slot ?? ''),
    ac: Boolean(Number(raw.bCoins ?? raw.ac ?? 0)),
    equipped: Boolean(Number(raw.bEquip ?? raw.equipped ?? 0)),
    member: Boolean(Number(raw.bUpg ?? raw.member ?? 0)),
    level: Number(raw.iLvl ?? raw.level ?? 1),
    quantity: Number(raw.iQty ?? raw.quantity ?? 1),
    max_stack: Number(raw.iStk ?? raw.max_stack ?? 1),
    rarity: Number(raw.iRty ?? raw.rarity ?? 10),
  }
}

function normalizeFaction(raw) {
  const xp = Number(raw.iRep ?? raw.xp ?? 0)
  let rank = 1
  for (let i = 1; i < RANK_THRESHOLDS.length; i++) {
    if (xp >= RANK_THRESHOLDS[i]) rank = i + 1
  }
  const baseXp = RANK_THRESHOLDS[rank - 1] || 0
  const nextXp = rank >= 10 ? 302500 : RANK_THRESHOLDS[rank]
  return {
    name: String(raw.sName ?? raw.name ?? 'Unknown'),
    rank,
    xp,
    next_xp: nextXp,
    current_xp: rank >= 10 ? nextXp : Math.max(0, xp - baseXp),
    required_xp: rank >= 10 ? nextXp : Math.max(1, nextXp - baseXp),
    maxed: rank >= 10,
  }
}

/**
 * Briefly logs into AQW via HTTP + SmartFoxServer 1.x TCP, fetches inventory/classes/factions,
 * and disconnects immediately. Never logs or returns the password or session token.
 */
export async function fetchAqwCharacterSnapshot({
  username,
  password,
  preferredServer = '',
  loginUrl,
  timeoutMs = 25000,
}) {
  const auth = await aqwHttpLogin({
    username,
    password,
    loginUrl: loginUrl || process.env.AQW_LOGIN_URL,
    timeoutMs: Math.min(timeoutMs, 15000),
  })

  const chosen =
    auth.servers.find((s) => preferredServer && s.name.toLowerCase() === preferredServer.toLowerCase()) ||
    auth.servers.find((s) => s.online && !s.upgradeOnly && s.count < s.max) ||
    auth.servers.find((s) => s.online) ||
    { name: preferredServer || 'Artix', ip: 'sock7.aq.com', port: 5588 }

  const client = new SmartFoxClient({ host: chosen.ip, port: chosen.port, connectTimeoutMs: 12000 })

  return new Promise((resolve, reject) => {
    let done = false
    let userId = auth.userId
    let stage = `tcp_connecting:${chosen.name}`
    let loginSent = false
    const rxTags = []

    const trackRx = (tag) => {
      rxTags.push(tag)
      if (rxTags.length > 6) rxTags.shift()
    }

    const finish = (err, data) => {
      if (done) return
      done = true
      clearTimeout(timer)
      client.destroy()
      if (err) reject(err)
      else resolve(data)
    }

    const timer = setTimeout(() => {
      const seen = rxTags.length ? ` | rx=[${rxTags.join(', ')}]` : ''
      finish(new Error(`Timeout pada tahap [${stage}] saat membaca inventory/class dari ${chosen.name}.${seen}`))
    }, timeoutMs)

    client.on('connected', () => {
      stage = 'verChk_sent'
    })

    client.on('apiOK', () => {
      stage = 'apiOK_sending_login'
      trackRx('apiOK')
      if (!loginSent) {
        loginSent = true
        client.sendLogin(auth.username, auth.token)
        stage = 'login_sent_waiting_loginResponse'
      }
    })

    client.on('rndK', () => {
      trackRx('rndK')
      if (!loginSent) {
        loginSent = true
        client.sendLogin(auth.username, auth.token)
        stage = 'login_sent_waiting_loginResponse'
      }
    })

    client.on('apiKO', () => {
      finish(new Error('Server menolak versi client (apiKO). Sesuaikan SFS_VERSION di .env.'))
    })

    client.on('xt', (pkt) => {
      trackRx(`xt:${pkt.cmd}`)
      if (pkt.cmd === 'loginResponse') {
        const ok = pkt.args[0] === 'true' || pkt.args[0] === '1'
        if (!ok) {
          const reason = pkt.args.slice(2).filter(Boolean).join(' ') || pkt.args.slice(1).filter(Boolean).join(' ')
          finish(new Error(reason || 'loginResponse ditolak server AQW.'))
          return
        }
        stage = 'loginResponse_ok_sending_firstJoin'
        if (pkt.args[1] && pkt.args[1] !== '-1') userId = pkt.args[1]
        client.sendXt('firstJoin', 1)
        setTimeout(() => {
          if (done) return
          stage = 'retrieveInventory_sent'
          client.sendXt('retrieveInventory', 1, userId)
        }, 450)
      }
    })

    client.on('json', (json) => {
      const obj = json?.b?.o || json
      const cmd = obj?.cmd || 'unknown'
      trackRx(`json:${cmd}`)
      if (cmd === 'loadInventoryBig' || Array.isArray(obj?.items)) {
        const rawItems = Array.isArray(obj.items) ? obj.items : []
        const items = rawItems.map(normalizeItem)
        const classes = items
          .filter((i) => i.type === 'Class' || i.slot.toLowerCase() === 'ar')
          .map((i) => ({ name: i.name, equipped: i.equipped, rank: i.quantity || 1 }))
        const reputation = Array.isArray(obj.factions) ? obj.factions.map(normalizeFaction) : null

        finish(null, {
          username: auth.username,
          server: chosen.name,
          gold: obj.iGold !== undefined ? Number(obj.iGold) : null,
          acs: obj.iCoins !== undefined ? Number(obj.iCoins) : null,
          items,
          reputation,
          classes,
        })
      }
    })

    client.on('error', (err) => finish(err))
    client.on('close', ({ closedByCaller }) => {
      if (!closedByCaller && !done) {
        const seen = rxTags.length ? ` | rx=[${rxTags.join(', ')}]` : ''
        finish(new Error(`Koneksi ditutup server pada tahap [${stage}] sebelum inventory diterima.${seen}`))
      }
    })

    client.connect().catch((err) => finish(err))
  })
}
