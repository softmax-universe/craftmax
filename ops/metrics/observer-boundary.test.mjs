import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Metrics,observeConnector} from './metrics.mjs';
import {Connector} from '../../connector/index.mjs';
import {endpoint,until,bodyId} from '../../connector/test/endpoint.mjs';

for(const behavior of ['changing','throwing','toJSON']) test(`observer preserves Connector snapshot semantics: ${behavior}`,async t=>{
  const root=await mkdtemp(join(tmpdir(),'metrics-args-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const e=await endpoint(t);let now=0;
  e.respond=(ws,m)=>{now=1000;ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'done',code:'shown',note:'',evidence:{shown:m.params.args.text,moderation:'passed'}}}));};
  const c=new Connector({servers:[e.config],minIntervalMs:1,textSafety:{root,context:()=>({owner:'p_owner1',available:true,villager:bodyId(1),click:'current',policy:{data_class:'minor',reply_chars:{minor:120,adult:300},owner_online:true,reply_allowed:true}})}});
  const metrics=new Metrics({servers:['fixture']}),scope=metrics.scope('fixture','villager');
  const observed=observeConnector(c,()=>scope,{localScope:scope,now:()=>now});
  t.after(()=>{observed.close();c.stop();});c.start();await until(()=>c.routes.size===1);
  c.routes.get(bodyId(1)).capabilities.ops.push('villager.say');
  const event=JSON.parse(await readFile(new URL('../../spec/v0.1/examples/valid/event.villager.clicked.json',import.meta.url))).message;
  Object.assign(event.params,{body:bodyId(1),seq:++e.latest.seq,at:Date.now()});Object.assign(event.params.data,{villager:bodyId(1),player:'p_owner1',click:'current'});
  let received=false;c.on('notification',({message})=>{if(message.method==='villager.clicked')received=true;});e.latest.send(JSON.stringify(event));await until(()=>received);
  let reads=0;
  const payload={villager:bodyId(1),player:'p_owner1',text:'Welcome to the village.'};
  const args=behavior==='toJSON'?{toJSON(){reads++;return {...payload,click:'current'};}}:
    {...payload,get click(){reads++;if(behavior==='throwing')throw new Error('caller getter');return reads===1?'current':'wrong';}};
  const result=await observed.act('villager.say',bodyId(1),args);
  assert.equal(reads,1,'only Connector reads caller-owned JSON');
  assert.equal(result.result.code,behavior==='throwing'?'bad_args':'shown');
  assert.equal(e.applications.length,behavior==='throwing'?0:1);
  assert.match(metrics.text(),new RegExp('reply_latency_seconds_count\\{kind="villager",server="fixture",surface="villager"\\} '+(behavior==='throwing'?0:1)+'\\n'));
  if(behavior!=='throwing'){
    const observation=c.actionObservation(result);assert.equal(observation.click,'current');assert.ok(Object.isFrozen(observation));
    assert.equal(c.actionObservation({...result}),undefined,'receipt identity, not caller-supplied fields');
  }
});

test('idle-unfinished population distinguishes waiting without a job from unfinished work',async()=>{
  const dashboard=JSON.parse(await readFile(new URL('./dashboard.json',import.meta.url)));
  const expr=dashboard.panels.find(p=>p.title==="Helpers don't get stuck").targets[1].expr;
  assert.match(expr,/sum\(craftmax_idle_unfinished_helpers\)/);
  const metrics=new Metrics({servers:['fixture']}),scope=metrics.scope('fixture','allay');
  scope.enable('helpers');scope.set('helpers',10,{state:'waiting'});
  scope.enable('idle_unfinished_helpers');scope.set('idle_unfinished_helpers',0);
  assert.match(metrics.text(),/idle_unfinished_helpers\{kind="allay",server="fixture"\} 0\n/);
  scope.set('idle_unfinished_helpers',10);
  assert.match(metrics.text(),/idle_unfinished_helpers\{kind="allay",server="fixture"\} 10\n/);
});
