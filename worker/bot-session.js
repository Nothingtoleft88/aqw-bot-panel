import { aqwHttpLogin } from './aqw-api.js'
import { SmartFoxClient } from './sfs-client.js'
import {
  ENHANCE_SHOPS,
  getClassProfile,
  pickNextSkill,
  resolveCombatMode,
} from './class-profiles.js'

function nowTime() {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

function mapServerItemType(raw) {
  const s = String(raw || '').toLowerCase()
  const lookup = {
    class: 'Class', armor: 'Armor', helm: 'Helm', cape: 'Cape',
    sword: 'Sword', axe: 'Axe', dagger: 'Dagger', mace: 'Mace',
    polearm: 'Polearm', staff: 'Staff', pet: 'Pet',
    'quest item': 'Quest Item', resource: 'Resource',
  }
  return lookup[s] || (raw ? String(raw) : 'Item')
}

function normalizeServerItem(raw, idx) {
  return {
    char_item_id: String(raw.CharItemID ?? raw.char_item_id ?? `ci-${idx}`),
    item_id: String(raw.ItemID ?? raw.item_id ?? idx),
    name: String(raw.sName ?? raw.name ?? 'Unknown Item'),
    type: mapServerItemType(raw.sType ?? raw.type),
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
  const rankTable = [0, 900, 3600, 10000, 22500, 44100, 78400, 129600, 202500, 302500]
  const xp = Number(raw.iRep ?? raw.xp ?? 0)
  let rank = 1
  for (let i = 1; i < rankTable.length; i++) {
    if (xp >= rankTable[i]) rank = i + 1
  }
  const baseXp = rankTable[rank - 1] || 0
  const nextXp = rank >= 10 ? 302500 : rankTable[rank]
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

function normalizeMapName(raw) {
  const s = String(raw || 'battleon-99999').trim().toLowerCase()
  const [base, room] = s.split('-')
  if (!room) return base || 'battleon'
  if (/^\d+$/.test(room)) return `${base}-${room}`
  return `${base}-99999`
}

function mapBase(name) {
  return String(name || '').trim().toLowerCase().split('-')[0]
}

export class BotSession {
  constructor(job, config) {
    this.botId = Number(job.bot_id)
    this.runId = Number(job.run_id)
    this.username = String(job.username || '')
    this.password = String(job.password || '')
    this.preferredServer = job.server || { name: 'Artix', host: 'sock7.aq.com', port: 5588 }
    this.commands = Array.isArray(job.commands) ? job.commands : []
    this.scriptName = String(job.script_name || 'Untitled')
    this.scriptCategory = String(job.script_category || '')
    this.isRepScript =
      this.scriptCategory === 'Reputation' ||
      this.scriptName.toLowerCase().startsWith('rep ') ||
      this.scriptName.toLowerCase().includes('rep —')
    this.isClassScript =
      this.scriptCategory === 'Class' ||
      this.scriptName.toLowerCase().startsWith('class ') ||
      this.scriptName.toLowerCase().includes('class —')
    const repMatch = this.scriptName.match(/^Rep\s+—\s+(.+)$/i)
    this.targetFaction = repMatch ? repMatch[1].trim() : ''
    const classMatch = this.scriptName.match(/^Class\s+—\s+([^(]+)/i)
    this.targetClassUnlock = classMatch ? classMatch[1].trim() : ''
    // Reputation & Class scripts keep running until Rank 10 / class obtained unless stopped by Operator
    this.loopScript = (this.isRepScript || this.isClassScript) ? true : job.loop_script !== false
    this.autoReconnect = (this.isRepScript || this.isClassScript) ? true : job.auto_reconnect !== false
    this.allowSell = Boolean(job.allow_sell)
    this.selectedClass = String(job.selected_class || '')
    this.combatMode = ['auto', 'farm', 'boss'].includes(job.combat_mode) ? job.combat_mode : 'auto'
    this.autoEnhance = Boolean(job.auto_enhance)
    this.enhanceType = String(job.enhance_type || 'auto')
    this.activeClassName = this.selectedClass
    this.classProfile = getClassProfile(this.selectedClass)
    this.skillLastUsed = new Map()
    this.stopItem = String(job.stop_item || '').trim()
    this.stopQty = Math.max(1, Number(job.stop_qty || 1))

    this.panelUrl = String(config.panelUrl).replace(/\/$/, '')
    this.ingestToken = String(config.workerToken || '')
    this.loginUrl = config.aqwLoginUrl || process.env.AQW_LOGIN_URL
    this.stepDelayMs = Number(job.step_delay_ms || config.stepDelayMs || 950)

    this.stopping = false
    this.client = null
    this.flushTimer = null
    this.logBuffer = []
    this.startedAt = Date.now()
    this.roomId = 1
    this.currentMap = ''
    this.currentCell = 'Enter'
    this.currentPad = 'Spawn'
    this.actionId = 0
    this.skillCursor = 0
    this.userId = ''
    this.inventoryLoaded = false
    this.joinedFirstRoom = false
    this.inCombat = false
    this.playerDead = false
    this.playerHp = 0
    this.playerMaxHp = 0
    this.playerLevel = 1
    this.roomMonsters = []
    this.dropMap = new Map()
    this.sessionItems = new Map()
    this.lastCcqrQuest = null
    this.moveWaiters = []
    this.invWaiters = []
    this.shopWaiters = []
    this.sleepTimers = new Set()
    this.lastTferAt = 0
    this.gold = null
    this.acs = null
    this.inventory = null
    this.reputation = null
    this.dirtyInventory = false
    this.labelIndex = new Map()
    this.commands.forEach((cmd, idx) => {
      if (cmd.type === 'label' && cmd.name) this.labelIndex.set(String(cmd.name), idx)
    })

    this.summary = {
      id: `run-${this.runId}`,
      state: 'running',
      stage: 'Menghubungkan ke server login AQW...',
      step: 1,
      steps: Math.max(1, this.commands.length),
      loop: this.loopScript,
      gold: 0,
      exp: 0,
      kills: 0,
      deaths: 0,
      quests_completed: 0,
      duration_seconds: 0,
      reconnects: 0,
      script_restarts: 0,
      stuck_restarts: 0,
      classes: [],
      items: [],
      reputation: [],
      target: null,
    }
  }

  log(text) {
    this.logBuffer.push({ text: String(text), time: nowTime() })
    if (this.logBuffer.length > 250) {
      this.logBuffer = this.logBuffer.slice(-250)
    }
  }

  _abortableSleep(ms) {
    if (this.stopping) return Promise.resolve()
    return new Promise((resolve) => {
      const done = () => {
        this.sleepTimers.delete(cancel)
        resolve()
      }
      const timer = setTimeout(done, ms)
      const cancel = () => {
        clearTimeout(timer)
        done()
      }
      this.sleepTimers.add(cancel)
    })
  }

  _wakeAllWaiters() {
    for (const fn of this.moveWaiters.splice(0)) fn()
    for (const fn of this.invWaiters.splice(0)) fn()
    for (const fn of this.shopWaiters.splice(0)) fn(null)
    for (const cancel of Array.from(this.sleepTimers)) cancel()
    this.sleepTimers.clear()
  }

  async flush(extra = {}) {
    if (this.stopping && !extra.force) return
    this.summary.duration_seconds = Math.max(0, Math.floor((Date.now() - this.startedAt) / 1000))
    const logs = this.logBuffer.splice(0, this.logBuffer.length)
    const body = {
      run_id: this.runId,
      summary: this.summary,
      logs,
      ...extra,
    }
    delete body.force
    if (this.dirtyInventory) {
      if (this.gold !== null) body.gold = this.gold
      if (this.acs !== null) body.acs = this.acs
      if (Array.isArray(this.inventory)) body.inventory = this.inventory
      if (Array.isArray(this.reputation)) body.reputation = this.reputation
      this.dirtyInventory = false
    }

    try {
      await fetch(`${this.panelUrl}/api/bots/${this.botId}/ingest`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(this.ingestToken ? { Authorization: `Bearer ${this.ingestToken}` } : {}),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(5000),
      })
    } catch (err) {
      console.error(`[worker] ingest failed for bot ${this.botId}:`, err.message)
    }
  }

  start() {
    this.flushTimer = setInterval(() => {
      if (this.stopping) return
      if (this.logBuffer.length > 0 || this.dirtyInventory) {
        this.flush()
      }
    }, 1500)
    this.flushTimer.unref?.()

    this._runLoop().catch(async (err) => {
      if (this.stopping) return
      this.summary.state = 'error'
      this.summary.stage = err.message
      this.log(`[error] ${err.message}`)
      await this.flush({ state: 'stopped', error: err.message, stop_reason: err.message, force: true })
      this._cleanupTimers()
    })
  }

  async stop(reason = 'Dihentikan oleh operator') {
    if (this.stopping) return
    this.stopping = true
    this.summary.state = 'stopped'
    this.log(`[worker] stop requested: ${reason}`)
    this._wakeAllWaiters()
    if (this.client) {
      this.client.destroy()
      this.client = null
    }
    this._cleanupTimers()
    await this.flush({ state: 'stopped', stop_reason: reason, force: true })
  }

  refreshInventory() {
    if (!this.client || !this.client.loggedIn) return false
    this.client.sendXt('retrieveInventory', this.roomId, this.userId)
    this.log('[inv] meminta refresh inventory & reputation...')
    return true
  }

  _cleanupTimers() {
    if (this.flushTimer) {
      clearInterval(this.flushTimer)
      this.flushTimer = null
    }
  }

  async _runLoop() {
    let attempt = 0
    while (!this.stopping) {
      try {
        await this._connectAndExecute()
        if (this.stopping || !this.loopScript) break
      } catch (err) {
        if (this.stopping) break
        this.log(`[net] terputus: ${err.message}`)
        if (!this.autoReconnect) throw err
        attempt += 1
        this.summary.reconnects = attempt
        const waitMs = Math.min(30000, 2000 * attempt)
        this.summary.stage = `Reconnect dalam ${Math.round(waitMs / 1000)}s...`
        await this.flush()
        await this._abortableSleep(waitMs)
      }
    }

    if (!this.stopping) {
      this.summary.state = 'stopped'
      await this.flush({ state: 'stopped', stop_reason: 'Script selesai (mode non-loop)', force: true })
      this._cleanupTimers()
    }
  }

  async _connectAndExecute() {
    this.log(`[auth] login HTTP ke API AQW untuk ${this.username}...`)
    const auth = await aqwHttpLogin({
      username: this.username,
      password: this.password,
      loginUrl: this.loginUrl,
    })
    this.userId = auth.userId
    this.username = auth.username

    const chosen =
      auth.servers.find((s) => s.name.toLowerCase() === String(this.preferredServer.name || '').toLowerCase()) ||
      auth.servers.find((s) => s.online) ||
      {
        name: this.preferredServer.name || 'Artix',
        ip: this.preferredServer.host || this.preferredServer.ip || 'sock7.aq.com',
        port: Number(this.preferredServer.port || 5588),
      }

    this.log(`[net] connecting ${chosen.name} (${chosen.ip}:${chosen.port})...`)
    const client = new SmartFoxClient({ host: chosen.ip, port: chosen.port })
    this.client = client

    const loginDone = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Timeout menunggu loginResponse')), 15000)
      let loginSent = false

      client.on('tx', (pkt) => {
        if (!pkt.includes('moveToCell') && !pkt.includes('getDrop')) {
          this.log(`[tx] ${pkt}`)
        }
      })
      client.on('apiOK', () => {
        if (!loginSent) {
          loginSent = true
          this.log('[net] apiOK diterima, mengirim login SmartFox...')
          client.sendLogin(auth.username, auth.token)
        }
      })
      client.on('rndK', () => {
        if (!loginSent) {
          loginSent = true
          this.log('[net] rndK diterima, mengirim login SmartFox...')
          client.sendLogin(auth.username, auth.token)
        }
      })
      client.on('apiKO', () => {
        clearTimeout(timeout)
        reject(new Error('Server menolak versi client (apiKO). Perbarui SFS_VERSION di .env.'))
      })
      client.on('joinOK', ({ roomId }) => {
        this.roomId = roomId
        this.log(`[room] joinOK roomId=${roomId}`)
      })
      client.on('xt', (pkt) => this._handleXt(pkt, () => {
        clearTimeout(timeout)
        resolve()
      }, (msg) => {
        clearTimeout(timeout)
        reject(new Error(msg))
      }))
      client.on('json', (json) => this._handleJson(json))
      client.on('error', (err) => this.log(`[socket-err] ${err.message}`))
      client.on('close', ({ closedByCaller }) => {
        if (!closedByCaller) {
          clearTimeout(timeout)
          reject(new Error('Socket ditutup oleh server.'))
        }
      })
    })

    await client.connect()
    await loginDone

    client.loggedIn = true
    this.log(`[auth] loginResponse sukses (userId=${this.userId})`)

    const initDone = new Promise((resolve) => {
      const doneTimer = setTimeout(resolve, 7500)
      const check = () => {
        if (this.joinedFirstRoom && this.inventoryLoaded) {
          clearTimeout(doneTimer)
          resolve()
        }
      }
      this.moveWaiters.push(check)
      this.invWaiters.push(check)
    })

    client.sendXt('firstJoin', 1)
    await this._abortableSleep(600)
    if (this.stopping) return
    client.sendXt('retrieveInventory', this.roomId, this.userId)
    client.sendXt('getQuests', this.roomId)
    await initDone
    if (this.stopping) return

    if (Array.isArray(this.inventory)) {
      const equippedClass = this.inventory.find((i) => (i.type === 'Class' || i.slot.toLowerCase() === 'ar') && i.equipped)
      if (this.selectedClass) {
        const clsItem = this.inventory.find(
          (i) =>
            (i.type === 'Class' || i.slot.toLowerCase() === 'ar') &&
            i.name.toLowerCase() === this.selectedClass.toLowerCase(),
        )
        if (clsItem && !clsItem.equipped) {
          client.sendXt('equipItem', this.roomId, clsItem.item_id)
          this.log(`[class] equip ${clsItem.name} (id=${clsItem.item_id})`)
          this.activeClassName = clsItem.name
          await this._abortableSleep(500)
        } else if (clsItem?.equipped) {
          this.activeClassName = clsItem.name
          this.log(`[class] ${clsItem.name} sudah dipakai`)
        }
      } else if (equippedClass) {
        this.activeClassName = equippedClass.name
      }

      this.classProfile = getClassProfile(this.activeClassName)
      this.log(
        `[class] profile=${this.classProfile.label} | mode=${this.combatMode} | rekomendasi enhance=${this.classProfile.enhance}`,
      )

      if (this.autoEnhance && !this.stopping) {
        await this._runAutoEnhance(client)
      }
    }

    await this._executeCommands(client)
  }

  _recordRepGain(factionName, gained) {
    if (!factionName || !gained) return
    if (!Array.isArray(this.summary.reputation)) this.summary.reputation = []
    let entry = this.summary.reputation.find((r) => r.name.toLowerCase() === factionName.toLowerCase())
    let totalXp = gained
    let rank = 1
    if (Array.isArray(this.reputation)) {
      const fac = this.reputation.find((f) => f.name.toLowerCase() === factionName.toLowerCase())
      if (fac) {
        fac.xp = Math.min(302500, (fac.xp || 0) + gained)
        const rankTable = [0, 900, 3600, 10000, 22500, 44100, 78400, 129600, 202500, 302500]
        for (let i = 1; i < rankTable.length; i++) {
          if (fac.xp >= rankTable[i]) rank = i + 1
        }
        fac.rank = rank
        fac.maxed = rank >= 10
        const baseXp = rankTable[rank - 1] || 0
        fac.next_xp = rank >= 10 ? 302500 : rankTable[rank]
        fac.current_xp = rank >= 10 ? fac.next_xp : Math.max(0, fac.xp - baseXp)
        fac.required_xp = rank >= 10 ? fac.next_xp : Math.max(1, fac.next_xp - baseXp)
        totalXp = fac.xp
        this.dirtyInventory = true
      }
    }
    if (!entry) {
      entry = { name: factionName, rank, total: totalXp, gained: 0 }
      this.summary.reputation.push(entry)
    }
    entry.rank = rank
    entry.total = totalXp
    entry.gained += gained

    if (this.targetFaction && factionName.toLowerCase() === this.targetFaction.toLowerCase() && rank >= 10) {
      this.log(`[rep] ${factionName} mencapai Rank 10 (302.500 XP)!`)
      this.stop(`${factionName} sudah mencapai Rank 10!`)
    }
  }

  _recordItemGain(name, qty = 1, itemId = '') {
    if (!name) return 0
    const key = name.toLowerCase()
    const nextQty = (this.sessionItems.get(key) || 0) + qty
    this.sessionItems.set(key, nextQty)
    let entry = this.summary.items.find((i) => i.name.toLowerCase() === key)
    if (!entry) {
      entry = { item_id: itemId || name, name, quantity: 0 }
      this.summary.items.push(entry)
    }
    entry.quantity = nextQty

    if (this.stopItem && key === this.stopItem.toLowerCase() && nextQty >= this.stopQty) {
      this.log(`[stop-cond] target tercapai: ${name} (${nextQty}/${this.stopQty})`)
      this.stop(`Target item tercapai: ${name} (${nextQty}x)`)
    }
    return nextQty
  }

  _handleXt(pkt, onLoginOk, onLoginFail) {
    if (pkt.cmd === 'loginResponse') {
      const ok = pkt.args[0] === 'true' || pkt.args[0] === '1'
      if (ok) {
        if (pkt.args[1] && pkt.args[1] !== '-1') this.userId = pkt.args[1]
        onLoginOk()
      } else {
        const reason = pkt.args.slice(2).filter(Boolean).join(' ') || pkt.args.slice(1).filter(Boolean).join(' ')
        onLoginFail(reason || 'loginResponse ditolak server')
      }
      return
    }

    if (pkt.cmd === 'server') {
      this.log(`[srv] ${pkt.args.join(' ')}`)
      return
    }

    if (pkt.cmd === 'warning' || pkt.cmd === 'notify') {
      this.log(`[warn] ${pkt.args.join(' ')}`)
      return
    }

    if (pkt.cmd === 'logoutWarning') {
      this.log(`[warn] server kirim logoutWarning (${pkt.args.join(' ')})`)
      return
    }

    if (pkt.cmd === 'ccqr') {
      this.summary.quests_completed += 1
      this.lastCcqrQuest = String(pkt.args[1] || '')
      this.log(`[quest] quest #${pkt.args[1] || '?'} selesai! (total=${this.summary.quests_completed})`)
      return
    }

    if (pkt.cmd === 'dropItem') {
      const rawDrop = pkt.args[0] || ''
      if (rawDrop) {
        if (/^\d+$/.test(rawDrop)) {
          this.dropMap.set(rawDrop, rawDrop)
          // Immediately grab numeric drop
          this.client?.sendXt('getDrop', this.roomId, rawDrop)
        }
        this._recordItemGain(rawDrop, 1, rawDrop)
        this.log(`[drop] ambil drop: ${rawDrop}`)
      }
      return
    }

    if (pkt.cmd === 'addGoldExp') {
      const goldGain = Number(pkt.args[0] || 0)
      const expGain = Number(pkt.args[1] || 0)
      const repGain = Number(pkt.args[2] || 0)
      const factionName = pkt.args[3] || this.targetFaction || ''
      if (goldGain > 0) this.summary.gold += goldGain
      if (expGain > 0) this.summary.exp += expGain
      if (repGain > 0 && factionName) {
        this._recordRepGain(factionName, repGain)
      }
      if (goldGain > 0 || expGain > 0 || repGain > 0) {
        this.log(`[reward] +${goldGain} gold, +${expGain} exp${repGain > 0 ? `, +${repGain} rep (${factionName})` : ''}`)
      }
      return
    }

    if (pkt.cmd === 'uotls' || pkt.cmd === 'exitArea') return
    this.log(`[rx] ${pkt.raw}`)
  }

  _handleJson(json) {
    const obj = json?.b?.o || json
    const cmd = obj?.cmd

    if (cmd === 'loadInventoryBig' || Array.isArray(obj?.items)) {
      const rawItems = Array.isArray(obj.items) ? obj.items : []
      this.inventory = rawItems.map(normalizeServerItem)
      if (obj.iGold !== undefined) this.gold = Number(obj.iGold)
      if (obj.iCoins !== undefined) this.acs = Number(obj.iCoins)
      if (obj.iLvl !== undefined) this.playerLevel = Number(obj.iLvl)
      if (Array.isArray(obj.factions)) {
        this.reputation = obj.factions.map(normalizeFaction)
      }
      this.summary.classes = this.inventory
        .filter((i) => i.type === 'Class' || i.slot.toLowerCase() === 'ar')
        .map((i) => ({ name: i.name, equipped: i.equipped }))
      this.inventoryLoaded = true
      this.dirtyInventory = true
      this.log(`[inv] loaded ${this.inventory.length} items${this.reputation ? `, ${this.reputation.length} factions` : ''}`)
      if (this.targetFaction && Array.isArray(this.reputation)) {
        const fac = this.reputation.find((f) => f.name.toLowerCase() === this.targetFaction.toLowerCase())
        if (fac) {
          this.log(`[rep] target ${fac.name}: Rank ${fac.rank} (${fac.xp}/${fac.next_xp} XP)`)
          if (fac.maxed || fac.rank >= 10) {
            this.log(`[rep] ${fac.name} sudah Rank 10 (Maksimal)!`)
            this.stop(`${fac.name} sudah mencapai Rank 10!`)
          }
        }
      }
      if (this.targetClassUnlock && !this.targetClassUnlock.toLowerCase().startsWith('all')) {
        const aliases = this.targetClassUnlock.split('/').map((s) => s.trim().toLowerCase()).filter(Boolean)
        const owned = this.inventory.find(
          (i) =>
            (i.type === 'Class' || i.slot.toLowerCase() === 'ar') &&
            aliases.some((a) => i.name.toLowerCase().includes(a)),
        )
        if (owned) {
          this.log(`[class] kamu sudah memiliki ${owned.name} di inventory — tetap lanjut farming sampai kamu tekan Stop.`)
        } else {
          this.log(`[class] target unlock: ${this.targetClassUnlock} (loop terus sampai kamu tekan Stop)`)
        }
      }
      for (const fn of this.invWaiters.splice(0)) fn()
      return
    }

    if (cmd === 'loadShop' && obj?.shopinfo) {
      for (const fn of this.shopWaiters.splice(0)) fn(obj.shopinfo)
      return
    }

    if (cmd === 'moveToArea') {
      if (obj?.areaId) this.roomId = Number(obj.areaId)
      this.currentMap = mapBase(obj?.areaName || '')
      this.currentCell = 'Enter'
      this.currentPad = 'Spawn'
      this.inCombat = false
      this.joinedFirstRoom = true

      const defs = new Map()
      if (Array.isArray(obj?.mondef)) {
        for (const md of obj.mondef) {
          defs.set(String(md.MonID), String(md.strMonName || ''))
        }
      }
      if (Array.isArray(obj?.monmap)) {
        const branchById = new Map()
        if (Array.isArray(obj?.monBranch)) {
          for (const b of obj.monBranch) {
            branchById.set(String(b.MonMapID), b)
          }
        }
        this.roomMonsters = obj.monmap.map((m) => {
          const b = branchById.get(String(m.MonMapID)) || {}
          return {
            monMapId: String(m.MonMapID),
            name: defs.get(String(m.MonID)) || `Monster #${m.MonMapID}`,
            frame: String(b.strFrame || m.strFrame || 'Enter'),
            hp: Number(b.intHP ?? b.intHPMax ?? 1000),
            hpMax: Number(b.intHPMax ?? b.intHP ?? 1000),
            state: Number(b.intState ?? 1),
          }
        })
      } else {
        this.roomMonsters = []
      }

      const mobNames = Array.from(new Set(this.roomMonsters.map((m) => m.name))).slice(0, 4).join(', ')
      this.log(`[map] masuk ${obj.areaName || this.currentMap} (roomId=${this.roomId}, mobs=${this.roomMonsters.length}${mobNames ? `: ${mobNames}` : ''})`)
      for (const fn of this.moveWaiters.splice(0)) fn()
      return
    }

    if (cmd === 'dropItem' && obj?.items && typeof obj.items === 'object') {
      for (const [itemId, itemObj] of Object.entries(obj.items)) {
        const name = String(itemObj?.sName || '')
        const qty = Number(itemObj?.iQty || 1)
        if (name) this.dropMap.set(name.toLowerCase(), String(itemId))
        // Immediately auto-pickup dropped item by real numeric ID!
        this.client?.sendXt('getDrop', this.roomId, String(itemId))
        this._recordItemGain(name || itemId, qty, String(itemId))
        this.log(`[drop] auto-pickup: ${name || itemId} ×${qty} (id=${itemId})`)
      }
      return
    }

    if (cmd === 'addItems' && obj?.items && typeof obj.items === 'object') {
      for (const [itemId, itemObj] of Object.entries(obj.items)) {
        const name = String(itemObj?.sName || '')
        const qty = Number(itemObj?.iQtyNow ?? itemObj?.iQty ?? 1)
        if (name) {
          this.sessionItems.set(name.toLowerCase(), qty)
          if (this.targetClassUnlock && !this.targetClassUnlock.toLowerCase().startsWith('all')) {
            const aliases = this.targetClassUnlock.split('/').map((s) => s.trim().toLowerCase()).filter(Boolean)
            if (aliases.some((a) => name.toLowerCase().includes(a))) {
              this.log(`[class] selamat! ${name} berhasil didapatkan!`)
              this.stop(`Class ${name} berhasil didapatkan!`)
            }
          }
        }
      }
      return
    }

    if (cmd === 'ccqr') {
      this.summary.quests_completed += 1
      this.lastCcqrQuest = String(obj.QuestID || '')
      const repGain = Number(obj.iRep || 0)
      const facName = String(obj.sFactionName || this.targetFaction || '')
      this.log(`[quest] turn-in sukses! #${obj.QuestID || '?'} (+${repGain} rep, +${obj.iGold || 0} gold)`)
      if (Number(obj.iGold) > 0) this.summary.gold += Number(obj.iGold)
      if (Number(obj.iExp) > 0) this.summary.exp += Number(obj.iExp)
      if (repGain > 0 && facName) {
        this._recordRepGain(facName, repGain)
      }
      return
    }

    if (cmd === 'acceptQuest') {
      const ok = obj.bSuccess !== 0 && obj.bSuccess !== false
      this.log(`[quest] accept #${obj.QuestID || '?'} → ${ok ? 'OK' : (obj.sMsg || 'gagal')}`)
      return
    }

    if (cmd === 'ct') {
      if (obj?.m && typeof obj.m === 'object') {
        for (const [mid, mState] of Object.entries(obj.m)) {
          const target = this.roomMonsters.find((m) => m.monMapId === String(mid))
          if (target) {
            const prevState = target.state
            if (mState.intHP !== undefined) target.hp = Math.max(0, Number(mState.intHP))
            if (mState.intHPMax !== undefined) target.hpMax = Math.max(1, Number(mState.intHPMax))
            if (mState.intState !== undefined) target.state = Number(mState.intState)
            if (this.summary.target && this.summary.target.id === target.monMapId) {
              this.summary.target.hp = target.hp
              this.summary.target.hp_max = target.hpMax
            }
            if (prevState !== 0 && (target.state === 0 || target.hp <= 0)) {
              target.state = 0
              target.hp = 0
              if (this.summary.target && this.summary.target.id === target.monMapId) {
                this.summary.target.hp = 0
              }
              this.summary.kills += 1
              this.log(`[kill] ${target.name} mati! (total kill=${this.summary.kills})`)
            }
          }
        }
      }

      if (obj?.p && typeof obj.p === 'object') {
        const myKey = this.username.toLowerCase()
        const me = obj.p[myKey] || obj.p[this.username]
        if (me) {
          if (me.intHP !== undefined) this.playerHp = Number(me.intHP)
          if (me.intHPMax !== undefined) this.playerMaxHp = Number(me.intHPMax)
          if (me.intState !== undefined) {
            const st = Number(me.intState)
            this.inCombat = st === 2
            if (st === 0 && !this.playerDead) {
              this.playerDead = true
              this.summary.deaths += 1
              this.log(`[death] karakter mati — menunggu respawn...`)
            } else if (st !== 0 && this.playerDead) {
              this.playerDead = false
            }
          }
        }
      }

      if (obj?.kills) this.summary.kills += Number(obj.kills || 0)
      if (obj?.died) this.summary.deaths += 1
      return
    }

    if (cmd === 'uotls' || cmd === 'equipItem' || cmd === 'updateClass' || cmd === 'wearItem' || cmd === 'sars') return
    if (obj?.cmd) this.log(`[json] cmd=${obj.cmd}`)
  }

  async _runAutoEnhance(client) {
    const resolvedType =
      this.enhanceType && this.enhanceType !== 'auto'
        ? this.enhanceType
        : (this.classProfile?.enhance || 'Lucky')
    const shopCfg = ENHANCE_SHOPS[resolvedType] || ENHANCE_SHOPS.Lucky
    const shopId = this.playerLevel >= 50 ? shopCfg.high : shopCfg.low
    const gearSlots = new Set(['ar', 'weapon', 'he', 'ba'])
    const equippedGear = (this.inventory || []).filter(
      (i) => i.equipped && (gearSlots.has(String(i.slot).toLowerCase()) || i.type === 'Class' || i.type === 'Helm' || i.type === 'Cape'),
    )

    if (equippedGear.length === 0) {
      this.log(`[enhance] tidak ada gear terpasang untuk di-enhance`)
      return
    }

    const shopInfo = await new Promise((resolve) => {
      const t = setTimeout(() => resolve(null), 4000)
      this.shopWaiters.push((info) => {
        clearTimeout(t)
        resolve(info)
      })
      client.sendXt('loadShop', this.roomId, shopId)
    })

    const shopItems = Array.isArray(shopInfo?.items) ? shopInfo.items : []
    if (shopItems.length === 0) {
      this.log(`[enhance] shop ${shopId} (${resolvedType}) tidak tersedia di sini — lewati enhance`)
      await this._abortableSleep(800)
      return
    }

    // Pick best enhancement item matching type & character level
    const candidates = shopItems
      .filter((it) => Number(it.iLvl || 1) <= Math.max(1, this.playerLevel))
      .sort((a, b) => Number(b.iLvl || 0) - Number(a.iLvl || 0))
    const picked = candidates[0] || shopItems[0]
    const enhItemId = String(picked.ItemID || picked.id || '')
    if (!enhItemId) {
      this.log(`[enhance] gagal membaca ItemID enhancement — lewati`)
      return
    }

    this.log(`[enhance] enhance ${equippedGear.length} gear ke "${picked.sName || resolvedType}" (shop=${shopId}, id=${enhItemId})`)
    for (const item of equippedGear) {
      if (this.stopping || !client.connected) break
      client.sendXt('enhanceItemShop', this.roomId, item.char_item_id, shopId, enhItemId)
      this.log(`[enhance] → ${item.name}`)
      await this._abortableSleep(850)
    }
    await this._abortableSleep(900)
  }

  _waitForMove(timeoutMs = 7000) {
    return new Promise((resolve) => {
      const t = setTimeout(resolve, timeoutMs)
      this.moveWaiters.push(() => {
        clearTimeout(t)
        resolve()
      })
    })
  }

  async _moveToCell(client, cell, pad = 'Left') {
    const targetCell = String(cell || 'Enter')
    if (this.currentCell === targetCell) return
    client.sendXt('moveToCell', this.roomId, targetCell, pad)
    this.currentCell = targetCell
    this.currentPad = pad
    this.log(`[move] pindah cell → ${targetCell} (${pad})`)
    await this._abortableSleep(350)
  }

  async _leaveCombatForTransfer(client) {
    if (this.inCombat || this.currentCell !== 'Enter') {
      await this._moveToCell(client, 'Enter', 'Spawn')
      this.inCombat = false
      await this._abortableSleep(650)
    }
    const sinceTfer = Date.now() - this.lastTferAt
    if (sinceTfer < 2600) {
      await this._abortableSleep(2600 - sinceTfer)
    }
  }

  _findMonster(targetName = '*') {
    const alive = this.roomMonsters.filter((m) => m.state !== 0 && m.hp > 0)
    if (targetName && targetName !== '*') {
      const t = targetName.toLowerCase()
      const aliveMatch = alive.find((m) => m.name.toLowerCase().includes(t))
      if (aliveMatch) return aliveMatch
      const anyMatch = this.roomMonsters.find((m) => m.name.toLowerCase().includes(t))
      if (anyMatch) return anyMatch
    }
    // Prefer monster in current cell first
    return alive.find((m) => m.frame === this.currentCell) || alive[0] || this.roomMonsters[0] || null
  }

  async _fightUntilKill(client, targetName = '*', maxMs = 40000) {
    const mob = this._findMonster(targetName)
    if (!mob) {
      this.log(`[combat] tidak ada monster di ${this.currentMap || 'room ini'}`)
      return
    }

    // Automatically jump to the cell where this monster actually spawns!
    if (mob.frame && mob.frame !== this.currentCell) {
      await this._moveToCell(client, mob.frame, 'Left')
    }

    this.summary.target = {
      id: mob.monMapId,
      name: mob.name,
      cell: mob.frame,
      hp: mob.hp,
      hp_max: mob.hpMax || mob.hp || 1000,
    }

    const effectiveMode = resolveCombatMode(this.combatMode, mob, this.scriptName)
    this.log(
      `[combat] (${this.classProfile.label} • ${effectiveMode.toUpperCase()}) serang ${mob.name} (id=${mob.monMapId}, cell=${mob.frame}, hp=${mob.hp})`,
    )
    const deadline = Date.now() + maxMs
    const startKills = this.summary.kills
    let swings = 0

    while (!this.stopping && client.connected && Date.now() < deadline) {
      if (this.playerDead) {
        await this._abortableSleep(2000)
        client.sendXt('resPlayerTimed', this.roomId, this.userId)
        continue
      }

      // Stop once target died or kill counter increased
      if (mob.state === 0 || mob.hp <= 0 || this.summary.kills > startKills) {
        break
      }

      const skillKey = pickNextSkill(this.classProfile, effectiveMode, this.skillLastUsed, Date.now())
      this.actionId += 1
      swings += 1
      client.sendXt('gar', this.roomId, this.actionId, `${skillKey}>m:${mob.monMapId}`, 'wvz')

      // Rest check if HP drops below 40%
      if (this.playerMaxHp > 0 && this.playerHp > 0 && this.playerHp < this.playerMaxHp * 0.4) {
        client.sendXt('restPlayer', this.roomId)
      }

      await this._abortableSleep(950)
    }

    if (swings > 0 && mob.state !== 0 && mob.hp > 0 && !this.stopping) {
      this.log(`[combat] ${mob.name} selesai giliran (${swings} skill)`)
    }
  }

  async _executeCommands(client) {
    const cmds = this.commands.length > 0 ? this.commands : [{ type: 'delay', ms: 2000, label: 'Idle' }]
    let idx = 0

    while (!this.stopping && client.connected) {
      const cmd = cmds[idx]
      this.summary.step = idx + 1
      this.summary.steps = cmds.length
      this.summary.stage = cmd.label || cmd.type

      if (cmd.type === 'join') {
        const cleanMap = normalizeMapName(cmd.map || 'battleon-99999')
        if (this.currentMap !== mapBase(cleanMap)) {
          await this._leaveCombatForTransfer(client)
          if (this.stopping || !client.connected) break
          this.lastTferAt = Date.now()
          client.sendXt('cmd', this.roomId, 'tfer', this.username, cleanMap)
          await this._waitForMove(7000)
          await this._abortableSleep(650)
        }
      } else if (cmd.type === 'move') {
        await this._moveToCell(client, cmd.cell || 'Enter', cmd.pad || 'Spawn')
      } else if (cmd.type === 'quest_accept') {
        client.sendXt('acceptQuest', this.roomId, cmd.quest_id || '0')
        await this._abortableSleep(550)
      } else if (cmd.type === 'quest_complete') {
        client.sendXt('tryQuestComplete', this.roomId, cmd.quest_id || '0', -1, 'false')
        await this._abortableSleep(700)
      } else if (cmd.type === 'kill') {
        await this._fightUntilKill(client, cmd.target || '*', 40000)
      } else if (cmd.type === 'kill_for') {
        const needItem = String(cmd.item || '').toLowerCase()
        const needQty = Math.max(1, Number(cmd.qty || 1))
        let rounds = 0
        while (!this.stopping && client.connected && rounds < 25) {
          const have = this.sessionItems.get(needItem) || 0
          if (needItem && have >= needQty) {
            this.log(`[farm] target ${cmd.item} tercapai (${have}/${needQty})`)
            break
          }
          await this._fightUntilKill(client, cmd.target || '*', 35000)
          rounds += 1
        }
      } else if (cmd.type === 'skill') {
        this.actionId += 1
        const mob = this._findMonster('*')
        if (mob) {
          if (mob.frame && mob.frame !== this.currentCell) {
            await this._moveToCell(client, mob.frame, 'Left')
          }
          const rawIdx = Number(cmd.index || 1)
          const mappedKey = rawIdx <= 1 ? 'aa' : `a${Math.min(4, rawIdx)}`
          client.sendXt('gar', this.roomId, this.actionId, `${mappedKey}>m:${mob.monMapId}`, 'wvz')
        }
        await this._abortableSleep(950)
      } else if (cmd.type === 'get_drop') {
        const key = String(cmd.item_id || cmd.item || '').toLowerCase()
        const resolvedId = /^\d+$/.test(key) ? key : (this.dropMap.get(key) || '')
        if (resolvedId) {
          client.sendXt('getDrop', this.roomId, resolvedId)
          this.log(`[drop] ambil ${cmd.item} (id=${resolvedId})`)
        }
        await this._abortableSleep(350)
      } else if (cmd.type === 'delay') {
        await this._abortableSleep(Math.min(10000, Number(cmd.ms || 500)))
      } else if (cmd.type === 'goto' && cmd.target && this.labelIndex.has(String(cmd.target))) {
        idx = this.labelIndex.get(String(cmd.target))
        this.summary.script_restarts += 1
        continue
      }

      if (this.stopping) break
      if (!client.connected) {
        throw new Error('Koneksi socket terputus di tengah script.')
      }
      idx += 1
      if (idx >= cmds.length) {
        if (!this.loopScript) break
        idx = 0
        this.summary.script_restarts += 1
      }
    }
    if (!this.stopping && !client.connected) {
      throw new Error('Koneksi socket ditutup oleh server.')
    }
  }
}
