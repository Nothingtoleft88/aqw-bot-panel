import net from 'node:net'
import zlib from 'node:zlib'
import { EventEmitter } from 'node:events'

function escapeXmlCdata(str) {
  return String(str ?? '').replaceAll(']]>', ']]]]><![CDATA[>')
}

/**
 * Null-byte (\x00) delimited SmartFoxServer 1.x TCP client.
 * Handles chunk reassembly, XML handshake (verChk -> rndK -> login), and %xt% messages.
 */
export class SmartFoxClient extends EventEmitter {
  constructor(options = {}) {
    super()
    this.host = options.host
    this.port = Number(options.port || 5588)
    this.zone = options.zone || process.env.SFS_ZONE || 'zone_master'
    this.version = options.version || process.env.SFS_VERSION || '157'
    this.gameVersion = options.gameVersion || process.env.SFS_GAME_VERSION || '5.31'
    this.nickPrefix = options.nickPrefix || process.env.SFS_NICK_PREFIX || 'SPIDER#0001'
    this.connectTimeoutMs = Number(options.connectTimeoutMs || 15000)
    this.socket = null
    this.buffer = ''
    this.connected = false
    this.loggedIn = false
    this.closedByCaller = false
    this.randomKey = null
  }

  connect() {
    if (this.socket && !this.socket.destroyed) {
      return Promise.reject(new Error('Koneksi SmartFox sudah dibuat.'))
    }
    this.closedByCaller = false
    this.connected = false
    this.buffer = ''
    this.randomKey = null
    this.loggedIn = false

    return new Promise((resolve, reject) => {
      const socket = net.createConnection({ host: this.host, port: this.port })
      socket.setEncoding('utf8')
      socket.setKeepAlive(true, 15000)
      this.socket = socket

      const timer = setTimeout(() => {
        reject(new Error(`Timeout koneksi TCP ke ${this.host}:${this.port}`))
        socket.destroy()
      }, this.connectTimeoutMs)

      socket.on('connect', () => {
        clearTimeout(timer)
        if (this.socket !== socket || socket.destroyed) return
        this.connected = true
        this.emit('connected')
        this.sendRaw(`<msg t='sys'><body action='verChk' r='0'><ver v='${this.version}' /></body></msg>`)
        resolve()
      })

      socket.on('data', (chunk) => {
        if (this.socket === socket) this._handleChunk(chunk)
      })

      socket.on('error', (err) => {
        clearTimeout(timer)
        reject(err)
        if (this.socket === socket && this.listenerCount('error')) this.emit('error', err)
      })

      socket.on('close', (hadError) => {
        clearTimeout(timer)
        reject(new Error('Socket ditutup sebelum tersambung.'))
        if (this.socket !== socket) return
        this.socket = null
        this.connected = false
        this.loggedIn = false
        this.emit('close', { hadError, closedByCaller: this.closedByCaller })
      })
    })
  }

  sendRaw(message) {
    if (!this.connected || !this.socket || this.socket.destroyed || !this.socket.writable) return false
    const frame = message.endsWith('\0') ? message : `${message}\0`
    this.socket.write(frame)
    return true
  }

  sendXt(cmd, roomId = -1, ...args) {
    const values = [cmd, roomId, ...args].map(String)
    if (!this.connected || values.some((value) => /[%\x00]/.test(value))) return false
    const parts = ['%xt%zm%', cmd, '%', String(roomId), '%']
    if (args.length > 0) {
      parts.push(values.slice(2).join('%'), '%')
    }
    const packet = parts.join('')
    this.emit('tx', packet)
    return this.sendRaw(packet)
  }

  sendLogin(username, token) {
    const nick = `${this.nickPrefix}~${username}~${this.gameVersion}`
    // Never emit token value in tx logs
    this.emit('tx', `<msg t='sys'><body action='login' r='0'><login z='${this.zone}'><nick>${nick}</nick><pword>[REDACTED]</pword></login></body></msg>`)
    return this.sendRaw(
      `<msg t='sys'><body action='login' r='0'><login z='${this.zone}'><nick><![CDATA[${escapeXmlCdata(nick)}]]></nick><pword><![CDATA[${escapeXmlCdata(token)}]]></pword></login></body></msg>`,
    )
  }

  destroy() {
    this.closedByCaller = true
    this.connected = false
    this.loggedIn = false
    if (this.socket && !this.socket.destroyed) {
      this.socket.end()
      this.socket.destroy()
    }
  }

  _handleChunk(chunk) {
    this.buffer += chunk
    if (this.buffer.length > 8 * 1024 * 1024) {
      this.socket?.destroy(new Error('Frame SmartFox melebihi batas ukuran.'))
      return
    }
    let nulIdx = this.buffer.indexOf('\0')
    while (nulIdx !== -1) {
      const frame = this.buffer.slice(0, nulIdx).trim()
      this.buffer = this.buffer.slice(nulIdx + 1)
      if (frame) this._dispatchFrame(frame)
      nulIdx = this.buffer.indexOf('\0')
    }
  }

  _dispatchFrame(frame, depth = 0) {
    this.emit('rx', frame)

    // AQW compresses large XML/JSON/XT frames as 'Z' + base64(zlib_deflate(payload))
    if (depth === 0 && frame.length > 4 && frame[0] === 'Z') {
      const payload = frame.slice(1)
      try {
        const buf = Buffer.from(payload, 'base64')
        let inflated
        try {
          inflated = zlib.inflateSync(buf, { maxOutputLength: 16 * 1024 * 1024 }).toString('utf8')
        } catch {
          inflated = zlib.inflateRawSync(buf, { maxOutputLength: 16 * 1024 * 1024 }).toString('utf8')
        }
        const trimmed = inflated.replace(/\0+$/, '').trim()
        if (trimmed) {
          this.emit('decompressed', { compressedLen: frame.length, rawLen: trimmed.length })
          this._dispatchFrame(trimmed, depth + 1)
          return
        }
      } catch {
        // Not a zlib frame — continue normal dispatch
      }
    }

    if (frame.startsWith('<')) {
      this._handleXml(frame)
      return
    }

    if (frame.startsWith('%xt%')) {
      const parts = frame.split('%').slice(2)
      if (parts.length && parts[parts.length - 1] === '') parts.pop()
      const cmd = parts[0] || ''
      const roomId = parts[1] || '-1'
      const args = parts.slice(2)
      this.emit('xt', { cmd, roomId, args, raw: frame })
      return
    }

    if (frame.startsWith('{')) {
      try {
        const json = JSON.parse(frame)
        this.emit('json', json)
      } catch (err) {
        this.emit('json_error', { len: frame.length, message: err.message })
        this.emit('unknown', frame)
      }
      return
    }

    this.emit('unknown', frame)
  }

  _handleXml(xml) {
    if (xml.includes("action='apiOK'") || xml.includes('action="apiOK"')) {
      this.emit('apiOK')
      return
    }

    if (xml.includes("action='apiKO'") || xml.includes('action="apiKO"')) {
      this.emit('apiKO', xml)
      return
    }

    const keyMatch = xml.match(/<k>([^<]+)<\/k>/)
    if (keyMatch) {
      this.randomKey = keyMatch[1]
      this.emit('rndK', this.randomKey)
      return
    }

    if (xml.includes("action='joinOK'") || xml.includes('action="joinOK"')) {
      const rMatch = xml.match(/r=['"](\d+)['"]/)
      this.emit('joinOK', { roomId: rMatch ? Number(rMatch[1]) : 1, xml })
      return
    }

    this.emit('xml', xml)
  }
}
