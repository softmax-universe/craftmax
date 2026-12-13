import {request} from 'node:http';
// http.request (not fetch's half-duplex upload) exposes partials before key-up.
export function capturePCM(origin,{signal,turn,onPartial}) {
  let resolve,reject,tail='',result,bytes=0,ended=false;
  const done=new Promise((yes,no)=>{resolve=yes;reject=no;});done.catch(()=>{});
  const req=request(new URL('/api/voice/pcm',origin),{method:'POST',signal,headers:{Origin:origin,'Content-Type':'application/x-ndjson','X-Craftmax-Voice-Turn':turn}},res=>{
    if(res.statusCode!==200){res.resume();reject(Error('PCM unavailable'));return;}
    res.setEncoding('utf8');
    res.on('data',chunk=>{try {
      tail+=chunk;if(tail.length>16384)throw Error('Voice response limit');
      let end;while((end=tail.indexOf('\n'))>=0){const e=JSON.parse(tail.slice(0,end));tail=tail.slice(end+1);
        if(e.type==='partial')onPartial(e.text);
        else if(e.type==='result')result=e;
        else throw Error('Voice failed');}
    }catch(e){req.destroy(e);reject(e);}});
    res.on('error',reject);res.on('end',()=>{if(tail || !result || result.accepted!==true)reject(Error('Uncertain voice admission'));else resolve(result);});
  });
  req.flushHeaders();
  req.on('error',reject);req.setTimeout(150000,()=>req.destroy(Error('Voice deadline')));
  return {
    append(audio){
      if(ended || typeof audio!=='string' || audio.length>6400)throw Error('Invalid PCM frame');
      bytes+=Buffer.from(audio,'base64').length;if(bytes>5760000 || req.writableLength>256000)throw Error('PCM backpressure');
      req.write(JSON.stringify({type:'pcm',audio})+'\n');
    },
    finish(timing){if(!ended){ended=true;req.end(JSON.stringify({type:'commit',timing})+'\n');}return done;},
    cancel(){ended=true;req.destroy();reject(Error('Cancelled'));},
  };
}
