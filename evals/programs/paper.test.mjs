// Deliberately explicit opt-in: real disposable Paper, no model or provider.
import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,agree} from '../../driver/conformance/fixture.mjs';
import {setBlock,blockViews,inventory,query,drainStates} from '../../driver/conformance/blocks-fixture.mjs';
import {initialMemory,step} from '../../minds/programs/index.js';
import {loadPrograms,context} from './cases.mjs';
const rows=await loadPrograms();

test('T-JOB-programs Paper: twenty authored corpus instructions execute checked programs',
  {skip:process.env.CRAFTMAX_PROGRAM_PAPER!=='1',timeout:360000},async t=>{
  const f=await fixture(t),completed=[];
  let memory=initialMemory(f.body,f.data.owner.player,context);
  const advance=e=>{const out=step({...e,body:f.body},memory);memory=out.memory;return out.actions;};
  const send=async a=>{
    const response=await f.c.act(a.kind,f.body,a.payload,{id:a.correlation_id,deadline_s:30});
    assert.equal(response.result?.status,'done',JSON.stringify(response));
    return advance({kind:'mc.result',correlation_id:a.correlation_id,payload:response.result});
  };
  for(const row of rows) {
    const {source,target}=row.fixture;
    await inventory(f,[]);
    await setBlock(f,source,'minecraft:stone');await setBlock(f,target,'minecraft:air');
    // Preserve exact corpus instruction bytes on the owner chat path. The fixture
    // chooses the reviewed program, not a model: this is NOT grounding acceptance.
    f.c.inbox=f.c.inbox.filter(m=>m.method!=='mc.heard');
    f.o.bot.chat(`/msg Pip ${row.line}`);
    const heard=await f.c.next(m=>m.method==='mc.heard'&&m.params.body===f.body&&m.params.data.text===row.line);
    assert.equal(heard.params.data.player,f.data.owner.player);
    let actions=advance({kind:'program.offer',payload:{id:row.case_id,player:heard.params.data.player,program:row.program}});
    const acts=[];
    while(memory.inFlight) {
      assert.equal(actions.length,1);const a=actions[0];acts.push(a.kind);
      actions=await send(a);
      if(a.kind==='mc.goto') await agree(f,a.payload,1.5);
      if(a.kind==='mc.dig') {await blockViews(f,source,'minecraft:air');await inventory(f,[{item:'minecraft:stone',count:1}]);}
      if(a.kind==='mc.place') {await blockViews(f,target,'minecraft:stone');await inventory(f,[]);}
    }
    assert.deepEqual(acts,['mc.goto','mc.dig','mc.goto','mc.place'],JSON.stringify(memory.job.failure));
    assert.equal(memory.job.status,'checking');
    assert.deepEqual(advance({kind:'llm.reply',payload:{reply:{done:true}}}),[]);
    assert.equal(memory.job.status,'checking');
    // Discard any queued pre-result states, then obtain a new ordered adapter
    // observation. Only mc.state, not RCON or the result itself, closes until.
    drainStates(f);
    const observed=await query(f,'nearest_blocks');
    actions=advance({kind:'mc.state',payload:observed.state});
    assert.equal(memory.job.status,'done',JSON.stringify(observed.state));
    for(const a of actions) {assert.equal(a.kind,'mc.reply');await send(a);}
    await blockViews(f,source,'minecraft:air');await blockViews(f,target,'minecraft:stone');await inventory(f,[]);
    assert.deepEqual(f.c.violations,[]);
    completed.push(row.case_id);
    console.log('T-JOB-program',JSON.stringify({id:row.case_id,line:row.line,acts:acts.length,worldGoal:memory.job.status,threeViews:true}));
  }
  assert.equal(completed.length,20);assert.equal(new Set(completed).size,20);
  console.log('T-JOB-programs Paper',JSON.stringify({programs:completed.length,actions:completed.length*4,completed,failed:0,modelCalls:0}));
});
