import assert from 'node:assert/strict'
import { spawn, execFile } from 'node:child_process'
import net from 'node:net'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import {
  HOST,
  STARTUP_DEADLINE_MS,
  SUITE_BUDGET_MS,
  pidAlive,
  playCourse,
  portListening,
  reapChild,
  runCourse
} from './run.mjs'

test('loopback course smoke joins and walks, then reaps the child', { timeout: SUITE_BUDGET_MS }, async (t) => {
  const started = Date.now()
  const report = await runCourse()
  assert.equal(report.ok, true, report.error)
  assert.equal(report.host, HOST)
  assert.ok(Number.isInteger(report.port) && report.port > 0)
  assert.equal(report.evidence, 'flying-squid-path-only')
  assert.ok(report.cold_start_ms < STARTUP_DEADLINE_MS, `cold start ${report.cold_start_ms}ms`)
  assert.ok(report.suite_ms < SUITE_BUDGET_MS, `suite ${report.suite_ms}ms`)
  assert.ok(Array.isArray(report.course.end))
  assert.ok(!pidAlive(report.pid), `leaked pid ${report.pid}`)
  assert.equal(await portListening(report.port), false)
  t.diagnostic(`cold_start_ms=${report.cold_start_ms} suite_ms=${report.suite_ms} elapsed=${Date.now() - started}`)
})

test('real course path deadline reaps server and socket', async () => {
  const report = await runCourse({ pathDeadlineMs: 1 })
  assert.equal(report.ok, false)
  assert.match(report.error, /path deadline/)
  assert.equal(pidAlive(report.pid), false)
  assert.equal(await portListening(report.port), false)
})

test('startup deadline kills a hung child before the 60s budget', async () => {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
    stdio: ['ignore', 'pipe', 'pipe']
  })
  const report = await runCourse({
    child,
    startupDeadlineMs: 400
  })
  assert.equal(report.ok, false)
  assert.match(report.error, /startup deadline/)
  assert.ok(!pidAlive(child.pid), `leaked hung pid ${child.pid}`)
  assert.ok(report.suite_ms < 5000, `hung cleanup ${report.suite_ms}ms`)
})

test('reapChild SIGKILLs a process that ignores SIGTERM', async () => {
  const child = spawn(process.execPath, ['-e', `
    process.on('SIGTERM', () => {})
    setInterval(() => {}, 1000)
    process.stdout.write('ready\\n')
  `], { stdio: ['ignore', 'pipe', 'pipe'] })
  await new Promise((resolve, reject) => {
    child.stdout.once('data', resolve)
    child.once('error', reject)
    child.once('exit', (code, signal) => reject(new Error(`exit ${code}/${signal}`)))
  })
  const pid = child.pid
  assert.equal(pidAlive(pid), true)
  const reaped = await reapChild(child, { termMs: 200, killMs: 500 })
  assert.equal(reaped.alive, false)
  assert.equal(pidAlive(pid), false)
  assert.equal(reaped.signal, 'SIGKILL')
})

test('silent peer hits join deadline and closes the client socket', async () => {
  const sockets = new Set()
  const server = net.createServer((socket) => {
    sockets.add(socket)
    socket.on('data', () => {})
    socket.on('close', () => sockets.delete(socket))
  })
  await new Promise((resolve) => server.listen(0, HOST, resolve))
  try {
    await assert.rejects(playCourse({ host: HOST, port: server.address().port, version: '1.21.4' },
      { joinDeadlineMs: 150 }), /join deadline/)
    await new Promise((resolve) => setTimeout(resolve, 50))
    assert.equal(sockets.size, 0)
  } finally {
    for (const socket of sockets) socket.destroy()
    await new Promise((resolve) => server.close(resolve))
  }
})

test('standalone smoke exits naturally within budget (no forced exit)', { timeout: SUITE_BUDGET_MS }, async () => {
  const { stdout } = await promisify(execFile)(process.execPath,
    [fileURLToPath(new URL('./run.mjs', import.meta.url))], { timeout: SUITE_BUDGET_MS })
  assert.equal(JSON.parse(stdout).ok, true)
})

test('playCourse join deadline does not leave the bot hanging', async () => {
  await assert.rejects(
    playCourse({ host: HOST, port: 1, version: '1.21.4' }, { joinDeadlineMs: 300, pathDeadlineMs: 300 }),
    /join deadline|ECONNREFUSED/
  )
})
