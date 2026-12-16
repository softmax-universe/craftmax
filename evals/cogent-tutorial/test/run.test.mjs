import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import http from 'node:http';
import {randomUUID} from 'node:crypto';
import {runTutorial} from '../run.mjs';
import {checkTask,arenaCommands,itemCount} from '../tasks.mjs';
import {secretFilter,parseUploads,uploadArtifacts} from '../artifacts.mjs';
const temp=()=>mkdtemp(join(process.env.TMPDIR ?? tmpdir(),'tutorial-test-'));
function standIn({craft=true}={}) {
  const state={online:false,pos:[0,78,0],logs:0,table:0};
  let stopped=false;
  return {
    fixtureFactory:async()=>({host:'127.0.0.1',port:1,stop:async()=>{stopped=true;},
      command:async command=>{
        if (command==='list') return `There are ${state.online?1:0} of a max of 20 players online: ${state.online?'TutorialCogent':''}`;
        if (command.startsWith('data get')) return `TutorialCogent has the following entity data: [${state.pos.map(n=>n+'d').join(', ')}]`;
        if (command.includes('container.*')) {const n=command.endsWith('oak_log')?state.logs:state.table;return n?`Test passed. Count: ${n}`:'Test failed';}
        return 'Test passed';
      }}),
    cogentFactory:async({record})=>({act:async task=>{
      if (task.id==='join') state.online=true;
      if (task.id==='walk-to-marker') state.pos=[5.5,78,8];
      if (task.id==='gather-logs') state.logs=3;
      if (task.id==='craft-table') {record('speech',{text:'I crafted a table!'});if(craft)state.table=1;}
    },stop:async()=>{}}),
    stopped:()=>stopped
  };
}
test('four checks pass only from world state; recording and result contract',async()=>{
  const outDir=await temp(), s=standIn();
  const result=await runTutorial({...s,outDir,env:{}});
  assert.deepEqual(result.tasks.map(t=>[t.id,t.status]),[['join','passed'],['walk-to-marker','passed'],['gather-logs','passed'],['craft-table','passed']]);
  assert.equal(result.error,null); assert.equal(s.stopped(),true);
  assert.deepEqual(JSON.parse(await readFile(join(outDir,'results.json'),'utf8')),JSON.parse(JSON.stringify(result)));
  const rows=(await readFile(join(outDir,'recording.jsonl'),'utf8')).trim().split('\n').map(JSON.parse);
  assert.equal(rows[0].format,'craftmax-tutorial-world-v1');
  assert.equal(rows.filter(r=>r.kind==='task_start').length,4);
});
test('saying it crafted does not pass absent world inventory',async()=>{
  const result=await runTutorial({...standIn({craft:false}),outDir:await temp(),env:{},checkWaitMs:0});
  assert.equal(result.tasks.at(-1).status,'failed');
  assert.equal(result.tasks.at(-1).metrics.held,0);
});
test('unknown/malformed state fails closed; exact identity and 2 block distance',async()=>{
  assert.equal((await checkTask('join',async()=> 'players online: TutorialCogentImposter')).pass,false);
  for(const reply of ['I crafted it','Test passed','Test passed. Count: 1 extra','No entity was found']) {
    assert.equal((await checkTask('craft-table',async()=>reply)).pass,false);
  }
  assert.equal(itemCount('Test passed. Count: 3'),3);
  assert.equal((await checkTask('walk-to-marker',async()=> '[8d, 78.5d, 9.5d]')).pass,false);
  assert.equal((await checkTask('walk-to-marker',async()=> '[7.5d, 78.5d, 9.5d]')).pass,true);
  assert.equal(arenaCommands().filter(c=>c.endsWith('minecraft:oak_log')).length,3);
});
test('real HTTP uploads exclude planted log token, URLs and fixture secrets; results last',async t=>{
  const received=[];
  const server=http.createServer(async(req,res)=>{
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    received.push({name:req.url.split('?')[0].slice(1),body:Buffer.concat(chunks).toString()});res.end('ok');
  });
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
  t.after(()=>new Promise(ok=>server.close(ok)));
  const token='planted-tutorial-token-739210';
  const uploadToken=randomUUID(); // Synthetic per-test upload credential, never a checked-in secret.
  const urls=Object.fromEntries(['results.json','events.json','recording.jsonl'].map(n=>[n,`http://127.0.0.1:${server.address().port}/${n}?token=${uploadToken}`]));
  const env={COGENT_CREDENTIAL:token,RCON_PASSWORD:'rcon-secret-8377',EVAL_UPLOADS:JSON.stringify(urls)};
  const s=standIn(),factory=s.cogentFactory;
  s.cogentFactory=async options=>{options.record('log',{text:`bearer ${token} rcon-secret-8377 ${urls['results.json']}`});return factory(options);};
  await runTutorial({...s,env,outDir:await temp()});
  assert.deepEqual(received.map(r=>r.name),['recording.jsonl','events.json','results.json']);
  for(const r of received) for(const secret of [token,'rcon-secret-8377',uploadToken]) assert.equal(r.body.includes(secret),false);
  assert.ok(received[0].body.includes('[secret]'));
});
test('filter runs again at upload boundary; only explicit artifacts allowed',async()=>{
  const dir=await temp(),token='late-secret-348943';
  await writeFile(join(dir,'events.json'),JSON.stringify({log:token}));
  let body;
  await uploadArtifacts(dir,{'events.json':'http://localhost/test'},secretFilter({API_KEY:token}),{fetchImpl:async(_,options)=>{body=options.body;return {ok:true};}});
  assert.equal(body.includes(token),false);
  assert.throws(()=>parseUploads('{"../rcon.secret":"http://localhost"}'),/unknown/);
  assert.throws(()=>parseUploads('{"results.json":"file:///tmp/a"}'),/invalid/);
});
test('setup failure produces error and skips, never four passes',async()=>{
  let stopped=false;
  const result=await runTutorial({outDir:await temp(),env:{},fixtureFactory:async()=>({command:async()=>{throw new Error('broken world');},stop:async()=>{stopped=true;}})});
  assert.match(result.error,/broken world/);assert.equal(stopped,true);
  assert.ok(result.tasks.every(t=>t.status==='skipped'));
});
