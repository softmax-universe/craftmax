import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import net from 'node:net';
import {paperSession} from '../stories/paper.mjs';
import {loadCatalog,coverage,parseStory,storyIds,validateStory} from '../stories/catalog.mjs';
import {executeStory} from '../stories/execute.mjs';
const root = new URL('../../',import.meta.url);
const source = await readFile(new URL('stories/US-SRV-07.yaml',root),'utf8');
const story = () => parseStory(source);

test('T-STORY-coverage: complete catalog, explicit reasons not fake passes',async()=>{
  const entries = await loadCatalog(root);
  assert.deepEqual(coverage(entries),{stories:75,executable:36,manual:39,server:3});
  assert.deepEqual(entries.filter(s=>s.id.startsWith('US-SRV-')).map(s=>s.id),
    Array.from({length:8},(_,i)=>`US-SRV-${String(i+1).padStart(2,'0')}`));
  assert.deepEqual(entries.filter(s=>s.needs==='server').map(s=>s.id),
    ['US-MOD-04','US-MOD-05','US-SRV-01']);
  assert.ok(entries.filter(s=>s.manual).every(s=>s.manual.includes('[')));
});
test('T-STORY-coverage: duplicates, malformed YAML, unknown fields and vacuous views fail',()=>{
  assert.throws(()=>storyIds('| US-OWN-01 |\n| US-OWN-01 |'),/duplicate/);
  assert.throws(()=>storyIds('no table'),/empty/);
  assert.throws(()=>parseStory('id: US-OWN-01\nid: US-OWN-02\nmanual: reason'),/unique/);
  for (const mutate of [
    s=>{s.extra=true;},s=>{s.id='../escape';},s=>{s.timeoutMs=0;},s=>{s.timeoutMs=Infinity;},
    s=>{s.needs='unknown';},s=>{s.fixture='shell';},s=>{s.manual='';},s=>{s.manual='reason';},
    s=>{s.steps=[];},s=>{s.steps.pop();},s=>{s.steps[0].expect={};},s=>{s.steps[0].expect=false;},
    s=>{s.steps[0].script.steps[0].do='teleport';},s=>{s.steps[1].version='garbage';},
    s=>{s.steps[1].script={steps:[]};},s=>{s.steps[3].expect={includes:''};},
    s=>{s.steps[3].expect={includes:'StoryOwner',extra:true};},s=>{s.steps[3].command='op StoryOwner';}
  ]) { const s=story();mutate(s);assert.throws(()=>validateStory(s)); }
});
test('away story requires exact ordered three views and rejects weakened summary/progress expectations',async()=>{
  const s=parseStory(await readFile(new URL('stories/US-OWN-17.yaml',root),'utf8'));
  assert.equal(s.fixture,'paper-product-instruction');
  for(const mutate of [v=>{v.id='US-OWN-16';},v=>{v.steps.pop();},v=>{v.steps[0].expect.offlineReplies=1;},
    v=>{v.steps[1].expect.withinFiveSeconds=false;},v=>{delete v.steps[2].expect.conservedItems;},
    v=>{v.steps.reverse();}]) {
    const v=structuredClone(s);mutate(v);assert.throws(()=>validateStory(v));
  }
  for(const bad of ['wire','owner','server']) {
    const result=await executeStory(s,()=>({async collect(step){return step.view===bad?{}:step.expect;},async close(){}}));
    assert.equal(result.status,'failed');assert.match(result.reason,new RegExp(bad));
  }
});
test('T-STORY-coverage: bidirectional membership and filenames are enforced',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'craftmax-story-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  await mkdir(join(dir,'docs'));await mkdir(join(dir,'stories'));
  const r=pathToFileURL(dir+'/');
  await writeFile(join(dir,'docs/stories.md'),'| US-OWN-01 |\n');
  await assert.rejects(loadCatalog(r),/missing=\[US-OWN-01\]/);
  await writeFile(join(dir,'stories/US-OWN-01.yaml'),'id: US-OWN-01\nmanual: pending feature\n');
  assert.equal((await loadCatalog(r)).length,1);
  await writeFile(join(dir,'stories/US-OWN-02.yaml'),'id: US-OWN-02\nmanual: pending feature\n');
  await assert.rejects(loadCatalog(r),/unknown=\[US-OWN-02\]/);
  await writeFile(join(dir,'stories/US-OWN-02.yaml'),'id: US-OWN-01\nmanual: pending feature\n');
  await assert.rejects(loadCatalog(r),/filename/);
});

const evidence = view => view==='wire' ? {request:{method:'hello',version:'9.9'},response:{error:{data:{code:'unsupported_version'}}},close:{code:4002},violations:[]} : view==='owner' ? {online:true} : {players:'There are 1 of a max of 20 players online: StoryOwner'};
function fixture({bad,hang=false}={}) {
  let closed=0;
  return {get closed(){return closed;},factory:()=>({
    async collect(step,{signal}) {
      if(hang) return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
      return step.view===bad ? {} : evidence(step.view);
    },async close(){closed++;}
  })};
}
test('T-STORY-three-views: all views recorded and independently checked',async()=>{
  const f=fixture(); const r=await executeStory(story(),f.factory);
  assert.equal(r.status,'passed');assert.equal(r.transcript.length,4);assert.equal(f.closed,1);
  assert.deepEqual(new Set(r.transcript.map(t=>t.view)),new Set(['owner','wire','server']));
  assert.ok(r.transcript.every(t=>t.ok));
});
for(const bad of ['wire','owner','server']) test(`T-STORY-three-views: broken ${bad} cannot pass`,async()=>{
  const f=fixture({bad});const r=await executeStory(story(),f.factory);
  assert.equal(r.status,'failed');assert.match(r.reason,new RegExp(bad));assert.equal(f.closed,1);
  assert.equal(r.transcript.at(-1).ok,false);
});
test('T-STORY-timeout: abort pending work and close fixture exactly once',async()=>{
  const f=fixture({hang:true});const s=story();s.timeoutMs=20;
  const r=await executeStory(s,f.factory);
  assert.equal(r.status,'failed');assert.match(r.reason,/timed out/);assert.equal(f.closed,1);
});
test('T-STORY-manual: no fixture called and the server operator reason visible',async()=>{
  const r=await executeStory({id:'US-SRV-01',needs:'server',manual:'needs server staging staging'},()=>assert.fail('must not connect'));
  assert.equal(r.status,'skipped');assert.match(r.reason,/needs: server/);assert.deepEqual(r.transcript,[]);
});
test('T-STORY-paper: closing pending silent RCON auth destroys the real socket',async t=>{
  let peer;
  const server=net.createServer(socket=>{peer=socket;socket.on('data',()=>{});});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const previous=process.env.RCON_PORT;
  process.env.RCON_PORT=String(server.address().port);
  t.after(()=>{if(previous===undefined)delete process.env.RCON_PORT;else process.env.RCON_PORT=previous;peer?.destroy();server.close();});
  const session=paperSession();
  const controller=new AbortController();
  const collected=session.collect({view:'server'},{signal:controller.signal});
  const refused=assert.rejects(collected,/fixture closed/);
  await new Promise(resolve=>server.once('connection',resolve));
  const closed=new Promise(resolve=>peer.once('close',resolve));
  await session.close();await refused;
  await Promise.race([closed,new Promise((_,reject)=>{const timer=setTimeout(()=>reject(new Error('socket leaked')),500);timer.unref();})]);
  assert.equal(peer.destroyed,true);
});

test('T-STORY-cli: fail closed on typos, unimplemented real mind, unknown ID, selected manual',()=>{
  const run=(...args)=>spawnSync(process.execPath,['evals/stories/run.mjs',...args],{cwd:root,encoding:'utf8',timeout:10000});
  assert.equal(run('--check-coverage').status,0);
  for(const args of [['--id','US-OWN-99'],['--id','bad'],['--mind','real'],['--unknown'],['--check-coverage','--id','US-OWN-01']]) assert.equal(run(...args).status,1,args.join(' '));
  const manual=run('--id','US-SRV-01');assert.equal(manual.status,2);assert.match(manual.stdout,/needs: server/);
  assert.doesNotMatch(manual.stdout,/"status":"passed"/);
});