// @ts-check
import {validateParams, validateResult} from './schema.mjs';
const air = id => ['minecraft:air','minecraft:cave_air','minecraft:void_air'].includes(id);
const key = p => `${p.x},${p.y},${p.z}`;

export function collectPlan(blocks, block) {
  const seen=new Set();
  return blocks.filter(b=>b.block===block).map(b=>({...b.pos}))
    .sort((a,b)=>b.y-a.y||a.x-b.x||a.z-b.z)
    .filter(p=>{const k=key(p);if(seen.has(k))return false;seen.add(k);return true;}).slice(0,96);
}
function receipt(op,response) {
  if(response.error)throw Object.assign(new Error(response.error.message),{response});
  const checked=validateResult(op,response.result);
  if(!checked.ok)throw new Error(`invalid ${op} receipt: ${checked.errors.join('; ')}`);
  return response.result;
}
function checkProgress(args,r) {
  const e=r.evidence, changes=e.changed??[], skipped=e.skipped??[];
  const seen=new Set();
  if(r.status!=='rejected' && (!Array.isArray(e.changed)||!Array.isArray(e.skipped)||e.completed!==changes.length))
    throw new Error('invalid collect receipt: missing confirmed progress');
  if(changes.length>args.count || (r.status==='rejected' && (changes.length||skipped.length||(e.completed??0))))
    throw new Error('invalid collect receipt: contradictory progress');
  for(const c of changes) {
    const k=key(c.pos);
    if(seen.has(k)||c.from!==args.block||!air(c.to)||c.from===c.to)throw new Error('invalid collect mutation');
    seen.add(k);
  }
  for(const s of skipped) {
    const k=key(s.pos);
    if(seen.has(k)||s.code!=='not_in_claim')throw new Error('invalid collect skip');
    seen.add(k);
  }
}
/** One visible query snapshot; protected dig deposits its drops into the hand.
 * Count is matching blocks removed, never an inferred item gain. No navigation,
 * hidden block reads, material creation, automatic storage, retries or pickup of
 * unrelated dropped stacks. All observations and receipts share one deadline.
 */
export async function executeCollect(connector,body,args,{deadline_s=60,forceFallback=false}={}) {
  const checked=validateParams('mc.collect',{body:body?.body,deadline_s,args});
  if(!checked.ok)throw new Error(`invalid collect args: ${checked.errors.join('; ')}`);
  if(!Array.isArray(body?.capabilities?.ops))throw new Error('body must have current capabilities');
  const caps=body.capabilities.ops;
  if(!forceFallback&&caps.includes('mc.collect')) {
    const r=receipt('mc.collect',await connector.act('mc.collect',body.body,args,{deadline_s}));
    checkProgress(args,r);return r;
  }
  if(connector.pace)throw new Error('fallback requires an unpaced Connector for absolute deadline admission');
  if(!['mc.query','mc.dig'].every(op=>caps.includes(op)))throw new Error('collect fallback requires advertised mc.query and mc.dig');
  const evidence={changed:[],skipped:[],completed:0};
  const end=performance.now()+deadline_s*1000, remaining=()=>end-performance.now();
  const timeout=()=>({status:'timed_out',code:'deadline',note:'Composite deadline reached.',evidence});
  const act=async(op,a)=>receipt(op,await connector.act(op,body.body,a,{deadline_s:Math.floor(remaining()/1000)}));
  try {
    if(remaining()<1000)return timeout();
    const q=await act('mc.query',{what:'nearest_blocks'});
    if(remaining()<=0)return timeout();
    if(q.status!=='done')return {...q,evidence};
    for(const pos of collectPlan(q.evidence.blocks,args.block)) {
      if(evidence.completed===args.count)break;
      if(remaining()<1000)return timeout();
      const r=await act('mc.dig',{...pos,expectedBlock:args.block});
      const changed=r.evidence.changed??[];
      if(changed.length>1 || changed.some(c=>key(c.pos)!==key(pos)||c.from!==args.block||!air(c.to)||c.from===c.to) ||
          (r.status==='done'?changed.length!==1:changed.length!==0))throw new Error('invalid collect primitive mutation');
      evidence.changed.push(...structuredClone(changed));evidence.completed=evidence.changed.length;
      if(Object.hasOwn(r.evidence,'held'))evidence.held=structuredClone(r.evidence.held);
      if(remaining()<=0)return timeout();
      if(r.status==='rejected'&&r.code==='not_in_claim'){evidence.skipped.push({pos,code:'not_in_claim'});continue;}
      if(r.status!=='done')return {...r,...(r.status==='rejected'?{status:'failed',code:'interrupted',note:`Primitive ${r.code}: ${r.note}`} : {}),evidence};
    }
    return {status:'done',code:'collected',note:evidence.completed<args.count?`Collected ${evidence.completed} of ${args.count} visible blocks; snapshot exhausted.`:'',evidence};
  } catch(error) {
    const thrown=/** @type {Error & {evidence?: any}} */ (error instanceof Error?error:new Error(String(error)));thrown.evidence=structuredClone(evidence);throw thrown;
  }
}
