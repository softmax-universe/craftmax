// HUD writes are idempotent projections, so a dropped reply may be retried once.
import { Rcon } from '../../driver/src/rcon.mjs';
export function hudRconSender(config, connect = options => Rcon.connect(options)) {
  return async (command, admit) => {
    // One RCON packet/Brigadier command only. Labels are sanitized by hud.mjs;
    // quotes/backslashes stay literal inside the adapter's greedy args string.
    if (/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(command) || !command.isWellFormed()) throw Error('Invalid HUD command');
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!admit()) throw Error('HUD helper not live');
      let rcon, response;
      try {
        rcon = await connect({ ...config, timeoutMs: 3000 });
        if (!admit()) throw Error('HUD helper not live');
        response = (await rcon.run(command, admit)).trim();
      } catch (error) {
        if (attempt === 1 || !admit()) throw error;
        continue;
      } finally { rcon?.close(); }
      // Deterministic command refusals are not transient transport failures.
      if (response && response !== 'helper: HUD updated') throw Error('HUD command rejected');
      return;
    }
  };
}
