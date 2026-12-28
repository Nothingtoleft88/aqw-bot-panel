import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(__dirname, '..', '..')
const SCRIPTS_REF_DIR = path.join(ROOT_DIR, 'docs', 'akiwek-scripts', 'Scripts')
const OPTIONS_CACHE_FILE = path.join(__dirname, 'akiwek-options-cache.json')

export const STORY_SAGA_ORDER = [
  'All Stories & Utama',
  'Lords of Chaos',
  '7 Deadly Dragons',
  'Age of Ruin',
  'Doomwood',
  'Throne of Darkness',
  'Queen of Monsters',
  'Shadows of War',
  'Shadows of Chaos',
  'Shadows of Doom',
  'Elegy of Madness (Darkon)',
  'Dragons of Yokai',
  'Legion',
  'Nation',
  'Hollowborn',
  'Sepulchure Saga',
  'Lynaria',
  'Fire Island',
  'Isle of Fotia',
  'Oasis',
  "Memet's Realm",
  'Summer 2015',
  'Sunset Saga',
  'Side Stories & Zone',
]

export const CATEGORY_GROUP_ORDER = {
  Story: STORY_SAGA_ORDER,
  Class: [
    'All Classes & Master',
    'God Tier & Endgame',
    'Rep-Based Classes',
    'Daily & Story Classes',
    'Member & Seasonal Classes',
  ],
  Reputation: [
    'All Reputations',
    'F2P Factions',
    'Craft & Minigame',
    'Member Factions',
  ],
  Legion: [
    'Join & Unlock',
    'Legion Classes',
    'Legion Tokens',
    'Legion Materials',
    'Legion Quests & Exercises',
    'Legion Merge Shops & Gear',
  ],
}

const STORY_FOLDER_TO_SAGA = {
  '7deadlydragons': '7 Deadly Dragons',
  'ageofruin': 'Age of Ruin',
  'doomwood': 'Doomwood',
  'dragonsofyokai': 'Dragons of Yokai',
  'elegyofmadness(darkon)': 'Elegy of Madness (Darkon)',
  'fireisland': 'Fire Island',
  'hollowborn': 'Hollowborn',
  'isleoffotia': 'Isle of Fotia',
  'legion': 'Legion',
  'lordsofchaos': 'Lords of Chaos',
  'lynaria': 'Lynaria',
  'memetsrealm': "Memet's Realm",
  'nation': 'Nation',
  'oasis': 'Oasis',
  'queenofmonsters': 'Queen of Monsters',
  'sepulchuresaga': 'Sepulchure Saga',
  'shadowsofchaos': 'Shadows of Chaos',
  'shadowsofdoom[oct 13th]': 'Shadows of Doom',
  'shadowsofwar': 'Shadows of War',
  'summer2015adventuremap': 'Summer 2015',
  'sunsetsaga': 'Sunset Saga',
  'throneofdarkness': 'Throne of Darkness',
}

function loadOptionsCache() {
  try {
    if (fs.existsSync(OPTIONS_CACHE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(OPTIONS_CACHE_FILE, 'utf8'))
      if (parsed && typeof parsed === 'object') return parsed
    }
  } catch {
    // fallback empty cache
  }
  return {}
}

function parseAkiwekHeader(raw) {
  const m = String(raw || '').match(/^\s*\/\*([\s\S]*?)\*\//)
  const meta = { name: '', description: '', tags: [] }
  if (m) {
    for (const line of m[1].split(/\r?\n/)) {
      const idx = line.indexOf(':')
      if (idx <= 0) continue
      const key = line.slice(0, idx).trim().toLowerCase()
      const val = line.slice(idx + 1).trim()
      if (!val || val.toLowerCase() === 'null') continue
      if (key === 'name') meta.name = val
      else if (key === 'description') meta.description = val
      else if (key === 'tags') meta.tags = val.split(',').map((t) => t.trim()).filter(Boolean)
    }
  }
  const includes = []
  for (const line of String(raw || '').split(/\r?\n/)) {
    const im = line.trim().match(/^\/\/cs_include\s+"?([^"\r\n]+)"?$/i)
    if (im) includes.push(path.basename(im[1].trim().replace(/\\/g, '/')))
  }
  return { ...meta, includes }
}

function prettyFromFilename(file) {
  const base = path.basename(file, '.cs')
  return base
    .replace(/\[(.*?)\]/g, ' ($1)')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/^(\d+[a-z]?)\s+/, '$1. ')
    .replace(/\s+/g, ' ')
    .trim()
}

function isMemberEntry(filename, tags = [], relPosix = '') {
  if (/\[(mem|member|upholder|\d+y\s*mem|600kac)\]/i.test(filename)) return true
  if (/members-classes/i.test(relPosix)) return true
  return Array.isArray(tags) && tags.some((t) => /^(mem|member|upholder)$/i.test(String(t || '').trim()))
}

export function inferScriptSaga(script) {
  const metaSaga = script?.akiwek_meta?.saga || script?.saga
  if (metaSaga) return metaSaga
  const n = String(script?.name || '').toLowerCase()
  if (n.includes('all stories') || n.includes('13 lords of chaos (full route)')) return 'All Stories & Utama'
  if (n.includes('chaos lord') || n.includes('oaklore') || n.includes('drakath')) return 'Lords of Chaos'
  if (n.includes('seraphic war')) return 'Legion'
  return ''
}

export function inferScriptSubGroup(script) {
  const metaGroup = script?.akiwek_meta?.sub_group || script?.sub_group || script?.akiwek_meta?.saga || script?.saga
  if (metaGroup) return metaGroup
  const cat = String(script?.category || '').trim()
  const n = String(script?.name || '').toLowerCase()

  if (cat === 'Story') return inferScriptSaga(script) || 'Side Stories & Zone'

  if (cat === 'Class') {
    if (n.startsWith('class all') || n.includes('all classes') || n.includes('class lengkap')) return 'All Classes & Master'
    if (/(void highlord|legion revenant|archmage|dragon of time|lord of order|chaos avenger|archpaladin|arcana invoker|verus doomknight|lightcaster|frost spirit|lich|sovereign|kings echo|kathool)/i.test(n)) {
      return 'God Tier & Endgame'
    }
    if (/(shaman|stonecrusher|chaos slayer|blaze binder|arachno|bard|darkblood|eternal inversionist|evolved shaman|glacial berserker|horc evader|imperial chunin|lycan|master ranger|royal battlemage|thief of hours|troll spellsmith)/i.test(n)) {
      return 'Rep-Based Classes'
    }
    if (/\[(mem|member)\]/i.test(n) || /\(mem\)/i.test(n)) return 'Member & Seasonal Classes'
    return 'Daily & Story Classes'
  }

  if (cat === 'Reputation') {
    if (n.startsWith('rep all') || n.includes('get all ranks')) return 'All Reputations'
    if (/(alchemy|blacksmithing|spellcrafting|fishing|blade of awe|grimskull|treasurehunter)/i.test(n)) return 'Craft & Minigame'
    if (/\[(mem|member)\]/i.test(n) || /\(mem\)/i.test(n)) return 'Member Factions'
    return 'F2P Factions'
  }

  if (cat === 'Legion') {
    if (/(revenant|fealty|yami no ronin|swordmaster|dark caster)/i.test(n)) return 'Legion Classes'
    if (/(token|paragon|dreadrock|first class|uw3017|spring cleaning|castle legion)/i.test(n)) return 'Legion Tokens'
    if (/(join|head of the legion)/i.test(n)) return 'Join & Unlock'
    if (/(material|approval|bone sigil|dark token|diamond token|emblem|obsidian|soul|pvp|max legion)/i.test(n)) return 'Legion Materials'
    if (/exercise/i.test(n)) return 'Legion Quests & Exercises'
    return 'Legion Merge Shops & Gear'
  }

  return ''
}

function classifyStoryEntry(relParts, filename, header) {
  const topFolder = (relParts[0] || '').toLowerCase()
  let saga = 'Side Stories & Zone'
  if (relParts.length === 0 && filename.toLowerCase() === '0allstories.cs') {
    saga = 'All Stories & Utama'
  } else if (STORY_FOLDER_TO_SAGA[topFolder]) {
    saga = STORY_FOLDER_TO_SAGA[topFolder]
  }
  const subPart = relParts.length > 1 ? ` (${relParts.slice(1).join(' / ')})` : ''
  const baseTitle = header.name || prettyFromFilename(filename)
  const numMatch = filename.match(/^(\d+[a-z]?)(?=[A-Za-z])/i)
  const chapterPrefix = numMatch && !baseTitle.startsWith(numMatch[1]) ? `${numMatch[1]}. ` : ''

  let displayName
  if (saga === 'All Stories & Utama') displayName = `Story All — ${baseTitle} (.cs)`
  else if (saga === 'Side Stories & Zone') displayName = `Story — ${chapterPrefix}${baseTitle} (.cs)`
  else displayName = `Story [${saga}] — ${chapterPrefix}${baseTitle}${subPart} (.cs)`

  return {
    category: 'Story',
    subGroup: saga,
    displayName,
    description: header.description || `Skrip C# Akiwek Story (${[...relParts, filename].join('/')}) untuk saga ${saga}.`,
  }
}

function classifyRepEntry(relParts, filename, header) {
  const low = filename.toLowerCase()
  let subGroup = 'F2P Factions'
  if (low === '1getallranks.cs') {
    subGroup = 'All Reputations'
  } else if (/^(alchemy|blacksmithing|spellcrafting|fishing|bladeofawe|grimskulltrolling|treasurehunter)/i.test(low)) {
    subGroup = 'Craft & Minigame'
  } else if (isMemberEntry(filename, header.tags, relParts.join('/'))) {
    subGroup = 'Member Factions'
  }
  const baseTitle = header.name || prettyFromFilename(filename)
  const displayName = subGroup === 'All Reputations'
    ? `Rep All — ${baseTitle} (.cs)`
    : `Rep [${subGroup}] — ${baseTitle} (.cs)`
  return {
    category: 'Reputation',
    subGroup,
    displayName,
    description: header.description || `Skrip C# Akiwek Reputation (${filename}) — ${subGroup}.`,
  }
}

function classifyLegionEntry(relParts, filename, header) {
  const top = (relParts[0] || '').toLowerCase()
  const low = filename.toLowerCase()
  let subGroup = 'Legion Merge Shops & Gear'
  if (low === 'joinlegion.cs' || low === 'headofthelegionbeast.cs') {
    subGroup = 'Join & Unlock'
  } else if (top === 'revenant' || top === 'yaminoronin' || low === 'swordmaster.cs' || low === 'infinitelegiondarkcaster.cs') {
    subGroup = 'Legion Classes'
  } else if (top === 'legiontokens') {
    subGroup = 'Legion Tokens'
  } else if (top === 'legionmaterials') {
    subGroup = 'Legion Materials'
  } else if (top === 'legionexcercise') {
    subGroup = 'Legion Quests & Exercises'
  }
  const baseTitle = header.name || prettyFromFilename(filename)
  const displayName = `Legion [${subGroup}] — ${baseTitle} (.cs)`
  return {
    category: 'Legion',
    subGroup,
    displayName,
    description: header.description || `Skrip C# Akiwek Legion (${[...relParts, filename].join('/')}) — ${subGroup}.`,
  }
}

function classifyClassEntry(relParts, filename, header) {
  const top = (relParts[0] || '').toLowerCase()
  const low = filename.toLowerCase()
  const relPosix = [...relParts, filename].join('/')
  let subGroup = 'Daily & Story Classes'
  if (low === '0allclasses.cs' || low === 'classlengkap.cs') {
    subGroup = 'All Classes & Master'
  } else if (
    top === 'archmage' ||
    /^(arcanainvoker|dragonoftime|verusdoomknight|lightcaster|lightmage|frostspiritreaver|lich|sovereignofstorms|kingsecho|kathooladept)/i.test(low)
  ) {
    subGroup = 'God Tier & Endgame'
  } else if (top === 'rep-based') {
    subGroup = isMemberEntry(filename, header.tags, relPosix) ? 'Member & Seasonal Classes' : 'Rep-Based Classes'
  } else if (top === 'members-classes' || isMemberEntry(filename, header.tags, relPosix)) {
    subGroup = 'Member & Seasonal Classes'
  }
  const baseTitle = header.name || prettyFromFilename(filename)
  const displayName = subGroup === 'All Classes & Master'
    ? `Class All — ${baseTitle} (.cs)`
    : `Class [${subGroup}] — ${baseTitle} (.cs)`
  return {
    category: 'Class',
    subGroup,
    displayName,
    description: header.description || `Skrip C# Akiwek Class (${relPosix}) — ${subGroup}.`,
  }
}

const FOLDER_SPECS = [
  { rootRel: 'Story', classify: classifyStoryEntry, skipFiles: new Set() },
  { rootRel: 'Farm/REP', classify: classifyRepEntry, skipFiles: new Set() },
  { rootRel: 'Legion', classify: classifyLegionEntry, skipFiles: new Set() },
  { rootRel: 'Other/Classes', classify: classifyClassEntry, skipFiles: new Set(['class lengkap.cs']) },
]

function scanFolderSpec(spec, optionsCache) {
  const baseDir = path.join(SCRIPTS_REF_DIR, ...spec.rootRel.split('/'))
  if (!fs.existsSync(baseDir)) return []
  const items = []

  const walk = (dir, relParts) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(full, [...relParts, entry.name])
        continue
      }
      if (!entry.isFile() || !entry.name.endsWith('.cs')) continue
      if (spec.skipFiles.has(entry.name.toLowerCase())) continue
      // Skip Core* helper libraries and placeholder templates from runnable catalog (kept in Library Akiwek .cs)
      if (/^Core/i.test(entry.name) || /\[Place\s*Holder\]/i.test(entry.name)) continue

      const raw = fs.readFileSync(full, 'utf8')
      if (/Core\.RunCore\s*\(\s*\)/.test(raw)) continue

      const header = parseAkiwekHeader(raw)
      const relPosix = `${spec.rootRel}/${[...relParts, entry.name].join('/')}`
      const info = spec.classify(relParts, entry.name, header)
      const memberOnly = isMemberEntry(entry.name, header.tags, relPosix)
      const cached = optionsCache[relPosix] || optionsCache[relPosix.toLowerCase()] || null

      items.push({
        name: info.displayName,
        category: info.category,
        saga: info.subGroup,
        sub_group: info.subGroup,
        description: info.description,
        source_format: 'akiwek-cs',
        raw_content: raw,
        commands: [],
        command_count: 1,
        akiwek_meta: {
          saga: info.subGroup,
          sub_group: info.subGroup,
          rel_path: relPosix,
          filename: entry.name,
          member_only: memberOnly,
          tags: header.tags,
          includes: header.includes,
          mainType: cached?.mainType || '',
          dontPreconfigure: Boolean(cached?.dontPreconfigure),
          options: Array.isArray(cached?.options) ? cached.options : [],
        },
      })
    }
  }

  walk(baseDir, [])
  return items
}

export function loadAkiwekCatalogScripts(onlyRoots = null) {
  const optionsCache = loadOptionsCache()
  const specs = onlyRoots
    ? FOLDER_SPECS.filter((s) => onlyRoots.includes(s.rootRel))
    : FOLDER_SPECS

  const items = []
  for (const spec of specs) {
    items.push(...scanFolderSpec(spec, optionsCache))
  }

  // Ensure zero duplicate display names across entire catalog
  const seen = new Map()
  for (const item of items) {
    const k = item.name.toLowerCase()
    const count = seen.get(k) || 0
    seen.set(k, count + 1)
    if (count > 0) {
      const base = path.basename(item.akiwek_meta.filename, '.cs')
      item.name = `${item.name.replace(/ \(\.cs\)$/, '')} [${base}] (.cs)`
    }
  }

  const catOrder = ['Story', 'Class', 'Reputation', 'Legion']
  items.sort((a, b) => {
    if (a.category !== b.category) {
      return (catOrder.indexOf(a.category) >>> 0) - (catOrder.indexOf(b.category) >>> 0)
    }
    const orderList = CATEGORY_GROUP_ORDER[a.category] || []
    const ia = orderList.indexOf(a.sub_group)
    const ib = orderList.indexOf(b.sub_group)
    if (ia !== ib) return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib)
    return a.akiwek_meta.rel_path.localeCompare(b.akiwek_meta.rel_path)
  })
  return items
}

export function loadAkiwekStoryScripts() {
  return loadAkiwekCatalogScripts(['Story'])
}

export const AKIWEK_STORY_SCRIPTS = loadAkiwekStoryScripts()
export const AKIWEK_CATALOG_SCRIPTS = loadAkiwekCatalogScripts()
