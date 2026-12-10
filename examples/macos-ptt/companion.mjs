import {spawn} from 'node:child_process';
import {DeckClient} from './client.mjs';
import {Session} from './state.mjs';
import {childLifetime} from './process.mjs';
import {terminalLog} from './output.mjs';
import {PCMPlayer} from './playback.mjs';

if(process.platform!=='darwin')throw Error('This companion requires macOS; portable tests use node --test examples/macos-ptt/test/*.test.mjs');
const log=terminalLog(process.stderr);
const client=new DeckClient({origin:process.env.CRAFTMAX_DECK_ORIGIN});
let player,native,stopNative,closing=false;
const controller=new AbortController();
const session=new Session({client,tts:process.env.CRAFTMAX_PTT_TTS==='1',log,
  stopPlayback:()=>player?.stop(),
  play:(audio,signal,gate)=>player.play(audio,signal,gate)
});
async function close(code=0) {
  if(closing)return;closing=true;session.close();controller.abort();
  await stopNative?.();
  process.exit(code);
}
for(const sig of ['SIGINT','SIGTERM','SIGHUP'])process.on(sig,()=>void close());
// No reconnect: a new stream snapshot must never be treated as new speech.
if(session.tts)void client.stream((type,value)=>session.event(type,value),controller.signal)
  .catch(()=>{if(!closing){log('Deck stream lost. Relaunch to reconnect; no voice turns are replayed.');void close(1);}});
try {
  if(!process.env.CRAFTMAX_PTT_NATIVE)throw Error('Use launch.sh to compile the native driver');
  native=spawn(process.env.CRAFTMAX_PTT_NATIVE,[],{stdio:['pipe','pipe','inherit']});
  player=new PCMPlayer(native.stdin);
  native.stdin.on('error',()=>{if(!closing)void close(1);});
  stopNative=childLifetime(native);
  let pending='';
  native.stdout.setEncoding('utf8');
  native.stdout.on('data',chunk=>{
    pending+=chunk;if(pending.length>1_400_000){log('Native frame too large');void close(1);return;}
    let end;while((end=pending.indexOf('\n'))>=0){
      const line=pending.slice(0,end);pending=pending.slice(end+1);
      try {const event=JSON.parse(line);if(!player.event(event))session.device(event);}catch{log('Invalid native event');void close(1);return;}
    }
  });
  native.on('error',()=>{log('Native driver could not start');void close(1);});
  native.on('exit',code=>{native=null;void close(code??1);});
} catch(error){log(error.message);await close(1);}
