import { REPUTATION_SCRIPTS } from './data/reputation-scripts.js'
import {
  AKIWEK_CATALOG_SCRIPTS,
  CATEGORY_GROUP_ORDER,
  inferScriptSaga,
  inferScriptSubGroup,
  STORY_SAGA_ORDER,
} from './data/akiwek-story-catalog.js'

export { CATEGORY_GROUP_ORDER, inferScriptSaga, inferScriptSubGroup, STORY_SAGA_ORDER }

const CONDITIONS = new Set(['if_item', 'if_qty', 'if_bank', 'if_rep', 'if_faction', 'if_class', 'if_map', 'if_gold', 'if_quest', 'if_level'])
const SCOPES = new Set(['available', 'total', 'inv', 'inventory', 'temp', 'bank'])
const OPERATORS = new Set(['>=', '<=', '>', '<', '==', '!=', '='])
const QUEST_MATCHES = new Set(['completed', 'incomplete'])

export function validateGbotCommands(commands) {
  const labels = new Set()
  for (const [index, command] of commands.entries()) {
    if (!command || typeof command !== 'object' || typeof command.type !== 'string') {
      throw new Error(`Command ${index + 1} tidak valid.`)
    }
    if (command.type === 'label') {
      if (!command.name?.trim() || labels.has(command.name)) {
        throw new Error(`Label kosong atau duplikat pada command ${index + 1}.`)
      }
      labels.add(command.name)
    }
  }

  for (const [index, command] of commands.entries()) {
    const { type } = command
    const requireTarget = (key) => {
      if (typeof command[key] !== 'string' || !command[key].trim()) {
        throw new Error(`Target kosong pada command ${index + 1}.`)
      }
    }
    const checkNumber = (key, min = 0, max = 2_147_483_647) => {
      const value = command[key]
      if (!Number.isSafeInteger(value) || value < min || value > max) {
        throw new Error(`Angka ${key} di luar batas pada command ${index + 1}.`)
      }
    }
    if (type === 'goto' || CONDITIONS.has(type)) {
      const target = type === 'goto' ? command.target : command.goto
      if ((type === 'goto' || target) && !labels.has(target)) {
        throw new Error(`Tujuan goto tidak ditemukan pada command ${index + 1}: ${target || ''}`)
      }
    }
    if (CONDITIONS.has(type)) {
      if (command.skip != null) checkNumber('skip')
      if (!OPERATORS.has(command.op ?? '>=')) throw new Error(`Operator kondisi tidak valid pada command ${index + 1}.`)
      if (['if_item', 'if_qty', 'if_bank'].includes(type)) { requireTarget('item'); checkNumber('qty') }
      else if (['if_rep', 'if_faction'].includes(type)) { requireTarget('faction'); checkNumber('rank') }
      else if (type === 'if_class') requireTarget('name')
      else if (type === 'if_map') requireTarget('map')
      else if (type === 'if_gold') checkNumber('amount', 0, Number.MAX_SAFE_INTEGER)
      else if (type === 'if_level') checkNumber('level', 1)
      else if (type === 'if_quest') {
        const hasQuestId = typeof command.quest_id === 'string' && /^\d+$/.test(command.quest_id.trim()) && Number(command.quest_id) > 0
        const hasField = typeof command.field === 'string' && /^i[dwmaq]\d+$/i.test(command.field.trim()) && command.index != null
        const hasSlot = command.slot != null && !(hasField && command.slot === -1)
        if (!hasQuestId && !hasSlot && !hasField) {
          throw new Error(`if_quest membutuhkan quest_id, slot, atau field+index pada command ${index + 1}.`)
        }
        if (hasField) {
          checkNumber('index', 0, 31)
        }
        if (hasSlot) {
          checkNumber('slot', 0)
          checkNumber('value', 1, 35)
        }
        if (command.match != null && !QUEST_MATCHES.has(String(command.match).toLowerCase())) {
          throw new Error(`Mode match if_quest tidak valid pada command ${index + 1}.`)
        }
      }
    }
    if (type === 'get_map_item') {
      if (!/^[1-9]\d*$/.test(String(command.map_item_id || ''))) {
        throw new Error(`map_item_id tidak valid pada command ${index + 1}.`)
      }
    }
    if (type === 'buy_item') {
      requireTarget('item')
      checkNumber('shop_id', 1)
      if (command.qty != null) checkNumber('qty', 1)
    }
    if (type === 'use_boost') {
      if (command.boost_type != null && !/^(xp|gold|rep|cp)$/i.test(String(command.boost_type))) {
        throw new Error(`Jenis boost tidak valid pada command ${index + 1}.`)
      }
    }
    if (type === 'sell_item') {
      requireTarget('item')
      if (command.qty != null) checkNumber('qty', 1)
    }
    if (type === 'kill_for') { requireTarget('item'); checkNumber('qty', 1) }
    if (['kill_for', 'if_item', 'if_qty'].includes(type) && !SCOPES.has(String(command.scope ?? 'total').toLowerCase())) {
      throw new Error(`Scope item tidak valid pada command ${index + 1}.`)
    }
    if (type === 'bank_in' || type === 'bank_out') requireTarget('item')
    if (type === 'delay') checkNumber('ms')
    if (type === 'skill') checkNumber('index', 1)
  }
}

function parsePlainCondition(verb, arg, id) {
  const type = verb === 'if_qty' ? 'if_item' : verb === 'if_faction' ? 'if_rep' : verb
  const [, expression, goto = ''] = arg.match(/^(.*?)(?:\s+goto\s+(\S+))?$/i) || []
  const expr = expression?.trim()
  if (!expr || /(?:^|\s)goto(?:\s|$)/i.test(expr)) throw new Error(`Kondisi .gbot tidak valid: ${arg}`)
  const normalized = { id, type, goto, skip: 1, label: `If ${arg}` }
  if (type === 'if_class') return { ...normalized, name: expr }
  if (type === 'if_map') return { ...normalized, map: expr }
  if (type === 'if_quest') {
    const parts = expr.split(/\s+/).filter(Boolean)
    let match = 'completed'
    let idToken = parts[0] || ''
    if (parts[0] && QUEST_MATCHES.has(parts[0].toLowerCase())) {
      match = parts[0].toLowerCase()
      idToken = parts[1] || ''
    }
    if (!/^[1-9]\d*$/.test(idToken)) throw new Error(`Quest ID if_quest tidak valid: ${arg}`)
    return { ...normalized, quest_id: idToken, match }
  }
  const quantity = expr.match(/^(.*?)\s*(>=|<=|==|!=|>|<|=)\s*([0-9]+)$/)
  if (!quantity) throw new Error(`Operator atau jumlah kondisi tidak valid: ${arg}`)
  const [, subject, op, amount] = quantity
  const target = subject.trim()
  if (/[<>=!]/.test(target) || ((type === 'if_gold' || type === 'if_level') === Boolean(target))) {
    throw new Error(`Target kondisi tidak valid: ${arg}`)
  }
  const value = Number(amount)
  if (type === 'if_gold') return { ...normalized, op, amount: value }
  if (type === 'if_level') return { ...normalized, op, level: value }
  if (type === 'if_rep') return { ...normalized, op, faction: target, rank: value }
  return { ...normalized, op, item: target, qty: value }
}

function branchOptions(cmd) {
  const target = cmd.goto ?? cmd.Goto ?? ''
  if (typeof target !== 'string') throw new Error('Tujuan goto harus berupa teks.')
  const skip = cmd.skip ?? 1
  if (!['number', 'string'].includes(typeof skip) || String(skip).trim() === '') {
    throw new Error('Jumlah langkah yang dilewati harus berupa angka.')
  }
  return { goto: target.trim(), skip: Number(skip) }
}

/**
 * Grimoire (.gbot) script parser and normalizer.
 * Accepts either Grimoire JSON ({ Commands: { $values: [...] } }) or simplified JSON arrays.
 */
export function parseGbot(rawContent) {
  if (rawContent === null || rawContent === undefined) {
    throw new Error('Isi script kosong.')
  }

  let parsed
  if (typeof rawContent === 'string') {
    const trimmed = rawContent.trim()
    if (!trimmed) throw new Error('Isi script kosong.')
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      if (/^[\[{]/.test(trimmed)) throw new Error('JSON .gbot tidak valid.')
      return parsePlainScript(trimmed)
    }
  } else {
    parsed = rawContent
  }

  let rawCommands = []
  if (Array.isArray(parsed)) {
    rawCommands = parsed
  } else if (Array.isArray(parsed?.Commands?.$values)) {
    rawCommands = parsed.Commands.$values
  } else if (Array.isArray(parsed?.commands)) {
    rawCommands = parsed.commands
  } else if (Array.isArray(parsed?.Commands)) {
    rawCommands = parsed.Commands
  } else {
    throw new Error('Format .gbot tidak dikenali. Gunakan array commands atau JSON Grimoire.')
  }

  const blocked = new Map()
  for (const [index, cmd] of rawCommands.entries()) {
    const tag = typeof cmd?.$type === 'string' ? cmd.$type.split(',')[0] : ''
    const name = tag.split('.').pop()
    if (tag.includes('.Statements.') || /^(CmdIndex|CmdPacket|CmdBuy\w*|CmdLoad|CmdSkillSet)$/i.test(name)) {
      if (!blocked.has(name)) blocked.set(name, index + 1)
    }
  }
  if (blocked.size) {
    const details = [...blocked].map(([name, index]) => `${name} (#${index})`).join(', ')
    throw new Error(`Script Grimoire memerlukan konversi. Command belum didukung: ${details}.`)
  }

  const commands = rawCommands
    .map((cmd, idx) => normalizeCommand(cmd, idx))
    .filter(Boolean)

  if (commands.length === 0) {
    throw new Error('Script tidak memiliki command yang valid.')
  }
  validateGbotCommands(commands)

  return {
    commands,
    meta: {
      format: parsed?.Commands?.$values ? 'grimoire-gbot' : 'simple-json',
      author: typeof parsed?.Author === 'string' ? parsed.Author : 'operator',
      description: typeof parsed?.Description === 'string' ? parsed.Description : '',
      command_count: commands.length,
    },
  }
}

function parsePlainScript(text) {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#') && !line.startsWith('//'))

  const commands = lines.map((line, idx) => {
    const [verbRaw, ...rest] = line.split(/\s+/)
    const verb = verbRaw.toLowerCase()
    const arg = rest.join(' ')
    if (verb === 'join') return { id: idx + 1, type: 'join', map: arg || 'battleon-99999', label: `Join ${arg || 'battleon-99999'}` }
    if (verb === 'move') {
      const [cell = 'Enter', pad = 'Spawn'] = rest
      return { id: idx + 1, type: 'move', cell, pad, label: `Move ${cell}` }
    }
    if (verb === 'kill') return { id: idx + 1, type: 'kill', target: arg || '*', label: `Kill ${arg || '*'}` }
    if (verb === 'accept' || verb === 'quest') return { id: idx + 1, type: 'quest_accept', quest_id: arg || '0', label: `Accept quest ${arg}` }
    if (verb === 'complete' || verb === 'turnin') return { id: idx + 1, type: 'quest_complete', quest_id: arg || '0', label: `Complete quest ${arg}` }
    if (verb === 'drop' || verb === 'pickup') return { id: idx + 1, type: 'get_drop', item: arg || '*', label: `Pickup ${arg}` }
    if (verb === 'delay' || verb === 'wait') return { id: idx + 1, type: 'delay', ms: (arg ? Number(arg) : 1000), label: `Delay ${(arg ? Number(arg) : 1000)}ms` }
    if (verb === 'skill') return { id: idx + 1, type: 'skill', index: (arg ? Number(arg) : 1), label: `Use skill ${(arg ? Number(arg) : 1)}` }
    if (verb === 'label') return { id: idx + 1, type: 'label', name: arg, label: `Label ${arg}` }
    if (verb === 'goto') return { id: idx + 1, type: 'goto', target: arg, label: `Goto ${arg}` }
    if (verb === 'bank_load') return { id: idx + 1, type: 'bank_load', label: 'Load Bank' }
    if (verb === 'bank_in') return { id: idx + 1, type: 'bank_in', item: arg, label: `Bank In ${arg}` }
    if (verb === 'bank_out') return { id: idx + 1, type: 'bank_out', item: arg, label: `Bank Out ${arg}` }
    if (verb === 'map_item' || verb === 'get_map_item') return { id: idx + 1, type: 'get_map_item', map_item_id: arg.trim(), label: `Get Map Item #${arg.trim()}` }
    if (verb === 'buy_item') {
      const m = arg.match(/^(\d+)\s+(.+)$/)
      if (!m) throw new Error(`Format buy_item tidak valid (gunakan: buy_item <shop_id> <nama_item>): ${line}`)
      return { id: idx + 1, type: 'buy_item', shop_id: Number(m[1]), item: m[2].trim(), qty: 1, label: `Buy ${m[2].trim()} (Shop #${m[1]})` }
    }
    if (verb === 'boost' || verb === 'use_boost') {
      const bType = /^(xp|gold|rep|cp)$/i.test(arg.trim()) ? arg.trim().toLowerCase() : 'xp'
      const item = /^(xp|gold|rep|cp)$/i.test(arg.trim()) ? '' : arg.trim()
      return { id: idx + 1, type: 'use_boost', boost_type: bType, ...(item ? { item } : {}), label: `Use Boost ${arg.trim() || bType}` }
    }
    if (verb === 'potion' || verb === 'use_potion') {
      return { id: idx + 1, type: 'use_potion', ...(arg.trim() ? { item: arg.trim() } : {}), label: `Use Potion ${arg.trim() || 'Auto'}` }
    }
    if (verb === 'sell_item') {
      return { id: idx + 1, type: 'sell_item', item: arg.trim(), qty: 1, label: `Sell ${arg.trim()}` }
    }
    if (CONDITIONS.has(verb)) return parsePlainCondition(verb, arg, idx + 1)
    if (verb === 'require') {
      const m = arg.match(/^(\w+)\s+(.+?)(?:\s+(\d+))?$/i)
      if (m) return { id: idx + 1, type: 'require', kind: m[1].toLowerCase(), target: m[2].trim(), qty: Number(m[3] || 1), label: `Require ${m[2].trim()}${m[3] ? ` x${m[3]}` : ''}` }
    }
    return { id: idx + 1, type: 'custom', raw: line, label: line }
  })

  if (commands.length === 0) throw new Error('Script tidak memiliki baris perintah.')
  validateGbotCommands(commands)
  return {
    commands,
    meta: { format: 'plain-dsl', author: 'operator', description: '', command_count: commands.length },
  }
}

function normalizeCommand(cmd, idx) {
  if (!cmd || typeof cmd !== 'object') {
    if (typeof cmd === 'string') return { id: idx + 1, type: 'custom', raw: cmd, label: cmd }
    return null
  }
  const typeTag = String(cmd.$type || cmd.type || cmd.cmd || 'custom')
  const lower = typeTag.toLowerCase()

  if (lower.includes('cmdjoin') || lower === 'join') {
    const map = String(cmd.Map || cmd.map || 'battleon-99999')
    return { id: idx + 1, type: 'join', map, cell: cmd.Cell || cmd.cell || 'Enter', pad: cmd.Pad || cmd.pad || 'Spawn', label: `Join ${map}` }
  }
  if (lower.includes('cmdkillfor') || lower === 'kill_for') {
    const target = String(cmd.Monster || cmd.target || '*')
    const item = String(cmd.ItemName ?? cmd.item ?? '')
    const qty = Number(cmd.Quantity ?? cmd.qty ?? 1)
    const scope = String(cmd.scope || 'available').toLowerCase()
    return { id: idx + 1, type: 'kill_for', target, item, qty, scope, label: `Farm ${item} (${qty}x) dari ${target}` }
  }
  if (lower.includes('cmdkill') || lower === 'kill') {
    const target = String(cmd.Monster || cmd.target || '*')
    return { id: idx + 1, type: 'kill', target, label: `Kill ${target}` }
  }
  if (lower.includes('acceptquest') || lower.includes('questaccept') || lower === 'quest_accept') {
    const questId = String(cmd.Quest?.QuestID || cmd.QuestId || cmd.quest_id || '0')
    return { id: idx + 1, type: 'quest_accept', quest_id: questId, label: `Accept Quest #${questId}` }
  }
  if (lower.includes('completequest') || lower.includes('questcomplete') || lower === 'quest_complete') {
    const questId = String(cmd.Quest?.QuestID || cmd.QuestId || cmd.quest_id || '0')
    return { id: idx + 1, type: 'quest_complete', quest_id: questId, label: `Complete Quest #${questId}` }
  }
  if (lower.includes('getdrop') || lower === 'get_drop') {
    const item = String(cmd.ItemName || cmd.item || '*')
    return { id: idx + 1, type: 'get_drop', item, ...(cmd.item_id == null ? {} : { item_id: String(cmd.item_id) }), label: `Pickup ${item}` }
  }
  if (lower.includes('skill') || lower === 'skill') {
    const index = Number(cmd.Index ?? cmd.index ?? 1)
    return { id: idx + 1, type: 'skill', index, label: `Cast Skill #${index}` }
  }
  if (lower.includes('delay') || lower === 'delay') {
    const ms = Number(cmd.Delay ?? cmd.ms ?? 1000)
    return { id: idx + 1, type: 'delay', ms, label: `Wait ${ms}ms` }
  }
  if (lower.includes('gotolabel') || lower === 'goto') {
    const target = String(cmd.Label || cmd.target || '').trim()
    return { id: idx + 1, type: 'goto', target, label: `Goto [${target}]` }
  }
  if (lower.includes('cmdlabel') || lower === 'label') {
    const name = String(cmd.Name ?? cmd.name ?? '').trim()
    return { id: idx + 1, type: 'label', name, label: `Label [${name}]` }
  }
  if (lower.includes('movetocell') || lower === 'move') {
    const cell = String(cmd.Cell || cmd.cell || 'Enter')
    const pad = String(cmd.Pad || cmd.pad || 'Spawn')
    return { id: idx + 1, type: 'move', cell, pad, label: `Move ${cell} (${pad})` }
  }
  if (lower === 'if_item' || lower === 'if_qty' || lower.includes('cmdinbag')) {
    const item = String(cmd.ItemName || cmd.item || '')
    const qty = Number(cmd.Quantity ?? cmd.qty ?? 1)
    const op = String(cmd.op || '>=')
    const scope = String(cmd.scope || 'total').toLowerCase()
    return { id: idx + 1, type: 'if_item', item, qty, op, scope, ...branchOptions(cmd), label: cmd.label || `If ${item} ${op} ${qty}` }
  }
  if (lower === 'if_bank') {
    const item = String(cmd.ItemName || cmd.item || '')
    const qty = Number(cmd.Quantity ?? cmd.qty ?? 1)
    const op = String(cmd.op || '>=')
    return { id: idx + 1, type: 'if_bank', item, qty, op, ...branchOptions(cmd), label: cmd.label || `If Bank ${item} ${op} ${qty}` }
  }
  if (lower === 'if_rep' || lower === 'if_faction') {
    const faction = String(cmd.Faction || cmd.faction || '')
    const rank = Number(cmd.Rank ?? cmd.rank ?? 10)
    const op = String(cmd.op || '>=')
    return { id: idx + 1, type: 'if_rep', faction, rank, op, ...branchOptions(cmd), label: cmd.label || `If Rep ${faction} ${op} ${rank}` }
  }
  if (lower === 'if_gold') {
    const amount = Number(cmd.Amount ?? cmd.amount ?? 0)
    const op = String(cmd.op || '>=')
    return { id: idx + 1, type: 'if_gold', amount, op, ...branchOptions(cmd), label: cmd.label || `If Gold ${op} ${amount}` }
  }
  if (lower === 'if_class') {
    const name = String(cmd.Name || cmd.name || '')
    return { id: idx + 1, type: 'if_class', name, ...branchOptions(cmd), label: cmd.label || `If Class ${name}` }
  }
  if (lower === 'if_map') {
    const map = String(cmd.Map || cmd.map || '')
    return { id: idx + 1, type: 'if_map', map, ...branchOptions(cmd), label: cmd.label || `If Map ${map}` }
  }
  if (lower === 'if_level') {
    const level = Number(cmd.Level ?? cmd.level ?? cmd.value ?? 1)
    const op = String(cmd.op || '>=')
    return { id: idx + 1, type: 'if_level', level, op, ...branchOptions(cmd), label: cmd.label || `If Level ${op} ${level}` }
  }
  if (lower === 'if_quest') {
    const questId = String(cmd.QuestID ?? cmd.QuestId ?? cmd.quest_id ?? '')
    const slot = cmd.slot == null ? undefined : Number(cmd.slot)
    const value = cmd.value == null ? undefined : Number(cmd.value)
    const field = typeof cmd.field === 'string' && cmd.field.trim() ? cmd.field.trim() : undefined
    const index = cmd.index == null ? undefined : Number(cmd.index)
    const match = String(cmd.match || 'completed').toLowerCase()
    return {
      id: idx + 1,
      type: 'if_quest',
      ...(questId ? { quest_id: questId } : {}),
      ...(slot !== undefined ? { slot } : {}),
      ...(value !== undefined ? { value } : {}),
      ...(field !== undefined ? { field } : {}),
      ...(index !== undefined ? { index } : {}),
      match,
      ...branchOptions(cmd),
      label: cmd.label || `If Quest #${questId || slot}`,
    }
  }
  if (lower === 'get_map_item') {
    const mapItemId = String(cmd.MapItemID ?? cmd.map_item_id ?? cmd.id_item ?? '').trim()
    return { id: idx + 1, type: 'get_map_item', map_item_id: mapItemId, label: cmd.label || `Get Map Item #${mapItemId}` }
  }
  if (lower === 'buy_item') {
    const shopId = Number(cmd.ShopID ?? cmd.shop_id ?? 0)
    const item = String(cmd.ItemName ?? cmd.item ?? '')
    const qty = Number(cmd.Quantity ?? cmd.qty ?? 1)
    return {
      id: idx + 1,
      type: 'buy_item',
      shop_id: shopId,
      item,
      qty,
      ...(cmd.map ? { map: String(cmd.map) } : {}),
      check_owned: cmd.check_owned !== false,
      label: cmd.label || `Buy ${item} (Shop #${shopId})`,
    }
  }
  if (lower === 'bank_load' || lower.includes('loadbank')) {
    return { id: idx + 1, type: 'bank_load', label: cmd.label || 'Load Bank' }
  }
  if (lower === 'bank_in' || lower.includes('bankfrominv')) {
    const item = String(cmd.ItemName || cmd.item || '')
    return { id: idx + 1, type: 'bank_in', item, label: cmd.label || `Bank In ${item}` }
  }
  if (lower === 'bank_out' || lower.includes('banktoinv')) {
    const item = String(cmd.ItemName || cmd.item || '')
    return { id: idx + 1, type: 'bank_out', item, label: cmd.label || `Bank Out ${item}` }
  }
  if (lower === 'use_boost' || lower === 'boost') {
    const boostType = /^(xp|gold|rep|cp)$/i.test(String(cmd.boost_type || cmd.kind || ''))
      ? String(cmd.boost_type || cmd.kind).toLowerCase()
      : 'xp'
    const item = String(cmd.item || cmd.ItemName || '').trim()
    return { id: idx + 1, type: 'use_boost', boost_type: boostType, ...(item ? { item } : {}), label: cmd.label || `Use Boost ${item || boostType.toUpperCase()}` }
  }
  if (lower === 'use_potion' || lower === 'potion') {
    const item = String(cmd.item || cmd.ItemName || '').trim()
    return { id: idx + 1, type: 'use_potion', ...(item ? { item } : {}), label: cmd.label || `Use Potion ${item || 'Auto'}` }
  }
  if (lower === 'sell_item' || lower === 'sell') {
    const item = String(cmd.item || cmd.ItemName || '').trim()
    const qty = Number(cmd.qty ?? cmd.Quantity ?? 1)
    return { id: idx + 1, type: 'sell_item', item, qty, label: cmd.label || `Sell ${item}` }
  }
  if (lower === 'require') {
    const kind = String(cmd.kind || 'item')
    const target = String(cmd.target || cmd.item || '')
    const qty = Number(cmd.qty ?? cmd.amount ?? cmd.rank ?? 1)
    return { id: idx + 1, type: 'require', kind, target, qty, label: cmd.label || `Require ${target} (${qty})` }
  }

  return {
    id: idx + 1,
    type: 'custom',
    label: String(cmd.label || cmd.Text || typeTag.split(',')[0].split('.').pop()),
    raw: cmd,
  }
}

export const SCRIPT_CATEGORIES = [
  'Story',
  'Class',
  'Reputation',
  'Legion',
  'Farming',
  'Endgame',
  'Daily',
  'Custom',
]

export function inferScriptCategory(name = '', description = '') {
  const n = String(name || '').toLowerCase()
  if (n.startsWith('story ') || n.startsWith('story —') || n.startsWith('story all')) return 'Story'
  if (n.startsWith('rep ') || n.startsWith('rep —') || n.startsWith('rep all')) return 'Reputation'
  if (n.startsWith('legion ') || n.startsWith('legion —')) return 'Legion'
  if (n.startsWith('daily ') || n.startsWith('daily —')) return 'Daily'
  if (n.startsWith('class ') || n.startsWith('class —') || n.startsWith('class all')) return 'Class'
  if (n.startsWith('endgame ') || n.startsWith('endgame —')) return 'Endgame'
  if (n.startsWith('farming ') || n.startsWith('farming —')) return 'Farming'
  const s = `${name} ${description}`.toLowerCase()
  if (s.includes('story') || s.includes('chaos lord') || s.includes('oaklore') || s.includes('drakath') || s.includes('seraphic war')) return 'Story'
  if (s.includes('reputation') || s.includes('rep —')) return 'Reputation'
  if (s.includes('daily') || s.includes('museum') || s.includes('elders\' blood') || s.includes('mine crafting') || s.includes('the collector')) return 'Daily'
  if (s.includes('class') || s.includes('shaman') || s.includes('stonecrusher') || s.includes('archpaladin') || s.includes('blaze binder') || s.includes('lord of order') || s.includes('void highlord') || s.includes('legion revenant') || s.includes('chaos avenger') || s.includes('blood sorceress') || s.includes('shadowscythe') || s.includes('cryomancer')) return 'Class'
  if (s.includes('legion token') || s.includes('spirit orb') || s.includes('supplies') || s.includes('void aura') || s.includes('nulgath') || s.includes('blod') || s.includes('blade of awe')) return 'Endgame'
  if (s.includes('farm') || s.includes('gold') || s.includes('exp') || s.includes('level') || s.includes('icestorm')) return 'Farming'
  return 'Custom'
}

function makeSimple(steps) {
  return JSON.stringify(steps, null, 2)
}

export const STARTER_SCRIPTS = [
  // === STORY ===
  {
    name: 'Story All — 13 Lords of Chaos (Full Route)',
    category: 'Story',
    description: 'Rute berurutan 13 Lords of Chaos (matikan loop untuk 1x jalan).',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'join', map: 'oaklore-99999' },
      { type: 'kill', target: 'Bone-Breaker' },
      { type: 'join', map: 'escherion-99999' },
      { type: 'kill', target: 'Escherion' },
      { type: 'join', map: 'dwarfhold-99999' },
      { type: 'kill', target: 'Chaotic Drow' },
      { type: 'join', map: 'vath-99999' },
      { type: 'kill', target: 'Vath' },
      { type: 'join', map: 'kitsune-99999' },
      { type: 'kill', target: 'Kitsune' },
      { type: 'join', map: 'wolfwing-99999' },
      { type: 'kill', target: 'Wolfwing' },
      { type: 'join', map: 'ledgermayne-99999' },
      { type: 'kill', target: 'Ledgermayne' },
      { type: 'join', map: 'tibicenas-99999' },
      { type: 'kill', target: 'Tibicenas' },
      { type: 'join', map: 'mythsong-99999' },
      { type: 'kill', target: 'Kimberly' },
      { type: 'join', map: 'bloodtusk-99999' },
      { type: 'kill', target: 'Khasaanda' },
      { type: 'join', map: 'swordhavenfalls-99999' },
      { type: 'kill', target: 'Iadoa' },
      { type: 'join', map: 'mountdoomskull-99999' },
      { type: 'kill', target: 'Drakath' },
      { type: 'delay', ms: 1000 },
    ]),
  },
  {
    name: 'Story — 1. Oaklore & Swordhaven Intro',
    category: 'Story',
    description: 'Awal cerita Oaklore & pembersihan area Swordhaven.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'join', map: 'oaklore-99999' },
      { type: 'move', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill', target: 'Bone-Breaker' },
      { type: 'join', map: 'swordhaven-99999' },
      { type: 'kill', target: 'Slime' },
      { type: 'delay', ms: 600 },
    ]),
  },
  {
    name: 'Story — 2. Chaos Lord Escherion (Mobius)',
    category: 'Story',
    description: 'Lawan Escherion & Staff of Inversion di Mobius.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'join', map: 'mobius-99999' },
      { type: 'kill', target: 'Chaos Sp-Eye' },
      { type: 'join', map: 'escherion-99999' },
      { type: 'move', cell: 'Boss', pad: 'Left' },
      { type: 'skill', index: 4 },
      { type: 'kill', target: 'Staff of Inversion' },
      { type: 'kill', target: 'Escherion' },
      { type: 'get_drop', item: 'Escherion Helm' },
    ]),
  },
  {
    name: 'Story — 3. Chaos Lord Vath (Dwarfhold)',
    category: 'Story',
    description: 'Rute Dwarfhold menuju boss Vath & Stalagbite.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'join', map: 'dwarfhold-99999' },
      { type: 'kill', target: 'Chaotic Drow' },
      { type: 'join', map: 'vath-99999' },
      { type: 'move', cell: 'Boss', pad: 'Left' },
      { type: 'skill', index: 4 },
      { type: 'kill', target: 'Stalagbite' },
      { type: 'kill', target: 'Vath' },
    ]),
  },
  {
    name: 'Story — 4. Chaos Lord Kitsune (Yokai)',
    category: 'Story',
    description: 'Rute Yokai menuju Chaos Lord Kitsune.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'join', map: 'akiba-99999' },
      { type: 'kill', target: 'Shadow Ninja' },
      { type: 'join', map: 'kitsune-99999' },
      { type: 'move', cell: 'Boss', pad: 'Left' },
      { type: 'skill', index: 4 },
      { type: 'kill', target: 'Kitsune' },
    ]),
  },
  {
    name: 'Story — 5. Chaos Lord Wolfwing (Darkovia)',
    category: 'Story',
    description: 'Rute Darkovia menuju Chaos Lord Wolfwing.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'join', map: 'darkoviaforest-99999' },
      { type: 'kill', target: 'Lycan' },
      { type: 'join', map: 'wolfwing-99999' },
      { type: 'move', cell: 'Boss', pad: 'Left' },
      { type: 'skill', index: 4 },
      { type: 'kill', target: 'Wolfwing' },
    ]),
  },
  {
    name: 'Story — 6. Chaos Lord Ledgermayne (Arcangrove)',
    category: 'Story',
    description: 'Rute Arcangrove menuju Chaos Lord Ledgermayne.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'join', map: 'arcangrove-99999' },
      { type: 'kill', target: 'Gorillaphant' },
      { type: 'join', map: 'ledgermayne-99999' },
      { type: 'move', cell: 'Boss', pad: 'Left' },
      { type: 'skill', index: 4 },
      { type: 'kill', target: 'Ledgermayne' },
    ]),
  },
  {
    name: 'Story — 7. Chaos Lord Tibicenas (Sandsea)',
    category: 'Story',
    description: 'Rute Sandsea menuju Chaos Lord Tibicenas.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'join', map: 'sandsea-99999' },
      { type: 'kill', target: 'Desert Golem' },
      { type: 'join', map: 'tibicenas-99999' },
      { type: 'move', cell: 'Boss', pad: 'Left' },
      { type: 'skill', index: 4 },
      { type: 'kill', target: 'Tibicenas' },
    ]),
  },
  {
    name: 'Story — 8. Chaos Finale — Drakath (Mount DoomSkull)',
    category: 'Story',
    description: 'Puncak Chaos Saga di Mount DoomSkull melawan Drakath.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'join', map: 'mountdoomskull-99999' },
      { type: 'move', cell: 'b2', pad: 'Left' },
      { type: 'skill', index: 4 },
      { type: 'kill', target: 'Drakath' },
      { type: 'delay', ms: 800 },
    ]),
  },
  {
    name: 'Story — 9. Seraphic War (WorldSoul 6238–6245)',
    category: 'Story',
    description: 'Alur lengkap cerita Seraphic War (#6238-#6245) di worldsoul dengan progres quest & map item.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'if_quest', quest_id: '6245', slot: 266, value: 8, goto: 'SW_DONE', label: 'Seraphic War selesai?' },
      { type: 'join', map: 'worldsoul-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'if_quest', quest_id: '6238', slot: 266, value: 1, goto: 'SW_6239' },
      { type: 'quest_accept', quest_id: '6238' },
      { type: 'kill_for', target: 'Dwakel Infiltrator', item: 'Dwakel Defeated', qty: 6, scope: 'temp' },
      { type: 'kill_for', target: 'Dwakel Infiltrator', item: 'Void Cortex', qty: 1, scope: 'temp' },
      { type: 'kill_for', target: 'Dwakel Infiltrator', item: 'Paradox Processor', qty: 1, scope: 'temp' },
      { type: 'kill_for', target: 'Dwakel Infiltrator', item: 'Thermal Vent', qty: 1, scope: 'temp' },
      { type: 'quest_complete', quest_id: '6238' },
      { type: 'label', name: 'SW_6239' },
      { type: 'if_quest', quest_id: '6239', slot: 266, value: 2, goto: 'SW_6240' },
      { type: 'quest_accept', quest_id: '6239' },
      { type: 'kill_for', target: 'Divine Water Elemental', item: 'Divine Water', qty: 10, scope: 'temp' },
      { type: 'quest_complete', quest_id: '6239' },
      { type: 'label', name: 'SW_6240' },
      { type: 'if_quest', quest_id: '6240', slot: 266, value: 3, goto: 'SW_6241' },
      { type: 'quest_accept', quest_id: '6240' },
      { type: 'kill_for', target: 'Divine Fire Elemental', item: 'Divine Fire', qty: 10, scope: 'temp' },
      { type: 'quest_complete', quest_id: '6240' },
      { type: 'label', name: 'SW_6241' },
      { type: 'if_quest', quest_id: '6241', slot: 266, value: 4, goto: 'SW_6242' },
      { type: 'quest_accept', quest_id: '6241' },
      { type: 'get_map_item', map_item_id: '5681' },
      { type: 'delay', ms: 300 },
      { type: 'get_map_item', map_item_id: '5681' },
      { type: 'delay', ms: 300 },
      { type: 'get_map_item', map_item_id: '5681' },
      { type: 'kill_for', target: 'Skeletal Squatter', item: 'Iron Lightblade', qty: 6, scope: 'temp' },
      { type: 'quest_complete', quest_id: '6241' },
      { type: 'label', name: 'SW_6242' },
      { type: 'if_quest', quest_id: '6242', slot: 266, value: 5, goto: 'SW_6243' },
      { type: 'quest_accept', quest_id: '6242' },
      { type: 'kill_for', target: 'Radioactive Hydra', item: 'Plutonium Core', qty: 1, scope: 'temp' },
      { type: 'quest_complete', quest_id: '6242' },
      { type: 'label', name: 'SW_6243' },
      { type: 'if_quest', quest_id: '6243', slot: 266, value: 6, goto: 'SW_6244' },
      { type: 'quest_accept', quest_id: '6243' },
      { type: 'get_map_item', map_item_id: '5680' },
      { type: 'kill_for', target: 'Legion Dreadmarch', item: 'Legion Soldiers Defeated', qty: 20, scope: 'temp' },
      { type: 'quest_complete', quest_id: '6243' },
      { type: 'label', name: 'SW_6244' },
      { type: 'if_quest', quest_id: '6244', slot: 266, value: 7, goto: 'SW_6245' },
      { type: 'quest_accept', quest_id: '6244' },
      { type: 'kill_for', target: 'Legion Dreadmarch', item: 'Legion Amulets', qty: 3, scope: 'temp' },
      { type: 'get_map_item', map_item_id: '5682' },
      { type: 'quest_complete', quest_id: '6244' },
      { type: 'label', name: 'SW_6245' },
      { type: 'quest_accept', quest_id: '6245' },
      { type: 'kill_for', target: 'Core Guardian', item: 'Core Guardian Defeated', qty: 1, scope: 'temp' },
      { type: 'quest_complete', quest_id: '6245' },
      { type: 'label', name: 'SW_DONE' },
      { type: 'delay', ms: 600 },
    ]),
  },

  // === CLASS ===
  {
    name: 'Class All — Core Solo/Farm/Support Pack (Route)',
    category: 'Class',
    description: 'Rute gabungan unlock/rep: Shaman, StoneCrusher, ArchPaladin, Chaos Slayer, Legion Revenant.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'join', map: 'arcangrove-99999' },
      { type: 'quest_accept', quest_id: '794' },
      { type: 'kill', target: 'Seed Spitter' },
      { type: 'quest_complete', quest_id: '794' },
      { type: 'join', map: 'beehive-99999' },
      { type: 'quest_accept', quest_id: '4829' },
      { type: 'kill_for', target: '*', item: 'Honey Gathered', qty: 10, scope: 'temp' },
      { type: 'quest_complete', quest_id: '4829' },
      { type: 'join', map: 'brightoak-99999' },
      { type: 'quest_accept', quest_id: '4472' },
      { type: 'kill_for', target: '*', item: 'Disciplined Guardian', qty: 7, scope: 'temp' },
      { type: 'quest_complete', quest_id: '4472' },
      { type: 'join', map: 'swordhavenbridge-99999', cell: 'Bridge', pad: 'Left' },
      { type: 'quest_accept', quest_id: '369' },
      { type: 'kill_for', target: '*', item: 'Slime in a Jar', qty: 6, scope: 'temp' },
      { type: 'quest_complete', quest_id: '369' },
      { type: 'join', map: 'dreadrock-99999', cell: 'r3', pad: 'Bottom' },
      { type: 'quest_accept', quest_id: '4849' },
      { type: 'kill_for', target: '*', item: 'Dreadrock Enemy Recruited', qty: 6, scope: 'temp' },
      { type: 'quest_complete', quest_id: '4849' },
    ]),
  },
  {
    name: 'Class — Shaman / Evolved Shaman (Arcangrove Rep)',
    category: 'Class',
    description: 'Grind Arcangrove Rep Rank 10 (#794-#801) lalu unlock Shaman di shop #214.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'require', kind: 'rep', target: 'Arcangrove', qty: 10, label: 'Arcangrove Rank 10' },
      { type: 'if_class', name: 'Shaman', goto: 'SHAMAN_DONE' },
      { type: 'label', name: 'ARC_LOOP' },
      { type: 'if_rep', faction: 'Arcangrove', rank: 10, goto: 'BUY_SHAMAN' },
      { type: 'join', map: 'arcangrove-99999', cell: 'LeftBack', pad: 'Left' },
      { type: 'quest_accept', quest_id: '794' },
      { type: 'quest_accept', quest_id: '795' },
      { type: 'quest_accept', quest_id: '797' },
      { type: 'quest_accept', quest_id: '798' },
      { type: 'quest_accept', quest_id: '799' },
      { type: 'quest_accept', quest_id: '800' },
      { type: 'quest_accept', quest_id: '801' },
      { type: 'kill_for', target: 'Seed Spitter', item: 'Defeated Seed Spitter', qty: 10, scope: 'temp' },
      { type: 'kill_for', target: 'Gorillaphant', item: 'Slain Gorillaphant', qty: 7, scope: 'temp' },
      { type: 'quest_complete', quest_id: '794' },
      { type: 'quest_complete', quest_id: '795' },
      { type: 'goto', target: 'ARC_LOOP' },
      { type: 'label', name: 'BUY_SHAMAN' },
      { type: 'join', map: 'arcangrove-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'buy_item', shop_id: 214, item: 'Shaman', qty: 1, label: 'Beli Class Shaman' },
      { type: 'label', name: 'SHAMAN_DONE' },
      { type: 'delay', ms: 600 },
    ]),
  },
  {
    name: 'Class — StoneCrusher (Arcangrove/Mythsong/Brightoak)',
    category: 'Class',
    description: 'Alur lengkap StoneCrusher (ported dari AnderSkrrtt gbot): Arcangrove/Mythsong/Brightoak Rank 10, token, & merge Gaiazor.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'require', kind: 'class', target: 'StoneCrusher', label: 'Class StoneCrusher' },
      { type: 'require', kind: 'rep', target: 'Arcangrove', qty: 10 },
      { type: 'require', kind: 'rep', target: 'Mythsong', qty: 10 },
      { type: 'require', kind: 'rep', target: 'Brightoak', qty: 10 },
      { type: 'if_class', name: 'StoneCrusher', goto: 'SC_DONE' },

      { type: 'label', name: 'CHECK_SHAMAN_ARMOR' },
      { type: 'if_item', item: 'Shaman Armor', qty: 1, scope: 'available', goto: 'CHECK_MYTHSONG' },
      { type: 'label', name: 'ARC_REP' },
      { type: 'if_rep', faction: 'Arcangrove', rank: 10, goto: 'BUY_SHAMAN_ARMOR' },
      { type: 'join', map: 'arcangrove-99999', cell: 'LeftBack', pad: 'Left' },
      { type: 'quest_accept', quest_id: '794' },
      { type: 'quest_accept', quest_id: '795' },
      { type: 'kill_for', target: 'Seed Spitter', item: 'Defeated Seed Spitter', qty: 10, scope: 'temp' },
      { type: 'kill_for', target: 'Gorillaphant', item: 'Slain Gorillaphant', qty: 7, scope: 'temp' },
      { type: 'quest_complete', quest_id: '794' },
      { type: 'quest_complete', quest_id: '795' },
      { type: 'goto', target: 'ARC_REP' },
      { type: 'label', name: 'BUY_SHAMAN_ARMOR' },
      { type: 'join', map: 'arcangrove-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'buy_item', shop_id: 214, item: 'Shaman Armor', qty: 1 },

      { type: 'label', name: 'CHECK_MYTHSONG' },
      { type: 'if_item', item: "Earth's Song Token", qty: 1, scope: 'available', goto: 'CHECK_BRIGHTOAK' },
      { type: 'label', name: 'MYTH_REP' },
      { type: 'if_rep', faction: 'Mythsong', rank: 10, goto: 'BUY_SONG_TOKEN' },
      { type: 'join', map: 'beehive-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'quest_accept', quest_id: '4829' },
      { type: 'kill_for', target: '*', item: 'Honey Gathered', qty: 10, scope: 'temp' },
      { type: 'quest_complete', quest_id: '4829' },
      { type: 'goto', target: 'MYTH_REP' },
      { type: 'label', name: 'BUY_SONG_TOKEN' },
      { type: 'join', map: 'mythsong-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'buy_item', shop_id: 186, item: "Earth's Song Token", qty: 1 },

      { type: 'label', name: 'CHECK_BRIGHTOAK' },
      { type: 'if_rep', faction: 'Brightoak', rank: 10, goto: 'BUY_SC' },
      { type: 'join', map: 'brightoak-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'quest_accept', quest_id: '4472' },
      { type: 'kill_for', target: '*', item: 'Disciplined Guardian', qty: 7, scope: 'temp' },
      { type: 'quest_complete', quest_id: '4472' },
      { type: 'goto', target: 'CHECK_BRIGHTOAK' },

      { type: 'label', name: 'BUY_SC' },
      { type: 'join', map: 'gaiazor-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'buy_item', shop_id: 1210, item: 'StoneCrusher', qty: 1, label: 'Merge StoneCrusher (Shop #1210)' },
      { type: 'label', name: 'SC_DONE' },
      { type: 'delay', ms: 600 },
    ]),
  },
  {
    name: 'Class — Blaze Binder (Pyromancer + DoomWood)',
    category: 'Class',
    description: 'Alur lengkap Blaze Binder (ported dari BlazeBinder.cs): Pyromancer (84x Shurpu Token), sigil fireforge, merge Blaze Binder.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'require', kind: 'class', target: 'Blaze Binder', label: 'Class Blaze Binder' },
      { type: 'if_class', name: 'Blaze Binder', goto: 'BB_DONE' },
      { type: 'if_class', name: 'Pyromancer', goto: 'BB_SIGILS' },
      { type: 'label', name: 'FARM_SHURPU' },
      { type: 'if_item', item: 'Shurpu Blaze Token', qty: 84, scope: 'available', goto: 'BUY_PYRO' },
      { type: 'join', map: 'xancave-99999', cell: 'r9', pad: 'Down' },
      { type: 'kill_for', target: '*', item: 'Shurpu Blaze Token', qty: 84, scope: 'available' },
      { type: 'label', name: 'BUY_PYRO' },
      { type: 'join', map: 'xancave-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'buy_item', shop_id: 447, item: 'Pyromancer', qty: 1, label: 'Beli Pyromancer (84 Token)' },

      { type: 'label', name: 'BB_SIGILS' },
      { type: 'join', map: 'fireforge-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'buy_item', shop_id: 1142, item: 'Darkness Sigil', qty: 1 },
      { type: 'buy_item', shop_id: 1142, item: 'Flame Sigil', qty: 1 },
      { type: 'buy_item', shop_id: 1140, item: 'Blaze Binder', qty: 1, label: 'Beli Class Blaze Binder' },
      { type: 'label', name: 'BB_DONE' },
      { type: 'delay', ms: 600 },
    ]),
  },
  {
    name: 'Class — ArchPaladin (Good Rep + Sacred Trials)',
    category: 'Class',
    description: 'Alur lengkap ArchPaladin (ported dari ArchPaladin.cs): Good Rank 10, quest #5463-#5470, & unlock ArchPaladin.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'require', kind: 'class', target: 'ArchPaladin', label: 'Class ArchPaladin' },
      { type: 'require', kind: 'rep', target: 'Good', qty: 10 },
      { type: 'if_class', name: 'ArchPaladin', goto: 'AP_DONE' },
      { type: 'label', name: 'AP_GOOD_REP' },
      { type: 'if_rep', faction: 'Good', rank: 10, goto: 'AP_5463' },
      { type: 'join', map: 'swordhavenbridge-99999', cell: 'Bridge', pad: 'Left' },
      { type: 'quest_accept', quest_id: '369' },
      { type: 'kill_for', target: '*', item: 'Slime in a Jar', qty: 6, scope: 'temp' },
      { type: 'quest_complete', quest_id: '369' },
      { type: 'goto', target: 'AP_GOOD_REP' },

      { type: 'label', name: 'AP_5463' },
      { type: 'if_quest', quest_id: '5463', slot: 219, value: 1, goto: 'AP_5464' },
      { type: 'quest_accept', quest_id: '5463' },
      { type: 'join', map: 'temple-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'buy_item', shop_id: 288, item: 'Stone Paladin Armor', qty: 1 },
      { type: 'join', map: 'darkthronehub-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'buy_item', shop_id: 1308, item: 'Exalted Paladin Seal', qty: 1 },
      { type: 'quest_complete', quest_id: '5463' },

      { type: 'label', name: 'AP_5464' },
      { type: 'if_quest', quest_id: '5464', slot: 219, value: 2, goto: 'AP_5465' },
      { type: 'quest_accept', quest_id: '5464' },
      { type: 'join', map: 'battleunderb-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: '*', item: 'Undead Energy', qty: 1000, scope: 'available' },
      { type: 'join', map: 'doomvault-99999', cell: 'r5', pad: 'Left' },
      { type: 'kill_for', target: 'Binky', item: "Binky's Uni-horn", qty: 1, scope: 'available' },
      { type: 'join', map: 'banished-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Desterrat Moya', item: 'Desterrat Moya Tentacle', qty: 1, scope: 'temp' },
      { type: 'join', map: 'dreadfight-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: '*', item: 'Dreadhaven Helm', qty: 1, scope: 'temp' },
      { type: 'join', map: 'vordredboss-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Vordred', item: "Vordred's Skull", qty: 1, scope: 'available' },
      { type: 'quest_complete', quest_id: '5464' },

      { type: 'label', name: 'AP_5465' },
      { type: 'if_quest', quest_id: '5465', slot: 219, value: 3, goto: 'AP_5466' },
      { type: 'quest_accept', quest_id: '5465' },
      { type: 'join', map: 'xantown-99999', cell: 'r8', pad: 'Left' },
      { type: 'kill_for', target: 'Xan', item: 'Pyromancer Artifact', qty: 1, scope: 'available' },
      { type: 'join', map: 'dragonheart-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Proto-Air Dracolich', item: 'Zephyrus Manifesto', qty: 1, scope: 'available' },
      { type: 'join', map: 'northstar-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Karok The Fallen', item: "Karok's Glaceran Gem", qty: 1, scope: 'available' },
      { type: 'join', map: 'thirdspell-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Mana Phoenix', item: 'Nightmare Kibble', qty: 200, scope: 'available' },
      { type: 'join', map: 'thunderfang-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Lightning Ball', item: 'Condensed Energy', qty: 1, scope: 'available' },
      { type: 'join', map: 'downward-99999', cell: 'r11', pad: 'Right' },
      { type: 'kill_for', target: 'Crystal Mana Construct', item: 'Crystallized Mana Catalyst', qty: 1, scope: 'available' },
      { type: 'join', map: 'farm-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Treeant', item: 'Just the Perfect Stick', qty: 1, scope: 'available' },
      { type: 'quest_complete', quest_id: '5465' },

      { type: 'label', name: 'AP_5466' },
      { type: 'if_quest', quest_id: '5466', slot: 219, value: 4, goto: 'AP_5467' },
      { type: 'quest_accept', quest_id: '5466' },
      { type: 'join', map: 'castle-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'buy_item', shop_id: 88, item: 'Holy Hand Grenade', qty: 1 },
      { type: 'join', map: 'manor-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Bird of Paradise', item: 'Feather of Paradise', qty: 20, scope: 'available' },
      { type: 'join', map: 'doomwood-99999', cell: 'r6', pad: 'Right' },
      { type: 'kill_for', target: '*', item: 'Shoelace of a Fallen Paladin', qty: 77, scope: 'available' },
      { type: 'join', map: 'fotia-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Amia the Cult Leader', item: 'Eternity Flame', qty: 1, scope: 'available' },
      { type: 'quest_complete', quest_id: '5466' },

      { type: 'label', name: 'AP_5467' },
      { type: 'if_quest', quest_id: '5467', slot: 219, value: 5, goto: 'AP_5468' },
      { type: 'quest_accept', quest_id: '5467' },
      { type: 'join', map: 'brightfall-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Painadin Overlord', item: 'Skill Observed', qty: 1, scope: 'available' },
      { type: 'join', map: 'citadel-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Grand Inquisitor', item: 'Spirit of Vindication', qty: 1, scope: 'available' },
      { type: 'join', map: 'alliance-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Good Lieutenant', item: 'Radiant Blade Enhancement', qty: 1, scope: 'available' },
      { type: 'quest_complete', quest_id: '5467' },

      { type: 'label', name: 'AP_5468' },
      { type: 'if_quest', quest_id: '5468', slot: 219, value: 6, goto: 'AP_5470' },
      { type: 'quest_accept', quest_id: '5468' },
      { type: 'join', map: 'poisonforest-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Xavier Lionfang', item: 'Divine Elixir', qty: 1, scope: 'available' },
      { type: 'join', map: 'ultraalteon-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Ultra Chaos Alteon', item: 'Prayer of Salvation', qty: 1, scope: 'available' },
      { type: 'join', map: 'newfinale-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Alliance Healer', item: "Acolyte's Braille", qty: 1, scope: 'available' },
      { type: 'join', map: 'skytower-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Dove', item: 'Innocence', qty: 25, scope: 'available' },
      { type: 'quest_complete', quest_id: '5468' },

      { type: 'label', name: 'AP_5470' },
      { type: 'if_quest', quest_id: '5470', slot: 219, value: 8, goto: 'BUY_AP' },
      { type: 'quest_accept', quest_id: '5470' },
      { type: 'join', map: 'seraph-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Adventus', item: 'Sacred Tome', qty: 1, scope: 'available' },
      { type: 'join', map: 'marsh-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Marsh Tree', item: 'Paladaffodil', qty: 25, scope: 'available' },
      { type: 'join', map: 'wanders-99999', cell: 'r5', pad: 'Left' },
      { type: 'kill_for', target: 'Lotus Spider', item: 'Spirit Lotus', qty: 25, scope: 'available' },
      { type: 'join', map: 'bloodtusk-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Trollola Plant', item: 'Radiant Magnolia', qty: 25, scope: 'available' },
      { type: 'join', map: 'gaiazor-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Wisterrora', item: 'Cyanoblossom', qty: 25, scope: 'available' },
      { type: 'kill_for', target: 'Nevanna', item: 'BrightOak Forest Sapling', qty: 1, scope: 'available' },
      { type: 'join', map: 'infernalspire-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Malxas', item: 'Forbidden Demon Seal', qty: 1, scope: 'available' },
      { type: 'quest_complete', quest_id: '5470' },

      { type: 'label', name: 'BUY_AP' },
      { type: 'join', map: 'darkthronehub-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'buy_item', shop_id: 1303, item: 'ArchPaladin', qty: 1, label: 'Beli ArchPaladin (Shop #1303)' },
      { type: 'label', name: 'AP_DONE' },
      { type: 'delay', ms: 600 },
    ]),
  },
  {
    name: 'Class — Chaos Slayer (Chaos Rep)',
    category: 'Class',
    description: 'Grind Chaos Rep di mountdoomskull untuk Chaos Slayer.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'require', kind: 'rep', target: 'Chaos', qty: 10 },
      { type: 'join', map: 'mountdoomskull-99999' },
      { type: 'label', name: 'CHAOS' },
      { type: 'if_rep', faction: 'Chaos', rank: 10, goto: 'DONE' },
      { type: 'kill', target: 'Chaos Drow' },
      { type: 'kill', target: 'Chaos Knight' },
      { type: 'delay', ms: 600 },
      { type: 'goto', target: 'CHAOS' },
      { type: 'label', name: 'DONE' },
    ]),
  },
  {
    name: 'Class — Legion Revenant (Full Route)',
    category: 'Class',
    description: 'Alur lengkap Legion Revenant: Undead Legion (789-793) + AC pause, Evil Rep 10, Level 80, Seraphic War (6238-6245), Dark Caster, Fealty 1-4 (6897-6900).',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'require', kind: 'class', target: 'Legion Revenant', label: 'Class Legion Revenant' },
      { type: 'require', kind: 'rep', target: 'Evil', qty: 10, label: 'Evil Rep Rank 10' },
      { type: 'if_class', name: 'Legion Revenant', goto: 'LR_DONE', label: 'Sudah punya Legion Revenant?' },
      { type: 'if_quest', quest_id: '6900', slot: 307, value: 4, goto: 'LR_DONE', label: 'Quest Fealty 4 (#6900) selesai?' },

      // === STAGE 1: UNDEAD LEGION (789-793) ===
      { type: 'label', name: 'STAGE_LEGION_JOIN' },
      { type: 'if_quest', quest_id: '793', slot: 31, value: 5, goto: 'AFTER_LEGION_JOIN', label: 'Undead Legion (#793) selesai?' },
      { type: 'if_item', item: 'Undead Warrior', qty: 1, scope: 'inv', goto: 'START_789', label: 'Undead Warrior di inventory?' },
      { type: 'if_bank', item: 'Undead Warrior', qty: 1, goto: 'TAKE_UW_FROM_BANK', label: 'Undead Warrior di Bank?' },
      { type: 'join', map: 'underworld-99999', cell: 'Enter', pad: 'Spawn', label: 'Join underworld (Shop #215)' },
      { type: 'buy_item', shop_id: 215, item: 'Undead Warrior', qty: 1, label: 'Beli Undead Warrior (Shop #215 - Butuh persetujuan AC)' },
      { type: 'goto', target: 'START_789' },

      { type: 'label', name: 'TAKE_UW_FROM_BANK' },
      { type: 'bank_out', item: 'Undead Warrior', label: 'Ambil Undead Warrior dari Bank' },

      { type: 'label', name: 'START_789' },
      { type: 'if_quest', quest_id: '789', slot: 31, value: 1, goto: 'STEP_790', label: 'Quest #789 selesai?' },
      { type: 'join', map: 'greenguardwest-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'quest_accept', quest_id: '789' },
      { type: 'kill_for', target: 'Black Knight', item: "Black Knight's Eternal Contract", qty: 1, scope: 'temp' },
      { type: 'quest_complete', quest_id: '789' },

      { type: 'label', name: 'STEP_790' },
      { type: 'if_quest', quest_id: '790', slot: 31, value: 2, goto: 'STEP_791', label: 'Quest #790 selesai?' },
      { type: 'quest_accept', quest_id: '790' },
      { type: 'join', map: 'dwarfhold-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Chaos Drow', item: 'Chaos Drow slain', qty: 1, scope: 'temp' },
      { type: 'join', map: 'swordhavenundead-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Skeletal Soldier', item: 'Skeletal Soldier slain', qty: 1, scope: 'temp' },
      { type: 'join', map: 'pirates-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Fishman Soldier', item: 'Fishman Soldier slain', qty: 1, scope: 'temp' },
      { type: 'join', map: 'willowcreek-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Dwakel Soldier', item: 'Dwakel Soldier slain', qty: 1, scope: 'temp' },
      { type: 'quest_complete', quest_id: '790' },

      { type: 'label', name: 'STEP_791' },
      { type: 'if_quest', quest_id: '791', slot: 31, value: 3, goto: 'STEP_792', label: 'Quest #791 selesai?' },
      { type: 'join', map: 'battleunderb-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'quest_accept', quest_id: '791' },
      { type: 'kill_for', target: 'Undead Champion', item: 'Ravaged Champion Soul', qty: 80, scope: 'available' },
      { type: 'quest_complete', quest_id: '791' },

      { type: 'label', name: 'STEP_792' },
      { type: 'if_quest', quest_id: '792', slot: 31, value: 4, goto: 'STEP_793', label: 'Quest #792 selesai?' },
      { type: 'if_item', item: 'Combat Trophy', qty: 200, scope: 'available', goto: 'TURNIN_792', label: 'Combat Trophy >= 200?' },
      { type: 'join', map: 'bludrutbrawl-99999', cell: 'Enter0', pad: 'Spawn' },
      { type: 'kill_for', target: '*', item: 'Combat Trophy', qty: 200, scope: 'available' },
      { type: 'label', name: 'TURNIN_792' },
      { type: 'quest_accept', quest_id: '792' },
      { type: 'quest_complete', quest_id: '792' },

      { type: 'label', name: 'STEP_793' },
      { type: 'if_quest', quest_id: '793', slot: 31, value: 5, goto: 'BUY_UNDEAD_CHAMPION', label: 'Quest #793 selesai?' },
      { type: 'join', map: 'prison-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'quest_accept', quest_id: '793' },
      { type: 'kill_for', target: "King Alteon's Knight", item: "King's Guard Slain", qty: 25, scope: 'temp' },
      { type: 'quest_complete', quest_id: '793' },

      { type: 'label', name: 'BUY_UNDEAD_CHAMPION' },
      { type: 'label', name: 'AFTER_LEGION_JOIN' },
      { type: 'if_item', item: 'Undead Champion', qty: 1, scope: 'total', goto: 'ENSURE_EVIL_REP', label: 'Sudah punya Undead Champion?' },
      { type: 'join', map: 'underworld-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'buy_item', shop_id: 216, item: 'Undead Champion', qty: 1, label: 'Beli Undead Champion (50.000 Gold)' },

      // === STAGE 2: EVIL REPUTATION RANK 10 ===
      { type: 'label', name: 'ENSURE_EVIL_REP' },
      { type: 'if_rep', faction: 'Evil', rank: 10, goto: 'FEALTY_1', label: 'Evil Rep Rank 10?' },
      { type: 'label', name: 'EVIL_REP_LOW' },
      { type: 'if_rep', faction: 'Evil', rank: 4, goto: 'EVIL_REP_HIGH', label: 'Evil Rep >= 4?' },
      { type: 'join', map: 'swordhavenbridge-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'quest_accept', quest_id: '364' },
      { type: 'kill_for', target: 'Slime', item: 'Youthanize', qty: 1, scope: 'temp' },
      { type: 'quest_complete', quest_id: '364' },
      { type: 'goto', target: 'EVIL_REP_LOW' },

      { type: 'label', name: 'EVIL_REP_HIGH' },
      { type: 'if_rep', faction: 'Evil', rank: 10, goto: 'FEALTY_1', label: 'Evil Rep Rank 10?' },
      { type: 'join', map: 'castleundead-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'quest_accept', quest_id: '367' },
      { type: 'kill_for', target: '*', item: 'Replacement Tibia', qty: 6, scope: 'temp' },
      { type: 'kill_for', target: '*', item: 'Phalanges', qty: 3, scope: 'temp' },
      { type: 'quest_complete', quest_id: '367' },
      { type: 'goto', target: 'EVIL_REP_HIGH' },

      // === STAGE 3: LEGION FEALTY 1 (#6897) — 20x Revenant's Spellscroll ===
      { type: 'label', name: 'FEALTY_1' },
      { type: 'if_item', item: "Revenant's Spellscroll", qty: 20, scope: 'total', goto: 'CHECK_F1_QUEST', label: "Spellscroll 20/20?" },
      { type: 'label', name: 'FEALTY_1_LOOP' },
      { type: 'if_item', item: "Revenant's Spellscroll", qty: 20, scope: 'total', goto: 'CHECK_F1_QUEST', label: "Spellscroll 20/20?" },
      { type: 'quest_accept', quest_id: '6897' },
      { type: 'join', map: 'judgement-99999', cell: 'r10a', pad: 'Left' },
      { type: 'kill_for', target: 'Ultra Aeacus', item: 'Aeacus Empowered', qty: 50, scope: 'available' },
      { type: 'join', map: 'revenant-99999', cell: 'r2', pad: 'Left' },
      { type: 'kill_for', target: '*', item: 'Tethered Soul', qty: 300, scope: 'available' },
      { type: 'join', map: 'shadowrealmpast-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: '*', item: 'Darkened Essence', qty: 500, scope: 'available' },
      { type: 'join', map: 'necrodungeon-99999', cell: 'r22', pad: 'Down' },
      { type: 'kill_for', target: '*', item: 'Dracolich Contract', qty: 1000, scope: 'available' },
      { type: 'quest_complete', quest_id: '6897' },
      { type: 'get_drop', item: "Revenant's Spellscroll" },
      { type: 'goto', target: 'FEALTY_1_LOOP' },

      { type: 'label', name: 'CHECK_F1_QUEST' },
      { type: 'if_quest', quest_id: '6897', slot: 307, value: 1, goto: 'CHECK_LEVEL_80', label: 'Quest Fealty 1 (#6897) selesai?' },
      { type: 'goto', target: 'FEALTY_1_LOOP' },

      // === STAGE 4: LEVEL 80 PREREQUISITE ===
      { type: 'label', name: 'CHECK_LEVEL_80' },
      { type: 'if_level', level: 80, op: '>=', goto: 'FEALTY_2', label: 'Level >= 80?' },
      { type: 'if_level', level: 75, op: '>=', goto: 'LR_LVL_UNDER', label: 'Level >= 75 (icestormunder)?' },
      { type: 'join', map: 'icestormarena-99999', cell: 'r11', pad: 'Left' },
      { type: 'kill', target: '*' },
      { type: 'goto', target: 'CHECK_LEVEL_80' },
      { type: 'label', name: 'LR_LVL_UNDER' },
      { type: 'join', map: 'icestormunder-99999', cell: 'r1', pad: 'Top' },
      { type: 'kill', target: 'Frost Spirit' },
      { type: 'goto', target: 'CHECK_LEVEL_80' },

      // === STAGE 5: LEGION FEALTY 2 (#6898) — 6x Conquest Wreath (400 per Cohort) ===
      { type: 'label', name: 'FEALTY_2' },
      { type: 'if_item', item: 'Conquest Wreath', qty: 6, scope: 'total', goto: 'CHECK_F2_QUEST', label: 'Conquest Wreath 6/6?' },
      { type: 'label', name: 'FEALTY_2_LOOP' },
      { type: 'if_item', item: 'Conquest Wreath', qty: 6, scope: 'total', goto: 'CHECK_F2_QUEST', label: 'Conquest Wreath 6/6?' },
      { type: 'quest_accept', quest_id: '6898' },
      { type: 'join', map: 'mummies-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: '*', item: 'Ancient Cohort Conquered', qty: 400, scope: 'available' },
      { type: 'join', map: 'doomvault-99999', cell: 'r1', pad: 'Right' },
      { type: 'kill_for', target: '*', item: 'Grim Cohort Conquered', qty: 400, scope: 'available' },
      { type: 'join', map: 'wrath-99999', cell: 'r5', pad: 'Left' },
      { type: 'kill_for', target: '*', item: 'Pirate Cohort Conquered', qty: 400, scope: 'available' },
      { type: 'join', map: 'doomwar-99999', cell: 'r6', pad: 'Left' },
      { type: 'kill_for', target: '*', item: 'Battleon Cohort Conquered', qty: 400, scope: 'available' },
      { type: 'join', map: 'overworld-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: '*', item: 'Mirror Cohort Conquered', qty: 400, scope: 'available' },
      { type: 'join', map: 'deathpits-99999', cell: 'r1', pad: 'Left' },
      { type: 'kill_for', target: '*', item: 'Darkblood Cohort Conquered', qty: 400, scope: 'available' },
      { type: 'join', map: 'maxius-99999', cell: 'r2', pad: 'Left' },
      { type: 'kill_for', target: '*', item: 'Vampire Cohort Conquered', qty: 400, scope: 'available' },
      { type: 'join', map: 'curseshore-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: '*', item: 'Spirit Cohort Conquered', qty: 400, scope: 'available' },
      { type: 'join', map: 'dragonbone-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: '*', item: 'Dragon Cohort Conquered', qty: 400, scope: 'available' },
      { type: 'join', map: 'doomwood-99999', cell: 'r6', pad: 'Right' },
      { type: 'kill_for', target: '*', item: 'Doomwood Cohort Conquered', qty: 400, scope: 'available' },
      { type: 'quest_complete', quest_id: '6898' },
      { type: 'get_drop', item: 'Conquest Wreath' },
      { type: 'goto', target: 'FEALTY_2_LOOP' },

      { type: 'label', name: 'CHECK_F2_QUEST' },
      { type: 'if_quest', quest_id: '6898', slot: 307, value: 2, goto: 'SERAPHIC_WAR', label: 'Quest Fealty 2 (#6898) selesai?' },
      { type: 'goto', target: 'FEALTY_2_LOOP' },

      // === STAGE 6: SERAPHIC WAR (6238-6245) & DARK CASTER ACCESS ===
      { type: 'label', name: 'SERAPHIC_WAR' },
      { type: 'if_quest', quest_id: '6245', slot: 266, value: 8, goto: 'CHECK_DARK_CASTER', label: 'Seraphic War (#6245) selesai?' },
      { type: 'join', map: 'worldsoul-99999', cell: 'Enter', pad: 'Spawn' },

      { type: 'if_quest', quest_id: '6238', slot: 266, value: 1, goto: 'SW_6239', label: 'SW #6238 selesai?' },
      { type: 'quest_accept', quest_id: '6238' },
      { type: 'kill_for', target: 'Dwakel Infiltrator', item: 'Dwakel Defeated', qty: 6, scope: 'temp' },
      { type: 'kill_for', target: 'Dwakel Infiltrator', item: 'Void Cortex', qty: 1, scope: 'temp' },
      { type: 'kill_for', target: 'Dwakel Infiltrator', item: 'Paradox Processor', qty: 1, scope: 'temp' },
      { type: 'kill_for', target: 'Dwakel Infiltrator', item: 'Thermal Vent', qty: 1, scope: 'temp' },
      { type: 'quest_complete', quest_id: '6238' },

      { type: 'label', name: 'SW_6239' },
      { type: 'if_quest', quest_id: '6239', slot: 266, value: 2, goto: 'SW_6240', label: 'SW #6239 selesai?' },
      { type: 'quest_accept', quest_id: '6239' },
      { type: 'kill_for', target: 'Divine Water Elemental', item: 'Divine Water', qty: 10, scope: 'temp' },
      { type: 'quest_complete', quest_id: '6239' },

      { type: 'label', name: 'SW_6240' },
      { type: 'if_quest', quest_id: '6240', slot: 266, value: 3, goto: 'SW_6241', label: 'SW #6240 selesai?' },
      { type: 'quest_accept', quest_id: '6240' },
      { type: 'kill_for', target: 'Divine Fire Elemental', item: 'Divine Fire', qty: 10, scope: 'temp' },
      { type: 'quest_complete', quest_id: '6240' },

      { type: 'label', name: 'SW_6241' },
      { type: 'if_quest', quest_id: '6241', slot: 266, value: 4, goto: 'SW_6242', label: 'SW #6241 selesai?' },
      { type: 'quest_accept', quest_id: '6241' },
      { type: 'get_map_item', map_item_id: '5681' },
      { type: 'delay', ms: 300 },
      { type: 'get_map_item', map_item_id: '5681' },
      { type: 'delay', ms: 300 },
      { type: 'get_map_item', map_item_id: '5681' },
      { type: 'kill_for', target: 'Skeletal Squatter', item: 'Iron Lightblade', qty: 6, scope: 'temp' },
      { type: 'quest_complete', quest_id: '6241' },

      { type: 'label', name: 'SW_6242' },
      { type: 'if_quest', quest_id: '6242', slot: 266, value: 5, goto: 'SW_6243', label: 'SW #6242 selesai?' },
      { type: 'quest_accept', quest_id: '6242' },
      { type: 'kill_for', target: 'Radioactive Hydra', item: 'Plutonium Core', qty: 1, scope: 'temp' },
      { type: 'quest_complete', quest_id: '6242' },

      { type: 'label', name: 'SW_6243' },
      { type: 'if_quest', quest_id: '6243', slot: 266, value: 6, goto: 'SW_6244', label: 'SW #6243 selesai?' },
      { type: 'quest_accept', quest_id: '6243' },
      { type: 'get_map_item', map_item_id: '5680' },
      { type: 'kill_for', target: 'Legion Dreadmarch', item: 'Legion Soldiers Defeated', qty: 20, scope: 'temp' },
      { type: 'quest_complete', quest_id: '6243' },

      { type: 'label', name: 'SW_6244' },
      { type: 'if_quest', quest_id: '6244', slot: 266, value: 7, goto: 'SW_6245', label: 'SW #6244 selesai?' },
      { type: 'quest_accept', quest_id: '6244' },
      { type: 'kill_for', target: 'Legion Dreadmarch', item: 'Legion Amulets', qty: 3, scope: 'temp' },
      { type: 'get_map_item', map_item_id: '5682' },
      { type: 'quest_complete', quest_id: '6244' },

      { type: 'label', name: 'SW_6245' },
      { type: 'quest_accept', quest_id: '6245' },
      { type: 'kill_for', target: 'Core Guardian', item: 'Core Guardian Defeated', qty: 1, scope: 'temp' },
      { type: 'quest_complete', quest_id: '6245' },

      { type: 'label', name: 'CHECK_DARK_CASTER' },
      {
        type: 'if_class',
        name: 'Dark Caster/Immortal Dark Caster/Arcane Dark Caster/Mystical Dark Caster/Timeless Dark Caster/Infinite Dark Caster/Evolved Dark Caster/Legion Evolved Dark Caster/Infinite Legion Dark Caster',
        goto: 'FEALTY_3',
        label: 'Sudah punya Dark Caster?',
      },
      { type: 'label', name: 'FARM_DC_LT' },
      { type: 'if_item', item: 'Legion Token', qty: 2000, scope: 'available', goto: 'BUY_ILDC', label: 'LT >= 2000 untuk ILDC?' },
      { type: 'join', map: 'dreadrock-99999', cell: 'r3', pad: 'Bottom' },
      { type: 'quest_accept', quest_id: '4849' },
      { type: 'kill_for', target: '*', item: 'Dreadrock Enemy Recruited', qty: 6, scope: 'temp' },
      { type: 'quest_complete', quest_id: '4849' },
      { type: 'get_drop', item: 'Legion Token' },
      { type: 'goto', target: 'FARM_DC_LT' },

      { type: 'label', name: 'BUY_ILDC' },
      { type: 'join', map: 'underworld-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'buy_item', shop_id: 238, item: 'Infinite Legion Dark Caster', qty: 1, label: 'Beli Infinite Legion Dark Caster (2000 LT)' },

      // === STAGE 7: LEGION FEALTY 3 (#6899) — 10x Exalted Crown ===
      { type: 'label', name: 'FEALTY_3' },
      { type: 'if_item', item: 'Exalted Crown', qty: 10, scope: 'total', goto: 'CHECK_F3_QUEST', label: 'Exalted Crown 10/10?' },
      { type: 'label', name: 'FEALTY_3_LOOP' },
      { type: 'if_item', item: 'Exalted Crown', qty: 10, scope: 'total', goto: 'CHECK_F3_QUEST', label: 'Exalted Crown 10/10?' },

      { type: 'if_item', item: 'Hooded Legion Cowl', qty: 1, scope: 'available', goto: 'F3_LT', label: 'Hooded Legion Cowl tersedia?' },
      { type: 'join', map: 'underworld-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'buy_item', shop_id: 216, item: 'Hooded Legion Cowl', qty: 1, label: 'Beli Hooded Legion Cowl' },

      { type: 'label', name: 'F3_LT' },
      { type: 'if_item', item: 'Legion Token', qty: 4000, scope: 'available', goto: 'F3_FAVOR', label: 'Legion Token 4000/4000?' },
      { type: 'join', map: 'dreadrock-99999', cell: 'r3', pad: 'Bottom' },
      { type: 'quest_accept', quest_id: '4849' },
      { type: 'kill_for', target: '*', item: 'Dreadrock Enemy Recruited', qty: 6, scope: 'temp' },
      { type: 'quest_complete', quest_id: '4849' },
      { type: 'get_drop', item: 'Legion Token' },
      { type: 'goto', target: 'F3_LT' },

      { type: 'label', name: 'F3_FAVOR' },
      { type: 'if_item', item: "Dage's Favor", qty: 300, scope: 'available', goto: 'F3_EMBLEM', label: "Dage's Favor 300/300?" },
      { type: 'join', map: 'underworld-99999', cell: 'r16', pad: 'Left' },
      { type: 'kill_for', target: '*', item: "Dage's Favor", qty: 300, scope: 'available' },

      { type: 'label', name: 'F3_EMBLEM' },
      { type: 'if_item', item: 'Emblem of Dage', qty: 1, scope: 'available', goto: 'F3_DIAMOND', label: 'Emblem of Dage tersedia?' },
      { type: 'if_item', item: 'Legion Round 4 Medal', qty: 1, scope: 'available', goto: 'F3_DO_EMBLEM', label: 'Legion Round 4 Medal tersedia?' },
      { type: 'join', map: 'shadowblast-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'if_item', item: 'Legion Round 1 Medal', qty: 1, scope: 'available', goto: 'MEDAL_2', label: 'Medal 1 tersedia?' },
      { type: 'quest_accept', quest_id: '4738' },
      { type: 'kill_for', target: 'Caesaristhedark', item: 'Nation Rookie Defeated', qty: 5, scope: 'temp' },
      { type: 'kill_for', target: 'Shadowrise Guard', item: 'Shadowscythe Rookie Defeated', qty: 5, scope: 'temp' },
      { type: 'quest_complete', quest_id: '4738' },
      { type: 'get_drop', item: 'Legion Round 1 Medal' },
      { type: 'label', name: 'MEDAL_2' },
      { type: 'if_item', item: 'Legion Round 2 Medal', qty: 1, scope: 'available', goto: 'MEDAL_3', label: 'Medal 2 tersedia?' },
      { type: 'quest_accept', quest_id: '4739' },
      { type: 'kill_for', target: 'Carnage', item: 'Nation Veteran Defeated', qty: 7, scope: 'temp' },
      { type: 'kill_for', target: 'Doombringer', item: 'Shadowscythe Veteran Defeated', qty: 7, scope: 'temp' },
      { type: 'quest_complete', quest_id: '4739' },
      { type: 'get_drop', item: 'Legion Round 2 Medal' },
      { type: 'label', name: 'MEDAL_3' },
      { type: 'if_item', item: 'Legion Round 3 Medal', qty: 1, scope: 'available', goto: 'MEDAL_4', label: 'Medal 3 tersedia?' },
      { type: 'quest_accept', quest_id: '4740' },
      { type: 'kill_for', target: 'Minotaurofwar', item: 'Nation Elite Defeated', qty: 10, scope: 'temp' },
      { type: 'kill_for', target: 'Draconic Doomknight', item: 'Shadowscythe Elite Defeated', qty: 10, scope: 'temp' },
      { type: 'quest_complete', quest_id: '4740' },
      { type: 'get_drop', item: 'Legion Round 3 Medal' },
      { type: 'label', name: 'MEDAL_4' },
      { type: 'quest_accept', quest_id: '4741' },
      { type: 'kill_for', target: 'Thanatos', item: 'Thanatos Vanquished', qty: 1, scope: 'temp' },
      { type: 'quest_complete', quest_id: '4741' },
      { type: 'get_drop', item: 'Legion Round 4 Medal' },

      { type: 'label', name: 'F3_DO_EMBLEM' },
      { type: 'join', map: 'shadowblast-99999', cell: 'r10', pad: 'Left' },
      { type: 'quest_accept', quest_id: '4742' },
      { type: 'kill_for', target: 'Carnage', item: 'Gem of Mastery', qty: 1, scope: 'available' },
      { type: 'kill_for', target: '*', item: 'Legion Seal', qty: 25, scope: 'available' },
      { type: 'quest_complete', quest_id: '4742' },
      { type: 'get_drop', item: 'Emblem of Dage' },

      { type: 'label', name: 'F3_DIAMOND' },
      { type: 'if_item', item: 'Diamond Token of Dage', qty: 30, scope: 'available', goto: 'F3_DARK_TOKEN', label: 'Diamond Token 30/30?' },
      { type: 'quest_accept', quest_id: '4743' },
      { type: 'join', map: 'tercessuinotlim-99999', cell: 'm2', pad: 'Left' },
      { type: 'kill_for', target: '*', item: 'Defeated Makai', qty: 25, scope: 'available' },
      { type: 'join', map: 'aqlesson-99999', cell: 'Frame9', pad: 'Right' },
      { type: 'kill_for', target: 'Carnax', item: 'Carnax Eye', qty: 1, scope: 'temp' },
      { type: 'join', map: 'deepchaos-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Kathool', item: 'Kathool Tentacle', qty: 1, scope: 'temp' },
      { type: 'join', map: 'lair-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Red Dragon', item: "Red Dragon's Fang", qty: 1, scope: 'temp' },
      { type: 'join', map: 'bloodtitan-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Blood Titan', item: "Blood Titan's Blade", qty: 1, scope: 'temp' },
      { type: 'join', map: 'dflesson-99999', cell: 'r12', pad: 'Right' },
      { type: 'kill_for', target: '*', item: "Fluffy's Bones", qty: 1, scope: 'temp' },
      { type: 'quest_complete', quest_id: '4743' },
      { type: 'get_drop', item: 'Diamond Token of Dage' },
      { type: 'goto', target: 'F3_DIAMOND' },

      { type: 'label', name: 'F3_DARK_TOKEN' },
      { type: 'if_item', item: 'Dark Token', qty: 100, scope: 'available', goto: 'F3_TURNIN', label: 'Dark Token 100/100?' },
      { type: 'join', map: 'seraphicwardage-99999', cell: 'r3', pad: 'Left' },
      { type: 'quest_accept', quest_id: '6248' },
      { type: 'quest_accept', quest_id: '6249' },
      { type: 'quest_accept', quest_id: '6251' },
      { type: 'kill_for', target: '*', item: 'Dark Token', qty: 100, scope: 'available' },
      { type: 'quest_complete', quest_id: '6251' },
      { type: 'quest_complete', quest_id: '6249' },
      { type: 'quest_complete', quest_id: '6248' },
      { type: 'get_drop', item: 'Dark Token' },
      { type: 'goto', target: 'F3_DARK_TOKEN' },

      { type: 'label', name: 'F3_TURNIN' },
      { type: 'quest_accept', quest_id: '6899' },
      { type: 'quest_complete', quest_id: '6899' },
      { type: 'get_drop', item: 'Exalted Crown' },
      { type: 'goto', target: 'FEALTY_3_LOOP' },

      { type: 'label', name: 'CHECK_F3_QUEST' },
      { type: 'if_quest', quest_id: '6899', slot: 307, value: 3, goto: 'FEALTY_4', label: 'Quest Fealty 3 (#6899) selesai?' },
      { type: 'goto', target: 'FEALTY_3_LOOP' },

      // === STAGE 8: LEGION FEALTY 4 (#6900) — Legion Revenant ===
      { type: 'label', name: 'FEALTY_4' },
      { type: 'if_level', level: 80, op: '>=', goto: 'F4_READY', label: 'Level >= 80 untuk Fealty 4?' },
      { type: 'goto', target: 'CHECK_LEVEL_80' },
      { type: 'label', name: 'F4_READY' },
      { type: 'if_quest', quest_id: '6900', slot: 307, value: 4, goto: 'LR_DONE', label: 'Quest Fealty 4 (#6900) selesai?' },
      { type: 'quest_accept', quest_id: '6900' },
      { type: 'quest_complete', quest_id: '6900' },
      { type: 'get_drop', item: 'Legion Revenant' },

      { type: 'label', name: 'LR_DONE' },
      { type: 'delay', ms: 1000 },
    ]),
  },
  {
    name: 'Class — Void Highlord (Roentgenium Prep)',
    category: 'Class',
    description: 'Alur Void Highlord (#5660 Challenge + Void Crystal A & B + merge shop #1355), ported dari CoreVHL.cs.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'require', kind: 'class', target: 'Void Highlord', label: 'Class Void Highlord' },
      { type: 'if_class', name: 'Void Highlord', goto: 'VHL_DONE' },
      { type: 'if_level', level: 80, op: '>=', goto: 'VHL_LOOP' },
      { type: 'if_level', level: 75, op: '>=', goto: 'VHL_LVL_UNDER' },
      { type: 'join', map: 'icestormarena-99999', cell: 'r11', pad: 'Left' },
      { type: 'kill', target: '*' },
      { type: 'goto', target: 'VHL_LOOP' },
      { type: 'label', name: 'VHL_LVL_UNDER' },
      { type: 'join', map: 'icestormunder-99999', cell: 'r1', pad: 'Top' },
      { type: 'kill', target: 'Frost Spirit' },

      { type: 'label', name: 'VHL_LOOP' },
      { type: 'if_item', item: 'Roentgenium of Nulgath', qty: 15, scope: 'total', goto: 'VHL_CRYSTALS' },
      { type: 'if_item', item: "Elders' Blood", qty: 1, scope: 'available', goto: 'VHL_ONYX' },
      { type: 'join', map: 'arcangrove-99999', cell: 'LeftBack', pad: 'Left' },
      { type: 'quest_accept', quest_id: '802' },
      { type: 'kill_for', target: 'Gorillaphant', item: 'Slain Gorillaphant', qty: 50, scope: 'temp' },
      { type: 'quest_complete', quest_id: '802' },
      { type: 'get_drop', item: "Elders' Blood" },

      { type: 'label', name: 'VHL_ONYX' },
      { type: 'quest_accept', quest_id: '5660' },
      { type: 'if_item', item: 'Hadean Onyx of Nulgath', qty: 1, scope: 'available', goto: 'VHL_BKO' },
      { type: 'join', map: 'tercessuinotlim-99999', cell: 'm4', pad: 'Right' },
      { type: 'kill_for', target: 'Shadow of Nulgath', item: 'Hadean Onyx of Nulgath', qty: 1, scope: 'available' },

      { type: 'label', name: 'VHL_BKO' },
      { type: 'if_item', item: 'Black Knight Orb', qty: 1, scope: 'available', goto: 'VHL_CHOC' },
      { type: 'quest_accept', quest_id: '318' },
      { type: 'join', map: 'well-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Gell Oh No', item: 'Black Knight Leg Piece', qty: 1, scope: 'temp' },
      { type: 'join', map: 'greendragon-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Greenguard Dragon', item: 'Black Knight Chest Piece', qty: 1, scope: 'temp' },
      { type: 'join', map: 'deathgazer-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Deathgazer', item: 'Black Knight Shoulder Piece', qty: 1, scope: 'temp' },
      { type: 'join', map: 'trunk-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'GreenGuard Basilisk', item: 'Black Knight Arm Piece', qty: 1, scope: 'temp' },
      { type: 'quest_complete', quest_id: '318' },
      { type: 'get_drop', item: 'Black Knight Orb' },

      { type: 'label', name: 'VHL_CHOC' },
      { type: 'join', map: 'citadel-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'buy_item', shop_id: 44, item: 'Nulgath Shaped Chocolate', qty: 1 },
      { type: 'join', map: 'yulgar-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'buy_item', shop_id: 16, item: "Aelita's Emerald", qty: 1 },

      { type: 'if_item', item: 'Essence of Nulgath', qty: 50, scope: 'available', goto: 'VHL_APPROVAL' },
      { type: 'join', map: 'tercessuinotlim-99999', cell: 'm2', pad: 'Left' },
      { type: 'kill_for', target: 'Dark Makai', item: 'Essence of Nulgath', qty: 50, scope: 'available' },

      { type: 'label', name: 'VHL_APPROVAL' },
      { type: 'join', map: 'evilwarnul-99999', cell: 'r9', pad: 'Left' },
      { type: 'kill_for', target: '*', item: "Nulgath's Approval", qty: 300, scope: 'available' },
      { type: 'kill_for', target: '*', item: "Archfiend's Favor", qty: 300, scope: 'available' },

      { type: 'label', name: 'VHL_SUPPLIES' },
      { type: 'if_item', item: 'Tainted Gem', qty: 100, scope: 'available', goto: 'VHL_EMBLEM' },
      { type: 'join', map: 'escherion-99999', cell: 'Boss', pad: 'Left' },
      { type: 'quest_accept', quest_id: '2857' },
      { type: 'kill_for', target: 'Escherion', item: 'Relic of Chaos', qty: 1, scope: 'available' },
      { type: 'quest_complete', quest_id: '2857' },
      { type: 'get_drop', item: 'Tainted Gem' },
      { type: 'get_drop', item: 'Gem of Nulgath' },
      { type: 'get_drop', item: 'Unidentified 13' },
      { type: 'goto', target: 'VHL_SUPPLIES' },

      { type: 'label', name: 'VHL_EMBLEM' },
      { type: 'if_item', item: 'Emblem of Nulgath', qty: 20, scope: 'available', goto: 'VHL_TURNIN' },
      { type: 'join', map: 'shadowblast-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'quest_accept', quest_id: '4748' },
      { type: 'kill_for', target: 'Shadowrise Guard', item: 'Gem of Domination', qty: 1, scope: 'available' },
      { type: 'kill_for', target: 'Legion Fenrir', item: 'Fiend Seal', qty: 25, scope: 'available' },
      { type: 'quest_complete', quest_id: '4748' },
      { type: 'get_drop', item: 'Emblem of Nulgath' },
      { type: 'goto', target: 'VHL_EMBLEM' },

      { type: 'label', name: 'VHL_TURNIN' },
      { type: 'quest_complete', quest_id: '5660' },
      { type: 'get_drop', item: 'Roentgenium of Nulgath' },
      { type: 'goto', target: 'VHL_LOOP' },

      { type: 'label', name: 'VHL_CRYSTALS' },
      { type: 'join', map: 'tercessuinotlim-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'buy_item', shop_id: 1355, item: 'Void Crystal A', qty: 1 },
      { type: 'buy_item', shop_id: 1355, item: 'Void Crystal B', qty: 1 },
      { type: 'buy_item', shop_id: 1355, item: 'Void Highlord', qty: 1, label: 'Beli Class Void Highlord' },
      { type: 'label', name: 'VHL_DONE' },
      { type: 'delay', ms: 600 },
    ]),
  },
  {
    name: 'Class — Lord of Order (Daily Chain 7156–7165)',
    category: 'Class',
    description: 'Rantai quest harian 10 hari Lord of Order (#7156-#7165), otomatis lanjut dari quest terakhir.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'require', kind: 'class', target: 'Lord of Order', label: 'Class Lord of Order' },
      { type: 'if_class', name: 'Lord of Order', goto: 'LOO_DONE' },
      { type: 'if_quest', quest_id: '7165', slot: 327, value: 10, goto: 'LOO_DONE' },

      { type: 'if_quest', quest_id: '7156', slot: 327, value: 1, goto: 'LOO_7157' },
      { type: 'quest_accept', quest_id: '7156' },
      { type: 'join', map: 'watchtower-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Chaorrupted Knight', item: 'Pristine Blades of Order', qty: 1, scope: 'available' },
      { type: 'join', map: 'dreadrock-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'buy_item', shop_id: 1221, item: 'Dreadrock Donation Receipt', qty: 1 },
      { type: 'join', map: 'deadmoor-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Banshee Mallora', item: 'Deadmoor Spirits Helped', qty: 1, scope: 'available' },
      { type: 'join', map: 'ravenscar-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'buy_item', shop_id: 614, item: "Ravenscar's Truth", qty: 1 },
      { type: 'quest_complete', quest_id: '7156' },

      { type: 'label', name: 'LOO_7157' },
      { type: 'if_quest', quest_id: '7157', slot: 327, value: 2, goto: 'LOO_7158' },
      { type: 'quest_accept', quest_id: '7157' },
      { type: 'join', map: 'dwarfprison-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Warden Elfis', item: 'Warden Elfis Detained', qty: 1, scope: 'available' },
      { type: 'join', map: 'prison-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Piggy Drake', item: 'Piggy Drake Punished', qty: 1, scope: 'available' },
      { type: 'join', map: 'mysteriousdungeon-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Mysterious Stranger', item: 'Mysterious Stranger Foiled', qty: 1, scope: 'available' },
      { type: 'join', map: 'dreammaster-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Calico Cobby', item: 'Calico Cobby Crushed', qty: 1, scope: 'available' },
      { type: 'quest_complete', quest_id: '7157' },

      { type: 'label', name: 'LOO_7158' },
      { type: 'if_quest', quest_id: '7158', slot: 327, value: 3, goto: 'LOO_7165' },
      { type: 'quest_accept', quest_id: '7158' },
      { type: 'join', map: 'tercessuinotlim-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'buy_item', shop_id: 1951, item: 'Chaoroot', qty: 15 },
      { type: 'join', map: 'chaosboss-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Ultra Chaos Warlord', item: 'Chaotic War Essence', qty: 15, scope: 'available' },
      { type: 'join', map: 'shadowgates-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Chaorruption', item: 'Chaorrupting Particles', qty: 15, scope: 'available' },
      { type: 'join', map: 'stormtemple-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Chaos Lord Lionfang', item: 'Purified Raindrop', qty: 45, scope: 'available' },
      { type: 'quest_complete', quest_id: '7158' },

      { type: 'label', name: 'LOO_7165' },
      { type: 'if_quest', quest_id: '7164', slot: 327, value: 9, goto: 'LOO_FINAL', label: 'Daily 7159-7164 sudah selesai?' },
      { type: 'delay', ms: 500 },
      { type: 'goto', target: 'LOO_DONE' },

      { type: 'label', name: 'LOO_FINAL' },
      { type: 'quest_accept', quest_id: '7165' },
      { type: 'join', map: 'ultradrakath-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Champion of Chaos', item: 'Champion of Chaos Confronted', qty: 1, scope: 'available' },
      { type: 'quest_complete', quest_id: '7165' },
      { type: 'get_drop', item: 'Lord of Order' },

      { type: 'label', name: 'LOO_DONE' },
      { type: 'delay', ms: 800 },
    ]),
  },
  {
    name: 'Class — Chaos Avenger (Pre-Insignia Req 8301)',
    category: 'Class',
    description: 'Persiapan solo quest Chaos Avenger #8301 (ported dari Akino Chaos_Avenger_Reqs.gbot): Fragment Doomskull 1300, Queen 13, Dragon, & Lords.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'require', kind: 'class', target: 'Chaos Avenger', label: 'Class Chaos Avenger' },
      { type: 'if_class', name: 'Chaos Avenger', goto: 'CAV_DONE' },
      { type: 'if_quest', quest_id: '8301', slot: 421, value: 1, goto: 'CAV_DONE' },
      { type: 'if_level', level: 80, op: '>=', goto: 'CAV_START' },
      { type: 'if_level', level: 75, op: '>=', goto: 'CAV_LVL_UNDER' },
      { type: 'join', map: 'icestormarena-99999', cell: 'r11', pad: 'Left' },
      { type: 'kill', target: '*' },
      { type: 'goto', target: 'CAV_START' },
      { type: 'label', name: 'CAV_LVL_UNDER' },
      { type: 'join', map: 'icestormunder-99999', cell: 'r1', pad: 'Top' },
      { type: 'kill', target: 'Frost Spirit' },

      { type: 'label', name: 'CAV_START' },
      { type: 'quest_accept', quest_id: '8301' },
      { type: 'if_item', item: 'Fragment of the Dragon', qty: 1, scope: 'available', goto: 'CAV_QUEEN' },
      { type: 'join', map: 'chaoslord-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: '*', item: 'Fragment of the Dragon', qty: 1, scope: 'available' },

      { type: 'label', name: 'CAV_QUEEN' },
      { type: 'if_item', item: 'Fragment of the Queen', qty: 13, scope: 'available', goto: 'CAV_MDS' },
      { type: 'join', map: 'transformation-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: '*', item: 'Fragment of the Queen', qty: 13, scope: 'available' },

      { type: 'label', name: 'CAV_MDS' },
      { type: 'if_item', item: 'Fragment of Mount Doomskull', qty: 1300, scope: 'available', goto: 'CAV_LORDS_A' },
      { type: 'join', map: 'mountdoomskull-99999', cell: 'b2', pad: 'Left' },
      { type: 'kill_for', target: '*', item: 'Fragment of Mount Doomskull', qty: 1300, scope: 'available' },

      { type: 'label', name: 'CAV_LORDS_A' },
      { type: 'if_item', item: 'Fragments of the Lords A', qty: 1, scope: 'available', goto: 'CAV_LORDS_B' },
      { type: 'join', map: 'escherion-99999', cell: 'Boss', pad: 'Left' },
      { type: 'kill_for', target: 'Escherion', item: "Escherion's Robe", qty: 1, scope: 'available' },
      { type: 'join', map: 'vath-99999', cell: 'Boss', pad: 'Left' },
      { type: 'kill_for', target: 'Vath', item: "Vath's Chaotic Dragonlord Armor", qty: 1, scope: 'available' },
      { type: 'join', map: 'kitsune-99999', cell: 'Boss', pad: 'Left' },
      { type: 'kill_for', target: 'Kitsune', item: 'Chaos Shogun Armor', qty: 1, scope: 'available' },
      { type: 'join', map: 'wolfwing-99999', cell: 'Boss', pad: 'Left' },
      { type: 'kill_for', target: 'Wolfwing', item: 'Wolfwing Armor', qty: 1, scope: 'available' },
      { type: 'join', map: 'ledgermayne-99999', cell: 'Boss', pad: 'Left' },
      { type: 'kill_for', target: 'Ledgermayne', item: 'Ledgermayne', qty: 1, scope: 'available' },

      { type: 'label', name: 'CAV_LORDS_B' },
      { type: 'if_item', item: 'Fragments of the Lords B', qty: 1, scope: 'available', goto: 'CAV_DONE' },
      { type: 'join', map: 'tibicenas-99999', cell: 'Boss', pad: 'Left' },
      { type: 'kill_for', target: 'Tibicenas', item: 'Tibicenas', qty: 1, scope: 'available' },
      { type: 'join', map: 'swordhavenfalls-99999', cell: 'Boss', pad: 'Left' },
      { type: 'kill_for', target: 'Iadoa', item: 'Iadoa', qty: 1, scope: 'available' },

      { type: 'label', name: 'CAV_DONE' },
      { type: 'delay', ms: 600 },
    ]),
  },
  {
    name: 'Class — Blood Sorceress (Tower of Mirrors)',
    category: 'Class',
    description: 'Farm drop langsung Class Blood Sorceress di towerofmirrors (r16).',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'require', kind: 'class', target: 'Blood Sorceress', label: 'Class Blood Sorceress' },
      { type: 'if_class', name: 'Blood Sorceress', goto: 'BS_DONE' },
      { type: 'join', map: 'towerofmirrors-99999', cell: 'r16', pad: 'Top' },
      { type: 'kill_for', target: '*', item: 'Blood Sorceress', qty: 1, scope: 'available' },
      { type: 'label', name: 'BS_DONE' },
      { type: 'delay', ms: 600 },
    ]),
  },

  // === FARMING ===
  {
    name: 'IceStorm Arena Gold & EXP Farm',
    category: 'Farming',
    description: 'Auto-pilih room sesuai level (CoreFarms): Lv. 75+ di icestormunder (Frost Spirit), di bawah Lv. 75 di icestormarena cell r5–r17.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'if_level', level: 75, op: '>=', goto: 'FARM_UNDER_INIT', label: 'Level >= 75 (icestormunder)?' },
      { type: 'join', map: 'icestormarena-99999', cell: 'r5', pad: 'Left' },
      { type: 'label', name: 'PICK_CELL' },
      { type: 'if_level', level: 75, op: '>=', goto: 'FARM_UNDER_INIT', label: 'Lv. 75+? Pindah icestormunder' },
      { type: 'if_level', level: 61, op: '>=', goto: 'CELL_61' },
      { type: 'if_level', level: 50, op: '>=', goto: 'CELL_50' },
      { type: 'if_level', level: 30, op: '>=', goto: 'CELL_30' },
      { type: 'if_level', level: 25, op: '>=', goto: 'CELL_25' },
      { type: 'if_level', level: 20, op: '>=', goto: 'CELL_20' },
      { type: 'if_level', level: 10, op: '>=', goto: 'CELL_10' },
      { type: 'move', cell: 'r5', pad: 'Left' },
      { type: 'goto', target: 'FARM_ARENA' },
      { type: 'label', name: 'CELL_10' },
      { type: 'move', cell: 'r6', pad: 'Left' },
      { type: 'goto', target: 'FARM_ARENA' },
      { type: 'label', name: 'CELL_20' },
      { type: 'move', cell: 'r7', pad: 'Left' },
      { type: 'goto', target: 'FARM_ARENA' },
      { type: 'label', name: 'CELL_25' },
      { type: 'move', cell: 'r10', pad: 'Left' },
      { type: 'goto', target: 'FARM_ARENA' },
      { type: 'label', name: 'CELL_30' },
      { type: 'move', cell: 'r11', pad: 'Left' },
      { type: 'goto', target: 'FARM_ARENA' },
      { type: 'label', name: 'CELL_50' },
      { type: 'move', cell: 'r16', pad: 'Left' },
      { type: 'goto', target: 'FARM_ARENA' },
      { type: 'label', name: 'CELL_61' },
      { type: 'move', cell: 'r17', pad: 'Left' },
      { type: 'label', name: 'FARM_ARENA' },
      { type: 'kill', target: '*' },
      { type: 'delay', ms: 400 },
      { type: 'goto', target: 'PICK_CELL' },
      { type: 'label', name: 'FARM_UNDER_INIT' },
      { type: 'join', map: 'icestormunder-99999', cell: 'r1', pad: 'Top' },
      { type: 'label', name: 'FARM_UNDER' },
      { type: 'kill', target: 'Frost Spirit' },
      { type: 'delay', ms: 400 },
      { type: 'goto', target: 'FARM_UNDER' },
    ]),
  },
  {
    name: 'IceStorm Under Frost Spirit (Lv. 75+)',
    category: 'Farming',
    description: 'Farming Frost Spirit khusus Lv. 75+ di map icestormunder untuk EXP & gold cepat.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'join', map: 'icestormunder-99999', cell: 'r1', pad: 'Top' },
      { type: 'label', name: 'FARM' },
      { type: 'kill', target: 'Frost Spirit' },
      { type: 'delay', ms: 400 },
      { type: 'goto', target: 'FARM' },
    ]),
  },
  {
    name: 'BattleUnderB Bone Dust & XP',
    category: 'Farming',
    description: 'Grind Bone Dust & XP stabil di battleunderb.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'join', map: 'battleunderb-99999' },
      { type: 'label', name: 'LOOP' },
      { type: 'kill', target: 'Skeleton Warrior' },
      { type: 'get_drop', item: 'Bone Dust' },
      { type: 'delay', ms: 500 },
      { type: 'goto', target: 'LOOP' },
    ]),
  },
  {
    name: 'Farming — Dark War Legion Gold (8584 & 8585)',
    category: 'Farming',
    description: 'Loop gold cepat di darkwarlegion lewat quest Nation Badges (#8584 & #8585).',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'join', map: 'darkwarlegion-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'label', name: 'DWL_LOOP' },
      { type: 'quest_accept', quest_id: '8584' },
      { type: 'quest_accept', quest_id: '8585' },
      { type: 'kill_for', target: '*', item: 'Nation Badge', qty: 5, scope: 'temp' },
      { type: 'quest_complete', quest_id: '8584' },
      { type: 'delay', ms: 400 },
      { type: 'goto', target: 'DWL_LOOP' },
    ]),
  },

  // === ENDGAME ===
  {
    name: 'Endgame — Blade of Awe (Museum 2933–2937 + Merge)',
    category: 'Endgame',
    description: 'Alur lengkap Blade of Awe (ported dari Akino_Blade_of_Awe.gbot): quest #2933-#2937 & merge shop #630.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'if_item', item: 'Blade of Awe', qty: 1, scope: 'total', goto: 'BOA_DONE' },
      { type: 'if_quest', quest_id: '2933', slot: 123, value: 1, goto: 'BOA_2934' },
      { type: 'quest_accept', quest_id: '2933' },
      { type: 'join', map: 'j6-99999', cell: 'R4', pad: 'Left' },
      { type: 'kill_for', target: 'Sketchy Dragon', item: 'Stonewrit Found!', qty: 1, scope: 'available' },
      { type: 'quest_complete', quest_id: '2933' },

      { type: 'label', name: 'BOA_2934' },
      { type: 'if_quest', quest_id: '2934', slot: 123, value: 2, goto: 'BOA_2935' },
      { type: 'quest_accept', quest_id: '2934' },
      { type: 'join', map: 'gilead-99999', cell: 'r3', pad: 'Left' },
      { type: 'kill_for', target: 'Fire Elemental', item: 'Handle Found!', qty: 1, scope: 'available' },
      { type: 'quest_complete', quest_id: '2934' },

      { type: 'label', name: 'BOA_2935' },
      { type: 'if_quest', quest_id: '2935', slot: 123, value: 3, goto: 'BOA_2936' },
      { type: 'quest_accept', quest_id: '2935' },
      { type: 'join', map: 'castleundead-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Skeletal Viking', item: 'Hilt Found!', qty: 1, scope: 'available' },
      { type: 'quest_complete', quest_id: '2935' },

      { type: 'label', name: 'BOA_2936' },
      { type: 'if_quest', quest_id: '2936', slot: 123, value: 4, goto: 'BOA_2937' },
      { type: 'quest_accept', quest_id: '2936' },
      { type: 'join', map: 'hydra-99999', cell: 'Boss', pad: 'Left' },
      { type: 'kill_for', target: 'Hydra Head', item: 'Blade Found!', qty: 1, scope: 'available' },
      { type: 'quest_complete', quest_id: '2936' },

      { type: 'label', name: 'BOA_2937' },
      { type: 'if_quest', quest_id: '2937', slot: 123, value: 5, goto: 'BOA_MERGE' },
      { type: 'quest_accept', quest_id: '2937' },
      { type: 'join', map: 'escherion-99999', cell: 'Boss', pad: 'Left' },
      { type: 'kill_for', target: 'Escherion', item: 'Runes Found!', qty: 1, scope: 'available' },
      { type: 'quest_complete', quest_id: '2937' },

      { type: 'label', name: 'BOA_MERGE' },
      { type: 'join', map: 'museum-99999', cell: 'Crossroad', pad: 'Left' },
      { type: 'buy_item', shop_id: 630, item: 'Blade of Awe', qty: 1, label: 'Merge Blade of Awe (Shop #630)' },
      { type: 'label', name: 'BOA_DONE' },
      { type: 'delay', ms: 600 },
    ]),
  },
  {
    name: 'Legion Token — Dreadrock',
    category: 'Endgame',
    description: 'Quest loop Undead Champion Recruitment (#4849) di dreadrock.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'require', kind: 'item', target: 'Undead Champion', qty: 1 },
      { type: 'if_item', item: 'Undead Champion', qty: 1, scope: 'available', goto: 'DR_LOOP' },
      { type: 'join', map: 'underworld-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'buy_item', shop_id: 216, item: 'Undead Champion', qty: 1 },
      { type: 'label', name: 'DR_LOOP' },
      { type: 'join', map: 'dreadrock-99999', cell: 'r3', pad: 'Bottom' },
      { type: 'quest_accept', quest_id: '4849' },
      { type: 'kill_for', target: '*', item: 'Dreadrock Enemy Recruited', qty: 6, scope: 'temp' },
      { type: 'quest_complete', quest_id: '4849' },
      { type: 'get_drop', item: 'Legion Token' },
      { type: 'delay', ms: 500 },
      { type: 'goto', target: 'DR_LOOP' },
    ]),
  },
  {
    name: 'Endgame — Legion Token (Legion Arena Boss 6743)',
    category: 'Endgame',
    description: 'Farm Legion Token cepat di legionarena Boss lewat quest First Class Entertainment (#6743).',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'join', map: 'legionarena-99999', cell: 'Boss', pad: 'Left' },
      { type: 'label', name: 'LA_LOOP' },
      { type: 'quest_accept', quest_id: '6743' },
      { type: 'kill_for', target: 'Legion Fiend Rider', item: "Axeros' Brooch", qty: 1, scope: 'temp' },
      { type: 'quest_complete', quest_id: '6743' },
      { type: 'get_drop', item: 'Legion Token' },
      { type: 'delay', ms: 500 },
      { type: 'goto', target: 'LA_LOOP' },
    ]),
  },
  {
    name: 'Supplies to Spin the Wheel',
    category: 'Endgame',
    description: 'Farm Escherion Helm dan turn-in Supplies (#2857) untuk Nulgath reagents.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'join', map: 'escherion-99999', cell: 'Boss', pad: 'Left' },
      { type: 'label', name: 'SUP_LOOP' },
      { type: 'quest_accept', quest_id: '2857' },
      { type: 'kill_for', target: 'Escherion', item: 'Relic of Chaos', qty: 1, scope: 'available' },
      { type: 'quest_complete', quest_id: '2857' },
      { type: 'get_drop', item: 'Tainted Gem' },
      { type: 'get_drop', item: 'Dark Crystal Shard' },
      { type: 'get_drop', item: 'Diamond of Nulgath' },
      { type: 'get_drop', item: 'Gem of Nulgath' },
      { type: 'goto', target: 'SUP_LOOP' },
    ]),
  },
  {
    name: 'Spirit Orb — BattleUnderB',
    category: 'Endgame',
    description: 'Grind Undead Essence & Bone Dust buat BLoD (format Grimoire .gbot tervalidasi).',
    source_format: 'grimoire-gbot',
    raw_content: JSON.stringify(
      {
        $type: 'Grimoire.Botting.Configuration, Grimoire',
        Author: 'operator',
        Description: 'Loop BattleUnderB untuk Spirit Orb',
        Commands: {
          $values: [
            { $type: 'Grimoire.Botting.Commands.Map.CmdJoin, Grimoire', Map: 'battleunderb-99999', Cell: 'Enter', Pad: 'Spawn' },
            { $type: 'Grimoire.Botting.Commands.Quest.CmdAcceptQuest, Grimoire', Quest: { QuestID: 2082 } },
            { $type: 'Grimoire.Botting.Commands.Combat.CmdKillFor, Grimoire', Monster: '*', ItemName: 'Undead Essence', Quantity: 25 },
            { $type: 'Grimoire.Botting.Commands.Item.CmdGetDrop, Grimoire', ItemName: 'Spirit Orb' },
            { $type: 'Grimoire.Botting.Commands.Quest.CmdCompleteQuest, Grimoire', Quest: { QuestID: 2082 } },
          ],
        },
      },
      null,
      2,
    ),
  },
  {
    name: 'Endgame — BLoD Unlock MineCrafting & Spirit Orb (2066–2084)',
    category: 'Endgame',
    description: 'Unlock rantai awal BLoD (#2066-#2084) supaya Mine Crafting (#2091) terbuka.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'if_quest', quest_id: '2084', slot: 78, value: 5, goto: 'BLOD_DONE' },
      { type: 'if_quest', quest_id: '2066', slot: 78, value: 1, goto: 'BLOD_2067' },
      { type: 'quest_accept', quest_id: '2066' },
      { type: 'join', map: 'doomwood-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'buy_item', shop_id: 276, item: 'Blinding Light of Destiny Handle', qty: 1 },
      { type: 'quest_complete', quest_id: '2066' },
      { type: 'label', name: 'BLOD_2067' },
      { type: 'if_quest', quest_id: '2067', slot: 78, value: 2, goto: 'BLOD_2082' },
      { type: 'quest_accept', quest_id: '2067' },
      { type: 'join', map: 'doomwood-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'buy_item', shop_id: 276, item: 'Bonegrinder Medal', qty: 1 },
      { type: 'quest_complete', quest_id: '2067' },
      { type: 'label', name: 'BLOD_2082' },
      { type: 'if_quest', quest_id: '2082', slot: 78, value: 3, goto: 'BLOD_2083' },
      { type: 'join', map: 'battleunderb-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'quest_accept', quest_id: '2082' },
      { type: 'kill_for', target: 'Skeleton Warrior', item: 'Undead Essence', qty: 25, scope: 'available' },
      { type: 'quest_complete', quest_id: '2082' },
      { type: 'label', name: 'BLOD_2083' },
      { type: 'if_quest', quest_id: '2083', slot: 78, value: 4, goto: 'BLOD_2084' },
      { type: 'join', map: 'battleunderb-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'quest_accept', quest_id: '2083' },
      { type: 'kill_for', target: 'Skeleton Warrior', item: 'Bone Dust', qty: 40, scope: 'available' },
      { type: 'quest_complete', quest_id: '2083' },
      { type: 'label', name: 'BLOD_2084' },
      { type: 'quest_accept', quest_id: '2084' },
      { type: 'join', map: 'timevoid-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Ephemerite', item: 'Celestial Compass', qty: 1, scope: 'temp' },
      { type: 'quest_complete', quest_id: '2084' },
      { type: 'label', name: 'BLOD_DONE' },
      { type: 'delay', ms: 600 },
    ]),
  },
  {
    name: 'Void Aura — Commanding Shadow Essences',
    category: 'Endgame',
    description: 'Farm Void Aura (#4439 SDKA) di shadowrealmpast (50 Empowered + 3 Malignant Essence).',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'label', name: 'CSE_LOOP' },
      { type: 'join', map: 'shadowrealmpast-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'quest_accept', quest_id: '4439' },
      { type: 'kill_for', target: '*', item: 'Malignant Essence', qty: 3, scope: 'available' },
      { type: 'kill_for', target: '*', item: 'Empowered Essence', qty: 50, scope: 'available' },
      { type: 'quest_complete', quest_id: '4439' },
      { type: 'get_drop', item: 'Void Aura' },
      { type: 'goto', target: 'CSE_LOOP' },
    ]),
  },
  {
    name: 'Endgame — Void Aura (Retrieve Void Auras 4432 Non-Mem)',
    category: 'Endgame',
    description: 'Farm Void Aura gratis Non-Member (#4432) dengan mengumpulkan 20x seluruh 10 boss essence.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'require', kind: 'rep', target: 'Evil', qty: 10 },
      { type: 'label', name: 'RVA_LOOP' },
      { type: 'quest_accept', quest_id: '4432' },
      { type: 'join', map: 'timespace-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Astral Ephemerite', item: 'Astral Ephemerite Essence', qty: 20, scope: 'available' },
      { type: 'join', map: 'necrocavern-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: '*', item: 'Chaos Vordred Essence', qty: 20, scope: 'available' },
      { type: 'join', map: 'citadel-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Belrot the Fiend', item: 'Belrot the Fiend Essence', qty: 20, scope: 'available' },
      { type: 'join', map: 'greenguardwest-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Black Knight', item: 'Black Knight Essence', qty: 20, scope: 'available' },
      { type: 'join', map: 'mudluk-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Tiger Leech', item: 'Tiger Leech Essence', qty: 20, scope: 'available' },
      { type: 'join', map: 'aqlesson-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Carnax', item: 'Carnax Essence', qty: 20, scope: 'available' },
      { type: 'join', map: 'hachiko-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Dai Tengu', item: 'Dai Tengu Essence', qty: 20, scope: 'available' },
      { type: 'join', map: 'timevoid-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Unending Avatar', item: 'Unending Avatar Essence', qty: 20, scope: 'available' },
      { type: 'join', map: 'dragonchallenge-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Void Dragon', item: 'Void Dragon Essence', qty: 20, scope: 'available' },
      { type: 'join', map: 'maul-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'kill_for', target: 'Creature Creation', item: 'Creature Creation Essence', qty: 20, scope: 'available' },
      { type: 'quest_complete', quest_id: '4432' },
      { type: 'get_drop', item: 'Void Aura' },
      { type: 'goto', target: 'RVA_LOOP' },
    ]),
  },

  // === DAILY ===
  {
    name: 'Blade of Awe Rep — Museum',
    category: 'Daily',
    description: 'Farming rep Blade of Awe dan Rune Found harian (#2937).',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'join', map: 'museum-99999' },
      { type: 'quest_accept', quest_id: '2937' },
      { type: 'join', map: 'escherion-99999', cell: 'Boss', pad: 'Left' },
      { type: 'kill_for', target: 'Escherion', item: 'Runes Found!', qty: 1, scope: 'available' },
      { type: 'quest_complete', quest_id: '2937' },
    ]),
  },
  {
    name: 'Daily — Pyromancer Shurpu Token',
    category: 'Daily',
    description: 'Quest harian token Pyromancer (#2209) di xancave.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'join', map: 'xancave-99999', cell: 'r9', pad: 'Down' },
      { type: 'quest_accept', quest_id: '2209' },
      { type: 'kill_for', target: 'Shurpu Ring Guardian', item: 'Guardian Shale', qty: 1, scope: 'temp' },
      { type: 'quest_complete', quest_id: '2209' },
      { type: 'get_drop', item: 'Shurpu Blaze Token' },
    ]),
  },
  {
    name: 'Daily — Mine Crafting Metals (2091)',
    category: 'Daily',
    description: 'Quest harian Mine Crafting (#2091) untuk BLoD / Spirit Orb metals.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'join', map: 'stalagbite-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'quest_accept', quest_id: '2091' },
      { type: 'kill_for', target: 'Balboa', item: 'Axe of the Prospector', qty: 1, scope: 'available' },
      { type: 'kill_for', target: 'Balboa', item: 'Raw Ore', qty: 30, scope: 'temp' },
      { type: 'quest_complete', quest_id: '2091' },
    ]),
  },
  {
    name: "Daily — Elders' Blood Potion (802)",
    category: 'Daily',
    description: "Quest harian Elders' Blood (#802) di arcangrove untuk syarat Void Highlord.",
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'join', map: 'arcangrove-99999', cell: 'LeftBack', pad: 'Left' },
      { type: 'quest_accept', quest_id: '802' },
      { type: 'kill_for', target: 'Gorillaphant', item: 'Slain Gorillaphant', qty: 50, scope: 'temp' },
      { type: 'quest_complete', quest_id: '802' },
      { type: 'get_drop', item: "Elders' Blood" },
    ]),
  },
  {
    name: 'Daily — Cryomancer Token (3966)',
    category: 'Daily',
    description: 'Quest harian Glacera Ice Token (#3966) & beli Class Cryomancer di shop #1056.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'if_class', name: 'Cryomancer', goto: 'CRYO_DONE' },
      { type: 'if_item', item: 'Glacera Ice Token', qty: 84, scope: 'available', goto: 'BUY_CRYO' },
      { type: 'join', map: 'frozentower-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'quest_accept', quest_id: '3966' },
      { type: 'kill_for', target: 'Frost Invader', item: 'Dark Ice', qty: 1, scope: 'temp' },
      { type: 'quest_complete', quest_id: '3966' },
      { type: 'get_drop', item: 'Glacera Ice Token' },
      { type: 'label', name: 'BUY_CRYO' },
      { type: 'if_item', item: 'Glacera Ice Token', qty: 84, scope: 'available', goto: 'DO_BUY_CRYO' },
      { type: 'goto', target: 'CRYO_DONE' },
      { type: 'label', name: 'DO_BUY_CRYO' },
      { type: 'join', map: 'frozenruins-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'buy_item', shop_id: 1056, item: 'Cryomancer', qty: 1 },
      { type: 'label', name: 'CRYO_DONE' },
      { type: 'delay', ms: 500 },
    ]),
  },
  {
    name: 'Daily — ShadowScythe General (3828)',
    category: 'Daily',
    description: 'Quest harian Shadow Shield (#3828) di lightguardwar & unlock ShadowScythe General di shop #1644.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'if_class', name: 'ShadowScythe General', goto: 'SSG_DONE' },
      { type: 'if_item', item: 'Shadow Shield', qty: 100, scope: 'available', goto: 'BUY_SSG' },
      { type: 'join', map: 'lightguardwar-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'quest_accept', quest_id: '3828' },
      { type: 'kill_for', target: 'Citadel Crusader', item: 'Broken Blade', qty: 1, scope: 'temp' },
      { type: 'quest_complete', quest_id: '3828' },
      { type: 'get_drop', item: 'Shadow Shield' },
      { type: 'label', name: 'BUY_SSG' },
      { type: 'if_item', item: 'Shadow Shield', qty: 100, scope: 'available', goto: 'DO_BUY_SSG' },
      { type: 'goto', target: 'SSG_DONE' },
      { type: 'label', name: 'DO_BUY_SSG' },
      { type: 'join', map: 'shadowfall-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'buy_item', shop_id: 1644, item: 'ShadowScythe General', qty: 1 },
      { type: 'label', name: 'SSG_DONE' },
      { type: 'delay', ms: 500 },
    ]),
  },
  {
    name: 'Daily — The Collector Token (1316)',
    category: 'Daily',
    description: 'Quest harian Token of Collection (#1316) di terrarium untuk Class The Collector.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'join', map: 'terrarium-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'quest_accept', quest_id: '1316' },
      { type: 'kill_for', target: '*', item: 'This Might Be A Token', qty: 2, scope: 'available' },
      { type: 'quest_complete', quest_id: '1316' },
      { type: 'get_drop', item: 'Token of Collection' },
    ]),
  },

  // === REPUTATION (41 Factions + Master Route) ===
  ...REPUTATION_SCRIPTS,
]

export function getAllStarterScripts() {
  return [...STARTER_SCRIPTS, ...AKIWEK_CATALOG_SCRIPTS]
}

export function resolveStarterScriptRecord(s) {
  const cat = s.category || inferScriptCategory(s.name, s.description)
  const memberOnly = Boolean(s.akiwek_meta?.member_only || /\[(mem|member|upholder|\d+y\s*mem)\]/i.test(s.name || ''))
  if (s.source_format === 'akiwek-cs') {
    const subGroup = s.sub_group || s.saga || s.akiwek_meta?.sub_group || s.akiwek_meta?.saga || inferScriptSubGroup({ ...s, category: cat })
    const akiwekMeta = {
      ...(s.akiwek_meta || {}),
      ...(subGroup ? { saga: subGroup, sub_group: subGroup } : {}),
      member_only: memberOnly,
    }
    return {
      name: s.name,
      category: cat,
      description: s.description || '',
      source_format: 'akiwek-cs',
      raw_content: s.raw_content,
      commands: Array.isArray(s.commands) ? s.commands : [],
      command_count: Number.isInteger(s.command_count) ? s.command_count : 1,
      akiwek_meta: akiwekMeta,
      saga: subGroup,
      sub_group: subGroup,
    }
  }
  const parsed = parseGbot(s.raw_content)
  const subGroup = inferScriptSubGroup({ name: s.name, category: cat, description: s.description })
  const akiwekMeta = {
    ...(subGroup ? { saga: subGroup, sub_group: subGroup } : {}),
    ...(memberOnly ? { member_only: true } : {}),
  }
  return {
    name: s.name,
    category: cat,
    description: s.description || '',
    source_format: parsed.meta.format,
    raw_content: s.raw_content,
    commands: parsed.commands,
    command_count: parsed.commands.length,
    akiwek_meta: akiwekMeta,
    saga: subGroup,
    sub_group: subGroup,
  }
}

const MAP_ACCESS_HINTS = {
  seraphicwardage: 'Butuh menyelesaikan story Seraphic War (#6245).',
  judgement: 'Bagian dari Legion Fealty / Story Underworld.',
  revenant: 'Area farming Legion Fealty 1 (Undead Legion).',
  tercessuinotlim: 'Siapkan Bone Dust / item masuk Tercessuinotlim bila perlu.',
  icestormarena: 'Area farming Ice Wolf (Lv. < 75). Untuk Frost Spirit gunakan icestormunder (Lv. 75+).',
  icestormunder: 'Disarankan Level 75+ untuk farming Frost Spirit.',
  battleunderb: 'Area farming Undead Champion & Spirit Orb.',
}

export function analyzeGbotReport(rawContent) {
  const report = {
    ok: false,
    format: 'unknown',
    command_count: 0,
    unsupported: [],
    broken_jumps: [],
    warnings: [],
    suggestions: [],
    preview: [],
    reason: '',
  }
  const text = rawContent == null ? '' : String(rawContent).trim()
  if (!text) {
    report.reason = 'Isi script kosong.'
    return report
  }

  let rawList = null
  let parsedObj = null
  if (/^[\[{]/.test(text)) {
    try {
      parsedObj = JSON.parse(text)
    } catch (err) {
      report.reason = `JSON tidak valid: ${err.message}`
      report.suggestions.push('Periksa tanda kurung kurawal atau koma berlebih di file JSON.')
      return report
    }
    if (Array.isArray(parsedObj)) {
      report.format = 'simple-json'
      rawList = parsedObj
    } else if (Array.isArray(parsedObj?.Commands?.$values)) {
      report.format = 'grimoire-gbot'
      rawList = parsedObj.Commands.$values
    } else if (Array.isArray(parsedObj?.commands)) {
      report.format = 'simple-json'
      rawList = parsedObj.commands
    } else if (Array.isArray(parsedObj?.Commands)) {
      report.format = 'grimoire-gbot'
      rawList = parsedObj.Commands
    } else {
      report.reason = 'Struktur JSON .gbot tidak dikenali (tidak ada Commands.$values / array commands).'
      return report
    }

    const labels = new Map()
    const jumpRefs = []
    for (let i = 0; i < rawList.length; i += 1) {
      const cmd = rawList[i]
      const stepNum = i + 1
      if (!cmd || typeof cmd !== 'object') {
        report.unsupported.push({ index: stepNum, command: String(cmd), reason: 'Entry bukan objek command.', fix_hint: 'Hapus atau ganti baris rusak.' })
        continue
      }
      const tag = typeof cmd.$type === 'string' ? cmd.$type.split(',')[0] : ''
      const grimoireName = tag.split('.').pop()
      if (tag && (tag.includes('.Statements.') || /^(CmdIndex|CmdPacket|CmdBuy\w*|CmdLoad|CmdSkillSet)$/i.test(grimoireName))) {
        let fix = 'Konversi manual ke command panel (join / kill_for / if_quest / buy_item).'
        if (/CmdPacket/i.test(grimoireName)) fix = 'Ganti paket mentah dengan quest_accept / quest_complete / get_map_item / use_boost.'
        else if (/CmdIndex/i.test(grimoireName)) fix = 'Ganti lompatan index dengan label + goto atau if_item / if_quest.'
        else if (/CmdBuy/i.test(grimoireName)) fix = 'Ganti dengan buy_item (shop_id & nama item).'
        report.unsupported.push({ index: stepNum, command: grimoireName || tag, reason: 'Command Grimoire ini belum didukung langsung.', fix_hint: fix })
      }
      const t = String(cmd.type || '').toLowerCase()
      if (t === 'label') {
        const nm = String(cmd.name || '').trim()
        if (!nm) report.broken_jumps.push({ index: stepNum, type: 'label', target: '', reason: 'Nama label kosong.' })
        else if (labels.has(nm)) report.broken_jumps.push({ index: stepNum, type: 'label', target: nm, reason: `Label duplikat "${nm}" (sudah ada di step #${labels.get(nm)}).` })
        else labels.set(nm, stepNum)
      } else if (t === 'goto' && cmd.target) {
        jumpRefs.push({ index: stepNum, type: 'goto', target: String(cmd.target).trim() })
      } else if (t.startsWith('if_') && cmd.goto) {
        jumpRefs.push({ index: stepNum, type: t, target: String(cmd.goto).trim() })
      }
      if (t === 'buy_item') {
        report.warnings.push({ index: stepNum, type: t, message: `Langkah #${stepNum} membeli "${cmd.item || '?'}" di Shop #${cmd.shop_id || '?'}; jika memakai AC, bot akan jeda meminta persetujuan.` })
      } else if (t === 'join' && cmd.map) {
        const base = String(cmd.map).split('-')[0].toLowerCase()
        if (MAP_ACCESS_HINTS[base]) {
          report.warnings.push({ index: stepNum, type: 'join', message: `Map "${base}": ${MAP_ACCESS_HINTS[base]}` })
        }
      }
    }
    for (const ref of jumpRefs) {
      if (ref.target && !labels.has(ref.target)) {
        report.broken_jumps.push({ index: ref.index, type: ref.type, target: ref.target, reason: `Target label "${ref.target}" tidak ditemukan di script.` })
      }
    }
  } else {
    report.format = 'plain-dsl'
  }

  try {
    const parsed = parseGbot(text)
    report.ok = report.unsupported.length === 0 && report.broken_jumps.length === 0
    report.format = parsed.meta.format
    report.command_count = parsed.commands.length
    report.preview = parsed.commands.slice(0, 30)
  } catch (err) {
    report.ok = false
    report.reason = err.message
  }
  if (!report.ok && !report.reason) {
    report.reason = `Ditemukan ${report.unsupported.length} command belum didukung & ${report.broken_jumps.length} lompatan rusak.`
  }
  if (report.unsupported.length > 0) report.suggestions.push('Perbaiki atau ganti command Grimoire yang ditandai sebelum mengimpor.')
  if (report.broken_jumps.length > 0) report.suggestions.push('Tambahkan label tujuan yang hilang atau perbaiki nama target pada goto/kondisi.')
  return report
}
