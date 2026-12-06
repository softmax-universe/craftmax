// Actual child process, actual WASM guest, menu-only native link. No Paper/model.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm,readFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes} from 'node:crypto';
import {OwnerHelper} from './helper.mjs';
const root=fileURLToPath(new URL('../../../',import.meta.url));
test('real owner-helper private process admits native menu, heartbeats and shuts down', {timeout:60000},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'helper-ipc-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const roster=join(dir,'roster');
  await writeFile(roster,JSON.stringify({player:'p_owner',bodies:[{body:'h_allay',target:'paper',class:'allay',actuator:`coglet:${randomBytes(32).toString('hex')}`}]}));
  const source=join(dir,'source.tar');
  assert.equal(spawnSync('tar',['-cf',source,'-C',join(root,'coglets/minecraft-helper'),'src','Cargo.toml','Cargo.lock','manifest.json']).status,0);
  const policy=join(root,'coglets/minecraft-helper/manifest.json');
  let lost=false;
  const h=await OwnerHelper.start({binary:resolve(process.env.CRAFTMAX_NATIVE_HELPER??join(root,'coglets/minecraft-villager/host/target/debug/serve-helper')),
    args:[join(root,'coglets/minecraft-helper/target/wasm32-wasip1/release/minecraft_helper.wasm'),roster,source,policy,policy,join(dir,'state')],onLoss:()=>{lost=true;}});
  t.after(()=>h.close());
  const c=h.config,clock=await h.exchange({op:'clock'});
  const intent={request:randomBytes(16).toString('hex'),owner:c.owner,executor:c.executor,turn:randomBytes(16).toString('hex'),call:randomBytes(16).toString('hex'),epoch:1,deadline:clock.logical_time_us+30000000,
    catalog:(await readFile(join(root,'coglets/minecraft-helper/helper.catalog.v1.sha256'),'utf8')).trim(),kind:'minecraft.helper.command',body:'h_helper',target:'owner-seat',payload:{command:'menu',body:'h_allay'}};
  const correlation=randomBytes(16).toString('hex');
  const r=await h.exchange({op:'command',intent,correlation_id:correlation});
  assert.equal(r.report.status,'succeeded');assert.equal(r.correlation_id,correlation);assert.equal(r.physical_actuation,false);
  for(const key of ['request','owner','executor','turn','call','epoch','deadline'])assert.equal(r.report[key],intent[key]);
  h.run();await new Promise(resolve=>setTimeout(resolve,1500));
  assert.deepEqual(await h.close(),{code:0,signal:null});assert.equal(lost,false);
  // A fresh installation rejects physical commands before native admission and
  // reports loss synchronously before the pending exchange rejects.
  const events=[];
  const forbidden=await OwnerHelper.start({binary:resolve(process.env.CRAFTMAX_NATIVE_HELPER??join(root,'coglets/minecraft-villager/host/target/debug/serve-helper')),
    args:[join(root,'coglets/minecraft-helper/target/wasm32-wasip1/release/minecraft_helper.wasm'),roster,source,policy,policy,join(dir,'refusal')],onLoss:()=>events.push('fence')});
  t.after(()=>forbidden.close());
  const fresh=await forbidden.exchange({op:'clock'});
  const denied={...intent,owner:forbidden.config.owner,executor:forbidden.config.executor,deadline:fresh.logical_time_us+30000000,payload:{command:'follow',body:'h_allay'}};
  await assert.rejects(forbidden.exchange({op:'command',intent:denied,correlation_id:randomBytes(16).toString('hex')}));
  events.push('rejected');assert.deepEqual(events,['fence','rejected']);
});
