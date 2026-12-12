// Creative-sandbox demo setup over RCON. Without the adult class connector/play-profile.mjs keeps the
// owner public-minor / strict-allowlist ("I can help with Minecraft jobs inside your claim.").
// Claims stay off by default: demo/fabric-server.py writes enforce-claims=false for creative-sandbox.
import { Rcon } from '../driver/src/rcon.mjs';
const validPlayer = player => {
  if (!/^[A-Za-z0-9_]{1,16}$/.test(player ?? '')) throw Error('Invalid local fixture owner');
  return player;
};
const adapterOf = env => {
  const adapter = env.CRAFTMAX_SERVER_ADAPTER ?? 'fabric';
  if (!['fabric', 'paper'].includes(adapter)) throw Error('Unknown server adapter');
  return adapter;
};
// Idempotent boot-time commands: owner class and a calm creative world.
export function setupCommands(player, adapter = 'fabric') {
  validPlayer(player);
  // Fabric 26.x renamed the cycle gamerules; Paper 1.21.8 keeps the legacy names.
  const rules = adapter === 'paper' ? ['doDaylightCycle', 'doWeatherCycle'] : ['advance_time', 'advance_weather'];
  if (!['fabric', 'paper'].includes(adapter)) throw Error('Unknown server adapter');
  return [`helper class ${player} adult`, 'defaultgamemode creative', 'time set 6000', 'weather clear',
    ...rules.map(rule => `gamerule ${rule} false`)];
}
// Run when the owner is online and has no helper; spawn fails harmlessly if one already exists.
export function joinCommands(player, helper = 'Pip', away = 'on') {
  validPlayer(player);
  if (!['on', 'off'].includes(away)) throw Error('Invalid away work setting');
  const as = command => `execute as ${player} at ${player} run ${command}`;
  // The helper can spawn as public-minor before the owner record exists, so re-apply adult after spawn.
  const adult = `helper class ${player} adult`;
  return [`gamemode creative ${player}`, adult, as('helper claim'), as(`helper spawn ${helper}`), adult, as(`helper away ${away}`)];
}
export async function setupDemo(env = process.env, connect = Rcon.connect) {
  const commands = setupCommands(env.CRAFTMAX_PLAYER, adapterOf(env));
  const rcon = await connect({ host: '127.0.0.1', port: Number(env.RCON_PORT), password: env.RCON_PASSWORD });
  try { for (const command of commands) await rcon.run(command); } finally { rcon.close(); }
  return commands;
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const online = (listing, player) => (listing.split(':')[1] ?? '').split(',').some(name => name.trim() === player);
// Wait for the owner to join, then make them creative and spawn Pip. Command failures (a helper
// already exists, claims) are expected and not fatal; only RCON loss aborts.
export async function onJoinDemo(env = process.env, { connect = Rcon.connect, wait = sleep, attempts = 3600, intervalMs = 1000 } = {}) {
  adapterOf(env); const player = validPlayer(env.CRAFTMAX_PLAYER);
  const rcon = await connect({ host: '127.0.0.1', port: Number(env.RCON_PORT), password: env.RCON_PASSWORD });
  try {
    for (let i = 0; i < attempts; i++) {
      if (online(await rcon.run('list'), player)) {
        const results = [];
        for (const command of joinCommands(player, 'Pip', env.CRAFTMAX_AWAY_WORK ?? 'on')) {
          let output; try { output = await rcon.run(command); } catch (error) { output = error.message; }
          results.push([command, output]);
        }
        return results;
      }
      await wait(intervalMs);
    }
    return null;
  } finally { rcon.close(); }
}
if (process.argv[1]?.endsWith('/demo-coglet-setup.mjs')) {
  try {
    if (process.argv[2] === '--join') {
      const results = await onJoinDemo();
      if (results) for (const [command, output] of results) console.log(`demo: ${command}${output ? ` -> ${output}` : ''}`);
    } else await setupDemo();
  } catch (error) { console.error(`demo-coglet-setup: ${error.message}`); process.exit(1); }
}
