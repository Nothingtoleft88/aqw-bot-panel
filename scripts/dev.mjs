import { spawn } from 'node:child_process'

const isWin = process.platform === 'win32'
const server = spawn(process.execPath, ['--watch', 'server/index.js'], { stdio: 'inherit' })
const vite = spawn(isWin ? 'npx.cmd' : 'npx', ['vite'], { stdio: 'inherit', shell: isWin })

function cleanup() {
  server.kill()
  vite.kill()
  process.exit(0)
}

process.on('SIGINT', cleanup)
process.on('SIGTERM', cleanup)
server.on('exit', (code) => {
  if (code && code !== 0) {
    vite.kill()
    process.exit(code)
  }
})
