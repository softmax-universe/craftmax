// Explicit synthetic staff replies; these tests are NOT physical Paper proof.
import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {PaperObservations,parsePaperObservation} from './paper-observations.mjs';
const uuid=n=>`${n.toString().padStart(8,'0')}-0000-0000-0000-000000000000`;
const bodies=['h_tavi','h_mira','h_ada','h_cora','h_oren'];
const sample=(body,session=uuid(1))=>({body,session,generation:uuid(2),
  location:{world:uuid(3),pos:{x:1,y:78,z:2}},players:[{id:'p_fixture',online:true,data_class:'minor',
    location:{world:uuid(3),pos:{x:1,y:78,z:3}}}]});
const raw=s=>`villager-observation: ${JSON.stringify(s)}`;
const until=async pred=>{for(let i=0;i<200;i++){if(pred())return;await sleep(10);}throw Error('timed out');};
test('staff observation projects only real fields and anchors expiry to query send, never receipt',()=>{
  const s=sample(bodies[0]);s.secret_extra='not retained';
  const result=parsePaperObservation(raw(s),bodies[0],100,2000);
  assert.equal(result.snapshot.validUntil,2600);assert.equal(JSON.stringify(result).includes('secret_extra'),false);
  assert.equal(result.snapshot.click,null);
  for(const now of [2600,2700])assert.throws(()=>parsePaperObservation(raw(s),bodies[0],100,now),/unavailable/);
  assert.throws(()=>parsePaperObservation(raw(s),'h_other',100,200),/invalid/);
  assert.throws(()=>parsePaperObservation('villager-observation: unavailable',bodies[0],100,200),/invalid/);
  s.players.push(s.players[0]);assert.throws(()=>parsePaperObservation(raw(s),bodies[0],100,200),/invalid/);
});
test('independent query loop publishes actual samples and fences on adapter session replacement',async t=>{
  let session=uuid(1),closed=false,loss=0;
  const rcon={run:async command=>raw(sample(command.split(' ')[2],session)),close:()=>{closed=true;}};
  const source=new PaperObservations({rcon,bodies});t.after(()=>source.close());
  const client={hello:{server:'fixture',session:uuid(1)},violations:[],next:()=>new Promise(()=>{})};
  const detach=source.attach(client,()=>{loss++;});
  await until(()=>source.snapshot('h_oren'));
  const before=source.snapshot('h_tavi').validUntil;
  await until(()=>source.snapshot('h_tavi').validUntil>before);
  session=uuid(4);await until(()=>loss===1);
  assert.equal(closed,true);assert.equal(source.snapshot('h_tavi'),null);detach();assert.equal(loss,1);
});
test('a different or missing action-session nonce rejects the first RCON sample',async t=>{
  for(const session of [uuid(9),undefined]) {
    let loss=0;
    const source=new PaperObservations({bodies,rcon:{run:async cmd=>raw(sample(cmd.split(' ')[2])),close(){}}});
    t.after(()=>source.close());
    source.attach({hello:{session},violations:[],next:()=>new Promise(()=>{})},()=>{loss++;});
    await until(()=>loss===1);assert.equal(source.snapshot('h_tavi'),null);
  }
});

test('source drops authority on a missing body after admission, with no fabricated position fallback',async t=>{
  let release,closed=false,loss=0,calls=0;
  const source=new PaperObservations({bodies,rcon:{run:()=>++calls===1?Promise.resolve(raw(sample('h_tavi'))):new Promise(r=>{release=r;}),close:()=>{closed=true;}}});
  t.after(()=>source.close());
  source.attach({hello:{session:uuid(1)},violations:[],next:()=>new Promise(()=>{})},()=>{loss++;});
  await until(()=>release);
  assert.equal(source.snapshot('h_mira'),null);
  release('villager-observation: unavailable');await until(()=>loss===1);assert.equal(closed,true);
});
test('only current authenticated click projections reach snapshot and detach erases retained player state',async t=>{
  let deliver;
  const source=new PaperObservations({bodies,rcon:{run:async cmd=>raw(sample(cmd.split(' ')[2])),close(){}}});
  t.after(()=>source.close());
  const client={hello:{session:uuid(1)},violations:[],next:()=>new Promise(r=>{deliver=r;})};
  const detach=source.attach(client,()=>assert.fail('unexpected loss'));
  await until(()=>source.snapshot('h_oren')&&deliver);
  deliver({method:'villager.clicked',params:{seq:1,body:'h_tavi',data:{villager:'h_tavi',player:'p_fixture',click:'click-fixture',text:'not retained'}}});
  await until(()=>source.snapshot('h_tavi').click);
  const s=source.snapshot('h_tavi');assert.equal(s.click.token,'click-fixture');assert.equal(JSON.stringify(s).includes('not retained'),false);
  assert.equal(source.snapshot('h_mira').click,null);detach();assert.equal(source.snapshot('h_tavi'),null);
});
test('single event drain authenticates helper owner/body state before fan-out and erases it on revocation',async t=>{
  let deliver,nextCalls=0,loss=0;
  const source=new PaperObservations({bodies,rcon:{run:async cmd=>raw(sample(cmd.split(' ')[2])),close(){}}});
  t.after(()=>source.close());
  const client={hello:{session:uuid(1)},violations:[],next:()=>{nextCalls++;return new Promise(r=>{deliver=r;});}};
  source.attach(client,()=>{loss++;});
  const seen=[];source.subscribe(event=>seen.push({method:event.method,snapshot:source.helperSnapshot('h_pip')}));
  await until(()=>deliver);
  const send=async(method,seq,data)=>{
    const before=nextCalls;deliver({method,params:{seq,body:'h_pip',data}});await until(()=>nextCalls>before);
  };
  await send('body.appeared',1,{name:'[AI] Pip',kind:'allay',owner:{player:'p_owner',online:true},pos:{x:1,y:78,z:2}});
  assert.equal(seen[0].snapshot.owner,'p_owner');assert.equal(source.helperByName('[AI] Pip').body,'h_pip');
  const copy=source.helperSnapshot('h_pip');copy.owner='p_foreign';assert.equal(source.helperSnapshot('h_pip').owner,'p_owner');
  await send('mc.state',2,{owner:{online:false},pos:{x:2,y:78,z:2}});
  assert.equal(seen[1].snapshot.online,false);
  await send('body.gone',3,{reason:'killed'});assert.equal(seen[2].snapshot,null);
  assert.equal(nextCalls,4);assert.equal(loss,0);
  source.close();assert.equal(source.helperByName('[AI] Pip'),null);assert.equal(source.helperSnapshot('h_pip'),null);
});
