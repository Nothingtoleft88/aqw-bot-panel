/**
 * Class-aware AQW skill rotation & enhancement profiles.
 * In AQW SmartFox `%xt%zm%gar%` packets:
 *   aa = auto-attack (slot 1)
 *   a1 = skill 1 (slot 2)
 *   a2 = skill 2 (slot 3)
 *   a3 = skill 3 (slot 4)
 *   a4 = skill 4 (slot 5)
 * Note: a5 is NOT a valid class skill slot and triggers server warnings/kicks.
 */

export const ENHANCE_TYPES = ['auto', 'Lucky', 'Wizard', 'Fighter', 'Thief', 'Healer', 'Spellbreaker']

export const ENHANCE_SHOPS = {
  Fighter: { low: 141, high: 762 },
  Thief: { low: 142, high: 764 },
  Healer: { low: 143, high: 766 },
  Wizard: { low: 144, high: 765 },
  Spellbreaker: { low: 145, high: 767 },
  Lucky: { low: 147, high: 763 },
}

const DEFAULT_PROFILE = {
  id: 'default',
  label: 'Standard',
  enhance: 'Lucky',
  farm: [
    { key: 'a1', cd: 3500 },
    { key: 'a2', cd: 5000 },
    { key: 'a3', cd: 6500 },
    { key: 'a4', cd: 10000 },
    { key: 'aa', cd: 950 },
  ],
  boss: [
    { key: 'a2', cd: 5000 },
    { key: 'a3', cd: 6500 },
    { key: 'a1', cd: 3500 },
    { key: 'a4', cd: 10000 },
    { key: 'aa', cd: 950 },
  ],
}

const PROFILES = [
  {
    match: ['ninja', 'assassin', 'rogue', 'thief', 'shadowstalker'],
    id: 'ninja',
    label: 'Ninja / Thief',
    enhance: 'Lucky',
    // Ninja: a1=Shadowburn, a2=Shadowblade, a3=Conceal/Stun, a4=Thin Air
    farm: [
      { key: 'a1', cd: 4000 },
      { key: 'a2', cd: 4000 },
      { key: 'a3', cd: 6000 },
      { key: 'aa', cd: 950 },
    ],
    boss: [
      { key: 'a4', cd: 12000 },
      { key: 'a2', cd: 4000 },
      { key: 'a1', cd: 4000 },
      { key: 'a3', cd: 6500 },
      { key: 'aa', cd: 950 },
    ],
  },
  {
    match: ['legion revenant'],
    id: 'lr',
    label: 'Legion Revenant',
    enhance: 'Wizard',
    farm: [
      { key: 'a3', cd: 6000 },
      { key: 'a1', cd: 3000 },
      { key: 'a2', cd: 4000 },
      { key: 'a4', cd: 8000 },
      { key: 'aa', cd: 950 },
    ],
    boss: [
      { key: 'a3', cd: 6000 },
      { key: 'a2', cd: 4000 },
      { key: 'a1', cd: 3000 },
      { key: 'a4', cd: 8000 },
      { key: 'aa', cd: 950 },
    ],
  },
  {
    match: ['void highlord'],
    id: 'vhl',
    label: 'Void Highlord',
    enhance: 'Lucky',
    farm: [
      { key: 'a2', cd: 4500 },
      { key: 'a3', cd: 5500 },
      { key: 'a1', cd: 3500 },
      { key: 'aa', cd: 950 },
    ],
    boss: [
      { key: 'a3', cd: 5500 },
      { key: 'a4', cd: 15000 },
      { key: 'a2', cd: 4500 },
      { key: 'a1', cd: 3500 },
      { key: 'aa', cd: 950 },
    ],
  },
  {
    match: ['archpaladin'],
    id: 'ap',
    label: 'ArchPaladin',
    enhance: 'Lucky',
    farm: [
      { key: 'a1', cd: 4000 },
      { key: 'a3', cd: 6000 },
      { key: 'a2', cd: 6000 },
      { key: 'aa', cd: 950 },
    ],
    boss: [
      { key: 'a3', cd: 6000 },
      { key: 'a1', cd: 4000 },
      { key: 'a2', cd: 6000 },
      { key: 'a4', cd: 20000 },
      { key: 'aa', cd: 950 },
    ],
  },
  {
    match: ['stonecrusher'],
    id: 'sc',
    label: 'StoneCrusher',
    enhance: 'Wizard',
    farm: [
      { key: 'a1', cd: 4000 },
      { key: 'a2', cd: 6000 },
      { key: 'a3', cd: 6000 },
      { key: 'a4', cd: 12000 },
      { key: 'aa', cd: 950 },
    ],
    boss: [
      { key: 'a2', cd: 6000 },
      { key: 'a3', cd: 6000 },
      { key: 'a1', cd: 4000 },
      { key: 'a4', cd: 12000 },
      { key: 'aa', cd: 950 },
    ],
  },
  {
    match: ['blaze binder', 'pyromancer'],
    id: 'bb',
    label: 'Blaze Binder / Pyromancer',
    enhance: 'Wizard',
    farm: [
      { key: 'a1', cd: 3500 },
      { key: 'a4', cd: 8000 },
      { key: 'a2', cd: 5000 },
      { key: 'a3', cd: 6000 },
      { key: 'aa', cd: 950 },
    ],
    boss: [
      { key: 'a2', cd: 5000 },
      { key: 'a3', cd: 6000 },
      { key: 'a1', cd: 3500 },
      { key: 'a4', cd: 8000 },
      { key: 'aa', cd: 950 },
    ],
  },
  {
    match: ['shaman', 'evolved shaman'],
    id: 'shaman',
    label: 'Shaman',
    enhance: 'Wizard',
    farm: [
      { key: 'a1', cd: 2500 },
      { key: 'a2', cd: 4000 },
      { key: 'aa', cd: 950 },
    ],
    boss: [
      { key: 'a4', cd: 10000 },
      { key: 'a1', cd: 2500 },
      { key: 'a2', cd: 4000 },
      { key: 'a3', cd: 6000 },
      { key: 'aa', cd: 950 },
    ],
  },
  {
    match: ['chaos slayer'],
    id: 'cs',
    label: 'Chaos Slayer',
    enhance: 'Lucky',
    farm: [
      { key: 'a1', cd: 4000 },
      { key: 'a2', cd: 5000 },
      { key: 'a3', cd: 6000 },
      { key: 'aa', cd: 950 },
    ],
    boss: [
      { key: 'a3', cd: 6000 },
      { key: 'a2', cd: 5000 },
      { key: 'a1', cd: 4000 },
      { key: 'a4', cd: 14000 },
      { key: 'aa', cd: 950 },
    ],
  },
  {
    match: ['lord of order'],
    id: 'loo',
    label: 'Lord of Order',
    enhance: 'Lucky',
    farm: [
      { key: 'a1', cd: 3500 },
      { key: 'a2', cd: 5000 },
      { key: 'a3', cd: 6000 },
      { key: 'a4', cd: 12000 },
      { key: 'aa', cd: 950 },
    ],
    boss: [
      { key: 'a3', cd: 6000 },
      { key: 'a2', cd: 5000 },
      { key: 'a1', cd: 3500 },
      { key: 'a4', cd: 12000 },
      { key: 'aa', cd: 950 },
    ],
  },
  {
    match: ['dragon of time', 'lightcaster', 'scarlet sorceress', 'blood sorceress', 'mage', 'wizard', 'dark caster'],
    id: 'caster',
    label: 'Caster',
    enhance: 'Wizard',
    farm: [
      { key: 'a1', cd: 3000 },
      { key: 'a2', cd: 4500 },
      { key: 'a3', cd: 6000 },
      { key: 'a4', cd: 9000 },
      { key: 'aa', cd: 950 },
    ],
    boss: [
      { key: 'a3', cd: 6000 },
      { key: 'a2', cd: 4500 },
      { key: 'a1', cd: 3000 },
      { key: 'a4', cd: 9000 },
      { key: 'aa', cd: 950 },
    ],
  },
  {
    match: ['vampire lord', 'master ranger', 'eternal inversionist'],
    id: 'farmer',
    label: 'AoE Farmer',
    enhance: 'Lucky',
    farm: [
      { key: 'a1', cd: 2500 },
      { key: 'a2', cd: 4000 },
      { key: 'a3', cd: 5000 },
      { key: 'a4', cd: 10000 },
      { key: 'aa', cd: 950 },
    ],
    boss: [
      { key: 'a2', cd: 4000 },
      { key: 'a3', cd: 5000 },
      { key: 'a1', cd: 2500 },
      { key: 'a4', cd: 10000 },
      { key: 'aa', cd: 950 },
    ],
  },
  {
    match: ['healer', 'oracle', 'acolyte'],
    id: 'healer',
    label: 'Healer / Support',
    enhance: 'Healer',
    farm: [
      { key: 'a1', cd: 3500 },
      { key: 'a3', cd: 6000 },
      { key: 'a2', cd: 7000 },
      { key: 'aa', cd: 950 },
    ],
    boss: [
      { key: 'a2', cd: 6000 },
      { key: 'a1', cd: 3500 },
      { key: 'a3', cd: 6000 },
      { key: 'a4', cd: 12000 },
      { key: 'aa', cd: 950 },
    ],
  },
  {
    match: ['warrior', 'warlord', 'berserker', 'gladiator', 'dragonslayer'],
    id: 'fighter',
    label: 'Fighter / Warrior',
    enhance: 'Fighter',
    farm: [
      { key: 'a1', cd: 3500 },
      { key: 'a2', cd: 5000 },
      { key: 'a3', cd: 6500 },
      { key: 'aa', cd: 950 },
    ],
    boss: [
      { key: 'a3', cd: 6500 },
      { key: 'a1', cd: 3500 },
      { key: 'a2', cd: 5000 },
      { key: 'a4', cd: 12000 },
      { key: 'aa', cd: 950 },
    ],
  },
]

const BOSS_WORD_RE = /\b(boss|ultra|escherion|vath|kitsune|wolfwing|ledgermayne|tibicenas|kimberly|khasaanda|iadoa|drakath|aeacus|warden)\b/i

export function getClassProfile(className = '') {
  const lower = String(className || '').trim().toLowerCase()
  if (!lower) return DEFAULT_PROFILE
  const found = PROFILES.find((p) => p.match.some((m) => lower.includes(m)))
  return found || DEFAULT_PROFILE
}

export function resolveCombatMode(preferredMode = 'auto', mob = null, scriptName = '') {
  if (preferredMode === 'farm' || preferredMode === 'boss') return preferredMode
  if (mob && Number(mob.hpMax || mob.hp || 0) >= 15000) return 'boss'
  if (mob && (BOSS_WORD_RE.test(mob.name || '') || BOSS_WORD_RE.test(mob.frame || ''))) return 'boss'
  if (BOSS_WORD_RE.test(scriptName || '')) return 'boss'
  return 'farm'
}

export function pickNextSkill(profile, mode, lastUsedMap, now = Date.now()) {
  const list = mode === 'boss' ? profile.boss : profile.farm
  for (const s of list) {
    const last = lastUsedMap.get(s.key) || 0
    if (now - last >= s.cd) {
      lastUsedMap.set(s.key, now)
      return s.key
    }
  }
  return 'aa'
}
