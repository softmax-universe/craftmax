// Browser contains no provider/adapter credentials. Session bearer stays in memory.
const el=id=>document.getElementById(id);
let ws,recorder,stream,timer;
function stop(){clearTimeout(timer);if(recorder?.state==='recording')recorder.stop();stream?.getTracks().forEach(t=>t.stop());stream=null;}
el('pair').onclick=async()=>{
  stop();ws?.close();el('record').disabled=true;
  try {
    const r=await fetch('/session',{method:'POST',credentials:'omit'});if(!r.ok)throw Error();
    const s=await r.json();el('status').textContent=`Run /helper pair ${s.code} [helperName] in Minecraft. Code expires in five minutes.`;
    ws=new WebSocket(`${location.protocol==='https:'?'wss':'ws'}://${location.host}/audio`);
    ws.onopen=()=>ws.send(JSON.stringify({type:'session',token:s.token}));
    ws.onmessage=e=>{const m=JSON.parse(e.data);
      if(m.type==='paired'){el('status').textContent='Paired. Record short turns (maximum 10 seconds).';el('record').disabled=false;el('unpair').disabled=false;}
      if(m.type==='transcript')el('transcript').textContent=`You said: ${m.text}`;
      if(m.type==='unpaired'){stop();el('record').disabled=true;el('status').textContent='Unpaired';}
    };
    ws.onclose=()=>{stop();el('record').disabled=true;el('unpair').disabled=true;el('status').textContent='Disconnected. Create a new code to pair again.';};
  }catch{el('status').textContent='Voice unavailable';}
};
el('record').onclick=async()=>{
  if(recorder?.state==='recording'){stop();return;}
  try{
    if(!MediaRecorder.isTypeSupported('audio/webm'))throw Error();
    stream=await navigator.mediaDevices.getUserMedia({audio:true});
    if(ws?.readyState!==WebSocket.OPEN){stop();return;}
    recorder=new MediaRecorder(stream,{mimeType:'audio/webm'});const chunks=[];let bytes=0;
    recorder.ondataavailable=e=>{bytes+=e.data.size;if(bytes<=1000000)chunks.push(e.data);else stop();};
    recorder.onstop=async()=>{stream?.getTracks().forEach(t=>t.stop());stream=null;el('record').textContent='Record a turn';
      if(bytes>0 && bytes<=1000000 && ws?.readyState===WebSocket.OPEN)ws.send(await new Blob(chunks,{type:'audio/webm'}).arrayBuffer());};
    recorder.start(250);el('record').textContent='Stop recording';timer=setTimeout(stop,10000);
  }catch{stop();el('status').textContent='Microphone unavailable (HTTPS and WebM recording required).';}
};
el('unpair').onclick=()=>{stop();if(ws?.readyState===WebSocket.OPEN)ws.send(JSON.stringify({type:'unpair'}));};
window.addEventListener('pagehide',()=>{stop();ws?.close();});
