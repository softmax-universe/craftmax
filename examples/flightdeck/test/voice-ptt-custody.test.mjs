import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import test from 'node:test';
import {Sidecar,createSidecarHandler} from '../sidecar.mjs';
import {mountVoice} from '../voice-ui.mjs';

for (const change of ['selection before permission', 'selection', 'selection and back', 'route', 'none']) {
  test(`PTT pins custody across delayed permission and recording: ${change}`, {timeout:5000}, async t => {
    const sidecar=new Sidecar();
    sidecar.pinThread('thread');
    let selection={body:'Pip'}, route={};
    const admitted=[];
    let transcriptions=0;
    let handler;
    const server=createServer((req,res)=>handler(req,res));
    await once(server.listen(0,'127.0.0.1'),'listening');
    t.after(()=>{sidecar.close();server.closeAllConnections();server.close();});
    const origin=`http://127.0.0.1:${server.address().port}`;
    handler=createSidecarHandler(sidecar,{
      origin,prewarm:()=>({accepted:true}),
      captureVoiceChat() {
        const selected=selection, selectedRoute=route;
        return (text,options)=>{
          if(selected!==selection || selectedRoute!==route) throw Error('Helper selection or route changed; discarded transcript');
          admitted.push({body:selected.body,text,options});
          return {accepted:true};
        };
      },
      voice:{transcribe:async()=>{transcriptions++;return 'Follow me';}},
    });
    const post=(path,options)=>fetch(origin+path,{
      ...options,method:'POST',headers:{origin,'sec-fetch-site':'same-origin',...options.headers},
    });
    const started=Promise.withResolvers(), recording=Promise.withResolvers(), uploaded=Promise.withResolvers();
    const permission=Promise.withResolvers();
    const mic=new EventTarget(), mute=new EventTarget(), status={dataset:{}};
    mic.setAttribute=()=>{};
    class Recorder {
      static isTypeSupported(){return true;}
      start(){this.state='recording';recording.resolve();}
      stop(){
        this.state='inactive';
        this.ondataavailable({data:new Blob(['opus'])});
        this.onstop();
      }
    }
    const errors=[];
    const voice=mountVoice({
      window:Object.assign(new EventTarget(),{
        MediaRecorder:Recorder, AbortController, Blob,
        navigator:{mediaDevices:{getUserMedia:()=>permission.promise}},
      }),
      document:Object.assign(new EventTarget(),{
        getElementById:id=>({'voice-record':mic,'voice-mute':mute,'voice-status':status})[id],
      }),
      onError:(...args)=>errors.push(args),
      async fetch(path,options) {
        const response=await post(path,options);
        const ptt=options.headers['X-CraftMax-PTT'];
        if(ptt==='start')started.resolve(response.clone());
        else if(path==='/api/voice/stt')uploaded.resolve({response:response.clone(),ptt});
        return response;
      },
    });
    t.after(()=>voice.interrupt());

    mic.dispatchEvent(Object.assign(new Event('pointerdown'),{button:0}));
    const start=await started.promise;
    assert.equal(start.status,200);
    const {id}=await start.json();
    assert.match(id,/^[a-f0-9-]{36}$/);
    if(change==='selection before permission' || change==='selection and back')selection={body:'Dot'};
    permission.resolve({getTracks:()=>[]});
    await recording.promise;
    if(change==='selection')selection={body:'Dot'};
    if(change==='selection and back')selection={body:'Pip'};
    if(change==='route')route={};

    mic.dispatchEvent(new Event('pointerup'));
    const {response,ptt}=await uploaded.promise;
    assert.equal(ptt,id);
    if(change==='none') {
      assert.equal(response.status,200);
      assert.deepEqual(await response.json(),{text:'Follow me',accepted:true});
      assert.deepEqual(admitted,[{body:'Pip',text:'Follow me',options:{source:'voice'}}]);
      assert.deepEqual(errors,[]);
    } else {
      assert.equal(response.status,400);
      assert.match((await response.json()).error,/discarded transcript/);
      assert.deepEqual(admitted,[]);
    }

    for(const headers of [
      {'content-type':'audio/webm;codecs=opus','x-craftmax-ptt':id},
      {'content-type':'audio/webm;codecs=opus'},
      {'content-type':'audio/wav'},
    ]) {
      const refused=await post('/api/voice/stt',{headers,body:'audio'});
      assert.equal(refused.status,400);
      assert.match((await refused.json()).error,/PTT recording session/);
    }
    assert.equal(transcriptions,1);
  });
}
