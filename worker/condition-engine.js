export const GOLD_CAP = 100_000_000
export const GOLD_CAP_WARN_THRESHOLD = 95_000_000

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
    if ((cmd.type === 'kill_for' || cmd.type === 'get_drop' || cmd.type === 'if_item' || cmd.type === 'if_bank' || cmd.type === 'bank_in' || cmd.type === 'bank_out') && cmd.item && cmd.item !== '*') {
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

  if (blacklist.some((b) => name === b || name.includes(b))) {
    return { action: 'reject', reason: 'blacklist' }
  }

  if (stopItem && (name === stopItem || name.includes(stopItem))) {
    return { action: 'accept', reason: 'stop_item' }
  }

  if (dropMode === 'all') {
    return { action: 'accept', reason: 'allow_all' }
  }

  for (const reqItem of scriptItems) {
    if (name === reqItem || name.includes(reqItem)) {
      return { action: 'accept', reason: 'script_required' }
    }
  }

  if (whitelist.some((w) => name === w || name.includes(w))) {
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
    if (nm === target || nm.includes(target)) {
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
      if (k === target || k.includes(target)) total += Number(v || 0)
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
      if (kl === target || kl.includes(target)) total += Number(v || 0)
    }
    return total
  }
  return 0
}

export function getFactionInfo(reputation, factionName) {
  if (!Array.isArray(reputation) || !factionName) return { rank: 0, xp: 0, maxed: false }
  const target = String(factionName).trim().toLowerCase()
  const fac = reputation.find((f) => String(f?.name || '').toLowerCase().includes(target))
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
        aliases.some((a) => String(i?.name || '').toLowerCase().includes(a)),
    )
  return check(inventory) || check(bank)
}

export function getTotalItemQty(state, itemName) {
  const invQty = getItemQtyFromList(state.inventory, itemName)
  const bankQty = getItemQtyFromList(state.bank, itemName)
  const tempQty = getTempQty(state.tempInventory, itemName)
  const sessionQty =
    state.sessionItems instanceof Map
      ? Number(state.sessionItems.get(String(itemName || '').trim().toLowerCase()) || 0)
      : Number(state.sessionItems?.[String(itemName || '').trim().toLowerCase()] || 0)
  return Math.max(invQty + tempQty + bankQty, sessionQty + bankQty)
}

/**
 * Evaluate conditional script command against live bot state.
 */
export function evaluateCondition(cmd, state = {}) {
  const t = String(cmd?.type || '').toLowerCase()
  if (t === 'if_item' || t === 'if_qty') {
    const scope = String(cmd.scope || 'total').toLowerCase()
    let current = 0
    if (scope === 'inv' || scope === 'inventory') current = getItemQtyFromList(state.inventory, cmd.item)
    else if (scope === 'temp') current = getTempQty(state.tempInventory, cmd.item)
    else if (scope === 'bank') current = getItemQtyFromList(state.bank, cmd.item)
    else current = getTotalItemQty(state, cmd.item)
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
      const qty = getTotalItemQty(state, cmd.item)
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
    }
  }

  if (state.stopItem) {
    const qty = getTotalItemQty(state, state.stopItem)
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
