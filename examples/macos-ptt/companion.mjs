import {spawn} from 'node:child_process';
import {DeckClient} from './client.mjs';
import {Session} from './state.mjs';
import {childLifetime} from './process.mjs';
import {reconnectStream} from './reconnect.mjs';
import {terminalLog} from './output.mjs';
import {PCMPlayer} from './playback.mjs';
import {FrameReader} from './frames.mjs';
// Native capture now emits <=100 ms PCM frames, never whole-turn WAVs.
const MAX_NATIVE_FRAME=8192;

if(process.platform!=='darwin')throw Error('This companion requires macOS; portable tests use node --test examples/macos-ptt/test/*.test.mjs');
const log=terminalLog(process.stderr);
const client=new DeckClient({origin:process.env.COGLET_DAEMON_URL||process.env.CRAFTMAX_DECK_ORIGIN||'http://127.0.0.1:25801'});
let player,native,stopNative,closing=false;
const controller=new AbortController();
const session=new Session({client,tts:process.env.CRAFTMAX_PTT_TTS!=='0',log,
  stopPlayback:()=>player?.stop(),
  onFace:present=>{
    if(native && !native.stdin.destroyed)native.stdin.write(JSON.stringify({type:'face',present})+'\n');
  },
  play:(audio,signal,gate)=>player.play(audio,signal,gate)
});
async function close(code=0) {
  if(closing)return;closing=true;session.close();controller.abort();
  await stopNative?.();
  process.exit(code);
}
for(const sig of ['SIGINT','SIGTERM','SIGHUP'])process.on(sig,()=>void close());
// Always observed: face presence gates Right Option even with TTS off.
void reconnectStream({client,session,signal:controller.signal,log})
  .catch(()=>{if(!closing){log('Deck stream recovery failed.');void close(1);}});
try {
  if(!process.env.CRAFTMAX_PTT_NATIVE)throw Error('Use launch.sh to compile the native driver');
  native=spawn(process.env.CRAFTMAX_PTT_NATIVE,[],{stdio:['pipe','pipe','inherit']});
  player=new PCMPlayer(native.stdin);
  native.stdin.on('error',()=>{if(!closing)void close(1);});
  stopNative=childLifetime(native);
  native.stdout.setEncoding('utf8');
  const frames=new FrameReader({maxFrame:MAX_NATIVE_FRAME,
    onOversize:size=>{
      // Non-fatal: drop only this frame, reset the turn and keep listening.
      log(`Warning: native audio frame exceeded ${MAX_NATIVE_FRAME} bytes (${size}+); turn discarded, still listening.`);
      session.cancel();
    },
    onFrame:line=>{
      try {const event=JSON.parse(line);if(!player.event(event))session.device(event);}catch{log('Invalid native event');void close(1);}
    }});
  native.stdout.on('data',chunk=>frames.push(chunk));
  native.on('error',()=>{log('Native driver could not start');void close(1);});
  native.on('exit',code=>{native=null;void close(code??1);});
} catch(error){log(error.message);await close(1);}
