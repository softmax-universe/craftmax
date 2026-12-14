import { Rcon } from '../../driver/src/rcon.mjs';
import { until } from './runner.mjs';

const xyz = p => ['x','y','z'].map(k => {
  if (!Number.isFinite(p?.[k]) || Math.abs(p[k]) > 30000000) throw Error('Invalid fixture coordinate');
  return p[k];
}).join(' ');
const matches = response => /Test passed|test passed/i.test(response);
export async function openPlayer({ config, signal, watch, add, env = process.env }) {
  const name = config.playerName ?? env.CRAFTMAX_PLAYER;
  if (!/^[A-Za-z0-9_]{1,16}$/.test(name ?? '')) throw Error('Set CRAFTMAX_PLAYER or config.playerName');
  const port = Number(config.rconPort ?? env.RCON_PORT);
  const mcPort = Number(config.mcPort ?? env.MC_PORT);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535 || (!watch && (!Number.isSafeInteger(mcPort) || mcPort < 1 || mcPort > 65535)))
    throw Error('Set valid RCON_PORT and MC_PORT (ViaProxy for headless Fabric)');
  const rcon = await Rcon.connect({ host: '127.0.0.1', port, password: env.RCON_PASSWORD, signal, timeoutMs: 5000 });
  let owner;
  try {
    if (!watch) {
      const { joinOwner } = await import('../../driver/src/owner.mjs');
      owner = await joinOwner({ host: '127.0.0.1', port: mcPort, username: name, signal, endClientTicks: true });
    }
    const list = await rcon.run('list');
    if (!(list.split(':')[1] ?? '').split(',').some(n => n.trim() === name)) throw Error('Configured owner must be online');
    const run = command => {
      signal.throwIfAborted();
      return rcon.run(command, () => !signal.aborted);
    };
    return {
      async requireHelper(helper, ctx) {
        const o = await ctx.observe();
        if (!o.bodies?.some(b => {
          const name = b.name ?? b.data?.name;
          return b.live !== false && (name === helper || name === '[AI] ' + helper);
        })) throw Error(`Spawn owned helper ${helper} before multi-helper episode`);
      },
      async gaze(pos, ctx) {
        // Drive the real owner pose. The adapter, not this harness, computes
        // looking_at; no fabricated world.observation is injected into the guest.
        const observed = await ctx.observe();
        let ownerPos = observed.state?.data?.owner?.pos ?? observed.state?.data?.owner?.snapshot?.pos;
        if (!ownerPos) throw Error('Owner position unavailable');
        const distance = Math.hypot(ownerPos.x-pos.x, ownerPos.z-pos.z);
        if (distance > 10 || distance < 2) {
          const vantage = { x: pos.x - 4, y: pos.y + 1, z: pos.z };
          await run(`tp ${name} ${xyz(vantage)}`);
          ownerPos = await until(async () => {
            const owner = (await ctx.observe()).state?.data?.owner;
            const now = owner?.pos ?? owner?.snapshot?.pos;
            return now && Math.hypot(now.x-vantage.x, now.z-vantage.z) < 1 && now;
          }, ctx);
        }
        const center = { x: pos.x + .5, y: pos.y + (pos.y < ownerPos.y ? .99 : .5), z: pos.z + .5 };
        await run(`execute as ${name} at ${name} anchored eyes run tp @s ~ ~ ~ facing ${xyz(center)}`);
        await ctx.wait(async () => {
          const o = await ctx.observe();
          const gaze = o.state?.data?.owner?.snapshot?.looking_at;
          return gaze && ['x','y','z'].every(k => gaze[k] === pos[k]);
        });
        add('gaze_grounded', { looking_at: pos, source: 'adapter-owner-snapshot' });
      },
      async move(delta, ctx) {
        const o = await ctx.observe(), pos = o.state?.data?.owner?.pos;
        if (!pos) throw Error('Owner position unavailable');
        const target = Object.fromEntries(['x','y','z'].map(k => [k, pos[k]+delta[k]]));
        await run(`tp ${name} ${xyz(target)}`);
        await until(async () => {
          const now = (await ctx.observe()).state?.data?.owner?.pos;
          // A grounded owner can fall before the next snapshot after an upward
          // teleport; only those waypoints ignore vertical convergence.
          return now && Math.hypot(now.x-target.x, delta.y > 0 ? 0 : now.y-target.y, now.z-target.z) < 1;
        }, ctx);
        // Require the actual helper to converge on each waypoint, not just the
        // owner teleport ACK. This catches follow falling idle after one step.
        await ctx.wait(async () => {
          const data = (await ctx.observe()).state?.data;
          const now = data?.pos, ownerPos = data?.owner?.pos ?? data?.owner?.snapshot?.pos;
          return now && ownerPos && Math.hypot(now.x-ownerPos.x,now.y-ownerPos.y,now.z-ownerPos.z) <= 4;
        });
        add('owner_moved', { target, source: 'rcon+adapter' });
      },
      async assertBlock(pos, block) {
        if (!/^minecraft:[a-z0-9_]+$/.test(block)) throw Error('Invalid block predicate');
        if (!matches(await run(`execute if block ${xyz(pos)} ${block}`))) throw Error(`RCON block mismatch at ${xyz(pos)}: expected ${block}`);
      },
      setAir(pos) { return run(`setblock ${xyz(pos)} minecraft:air`); },
      async close() { owner?.quit(); rcon.close(); },
    };
  } catch (error) { owner?.quit(); rcon.close(); throw error; }
}
