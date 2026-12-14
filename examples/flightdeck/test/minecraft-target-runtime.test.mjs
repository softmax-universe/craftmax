import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { runSkill, synthesizeTargetSkill, trialSkill } from '../../coglet-companion/.source/coglet/sdk/factory-runtime/index.mjs';
import { minecraftTarget } from '../minecraft-target.mjs';

test('Minecraft profile passes generic synthesis/trial then runs params against live adapter state', async () => {
  const profile = minecraftTarget(['mc.goto']);
  const code = 'async function run(ctx, params) { const s = ctx.state(); return await ctx.act("mc.goto", {x:s.pos.x + params.dx,y:80,z:2,r:1}); }';
  const patch = {kind:'script', id:'learned_hop', description:'Relative hop', params_schema:{type:'object'},target:'js-sandbox-v1', code,
    digest:'sha256:'+createHash('sha256').update(code).digest('hex')};
  const submitted = [];
  // Recorded proposal transport; not a claim of compiled Factory guest execution.
  const result = await synthesizeTargetSkill({port:{submitCapability:async input => {
    submitted.push(input); return {proposal_id:'proposal',patch};
  }},ticket:'a'.repeat(32),request:{skill_name:'learned_hop',goal:'hop'},targetProfile:profile,
    trial:artifact => trialSkill(artifact,{primitives:profile.primitives,initialState:{pos:{x:1}},params:{dx:2}})});
  assert.equal(submitted[0].targetProfile.runtime_target,'js-sandbox-v1');
  assert.equal(result.trial.ok,true);
  const calls = [];
  await runSkill(result.patch,{targetProfile:profile,params:{dx:3},state:()=>({pos:{x:4}}),act:async (op,args)=>{calls.push({op,args});return {ok:true};}});
  assert.equal(calls[0].args.x,7);
});
