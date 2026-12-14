// Minecraft binding only; executable isolation/trial is the pinned Coglet SDK.
import { createRequire } from 'node:module';
import { runSkill } from '../coglet-companion/.source/coglet/sdk/factory-runtime/index.mjs';
import { minecraftTarget, minecraftState } from './minecraft-target.mjs';
import { actWithApproach } from './native-approach.mjs';
const require = createRequire(new URL('../../driver/package.json', import.meta.url));
const Ajv = require('ajv');
const ajv = new Ajv({strict:false, allErrors:true});
export function scriptMetadata(skill) {
  const {id,description,params_schema,target,digest} = skill;
  return {kind:'script',id,description,params_schema,target,digest};
}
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
