import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,existsSync,rmSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {launch} from '../run-v4.mjs';
import {recoverModelSettings} from '../model-settings.mjs';

test('actual launcher recovers accepted registry before its first parse and safety validation',async t=>{
  const directory=mkdtempSync(join(tmpdir(),'deck-launch-recovery-'));
  t.after(()=>rmSync(directory,{recursive:true,force:true}));
  const path=join(directory,'registry.json'),recovery=path+'.command-deck-accepted.json',token=join(directory,'token');
  // This deliberately forbidden accepted record stops launch immediately after
  // its first registry parse, without a model, harness, adapter or listener.
  const accepted=JSON.stringify({craftmax:{},speaker:{command_deck_models:{speaker_model:'accepted/speaker',factory_model:'accepted/builder',speaker_thinking:'off'}}});
  writeFileSync(token,'fixture-only');writeFileSync(path,'{"partial":');writeFileSync(recovery,accepted);
  await assert.rejects(launch({AIDE2_HARNESS_V4:directory,AIDE_WORKSPACE:directory,CRAFTMAX_BODY:'h_fixture',CRAFTMAX_OWNER:'p_owner',ADAPTER_TOKEN_FILE:token}),/Remove the retired native craftmax registry entry first/);
  assert.equal(readFileSync(path,'utf8'),accepted);
  assert.equal(existsSync(recovery),false);
  assert.deepEqual(readdirSync(directory).sort(),['registry.json','token']);
});
test('atomic recovery does not truncate original registry when replacement fails',t=>{
  const directory=mkdtempSync(join(tmpdir(),'deck-atomic-recovery-'));
  t.after(()=>rmSync(directory,{recursive:true,force:true}));
  const path=join(directory,'registry.json'),recovery=path+'.command-deck-accepted.json';
  writeFileSync(path,'original');writeFileSync(recovery,'not JSON');
  assert.throws(()=>recoverModelSettings(directory),SyntaxError);
  assert.equal(readFileSync(path,'utf8'),'original');
  assert.equal(readFileSync(recovery,'utf8'),'not JSON');
});
