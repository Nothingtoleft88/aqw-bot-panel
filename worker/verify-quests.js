import { aqwHttpLogin } from './aqw-api.js'
import { SmartFoxClient } from './sfs-client.js'

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Logs into AQW briefly via HTTP + SmartFoxServer 1.x TCP, sends batched `%xt%zm%getQuests%`,
 * parses server `cmd: "getQuests"` JSON responses, and disconnects cleanly.
 * Never logs or returns passwords or session tokens.
 */
export async function verifyQuestIdsLive({
  username,
  password,
  preferredServer = '',
  questIds = [],
  loginUrl,
  timeoutMs = 35000,
}) {
  const uniqueIds = Array.from(
    new Set(
      questIds
        .map((id) => String(id).trim())
        .filter((id) => /^\d+$/.test(id) && Number(id) > 0),
    ),
  )

  if (uniqueIds.length === 0) {
    return { server: preferredServer || '-', total: 0, found_count: 0, missing_count: 0, results: [] }
  }

  const auth = await aqwHttpLogin({
    username,
    password,
    loginUrl: loginUrl || process.env.AQW_LOGIN_URL,
    timeoutMs: 15000,
  })

  const chosen =
    auth.servers.find((s) => preferredServer && s.name.toLowerCase() === preferredServer.toLowerCase()) ||
    auth.servers.find((s) => s.online && !s.upgradeOnly && s.count < s.max) ||
    auth.servers.find((s) => s.online) ||
    { name: preferredServer || 'Artix', ip: 'sock7.aq.com', port: 5588 }

  const client = new SmartFoxClient({ host: chosen.ip, port: chosen.port, connectTimeoutMs: 12000 })

  const foundMap = new Map()
  let roomId = 1
  let loginSent = false
  let done = false

  const buildReport = () => {
    const results = uniqueIds.map((id) => {
      const q = foundMap.get(id)
      if (!q) {
        return { quest_id: id, found: false, name: null, faction: null, rep: 0, gold: 0, exp: 0, level: 0 }
      }
      return {
        quest_id: id,
        found: true,
        name: String(q.sName ?? q.name ?? ''),
        faction: String(q.sFactionName ?? q.sFaction ?? (q.FactionID ? `Faction #${q.FactionID}` : '')),
        rep: Number(q.iRep ?? 0),
        gold: Number(q.iGold ?? 0),
        exp: Number(q.iExp ?? 0),
        level: Number(q.iLvl ?? 0),
        member: Boolean(Number(q.bUpg ?? 0)),
        once: Boolean(Number(q.bOnce ?? 0)),
        completion_slot: /^-?\d+$/.test(String(q.iSlot ?? '')) ? Number(q.iSlot) : null,
        completion_value: /^\d+$/.test(String(q.iValue ?? '')) ? Number(q.iValue) : null,
      }
    })
    const foundCount = results.filter((r) => r.found).length
    return {
      username: auth.username,
      server: chosen.name,
      total: results.length,
      found_count: foundCount,
      missing_count: results.length - foundCount,
      results,
    }
  }

  return new Promise((resolve, reject) => {
    let moveResolve = null

    const finish = (err, data) => {
      if (done) return
      done = true
      clearTimeout(timer)
      client.destroy()
      if (err) reject(err)
      else resolve(data)
    }

    const timer = setTimeout(() => {
      // Return partial results if some quests came back before timeout
      if (foundMap.size > 0) finish(null, buildReport())
      else finish(new Error(`Timeout memverifikasi quest ID di ${chosen.name}.`))
    }, timeoutMs)

    const loginReady = new Promise((resLogin, rejLogin) => {
      client.on('apiOK', () => {
        if (!loginSent) {
          loginSent = true
          client.sendLogin(auth.username, auth.token)
        }
      })
      client.on('rndK', () => {
        if (!loginSent) {
          loginSent = true
          client.sendLogin(auth.username, auth.token)
        }
      })
      client.on('apiKO', () => {
        rejLogin(new Error('Server menolak versi client (apiKO).'))
      })
      client.on('xt', (pkt) => {
        if (pkt.cmd === 'loginResponse') {
          const ok = pkt.args[0] === 'true' || pkt.args[0] === '1'
          if (!ok) {
            const reason = pkt.args.slice(2).filter(Boolean).join(' ') || pkt.args.slice(1).filter(Boolean).join(' ')
            rejLogin(new Error(reason || 'loginResponse ditolak server.'))
            return
          }
          resLogin()
        }
      })
      client.on('error', (err) => {
        if (!done) rejLogin(err)
      })
    })

    client.on('joinOK', ({ roomId: r }) => {
      roomId = r || roomId
      if (moveResolve) {
        const fn = moveResolve
        moveResolve = null
        fn()
      }
    })

    client.on('json', (json) => {
      const obj = json?.b?.o || json
      if (obj?.cmd === 'moveToArea') {
        if (obj.areaId) roomId = Number(obj.areaId)
        if (moveResolve) {
          const fn = moveResolve
          moveResolve = null
          fn()
        }
        return
      }

      if (obj?.cmd === 'getQuests' && obj?.quests) {
        if (Array.isArray(obj.quests)) {
          for (const q of obj.quests) {
            const qid = String(q?.QuestID ?? q?.id ?? '')
            if (qid) foundMap.set(qid, q)
          }
        } else if (typeof obj.quests === 'object') {
          for (const [k, q] of Object.entries(obj.quests)) {
            const qid = String(q?.QuestID ?? k)
            if (qid && q && typeof q === 'object') foundMap.set(qid, q)
          }
        }
      }
    })

    ;(async () => {
      try {
        await client.connect()
        await loginReady

        const waitMove = new Promise((r) => {
          const t = setTimeout(r, 4000)
          moveResolve = () => {
            clearTimeout(t)
            r()
          }
        })
        client.sendXt('firstJoin', 1)
        await waitMove
        await sleep(300)

        // Batch 12 quest IDs per getQuests packet
        for (let i = 0; i < uniqueIds.length; i += 12) {
          if (done) return
          const batch = uniqueIds.slice(i, i + 12)
          client.sendXt('getQuests', roomId, ...batch)
          await sleep(650)
        }

        // Wait briefly for final getQuests responses
        await sleep(900)
        finish(null, buildReport())
      } catch (err) {
        finish(err)
      }
    })()
  })
}
