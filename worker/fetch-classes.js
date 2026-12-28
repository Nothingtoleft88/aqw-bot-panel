import { aqwHttpLogin } from './aqw-api.js'
import { CLASS_RANK_THRESHOLDS, normalizeClassProgress } from './condition-engine.js'
import { SmartFoxClient } from './sfs-client.js'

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
  for (let i = 1; i < CLASS_RANK_THRESHOLDS.length; i++) {
    if (xp >= CLASS_RANK_THRESHOLDS[i]) rank = i + 1
  }
  const baseXp = CLASS_RANK_THRESHOLDS[rank - 1] || 0
  const nextXp = rank >= 10 ? 302500 : CLASS_RANK_THRESHOLDS[rank]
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

function extractItemsList(obj) {
  if (Array.isArray(obj?.items)) return obj.items
  if (obj?.items && typeof obj.items === 'object') return Object.values(obj.items)
  if (Array.isArray(obj?.o?.items)) return obj.o.items
  if (Array.isArray(obj?.data?.items)) return obj.data.items
  return null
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
  timeoutMs = 28000,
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
    let sfsUserId = ''
    const authUserId = String(auth.userId || '')
    let roomId = 1
    let stage = `tcp_connecting:${chosen.name}`
    let loginSent = false
    let invSentCount = 0
    let retryTimer = null
    let gold = null
    let acs = null
    let playerLevel = null
    let playerExp = null
    let playerExpToLevel = null
    let factions = null
    let loginMeta = ''
    const seenCmds = new Set()
    const rxLog = []

    const track = (tag) => {
      seenCmds.add(tag)
      rxLog.push(tag)
      if (rxLog.length > 12) rxLog.shift()
    }

    const requestInventory = (reason) => {
      if (done || invSentCount >= 4) return
      invSentCount += 1
      const targetId = invSentCount % 2 === 1 ? (sfsUserId || authUserId) : (authUserId || sfsUserId)
      stage = `retrieveInventory#${invSentCount}(${reason},r=${roomId},sfsU=${Boolean(sfsUserId)},authU=${Boolean(authUserId)})`
      if (invSentCount === 4) {
        client.sendXt('retrieveInventory', roomId)
      } else if (targetId) {
        client.sendXt('retrieveInventory', roomId, targetId)
      } else {
        client.sendXt('retrieveInventory', roomId)
      }
      client.sendXt('retrieveUserData', roomId, targetId || authUserId || sfsUserId)
    }

    const finish = (err, data) => {
      if (done) return
      done = true
      clearTimeout(timer)
      if (retryTimer) clearTimeout(retryTimer)
      client.destroy()
      if (err) reject(err)
      else resolve(data)
    }

    const timer = setTimeout(() => {
      const cmds = Array.from(seenCmds).slice(0, 20).join(', ')
      finish(
        new Error(
          `Timeout [${stage}] di ${chosen.name} ${loginMeta}. cmd=[${cmds}] | tail=[${rxLog.join(', ')}]`,
        ),
      )
    }, timeoutMs)

    client.on('connected', () => {
      stage = 'verChk_sent'
    })

    client.on('apiOK', () => {
      track('apiOK')
      if (!loginSent) {
        loginSent = true
        client.sendLogin(auth.username, auth.token)
        stage = 'login_sent_waiting_loginResponse'
      }
    })

    client.on('rndK', () => {
      track('rndK')
      if (!loginSent) {
        loginSent = true
        client.sendLogin(auth.username, auth.token)
        stage = 'login_sent_waiting_loginResponse'
      }
    })

    client.on('apiKO', () => {
      finish(new Error('Server menolak versi client (apiKO). Sesuaikan SFS_VERSION di .env.'))
    })

    client.on('joinOK', ({ roomId: joinedRoom }) => {
      roomId = joinedRoom || roomId
      track(`joinOK:${roomId}`)
      requestInventory('joinOK')
    })

    client.on('xml', (xml) => {
      const act = xml.match(/action=['"]([^'"]+)['"]/)?.[1] || xml.slice(1, 14)
      track(`xml:${act}`)
    })

    client.on('unknown', (raw) => {
      track(`unk:${String(raw).slice(0, 14).replace(/\s+/g, '_')}`)
    })

    client.on('json_error', ({ len, message }) => {
      track(`json_err(${len}):${message.slice(0, 24)}`)
    })

    client.on('xt', (pkt) => {
      track(`xt:${pkt.cmd}`)
      if (pkt.cmd === 'loginResponse') {
        const ok = pkt.args[0] === 'true' || pkt.args[0] === '1'
        if (!ok) {
          const reason = pkt.args.slice(2).filter(Boolean).join(' ') || pkt.args.slice(1).filter(Boolean).join(' ')
          finish(new Error(reason || 'loginResponse ditolak server AQW.'))
          return
        }
        if (pkt.args[1] && pkt.args[1] !== '-1') sfsUserId = pkt.args[1]
        loginMeta = `lr=[len=${pkt.args.length},a0=${pkt.args[0]},a1num=${/^\d+$/.test(pkt.args[1] || '')},authNum=${/^\d+$/.test(authUserId)},same=${sfsUserId === authUserId}]`
        stage = 'loginResponse_ok_sending_firstJoin'
        client.sendXt('firstJoin', 1)

        // Try sequentially with real roomId, sfsUserId, authUserId, and no-arg forms
        retryTimer = setTimeout(() => {
          if (!done && invSentCount === 0) requestInventory('t1.5s')
          retryTimer = setTimeout(() => {
            if (!done && invSentCount < 2) requestInventory('t3.5s_altId')
            retryTimer = setTimeout(() => {
              if (!done && invSentCount < 3) {
                roomId = -1
                requestInventory('t6s_r-1')
              }
              retryTimer = setTimeout(() => {
                if (!done && invSentCount < 4) {
                  roomId = 1
                  requestInventory('t9s_noarg')
                }
              }, 3000)
            }, 2500)
          }, 2000)
        }, 1500)
      }
    })

    client.on('json', (json) => {
      const obj = json?.b?.o || json
      const cmd = obj?.cmd || 'unknown'
      track(`json:${cmd}`)

      if (cmd === 'moveToArea') {
        if (obj.areaId) roomId = Number(obj.areaId)
        // Trigger retrieveInventory using the real joined roomId right away
        if (invSentCount === 0) requestInventory('moveToArea')
        return
      }

      if (cmd === 'initUserData' || cmd === 'retrieveUserData' || obj?.data) {
        const d = obj.data || obj
        if (d.intGold !== undefined) gold = Number(d.intGold)
        if (d.intCoins !== undefined) acs = Number(d.intCoins)
        const lvlRaw = d.intLevel ?? d.iLvl
        if (lvlRaw !== undefined && Number.isSafeInteger(Number(lvlRaw)) && Number(lvlRaw) > 0) playerLevel = Number(lvlRaw)
        const expRaw = d.intExp ?? d.xp
        if (expRaw !== undefined && Number.isFinite(Number(expRaw)) && Number(expRaw) >= 0) playerExp = Math.trunc(Number(expRaw))
        if (d.intExpToLevel !== undefined && Number(d.intExpToLevel) > 0) playerExpToLevel = Math.trunc(Number(d.intExpToLevel))
        if (Array.isArray(d.factions)) factions = d.factions.map(normalizeFaction)
      }

      if (obj.iGold !== undefined) gold = Number(obj.iGold)
      if (obj.iCoins !== undefined) acs = Number(obj.iCoins)
      if (obj.iLvl !== undefined && Number(obj.iLvl) > 0) playerLevel = Number(obj.iLvl)
      if (obj.intLevel !== undefined && Number(obj.intLevel) > 0) playerLevel = Number(obj.intLevel)
      if (obj.intExp !== undefined && Number(obj.intExp) >= 0) playerExp = Math.trunc(Number(obj.intExp))
      if (obj.intExpToLevel !== undefined && Number(obj.intExpToLevel) > 0) playerExpToLevel = Math.trunc(Number(obj.intExpToLevel))
      if (Array.isArray(obj.factions)) factions = obj.factions.map(normalizeFaction)

      const rawItems = extractItemsList(obj)
      if (cmd === 'loadInventoryBig' || rawItems) {
        const items = (rawItems || []).map(normalizeItem)
        const classes = items
          .filter((i) => i.type === 'Class' || i.slot.toLowerCase() === 'ar')
          .map((i) => normalizeClassProgress(i.name, i.quantity || 0, { equipped: i.equipped }))

        finish(null, {
          username: auth.username,
          server: chosen.name,
          gold,
          acs,
          player_level: playerLevel,
          player_exp: playerExp,
          player_exp_to_level: playerExpToLevel,
          items,
          reputation: factions,
          classes,
        })
      }
    })

    client.on('error', (err) => finish(err))
    client.on('close', ({ closedByCaller }) => {
      if (!closedByCaller && !done) {
        const cmds = Array.from(seenCmds).slice(0, 14).join(', ')
        finish(
          new Error(
            `Koneksi ditutup server pada tahap [${stage}]. cmd=[${cmds}] | tail=[${rxLog.join(', ')}]`,
          ),
        )
      }
    })

    client.connect().catch((err) => finish(err))
  })
}

export async function fetchAqwShopSnapshot({
  username,
  password,
  preferredServer = '',
  shopId,
  loginUrl,
  timeoutMs = 25000,
}) {
  const targetShopId = Number(shopId)
  if (!Number.isFinite(targetShopId) || targetShopId <= 0) {
    throw new Error('Shop ID tidak valid.')
  }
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
    let roomId = 1
    let shopSent = false
    const timer = setTimeout(() => {
      finish(new Error(`Timeout memuat Shop #${targetShopId} dari ${chosen.name}.`))
    }, timeoutMs)

    const finish = (err, data) => {
      if (done) return
      done = true
      clearTimeout(timer)
      try { client.destroy() } catch {}
      if (err) reject(err)
      else resolve(data)
    }

    const requestShop = () => {
      if (shopSent) return
      shopSent = true
      client.sendXt('loadShop', roomId, targetShopId)
    }

    client.on('xt', (pkt) => {
      if (pkt.cmd === 'loginResponse') {
        if (pkt.args[0] === 'true') client.sendXt('firstJoin', 1)
        else finish(new Error(pkt.args[5] || 'Login AQW ditolak saat membuka shop.'))
      }
    })

    client.on('joinOK', ({ roomId: rid }) => {
      if (rid > 0) roomId = rid
      requestShop()
    })

    client.on('json', (json) => {
      const obj = json?.b?.o || json
      const cmd = obj?.cmd || ''
      if (cmd === 'moveToArea') {
        if (obj.areaId) roomId = Number(obj.areaId)
        requestShop()
        return
      }
      if (cmd === 'loadShop' && obj?.shopinfo) {
        const info = obj.shopinfo
        if (Number(info.ShopID) === targetShopId || Array.isArray(info.items)) {
          finish(null, info)
        }
      }
    })

    client.on('error', (err) => finish(err))
    client.on('close', ({ closedByCaller }) => {
      if (!closedByCaller && !done) finish(new Error(`Koneksi shop ditutup oleh ${chosen.name}.`))
    })

    client.connect().then(() => {
      client.sendLogin({ username: auth.username, token: auth.token })
    }).catch((err) => finish(err))
  })
}
