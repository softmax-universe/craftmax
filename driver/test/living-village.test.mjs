import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateParams,validateResult,opKind} from '../src/schema.mjs';
import {cast,villagePlan,buildVillage} from '../../packs/demo-town/build-village.mjs';
import {Connector} from '../src/client.mjs';
import limits from '../../spec/v0.1/reference-limits.json' with {type:'json'};
const params=args=>({body:'h_dot',deadline_s:10,args});
test('product act/request/raw ambient text cannot bypass trusted text custody',async()=>{
  const c=new Connector({url:'ws://127.0.0.1:1',token:'test-only'});const frames=[];
  c.ws={send:raw=>frames.push(raw)};c.hello={limits};
  await assert.rejects(c.act('villager.say_local','h_dot',{text:'Hello.'}),/text_suppressed/);
  await assert.rejects(c.request('villager.say_local',params({text:'Hello.'})),/text_suppressed/);
  await assert.rejects(c.sendRaw({jsonrpc:'2.0',id:'ambient',method:'villager.say_local',params:params({text:'Hello.'})}),/text_suppressed/);
  assert.deepEqual(frames,[]);c.pacer.close();
});
test('mobile villager schemas require integer destinations, typed nearby IDs and bounded ambient text',()=>{
  assert.equal(opKind('villager.move'),'task');
  for(const [op,args] of [['villager.move',{x:2,y:78,z:4}],['villager.look',{target:'h_other'}],['villager.look',{target:'p_owner'}],['villager.say_local',{text:'Welcome.'}]]) {
    assert.equal(validateParams(op,params(args)).ok,true);
    assert.equal(validateParams(op,params({...args,extra:true})).ok,false);
    for(const field of Object.keys(args)) {const a={...args};delete a[field];assert.equal(validateParams(op,params(a)).ok,false);}
  }
  for(const args of [{x:1.5,y:78,z:0},{x:10001,y:78,z:0},{x:0,y:-65,z:0},{x:0,y:320,z:0},{player:'p_owner'}])
    assert.equal(validateParams('villager.move',params(args)).ok,false);
  for(const target of ['', 'raw-uuid',42,null]) assert.equal(validateParams('villager.look',params({target})).ok,false);
  for(const text of ['',null,'x'.repeat(1001)]) assert.equal(validateParams('villager.say_local',params({text})).ok,false);
  for(const click of ['click',undefined]) {
    const a={text:'Hello.'};if(click)a.click=click;
    assert.equal(validateParams('villager.say_local',params(a)).ok,!click);
  }
  assert.equal(validateResult('villager.look',{status:'done',code:'looked',note:'',evidence:{}}).ok,true);
  assert.equal(validateResult('villager.move',{status:'done',code:'arrived',note:'',evidence:{pos:{x:2,y:78,z:4}}}).ok,true);
  assert.equal(validateResult('villager.move',{status:'done',code:'arrived',note:'',evidence:{}}).ok,false);
  assert.equal(validateResult('villager.say_local',{status:'done',code:'shown',note:'',evidence:{shown:'Hello.',moderation:'passed'}}).ok,true);
  assert.equal(validateResult('villager.say_local',{status:'done',code:'shown',note:'',evidence:{shown:'Hello.'}}).ok,false);
});
test('Demo Village plan is deterministic, bounded and spawns five profession/home bindings',()=>{
  assert.deepEqual(villagePlan(),villagePlan());
  assert.equal(cast.length,5); assert.equal(new Set(cast.map(v=>v.name)).size,5);
  assert.equal(new Set(cast.map(v=>v.profession)).size,5);
  for(const v of cast) assert.ok(v.home && Math.abs(v.x)<29 && Math.abs(v.z)<29);
  const plan=villagePlan();assert.equal(plan.filter(c=>c.startsWith('cmvillager spawn')).length,5);
  assert.ok(plan.includes('setworldspawn 5 78 10'));
  for(const c of plan.filter(c=>c.startsWith('fill '))) {
    const [x,y,z,X,Y,Z]=c.split(' ').slice(1,7).map(Number);
    assert.ok((X-x+1)*(Y-y+1)*(Z-z+1)<=32768,c);
    assert.ok(x>=-30 && X<=30 && z>=-30 && Z<=30 && y>=77 && Y<=86,c);
  }
});
test('builder refuses failed staff commands/spawns and missing physical readback',async()=>{
  await assert.rejects(buildVillage({run:async()=> 'Unknown or incomplete command'}),/refused/);
  await assert.rejects(buildVillage({run:async c=>c.startsWith('cmvillager spawn')?'no spawn':''}),/spawn failed/);
  let n=0;
  await assert.rejects(buildVillage({run:async c=>c.startsWith('cmvillager spawn')?`spawned h_${++n}`:''}),/readback failed/);
});
