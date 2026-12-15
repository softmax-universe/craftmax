import {parseDocument} from 'yaml';
import {createTickGate} from './tick-control.mjs';
export {tickOptions,createTickGate} from './tick-control.mjs';
import {isDeepStrictEqual} from 'node:util';
import {setTimeout as sleep} from 'node:timers/promises';
import {VERBS, validate} from './owner/contract.mjs';

export function scriptFromYaml(source) {
  const doc = parseDocument(source, {uniqueKeys:true});
  if (doc.errors.length) throw new Error(doc.errors.map(e=>e.message).join('; '));
  const script = doc.toJS({maxAliasCount:50});
  validateScript(script); return script;
}
function timeout(n) {
  if (!Number.isSafeInteger(n) || n < 1 || n > 120000) throw new Error('timeoutMs must be an integer in 1..120000');
  return n;
}
export function validateScript(script) {
  if (!script || !Array.isArray(script.steps) || !script.steps.length) throw new Error('script needs steps');
  timeout(script.timeoutMs ?? 10000);
  for (const s of script.steps) {
    if (!s || typeof s !== 'object' || (!s.do && !s.expect)) throw new Error('step needs do or expect');
    if (s.do) validate(s.do, s.args ?? {});
    timeout(s.timeoutMs ?? script.timeoutMs ?? 10000);
    if (Object.hasOwn(s,'expect') && (s.expect === null || typeof s.expect !== 'object' || Array.isArray(s.expect))) throw new Error('expect must be a mapping');
  }
}
// Objects are partial matches; arrays/scalars exact. No eval, regex, or arbitrary method dispatch in YAML.
export function matches(actual, expected) {
  if (expected && typeof expected === 'object' && !Array.isArray(expected))
    return actual != null && Object.entries(expected).every(([k,v])=>Object.hasOwn(actual,k) && matches(actual[k],v));
  return isDeepStrictEqual(actual, expected);
}
export async function runScript(owner, script, {signal,tickGate,tickMode='realtime',freezeDuringLlm=false,tickCommand,ownsDisposableServer=false} = {}) {
  const ownGate=!tickGate&&(tickMode!=='realtime'||freezeDuringLlm);
  if((ownGate||tickGate)&&typeof owner.configureTicks!=='function')
    throw new TypeError('tick control requires an owner with explicit configureTicks integration');
  tickGate??=ownGate?createTickGate({tickMode,freezeDuringLlm,command:tickCommand,owned:ownsDisposableServer}):undefined;
  try{
    if(tickGate)await owner.configureTicks({tickGate});
    if(ownGate)await tickGate.start();
    return await runSteps(owner,script,{signal,tickGate});
  }finally{if(ownGate)await tickGate.close();}
}
async function runSteps(owner,script,{signal,tickGate}) {
  validateScript(script);
  const transcript = [];
  for (const [index,step] of script.steps.entries()) {
    signal?.throwIfAborted();
    const controller = new AbortController();
    const abort = () => controller.abort(signal.reason);
    signal?.addEventListener('abort', abort, {once:true});
    const ms = step.timeoutMs ?? script.timeoutMs ?? 10000;
    let timer;
    const expired = new Promise((_,reject) => {
      controller.signal.addEventListener('abort', () => reject(controller.signal.reason), {once:true});
      timer = setTimeout(() => controller.abort(new Error(`step ${index+1} (${step.do ?? 'expect'}) timed out after ${ms}ms`)), ms);
    });
    try {
      const work = async () => {
        if (VERBS.includes(step.do)) {
          await owner[step.do](step.args ?? {}, {signal:controller.signal,tickGate});
        }
        while (true) {
          controller.signal.throwIfAborted();
          const observed = await owner.observe(step.observe ?? {});
          if (!step.expect || matches(observed,step.expect)) return observed;
          await sleep(10,undefined,{signal:controller.signal});
        }
      };
      transcript.push({step:index+1, observed:await Promise.race([work(),expired])});
    } finally { clearTimeout(timer); signal?.removeEventListener('abort',abort); }
  }
  return transcript;
}
