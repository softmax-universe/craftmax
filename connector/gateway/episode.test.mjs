import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { WebSocketServer } from 'ws'
import * as sdk from '@softmax-universe/aide'
import { opNames, validateParams } from '../../driver/src/schema.mjs'
import { aideName, registration } from '../capability-catalog.mjs'
import { Connector } from '../index.mjs'
import { endpoint, until, bodyId } from '../test/endpoint.mjs'
import { WireLogTracesShipper } from '../traces-shipper.mjs'
import { WireLog, validateSession } from '../wire-log.mjs'
import { CogentLink } from './cogent.mjs'
import { Gateway, Links, ownerId, relayUrl } from './gateway.mjs'

const example = (op) => JSON.parse(readFileSync(new URL(`../../spec/v0.1/examples/valid/event.${op}.json`, import.meta.url))).message
const send = (ws, frame) => ws.send(JSON.stringify(frame))

async function relay(t, episodesByToken) {
  const wss = new WebSocketServer({ host: '127.0.0.1', port: 0 })
  await once(wss, 'listening')
  t.after(async () => {
    for (const ws of wss.clients) ws.terminate()
    await new Promise((resolve) => wss.close(resolve))
  })
  const sockets = new Map()
  wss.on('connection', (ws) => {
    ws.once('message', (raw) => {
      const { auth: { token } } = JSON.parse(raw)
      sockets.set(token, ws)
      send(ws, { binding: { frontend_id: 'fixture-front', version: '2', max_message_bytes: 1048576 } })
      send(ws, { jsonrpc: '2.0', method: 'aide.presence', params: { present: true } })
      ws.on('message', (data) => {
        const msg = JSON.parse(data)
        if (!msg.method || !msg.id) return
        const result = msg.method === 'hello'
          ? { chat: { thread: 'test-thread', busy: false }, episode: episodesByToken.get(token) }
          : {}
        send(ws, { jsonrpc: '2.0', id: msg.id, result })
      })
    })
  })
  return { sockets, url: `http://127.0.0.1:${wss.address().port}` }
}

test('gateway ships each player’s events and keeps a delayed receipt with the episode that sent the action', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'craftmax-gateway-episode-'))
  const wireLogPath = join(dir, 'wire.jsonl')
  const log = new WireLog(wireLogPath, { recordEpisodes: true })
  const keys = Buffer.alloc(32, 7)
  const adaBody = bodyId(1)
  const bobBody = bodyId(2)
  const bodyOwners = new Map([[adaBody, ownerId(keys, 'Ada')], [bobBody, ownerId(keys, 'Bob')]])
  const adaEpisode = { appId: 'aide', traceId: 'ada-first', otelTraceId: 'a'.repeat(32) }
  const bobEpisode = { appId: 'aide', traceId: 'bob-only', otelTraceId: 'b'.repeat(32) }
  const secondEpisode = { appId: 'aide', traceId: 'ada-second', otelTraceId: 'c'.repeat(32) }
  const a = await endpoint(t, { hold: true, bodies: [adaBody, bobBody] })
  a.announce = (ws, body) => {
    const message = example('body.appeared')
    Object.assign(message.params, { body, seq: ++ws.seq, at: Date.now() })
    message.params.data.owner.player = bodyOwners.get(body)
    send(ws, message)
  }
  const { url, sockets } = await relay(t, new Map([
    ['ada-token-1', adaEpisode], ['bob-token', bobEpisode], ['ada-token-2', secondEpisode],
  ]))
  const links = new Links(null)
  const ada = { player: 'Ada', account: 'ada@test', workspace: 'ada' }
  links.put({ ...ada, token: 'ada-token-1' })
  links.put({ player: 'Bob', account: 'bob@test', workspace: 'bob', token: 'bob-token' })
  const connector = new Connector({
    servers: [a.config], wireLog: log,
    notificationEpisode: (event, taskEpisode) => gateway.notificationEpisode(event, taskEpisode),
  })
  const gateway = new Gateway({
    connector, links, playerKey: keys, log: () => {},
    bridge: ({ connector, workspace, token, chatBody, chatOwner }) => new CogentLink({
      sdk, craftmax: { registration, aideName, opNames, validateParams },
      connector, url: relayUrl(url, workspace), token, chatBody, chatOwner,
    }),
  })
  t.after(() => { gateway.stop(); log.close(); rmSync(dir, { recursive: true, force: true }) })
  gateway.start()
  await until(() => [ada, { player: 'Bob' }].every(({ player }) => gateway.playerStatus(player).cogent === 'ready'))
  const act = (token, body) => send(sockets.get(token), {
    jsonrpc: '2.0', id: token, method: 'act',
    params: { actuator: 'mc_stop', args: { body } },
  })
  const state = (body, task = null) => {
    const message = example('mc.state')
    Object.assign(message.params, { body, seq: ++a.latest.seq, at: Date.now() })
    message.params.data.owner.player = bodyOwners.get(body)
    message.params.data.task = task
    send(a.latest, message)
  }

  act('ada-token-1', adaBody)
  await until(() => a.applications.length === 1)
  const adaAction = a.applications[0]
  const read = () => readFileSync(wireLogPath, 'utf8').trim().split('\n').map(JSON.parse)
  state(adaBody)
  state(bobBody)
  await until(() => read().filter(row => row.payload.message.method === 'mc.state').length === 2)
  links.put({ ...ada, token: 'ada-token-2' })
  gateway.reconcile()
  await until(() => gateway.playerStatus('Ada').cogent === 'ready')
  state(adaBody, adaAction.id)
  state(bobBody, adaAction.id)
  state(adaBody)
  a.respond(a.latest, adaAction)
  await until(() => read().some(row => row.direction === 'to_runtime' && row.payload.message.id === adaAction.id))
  const rows = read()
  validateSession(rows)
  const events = []
  const shipper = new WireLogTracesShipper({
    wireLogPath,
    episode: { appId: 'aide', traceId: 'legacy-fallback' },
    sink: { record(event) { events.push(event); return true }, async flush() {} },
  })
  await shipper.shipOnce()
  assert.deepEqual(events.filter(event => event.body.eventType === 'mc.state')
    .map(event => [event.actorId, event.traceId]), [
    [adaBody, adaEpisode.traceId], [bobBody, bobEpisode.traceId],
    [adaBody, adaEpisode.traceId], [bobBody, `craftmax-${rows[0].session}`], [adaBody, secondEpisode.traceId],
  ])
  const [call, receipt] = events.filter(event => event.actionId === adaAction.id)
  assert.deepEqual([call.traceId, call.otelTraceId, receipt.traceId, receipt.parentSpanId],
    [adaEpisode.traceId, adaEpisode.otelTraceId, adaEpisode.traceId, call.spanId])
  assert.ok(events.filter(event => event.body.eventType === 'body.appeared')
    .every(event => event.appId === 'craftmax' && event.traceId === `craftmax-${rows[0].session}`))
})
