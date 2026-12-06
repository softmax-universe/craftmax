#!/usr/bin/env node
// Optional real tailnet/whitelist probe. Start the disposable server with
// WHITELIST='DemoViewer' (plus fixture names if using run.sh).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {joinOwner} from '../src/owner.mjs';
import {Connector,endpointConfig} from '../src/client.mjs';
import {command,until,rcon,distance} from '../conformance/fixture.mjs';

test('T-DEMO-tailnet: whitelist and terminal movement through a real bound listener',{timeout:60000},async t=>{
  const host=process.env.MC_HOST,port=Number(process.env.MC_PORT);
  assert.match(host??'',/^100\./,'load tailnet server.sh env first');
  await assert.rejects(joinOwner({host,port,username:'NotAllowedProbe',spawnTimeoutMs:10000}),/kicked:.*white.?list/i);
  const o=await joinOwner({host,port,username:'DemoViewer'}),r=await rcon();
  t.after(async()=>{o.bot.chat('/helper dismiss'); await new Promise(resolve=>setTimeout(resolve,250));o.quit();r.close();});
  await r.run('gamemode creative DemoViewer'); await r.run('tp DemoViewer 40 78 40');
  await command(o,'/helper claim','claimed');
  const c=new Connector(endpointConfig());t.after(()=>c.close()); await c.connect();
  await command(o,'/helper spawn Pip','spawned');
  const a=await c.next(m=>m.method==='body.appeared' && m.params.data.pos.x>30);
  const e=await until(()=>o.entities('allay').find(e=>o.customName(e)===a.params.data.name));
  c.close();await c.whenClosed();
  const target={x:44,y:81,z:40},cli=fileURLToPath(new URL('../bin/craftmax-drive.mjs',import.meta.url));
  const child=spawn(process.execPath,[cli,'mc.goto',a.params.body,JSON.stringify(target),'15'],{stdio:['ignore','pipe','pipe']});
  let stdout='';child.stdout.on('data',x=>stdout+=x);child.stderr.resume();
  const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve);});
  assert.equal(code,0,stdout);const result=JSON.parse(stdout).result;
  assert.equal(result.code,'arrived');
  const text=await r.run(`data get entity ${e.uuid} Pos`);
  const m=text.match(/\[(-?[\d.Ee+]+)d, (-?[\d.Ee+]+)d, (-?[\d.Ee+]+)d\]/);assert.ok(m,text);
  const server={x:Number(m[1]),y:Number(m[2]),z:Number(m[3])};
  assert.ok(distance(server,target)<=1.05);
  await until(()=>distance(o.entityByUuid(e.uuid).position,server)<0.15);
  assert.ok(distance(o.entityByUuid(e.uuid).position,target)<=1.05);
  console.log(JSON.stringify({wire:result,owner:{name:o.customName(e),pos:o.entityByUuid(e.uuid).position},server,whitelist:'NotAllowedProbe refused'}));
});
