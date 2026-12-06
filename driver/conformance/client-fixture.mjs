// Owned disposable player integration for the unchanged shared suites.
// LAB authorization is fixture policy, not cogent-guard claim authority.
import assert from 'node:assert/strict';
import { readFileSync, appendFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { playerFixture } from './player-fixture.mjs';
import { until } from './fixture.mjs';
const expand = p => p.replace(/^~(?=\/)/, homedir());
export async function clientFixture(t, config, connectionOptions = {}) {
  if (process.env.CRAFTMAX_CLIENT_CONFORMANCE !== 'yes') throw new Error('client conformance requires the owned disposable launcher');
  let f;
  const lines = [];
  f = await playerFixture(t, {
    port: Number(process.env.MC_PORT ?? config.minecraft.port),
    upstreamDirectory: process.env.CLIENT_UPSTREAM_DIRECTORY,
    ownerName: 'Owner', username: 'ClientProof', connectionOptions: { pace: true, ...connectionOptions },
    async reset(actor, rig) {
      // Match the shared work-face reach without giving a walker flight.
      await rig.r.run('tp ClientProof 2.5 78 0.5');
      await until(() => Math.abs(actor.bot.entity.position.x - 2.5) < .1);
      await rig.o.bot.look(Math.PI, 0, true);
      // A player has a view direction; normalize it towards the shared work face,
      // just as position and selected inventory are normalized by playerFixture.
      const V = actor.bot.entity.position.constructor;
      await actor.bot.lookAt(new V(4.5, 78.5, .5), true);
    },
    rcon: { port: Number(process.env.RCON_PORT ?? config.rcon.port), password: process.env.RCON_PASSWORD ?? readFileSync(expand(process.env.RCON_PASSWORD_FILE ?? config.rcon.password_file), 'utf8').trim() },
    authorize(request) {
      const a = request.params.args;
      if (['mc.stop', 'mc.reply', 'mc.query'].includes(request.method) || a.player) return true;
      if (request.method === 'mc.pickup' && a.x === undefined) return true;
      const radius = request.method === 'mc.goto' ? 24 : 8;
      return Math.abs(a.x) < radius && Math.abs(a.z) < radius ? true : 'not_in_claim';
    },
    async reply({ text, signal }) {
      if (text !== 'Still available during a task.') return { code: 'moderation_dropped' };
      signal.throwIfAborted();
      await f.r.run(`tellraw Owner ${JSON.stringify({ text })}`);
      await until(() => lines.includes(text));
      return { shown: text, moderation: 'passed' };
    },
    onSession(session) {
      const close = session.close.bind(session);
      let resting;
      session.close = () => resting ??= close().then(async () => {
        // Notify the real owner only after the old executor has released. This
        // private lifecycle delivery is not an action or a synthetic stop result.
        await f.r.run(`tellraw Owner ${JSON.stringify({ text: 'ClientProof is resting.' })}`);
      });
      // Record actual settled session outcomes, including disconnected work which
      // cannot be delivered over a destroyed socket. No synthesized results.
      const act = session.act.bind(session);
      session.act = async request => {
        const result = await act(request);
        if (process.env.CRAFTMAX_ACTION_LOG) appendFileSync(process.env.CRAFTMAX_ACTION_LOG, JSON.stringify({ id: request.id, method: request.method, result }) + '\n');
        return result;
      };
    },
  });
  assert.match(await f.r.run('cogent status ClientProof'), /cogent=true frozen=false/);
  assert.match(await f.r.run('cogent status Owner'), /cogent=false/);
  f.o.bot.on('messagestr', text => lines.push(text));
  process.env.CRAFTMAX_PROXY_URL = f.endpoint.url;
  process.env.ADAPTER_TOKEN = f.endpoint.token;
  return f;
}
