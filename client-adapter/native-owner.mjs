// Native actors use the pinned upstream factory, while the independent observer
// and its frozen historical measurement source remain unchanged.
import {Owner,MC_VERSION} from '../driver/src/owner.mjs';
export async function joinNativeOwner({createBot,host='127.0.0.1',port,username='ClientProof',
  signal,spawnTimeoutMs=60000,physicsEnabled=true,viewDistance='far'}) {
  signal?.throwIfAborted();
  if(typeof createBot!=='function') throw new Error('pinned upstream createBot required');
  const bot=createBot({host,port,username,version:MC_VERSION,auth:'offline',hideErrors:false,physicsEnabled,viewDistance});
  const owner=new Owner(bot);
  await new Promise((resolve,reject)=>{
    const cleanup=()=>{
      clearTimeout(timer);signal?.removeEventListener('abort',aborted);
      bot.off('spawn',spawned);bot.off('kicked',kicked);bot.off('error',failed);bot.off('end',ended);
    };
    const failed=error=>{
      cleanup();
      try {bot.end('native actor join failed');} catch {}
      if(bot._client.socket) bot._client.socket.destroy();
      else bot._client.once('connect',()=>bot._client.socket?.destroy());
      reject(error);
    };
    const spawned=()=>{cleanup();resolve();};
    const kicked=()=>failed(new Error('native actor refused by server'));
    const ended=()=>failed(new Error('native actor disconnected before spawn'));
    const aborted=()=>failed(signal.reason);
    const timer=setTimeout(()=>failed(new Error('native actor spawn deadline')),spawnTimeoutMs);
    bot.once('spawn',spawned);bot.once('kicked',kicked);bot.once('end',ended);bot.once('error',failed);
    signal?.addEventListener('abort',aborted,{once:true});
    if(signal?.aborted) aborted();
  });
  return owner;
}
