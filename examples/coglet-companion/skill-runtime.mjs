// Host glue only: execution remains in the pinned Coglet factory-runtime.
import {runSkill, trialSkill} from './factory-runtime/index.mjs';
import {createHash} from 'node:crypto';
import {createInterface} from 'node:readline';
import {pathToFileURL} from 'node:url';

export function validate(schema, value, path = 'params') {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) throw Error('invalid schema');
  if (schema.enum && !schema.enum.some(v => JSON.stringify(v) === JSON.stringify(value))) throw Error(`${path}: enum`);
  const type = schema.type;
  if (type === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error(`${path}: object required`);
    for (const key of schema.required || []) if (!(key in value)) throw Error(`${path}.${key}: required`);
    for (const [key,v] of Object.entries(value)) {
      if (schema.properties?.[key]) validate(schema.properties[key], v, `${path}.${key}`);
      else if (schema.additionalProperties === false) throw Error(`${path}.${key}: unknown`);
    }
  } else if (type === 'array') {
    if (!Array.isArray(value)) throw Error(`${path}: array required`);
    if (schema.minItems != null && value.length < schema.minItems || schema.maxItems != null && value.length > schema.maxItems) throw Error(`${path}: length`);
    if (schema.items) for (const v of value) validate(schema.items,v,path+'[]');
  } else if (type === 'number' || type === 'integer') {
    if (!Number.isFinite(value) || type === 'integer' && !Number.isInteger(value)) throw Error(`${path}: number required`);
    if (schema.minimum != null && value < schema.minimum || schema.maximum != null && value > schema.maximum) throw Error(`${path}: range`);
  } else if (type === 'string') {
    if (typeof value !== 'string') throw Error(`${path}: string required`);
    if (schema.minLength != null && value.length < schema.minLength || schema.maxLength != null && value.length > schema.maxLength) throw Error(`${path}: length`);
  } else if (type === 'boolean') { if (typeof value !== 'boolean') throw Error(`${path}: boolean required`); }
  else if (type === 'null') { if (value !== null) throw Error(`${path}: null required`); }
  else throw Error(`${path}: unsupported schema type`);
  // Fail closed on validation keywords this deliberately small pack-schema
  // validator cannot interpret, rather than silently skipping constraints.
  const supported = new Set(['type','properties','required','additionalProperties','items','minItems','maxItems','minimum','maximum','minLength','maxLength','enum','description','title','default']);
  for (const key of Object.keys(schema)) if (!supported.has(key)) throw Error(`unsupported schema keyword: ${key}`);
}
export async function execute(input, adapter, signal) {
  const shared = {remainingActs: Math.min(input.maxActs ?? 256, 10000), deadlineMs: Date.now()+Math.min(input.timeoutMs ?? 30000, 300000)};
  let state = input.state || {};
  const changed = [], skipped = [];
  let completed_cells = 0;
  const check = () => {
    if (signal?.aborted) throw Error('Skill cancelled');
    if (shared.remainingActs <= 0 || Date.now() >= shared.deadlineMs) throw Error('Shared skill budget exhausted');
  };
  function verified(id, params) {
    const entry = input.skills[id];
    if (!entry) throw Error('Unknown skill');
    const {skill, code} = entry;
    if (skill.recipe.digest !== `sha256:${createHash('sha256').update(code).digest('hex')}`) throw Error('Skill digest mismatch');
    if (!skill.required_ops.every(op => input.advertised_ops.includes(op))) throw Error('Required operation unavailable');
    validate(skill.recipe.params_schema, params);
    return entry;
  }
  async function invoke(id, params, stack = []) {
    check(); // Must precede runSkill, including children that perform no acts.
    if (stack.includes(id)) throw Error('Skill call cycle');
    const {skill, code} = verified(id, params);
    const depth = stack.length;
    let activeChildren = 0;
    const primitives = Object.fromEntries(skill.required_ops.map(op=>[op,{}]));
    if (depth < 4) primitives['skill.call'] = {};
    return runSkill({code, digest:skill.recipe.digest, target:'js-sandbox-v1'}, {
      primitives, params, signal, state:()=>state,
      maxActs:Math.max(1,shared.remainingActs), timeoutMs:Math.max(1,shared.deadlineMs-Date.now()),
      act:async(op,args,{signal:actSignal})=>{
        check();
        if (op === 'skill.call') {
          if (depth >= 4 || activeChildren !== 0) throw Error('Concurrent or too-deep skill call');
          activeChildren++;
          try { check(); return await invoke(args.id ?? args.skill_id,args.params ?? {},[...stack,id]); }
          finally { activeChildren--; }
        }
        if (activeChildren) throw Error('Parent act overlaps child execution');
        shared.remainingActs--;
        const receipt = await adapter(op,args,actSignal);
        let result = receipt;
        while (result?.result && typeof result.result === 'object') result = result.result;
        const evidence = result.evidence ?? {};
        if (receipt.state) state = receipt.state;
        // Aggregate only confirmed adapter cells, never guest-claimed effects.
        if (['done','partial','failed','cancelled'].includes(result.status)) {
          if (Array.isArray(evidence.changed)) changed.push(...evidence.changed);
          if (Array.isArray(evidence.skipped)) skipped.push(...evidence.skipped);
          const count = result.completed_cells ?? evidence.completed_cells ?? receipt.progress?.completed_cells;
          if (Number.isSafeInteger(count) && count >= 0) completed_cells += count;
        }
        return result;
      }
    });
  }
  let status='done', reason, value;
  try {
    value=await invoke(input.id,input.params ?? {});
    if (value?.ok === false || (value?.status && value.status !== 'done')) {
      status = value.cancelled ? 'cancelled' : 'failed';
      reason = value.reason || value.code || 'Skill reported failure';
    }
  }
  catch(e) { status=signal?.aborted ? 'cancelled':'failed'; reason=e.message; }
  return {source:'actor',result:{status,reason,value,evidence:{changed,skipped,completed_cells}}};
}

async function main() {
  const lines = createInterface({input:process.stdin});
  const controller = new AbortController();
  const pending = new Map();
  let next=0, started=false;
  const emit=value=>process.stdout.write(JSON.stringify(value)+'\n');
  lines.on('line', async line=>{
    try {
      if (Buffer.byteLength(line)>2000000) throw Error('input too large');
      const message=JSON.parse(line);
      if (message.kind==='cancel') { controller.abort(); return; }
      if (message.kind==='reply') {
        const waiter=pending.get(message.id); pending.delete(message.id);
        if (message.error) waiter?.reject(Error(message.error)); else waiter?.resolve(message.value);
        return;
      }
      if (message.kind!=='start' || started) throw Error('invalid start');
      started=true;
      let outcome;
      if (message.input.trial) {
        const {artifact,primitives,params}=message.input;
        outcome=await trialSkill(artifact,{primitives,params,maxActs:32,timeoutMs:1000});
      } else outcome=await execute(message.input,(op,args,signal)=>new Promise((resolve,reject)=>{
        if(signal.aborted) return reject(Error('cancelled'));
        const id=++next; pending.set(id,{resolve,reject}); emit({kind:'act',id,op,args});
        signal.addEventListener('abort',()=>{pending.delete(id);reject(Error('cancelled'));},{once:true});
      }),controller.signal);
      emit({kind:'done',outcome}); lines.close(); process.stdin.destroy();
    } catch(e) {emit({kind:'done',outcome:{source:'actor',result:{status:'failed',reason:e.message}}}); lines.close();process.stdin.destroy();}
  });
  lines.on('close',()=>controller.abort());
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
