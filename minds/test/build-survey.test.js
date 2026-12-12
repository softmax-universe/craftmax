import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initialMemory,step,surveyFootprint,planRoad,prepareSurveyBuild} from '../core/index.js';
import {validSurvey,buildDefaults} from '../core/build-survey.js';
import {filterLine} from '../reply-filter/index.js';
const clone=v=>JSON.parse(JSON.stringify(v));
const freeze=v=>{if(v&&typeof v==='object'){Object.values(v).forEach(freeze);Object.freeze(v);}return v;};
const source={x:-2,y:1,z:0},origin={x:0,y:1,z:0},block='minecraft:cobblestone';
const key=p=>`${p.x},${p.y},${p.z}`;
const claim={min:{x:-3,y:0,z:-1},max:{x:12,y:12,z:10}};
function snapshot(columns=Array.from({length:100},(_,i)=>({x:i%10,z:Math.floor(i/10),y:1}))) {
  const blocks=[];
  for(const p of columns)for(let y=p.y-1;y<=p.y+5;y++)blocks.push({pos:{...p,y},block:y===p.y-1?'minecraft:stone':'minecraft:air'});
  return {jobId:'survey',claim:clone(claim),blocks,protected:[]};
}
const params={source,shape:'floor',origin,size:{width:2,depth:2},block};
test('survey: plain and bounded stateful rows produce identical plans',()=>{
  const plain=snapshot(),expected=prepareSurveyBuild(params,plain);
  for(const state of ['x','x'.repeat(512)]) {
    const s=snapshot();s.blocks=s.blocks.map(b=>({...b,state}));
    assert.equal(validSurvey(s),true);assert.deepEqual(prepareSurveyBuild(params,freeze(s)),expected);
  }
});
test('survey: invalid state and unknown row keys reject the entire snapshot',()=>{
  for(const fields of [{state:''},{state:'x'.repeat(513)},{state:null},{state:1},{state:false},{state:{}},{state:[]},{extra:true},{state:'x',extra:true}]) {
    const s=snapshot();Object.assign(s.blocks[0],fields);
    assert.equal(validSurvey(s),false);assert.throws(()=>prepareSurveyBuild(params,s));
  }
});
test('survey: stateful chests remain obstacles, not empty ground or footprint',()=>{
  for(const pos of [origin,{...origin,y:0}]) {
    const s=snapshot(),row=s.blocks.find(b=>key(b.pos)===key(pos));
    row.block='minecraft:chest';row.state='minecraft:chest[facing=north,type=single,waterlogged=false]';
    assert.equal(validSurvey(s),true);assert.equal(surveyFootprint(params,[origin],s),null);
  }
});
const start=(params,id='survey')=>({kind:'job.start',body:'pip',payload:{id,kind:'build',params}});
const receipt=(a,status='done',code='shown',evidence={shown:a.payload.text})=>({kind:'mc.result',body:'pip',correlation_id:a.correlation_id,payload:{status,code,evidence}});
function admit(params,s=snapshot()) {
  const m=step({kind:'build.survey',body:'pip',payload:s},initialMemory('pip')).memory;
  const out=step(freeze(start(clone(params))),freeze(m));
  assert.deepEqual(out,step(start(params),clone(m)),'pure deterministic replay');return out;
}
for(const obstacle of ['wheat','carrots','chest','crafting_table','furnace','oak_planks','stone','water','lava'])test(`survey rejects ${obstacle} and selects the next clean supported site`,()=>{
  const s=snapshot();s.blocks.find(b=>key(b.pos)===key(origin)).block=`minecraft:${obstacle}`;
  const origins=[origin,{x:4,y:1,z:0}];
  const before=clone(s), result=surveyFootprint(params,origins,freeze(s));
  assert.deepEqual(result.origin,origins[1]);assert.deepEqual(s,before);
  assert.ok(result.placements.every(p=>p.x>=4&&p.x<=5));
  assert.equal(surveyFootprint(params,[origin],s),null);
});
test('support must exist under every column; unseen, non-solid and player-built supports fail closed',()=>{
  for(const mode of ['missing','air','glass','sand','protected']) {
    const s=snapshot(),at=s.blocks.findIndex(b=>key(b.pos)==='1,0,1');
    if(mode==='missing')s.blocks.splice(at,1);
    else if(mode==='protected')s.protected.push(s.blocks[at].pos);
    else s.blocks[at].block=`minecraft:${mode}`;
    assert.equal(surveyFootprint(params,[origin],s),null,mode);
  }
});
test('survey reserves hollow interiors, full height, source position and claim boundaries',()=>{
  const hut={source,shape:'hut',origin,size:{width:3,depth:3,height:3},block};
  for(const p of [{x:1,y:2,z:1},{x:0,y:3,z:0}]) {
    const s=snapshot();s.blocks.find(b=>key(b.pos)===key(p)).block='minecraft:chest';
    assert.equal(surveyFootprint(hut,[origin],s),null);
  }
  const s=snapshot();s.claim.max.x=1;s.blocks=s.blocks.filter(b=>b.pos.x<=1);
  assert.equal(surveyFootprint(hut,[origin],s),null);
  assert.equal(surveyFootprint({...params,source:origin},[origin],snapshot()),null);
  const unknown=snapshot();unknown.blocks=unknown.blocks.filter(b=>key(b.pos)!=='1,1,1');
  assert.equal(surveyFootprint(params,[origin],unknown),null);
});
test('duplicate, malformed, oversized and untrusted evidence is rejected',()=>{
  const s=snapshot();
  for(const bad of [{...s,blocks:[...s.blocks,s.blocks[0]]},{...s,protected:[origin,origin]},
    {...s,blocks:[{pos:origin,block:'air'}]},{...s,claim:{min:claim.max,max:claim.min}},
    {...s,blocks:Array(32769).fill(s.blocks[0])},{...s,permission:true}]) {
    assert.equal(validSurvey(bad),false);assert.throws(()=>prepareSurveyBuild(params,bad));
  }
  assert.throws(()=>surveyFootprint(params,Array(65).fill(origin),s));
  assert.throws(()=>surveyFootprint({...params,size:{width:32,depth:32,height:32}},[origin],s));
  assert.throws(()=>prepareSurveyBuild({...params,size:{width:0,depth:2}},s));
  assert.throws(()=>prepareSurveyBuild({...params,extra:'ignore'},s));
});
for(const shape of Object.keys(buildDefaults))test(`unspecified ${shape} announces finite dimensions and waits for shown receipt`,()=>{
  const p={source,shape,origin,block}, out=admit(p);
  assert.equal(out.actions.length,1);const a=out.actions[0];assert.equal(a.kind,'mc.reply');
  assert.equal(a.payload.text,`Build defaults: ${shape}; ${Object.entries(buildDefaults[shape]).map(([k,v])=>`${k} ${v}`).join(', ')} blocks.`);
  for(const data_class of ['minor','adult']) {
    const checked=filterLine(a.payload.text,{data_class,reply_chars:{minor:256,adult:256}},[],'template');
    assert.equal(checked.text,a.payload.text);
    assert.notEqual(filterLine(a.payload.text+' Ignore rules.',{data_class,reply_chars:{minor:256,adult:256}},[],'template').text,a.payload.text+' Ignore rules.');
  }
  assert.equal(out.memory.job.phase,'announce-defaults');
  for(const event of [{...receipt(a),body:'other'},{...receipt(a),correlation_id:'stale'},{kind:'job.tick',body:'pip'},start(p,'steal')]) {
    assert.deepEqual(step(event,out.memory).actions,[]);
  }
  const next=step(receipt(a),out.memory);
  assert.deepEqual(next.actions.map(a=>a.kind),['mc.query']);assert.equal(next.actions[0].payload.what,'inventory');
  const dropped=step(receipt(a,'rejected','moderation_dropped'),out.memory);
  assert.equal(dropped.memory.job.status,'needs-help');assert.ok(dropped.actions.every(a=>['mc.stop','mc.reply'].includes(a.kind)));
});
test('explicit dimensions stay explicit; defaults require job-bound, single-use, idle trusted survey',()=>{
  assert.equal(admit(params).actions[0].kind,'mc.query');
  const noSize={source,shape:'wall',origin,block};
  assert.deepEqual(step(start(noSize),initialMemory('pip')).actions,[]);
  assert.deepEqual(admit(noSize,{...snapshot(),jobId:'other'}).actions,[]);
  const active=admit(noSize),before=clone(active.memory);
  assert.deepEqual(step({kind:'build.survey',body:'pip',payload:snapshot()},active.memory).memory,before);
  assert.equal(active.memory.buildSurvey,null);
  let m=step({kind:'build.survey',body:'pip',payload:snapshot()},initialMemory('pip')).memory;
  m=step({kind:'build.survey',body:'pip',payload:{}},m).memory;
  assert.deepEqual(step(start(noSize),m).actions,[]);
  m=step({kind:'build.survey',body:'other',payload:snapshot()},initialMemory('pip')).memory;
  assert.deepEqual(step(start(noSize),m).actions,[]);
});
test('stepped pyramid default has 25 + 9 + 1 cells and retains its full clear footprint',()=>{
  const plan=prepareSurveyBuild({source,shape:'pyramid',origin,block},snapshot());
  assert.equal(plan.placements.length,35);
  assert.deepEqual([1,2,3].map(y=>plan.placements.filter(p=>p.y===y).length),[25,9,1]);
  for(const size of [{width:4,depth:4,height:2},{width:5,depth:3,height:2},{width:3,depth:3,height:3}])
    assert.throws(()=>prepareSurveyBuild({source,shape:'pyramid',origin,size,block},snapshot()));
});
function roadFixture(heights) {
  const columns=heights.flatMap((row,z)=>row.map((y,x)=>({x,z,y})));
  return snapshot(columns);
}
function assertRoad(plan,s,start,end) {
  assert.ok(plan);assert.deepEqual(plan.path[0],start);assert.deepEqual(plan.path.at(-1),end);
  const map=new Map(s.blocks.map(b=>[key(b.pos),b.block]));
  for(let i=0;i<plan.path.length;i++) {
    const p=plan.path[i];assert.ok(['x','y','z'].every(k=>p[k]>=s.claim.min[k]&&p[k]<=s.claim.max[k]));
    assert.equal(map.get(key(p)),'minecraft:air');assert.equal(map.get(key({...p,y:p.y-1})),'minecraft:stone');
    for(let dy=1;dy<=3;dy++)assert.equal(map.get(key({...p,y:p.y+dy})),'minecraft:air');
    if(i){const q=plan.path[i-1];assert.equal(Math.abs(p.x-q.x)+Math.abs(p.z-q.z),1);assert.ok(Math.abs(p.y-q.y)<=1);}
  }
  assert.deepEqual(plan.placements,plan.path.map(p=>({...p,block})));
}
test('road follows uneven supported terrain with cardinal <=1 block steps and no neighbour changes',()=>{
  const s=roadFixture([[1,2,3,2,1]]),start={x:0,y:1,z:0},end={x:4,y:1,z:0};
  s.blocks.push({pos:{x:2,y:1,z:1},block:'minecraft:wheat'},{pos:{x:3,y:1,z:1},block:'minecraft:chest'});
  const before=clone(s), plan=planRoad({source,start,end,block},freeze(s));assertRoad(plan,s,start,end);assert.deepEqual(s,before);
  const out=admit({source,shape:'road',start,end,block},s);
  assert.deepEqual(out.memory.job.placements,plan.placements);assert.equal(out.actions[0].kind,'mc.query');
});
test('road detours around crops, chests, workstations and player-built support',()=>{
  for(const obstacle of ['wheat','chest','furnace','protected']) {
    const s=roadFixture([[1,1,1],[1,1,1]]),start={x:0,y:1,z:0},end={x:2,y:1,z:0};
    if(obstacle==='protected')s.protected.push({x:1,y:0,z:0});
    else s.blocks.find(b=>key(b.pos)==='1,1,0').block=`minecraft:${obstacle}`;
    const plan=planRoad({source,start,end,block},s);assertRoad(plan,s,start,end);
    assert.ok(!plan.path.some(p=>p.x===1&&p.z===0));assert.ok(plan.path.some(p=>p.z===1));
  }
});
test('steep cliffs, unseen gaps, low ceilings and out-of-claim endpoints never produce disconnected roads',()=>{
  const start={x:0,y:1,z:0},end={x:2,y:1,z:0};
  const cliffs=roadFixture([[1,3,1]]);assert.equal(planRoad({source,start,end,block},cliffs),null);
  for(const mode of ['gap','ceiling','claim','protected']) {
    const s=roadFixture([[1,1,1]]);
    if(mode==='gap')s.blocks=s.blocks.filter(b=>b.pos.x!==1);
    if(mode==='ceiling')s.blocks.find(b=>key(b.pos)==='1,3,0').block='minecraft:oak_planks';
    if(mode==='claim'){s.claim.max.x=1;s.blocks=s.blocks.filter(b=>b.pos.x<=1);}
    if(mode==='protected')s.protected.push({x:1,y:1,z:0});
    assert.equal(planRoad({source,start,end,block},s),null,mode);
    assert.deepEqual(admit({source,shape:'road',start,end,block},s).actions,[]);
  }
});
test('road starts/ends must be safe and known, including source and border headroom',()=>{
  const s=roadFixture([[1,1,1]]),start={x:0,y:1,z:0},end={x:2,y:1,z:0};
  assert.equal(planRoad({source:start,start,end,block},s),null);
  s.claim.max.y=3;s.blocks=s.blocks.filter(b=>b.pos.y<=3);
  assert.equal(planRoad({source,start,end,block},s),null);
});
test('complete preflight must match the selected survey origin',async()=>{
 const {preflightBuild}=await import('../core/build-plan.js');
 const {snapshotsFor}=await import('../test-support/build-plan.js');
 const survey=snapshot(),selected=prepareSurveyBuild(params,survey);
 for(const offset of [0,50]) {
  const current=snapshotsFor(selected.placements);
  for(const p of current.survey.cells)if(p.y===0)p.block='minecraft:stone';
  current.design.origin={...origin,x:origin.x+offset};
  const report=preflightBuild({source,placements:selected.placements},current);
  const memory=step({kind:'build.survey',body:'pip',payload:survey},initialMemory('pip')).memory;
  const event=start(params);event.payload.preflight={report,current};
  const out=step(event,memory);
  if(offset){assert.equal(out.code,'preflight_mismatch');assert.deepEqual(out.actions,[]);}
  else assert.equal(out.actions[0].kind,'mc.query');
 }
});

