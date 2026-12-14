import { generateSkill, hash, canonical, installationPrediction } from './factory-skills.mjs';
import { guestReceipt } from './native-receipt.mjs';
import { scriptMetadata } from './factory-skills.mjs';
export { scriptMetadata } from './factory-skills.mjs';

export async function processFactory(epoch, source) {
    // Serialized after the owner turn. A queued ticket stays visible during generation.
    const requests = this.requestMemory?.snapshot().requests.filter(r => r.status === 'waiting_for_factory' &&
      (r.id === this.turnCorrelation || !this.brain?.turns.has(r.id))) ?? [];
    for (const request of requests) {
      this.check(epoch);
      const ticket = request.factory_ticket_id;
      const record = await this.factory(ticket,{op:'result'});
      if (record.state !== 'queued') continue;
      const details = JSON.parse(record.request.goal);
      await this.factory(ticket,{op:'building'});
      const catalog = this.factoryCatalog ?? {skills:[]};
      let recipe;
      const abort = this.abort = new AbortController();
      const port = {submitCapability:input => {
        this.check(epoch);
        const submit = host => host.submitCapability(input,{modelPort:this.modelPort,signal:abort.signal});
        return this.brain ? this.brain.use(submit) : submit(this.host);
      }};
      try { recipe = await (this.factoryWorker ?? generateSkill)(port,ticket,details,catalog,this.factoryGrounding); }
      catch {
        this.check(epoch);
        await this.factory(ticket,{op:'failed',reason:'skill_generation_failed'});
        this.tel('guestEvent', {guest:'factory',from:'product',kind:'factory.generate',ok:false,error:'skill_generation_failed',correlation_id:ticket});
        this.requestMemory.update(request.id,'waiting_for_capability'); continue;
      }
      this.check(epoch);
      if (!recipe) {
        await this.factory(ticket,{op:'failed',reason:'requires_new_primitive_or_world_capability'});
        this.requestMemory.update(request.id,'waiting_for_capability'); continue;
      }
      // Freeze the complete candidate before the first await. A worker cannot
      // substitute a different recipe after rehearsal admission.
      const installed = structuredClone(recipe);
      const {try_prediction: supplied, ...skill} = installed;
      recipe = skill;
      const metadata = recipe.kind === 'script' ? scriptMetadata(recipe) : recipe;
      const prediction = supplied ?? (recipe.kind === 'script' ? installationPrediction(metadata) : undefined);
      const gate = command => this.brain ? this.brain.use(host => { this.check(epoch); return host.gate(command); }) : this.host.gate(command);
      let admission;
      try { admission = prediction && await gate({op:'gate.admit',recipe:metadata,prediction}); }
      catch { admission = null; }
      this.check(epoch);
      if (admission?.approved !== true) {
        await this.factory(ticket,{op:'failed',reason:'gate_admission_failed'});
        this.requestMemory.update(request.id,'waiting_for_capability'); continue;
      }
      await this.factory(ticket,{op:'trial'});
      // Only the authenticated host can deliver this patch. The guest validates the
      // entire recipe and installed primitive schemas before committing any memory.
      const previous = this.installedRecipes.get(recipe.id) ?? '';
      const trace = [];
      const observe = result => {
        const journal = result?.committed?.journal;
        trace.push({episode:ticket,step:trace.length,policy_version:prediction.policy_version,
          observation:{files:journal?.output_files ?? {}}});
      };
      await this.run(async () => observe(await this.native('product', source, 'factory.patch',
        {recipe_json:canonical(metadata),trial:true},ticket)),epoch);
      this.check(epoch);
      let score;
      try {
        await this.run(async () => observe(await this.native('product', source, 'factory.check',{},ticket)),epoch);
        score = await gate({op:'gate.score',prediction,trace});
      } catch (error) {
        this.check(epoch); // Stop/custody loss must not dispatch a rollback.
      }
      this.check(epoch);
      if (!score?.verdict?.Passed) {
        await this.run(() => this.native('product', source, 'factory.rollback',
          {recipe_id:recipe.id,previous_json:previous},ticket),epoch);
        this.check(epoch);
        await this.factory(ticket,{op:'failed',reason:'live_prediction_failed_rolled_back'});
        this.requestMemory.update(request.id,'waiting_for_capability'); continue;
      }
      await this.run(() => this.native('product', source, 'factory.commit',{},ticket),epoch);
      this.check(epoch);
      this.requestMemory.install({...recipe,ticket_id:ticket,status:'ready'});
      this.installedRecipes.set(recipe.id, JSON.stringify(metadata));
      await this.factory(ticket,{op:'done',completion:{candidate:hash(recipe),proposal_sha256:hash(recipe),reports_sha256:hash({ticket,installed:true})}});
      this.requestMemory.update(request.id,request.id === this.turnCorrelation ? 'active' : 'completed',{resolution:'skill_ready',skill_id:recipe.id});
      this.onAction('factory.patch', {body:this.body,ticket,skill:recipe.id,message_id:request.id,status:'applied'});
      await this.run(() => this.native('face', source, 'face.say',
        {text:`The ${details.requested_capability} skill is ready.`},request.id),epoch);
      // Historical tickets may be installed, but must never revive an old owner goal.
      if (request.id !== this.turnCorrelation) continue;
      await this.run(() => this.native('product', source, 'user.steer',
        {text:`Factory installed ${recipe.id}. Use it now to finish the original request: ${request.text}`},request.id),epoch);
    }
  }
// Minecraft binding only; executable isolation/trial is the pinned Coglet SDK.
import { createRequire } from 'node:module';
import { runSkill } from '../coglet-companion/.source/coglet/sdk/factory-runtime/index.mjs';
import { minecraftTarget, minecraftState } from './factory-skills.mjs';
import { actWithApproach } from './native-approach.mjs';
const require = createRequire(new URL('../../driver/package.json', import.meta.url));
const Ajv = require('ajv');
const ajv = new Ajv({strict:false, allErrors:true});
export async function executeMinecraftScript(call, epoch) {
  const skill = this.requestMemory?.snapshot().skills.find(s => s.id === call.id && s.status === 'ready');
  if (!skill || skill.kind !== 'script' || skill.digest !== call.digest || skill.target !== call.target)
    throw Error('Installed script identity mismatch');
  if (!ajv.validate(skill.params_schema,call.params)) throw Error('Invalid learned skill params');
  const controller = new AbortController();
  this.scriptAbort?.abort(); this.scriptAbort = controller;
  const goal = this.activeGoal;
  const live = () => !controller.signal.aborted && this.current(epoch) && !this.needsRecovery && goal === this.activeGoal;
  const check = () => { if (!live()) throw Error('Script invocation retired'); };
  const profile = minecraftTarget(this.advertisedOps);
  try {
    return await runSkill(skill,{targetProfile:profile,params:call.params,signal:controller.signal,
      timeoutMs:3600000,maxActs:100000,maxActionsPerSecond:10,
      state:()=>minecraftState(this.observation,this.playProfile),
      act:async (op,args,{signal}) => {
        check();
        if (!ajv.validate(profile.primitives[op].args_schema,args)) throw Error('Invalid Minecraft primitive args');
        this.lease ??= this.bodyBinding.acquire('slow');
        this.activeOp = op;
        const act = (name,values,deadline_s) => {
          check();
          return this.bodyBinding.act(this.lease,name,values,{deadline_s,admit:()=>live() && !signal.aborted});
        };
        try {
          const receipt = await actWithApproach({act,op,args,deadline_s:10,playProfile:this.playProfile,shouldContinue:live});
          // An uncertain mutation may already have reached Minecraft. Do not
          // let script control flow retry it before the existing recovery Stop.
          if ((!this.connector.definitelyNotSent?.(receipt) && receipt?.source !== 'adapter') ||
              receipt?.result?.status === 'timed_out') this.needsRecovery = true;
          if (op === 'mc.stop') controller.abort();
          else check();
          await this.rememberReceipt(op,args,receipt);
          this.observeBuild({op,args,receipt,turn:this.turnCorrelation});
          this.onAction('action.result',{op,args,body:this.body,message_id:this.turnCorrelation,receipt,direction:'<- Minecraft'});
          return receipt;
        } finally { this.activeOp = undefined; }
      }});
  } finally { if (this.scriptAbort === controller) this.scriptAbort = undefined; }
}
export async function settleMinecraftScript(args,epoch,output) {
            try {
              await executeMinecraftScript.call(this,args,epoch);
              await this.commitReceipt(epoch,output.action.id,output.action.correlation_id,guestReceipt({source:'local',result:{status:'uncertain',code:'script_finished_requires_verification'}}));
            } catch (error) {
              this.check(epoch);
              await this.steerStop; this.steerStop = undefined;
              await this.flushSteering(epoch);
              await this.commitReceipt(epoch,output.action.id,output.action.correlation_id,guestReceipt({source:'local',result:{status:'cancelled',code:'script_retired',note:error.message}}));
            }
}