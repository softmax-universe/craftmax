// Opt-in, read-only second-client evidence. Never sends input or retries a dig.
import { performance } from 'node:perf_hooks';
import { watchNativeBlocks } from './native-block-changes.mjs';
import { attachGuard } from './guard.mjs';

const air = name => ['air', 'cave_air', 'void_air'].includes(name);
const same = (a, b) => a && b && ['x','y','z'].every(k => a[k] === b[k]);
export const dimensionOf = bot => ({overworld:'minecraft:overworld',the_nether:'minecraft:the_nether',the_end:'minecraft:the_end'}[bot.game?.dimension] ?? bot.game?.dimension);

export function createSecondView(actor, observer) {
  if (!observer || observer === actor || observer._client === actor._client || !observer._client || !observer.entity) throw new Error('separate spawned observer client required');
  return {
    begin(target) {
      const dimension = dimensionOf(actor), observerDimension = dimensionOf(observer);
      let invalid = false, update = null, ended = false;
      const live = bot => bot._client?.state === 'play' && bot._client.ended !== true && bot.entity && bot.health !== 0;
      if (!live(actor) || !live(observer)) return null;
      const read = () => observer.blockAt(new observer.entity.position.constructor(target.x,target.y,target.z));
      const initial = read();
      // A missing scan/chunk cell is unknown, never air. Both clients must start
      // with the exact solid cell in the same explicitly known dimension.
      if (typeof dimension !== 'string' || dimension !== observerDimension || !initial || !same(initial.position,target) || initial.name !== target.block || air(initial.name)) return null;
      const gone = () => { invalid = true; };
      const unwatch = watchNativeBlocks(observer, packet => {
        if (!same(packet.location,target)) return;
        const name = observer.registry?.blocksByStateId[packet.type]?.name;
        update = { name, at: performance.now() };
        // An explicit solid/unknown answer after submission is a refusal. A later
        // air packet cannot erase rejection or authorize another mutation.
        if (!air(name)) invalid = true;
      });
      for (const bot of [actor,observer]) for (const event of ['end','death','respawn']) bot.on(event,gone);
      const guard = attachGuard(actor,gone,{kind:'dig',...target,expectedBlock:target.block});
      const started = performance.now();
      const current = () => {
        if (ended || invalid || !live(actor) || !live(observer) || dimensionOf(actor) !== dimension || dimensionOf(observer) !== dimension) return false;
        const block = read();
        return !!(block && same(block.position,target) && update && update.at >= started && air(update.name) && air(block.name));
      };
      return {
        current,
        async confirm({ expiresAt, valid }) {
          try {
            while (true) {
              if (ended || invalid || !live(actor) || !live(observer) || performance.now() >= expiresAt || !valid() || dimensionOf(actor) !== dimension || dimensionOf(observer) !== dimension) return false;
              const block = read();
              if (!block || !same(block.position,target)) return false;
              if (update && update.at >= started && air(update.name) && air(block.name)) return true;
              await new Promise(resolve => setTimeout(resolve,20));
            }
          } catch { return false; }
        },
        close() {
          ended = true; unwatch(); guard.close();
          for (const bot of [actor,observer]) for (const event of ['end','death','respawn']) bot.off(event,gone);
        },
      };
    },
  };
}
