import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import net from 'node:net'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const require = createRequire(import.meta.url)
const mineflayer = require('mineflayer')
const { pathfinder, Movements, goals } = require('mineflayer-pathfinder')

export const PROTOCOL = '1.21.4'
export const HOST = '127.0.0.1'
export const SUITE_BUDGET_MS = 60_000
export const STARTUP_DEADLINE_MS = 20_000
export const JOIN_DEADLINE_MS = 15_000
export const PATH_DEADLINE_MS = 15_000
export const HERE = path.dirname(fileURLToPath(import.meta.url))
export const RUNNER = fileURLToPath(import.meta.url)

const LOOPBACK = new Set(['127.0.0.1', '::1', 'localhost'])

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return err.code === 'EPERM'
  }
}

export async function portListening(port, host = HOST) {
  if (!Number.isInteger(port) || port < 1) return false
  return await new Promise((resolve) => {
    const sock = net.connect({ host, port })
    const done = (up) => {
      sock.removeAllListeners()
      sock.destroy()
      resolve(up)
    }
    sock.once('connect', () => done(true))
    sock.once('error', () => done(false))
  })
}

export async function reapChild(child, { termMs = 2000, killMs = 1000 } = {}) {
  const pid = child?.pid
  const finished = () => child.exitCode !== null || child.signalCode !== null
  const waitExit = (ms) => Promise.race([
    finished() ? Promise.resolve() : once(child, 'exit').then(() => {}),
    sleep(ms)
  ])
  if (child && !finished()) {
    try { child.kill('SIGTERM') } catch {}
    await waitExit(termMs)
  }
  if (pidAlive(pid) || (child && !finished())) {
    try { child.kill('SIGKILL') } catch {}
    try { process.kill(pid, 'SIGKILL') } catch {}
    await waitExit(killMs)
  }
  try { child?.stdout?.destroy() } catch {}
  try { child?.stderr?.destroy() } catch {}
  return { pid, alive: pidAlive(pid), exitCode: child?.exitCode, signal: child?.signalCode }
}

function withDeadline(promise, ms, label) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} deadline ${ms}ms`)), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

function parseReady(line) {
  const trimmed = line.trim()
  if (!trimmed.startsWith('{')) return null
  const msg = JSON.parse(trimmed)
  if (msg.ready !== true) throw new Error('server did not report ready')
  if (!LOOPBACK.has(msg.host)) throw new Error(`refusing non-loopback host ${msg.host}`)
  const port = Number(msg.port)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('invalid listen port')
  return {
    host: HOST,
    port,
    version: String(msg.version || PROTOCOL),
    listen_ms: Number(msg.listen_ms) || 0
  }
}

export function spawnServerChild({ execPath = process.execPath, args, env } = {}) {
  const child = spawn(execPath, args ?? [RUNNER, '--serve'], {
    cwd: HERE,
    env: { ...process.env, ...env, CRAFTMAX_FLYING_SQUID_SERVE: '1' },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  child.stderrTail = ''
  child.stderr?.on('data', (chunk) => {
    child.stderrTail = `${child.stderrTail}${chunk}`.slice(-4000)
  })
  return child
}

export async function waitReady(child, deadlineMs = STARTUP_DEADLINE_MS) {
  let cleanup = () => {}
  try {
  return await withDeadline(new Promise((resolve, reject) => {
    let buf = ''
    const onData = (chunk) => {
      buf += String(chunk)
      let idx
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx)
        buf = buf.slice(idx + 1)
        try {
          const ready = parseReady(line)
          if (!ready) continue
          child.stdout.off('data', onData)
          child.off('error', onError)
          child.off('exit', onExit)
          resolve(ready)
          return
        } catch (err) {
          child.stdout.off('data', onData)
          child.off('error', onError)
          child.off('exit', onExit)
          reject(err)
          return
        }
      }
    }
    const onError = (err) => reject(err)
    const onExit = (code, signal) => {
      reject(new Error(`server exited before ready code=${code} signal=${signal} ${child.stderrTail}`))
    }
    cleanup = () => {
      child.stdout.off('data', onData)
      child.off('error', onError)
      child.off('exit', onExit)
    }
    child.stdout.on('data', onData)
    child.once('error', onError)
    child.once('exit', onExit)
  }), deadlineMs, 'startup')
  } finally { cleanup() }
}

async function waitStandable(bot, ms) {
  const start = Date.now()
  while (Date.now() - start < ms) {
    const pos = bot.entity?.position
    if (pos) {
      const below = bot.blockAt(pos.floored().offset(0, -1, 0))
      if (below && below.boundingBox === 'block') return below
    }
    await sleep(50)
  }
  throw new Error('timeout waiting for standable block')
}

export async function playCourse(ready, {
  joinDeadlineMs = JOIN_DEADLINE_MS,
  pathDeadlineMs = PATH_DEADLINE_MS
} = {}) {
  const bot = mineflayer.createBot({
    host: ready.host,
    port: ready.port,
    username: 'CourseBot',
    version: ready.version,
    auth: 'offline',
    hideErrors: true
  })
  let clientEnded = false
  bot.once('end', () => { clientEnded = true })
  const endBot = async () => {
    if (clientEnded) return
    // Keep upstream end listeners installed until socket closure: physics uses
    // that event to clear its simulation interval.
    const ended = new Promise((resolve) => bot.once('end', resolve))
    try { bot.pathfinder?.stop() } catch {}
    try { bot.quit('done') } catch {}
    try { bot._client?.socket?.destroy() } catch {}
    await withDeadline(ended, 1000, 'client cleanup')
    bot.removeAllListeners()
  }
  try {
    const spawned = once(bot, 'spawn')
    bot.once('error', (err) => spawned.catch(() => {}))
    await withDeadline(Promise.race([
      spawned,
      once(bot, 'error').then(([err]) => { throw err })
    ]), joinDeadlineMs, 'join')
    bot.loadPlugin(pathfinder)
    const movements = new Movements(bot)
    movements.canDig = false
    movements.allow1by1towers = false
    movements.scafoldingBlocks = []
    bot.pathfinder.setMovements(movements)
    await waitStandable(bot, Math.min(5000, joinDeadlineMs))
    const start = bot.entity.position.clone()
    const dest = start.offset(8, 0, 0)
    await withDeadline(
      bot.pathfinder.goto(new goals.GoalNear(dest.x, dest.y, dest.z, 2)),
      pathDeadlineMs,
      'path'
    )
    const end = bot.entity.position.clone()
    const remaining = end.distanceTo(dest)
    if (remaining > 2.5) throw new Error(`path unfinished remaining=${remaining.toFixed(2)}`)
    if (start.distanceTo(end) < 4) throw new Error('bot did not move along the course')
    return { start: start.toArray(), end: end.toArray(), remaining }
  } finally {
    await endBot()
  }
}

export async function runCourse(opts = {}) {
  const suiteStarted = Date.now()
  const child = opts.child ?? spawnServerChild(opts)
  const pid = child.pid
  let ready
  let report
  const onSignal = () => {
    reapChild(child).finally(() => process.exit(143))
  }
  process.once('SIGTERM', onSignal)
  process.once('SIGINT', onSignal)
  try {
    ready = await waitReady(child, opts.startupDeadlineMs ?? STARTUP_DEADLINE_MS)
    const coldStartMs = Date.now() - suiteStarted
    const course = opts.skipCourse ? { skipped: true } : await playCourse(ready, opts)
    report = {
      ok: true,
      host: ready.host,
      port: ready.port,
      pid,
      cold_start_ms: coldStartMs,
      suite_ms: Date.now() - suiteStarted,
      course,
      evidence: 'flying-squid-path-only'
    }
  } catch (err) {
    report = {
      ok: false,
      error: err.message,
      port: ready?.port ?? null,
      pid,
      suite_ms: Date.now() - suiteStarted,
      stderr: child.stderrTail || '',
      evidence: 'flying-squid-path-only'
    }
  } finally {
    const reaped = await reapChild(child)
    process.off('SIGTERM', onSignal)
    process.off('SIGINT', onSignal)
    const leaks = []
    if (reaped.alive) leaks.push(`child pid ${pid} still alive after reap`)
    if (ready?.port && await portListening(ready.port)) {
      leaks.push(`listen port ${ready.port} still open after reap`)
    }
    if (leaks.length) {
      const leak = leaks.join('; ')
      if (report?.ok) throw new Error(leak)
      report.error = `${report.error}; ${leak}`
    }
  }
  report.suite_ms = Date.now() - suiteStarted
  return report
}

function smokeOptions() {
  const defaults = require('flying-squid/config/default-settings.json')
  return {
    ...defaults,
    motd: 'craftmax flying-squid smoke',
    host: HOST,
    port: 0,
    'max-players': 2,
    'online-mode': false,
    logging: false,
    worldFolder: undefined,
    generation: { name: 'grass_field', options: {} },
    kickTimeout: 10_000,
    'view-distance': 2,
    'max-entities': 16,
    version: PROTOCOL
  }
}

async function runServe() {
  const flyingSquid = require('flying-squid')
  const started = Date.now()
  const serv = flyingSquid.createMCServer(smokeOptions())
  await serv.waitForReady(STARTUP_DEADLINE_MS)
  const addr = serv._server?.socketServer?.address()
  const host = addr?.address
  if (!LOOPBACK.has(host) && host !== '0.0.0.0' && host !== '::') {
    throw new Error(`server bound non-loopback ${host}`)
  }
  if (host === '0.0.0.0' || host === '::') {
    await serv.destroy()
    throw new Error(`refusing wildcard bind ${host}`)
  }
  const port = serv.listeningPort ?? addr?.port
  process.stdout.write(`${JSON.stringify({
    ready: true,
    host: HOST,
    port,
    version: PROTOCOL,
    pid: process.pid,
    listen_ms: Date.now() - started
  })}\n`)
  let stopping = false
  const stop = async () => {
    if (stopping) return
    stopping = true
    setTimeout(() => process.exit(0), 800).unref()
    try { await serv.destroy() } catch {}
    process.exit(0)
  }
  process.on('SIGTERM', stop)
  process.on('SIGINT', stop)
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === RUNNER
if (isMain && process.argv.includes('--serve')) {
  runServe().catch((err) => {
    console.error(err)
    process.exit(1)
  })
} else if (isMain) {
  runCourse().then((report) => {
    console.log(JSON.stringify(report, null, 2))
    if (report.suite_ms >= SUITE_BUDGET_MS) {
      console.error(`suite wall ${report.suite_ms}ms exceeds ${SUITE_BUDGET_MS}ms`)
      process.exit(1)
    }
    process.exitCode = report.ok ? 0 : 1
  }).catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
