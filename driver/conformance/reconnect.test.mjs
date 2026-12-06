import { test } from 'node:test';
import { arrivalTarget } from './capabilities.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { fixture, connector, agree, serverPos, sleep, distance, until } from './fixture.mjs';

const config=JSON.parse(readFileSync(process.env.CRAFTMAX_CONFIG ?? new URL('./config.demo.json',import.meta.url),'utf8'));
const logPath=(process.env.CRAFTMAX_ACTION_LOG ?? (process.env.CRAFTMAX_STATE ? `${process.env.CRAFTMAX_STATE}/paper/plugins/CraftmaxAdapter/actions.jsonl` : null) ?? config.action_log ?? '~/.cache/craftmax/server/paper/plugins/CraftmaxAdapter/actions.jsonl').replace(/^~(?=\/)/,homedir());
const rows=()=>readFileSync(logPath,'utf8').trim().split('\n').filter(Boolean).map(line=>JSON.parse(line));
const actionId=row=>row.id ?? row.action?.id;

test('disconnect logs one cancellation, stops the allay and reconnect starts a fresh session',async t=>{
  const f=await fixture(t),lines=[];
  f.o.bot.on('messagestr',text=>lines.push(text));
  // Baseline before submission isolates this invocation from earlier conformance runs.
  const baseline=rows().length,id='reconnect-reusable-action',initial=await serverPos(f);
  // No promise waits for a response on a deliberately destroyed connection.
  f.c.ops.set(id,'mc.goto');
  f.c.sendRaw({jsonrpc:'2.0',id,method:'mc.goto',params:{body:f.body,deadline_s:20,args:arrivalTarget(f.data,{x:22,y:78,z:22},100)}});
  await until(async()=>distance(await serverPos(f),initial)>0.5);
  await until(()=>distance(f.o.entityByUuid(f.e.uuid).position,initial)>0.5);
  assert.ok(!f.c.inbox.some(m=>m.id===id),'task must still be running at disconnect');
  const old=f.c;
  old.close(); await old.whenClosed();
  const cancelled=await until(()=>rows().slice(baseline).find(r=>actionId(r)===id && r.result?.code==='disconnected'));
  assert.equal(cancelled.result.status,'cancelled');
  const at=await serverPos(f);
  await sleep(650); await agree(f,at,0.15);
  const resting=config.fixtures?.resting_line ?? 'resting';
  await until(()=>lines.some(text=>text.toLowerCase().includes(resting.toLowerCase())));
  assert.equal(rows().slice(baseline).filter(r=>actionId(r)===id && r.result).length,1,'one logged result for the disconnected task');
  assert.deepEqual(old.violations,[]);

  f.c=await connector();
  const appeared=await f.c.next(m=>m.method==='body.appeared' && m.params.body===f.body);
  assert.equal(appeared.params.data.name,f.data.name);
  assert.deepEqual(appeared.params.data.owner,f.data.owner);
  const state=await f.c.next(m=>m.method==='mc.state' && m.params.body===f.body);
  assert.equal(state.params.data.task,null,'new connection sees a stopped body');
  await agree(f,state.params.data.pos);
  await assert.rejects(f.c.next(m=>m.id===id,{timeoutMs:500}),/no matching message/);
  // The old id is connection-scoped: using it now must execute, not replay cancellation.
  const target=arrivalTarget(f.data,{x:0,y:78,z:0},82);
  const fresh=await f.c.act('mc.goto',f.body,{...target,r:1},{id,deadline_s:15});
  assert.equal(fresh.result.status,'done'); assert.equal(fresh.result.code,'arrived');
  await agree(f,target,1.05);
  await until(()=>rows().slice(baseline).filter(r=>actionId(r)===id && r.result).length===2);
  const results=rows().slice(baseline).filter(r=>actionId(r)===id && r.result).map(r=>r.result);
  assert.deepEqual(results,[cancelled.result,fresh.result]);
  await assert.rejects(f.c.next(m=>m.id===id,{timeoutMs:300}),/no matching message/);
  assert.deepEqual(f.c.violations,[]);
});
