// Actual foreground CLI, local fake model and adapter; no live inference/Paper.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {WebSocketServer} from 'ws';
import minecraftProtocol from 'minecraft-protocol';
const hello=JSON.parse(readFileSync(new URL('../../spec/v0.1/examples/valid/hello.result.json',import.meta.url))).message.result;

test('foreground launcher reports issued delivery uncertainty even when body.gone closes the event pump',
  {timeout:15_000},async t=>{
    const root=mkdtempSync(join(tmpdir(),'village-launcher-'));
    const roster=join(root,'roster.json');
    writeFileSync(roster,JSON.stringify({villagers:[
      {id:'h_tavi',name:'Tavi',x:5,y:78,z:0},{id:'h_mira',name:'Mira',x:0,y:78,z:5}]}));
    const model=createServer((req,res)=>{
      req.resume();res.setHeader('Content-Type','application/json');
      res.end(JSON.stringify({choices:[{message:{content:'{"line":"forge"}'}}]}));
    });
    model.listen(0,'127.0.0.1');await once(model,'listening');
    const status=minecraftProtocol.createServer({host:'127.0.0.1',port:0,version:'1.21.8','online-mode':false,
      beforePing:response=>({...response,players:{...response.players,online:1}})});
    await once(status,'listening');
    t.after(()=>status.close());
    const adapter=new WebSocketServer({host:'127.0.0.1',port:0});await once(adapter,'listening');
    let ambient=0;
    adapter.on('connection',socket=>socket.on('message',raw=>{
      const m=JSON.parse(String(raw));
      if(m.method==='villager.say_local') {
        ambient++;
        socket.send(JSON.stringify({jsonrpc:'2.0',method:'body.gone',params:{seq:1,at:0,body:'h_tavi',data:{reason:'removed'}}}));
        socket.send(JSON.stringify({jsonrpc:'2.0',id:m.id,error:{code:-32602,message:'fixture refusal',data:{code:'bad_args'}}}));
      } else socket.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:m.method==='hello'?hello:
        {status:'done',code:'looked',note:'',evidence:{}}}));
    }));
    const child=spawn(process.execPath,[fileURLToPath(new URL('../../examples/demo-village.mjs',import.meta.url))],{
      env:{...process.env,MC_HOST:'127.0.0.1',MC_PORT:String(status.socketServer.address().port),CRAFTMAX_USAGE_LOG:join(root,'usage.jsonl'),VILLAGE_ROSTER:roster,VILLAGE_LEDGER:join(root,'ledger'),
        OPENAI_API_KEY:'fixture-placeholder',LLM_MODEL:'fixture-model',
        OPENAI_BASE_URL:`http://127.0.0.1:${model.address().port}/v1`,
        CRAFTMAX_PROXY_URL:`ws://127.0.0.1:${adapter.address().port}`,ADAPTER_TOKEN:'fixture-placeholder',ADAPTER_AUTH:'token'},
      stdio:['ignore','pipe','pipe'],
    });
    t.after(async()=>{
      if(child.exitCode===null)child.kill('SIGKILL');
      for(const socket of adapter.clients)socket.terminate();
      await new Promise(resolve=>adapter.close(resolve));
      await new Promise(resolve=>model.close(resolve));
      rmSync(root,{recursive:true,force:true});
    });
    let stderr='';child.stderr.on('data',chunk=>{stderr+=chunk;});child.stdout.resume();
    const [code,signal]=await once(child,'exit');
    assert.equal(signal,null);
    assert.equal(ambient,1,'issued speech is not retried');
    assert.equal(code,1,'shutdown must observe the pending delivery failure');
    assert.match(stderr,/Village Director stopped/);
  });
