import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(__dirname, '..', '..')
const STORY_REF_DIR = path.join(ROOT_DIR, 'docs', 'akiwek-scripts', 'Scripts', 'Story')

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

const FOLDER_TO_SAGA = {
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

export function inferScriptSaga(script) {
  const metaSaga = script?.akiwek_meta?.saga || script?.saga
  if (metaSaga) return metaSaga
  const n = String(script?.name || '').toLowerCase()
  if (n.includes('all stories') || n.includes('13 lords of chaos (full route)')) return 'All Stories & Utama'
  if (n.includes('chaos lord') || n.includes('oaklore') || n.includes('drakath')) return 'Lords of Chaos'
  if (n.includes('seraphic war')) return 'Legion'
  return ''
}

export function loadAkiwekStoryScripts() {
  if (!fs.existsSync(STORY_REF_DIR)) return []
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
      // Skip Core* helper libraries and placeholder templates from runnable catalog (kept in Library Akiwek .cs)
      if (/^Core/i.test(entry.name) || /\[Place\s*Holder\]/i.test(entry.name)) continue

      const raw = fs.readFileSync(full, 'utf8')
      if (/Core\.RunCore\s*\(\s*\)/.test(raw)) continue

      const header = parseAkiwekHeader(raw)
      const relPosix = [...relParts, entry.name].join('/')
      const topFolder = (relParts[0] || '').toLowerCase()
      let saga = 'Side Stories & Zone'
      if (relParts.length === 0 && entry.name.toLowerCase() === '0allstories.cs') {
        saga = 'All Stories & Utama'
      } else if (FOLDER_TO_SAGA[topFolder]) {
        saga = FOLDER_TO_SAGA[topFolder]
      }

      const subPart = relParts.length > 1 ? ` (${relParts.slice(1).join(' / ')})` : ''
      const baseTitle = header.name || prettyFromFilename(entry.name)
      const numMatch = entry.name.match(/^(\d+[a-z]?)(?=[A-Za-z])/i)
      const chapterPrefix = numMatch && !baseTitle.startsWith(numMatch[1]) ? `${numMatch[1]}. ` : ''

      let displayName
      if (saga === 'All Stories & Utama') {
        displayName = `Story All — ${baseTitle} (.cs)`
      } else if (saga === 'Side Stories & Zone') {
        displayName = `Story — ${chapterPrefix}${baseTitle} (.cs)`
      } else {
        displayName = `Story [${saga}] — ${chapterPrefix}${baseTitle}${subPart} (.cs)`
      }

      const desc = header.description || `Skrip C# Akiwek Story (${relPosix}) untuk saga ${saga}.`
      items.push({
        name: displayName,
        category: 'Story',
        saga,
        description: desc,
        source_format: 'akiwek-cs',
        raw_content: raw,
        commands: [],
        command_count: 1,
        akiwek_meta: {
          saga,
          rel_path: `Story/${relPosix}`,
          filename: entry.name,
          tags: header.tags,
          includes: header.includes,
          options: [],
        },
      })
    }
  }

  walk(STORY_REF_DIR, [])

  // Ensure zero duplicate display names cleanly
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

  items.sort((a, b) => {
    const ia = STORY_SAGA_ORDER.indexOf(a.saga)
    const ib = STORY_SAGA_ORDER.indexOf(b.saga)
    if (ia !== ib) return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib)
    return a.akiwek_meta.rel_path.localeCompare(b.akiwek_meta.rel_path)
  })
  return items
}

export const AKIWEK_STORY_SCRIPTS = loadAkiwekStoryScripts()
