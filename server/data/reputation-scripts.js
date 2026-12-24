function makeSimple(steps) {
  return JSON.stringify(steps, null, 2)
}

const FACTION_ROUTES = [
  { faction: 'Alchemy', map: 'alchemy-99999', mob: 'Runic Slime', cell: 'Enter', pad: 'Spawn', note: 'Alchemy lab & reagent grind.' },
  { faction: 'Arcangrove', map: 'arcangrove-99999', mob: 'Gorillaphant', cell: 'LeftBack', pad: 'Left', questId: '794', note: 'Syarat Shaman / StoneCrusher.' },
  { faction: 'BaconCat', map: 'baconcat-99999', mob: 'BaconCat Bandit', cell: 'Enter', pad: 'Spawn', note: 'BaconCat Island rep grind.' },
  { faction: 'Blacksmithing', map: 'forge-99999', mob: 'Fire Imp', cell: 'Enter', pad: 'Spawn', note: 'Persiapan forging & enhancement.' },
  { faction: 'Blade of Awe', map: 'museum-99999', mob: 'Tibicenas', cell: 'Enter', pad: 'Spawn', questId: '2937', note: 'Awe enhancement & Blade of Awe.', altMap: 'tibicenas-99999' },
  { faction: 'Brethrens', map: 'pirates-99999', mob: 'Shark Bait', cell: 'Enter', pad: 'Spawn', note: 'Pirate / Brethrens rep grind.' },
  { faction: 'Brightoak', map: 'brightoak-99999', mob: 'Grove Spirit', cell: 'Enter', pad: 'Spawn', note: 'Syarat StoneCrusher (Brightoak Rank 10).' },
  { faction: 'Chaos', map: 'mountdoomskull-99999', mob: 'Chaos Drow', cell: 'Enter', pad: 'Spawn', note: 'Syarat Chaos Slayer.' },
  { faction: 'Chaos Militia', map: 'citadel-99999', mob: 'Inquisitor Guard', cell: 'Enter', pad: 'Spawn', note: 'Chaos Militia rep di Citadel.' },
  { faction: 'ChronoSpan', map: 'chronospan-99999', mob: 'ChronoSpan Mage', cell: 'Enter', pad: 'Spawn', note: 'Syarat Thief of Hours / ChronoSpan.' },
  { faction: 'Crag & Bamboozle', map: 'tercessuinotlim-99999', mob: 'Dark Makai', cell: 'Enter', pad: 'Spawn', note: 'Rep pet Nulgath (Crag & Bamboozle).' },
  { faction: 'Death Pit Arena', map: 'deathpit-99999', mob: 'General Chud', cell: 'Enter', pad: 'Spawn', note: 'Death Pit Arena rep grind.' },
  { faction: 'Death Pit Brawl', map: 'deathpitbrawl-99999', mob: 'Brawl Fighter', cell: 'Enter', pad: 'Spawn', note: 'Death Pit Brawl rep grind.' },
  { faction: 'DoomWood', map: 'battleunderb-99999', mob: 'Skeleton Warrior', cell: 'Enter', pad: 'Spawn', note: 'Syarat Necromancer & Blaze Binder.' },
  { faction: 'Dreadfire', map: 'dreadfire-99999', mob: 'Dreadfire Golem', cell: 'Enter', pad: 'Spawn', note: 'Dreadfire Castle rep.' },
  { faction: 'Dreadrock', map: 'dreadrock-99999', mob: 'Fallen Knight', cell: 'r2', pad: 'Left', questId: '4849', note: 'Dreadrock rep & Legion Token.' },
  { faction: 'Druid Grove', map: 'druidgrove-99999', mob: 'Druid Guardian', cell: 'Enter', pad: 'Spawn', note: 'Druid Grove rep route.' },
  { faction: 'Dwarfhold', map: 'dwarfhold-99999', mob: 'Chaotic Drow', cell: 'Enter', pad: 'Spawn', note: 'Dwarfhold rep & Vath storyline.' },
  { faction: 'Elemental Master', map: 'elemental-99999', mob: 'Mana Golem', cell: 'Enter', pad: 'Spawn', note: 'Elemental Master rep.' },
  { faction: 'Embersea', map: 'embersea-99999', mob: 'Firestorm Scout', cell: 'Enter', pad: 'Spawn', note: 'Embersea rep (Pyromancer/Blaze Binder area).' },
  { faction: 'Eternal', map: 'fourdpyramid-99999', mob: 'Eternal Warrior', cell: 'Enter', pad: 'Spawn', note: 'Syarat Eternal Inversionist.' },
  { faction: 'EtherStorm', map: 'etherwarevil-99999', mob: 'Etherstorm Elemental', cell: 'Enter', pad: 'Spawn', note: 'EtherStorm rep grind.' },
  { faction: 'Evil', map: 'castleundead-99999', mob: 'Skeletal Viking', cell: 'Enter', pad: 'Spawn', questId: '364', note: 'Evil faction rep di castleundead.' },
  { faction: 'Fishing', map: 'fishing-99999', mob: 'Water Elemental', cell: 'Enter', pad: 'Spawn', note: 'Fishing rep area route.' },
  { faction: 'Glacera', map: 'glacera-99999', mob: 'Frost Scythe', cell: 'Enter', pad: 'Spawn', note: 'Glacera rep (Glacial Berserker prereq).' },
  { faction: 'Good', map: 'castleundead-99999', mob: 'Skeletal Viking', cell: 'Enter', pad: 'Spawn', questId: '369', note: 'Good faction rep (syarat ArchPaladin).' },
  { faction: 'Hollowborn', map: 'hollowdeep-99999', mob: 'Hollowborn Knight', cell: 'Enter', pad: 'Spawn', note: 'Hollowborn rep di hollowdeep.' },
  { faction: 'Horc', map: 'bloodtuskwar-99999', mob: 'Chaos Troll', cell: 'Enter', pad: 'Spawn', note: 'Syarat Horc Evader.' },
  { faction: 'Infernal Army', map: 'infernalarena-99999', mob: 'Infernal Soldier', cell: 'Enter', pad: 'Spawn', note: 'Infernal Army rep.' },
  { faction: 'Lycan', map: 'lycan-99999', mob: 'Sanguine', cell: 'Enter', pad: 'Spawn', note: 'Syarat Lycan class.' },
  { faction: 'Monster Hunter', map: 'hunt-99999', mob: 'Wild Stalker', cell: 'Enter', pad: 'Spawn', note: 'Monster Hunter rep.' },
  { faction: 'Mythsong', map: 'mythsong-99999', mob: 'Banshee', cell: 'Enter', pad: 'Spawn', note: 'Syarat StoneCrusher (Mythsong Rank 10).' },
  { faction: 'Necro Crypt', map: 'necrocrypt-99999', mob: 'Crypt Guardian', cell: 'Enter', pad: 'Spawn', note: 'Necro Crypt rep grind.' },
  { faction: 'Northpointe', map: 'northpointe-99999', mob: 'Northpointe Soldier', cell: 'Enter', pad: 'Spawn', note: 'Northpointe rep grind.' },
  { faction: 'Pet Tamer', map: 'petrealm-99999', mob: 'Tamed Beast', cell: 'Enter', pad: 'Spawn', note: 'Pet Tamer rep grind.' },
  { faction: 'Ravenloss', map: 'ravenloss-99999', mob: 'Chaos Weaver', cell: 'Enter', pad: 'Spawn', note: 'Syarat Arachnomancer.' },
  { faction: 'Sandsea', map: 'sandsea-99999', mob: 'Desert Golem', cell: 'Enter', pad: 'Spawn', note: 'Syarat Master Ranger.' },
  { faction: 'Skyguard', map: 'skyguard-99999', mob: 'Skyguard Pirate', cell: 'Enter', pad: 'Spawn', note: 'Skyguard rep grind.' },
  { faction: 'Somnia', map: 'somnia-99999', mob: 'Nightmare Stalker', cell: 'Enter', pad: 'Spawn', note: 'Somnia rep grind.' },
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
        steps.push({ type: 'kill', target: f.mob })
        if (f.questId) steps.push({ type: 'quest_complete', quest_id: f.questId })
        return steps
      }),
    ),
  },
  ...FACTION_ROUTES.map((f) => {
    const steps = [
      { type: 'join', map: f.map },
      { type: 'move', cell: f.cell, pad: f.pad },
      { type: 'label', name: 'REP' },
    ]
    if (f.questId) steps.push({ type: 'quest_accept', quest_id: f.questId })
    if (f.altMap) steps.push({ type: 'join', map: f.altMap })
    steps.push({ type: 'kill', target: f.mob })
    steps.push({ type: 'skill', index: 2 })
    steps.push({ type: 'skill', index: 3 })
    steps.push({ type: 'skill', index: 4 })
    if (f.questId) steps.push({ type: 'quest_complete', quest_id: f.questId })
    steps.push({ type: 'delay', ms: 700 })
    steps.push({ type: 'goto', target: 'REP' })

    return {
      name: `Rep — ${f.faction}`,
      category: 'Reputation',
      description: f.note,
      source_format: 'simple-json',
      raw_content: makeSimple(steps),
    }
  }),
]
