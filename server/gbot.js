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
      // Allow plain line-based mini-scripts: "join icestormarena-1e99", "kill *", "quest 2857"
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
    if (verb === 'join') return { id: idx + 1, type: 'join', map: arg || 'battleon-1e99', label: `Join ${arg || 'battleon-1e99'}` }
    if (verb === 'kill') return { id: idx + 1, type: 'kill', target: arg || '*', label: `Kill ${arg || '*'}` }
    if (verb === 'accept' || verb === 'quest') return { id: idx + 1, type: 'quest_accept', quest_id: arg || '0', label: `Accept quest ${arg}` }
    if (verb === 'complete' || verb === 'turnin') return { id: idx + 1, type: 'quest_complete', quest_id: arg || '0', label: `Complete quest ${arg}` }
    if (verb === 'drop' || verb === 'pickup') return { id: idx + 1, type: 'get_drop', item: arg || '*', label: `Pickup ${arg}` }
    if (verb === 'delay' || verb === 'wait') return { id: idx + 1, type: 'delay', ms: Number(arg) || 1000, label: `Delay ${Number(arg) || 1000}ms` }
    if (verb === 'skill') return { id: idx + 1, type: 'skill', index: Number(arg) || 1, label: `Use skill ${Number(arg) || 1}` }
    if (verb === 'label') return { id: idx + 1, type: 'label', name: arg || `L${idx}`, label: `Label ${arg}` }
    if (verb === 'goto') return { id: idx + 1, type: 'goto', target: arg, label: `Goto ${arg}` }
    return { id: idx + 1, type: 'custom', raw: line, label: line }
  })

  if (commands.length === 0) throw new Error('Script tidak memiliki baris perintah.')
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
    const map = String(cmd.Map || cmd.map || 'battleon-1e99')
    return { id: idx + 1, type: 'join', map, cell: cmd.Cell || cmd.cell || 'Enter', pad: cmd.Pad || cmd.pad || 'Spawn', label: `Join ${map}` }
  }
  if (lower.includes('cmdkillfor') || lower === 'kill_for') {
    const target = String(cmd.Monster || cmd.target || '*')
    const item = String(cmd.ItemName || cmd.item || 'Drop')
    const qty = Number(cmd.Quantity || cmd.qty || 1)
    return { id: idx + 1, type: 'kill_for', target, item, qty, label: `Farm ${item} (${qty}x) dari ${target}` }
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
    return { id: idx + 1, type: 'get_drop', item, label: `Pickup ${item}` }
  }
  if (lower.includes('skill') || lower === 'skill') {
    const index = Number(cmd.Index || cmd.index || 1)
    return { id: idx + 1, type: 'skill', index, label: `Cast Skill #${index}` }
  }
  if (lower.includes('delay') || lower === 'delay') {
    const ms = Number(cmd.Delay || cmd.ms || 1000)
    return { id: idx + 1, type: 'delay', ms, label: `Wait ${ms}ms` }
  }
  if (lower.includes('gotolabel') || lower === 'goto') {
    const target = String(cmd.Label || cmd.target || '')
    return { id: idx + 1, type: 'goto', target, label: `Goto [${target}]` }
  }
  if (lower.includes('label') || lower === 'label') {
    const name = String(cmd.Name || cmd.name || `step-${idx + 1}`)
    return { id: idx + 1, type: 'label', name, label: `Label [${name}]` }
  }
  if (lower.includes('movetocell') || lower === 'move') {
    const cell = String(cmd.Cell || cmd.cell || 'Enter')
    const pad = String(cmd.Pad || cmd.pad || 'Spawn')
    return { id: idx + 1, type: 'move', cell, pad, label: `Move ${cell} (${pad})` }
  }

  return {
    id: idx + 1,
    type: 'custom',
    label: String(cmd.label || cmd.Text || typeTag.split(',')[0].split('.').pop()),
    raw: cmd,
  }
}

export const STARTER_SCRIPTS = [
  {
    name: 'IceStorm Arena Gold & EXP Farm',
    description: 'Loop farming monster di icestormarena untuk level & gold cepat.',
    source_format: 'simple-json',
    raw_content: JSON.stringify(
      [
        { type: 'join', map: 'icestormarena-1e99' },
        { type: 'move', cell: 'r3c', pad: 'Top' },
        { type: 'label', name: 'FARM' },
        { type: 'skill', index: 4 },
        { type: 'kill', target: 'Frost Spirit' },
        { type: 'skill', index: 2 },
        { type: 'kill', target: 'Ice Wolf' },
        { type: 'delay', ms: 600 },
        { type: 'goto', target: 'FARM' },
      ],
      null,
      2,
    ),
  },
  {
    name: 'Legion Token — Dreadrock',
    description: 'Quest loop Undead Champion Recruitment di dreadrock.',
    source_format: 'simple-json',
    raw_content: JSON.stringify(
      [
        { type: 'join', map: 'dreadrock-1e99' },
        { type: 'move', cell: 'r2', pad: 'Left' },
        { type: 'quest_accept', quest_id: '4849' },
        { type: 'kill_for', target: 'Fallen Knight', item: 'Soul Fragment', qty: 6 },
        { type: 'get_drop', item: 'Legion Token' },
        { type: 'quest_complete', quest_id: '4849' },
        { type: 'delay', ms: 800 },
      ],
      null,
      2,
    ),
  },
  {
    name: 'Supplies to Spin the Wheel',
    description: 'Farm Escherion Helm dan turn-in Supplies di yulgar.',
    source_format: 'simple-json',
    raw_content: JSON.stringify(
      [
        { type: 'join', map: 'escherion-1e99' },
        { type: 'quest_accept', quest_id: '2857' },
        { type: 'kill_for', target: 'Escherion', item: 'Escherion Helm', qty: 1 },
        { type: 'get_drop', item: 'Relic of Chaos' },
        { type: 'quest_complete', quest_id: '2857' },
        { type: 'get_drop', item: 'Tainted Gem' },
        { type: 'get_drop', item: 'Dark Crystal Shard' },
      ],
      null,
      2,
    ),
  },
  {
    name: 'Blade of Awe Rep — Museum',
    description: 'Farming rep Blade of Awe dan Rune Found harian.',
    source_format: 'simple-json',
    raw_content: JSON.stringify(
      [
        { type: 'join', map: 'museum-1e99' },
        { type: 'quest_accept', quest_id: '2937' },
        { type: 'join', map: 'tibicenas-1e99' },
        { type: 'kill', target: 'Tibicenas' },
        { type: 'get_drop', item: 'Runes Found!' },
        { type: 'quest_complete', quest_id: '2937' },
      ],
      null,
      2,
    ),
  },
  {
    name: 'Spirit Orb — BattleUnderB',
    description: 'Grind Undead Energy dan Bone Dust buat BLoD.',
    source_format: 'grimoire-gbot',
    raw_content: JSON.stringify(
      {
        $type: 'Grimoire.Botting.Configuration, Grimoire',
        Author: 'operator',
        Description: 'Loop BattleUnderB untuk Spirit Orb',
        Commands: {
          $values: [
            { $type: 'Grimoire.Botting.Commands.Map.CmdJoin, Grimoire', Map: 'battleunderb-1e99', Cell: 'Enter', Pad: 'Spawn' },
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
]
