import { REPUTATION_SCRIPTS } from './data/reputation-scripts.js'

const CONDITIONS = new Set(['if_item', 'if_qty', 'if_bank', 'if_rep', 'if_faction', 'if_class', 'if_map', 'if_gold'])
const SCOPES = new Set(['available', 'total', 'inv', 'inventory', 'temp', 'bank'])
const OPERATORS = new Set(['>=', '<=', '>', '<', '==', '!=', '='])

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
  const quantity = expr.match(/^(.*?)\s*(>=|<=|==|!=|>|<|=)\s*([0-9]+)$/)
  if (!quantity) throw new Error(`Operator atau jumlah kondisi tidak valid: ${arg}`)
  const [, subject, op, amount] = quantity
  const target = subject.trim()
  if (/[<>=!]/.test(target) || (type === 'if_gold') === Boolean(target)) {
    throw new Error(`Target kondisi tidak valid: ${arg}`)
  }
  const value = Number(amount)
  if (type === 'if_gold') return { ...normalized, op, amount: value }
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
  'Farming',
  'Endgame',
  'Daily',
  'Custom',
]

export function inferScriptCategory(name = '', description = '') {
  const s = `${name} ${description}`.toLowerCase()
  if (s.includes('story') || s.includes('chaos lord') || s.includes('oaklore') || s.includes('drakath')) return 'Story'
  if (s.startsWith('rep ') || s.includes('reputation') || s.includes('rep —')) return 'Reputation'
  if (s.includes('class') || s.includes('shaman') || s.includes('stonecrusher') || s.includes('archpaladin') || s.includes('blaze binder') || s.includes('lord of order') || s.includes('void highlord') || s.includes('legion revenant')) return 'Class'
  if (s.includes('daily') || s.includes('museum') || s.includes('pyromancer')) return 'Daily'
  if (s.includes('legion token') || s.includes('spirit orb') || s.includes('supplies') || s.includes('void aura') || s.includes('nulgath') || s.includes('blod')) return 'Endgame'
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

  // === CLASS ===
  {
    name: 'Class All — Core Solo/Farm/Support Pack (Route)',
    category: 'Class',
    description: 'Rute gabungan unlock/rep: Shaman, StoneCrusher, ArchPaladin, Chaos Slayer, Legion Revenant.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'join', map: 'arcangrove-99999' },
      { type: 'quest_accept', quest_id: '794' },
      { type: 'kill', target: 'Gorillaphant' },
      { type: 'quest_complete', quest_id: '794' },
      { type: 'join', map: 'mythsong-99999' },
      { type: 'kill', target: 'Skeletal Viking' },
      { type: 'join', map: 'brightoak-99999' },
      { type: 'kill', target: 'Grove Spirit' },
      { type: 'join', map: 'temple-99999' },
      { type: 'kill', target: 'Undead Bruiser' },
      { type: 'join', map: 'chaosrealm-99999' },
      { type: 'kill', target: 'Chaos Lord' },
      { type: 'join', map: 'dreadrock-99999' },
      { type: 'quest_accept', quest_id: '4849' },
      { type: 'kill_for', target: 'Fallen Knight', item: 'Soul Fragment', qty: 6 },
      { type: 'quest_complete', quest_id: '4849' },
    ]),
  },
  {
    name: 'Class — Shaman / Evolved Shaman (Arcangrove Rep)',
    category: 'Class',
    description: 'Grind Arcangrove Rep untuk unlock Shaman & Evolved Shaman.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'join', map: 'arcangrove-99999' },
      { type: 'move', cell: 'LeftBack', pad: 'Left' },
      { type: 'label', name: 'REP' },
      { type: 'quest_accept', quest_id: '794' },
      { type: 'quest_accept', quest_id: '795' },
      { type: 'quest_accept', quest_id: '796' },
      { type: 'kill', target: 'Gorillaphant' },
      { type: 'kill', target: 'Seed Spitter' },
      { type: 'quest_complete', quest_id: '794' },
      { type: 'quest_complete', quest_id: '795' },
      { type: 'quest_complete', quest_id: '796' },
      { type: 'delay', ms: 600 },
      { type: 'goto', target: 'REP' },
    ]),
  },
  {
    name: 'Class — StoneCrusher (Arcangrove/Mythsong/Brightoak)',
    category: 'Class',
    description: 'Rute farm 3 rep utama syarat StoneCrusher.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'join', map: 'arcangrove-99999' },
      { type: 'kill', target: 'Gorillaphant' },
      { type: 'join', map: 'mythsong-99999' },
      { type: 'kill', target: 'Banshee' },
      { type: 'join', map: 'brightoak-99999' },
      { type: 'kill', target: 'Aelita Guard' },
      { type: 'delay', ms: 700 },
    ]),
  },
  {
    name: 'Class — Blaze Binder (Pyromancer + DoomWood)',
    category: 'Class',
    description: 'Farm DoomWood Rep & daily token Pyromancer untuk Blaze Binder.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'join', map: 'xancave-99999' },
      { type: 'quest_accept', quest_id: '2209' },
      { type: 'kill', target: 'Shurpu Ring Guardian' },
      { type: 'quest_complete', quest_id: '2209' },
      { type: 'join', map: 'battleunderb-99999' },
      { type: 'kill', target: 'Skeleton Warrior' },
      { type: 'delay', ms: 600 },
    ]),
  },
  {
    name: 'Class — ArchPaladin (Good Rep + Sacred Trials)',
    category: 'Class',
    description: 'Grind Good Rep & monster undead untuk persiapan ArchPaladin.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'join', map: 'castleundead-99999' },
      { type: 'quest_accept', quest_id: '369' },
      { type: 'kill', target: 'Skeletal Viking' },
      { type: 'quest_complete', quest_id: '369' },
      { type: 'join', map: 'temple-99999' },
      { type: 'kill', target: 'Undead Bruiser' },
      { type: 'delay', ms: 700 },
    ]),
  },
  {
    name: 'Class — Chaos Slayer (Chaos Rep)',
    category: 'Class',
    description: 'Grind Chaos Rep di mountdoomskull untuk Chaos Slayer.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'join', map: 'mountdoomskull-99999' },
      { type: 'label', name: 'CHAOS' },
      { type: 'kill', target: 'Chaos Drow' },
      { type: 'kill', target: 'Chaos Knight' },
      { type: 'delay', ms: 600 },
      { type: 'goto', target: 'CHAOS' },
    ]),
  },
  {
    name: 'Class — Legion Revenant (Fealty Prep)',
    category: 'Class',
    description: 'Prep Legion Token & revenant essence di dreadrock/judgement.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'join', map: 'dreadrock-99999' },
      { type: 'quest_accept', quest_id: '4849' },
      { type: 'kill_for', target: 'Fallen Knight', item: 'Soul Fragment', qty: 6 },
      { type: 'get_drop', item: 'Legion Token' },
      { type: 'quest_complete', quest_id: '4849' },
      { type: 'join', map: 'judgement-99999' },
      { type: 'kill', target: 'Ultra Aeacus' },
      { type: 'delay', ms: 800 },
    ]),
  },
  {
    name: 'Class — Void Highlord (Roentgenium Prep)',
    category: 'Class',
    description: 'Loop farming reagent Nulgath dasar (Escherion Helm & Relic of Chaos).',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'join', map: 'escherion-99999' },
      { type: 'quest_accept', quest_id: '2857' },
      { type: 'kill_for', target: 'Escherion', item: 'Escherion Helm', qty: 1 },
      { type: 'get_drop', item: 'Relic of Chaos' },
      { type: 'quest_complete', quest_id: '2857' },
      { type: 'get_drop', item: 'Tainted Gem' },
      { type: 'get_drop', item: 'Dark Crystal Shard' },
      { type: 'get_drop', item: 'Diamond of Nulgath' },
    ]),
  },

  // === FARMING ===
  {
    name: 'IceStorm Arena Gold & EXP Farm',
    category: 'Farming',
    description: 'Loop farming monster di icestormarena untuk level & gold cepat.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'join', map: 'icestormarena-99999' },
      { type: 'move', cell: 'r3c', pad: 'Top' },
      { type: 'label', name: 'FARM' },
      { type: 'skill', index: 4 },
      { type: 'kill', target: 'Frost Spirit' },
      { type: 'skill', index: 2 },
      { type: 'kill', target: 'Ice Wolf' },
      { type: 'delay', ms: 600 },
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

  // === ENDGAME ===
  {
    name: 'Legion Token — Dreadrock',
    category: 'Endgame',
    description: 'Quest loop Undead Champion Recruitment di dreadrock.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'join', map: 'dreadrock-99999' },
      { type: 'move', cell: 'r2', pad: 'Left' },
      { type: 'quest_accept', quest_id: '4849' },
      { type: 'kill_for', target: 'Fallen Knight', item: 'Soul Fragment', qty: 6 },
      { type: 'get_drop', item: 'Legion Token' },
      { type: 'quest_complete', quest_id: '4849' },
      { type: 'delay', ms: 800 },
    ]),
  },
  {
    name: 'Supplies to Spin the Wheel',
    category: 'Endgame',
    description: 'Farm Escherion Helm dan turn-in Supplies di yulgar.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'join', map: 'escherion-99999' },
      { type: 'quest_accept', quest_id: '2857' },
      { type: 'kill_for', target: 'Escherion', item: 'Escherion Helm', qty: 1 },
      { type: 'get_drop', item: 'Relic of Chaos' },
      { type: 'quest_complete', quest_id: '2857' },
      { type: 'get_drop', item: 'Tainted Gem' },
      { type: 'get_drop', item: 'Dark Crystal Shard' },
    ]),
  },
  {
    name: 'Spirit Orb — BattleUnderB',
    category: 'Endgame',
    description: 'Grind Undead Energy dan Bone Dust buat BLoD.',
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
            { $type: 'Grimoire.Botting.Commands.Combat.CmdKillFor, Grimoire', Monster: '*', ItemName: 'Bone Dust', Quantity: 25 },
            { $type: 'Grimoire.Botting.Commands.Item.CmdGetDrop, Grimoire', ItemName: 'Undead Essence' },
            { $type: 'Grimoire.Botting.Commands.Quest.CmdCompleteQuest, Grimoire', Quest: { QuestID: 2082 } },
          ],
        },
      },
      null,
      2,
    ),
  },
  {
    name: 'Void Aura — Commanding Shadow Essences',
    category: 'Endgame',
    description: 'Prep essence Void Aura untuk NSOD.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'join', map: 'shadowrealmpast-99999' },
      { type: 'kill', target: 'Shadow Lord' },
      { type: 'get_drop', item: 'Void Aura' },
      { type: 'delay', ms: 700 },
    ]),
  },

  // === DAILY ===
  {
    name: 'Blade of Awe Rep — Museum',
    category: 'Daily',
    description: 'Farming rep Blade of Awe dan Rune Found harian.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'join', map: 'museum-99999' },
      { type: 'quest_accept', quest_id: '2937' },
      { type: 'join', map: 'tibicenas-99999' },
      { type: 'kill', target: 'Tibicenas' },
      { type: 'get_drop', item: 'Runes Found!' },
      { type: 'quest_complete', quest_id: '2937' },
    ]),
  },
  {
    name: 'Daily — Pyromancer Shurpu Token',
    category: 'Daily',
    description: 'Quest harian token Pyromancer di xancave.',
    source_format: 'simple-json',
    raw_content: makeSimple([
      { type: 'join', map: 'xancave-99999' },
      { type: 'quest_accept', quest_id: '2209' },
      { type: 'kill', target: 'Shurpu Ring Guardian' },
      { type: 'quest_complete', quest_id: '2209' },
    ]),
  },

  // === REPUTATION (41 Factions + Master Route) ===
  ...REPUTATION_SCRIPTS,
]
