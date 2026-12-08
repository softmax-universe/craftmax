import {setTimeout as sleep} from 'node:timers/promises';
export async function until(fn, timeout=15000) {
  const end=performance.now()+timeout;
  while(performance.now()<end){const v=await fn();if(v)return v;await sleep(25);}
  throw Error('demo observation timed out');
}
