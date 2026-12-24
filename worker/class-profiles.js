/**
 * Class-aware AQW skill rotation & enhancement profiles.
 * In AQW SmartFox `gar` packets:
 *   a1 = auto-attack, a2 = skill 1, a3 = skill 2, a4 = skill 3, a5 = skill 4.
 * Cooldowns are conservative defaults (ms) so skills don't fire prematurely.
 */

export const ENHANCE_TYPES = ['auto', 'Lucky', 'Wizard', 'Fighter', 'Thief', 'Healer', 'Spellbreaker']

export const ENHANCE_SHOP_ID = 148 // Classic level-scaled enhancement shop (Yulgar/Enhancements)
export const ENHANCE_BASE_IDS = {
  Lucky: 1861,
  Wizard: 1862,
  Fighter: 1860,
  Thief: 1863,
  Healer: 1864,
  Spellbreaker: 1865,
}

const DEFAULT_PROFILE = {
  id: 'default',
  label: 'Standard',
  enhance: 'Lucky',
  farm: [
    { key: 'a2', cd: 4000 },
    { key: 'a3', cd: 5000 },
    { key: 'a4', cd: 6500 },
    { key: 'a5', cd: 10000 },
    { key: 'a1', cd: 900 },
  ],
  boss: [
    { key: 'a3', cd: 5000 },
    { key: 'a4', cd: 6500 },
    { key: 'a2', cd: 4000 },
    { key: 'a5', cd: 10000 },
    { key: 'a1', cd: 900 },
  ],
}

const PROFILES = [
  {
    match: ['ninja', 'assassin', 'rogue', 'thief', 'shadowstalker'],
    id: 'ninja',
    label: 'Ninja / Thief',
    enhance: 'Lucky',
    // Ninja: Shadowburn(a2) + Shadowblade(a3) + Stun/Dodge(a4) + Thin Air(a5)
    farm: [
      { key: 'a2', cd: 4000 },
      { key: 'a3', cd: 4000 },
      { key: 'a4', cd: 6000 },
      { key: 'a1', cd: 900 },
    ],
    boss: [
      { key: 'a5', cd: 12000 },
      { key: 'a3', cd: 4000 },
      { key: 'a2', cd: 4000 },
      { key: 'a4', cd: 6500 },
      { key: 'a1', cd: 900 },
    ],
  },
  {
    match: ['legion revenant'],
    id: 'lr',
    label: 'Legion Revenant',
    enhance: 'Wizard',
    farm: [
      { key: 'a4', cd: 6000 },
      { key: 'a2', cd: 3000 },
      { key: 'a3', cd: 4000 },
      { key: 'a5', cd: 8000 },
      { key: 'a1', cd: 900 },
    ],
    boss: [
      { key: 'a4', cd: 6000 },
      { key: 'a3', cd: 4000 },
      { key: 'a2', cd: 3000 },
      { key: 'a5', cd: 8000 },
      { key: 'a1', cd: 900 },
    ],
  },
  {
    match: ['void highlord'],
    id: 'vhl',
    label: 'Void Highlord',
    enhance: 'Lucky',
    farm: [
      { key: 'a3', cd: 4500 },
      { key: 'a4', cd: 5500 },
      { key: 'a2', cd: 3500 },
      { key: 'a1', cd: 900 },
    ],
    boss: [
      { key: 'a4', cd: 5500 },
      { key: 'a5', cd: 15000 },
      { key: 'a3', cd: 4500 },
      { key: 'a2', cd: 3500 },
      { key: 'a1', cd: 900 },
    ],
  },
  {
    match: ['archpaladin'],
    id: 'ap',
    label: 'ArchPaladin',
    enhance: 'Lucky',
    farm: [
      { key: 'a2', cd: 4000 },
      { key: 'a4', cd: 6000 },
      { key: 'a3', cd: 6000 },
      { key: 'a1', cd: 900 },
    ],
    boss: [
      { key: 'a4', cd: 6000 },
      { key: 'a2', cd: 4000 },
      { key: 'a3', cd: 6000 },
      { key: 'a5', cd: 20000 },
      { key: 'a1', cd: 900 },
    ],
  },
  {
    match: ['stonecrusher'],
    id: 'sc',
    label: 'StoneCrusher',
    enhance: 'Wizard',
    farm: [
      { key: 'a2', cd: 4000 },
      { key: 'a3', cd: 6000 },
      { key: 'a4', cd: 6000 },
      { key: 'a5', cd: 12000 },
      { key: 'a1', cd: 900 },
    ],
    boss: [
      { key: 'a3', cd: 6000 },
      { key: 'a4', cd: 6000 },
      { key: 'a2', cd: 4000 },
      { key: 'a5', cd: 12000 },
      { key: 'a1', cd: 900 },
    ],
  },
  {
    match: ['blaze binder', 'pyromancer'],
    id: 'bb',
    label: 'Blaze Binder / Pyromancer',
    enhance: 'Wizard',
    farm: [
      { key: 'a2', cd: 3500 },
      { key: 'a5', cd: 8000 },
      { key: 'a3', cd: 5000 },
      { key: 'a4', cd: 6000 },
      { key: 'a1', cd: 900 },
    ],
    boss: [
      { key: 'a3', cd: 5000 },
      { key: 'a4', cd: 6000 },
      { key: 'a2', cd: 3500 },
      { key: 'a5', cd: 8000 },
      { key: 'a1', cd: 900 },
    ],
  },
  {
    match: ['shaman', 'evolved shaman'],
    id: 'shaman',
    label: 'Shaman',
    enhance: 'Wizard',
    farm: [
      { key: 'a2', cd: 2500 },
      { key: 'a3', cd: 4000 },
      { key: 'a1', cd: 900 },
    ],
    boss: [
      { key: 'a5', cd: 10000 },
      { key: 'a2', cd: 2500 },
      { key: 'a3', cd: 4000 },
      { key: 'a4', cd: 6000 },
      { key: 'a1', cd: 900 },
    ],
  },
  {
    match: ['chaos slayer'],
    id: 'cs',
    label: 'Chaos Slayer',
    enhance: 'Lucky',
    farm: [
      { key: 'a2', cd: 4000 },
      { key: 'a3', cd: 5000 },
      { key: 'a4', cd: 6000 },
      { key: 'a1', cd: 900 },
    ],
    boss: [
      { key: 'a4', cd: 6000 },
      { key: 'a3', cd: 5000 },
      { key: 'a2', cd: 4000 },
      { key: 'a5', cd: 14000 },
      { key: 'a1', cd: 900 },
    ],
  },
  {
    match: ['lord of order'],
    id: 'loo',
    label: 'Lord of Order',
    enhance: 'Lucky',
    farm: [
      { key: 'a2', cd: 3500 },
      { key: 'a3', cd: 5000 },
      { key: 'a4', cd: 6000 },
      { key: 'a5', cd: 12000 },
      { key: 'a1', cd: 900 },
    ],
    boss: [
      { key: 'a4', cd: 6000 },
      { key: 'a3', cd: 5000 },
      { key: 'a2', cd: 3500 },
      { key: 'a5', cd: 12000 },
      { key: 'a1', cd: 900 },
    ],
  },
  {
    match: ['dragon of time', 'lightcaster', 'scarlet sorceress', 'blood sorceress', 'mage', 'wizard', 'dark caster'],
    id: 'caster',
    label: 'Caster',
    enhance: 'Wizard',
    farm: [
      { key: 'a2', cd: 3000 },
      { key: 'a3', cd: 4500 },
      { key: 'a4', cd: 6000 },
      { key: 'a5', cd: 9000 },
      { key: 'a1', cd: 900 },
    ],
    boss: [
      { key: 'a4', cd: 6000 },
      { key: 'a3', cd: 4500 },
      { key: 'a2', cd: 3000 },
      { key: 'a5', cd: 9000 },
      { key: 'a1', cd: 900 },
    ],
  },
  {
    match: ['vampire lord', 'master ranger', 'eternal inversionist'],
    id: 'farmer',
    label: 'AoE Farmer',
    enhance: 'Lucky',
    farm: [
      { key: 'a2', cd: 2500 },
      { key: 'a3', cd: 4000 },
      { key: 'a4', cd: 5000 },
      { key: 'a5', cd: 10000 },
      { key: 'a1', cd: 900 },
    ],
    boss: [
      { key: 'a3', cd: 4000 },
      { key: 'a4', cd: 5000 },
      { key: 'a2', cd: 2500 },
      { key: 'a5', cd: 10000 },
      { key: 'a1', cd: 900 },
    ],
  },
  {
    match: ['healer', 'oracle', 'acolyte'],
    id: 'healer',
    label: 'Healer / Support',
    enhance: 'Healer',
    farm: [
      { key: 'a2', cd: 3500 },
      { key: 'a4', cd: 6000 },
      { key: 'a3', cd: 7000 },
      { key: 'a1', cd: 900 },
    ],
    boss: [
      { key: 'a3', cd: 6000 },
      { key: 'a2', cd: 3500 },
      { key: 'a4', cd: 6000 },
      { key: 'a5', cd: 12000 },
      { key: 'a1', cd: 900 },
    ],
  },
  {
    match: ['warrior', 'warlord', 'berserker', 'gladiator', 'dragonslayer'],
    id: 'fighter',
    label: 'Fighter / Warrior',
    enhance: 'Fighter',
    farm: [
      { key: 'a2', cd: 3500 },
      { key: 'a3', cd: 5000 },
      { key: 'a4', cd: 6500 },
      { key: 'a1', cd: 900 },
    ],
    boss: [
      { key: 'a4', cd: 6500 },
      { key: 'a2', cd: 3500 },
      { key: 'a3', cd: 5000 },
      { key: 'a5', cd: 12000 },
      { key: 'a1', cd: 900 },
    ],
  },
]

const BOSS_KEYWORDS = [
  'boss', 'escherion', 'vath', 'kitsune', 'wolfwing', 'ledgermayne',
  'tibicenas', 'kimberly', 'khasaanda', 'iadoa', 'drakath', 'ultra',
  'aeacus', 'lord', 'king', 'queen', 'dragon', 'general', 'warden',
]

export function getClassProfile(className = '') {
  const lower = String(className || '').trim().toLowerCase()
  if (!lower) return DEFAULT_PROFILE
  const found = PROFILES.find((p) => p.match.some((m) => lower.includes(m)))
  return found || DEFAULT_PROFILE
}

export function resolveCombatMode(preferredMode = 'auto', mob = null, scriptName = '') {
  if (preferredMode === 'farm' || preferredMode === 'boss') return preferredMode
  if (mob && Number(mob.hpMax || mob.hp || 0) >= 15000) return 'boss'
  const text = `${mob?.name || ''} ${mob?.frame || ''} ${scriptName || ''}`.toLowerCase()
  if (BOSS_KEYWORDS.some((kw) => text.includes(kw))) return 'boss'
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
  return 'a1'
}
