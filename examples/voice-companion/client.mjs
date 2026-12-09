import {SpatialQueue} from './spatial.mjs';
import {DuplexSpeech} from './duplex.mjs';
import {VoiceTurns} from './turns.mjs';
const $=id=>document.getElementById(id);
const bootstrap=location.hash.slice(1);history.replaceState(null,'',location.pathname);
let generation=0,peer,mic,channel,context,remoteSource,remoteGain,token,timer,expiry,queue,duplex,listener=null;
let turns,cursor=0;
const status=text=>{$('status').textContent=text;};
async function post(path,data,credential=token,signal) {
  const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${credential}`},body:JSON.stringify(data),signal});
  if(!r.ok)throw Error('Companion unavailable; disconnect and check current player/consent.');return r;
}
function send(event){if(channel?.readyState==='open')channel.send(JSON.stringify(event));}
function stop() {
  generation++;clearTimeout(timer);clearTimeout(expiry);queue?.interrupt();
  channel?.close();peer?.close();mic?.getTracks().forEach(t=>t.stop());
  remoteSource?.disconnect();void context?.close();peer=mic=channel=context=null;token=null;
  $('start').disabled=false;$('stop').disabled=true;status('Disconnected. Helper work is unchanged.');
}
async function poll(g) {
  try {
    const state=await (await post('/state',{cursor})).json();if(g!==generation)return;
    listener=state.listener;cursor=state.cursor;
    for(const item of state.events)queue.enqueue(item);
    queue.update();timer=setTimeout(()=>poll(g),200);
  }catch {if(g===generation)stop();}
}
async function turn(id,args,g) {
  try {
    const result=await (await post('/turn',{id,...args})).json();if(g!==generation)return;
    return result;
  }catch{return {error:'outcome unknown; do not retry'};}
}
async function message(event,g) {
  if(g!==generation)return;
  let e;try{e=JSON.parse(event.data);}catch{return;}
  duplex.event(e);
  if(e.type==='conversation.item.input_audio_transcription.completed')$('transcript').textContent=e.transcript;
  const output=await turns.event(e);if(g!==generation)return;
  if(output?.call_id) {
    send({type:'conversation.item.create',item:{type:'function_call_output',call_id:output.call_id,output:JSON.stringify(output.result)}});
    send({type:'response.create',response:{metadata:{voice_receipt:output.call_id},tool_choice:'none'}});
  }
}
$('stop').onclick=stop;window.addEventListener('pagehide',stop);
$('start').onclick=async()=>{
  $('start').disabled=true;const g=++generation;
  try {
    const session=await (await post('/session',{consent:true},bootstrap)).json();if(g!==generation)return;
    token=session.token;turns=new VoiceTurns((id,args)=>turn(id,args,g));context=new AudioContext();await context.resume();
    queue=new SpatialQueue({listener:()=>listener,
      load:async(item,signal)=>context.decodeAudioData(await (await post('/speech',{id:item.id},token,signal)).arrayBuffer()),
      play:(audio,gain)=>{
        const source=context.createBufferSource(),volume=context.createGain();source.buffer=audio;volume.gain.value=gain;
        source.connect(volume).connect(context.destination);let resolve;const done=new Promise(r=>{resolve=r;});source.onended=resolve;source.start();
        return {done,stop:()=>{try{source.stop();}catch{}resolve();},gain:value=>{volume.gain.value=value;}};
      }});
    remoteGain=context.createGain();remoteGain.connect(context.destination);
    duplex=new DuplexSpeech({send,setSpeaking:value=>queue.setSpeaking(value),clear:()=>{queue.interrupt();remoteGain.gain.value=0;}});
    peer=new RTCPeerConnection();
    peer.ontrack=e=>{
      remoteSource=context.createMediaStreamSource(e.streams[0]);remoteSource.connect(remoteGain);
    };
    channel=peer.createDataChannel('oai-events');channel.onmessage=e=>{
      let value;try{value=JSON.parse(e.data);}catch{return;}
      if(value.type==='output_audio_buffer.started'&&!duplex.speaking)remoteGain.gain.value=1;
      void message(e,g).catch(()=>{if(g===generation)stop();});
    };
    peer.onconnectionstatechange=()=>{if(['failed','disconnected','closed'].includes(peer?.connectionState)&&g===generation)stop();};
    mic=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
    if(g!==generation){mic.getTracks().forEach(t=>t.stop());return;}
    for(const track of mic.getTracks())peer.addTrack(track,mic);
    const offer=await peer.createOffer();await peer.setLocalDescription(offer);
    const answer=await fetch('https://api.openai.com/v1/realtime/calls',{method:'POST',body:offer.sdp,
      headers:{Authorization:`Bearer ${session.realtime.value}`,'Content-Type':'application/sdp'}});
    if(!answer.ok)throw Error('Realtime negotiation failed');
    const sdp=await answer.text();if(g!==generation)return;
    await peer.setRemoteDescription({type:'answer',sdp});
    expiry=setTimeout(stop,Math.max(0,session.expiresAt-Date.now()));$('stop').disabled=false;
    status('Microphone live. Interrupt speech freely; say an explicit Stop to halt helper work.');void poll(g);
  }catch(error){if(g===generation){stop();status(error.message);}}
};
