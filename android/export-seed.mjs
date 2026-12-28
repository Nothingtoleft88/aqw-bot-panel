import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { STARTER_SCRIPTS, parseGbot, inferScriptCategory } from '../server/gbot.js'
import { SERVERS } from '../server/data/servers.js'
import { buildInitialReputation } from '../server/data/factions.js'
import { INVENTORY_CATEGORIES } from '../server/data/items.js'
import { DAILY_WEEKLY_CATALOG } from '../server/data/daily-weekly.js'
import { CLASS_UNLOCK_ROUTES } from '../server/data/class-routes.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, '..')
const distDir = path.join(rootDir, 'dist')
const wwwDir = path.join(__dirname, 'assets', 'www')
const seedDir = path.join(__dirname, 'assets', 'seed')

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  throw new Error('dist/index.html tidak ditemukan. Jalankan npm run build dulu.')
}

fs.rmSync(wwwDir, { recursive: true, force: true })
fs.mkdirSync(wwwDir, { recursive: true })
fs.cpSync(distDir, wwwDir, { recursive: true })

fs.mkdirSync(seedDir, { recursive: true })

const scripts = STARTER_SCRIPTS.map((s) => {
  const parsed = parseGbot(s.raw_content)
  return {
    name: s.name,
    category: s.category || inferScriptCategory(s.name, s.description),
    description: s.description || '',
    source_format: parsed.meta.format,
    raw_content: s.raw_content,
    commands: parsed.commands,
    command_count: parsed.commands.length,
  }
})

fs.writeFileSync(path.join(seedDir, 'scripts.json'), JSON.stringify(scripts))
fs.writeFileSync(path.join(seedDir, 'servers.json'), JSON.stringify(SERVERS))
fs.writeFileSync(path.join(seedDir, 'factions.json'), JSON.stringify(buildInitialReputation()))
fs.writeFileSync(path.join(seedDir, 'categories.json'), JSON.stringify(INVENTORY_CATEGORIES))
fs.writeFileSync(path.join(seedDir, 'daily-weekly.json'), JSON.stringify(DAILY_WEEKLY_CATALOG))
fs.writeFileSync(path.join(seedDir, 'class-routes.json'), JSON.stringify(CLASS_UNLOCK_ROUTES))

console.log(`SEED_EXPORTED: www=${wwwDir} scripts=${scripts.length} servers=${SERVERS.length}`)
