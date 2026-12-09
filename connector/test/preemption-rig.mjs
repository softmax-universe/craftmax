// Real, unmodified AIDE cancellation path; fixture job/replies only, no inference.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { Aide2Bridge } from '../aide2.mjs';
import { localRelay } from '../../examples/aide-command-deck/relay.mjs';
export const harnessPin = '3d02bc936f77c01d274eaa894ba3273a599f63ee';
export async function until(fn, timeout = 10000) {
  const end = performance.now() + timeout;
  while (performance.now() < end) { const out = await fn(); if (out) return out; await new Promise(r => setTimeout(r, 20)); }
  throw Error('preemption observation timed out');
}
export async function preemptionRig(t, connector, bridgeOptions = {}, { speaker = false } = {}) {
  const root = resolve(process.env.AIDE2_HARNESS_V4);
  assert.equal(execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), harnessPin);
  execFileSync('git', ['-C', root, 'diff', '--exit-code', 'HEAD', '--']);
  const load = p => import(pathToFileURL(join(root, p)));
  const { Controller } = await load('controller/controller.ts');
  const { workspace, add } = await load('controller/test/workspace.mjs');

  let controller;
  const directory = workspace(speaker ? ['message-router','memory','speaker'] : ['message-router'], { asker: {
    entrypoint: 'asker.mjs', mode: 'daemon', publishes: ['goal.create', 'goal.update', 'goal.list', 'task.create', 'task.update', 'task.list', 'act', 'message.post'],
    subscribes: ['test.ask', 'test.heard', 'answered'] } });
  const sources = mkdtempSync(join(tmpdir(), 'craftmax-preemption-'));
  t.after(async () => {
    controller?.stop();
    await Promise.all([...(controller?.peers ?? [])].map(async peer => {
      const child=peer.process;
      if(child.exitCode!==null || child.signalCode!==null)return;
      const exited=once(child,'exit'); child.kill('SIGKILL'); await exited;
    }));
    rmSync(directory,{recursive:true,force:true});rmSync(sources,{recursive:true,force:true});
  });
  cpSync(join(root, 'orchestrator'), join(sources, 'orchestrator'), { recursive: true, dereference: true });
  add(directory, 'factory/orchestrator', join(sources, 'orchestrator'), { entrypoint: 'orchestrator.ts', mode: 'daemon',
    publishes: ['goal.changed', 'task.changed', 'coglet.start', 'coglet.stop'],
    subscribes: ['goal.create', 'goal.update', 'goal.list', 'task.create', 'task.update', 'task.list'] });
  const worker = join(sources, 'builder'); mkdirSync(worker);
  cpSync(fileURLToPath(new URL('./preemption-worker.mjs', import.meta.url)), join(worker, 'worker.mjs'));
  chmodSync(join(worker, 'worker.mjs'), 0o755);
  add(directory, 'factory/builder', worker, { entrypoint: 'worker.mjs', mode: 'instanced', publishes: ['act'], subscribes: ['test.job', 'answered'] });
  const server = createServer(); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => server.close());
  const workspaceId = randomUUID(), token = 'offline-preemption-fixture';
  const relay = localRelay(server, workspaceId, token); t.after(() => relay.close());
  const previous = process.env.AIDE_BOOTSTRAP;
  process.env.AIDE_BOOTSTRAP = join(directory, 'bootstrap.json');
  writeFileSync(process.env.AIDE_BOOTSTRAP, JSON.stringify({ workspace_id: workspaceId, credential: token,
    platform_url: `http://127.0.0.1:${server.address().port}` }));
  const observations = [];
  const tape=join(sources,'recorded-pi.json');
  if(speaker){
    const registryFile=join(directory,'registry.json'),registry=JSON.parse(readFileSync(registryFile));
    registry.speaker.environment.push('NODE_OPTIONS','PREEMPT_TAPE');
    writeFileSync(registryFile,JSON.stringify(registry));
    const config=join(sources,'model.json');writeFileSync(config,'{}');
    const settings={NODE_OPTIONS:'--import='+fileURLToPath(new URL('./preemption-pi.mjs',import.meta.url)),
      PREEMPT_TAPE:tape,AIDE_SPEAKER_MODEL_CONFIG:config};
    const saved=Object.fromEntries(Object.keys(settings).map(k=>[k,process.env[k]]));
    Object.assign(process.env,settings);
    t.after(()=>{for(const [k,v] of Object.entries(saved))v===undefined?delete process.env[k]:process.env[k]=v;});
  }
  controller = new Controller(directory, o => observations.push(o));
  if (previous === undefined) delete process.env.AIDE_BOOTSTRAP; else process.env.AIDE_BOOTSTRAP = previous;


  const bridge = new Aide2Bridge({ connector, platformURL: `http://127.0.0.1:${server.address().port}`,
    workspaceId, token, ...bridgeOptions });
  t.after(() => bridge.stop()); bridge.start();
  await until(() => bridge.ready && bridge.bodies.size > 0 && !bridge.registering);
  const frontend = observations.find(o => o.kind === 'event' && o.event?.type === 'hello').event.from.frontend_id;
  const deliver = (type, params) => controller.request({ id: randomUUID(), type, params });
  const ask = async (type, params, to) => {
    const reply = await deliver('test.ask', { type, params, ...(to ? {to} : {}) });
    assert.ok(!reply.error, JSON.stringify(reply)); return reply.result["factory/orchestrator"] ?? reply.result;
  };
  const act = async (actuator, args) => {
    // Await negotiated spacing before an explicitly unsent action. Never retry
    // an admitted/uncertain effect; the Connector remains the final authority.
    if (actuator !== 'mc_stop') {
      const route = connector.routes.get(args.body), s = connector.servers.get(route?.server);
      assert.ok(s?.ready, 'live route required after cancellation');
      const wait = Math.max(0, s.lastSend + s.connectionGap - connector.options.now(),
        (s.bodyNext.get(args.body) ?? 0) - connector.options.now());
      if (wait) await new Promise(resolve => setTimeout(resolve, Math.ceil(wait)));
    }
    const before = (await deliver('test.heard', {})).result.heard.length;
    await ask('act', { actuator, args }, {frontend_id:frontend});
    const answer = await until(async () => (await deliver('test.heard', {})).result.heard.slice(before).find(e => e.type === 'answered'));
    assert.ok(!answer.params.error, JSON.stringify(answer)); return answer.params.result.result;
  };
  const create = async () => {
    const { goal_id } = await ask('goal.create', { title: 'Clear all stone structures and flatten area' });
    const { task_id } = await ask('task.create', { title: 'Clear first box', goal_id });
    const pending = await ask('task.create', { title: 'Clear next box', goal_id, depends_on: [task_id] });
    const standalone = await ask('task.create', { title: 'Standalone clear', status: 'blocked' });
    const unrelated = await ask('task.create', { title: 'Unrelated research', status: 'blocked' });
    return { current_goal: goal_id, running_clear: task_id, queued_clear: pending.task_id,
      standalone_clear: standalone.task_id, unrelated_research: unrelated.task_id };
  };
  return { bridge, controller, observations, directory, frontend, ask, act, create,
    speaker:async(steps,{bindings,body,request,refusal,afterStop=async()=>{}})=>{
      assert.ok(speaker);
      const route=connector.routes.get(body),s=connector.servers.get(route?.server);
      const calls=[{name:'aide_capabilities',args:{}},...steps.map(({tool,args})=>{
        if(tool==='mc_stop'||tool==='mc_goto')return {name:'aide_act',args:{app_id:'craftmax',actuator:tool,args:{body,deadline_s:20}},
          wait_ms:Math.ceil(Math.max(s.connectionGap,s.bodyGap))+1};
        if(tool==='status')return {name:'task_list',args:{}};
        const key=tool==='goal_update'?'goal_id':tool==='task_update'?'task_id':null;
        return {name:tool,args:key?{...args,[key]:bindings[args[key]]}:args};
      })];
      writeFileSync(tape,JSON.stringify({request,calls,refusal}));
      await relay.request('chat.send',{text:request});
      await until(()=>existsSync(tape+'.stop')||existsSync(tape+'.done'),30000);
      if(existsSync(tape+'.stop')){await afterStop();writeFileSync(tape+'.continue','');}
      await until(()=>existsSync(tape+'.done'),30000);
      const rows=readFileSync(tape+'.results','utf8').trim().split('\n').map(x=>JSON.parse(x));
      const results=[];
      for(const row of rows){
        if(row.reply.error){
          assert.ok(refusal,JSON.stringify(row));
          results.push({error:row.reply.error});continue;
        }
        let result;try{result=JSON.parse(row.reply.result);}catch{result=row.reply.result;}
        if(row.name==='send_message'){
          const text=refusal??steps.find(x=>x.tool==='send_message').args.content;
          await until(()=>relay.notices.some(m=>m.method==='chat.message' && m.params.message.role==='cogent' && m.params.message.text===text));
          results.push(text);
        }else results.push(row.name==='aide_act'?result.result.result:result);
      }
      return results;
    },
    chat: text => relay.request('chat.send', {text}),
    confirm: async text => {
      await ask('message.post', {conversation_id:bridge.thread,messages:[{role:'assistant',content:text}]});
      await until(()=>relay.notices.some(m=>m.method==='chat.message' && m.params.message.role==='cogent' && m.params.message.text===text));
      return text;
    },
    start: (body, box) => deliver('test.job', { body, frontend, box }),
    release: task => writeFileSync(join(directory, 'data/factory/builder', task, 'release'), '') };
}
