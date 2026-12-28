export const GOLD_CAP = 100_000_000
export const GOLD_CAP_WARN_THRESHOLD = 95_000_000
export const CLASS_RANK_THRESHOLDS = [0, 900, 3600, 10000, 22500, 44100, 78400, 129600, 202500, 302500]
export const CLASS_MAX_CP = 302500

export const BOOST_ITEMS_BY_KIND = {
  xp: { ids: ['27552', '22448', '19189'], pattern: /\b(xp|exp|experience)\s*boost\b/i, field: 'iBoostXP', label: 'XP Boost' },
  gold: { ids: ['27554', '22450', '19763'], pattern: /\bgold\s*boost\b/i, field: 'iBoostG', label: 'Gold Boost' },
  rep: { ids: ['27553', '22449', '19762'], pattern: /\b(rep|reputation)\s*boost\b/i, field: 'iBoostRep', label: 'Rep Boost' },
  cp: { ids: ['27555', '22447', '19761'], pattern: /\b(cp|class(\s*points?)?)\s*boost\b/i, field: 'iBoostCP', label: 'Class Boost' },
}

export function findBoostItem(list, kind = 'xp', preferredName = '') {
  if (!Array.isArray(list)) return null
  const cfg = BOOST_ITEMS_BY_KIND[String(kind || 'xp').toLowerCase()]
  if (!cfg) return null
  const pref = String(preferredName || '').trim().toLowerCase()
  if (pref) {
    const exact = list.find((it) => it && String(it.name || '').trim().toLowerCase() === pref)
    if (exact) return exact
  }
  for (const id of cfg.ids) {
    const byId = list.find((it) => it && String(it.item_id ?? '') === id)
    if (byId) return byId
  }
  return list.find((it) => it && cfg.pattern.test(String(it.name || ''))) || null
}

export function parseGearBoosts(inventory = []) {
  const boosts = { exp: 0, gold: 0, rep: 0, cp: 0, dmgAll: 0 }
  if (!Array.isArray(inventory)) return boosts
  for (const it of inventory) {
    if (!it?.equipped || !it?.meta) continue
    for (const part of String(it.meta).split(',')) {
      const [kRaw, vRaw] = part.split(':')
      const k = String(kRaw || '').trim().toLowerCase()
      const v = Number(vRaw)
      if (!Number.isFinite(v) || v <= 0) continue
      const pct = v > 1 && v <= 5 ? Math.round((v - 1) * 100) : Math.round(v)
      if (k === 'exp') boosts.exp = Math.max(boosts.exp, pct)
      else if (k === 'gold') boosts.gold = Math.max(boosts.gold, pct)
      else if (k === 'rep') boosts.rep = Math.max(boosts.rep, pct)
      else if (k === 'cp') boosts.cp = Math.max(boosts.cp, pct)
      else if (k === 'dmgall') boosts.dmgAll = Math.max(boosts.dmgAll, pct)
    }
  }
  return boosts
}

export function checkAchievementBit(achievements, field, index) {
  if (!achievements || typeof achievements !== 'object' || !field) return null
  const idx = Number(index)
  if (!Number.isSafeInteger(idx) || idx < 0 || idx > 31) return null
  const raw = achievements[field]
  if (raw === undefined || raw === null) return null
  const num = Number(raw)
  if (!Number.isFinite(num)) return null
  return ((num >>> 0) & (1 << idx)) !== 0
}

export function estimateRemainingExpToLevel(curLevel, curExp, curToLevel, targetLevel) {
  const lvl = Math.max(1, Number(curLevel || 1))
  const tgt = Math.min(100, Math.max(0, Number(targetLevel || 0)))
  if (tgt <= lvl) return 0
  let totalRem = 0
  if (curExp != null && curToLevel != null && Number(curToLevel) > 0) {
    totalRem += Math.max(0, Number(curToLevel) - Number(curExp))
  } else {
    totalRem += Math.round(1000 * Math.pow(lvl, 2.35))
  }
  for (let l = lvl + 1; l < tgt; l += 1) {
    totalRem += Math.round(1000 * Math.pow(l, 2.35))
  }
  return totalRem
}

export function computeFarmingRates(summary = {}, targetLevel = 0) {
  const elapsedSec = Math.max(0, Number(summary.duration_seconds || 0))
  const hours = elapsedSec > 0 ? elapsedSec / 3600 : 0
  const gold = Number(summary.gold || 0)
  const exp = Number(summary.exp || 0)
  const kills = Number(summary.kills || 0)
  const quests = Number(summary.quests_completed || 0)
  const classGained = Number(summary.active_class?.gained || 0)
  const rate = (val) => (elapsedSec >= 3 && val > 0 ? Math.round(val / hours) : 0)
  const expPerHour = rate(exp)
  const cpPerHour = rate(classGained)

  let etaLevelSec = null
  const curLvl = Number(summary.player_level || 0)
  if (expPerHour > 0 && summary.player_exp != null && summary.player_exp_to_level != null && curLvl < 100) {
    const remExp = Math.max(0, Number(summary.player_exp_to_level) - Number(summary.player_exp))
    etaLevelSec = Math.round((remExp / expPerHour) * 3600)
  }

  let etaTargetLevelSec = null
  const tgtLvl = Math.min(100, Math.max(0, Number(targetLevel || summary.target_level || 0)))
  if (expPerHour > 0 && tgtLvl > curLvl && curLvl > 0) {
    const remTargetExp = estimateRemainingExpToLevel(curLvl, summary.player_exp, summary.player_exp_to_level, tgtLvl)
    etaTargetLevelSec = Math.round((remTargetExp / expPerHour) * 3600)
  }

  let etaClassNextSec = null
  let etaClassMaxSec = null
  if (cpPerHour > 0 && summary.active_class && !summary.active_class.maxed) {
    const remNext = Math.max(0, Number(summary.active_class.remaining_cp ?? (Number(summary.active_class.required_cp || 0) - Number(summary.active_class.current_cp || 0))))
    const remMax = Math.max(0, CLASS_MAX_CP - Number(summary.active_class.cp || 0))
    etaClassNextSec = Math.round((remNext / cpPerHour) * 3600)
    etaClassMaxSec = Math.round((remMax / cpPerHour) * 3600)
  }

  return {
    elapsed_seconds: elapsedSec,
    gold_per_hour: rate(gold),
    exp_per_hour: expPerHour,
    cp_per_hour: cpPerHour,
    kills_per_hour: rate(kills),
    quests_per_hour: rate(quests),
    eta_level_sec: etaLevelSec,
    target_level: tgtLvl,
    eta_target_level_sec: etaTargetLevelSec,
    eta_class_next_sec: etaClassNextSec,
    eta_class_rank10_sec: etaClassMaxSec,
  }
}

export function normalizeClassProgress(name, rawCp = 0, options = {}) {
  const cp = Math.max(0, Math.min(CLASS_MAX_CP, Math.trunc(Number(rawCp || 0))))
  let rank = 1
  for (let i = 1; i < CLASS_RANK_THRESHOLDS.length; i += 1) {
    if (cp >= CLASS_RANK_THRESHOLDS[i]) rank = i + 1
  }
  const baseCp = CLASS_RANK_THRESHOLDS[rank - 1] || 0
  const nextCp = rank >= 10 ? CLASS_MAX_CP : CLASS_RANK_THRESHOLDS[rank]
  const currentCp = rank >= 10 ? nextCp : Math.max(0, cp - baseCp)
  const requiredCp = rank >= 10 ? nextCp : Math.max(1, nextCp - baseCp)
  const remainingCp = rank >= 10 ? 0 : Math.max(0, requiredCp - currentCp)
  return {
    name: String(name || 'Unknown Class'),
    equipped: Boolean(options.equipped),
    rank,
    cp,
    base_cp: baseCp,
    next_cp: nextCp,
    current_cp: currentCp,
    required_cp: requiredCp,
    remaining_cp: remainingCp,
    maxed: rank >= 10,
    percent: rank >= 10 ? 100 : Math.min(100, Math.round((currentCp / requiredCp) * 100)),
    gained: Math.max(0, Math.trunc(Number(options.gained || 0))),
  }
}

export function pickActiveClass(inventory, preferredName = '', gainedByName = null) {
  if (!Array.isArray(inventory)) return null
  const classes = inventory.filter(
    (i) => i && (i.type === 'Class' || String(i.slot || '').toLowerCase() === 'ar'),
  )
  if (!classes.length) return null
  const pref = String(preferredName || '').trim().toLowerCase()
  const active =
    classes.find((c) => c.equipped) ||
    (pref ? classes.find((c) => String(c.name || '').trim().toLowerCase() === pref) : null) ||
    classes[0]
  if (!active) return null
  const key = String(active.name || '').trim().toLowerCase()
  const gained = gainedByName instanceof Map ? (gainedByName.get(key) || 0) : 0
  return normalizeClassProgress(active.name, active.quantity ?? active.cp ?? 0, {
    equipped: Boolean(active.equipped),
    gained,
  })
}

export function parseDropList(raw) {
  if (Array.isArray(raw)) {
    return Array.from(new Set(raw.map((s) => String(s || '').trim().toLowerCase()).filter(Boolean)))
  }
  return Array.from(
    new Set(
      String(raw || '')
        .split(/[\r\n,;]+/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    ),
  )
}

export function extractScriptItemNames(commands = []) {
  const names = new Set()
  for (const cmd of commands || []) {
    if ((cmd.type === 'kill_for' || cmd.type === 'get_drop' || cmd.type === 'if_item' || cmd.type === 'if_bank' || cmd.type === 'bank_in' || cmd.type === 'bank_out' || cmd.type === 'buy_item') && cmd.item && cmd.item !== '*') {
      names.add(String(cmd.item).trim().toLowerCase())
    }
    if (cmd.type === 'require' && (cmd.kind === 'item' || cmd.kind === 'temp') && cmd.target) {
      names.add(String(cmd.target).trim().toLowerCase())
    }
  }
  return names
}

/**
 * Decide whether an incoming drop should be accepted or rejected.
 * Script-required items and stopItem are auto-allowed in whitelist mode unless explicitly blacklisted.
 */
export function decideDropAction(itemName, opts = {}) {
  const name = String(itemName || '').trim().toLowerCase()
  const dropMode = opts.dropMode === 'whitelist' ? 'whitelist' : 'all'
  const whitelist = parseDropList(opts.whitelist)
  const blacklist = parseDropList(opts.blacklist)
  const stopItem = String(opts.stopItem || '').trim().toLowerCase()
  const scriptItems = opts.scriptNeededItems instanceof Set ? opts.scriptNeededItems : new Set(parseDropList(opts.scriptNeededItems))

  if (!name) return { action: 'accept', reason: 'empty_name' }

  if (blacklist.some((b) => name === b)) {
    return { action: 'reject', reason: 'blacklist' }
  }

  if (stopItem && name === stopItem) {
    return { action: 'accept', reason: 'stop_item' }
  }

  if (dropMode === 'all') {
    return { action: 'accept', reason: 'allow_all' }
  }

  for (const reqItem of scriptItems) {
    if (name === reqItem) {
      return { action: 'accept', reason: 'script_required' }
    }
  }

  if (whitelist.some((w) => name === w)) {
    return { action: 'accept', reason: 'whitelist' }
  }

  return { action: 'reject', reason: 'not_in_whitelist' }
}

export function isNearGoldCap(gold) {
  return Number(gold || 0) >= GOLD_CAP_WARN_THRESHOLD
}

export function isBagNearFull(itemCount, bagSlots = 60) {
  const slots = Number(bagSlots || 0)
  if (slots <= 0) return false
  return Number(itemCount || 0) >= Math.max(1, slots - 2)
}

function compareOp(left, op = '>=', right = 0) {
  const a = Number(left || 0)
  const b = Number(right || 0)
  switch (String(op || '>=')) {
    case '>': return a > b
    case '>=': return a >= b
    case '<': return a < b
    case '<=': return a <= b
    case '==':
    case '=': return a === b
    case '!=': return a !== b
    default: return a >= b
  }
}

export function getItemQtyFromList(list, itemName) {
  if (!Array.isArray(list) || !itemName) return 0
  const target = String(itemName).trim().toLowerCase()
  let total = 0
  for (const it of list) {
    const nm = String(it?.name || it?.sName || '').trim().toLowerCase()
    if (nm === target) {
      total += Number(it?.quantity ?? it?.iQty ?? 1)
    }
  }
  return total
}

export function getTempQty(tempInventory, itemName) {
  if (!itemName) return 0
  const target = String(itemName).trim().toLowerCase()
  if (tempInventory instanceof Map) {
    let total = 0
    for (const [k, v] of tempInventory.entries()) {
      if (k === target) total += Number(v || 0)
    }
    return total
  }
  if (Array.isArray(tempInventory)) {
    return getItemQtyFromList(tempInventory, itemName)
  }
  if (tempInventory && typeof tempInventory === 'object') {
    let total = 0
    for (const [k, v] of Object.entries(tempInventory)) {
      const kl = k.toLowerCase()
      if (kl === target) total += Number(v || 0)
    }
    return total
  }
  return 0
}

export function getFactionInfo(reputation, factionName) {
  if (!Array.isArray(reputation) || !factionName) return { rank: 0, xp: 0, maxed: false }
  const target = String(factionName).trim().toLowerCase()
  const fac = reputation.find((f) => String(f?.name || '').trim().toLowerCase() === target)
  if (!fac) return { rank: 0, xp: 0, maxed: false }
  return {
    name: fac.name,
    rank: Number(fac.rank || 0),
    xp: Number(fac.xp ?? fac.total ?? 0),
    maxed: Boolean(fac.maxed || Number(fac.rank || 0) >= 10),
  }
}

export function hasOwnedClass(inventory, bank, className) {
  if (!className) return false
  const aliases = String(className)
    .split('/')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
  const check = (list) =>
    Array.isArray(list) &&
    list.some(
      (i) =>
        (i?.type === 'Class' || String(i?.slot || '').toLowerCase() === 'ar') &&
        aliases.some((a) => String(i?.name || '').trim().toLowerCase() === a),
    )
  return check(inventory) || check(bank)
}

export function getTotalItemQty(state, itemName) {
  return getScopedItemQty(state, itemName, 'total')
}

export function getScopedItemQty(state, itemName, scope = 'total') {
  const selectedScope = String(scope).toLowerCase()
  const invQty = getItemQtyFromList(state.inventory, itemName)
  const bankQty = getItemQtyFromList(state.bank, itemName)
  const tempQty = getTempQty(state.tempInventory, itemName)
  if (selectedScope === 'inv' || selectedScope === 'inventory') return invQty
  if (selectedScope === 'bank') return bankQty
  if (selectedScope === 'temp') return tempQty
  if (selectedScope === 'available') return invQty + tempQty
  return invQty + tempQty + bankQty
}

/**
 * Resolve AQW World.getQuestValue(slot) from strQuests / strQuests2 / strQuests3...
 * Returns integer 0..35 when verified from server user data, or null when unknown.
 */
export function getQuestSlotValue(questStrings, slot) {
  const slotNum = Number(slot)
  if (!Number.isSafeInteger(slotNum) || slotNum < 0) return null
  if (!questStrings || typeof questStrings !== 'object') return null
  const chunk = Math.floor(slotNum / 100)
  const field = chunk > 0 ? `strQuests${chunk + 1}` : 'strQuests'
  const str = questStrings[field]
  if (typeof str !== 'string') return null
  const index = slotNum % 100
  if (index >= str.length) return null
  const val = Number.parseInt(str.charAt(index), 36)
  return Number.isFinite(val) && val >= 0 ? val : null
}

/**
 * Apply updateQuest (iIndex, iValue) to strQuests* using base-36 single-char encoding.
 */
export function updateQuestSlotValue(questStrings, slot, value) {
  const slotNum = Number(slot)
  const valNum = Number(value)
  if (!Number.isSafeInteger(slotNum) || slotNum < 0) return questStrings
  if (!Number.isSafeInteger(valNum) || valNum < 0 || valNum > 35) return questStrings
  const next = questStrings && typeof questStrings === 'object' ? { ...questStrings } : {}
  const chunk = Math.floor(slotNum / 100)
  const field = chunk > 0 ? `strQuests${chunk + 1}` : 'strQuests'
  const index = slotNum % 100
  const base = typeof next[field] === 'string' ? next[field] : ''
  const padded = base.length <= index ? base.padEnd(index + 1, '0') : base
  next[field] = padded.slice(0, index) + valNum.toString(36) + padded.slice(index + 1)
  return next
}

export function evaluateQuestProgress(cmd = {}, state = {}) {
  const qid = cmd.quest_id != null ? String(cmd.quest_id).trim() : ''
  const metaMap = state.questMeta
  const meta =
    metaMap instanceof Map
      ? metaMap.get(qid)
      : metaMap && typeof metaMap === 'object'
        ? metaMap[qid]
        : null

  const slot = Number.isSafeInteger(Number(cmd.slot)) && Number(cmd.slot) >= 0
    ? Number(cmd.slot)
    : Number.isSafeInteger(Number(meta?.slot)) && Number(meta.slot) >= 0
      ? Number(meta.slot)
      : -1
  const required = Number.isSafeInteger(Number(cmd.value)) && Number(cmd.value) > 0
    ? Number(cmd.value)
    : Number.isSafeInteger(Number(meta?.value)) && Number(meta.value) > 0
      ? Number(meta.value)
      : 0
  const field = typeof cmd.field === 'string' && cmd.field.trim()
    ? cmd.field.trim()
    : (typeof meta?.field === 'string' && meta.field.trim() ? meta.field.trim() : '')
  const bitIndex = Number.isSafeInteger(Number(cmd.index)) && Number(cmd.index) >= 0
    ? Number(cmd.index)
    : (Number.isSafeInteger(Number(meta?.index)) && Number(meta.index) >= 0 ? Number(meta.index) : -1)

  if (field && bitIndex >= 0) {
    const bitDone = checkAchievementBit(state.achievements, field, bitIndex)
    if (bitDone !== null && (slot < 0 || required <= 0 || bitDone)) {
      return {
        status: bitDone ? 'completed' : 'incomplete',
        questId: qid,
        slot,
        required: Math.max(1, required),
        actual: bitDone ? Math.max(1, required) : 0,
        label: `Daily/Weekly #${qid || '?'} (${bitDone ? 'Selesai' : 'Belum'})`,
        reason: bitDone ? 'completed' : 'incomplete',
      }
    }
  }

  const label = `Quest #${qid || '?'} (slot=${slot >= 0 ? slot : '?'})`
  if (slot < 0 || required <= 0) {
    if (field && bitIndex >= 0) {
      return {
        status: 'unknown',
        questId: qid,
        slot,
        required: 1,
        actual: null,
        label: `Daily/Weekly #${qid || '?'} (${field}:${bitIndex})`,
        reason: `Status bit harian/mingguan ${field}[${bitIndex}] untuk Quest #${qid || '?'} belum diterima dari server (initUserData).`,
      }
    }
    return {
      status: 'unknown',
      questId: qid,
      slot,
      required,
      actual: null,
      label,
      reason: `Metadata progres Quest #${qid || '?'} (iSlot/iValue) belum tersedia dari server.`,
    }
  }

  const actual = getQuestSlotValue(state.questStrings, slot)
  if (actual === null) {
    return {
      status: 'unknown',
      questId: qid,
      slot,
      required,
      actual: null,
      label,
      reason: `Nilai progres karakter untuk Quest #${qid || '?'} (slot ${slot}) belum diterima dari server (initUserData).`,
    }
  }

  const completed = actual >= required
  return {
    status: completed ? 'completed' : 'incomplete',
    questId: qid,
    slot,
    required,
    actual,
    label: `Quest #${qid || '?'} (${actual}/${required})`,
    reason: completed ? 'completed' : 'incomplete',
  }
}

/**
 * Evaluate conditional script command against live bot state.
 */
export function evaluateCondition(cmd, state = {}) {
  const t = String(cmd?.type || '').toLowerCase()
  if (t === 'if_quest') {
    const progress = evaluateQuestProgress(cmd, state)
    if (progress.status === 'unknown') {
      return {
        matched: false,
        unknown: true,
        status: 'unknown',
        current: null,
        required: progress.required,
        label: progress.label,
        reason: progress.reason,
      }
    }
    const mode = String(cmd.match || 'completed').toLowerCase() === 'incomplete' ? 'incomplete' : 'completed'
    return {
      matched: progress.status === mode,
      unknown: false,
      status: progress.status,
      current: progress.actual,
      required: progress.required,
      label: progress.label,
    }
  }
  if (t === 'if_level') {
    const hasLevel = Number.isSafeInteger(Number(state.playerLevel)) && Number(state.playerLevel) > 0
    if (!hasLevel) {
      return {
        matched: false,
        unknown: true,
        status: 'unknown',
        current: null,
        required: Number(cmd.level ?? 1),
        label: `Level ${cmd.level ?? 1}`,
        reason: 'Level karakter dari server belum diketahui.',
      }
    }
    const current = Number(state.playerLevel)
    const target = Number(cmd.level ?? cmd.value ?? 1)
    return {
      matched: compareOp(current, cmd.op || '>=', target),
      current,
      required: target,
      label: `Level (${current}/${target})`,
    }
  }
  if (t === 'if_item' || t === 'if_qty') {
    const current = getScopedItemQty(state, cmd.item, cmd.scope)
    const target = Number(cmd.qty ?? cmd.value ?? 1)
    return {
      matched: compareOp(current, cmd.op || '>=', target),
      current,
      required: target,
      label: `${cmd.item} (${current}/${target})`,
    }
  }
  if (t === 'if_bank') {
    const current = getItemQtyFromList(state.bank, cmd.item)
    const target = Number(cmd.qty ?? cmd.value ?? 1)
    return {
      matched: compareOp(current, cmd.op || '>=', target),
      current,
      required: target,
      label: `Bank ${cmd.item} (${current}/${target})`,
    }
  }
  if (t === 'if_rep') {
    const fac = getFactionInfo(state.reputation, cmd.faction)
    const target = Number(cmd.rank ?? cmd.value ?? 10)
    return {
      matched: compareOp(fac.rank, cmd.op || '>=', target),
      current: fac.rank,
      required: target,
      label: `Rep ${cmd.faction} (Rank ${fac.rank}/${target})`,
    }
  }
  if (t === 'if_gold') {
    const current = Number(state.gold || 0)
    const target = Number(cmd.amount ?? cmd.value ?? 0)
    return {
      matched: compareOp(current, cmd.op || '>=', target),
      current,
      required: target,
      label: `Gold (${current.toLocaleString('id-ID')}/${target.toLocaleString('id-ID')})`,
    }
  }
  if (t === 'if_class') {
    const owned = hasOwnedClass(state.inventory, state.bank, cmd.name)
    return {
      matched: owned,
      current: owned ? 1 : 0,
      required: 1,
      label: `Class ${cmd.name}`,
    }
  }
  if (t === 'if_map') {
    const current = String(state.currentMap || '').toLowerCase()
    const target = String(cmd.map || '').toLowerCase().split('-')[0]
    return {
      matched: Boolean(target && current === target),
      current,
      required: target,
      label: `Map ${target}`,
    }
  }
  return { matched: false, current: 0, required: 0, label: cmd?.label || t }
}

/**
 * Derive a live requirement tracker checklist from script commands & naming conventions.
 */
export function buildRequirements(commands = [], scriptName = '', state = {}) {
  const reqs = []
  const seen = new Set()
  const add = (r) => {
    const k = `${r.type}:${String(r.target || '').toLowerCase()}`
    if (seen.has(k)) return
    seen.add(k)
    reqs.push(r)
  }

  const name = String(scriptName || '')
  const repMatch = name.match(/^Rep\s+—\s+(.+)$/i)
  if (repMatch) {
    const faction = repMatch[1].trim()
    const fac = getFactionInfo(state.reputation, faction)
    add({
      id: `rep-${faction.toLowerCase().replace(/\s+/g, '-')}`,
      type: 'rep',
      target: faction,
      label: `Rank 10 ${faction}`,
      current: fac.rank,
      required: 10,
      done: fac.rank >= 10,
      source: 'script',
    })
  }

  const classMatch = name.match(/^Class\s+—\s+([^(]+)/i)
  if (classMatch && !classMatch[1].trim().toLowerCase().startsWith('all')) {
    const cls = classMatch[1].trim()
    const owned = hasOwnedClass(state.inventory, state.bank, cls)
    add({
      id: `class-${cls.toLowerCase().replace(/\s+/g, '-')}`,
      type: 'class',
      target: cls,
      label: `Unlock Class ${cls}`,
      current: owned ? 1 : 0,
      required: 1,
      done: owned,
      source: 'script',
    })
  }

  for (const cmd of commands || []) {
    if (cmd.type === 'require') {
      const kind = String(cmd.kind || 'item').toLowerCase()
      if (kind === 'rep') {
        const fac = getFactionInfo(state.reputation, cmd.target)
        const targetRank = Number(cmd.qty || 10)
        add({
          id: `req-rep-${cmd.target}`,
          type: 'rep',
          target: cmd.target,
          label: cmd.label || `Rep ${cmd.target} Rank ${targetRank}`,
          current: fac.rank,
          required: targetRank,
          done: fac.rank >= targetRank,
          source: 'command',
        })
      } else if (kind === 'gold') {
        const g = Number(state.gold || 0)
        const targetGold = Number(cmd.qty || 0)
        add({
          id: `req-gold-${targetGold}`,
          type: 'gold',
          target: 'Gold',
          label: cmd.label || `Gold ${targetGold.toLocaleString('id-ID')}`,
          current: g,
          required: targetGold,
          done: g >= targetGold,
          source: 'command',
        })
      } else if (kind === 'class') {
        const owned = hasOwnedClass(state.inventory, state.bank, cmd.target)
        add({
          id: `req-class-${cmd.target}`,
          type: 'class',
          target: cmd.target,
          label: cmd.label || `Class ${cmd.target}`,
          current: owned ? 1 : 0,
          required: 1,
          done: owned,
          source: 'command',
        })
      } else {
        const qty = getTotalItemQty(state, cmd.target)
        const need = Number(cmd.qty || 1)
        add({
          id: `req-item-${cmd.target}`,
          type: 'item',
          target: cmd.target,
          label: cmd.label || cmd.target,
          current: qty,
          required: need,
          done: qty >= need,
          source: 'command',
        })
      }
    } else if (cmd.type === 'kill_for' && cmd.item && cmd.item !== '*') {
      const qty = getScopedItemQty(state, cmd.item, cmd.scope)
      const need = Number(cmd.qty || 1)
      add({
        id: `farm-${cmd.item}`,
        type: 'item',
        target: cmd.item,
        label: cmd.item,
        current: qty,
        required: need,
        done: qty >= need,
        source: 'kill_for',
      })
    } else if (cmd.type === 'if_item' && cmd.item) {
      const qty = getTotalItemQty(state, cmd.item)
      const need = Number(cmd.qty || 1)
      add({
        id: `if-item-${cmd.item}`,
        type: 'item',
        target: cmd.item,
        label: cmd.item,
        current: qty,
        required: need,
        done: compareOp(qty, cmd.op || '>=', need),
        source: 'condition',
      })
    } else if (cmd.type === 'if_rep' && cmd.faction) {
      const fac = getFactionInfo(state.reputation, cmd.faction)
      const need = Number(cmd.rank || 10)
      add({
        id: `if-rep-${cmd.faction}`,
        type: 'rep',
        target: cmd.faction,
        label: `Rep ${cmd.faction}`,
        current: fac.rank,
        required: need,
        done: compareOp(fac.rank, cmd.op || '>=', need),
        source: 'condition',
      })
    } else if (cmd.type === 'if_gold') {
      const g = Number(state.gold || 0)
      const need = Number(cmd.amount || 0)
      add({
        id: `if-gold-${need}`,
        type: 'gold',
        target: 'Gold',
        label: 'Gold',
        current: g,
        required: need,
        done: compareOp(g, cmd.op || '>=', need),
        source: 'condition',
      })
    } else if (cmd.type === 'if_class' && cmd.name) {
      const owned = hasOwnedClass(state.inventory, state.bank, cmd.name)
      add({
        id: `if-class-${cmd.name}`,
        type: 'class',
        target: cmd.name,
        label: `Class ${cmd.name}`,
        current: owned ? 1 : 0,
        required: 1,
        done: owned,
        source: 'condition',
      })
    } else if (cmd.type === 'if_level') {
      const curLvl = Number.isSafeInteger(Number(state.playerLevel)) ? Number(state.playerLevel) : 0
      const needLvl = Number(cmd.level || 1)
      add({
        id: `if-level-${needLvl}`,
        type: 'level',
        target: 'Level',
        label: `Level ${needLvl}`,
        current: curLvl,
        required: needLvl,
        done: curLvl > 0 && compareOp(curLvl, cmd.op || '>=', needLvl),
        source: 'condition',
      })
    } else if (cmd.type === 'if_quest' && cmd.quest_id) {
      const qProgress = evaluateQuestProgress(cmd, state)
      add({
        id: `if-quest-${cmd.quest_id}`,
        type: 'quest',
        target: String(cmd.quest_id),
        label: cmd.label || `Quest #${cmd.quest_id}`,
        current: qProgress.actual ?? 0,
        required: qProgress.required || 1,
        done: qProgress.status === 'completed',
        unknown: qProgress.status === 'unknown',
        source: 'condition',
      })
    }
  }

  if (state.stopItem) {
    const key = String(state.stopItem).trim().toLowerCase()
    const qty = state.sessionItems instanceof Map ? state.sessionItems.get(key) || 0 : 0
    const need = Math.max(1, Number(state.stopQty || 1))
    add({
      id: `stop-${state.stopItem}`,
      type: 'stop_item',
      target: state.stopItem,
      label: `Stop Item: ${state.stopItem}`,
      current: qty,
      required: need,
      done: qty >= need,
      source: 'stop_cond',
    })
  }

  return reqs
}

const SPECIAL_MAP_ACCESS = {
  seraphicwardage: 'Butuh Story Seraphic War (#6245)',
  judgement: 'Bagian dari Legion Fealty / Story Underworld',
  revenant: 'Akses Undead Legion (#793 & Undead Champion)',
  icestormarena: 'Monster Lv. 99 direkomendasikan Lv. 75+',
  tercessuinotlim: 'Siapkan item syarat area / Bone Dust',
}

export function buildPreStartReadiness(commands = [], scriptName = '', state = {}) {
  const baseReqs = buildRequirements(commands, scriptName, state)
  const checks = baseReqs.map((r) => {
    let status = r.done ? 'ready' : 'missing'
    let detail = `${r.current ?? 0}/${r.required ?? 1}`
    if (r.type === 'quest' && r.unknown) {
      status = 'unverified'
      detail = 'Progres quest diverifikasi saat login AQW'
    } else if (r.type === 'level' && !r.current) {
      status = 'unverified'
      detail = `Perlu Level ${r.required} (cek cache/server saat login)`
    }
    return {
      category: r.type === 'rep' ? 'Reputation' : r.type === 'level' ? 'Level' : r.type === 'quest' ? 'Quest' : r.type === 'class' ? 'Class' : 'Item',
      label: r.label,
      status,
      detail,
    }
  })

  const seenMaps = new Set()
  for (const cmd of commands || []) {
    if (cmd?.type === 'join' && cmd.map) {
      const base = String(cmd.map).split('-')[0].toLowerCase()
      if (SPECIAL_MAP_ACCESS[base] && !seenMaps.has(base)) {
        seenMaps.add(base)
        checks.push({
          category: 'Map Access',
          label: `Akses /join ${base}`,
          status: 'unverified',
          detail: SPECIAL_MAP_ACCESS[base],
        })
      }
    }
    if (cmd?.type === 'buy_item' && cmd.shop_id === 215) {
      checks.push({
        category: 'AC Approval',
        label: `Persetujuan AC: ${cmd.item} (Shop #215)`,
        status: 'unverified',
        detail: 'Bot otomatis jeda meminta konfirmasi AC jika belum dimiliki.',
      })
    }
  }
  return checks
}
