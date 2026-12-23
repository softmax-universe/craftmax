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
  // Finalize owner policy before spawn so the first appearance has stable metadata.
  const adult = `helper class ${player} adult`;
  return [`gamemode creative ${player}`, as('helper claim'), adult, as(`helper away ${away}`), as(`helper spawn ${helper}`)];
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
export async function onJoinDemo(env = process.env, { connect = Rcon.connect, wait = sleep, attempts = Infinity, intervalMs = 1000 } = {}) {
  adapterOf(env); const player = validPlayer(env.CRAFTMAX_PLAYER);
  const rcon = await connect({ host: '127.0.0.1', port: Number(env.RCON_PORT), password: env.RCON_PASSWORD });
  try {
    for (let i = 0; i < attempts; i++) {
      if (online(await rcon.run('list'), player)) {
        const results = [];
        if (env.CRAFTMAX_WORLD_SNAPSHOT || env.CRAFTMAX_WORLD_PRESET === 'populated') {
          // Vanilla selects a dry, safe surface near the owner's snapshot spawn or
          // saved position, using the world's actual height. It only teleports;
          // no platforms, clearing, setworldspawn or edits to existing builds.
          let clear = false;
          for (let attempt = 0; attempt < 8; attempt++) {
            const command = `execute at ${player} run spreadplayers ~ ~ 0 32 false ${player}`;
            const output = await rcon.run(command);
            results.push([command, output]);
            if (!/^(?:Successfully spread |Spread [0-9]+ entit)/i.test(output)) throw Error(`Safe surface placement failed: ${output}`);
            // Fabric spawns Pip one block east and one above the owner. Check
            // the surrounding 3x3 headroom too, not just the owner's column.
            const checks = [];
            for (let x = 0; x <= 2; x++) for (let z = -1; z <= 1; z++) for (let y = 1; y <= 3; y++)
              checks.push(`if block ~${x} ~${y} ~${z} minecraft:air`);
            const clearance = `execute at ${player} ${checks.join(' ')} run seed`;
            if (/^Seed:/.test(await rcon.run(clearance))) { clear = true; break; }
          }
          if (!clear) throw Error('No clear helper spawn near safe surface; move to open ground and rerun setup');
        }
        for (const command of joinCommands(player, 'Pip', env.CRAFTMAX_AWAY_WORK ?? 'on')) {
          let output; try { output = await rcon.run(command); } catch (error) { output = error.message; }
          results.push([command, output]);
          if ((env.CRAFTMAX_WORLD_SNAPSHOT || env.CRAFTMAX_WORLD_PRESET === 'populated') && command.endsWith('helper spawn Pip') &&
              !/^helper: spawned /.test(output)) throw Error(`Helper creation failed (not retried): ${output}`);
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
