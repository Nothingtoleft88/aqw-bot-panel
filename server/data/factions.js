export const FACTIONS = [
  'Alchemy',
  'Arcangrove',
  'BaconCat',
  'Blacksmithing',
  'Blade of Awe',
  'Brethrens',
  'Brightoak',
  'Chaos',
  'Chaos Militia',
  'ChronoSpan',
  'Crag & Bamboozle',
  'Death Pit Arena',
  'Death Pit Brawl',
  'DoomWood',
  'Dreadfire',
  'Dreadrock',
  'Druid Grove',
  'Dwarfhold',
  'Elemental Master',
  'Embersea',
  'Eternal',
  'EtherStorm',
  'Evil',
  'Fishing',
  'Glacera',
  'Good',
  'Hollowborn',
  'Horc',
  'Infernal Army',
  'Lycan',
  'Monster Hunter',
  'Mythsong',
  'Necro Crypt',
  'Northpointe',
  'Pet Tamer',
  'Ravenloss',
  'Sandsea',
  'Skyguard',
  'Somnia',
  'SpellCrafting',
  'Troll',
]

export function buildInitialReputation() {
  const rankTable = [0, 900, 3600, 10000, 22500, 44100, 78400, 129600, 202500, 302500]
  return FACTIONS.map((name, idx) => {
    const isMax = ['Good', 'Evil', 'Blade of Awe', 'Chaos', 'Arcangrove', 'DoomWood'].includes(name)
    const rank = isMax ? 10 : (idx % 9) + 1
    const baseXp = rankTable[rank - 1] || 0
    const nextXp = rank >= 10 ? 302500 : rankTable[rank]
    const totalXp = isMax ? 302500 : baseXp + Math.floor(((idx * 1373) % (nextXp - baseXp || 1)) * 0.85)
    return {
      name,
      rank,
      xp: totalXp,
      next_xp: nextXp,
      current_xp: isMax ? nextXp : Math.max(0, totalXp - baseXp),
      required_xp: isMax ? nextXp : Math.max(1, nextXp - baseXp),
      maxed: rank >= 10,
    }
  })
}
