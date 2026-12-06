import {isDeepStrictEqual} from 'node:util';
// The runtime still executes its real reducer. Recompute with the fixed replay
// binding, then require parity before runtime memory commit or external effects.
export function observeVillager(capture, body) {
  return (event, _before, actual) => {
    try {
      const saved=capture.advance({kind:'villager.input',body,payload:event});
      if(!isDeepStrictEqual(saved.actions,actual.actions)||!isDeepStrictEqual(saved.memory.state,actual.memory))
        throw Error('villager replay binding mismatch');
    } catch {
      capture.invalidate();
      throw Error('villager capture failed; no further effects dispatched');
    }
  };
}
