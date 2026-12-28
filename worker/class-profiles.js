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
      { key: 'a3', cd: 6000, role: 'buff' },
      { key: 'a1', cd: 3000 },
      { key: 'a2', cd: 4000, role: 'heal' },
      { key: 'a4', cd: 8000, role: 'buff' },
      { key: 'aa', cd: 950 },
    ],
    boss: [
      { key: 'a3', cd: 6000, role: 'buff' },
      { key: 'a2', cd: 4000, role: 'heal' },
      { key: 'a1', cd: 3000 },
      { key: 'a4', cd: 8000, role: 'buff' },
      { key: 'aa', cd: 950 },
    ],
  },
  {
    match: ['void highlord'],
    id: 'vhl',
    label: 'Void Highlord',
    enhance: 'Lucky',
    farm: [
      { key: 'a2', cd: 4500, role: 'heal' },
      { key: 'a3', cd: 5500, role: 'def' },
      { key: 'a1', cd: 3500 },
      { key: 'aa', cd: 950 },
    ],
    boss: [
      { key: 'a3', cd: 5500, role: 'def' },
      { key: 'a4', cd: 15000, role: 'nuke' },
      { key: 'a2', cd: 4500, role: 'heal' },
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
      { key: 'a3', cd: 6000, role: 'def' },
      { key: 'a2', cd: 6000, role: 'heal' },
      { key: 'aa', cd: 950 },
    ],
    boss: [
      { key: 'a3', cd: 6000, role: 'def' },
      { key: 'a1', cd: 4000 },
      { key: 'a2', cd: 6000, role: 'heal' },
      { key: 'a4', cd: 20000, role: 'nuke' },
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
      { key: 'a2', cd: 6000, role: 'heal' },
      { key: 'a3', cd: 6000, role: 'buff' },
      { key: 'a4', cd: 12000, role: 'buff' },
      { key: 'aa', cd: 950 },
    ],
    boss: [
      { key: 'a2', cd: 6000, role: 'heal' },
      { key: 'a3', cd: 6000, role: 'buff' },
      { key: 'a1', cd: 4000 },
      { key: 'a4', cd: 12000, role: 'buff' },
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
  const found = PROFILES.find((p) => p.match.includes(lower))
  return found || DEFAULT_PROFILE
}

export function resolveCombatMode(preferredMode = 'auto', mob = null, scriptName = '') {
  if (preferredMode === 'farm' || preferredMode === 'boss') return preferredMode
  if (mob && Number(mob.hpMax || mob.hp || 0) >= 15000) return 'boss'
  if (mob && (BOSS_WORD_RE.test(mob.name || '') || BOSS_WORD_RE.test(mob.frame || ''))) return 'boss'
  if (BOSS_WORD_RE.test(scriptName || '')) return 'boss'
  return 'farm'
}

const REFLECT_AURA_RE = /(counter\s*attack|damage\s*reflect|reflect|thorns|retaliat|shield\s*reflect|skill\s*locked)/i

export function hasAuraNamed(auraMap, needle) {
  if (!auraMap || !needle) return false
  const target = String(needle).trim().toLowerCase()
  const now = Date.now()
  if (auraMap instanceof Map) {
    for (const [key, entry] of auraMap.entries()) {
      if (entry?.expiresAt && entry.expiresAt <= now) continue
      if (key.includes(target) || String(entry?.name || '').toLowerCase().includes(target)) return true
    }
    return false
  }
  return Array.isArray(auraMap) && auraMap.some((a) => String(a?.name || a || '').toLowerCase().includes(target))
}

export function findDangerousAura(targetAuras, selfAuras) {
  const now = Date.now()
  for (const map of [targetAuras, selfAuras]) {
    if (!map) continue
    if (map instanceof Map) {
      for (const entry of map.values()) {
        if (entry?.expiresAt && entry.expiresAt <= now) continue
        if (REFLECT_AURA_RE.test(String(entry?.name || ''))) return entry.name
      }
    } else if (Array.isArray(map)) {
      for (const entry of map) {
        const nm = String(entry?.name || entry || '')
        if (REFLECT_AURA_RE.test(nm)) return nm
      }
    }
  }
  return null
}

export function pickNextSkill(profile, mode, lastUsedMap, now = Date.now(), ctx = {}) {
  const list = mode === 'boss' ? profile.boss : profile.farm

  // 1. Hold attack if dangerous reflect/counter aura is up
  if (ctx.pauseOnReflect) {
    const danger = findDangerousAura(ctx.targetAuras, ctx.selfAuras)
    if (danger) return { key: null, holdReason: danger }
  }

  // 2. Evaluate user custom combat rules
  const hpPct = ctx.playerMaxHp > 0 ? Math.round((Number(ctx.playerHp || 0) / Number(ctx.playerMaxHp)) * 100) : 100
  const mobHpPct = ctx.mobHpMax > 0 ? Math.round((Number(ctx.mobHp || 0) / Number(ctx.mobHpMax)) * 100) : 100
  if (Array.isArray(ctx.rules)) {
    for (const rule of ctx.rules) {
      if (!rule || !rule.condition) continue
      let hit = false
      if (rule.condition === 'self_hp_lt') hit = hpPct < Number(rule.value || 60)
      else if (rule.condition === 'target_hp_gt') hit = mobHpPct > Number(rule.value || 50)
      else if (rule.condition === 'self_aura') hit = hasAuraNamed(ctx.selfAuras, rule.value)
      else if (rule.condition === 'target_aura') hit = hasAuraNamed(ctx.targetAuras, rule.value)
      if (!hit) continue
      if (rule.action === 'hold') return { key: null, holdReason: rule.value || rule.condition }
      if (rule.action === 'use_potion') return { key: null, usePotion: true, reason: rule.condition }
      if (rule.action === 'use_skill' && rule.skill_key) {
        const slot = list.find((s) => s.key === rule.skill_key) || { key: rule.skill_key, cd: 3500 }
        const last = lastUsedMap.get(slot.key) || 0
        if (now - last >= slot.cd) {
          lastUsedMap.set(slot.key, now)
          return slot.key
        }
      }
      if (rule.action === 'heal') {
        const healSlot = list.find((s) => s.role === 'heal' || s.role === 'def')
        if (healSlot && now - (lastUsedMap.get(healSlot.key) || 0) >= healSlot.cd) {
          lastUsedMap.set(healSlot.key, now)
          return healSlot.key
        }
      }
    }
  }

  // 3. Built-in reactive low-HP heal/defensive priority
  if (ctx.reactiveCombat && hpPct <= Number(ctx.healHpPercent || 60)) {
    const healSlot = list.find((s) => s.role === 'heal') || list.find((s) => s.role === 'def')
    if (healSlot && now - (lastUsedMap.get(healSlot.key) || 0) >= healSlot.cd) {
      lastUsedMap.set(healSlot.key, now)
      return healSlot.key
    }
  }

  for (const s of list) {
    const last = lastUsedMap.get(s.key) || 0
    if (now - last >= s.cd) {
      lastUsedMap.set(s.key, now)
      return s.key
    }
  }
  return 'aa'
}
