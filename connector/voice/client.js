// Browser contains no provider/adapter credentials. Session bearer stays in memory.
const el=id=>document.getElementById(id);
const MAX_BYTES=24000000; // keep in sync with limits.mjs MAX_STT_BYTES
let ws,paired=false,sessionEpoch=0,recordEpoch=0,recording=null,acquiring=false;
function stop(discard=false){
  if(discard)recordEpoch++;
  const r=recording;
  if(!r)return;
  clearTimeout(r.timer);
  if(r.recorder.state==='recording')r.recorder.stop();
  r.stream.getTracks().forEach(t=>t.stop());
  if(recording===r)recording=null;
  el('record').textContent='Record a turn';
}
function reset(){paired=false;stop(true);el('record').disabled=true;el('unpair').disabled=true;}
el('pair').onclick=async()=>{
  const epoch=++sessionEpoch;reset();ws?.close();
  try {
    const r=await fetch('/session',{method:'POST',credentials:'omit'});if(!r.ok)throw Error();
    const s=await r.json();if(epoch!==sessionEpoch)return;
    el('status').textContent=`Run /helper pair ${s.code} [helperName] in Minecraft. Code expires in five minutes.`;
    const socket=new WebSocket(`${location.protocol==='https:'?'wss':'ws'}://${location.host}/audio`);ws=socket;
    socket.onopen=()=>{if(epoch===sessionEpoch)socket.send(JSON.stringify({type:'session',token:s.token}));};
    socket.onmessage=e=>{if(epoch!==sessionEpoch)return;const m=JSON.parse(e.data);
      if(m.type==='paired'){paired=true;el('status').textContent='Paired. Record short turns (maximum 10 seconds).';el('record').disabled=false;el('unpair').disabled=false;}
      if(m.type==='transcript')el('transcript').textContent=`You said: ${m.text}`;
      if(m.type==='unpaired'){reset();el('status').textContent='Unpaired';}
    };
    socket.onclose=()=>{if(epoch!==sessionEpoch)return;reset();el('status').textContent='Disconnected. Create a new code to pair again.';};
  }catch{if(epoch===sessionEpoch){reset();el('status').textContent='Voice unavailable';}}
};
el('record').onclick=async()=>{
  if(recording){stop();return;}
  if(acquiring || !paired)return;
  const socket=ws,epoch=sessionEpoch,turn=++recordEpoch;acquiring=true;
  try{
    if(!MediaRecorder.isTypeSupported('audio/webm'))throw Error();
    const stream=await navigator.mediaDevices.getUserMedia({audio:true});
    if(!paired || epoch!==sessionEpoch || turn!==recordEpoch || socket.readyState!==WebSocket.OPEN){stream.getTracks().forEach(t=>t.stop());return;}
    const recorder=new MediaRecorder(stream,{mimeType:'audio/webm'}),chunks=[];
    const r={recorder,stream,timer:null};let bytes=0;recording=r;
    recorder.ondataavailable=e=>{bytes+=e.data.size;if(bytes<=MAX_BYTES)chunks.push(e.data);else stop(true);};
    recorder.onstop=async()=>{
      stream.getTracks().forEach(t=>t.stop());clearTimeout(r.timer);
      if(recording===r){recording=null;el('record').textContent='Record a turn';}
      if(bytes<=0 || bytes>MAX_BYTES)return;
      const audio=await new Blob(chunks,{type:'audio/webm'}).arrayBuffer();
      if(paired && epoch===sessionEpoch && turn===recordEpoch && socket===ws && socket.readyState===WebSocket.OPEN)socket.send(audio);
    };
    recorder.start(250);el('record').textContent='Stop recording';r.timer=setTimeout(()=>stop(),10000);
  }catch{if(turn===recordEpoch){stop(true);el('status').textContent='Microphone unavailable (HTTPS and WebM recording required).';}}
  finally{acquiring=false;}
};
el('unpair').onclick=()=>{reset();if(ws?.readyState===WebSocket.OPEN)ws.send(JSON.stringify({type:'unpair'}));};
window.addEventListener('pagehide',()=>{sessionEpoch++;reset();ws?.close();});
