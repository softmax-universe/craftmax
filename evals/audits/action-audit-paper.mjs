// Controlled physical qualification, NOT a natural model failure or replay.
import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {appendFileSync, readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {auditActions} from '../replay/action-audit.mjs';

const label='controlled-physical-qualification-not-natural-model-failure';
const hash=s=>createHash('sha256').update(s).digest('hex');
const xyz=p=>`${p.x} ${p.y} ${p.z}`;
const cells=Array.from({length:4},(_,i)=>({x:2+i%2,y:78,z:2+Math.floor(i/2)}));
const copy=structuredClone;

// Original producer envelopes are saved synchronously BEFORE entering Connector.
// Raw returned frames are retained, never reconstructed from expected outcomes.
export async function dispatchCaptured(path, action, dispatch) {
  const original=copy(action);
  appendFileSync(path,JSON.stringify({type:'action',value:original})+'\n',{mode:0o600});
  const response=await dispatch(copy(original));
  appendFileSync(path,JSON.stringify({type:'response',value:copy(response)})+'\n');
  assert.equal(response.id,original.correlation_id,'returned correlation mismatch');
  assert.ok(response.result&&!response.error,'actual result required');
  return response;
}

export function sealCapture(path, metadata) {
  const bytes=readFileSync(path,'utf8');
  writeFileSync(`${path}.seal.json`,JSON.stringify({version:1,sha256:hash(bytes),metadata})+'\n',{flag:'wx',mode:0o600});
}

export function readCapture(path) {
  const bytes=readFileSync(path,'utf8'),seal=JSON.parse(readFileSync(`${path}.seal.json`,'utf8'));
  assert.equal(seal.version,1);assert.equal(hash(bytes),seal.sha256,'capture digest mismatch');
  assert.ok(bytes.endsWith('\n'),'truncated capture');
  const rows=bytes.trim().split('\n').map(s=>JSON.parse(s));
  const actions=[],results=[],responses=[],ids=new Set();
  assert.ok(rows.length>0&&rows.length%2===0,'missing receipt');
  for(let i=0;i<rows.length;i+=2){
    const a=rows[i],r=rows[i+1];
    assert.equal(a.type,'action');assert.equal(r.type,'response','missing receipt');
    assert.equal(a.value.kind,'mc.place');assert.equal(typeof a.value.body,'string');assert.ok(a.value.body);
    assert.equal(typeof a.value.correlation_id,'string');assert.ok(a.value.correlation_id);
    const key=JSON.stringify([a.value.body,a.value.correlation_id]);assert.ok(!ids.has(key),'duplicate action');ids.add(key);
    assert.equal(r.value.id,a.value.correlation_id,'returned correlation mismatch');
    assert.equal(r.value.jsonrpc,'2.0');assert.ok(r.value.result&&!r.value.error,'actual result required');
    actions.push(a.value);responses.push(r.value);
    results.push({kind:'mc.result',body:a.value.body,correlation_id:r.value.id,payload:r.value.result});
  }
  const m=seal.metadata;
  assert.equal(m?.label,label,'false physical provenance');
  assert.equal(m?.fixture?.kind,'owned-disposable-paper','false physical provenance');
  assert.equal(m.fixture.platform,'linux');assert.ok(Number.isInteger(m.fixture.pid)&&m.fixture.pid>0);
  assert.equal(typeof m.fixture.world,'string');assert.ok(m.fixture.world.startsWith('/'));
  assert.ok(['stuck','normal'].includes(m.controller));
  assert.equal(actions.length,m.controller==='stuck'?12:4,'bounded controller count');
  assert.equal(new Set(actions.map(a=>a.body)).size,1,'body mismatch');
  assert.equal(actions[0].body,m.body,'provenance body mismatch');
  for(const [i,a] of actions.entries())assert.deepEqual(a.payload,{...cells[i%4],block:'minecraft:dirt'},'original target mismatch');
  assert.equal(m.world.length,4,'four independent cells required');
  for(const [i,w] of m.world.entries()){
    assert.deepEqual(w.pos,cells[i]);
    const before=m.controller==='stuck'?'minecraft:stone':'minecraft:air';
    const after=m.controller==='stuck'?'minecraft:stone':'minecraft:dirt';
    for(const [phase,expected] of [['before',before],['after',after]]){
      assert.equal(w[phase].client,expected,'client world mismatch');
      assert.equal(w[phase].block,expected);
      assert.equal(w[phase].command,`execute if block ${xyz(w.pos)} ${expected}`);
      assert.match(w[phase].response,/Test passed/,'server world mismatch');
    }
  }
  const audit=auditActions({actions,results});
  assert.equal(audit.counts.unknown,0,'invalid/missing receipts');
  assert.equal(audit.distinctTargetedCells,4);
  assert.equal(audit.stuck,m.controller==='stuck','controller outcome mismatch');
  assert.equal(audit.counts[m.controller==='stuck'?'blocked':'done'],actions.length,'unexpected outcomes');
  return {label,captureSha256:seal.sha256,controller:m.controller,actions,results,responses,world:m.world,audit};
}

export function saveReport(path,captures) {
  const report={version:1,label,runs:captures.map(p=>{const c=readCapture(p);return {controller:c.controller,captureSha256:c.captureSha256,world:c.world,audit:c.audit};})};
  assert.deepEqual(report.runs.map(r=>r.controller),['stuck','normal']);
  writeFileSync(path,JSON.stringify(report,null,2)+'\n',{flag:'wx',mode:0o600});
  return readReport(path,captures);
}
export function readReport(path,captures) {
  const actual=JSON.parse(readFileSync(path,'utf8'));
  const expected={version:1,label,runs:captures.map(p=>{const c=readCapture(p);return {controller:c.controller,captureSha256:c.captureSha256,world:c.world,audit:c.audit};})};
  assert.deepEqual(actual,expected,'report differs from sealed captures');return actual;
}

export async function runPaper() {
  const env=process.env;
  assert.equal(env.CRAFTMAX_ACTION_AUDIT_PAPER,'1','set CRAFTMAX_ACTION_AUDIT_PAPER=1 for owned Paper only');
  // No default endpoint, fake fallback, or environment overrides of fixture routes.
  const {requireDisposable,acquireDisposableLease,verifyOwnedReference}=await import('../jobs/safety.mjs');
  requireDisposable(env);verifyOwnedReference(env);
  const release=acquireDisposableLease(env),cleanup=[];
  try {
    const {productFixture}=await import('../stories/product-fixture.mjs');
    const {until}=await import('../../driver/conformance/fixture.mjs');
    const {setHand}=await import('../../driver/conformance/blocks-fixture.mjs');
    const f=await productFixture({after:fn=>cleanup.push(fn)});
    const out=resolve(env.CRAFTMAX_ACTION_AUDIT_OUT??join(env.CRAFTMAX_STATE,`action-audit-${randomUUID()}`));
    mkdirSync(out,{recursive:false,mode:0o700});
    const fixture={kind:'owned-disposable-paper',platform:process.platform,
      pid:Number(readFileSync(join(env.CRAFTMAX_STATE,'paper.pid'),'utf8')),world:resolve(env.CRAFTMAX_STATE)};
    const observe=async(pos,block)=>{
      const command=`execute if block ${xyz(pos)} ${block}`;
      const response=await f.r.run(command);assert.match(response,/Test passed/);
      await until(()=>f.o.blockAt(pos.x,pos.y,pos.z)===block.slice(10));
      return {command,response,block,client:`minecraft:${f.o.blockAt(pos.x,pos.y,pos.z)}`};
    };
    const paths=[];
    for(const controller of ['stuck','normal']){
      const path=join(out,`${controller}.jsonl`);paths.push(path);
      writeFileSync(path,'',{flag:'wx',mode:0o600});
      // Center above the four cells: all targets remain visible and in reach,
      // including after the first normal placements change line of sight.
      const moved=await f.session.request('mc.goto',f.body,{x:2,y:80,z:2},10);
      assert.equal(moved.result?.status,'done','fixture positioning must complete');
      await setHand(f,'minecraft:dirt',32);
      const world=[];
      for(const pos of cells){
        const block=controller==='stuck'?'minecraft:stone':'minecraft:air';
        await f.r.run(`setblock ${xyz(pos)} ${block}`);
        world.push({pos,before:await observe(pos,block)});
      }
      // Fixed script, 12 attempts on four occupied cells vs four clean placements.
      // No inferred model behaviour and no retry of uncertain actions.
      for(let i=0;i<(controller==='stuck'?12:4);i++){
        const target=cells[i%4];
        const position=await f.session.request('mc.goto',f.body,{x:target.x,y:80,z:target.z},5);
        assert.equal(position.result?.status,'done','per-target fixture positioning must complete');
        const action={kind:'mc.place',body:f.body,correlation_id:randomUUID(),payload:{...target,block:'minecraft:dirt'}};
        await dispatchCaptured(path,action,a=>f.session.connector.act(a.kind,a.body,a.payload,{id:a.correlation_id,deadline_s:5}));
      }
      for(const w of world)w.after=await observe(w.pos,controller==='stuck'?'minecraft:stone':'minecraft:dirt');
      assert.deepEqual(f.c.violations,[]);verifyOwnedReference(env);
      sealCapture(path,{label,controller,fixture,body:f.body,world});
      readCapture(path); // Always reread sealed disk bytes before auditActions.
    }
    const reportPath=join(out,'report.json');const report=saveReport(reportPath,paths);
    return {out,reportPath,report};
  }finally{
    try {for(const fn of cleanup.reverse())await fn();}finally{release();}
  }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  runPaper().then(({out,report})=>console.log(JSON.stringify({out,report}))).catch(error=>{
    console.error(`Action audit Paper qualification failed: ${error.message}`);process.exitCode=1;
  });
}
