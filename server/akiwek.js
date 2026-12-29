import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(__dirname, '..')
const DEFAULT_REF_SCRIPTS_DIR = path.join(ROOT_DIR, 'docs', 'akiwek-scripts', 'Scripts')
const AKIWEK_HOST_DLL = path.join(ROOT_DIR, 'akiwek-runner', 'src', 'AkiwekRunner.Host', 'bin', 'Release', 'net9.0', 'AkiwekRunner.Host.dll')
const AKIWEK_HOST_EXE = path.join(ROOT_DIR, 'akiwek-runner', 'src', 'AkiwekRunner.Host', 'bin', 'Release', 'net9.0', 'AkiwekRunner.Host.exe')

export function getAkiwekLibraryDir() {
  const dir = path.join(ROOT_DIR, 'data', 'akiwek-scripts')
  ensureAkiwekLibrarySeeded(dir)
  return dir
}

export function ensureAkiwekLibrarySeeded(targetDir = path.join(ROOT_DIR, 'data', 'akiwek-scripts')) {
  fs.mkdirSync(targetDir, { recursive: true })
  if (!fs.existsSync(DEFAULT_REF_SCRIPTS_DIR)) return targetDir

  const copyTree = (src, dst) => {
    for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
      const sPath = path.join(src, entry.name)
      const dPath = path.join(dst, entry.name)
      if (entry.isDirectory()) {
        fs.mkdirSync(dPath, { recursive: true })
        copyTree(sPath, dPath)
      } else if (entry.isFile() && entry.name.endsWith('.cs')) {
        let shouldCopy = !fs.existsSync(dPath)
        if (!shouldCopy) {
          const sStat = fs.statSync(sPath)
          const dStat = fs.statSync(dPath)
          if (sStat.mtimeMs > dStat.mtimeMs + 1000) shouldCopy = true
        }
        if (shouldCopy) fs.copyFileSync(sPath, dPath)
      }
    }
  }
  copyTree(DEFAULT_REF_SCRIPTS_DIR, targetDir)
  return targetDir
}

export function isAkiwekSource(rawContent, filename = '') {
  if (/\.cs$/i.test(String(filename || '').trim())) return true
  const s = String(rawContent || '')
  return /\/\/cs_include\b|using\s+Akiwek\.Core\b|\bvoid\s+ScriptMain\s*\(\s*IScriptInterface\b/i.test(s)
}

export function sanitizeAkiwekRelPath(rawRel) {
  let p = String(rawRel || '').trim().replace(/\\/g, '/')
  if (/^scripts\//i.test(p)) p = p.slice(8)
  const parts = p.split('/').filter((c) => c && c !== '.')
  if (parts.length === 0 || p.startsWith('/') || parts.some((c) => c === '..' || c.includes(':'))) {
    throw new Error('Path library C# tidak valid atau keluar dari root.')
  }
  const clean = parts.join('/')
  if (!clean.toLowerCase().endsWith('.cs')) throw new Error('File library Akiwek harus berekstensi .cs.')
  return clean
}

export function listAkiwekLibraryFiles() {
  const root = getAkiwekLibraryDir()
  const out = []
  const walk = (dir, prefix) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue
      const full = path.join(dir, entry.name)
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name
      if (entry.isDirectory()) walk(full, rel)
      else if (entry.isFile() && entry.name.endsWith('.cs')) {
        const st = fs.statSync(full)
        out.push({ path: `Scripts/${rel}`, rel_path: rel, size: st.size, updated_at: st.mtime.toISOString() })
      }
    }
  }
  walk(root, '')
  out.sort((a, b) => a.path.localeCompare(b.path))
  return out
}

export function saveAkiwekLibraryFile(relPath, content) {
  const root = getAkiwekLibraryDir()
  const clean = sanitizeAkiwekRelPath(relPath)
  const dest = path.resolve(root, clean)
  if (!dest.startsWith(path.resolve(root) + path.sep)) throw new Error('Path keluar dari folder library.')
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.writeFileSync(dest, String(content || ''), 'utf8')
  return { path: `Scripts/${clean}`, rel_path: clean, size: Buffer.byteLength(String(content || ''), 'utf8') }
}

export function deleteAkiwekLibraryFile(relPath) {
  const root = getAkiwekLibraryDir()
  const clean = sanitizeAkiwekRelPath(relPath)
  const dest = path.resolve(root, clean)
  if (!dest.startsWith(path.resolve(root) + path.sep) || !fs.existsSync(dest)) return false
  fs.unlinkSync(dest)
  return true
}

function getRunnerCommand(args) {
  if (fs.existsSync(AKIWEK_HOST_DLL)) {
    return { cmd: 'dotnet', args: [AKIWEK_HOST_DLL, ...args] }
  }
  if (fs.existsSync(AKIWEK_HOST_EXE)) {
    return { cmd: AKIWEK_HOST_EXE, args }
  }
  throw new Error('AkiwekRunner.Host belum ter-build. Jalankan: dotnet build akiwek-runner/src/AkiwekRunner.Host/AkiwekRunner.Host.csproj -c Release')
}

export function checkAkiwekScript(rawContent, filename = 'Uploaded.cs') {
  const root = getAkiwekLibraryDir()
  const cacheDir = path.join(root, '.cache')
  const { cmd, args } = getRunnerCommand([
    'check',
    '--scripts-root', root,
    '--cache-dir', cacheDir,
    '--script', String(filename || 'Uploaded.cs'),
    '--stdin',
  ])
  const res = spawnSync(cmd, args, {
    input: String(rawContent || ''),
    encoding: 'utf8',
    timeout: 45_000,
    maxBuffer: 4 * 1024 * 1024,
  })
  if (res.error) throw res.error
  const out = String(res.stdout || '').trim()
  let parsed = null
  try {
    parsed = JSON.parse(out)
  } catch {
    throw new Error(res.stderr || out || 'Output compiler Akiwek tidak valid.')
  }
  const diags = Array.isArray(parsed.diagnostics) ? parsed.diagnostics : []
  const errDiag = diags.find((d) => d.severity === 'error')
  return {
    ok: Boolean(parsed.ok),
    source_format: 'akiwek-cs',
    mainType: parsed.mainType || null,
    dontPreconfigure: Boolean(parsed.dontPreconfigure),
    includes: Array.isArray(parsed.includes) ? parsed.includes : [],
    options: Array.isArray(parsed.options) ? parsed.options : [],
    diagnostics: diags,
    unsupported: [],
    broken_jumps: [],
    warnings: diags.filter((d) => d.severity !== 'error').map((d) => `${path.basename(d.file || '')}:${d.line} ${d.message}`),
    suggestions: [],
    command_count: 1,
    reason: parsed.ok
      ? ''
      : (parsed.error || (errDiag ? `${path.basename(errDiag.file || '')}(${errDiag.line},${errDiag.column}): ${errDiag.message}` : 'Kompilasi C# gagal.')),
  }
}

export function extractAkiwekSummaryMetadata(rawContent) {
  const txt = String(rawContent || '')
  const includes = []
  for (const line of txt.split(/\r?\n/)) {
    const m = line.trim().match(/^\/\/cs_include\s+"?([^"\r\n]+)"?$/i)
    if (m) includes.push(m[1].trim())
  }
  return {
    format: 'akiwek-cs',
    includes,
  }
}

export function getAkiwekQuestDataPath() {
  const gz = path.join(ROOT_DIR, 'docs', 'akiwek-scripts', 'QuestData.json.gz')
  if (fs.existsSync(gz)) return gz
  const raw = path.join(ROOT_DIR, 'docs', 'akiwek-scripts', 'QuestData.json')
  return fs.existsSync(raw) ? raw : ''
}

export function spawnAkiwekProcess({ scriptName, rawContent, hostUrl, token, optionsJson = '{}', questDataPath = '' }) {
  const root = getAkiwekLibraryDir()
  const cacheDir = path.join(root, '.cache')
  const qdPath = questDataPath || getAkiwekQuestDataPath()
  const { cmd, args } = getRunnerCommand([
    'run',
    '--scripts-root', root,
    '--cache-dir', cacheDir,
    '--script', String(scriptName || 'Script.cs'),
    '--host-url', hostUrl,
    '--token', token,
    '--options-json', typeof optionsJson === 'string' ? optionsJson : JSON.stringify(optionsJson || {}),
    ...(qdPath ? ['--quest-data', qdPath] : []),
    '--stdin',
  ])
  const child = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'] })
  child.stdin.end(String(rawContent || ''), 'utf8')
  return child
}
