import { EventEmitter } from 'node:events'

const bus = new EventEmitter()
bus.setMaxListeners(100)

export function emitBotEvent(botId, eventName, payload) {
  bus.emit(`bot:${Number(botId)}`, { event: eventName, data: payload, ts: Date.now() })
}

export function emitUserEvent(userId, eventName, payload) {
  bus.emit(`user:${Number(userId)}`, { event: eventName, data: payload, ts: Date.now() })
}

export function subscribeBot(botId, handler) {
  const key = `bot:${Number(botId)}`
  bus.on(key, handler)
  return () => bus.off(key, handler)
}

export function subscribeUser(userId, handler) {
  const key = `user:${Number(userId)}`
  bus.on(key, handler)
  return () => bus.off(key, handler)
}

const streams = new Set()
let closing = false

export function openBotStream(res, botId, snapshot) {
  if (closing) return res.sendStatus(503)

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
  res.setHeader('Cache-Control', 'no-cache, no-transform')
  res.setHeader('Connection', 'keep-alive')
  res.setHeader('X-Accel-Buffering', 'no')

  let blockedTimer
  const drained = () => {
    clearTimeout(blockedTimer)
    blockedTimer = null
  }
  const write = (frame) => {
    // Allow a large frame to drain. Disconnect on further writes while blocked.
    // On reconnect, the next snapshot restores the latest state.
    if (res.destroyed || res.writableEnded || blockedTimer) return close(true)
    if (!res.write(frame)) {
      blockedTimer = setTimeout(() => close(true), 5000)
      blockedTimer.unref()
      res.once('drain', drained)
    }
  }
  const send = (event, data) => write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
  const unsubscribe = subscribeBot(botId, ({ event, data }) => send(event, data))
  const ping = setInterval(() => write(': ping\n\n'), 25_000)
  ping.unref()

  function close(destroy = false) {
    if (!streams.delete(close)) return
    clearInterval(ping)
    drained()
    res.off('drain', drained)
    unsubscribe()
    res.off('close', close)
    res.off('error', onError)
    if (destroy) res.destroy()
  }

  function onError() {
    close(true)
  }

  streams.add(close)
  res.once('close', close)
  res.once('error', onError)
  send('snapshot', snapshot)
}

export function closeBotStreams() {
  closing = true
  for (const close of streams) close(true)
}
