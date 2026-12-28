function makeSimple(steps) {
  return JSON.stringify(steps, null, 2)
}

const FACTION_ROUTES = [
  { faction: 'Alchemy', map: 'alchemy-99999', mob: 'Runic Slime', cell: 'Enter', pad: 'Spawn', note: 'Alchemy lab & reagent grind.' },
  {
    faction: 'Arcangrove',
    map: 'arcangrove-99999',
    cell: 'LeftBack',
    pad: 'Left',
    note: 'Multi-quest Arcangrove 794-801 (syarat Shaman / StoneCrusher).',
    customSteps: [
      { type: 'if_rep', faction: 'Arcangrove', rank: 10, goto: 'DONE', label: 'Arcangrove Rank 10?' },
      { type: 'join', map: 'arcangrove-99999', cell: 'LeftBack', pad: 'Left' },
      { type: 'label', name: 'REP' },
      { type: 'if_rep', faction: 'Arcangrove', rank: 10, goto: 'DONE' },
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
      { type: 'delay', ms: 500 },
      { type: 'goto', target: 'REP' },
      { type: 'label', name: 'DONE' },
    ],
  },
  { faction: 'BaconCat', map: 'baconcat-99999', mob: 'BaconCat Bandit', cell: 'Enter', pad: 'Spawn', note: 'BaconCat Island rep grind.' },
  { faction: 'Blacksmithing', map: 'forge-99999', mob: 'Fire Imp', cell: 'Enter', pad: 'Spawn', note: 'Persiapan forging & enhancement.' },
  { faction: 'Blade of Awe', map: 'castleundead-99999', mob: 'Skeletal Viking', cell: 'Enter', pad: 'Left', questId: '2935', note: 'Blade of Awe rep via Find the Hilt (#2935).' },
  { faction: 'Brethrens', map: 'pirates-99999', mob: 'Shark Bait', cell: 'Enter', pad: 'Spawn', note: 'Pirate / Brethrens rep grind.' },
  {
    faction: 'Brightoak',
    map: 'brightoak-99999',
    mob: '*',
    cell: 'Enter',
    pad: 'Spawn',
    questId: '4472',
    reqItem: 'Disciplined Guardian',
    reqQty: 7,
    note: 'Brightoak #4472 Some Disassembly Required (syarat StoneCrusher Rank 10).',
  },
  { faction: 'Chaos', map: 'mountdoomskull-99999', mob: 'Chaos Drow', cell: 'Enter', pad: 'Spawn', note: 'Syarat Chaos Slayer.' },
  { faction: 'Chaos Militia', map: 'citadel-99999', mob: 'Inquisitor Guard', cell: 'Enter', pad: 'Spawn', note: 'Chaos Militia rep di Citadel.' },
  { faction: 'ChronoSpan', map: 'chronospan-99999', mob: 'ChronoSpan Mage', cell: 'Enter', pad: 'Spawn', note: 'Syarat Thief of Hours / ChronoSpan.' },
  { faction: 'Crag & Bamboozle', map: 'tercessuinotlim-99999', mob: 'Dark Makai', cell: 'Enter', pad: 'Spawn', note: 'Rep pet Nulgath (Crag & Bamboozle).' },
  { faction: 'Death Pit Arena', map: 'deathpit-99999', mob: 'General Chud', cell: 'Enter', pad: 'Spawn', note: 'Death Pit Arena rep grind.' },
  { faction: 'Death Pit Brawl', map: 'deathpitbrawl-99999', mob: 'Brawl Fighter', cell: 'Enter', pad: 'Spawn', note: 'Death Pit Brawl rep grind.' },
  {
    faction: 'DoomWood',
    map: 'battleunderb-99999',
    cell: 'Enter',
    pad: 'Spawn',
    note: 'DoomWood Rep (#2082 Undead Essence + #2083 Bone Dust).',
    customSteps: [
      { type: 'if_rep', faction: 'DoomWood', rank: 10, goto: 'DONE' },
      { type: 'join', map: 'battleunderb-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'label', name: 'REP' },
      { type: 'if_rep', faction: 'DoomWood', rank: 10, goto: 'DONE' },
      { type: 'quest_accept', quest_id: '2082' },
      { type: 'quest_accept', quest_id: '2083' },
      { type: 'kill_for', target: 'Skeleton Warrior', item: 'Undead Essence', qty: 25, scope: 'available' },
      { type: 'kill_for', target: 'Skeleton Warrior', item: 'Bone Dust', qty: 40, scope: 'available' },
      { type: 'quest_complete', quest_id: '2082' },
      { type: 'quest_complete', quest_id: '2083' },
      { type: 'goto', target: 'REP' },
      { type: 'label', name: 'DONE' },
    ],
  },
  { faction: 'Dreadfire', map: 'dreadfire-99999', mob: 'Dreadfire Golem', cell: 'Enter', pad: 'Spawn', note: 'Dreadfire Castle rep.' },
  {
    faction: 'Dreadrock',
    map: 'dreadrock-99999',
    mob: '*',
    cell: 'r3',
    pad: 'Bottom',
    questId: '4849',
    reqItem: 'Dreadrock Enemy Recruited',
    reqQty: 6,
    note: 'Dreadrock rep & Legion Token (#4849).',
  },
  { faction: 'Druid Grove', map: 'druidgrove-99999', mob: 'Druid Guardian', cell: 'Enter', pad: 'Spawn', note: 'Druid Grove rep route.' },
  { faction: 'Dwarfhold', map: 'dwarfhold-99999', mob: 'Chaotic Drow', cell: 'Enter', pad: 'Spawn', note: 'Dwarfhold rep & Vath storyline.' },
  { faction: 'Elemental Master', map: 'elemental-99999', mob: 'Mana Golem', cell: 'Enter', pad: 'Spawn', note: 'Elemental Master rep.' },
  { faction: 'Embersea', map: 'embersea-99999', mob: 'Firestorm Scout', cell: 'Enter', pad: 'Spawn', note: 'Embersea rep (Pyromancer/Blaze Binder area).' },
  { faction: 'Eternal', map: 'fourdpyramid-99999', mob: 'Eternal Warrior', cell: 'Enter', pad: 'Spawn', note: 'Syarat Eternal Inversionist.' },
  { faction: 'EtherStorm', map: 'etherwarevil-99999', mob: 'Etherstorm Elemental', cell: 'Enter', pad: 'Spawn', note: 'EtherStorm rep grind.' },
  {
    faction: 'Evil',
    map: 'castleundead-99999',
    cell: 'Enter',
    pad: 'Spawn',
    note: 'Evil Rep Rank 10 (#364 swordhavenbridge < Rank 4, #367 castleundead >= Rank 4).',
    customSteps: [
      { type: 'if_rep', faction: 'Evil', rank: 10, goto: 'DONE' },
      { type: 'label', name: 'LOW' },
      { type: 'if_rep', faction: 'Evil', rank: 4, goto: 'HIGH' },
      { type: 'join', map: 'swordhavenbridge-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'quest_accept', quest_id: '364' },
      { type: 'kill_for', target: 'Slime', item: 'Youthanize', qty: 1, scope: 'temp' },
      { type: 'quest_complete', quest_id: '364' },
      { type: 'goto', target: 'LOW' },
      { type: 'label', name: 'HIGH' },
      { type: 'if_rep', faction: 'Evil', rank: 10, goto: 'DONE' },
      { type: 'join', map: 'castleundead-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'quest_accept', quest_id: '367' },
      { type: 'kill_for', target: '*', item: 'Replacement Tibia', qty: 6, scope: 'temp' },
      { type: 'kill_for', target: '*', item: 'Phalanges', qty: 3, scope: 'temp' },
      { type: 'quest_complete', quest_id: '367' },
      { type: 'goto', target: 'HIGH' },
      { type: 'label', name: 'DONE' },
    ],
  },
  { faction: 'Fishing', map: 'fishing-99999', mob: 'Water Elemental', cell: 'Enter', pad: 'Spawn', note: 'Fishing rep area route.' },
  { faction: 'Glacera', map: 'glacera-99999', mob: 'Frost Scythe', cell: 'Enter', pad: 'Spawn', note: 'Glacera rep (Glacial Berserker prereq).' },
  { faction: 'Good', map: 'castleundead-99999', mob: 'Skeletal Viking', cell: 'Enter', pad: 'Spawn', questId: '369', note: 'Good faction rep (syarat ArchPaladin).' },
  { faction: 'Hollowborn', map: 'hollowdeep-99999', mob: 'Hollowborn Knight', cell: 'Enter', pad: 'Spawn', note: 'Hollowborn rep di hollowdeep.' },
  { faction: 'Horc', map: 'bloodtuskwar-99999', mob: 'Chaos Troll', cell: 'Enter', pad: 'Spawn', note: 'Syarat Horc Evader.' },
  { faction: 'Infernal Army', map: 'infernalarena-99999', mob: 'Infernal Soldier', cell: 'Enter', pad: 'Spawn', note: 'Infernal Army rep.' },
  { faction: 'Lycan', map: 'lycan-99999', mob: 'Sanguine', cell: 'Enter', pad: 'Spawn', note: 'Syarat Lycan class.' },
  { faction: 'Monster Hunter', map: 'hunt-99999', mob: 'Wild Stalker', cell: 'Enter', pad: 'Spawn', note: 'Monster Hunter rep.' },
  {
    faction: 'Mythsong',
    map: 'beehive-99999',
    mob: '*',
    cell: 'Enter',
    pad: 'Spawn',
    questId: '4829',
    reqItem: 'Honey Gathered',
    reqQty: 10,
    note: 'Mythsong Rep cepat via Beehive #4829 Sugar, Sugar (syarat StoneCrusher Rank 10).',
  },
  { faction: 'Necro Crypt', map: 'necrocrypt-99999', mob: 'Crypt Guardian', cell: 'Enter', pad: 'Spawn', note: 'Necro Crypt rep grind.' },
  { faction: 'Northpointe', map: 'northpointe-99999', mob: 'Northpointe Soldier', cell: 'Enter', pad: 'Spawn', note: 'Northpointe rep grind.' },
  { faction: 'Pet Tamer', map: 'petrealm-99999', mob: 'Tamed Beast', cell: 'Enter', pad: 'Spawn', note: 'Pet Tamer rep grind.' },
  { faction: 'Ravenloss', map: 'ravenloss-99999', mob: 'Chaos Weaver', cell: 'Enter', pad: 'Spawn', note: 'Syarat Arachnomancer.' },
  {
    faction: 'Sandsea',
    map: 'sandsea-99999',
    cell: 'Enter',
    pad: 'Up',
    note: 'Sandsea Rep multi-quest (#916, #919, #922) — ported dari Akino SandseaRep.gbot.',
    customSteps: [
      { type: 'if_rep', faction: 'Sandsea', rank: 10, goto: 'DONE' },
      { type: 'join', map: 'sandsea-99999', cell: 'Enter', pad: 'Up' },
      { type: 'label', name: 'REP' },
      { type: 'if_rep', faction: 'Sandsea', rank: 10, goto: 'DONE' },
      { type: 'quest_accept', quest_id: '916' },
      { type: 'quest_accept', quest_id: '919' },
      { type: 'quest_accept', quest_id: '922' },
      { type: 'kill_for', target: 'Bupers Camel', item: 'Bupers Camel Document', qty: 10, scope: 'temp' },
      { type: 'kill_for', target: 'Bupers Camel', item: 'Barrel of Desert Water', qty: 10, scope: 'temp' },
      { type: 'kill_for', target: 'Bupers Camel', item: 'Flexible Camel Spit', qty: 7, scope: 'temp' },
      { type: 'quest_complete', quest_id: '916' },
      { type: 'quest_complete', quest_id: '919' },
      { type: 'quest_complete', quest_id: '922' },
      { type: 'delay', ms: 400 },
      { type: 'goto', target: 'REP' },
      { type: 'label', name: 'DONE' },
    ],
  },
  { faction: 'Skyguard', map: 'skyguard-99999', mob: 'Skyguard Pirate', cell: 'Enter', pad: 'Spawn', note: 'Skyguard rep grind.' },
  {
    faction: 'Somnia',
    map: 'somnia-99999',
    cell: 'Enter',
    pad: 'Spawn',
    note: 'Somnia Rep (#7656 Infestation -> #7657 Orpheum Elemental) — ported dari Akino Somnia_Rep.gbot.',
    customSteps: [
      { type: 'if_rep', faction: 'Somnia', rank: 10, goto: 'DONE' },
      { type: 'join', map: 'somnia-99999', cell: 'Enter', pad: 'Spawn' },
      { type: 'if_quest', quest_id: '7656', slot: 366, value: 1, goto: 'LOOP_7657', label: 'Quest #7656 selesai?' },
      { type: 'quest_accept', quest_id: '7656' },
      { type: 'move', cell: 'r3', pad: 'Left' },
      { type: 'kill_for', target: '*', item: 'Dream Fairy Slain', qty: 5, scope: 'temp' },
      { type: 'kill_for', target: '*', item: 'Dream Larva Slain', qty: 5, scope: 'temp' },
      { type: 'quest_complete', quest_id: '7656' },
      { type: 'label', name: 'LOOP_7657' },
      { type: 'if_rep', faction: 'Somnia', rank: 10, goto: 'DONE' },
      { type: 'quest_accept', quest_id: '7657' },
      { type: 'move', cell: 'r8', pad: 'Left' },
      { type: 'kill_for', target: '*', item: 'Dreamstone Sample', qty: 1, scope: 'temp' },
      { type: 'quest_complete', quest_id: '7657' },
      { type: 'delay', ms: 400 },
      { type: 'goto', target: 'LOOP_7657' },
      { type: 'label', name: 'DONE' },
    ],
  },
  { faction: 'SpellCrafting', map: 'spellcraft-99999', mob: 'Arcane Elemental', cell: 'Enter', pad: 'Spawn', note: 'SpellCrafting rep area.' },
  { faction: 'Troll', map: 'bloodtuskwar-99999', mob: 'Chaos Horc', cell: 'Enter', pad: 'Spawn', note: 'Syarat Troll Spellsmith.' },
]

export const REPUTATION_SCRIPTS = [
  {
    name: 'Rep All — 41 Factions Route',
    category: 'Reputation',
    description: 'Rute berurutan untuk farm semua 41 faction reputation (edit quest ID di /scripts sesuai kebutuhan).',
    source_format: 'simple-json',
    raw_content: makeSimple(
      FACTION_ROUTES.flatMap((f) => {
        const steps = [{ type: 'join', map: f.map }]
        if (f.questId) steps.push({ type: 'quest_accept', quest_id: f.questId })
        if (f.reqItem) steps.push({ type: 'kill_for', target: f.mob || '*', item: f.reqItem, qty: f.reqQty || 1, scope: 'temp' })
        else steps.push({ type: 'kill', target: f.mob || '*' })
        if (f.questId) steps.push({ type: 'quest_complete', quest_id: f.questId })
        return steps
      }),
    ),
  },
  ...FACTION_ROUTES.map((f) => {
    let steps = f.customSteps
    if (!steps) {
      steps = [
        { type: 'if_rep', faction: f.faction, rank: 10, goto: 'DONE' },
        { type: 'join', map: f.map, cell: f.cell, pad: f.pad },
        { type: 'label', name: 'REP' },
        { type: 'if_rep', faction: f.faction, rank: 10, goto: 'DONE' },
      ]
      if (f.questId) steps.push({ type: 'quest_accept', quest_id: f.questId })
      if (f.reqItem) {
        steps.push({ type: 'kill_for', target: f.mob || '*', item: f.reqItem, qty: f.reqQty || 1, scope: 'temp' })
      } else {
        steps.push({ type: 'kill', target: f.mob || '*' })
        steps.push({ type: 'skill', index: 2 })
        steps.push({ type: 'skill', index: 3 })
        steps.push({ type: 'skill', index: 4 })
      }
      if (f.questId) steps.push({ type: 'quest_complete', quest_id: f.questId })
      steps.push({ type: 'delay', ms: 600 })
      steps.push({ type: 'goto', target: 'REP' })
      steps.push({ type: 'label', name: 'DONE' })
    }

    return {
      name: `Rep — ${f.faction}`,
      category: 'Reputation',
      description: f.note,
      source_format: 'simple-json',
      raw_content: makeSimple(steps),
    }
  }),
]
