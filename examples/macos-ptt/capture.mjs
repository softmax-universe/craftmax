import {request} from 'node:http';
function pcmWav(chunks,bytes) {
  const header=Buffer.from('RIFF\0\0\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0\0\0\0\0\0\0\0\0\x02\0\x10\0data\0\0\0\0','binary');
  const view=new DataView(header.buffer,header.byteOffset,header.byteLength);
  view.setUint32(4,36+bytes,true);
  view.setUint32(24,24000,true);
  view.setUint32(28,48000,true);
  view.setUint32(40,bytes,true);
  return Buffer.concat([header,...chunks],44+bytes);
}
// http.request (not fetch's half-duplex upload) exposes partials before key-up.
export function capturePCM(origin,{signal,turn,onPartial,fallback}) {
  let resolve,reject,tail='',result,bytes=0,ended=false,cancelled=false,streamAccepted=false,unsupported=false,finishTiming,fallbackStarted=false;
  const buffered=[],localAbort=new AbortController();
  const opSignal=signal?AbortSignal.any([signal,localAbort.signal]):localAbort.signal;
  let settled=false;
  let onAbort=()=>{};
  const done=new Promise((yes,no)=>{
    resolve=v=>{if(!settled){settled=true;opSignal.removeEventListener('abort',onAbort);yes(v);}};
    reject=e=>{if(!settled){settled=true;opSignal.removeEventListener('abort',onAbort);no(e);}};
  });done.catch(()=>{});
  const runFallback=()=>{
    if(fallbackStarted || cancelled || !bytes){if(!bytes && !cancelled)reject(Error('Empty PCM capture'));return;}
    fallbackStarted=true;
    const wav=pcmWav(buffered.splice(0),bytes);
    Promise.resolve().then(()=>fallback(wav,finishTiming,opSignal)).then(resolve,reject);
  };
  const req=request(new URL('/api/voice/pcm',origin),{method:'POST',headers:{Origin:origin,'Content-Type':'application/x-ndjson','X-Craftmax-Voice-Turn':turn}},res=>{
    if(res.statusCode===404 && typeof fallback==='function'){
      unsupported=true;res.resume();req.destroy();
      if(ended)runFallback();
      return;
    }
    if(res.statusCode!==200){buffered.length=0;res.resume();req.destroy();reject(Error('PCM unavailable'));return;}
    streamAccepted=true;buffered.length=0;
    res.setEncoding('utf8');
    res.on('data',chunk=>{try {
      tail+=chunk;if(tail.length>16384)throw Error('Voice response limit');
      let end;while((end=tail.indexOf('\n'))>=0){const e=JSON.parse(tail.slice(0,end));tail=tail.slice(end+1);
        if(e.type==='partial')onPartial(e.text);
        else if(e.type==='result')result=e;
        else throw Error(typeof e.error==='string' && e.error ? e.error : 'Voice failed');}
    }catch(e){res.destroy();req.destroy();reject(e);}});
    res.on('error',reject);res.on('end',()=>{if(tail || !result || result.accepted!==true)reject(Error('Uncertain voice admission'));else resolve(result);});
  });
  req.flushHeaders();
  req.on('error',err=>{if(!unsupported)reject(err);});
  req.setTimeout(150000,()=>{req.destroy();reject(Error('Voice deadline'));});
  onAbort=()=>{buffered.length=0;req.destroy();reject(opSignal.reason??Error('Cancelled'));};
  if(opSignal.aborted)onAbort();
  else opSignal.addEventListener('abort',onAbort,{once:true});
  return {
    append(audio){
      if(ended || cancelled || (!unsupported && req.destroyed) || typeof audio!=='string' || audio.length>6400)throw Error('Invalid PCM frame');
      const chunk=Buffer.from(audio,'base64');
      bytes+=chunk.length;if(bytes>5760000 || (!unsupported && req.writableLength>256000))throw Error('PCM backpressure');
      if(unsupported)buffered.push(chunk);
      else {
        if(!streamAccepted)buffered.push(chunk);
        req.write(JSON.stringify({type:'pcm',audio})+'\n');
      }
    },
    finish(timing){
      if(!ended){
        ended=true;finishTiming=timing;
        if(unsupported){runFallback();return done;}
        if(!req.destroyed)req.end(JSON.stringify({type:'commit',timing})+'\n');
      }
      return done;
    },
    cancel(){cancelled=true;ended=true;buffered.length=0;reject(Error('Cancelled'));localAbort.abort();req.destroy();},
  };
}
