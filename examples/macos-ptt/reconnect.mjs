import {setTimeout as delay} from 'node:timers/promises';

// Retry observation only. Never retry chat/STT/TTS admission or carry a cursor
// across deck generations: every connection must begin with a fresh snapshot.
export async function reconnectStream({client,session,signal,log=()=>{},
  initialMs=250,maxMs=5000,snapshotMs=20000,wait=delay}) {
  let backoff=initialMs,retrying=false;
  while(!signal.aborted && !session.closed) {
    const connection=new AbortController();
    const abort=()=>connection.abort();signal.addEventListener('abort',abort,{once:true});
    let seeded=false;
    const timer=setTimeout(()=>connection.abort(),snapshotMs);
    try {
      await client.stream((type,value)=>{
        if(connection.signal.aborted || signal.aborted || session.closed)return;
        if(type==='snapshot') {
          session.event(type,value);seeded=true;clearTimeout(timer);backoff=initialMs;
          if(retrying)log('Deck stream reconnected; history remains silent.');
          retrying=false;
        } else if(seeded)session.event(type,value);
      },connection.signal);
    } catch {} // A dropped stream, refused connection or snapshot deadline retries.
    finally {clearTimeout(timer);connection.abort();signal.removeEventListener('abort',abort);}
    if(signal.aborted || session.closed)return;
    session.streamLost();retrying=true;
    log(`Deck stream lost; reconnecting in ${backoff} ms (no voice turns replayed).`);
    try {await wait(backoff,undefined,{signal});}catch{if(signal.aborted)return;throw Error('Reconnect wait failed');}
    backoff=Math.min(maxMs,backoff*2);
  }
}
