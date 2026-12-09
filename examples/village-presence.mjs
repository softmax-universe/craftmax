// Server-list status is presence only, never player identity/prompt memory.
import {createRequire} from 'node:module';
const require = createRequire(new URL('../driver/package.json',import.meta.url));
export function queryOnlinePlayers({host=process.env.MC_HOST ?? '127.0.0.1',port=Number(process.env.MC_PORT ?? 25565),
  timeout=3000, ping=require('minecraft-protocol').ping}={}) {
  return new Promise((resolve,reject)=>ping({host,port,closeTimeout:timeout},(error,result)=>{
    const count=result?.players?.online;
    if(error)reject(Error('Village player status unavailable'));
    else if(!Number.isSafeInteger(count)||count<0)reject(Error('Invalid village player count'));
    else resolve(count);
  }));
}

// Only one bounded query in flight. A failed probe immediately pauses inference.
export function pollVillagePresence(director,{query=queryOnlinePlayers,intervalMs=5000}={}) {
  let stopped=false, timer;
  const poll=async()=>{
    try {const count=await query();if(!stopped)director.setOnlinePlayers(count);}
    catch {if(!stopped)director.setOnlinePlayers(null);}
    finally {if(!stopped)timer=setTimeout(poll,intervalMs);}
  };
  const ready=poll();
  return {ready,close(){stopped=true;clearTimeout(timer);director.setOnlinePlayers(null);}};
}
