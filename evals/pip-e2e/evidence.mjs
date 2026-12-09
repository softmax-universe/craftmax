// Capture helpers. An absent observation is unknown, never an invented zero.
export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
export async function until(predicate, timeoutMs, signal) {
  const end = performance.now() + timeoutMs;
  while (true) {
    signal?.throwIfAborted();
    if (await predicate()) return;
    if (performance.now() >= end) throw Object.assign(new Error('Observation timed out; no action retried'), {code:'TIMEOUT'});
    await sleep(25);
  }
}
export function cells(bounds) {
  const {min,max} = bounds;
  for (const axis of ['x','y','z']) {
    if (!Number.isSafeInteger(min?.[axis]) || !Number.isSafeInteger(max?.[axis]) || max[axis] < min[axis]) throw Error('Invalid capture bounds');
  }
  if ((max.x-min.x+1)*(max.y-min.y+1)*(max.z-min.z+1) > 10000) throw Error('Capture volume exceeds 10000 cells');
  const result=[];
  for(let y=min.y;y<=max.y;y++) for(let z=min.z;z<=max.z;z++) for(let x=min.x;x<=max.x;x++) result.push({x,y,z});
  return result;
}
const key = p => `${p.x},${p.y},${p.z}`;
export function blockDiff(before,after) {
  if(JSON.stringify(before.bounds)!==JSON.stringify(after.bounds)) throw Error('Snapshot bounds changed');
  const expected=cells(before.bounds), a=new Map(before.blocks.map(b=>[key(b),b])), b=new Map(after.blocks.map(b=>[key(b),b]));
  if(a.size!==expected.length || b.size!==expected.length || before.blocks.length!==a.size || after.blocks.length!==b.size) throw Error('Incomplete or duplicate snapshot');
  return expected.flatMap(p=>{
    const old=a.get(key(p)), next=b.get(key(p));
    if(typeof old?.block!=='string' || typeof next?.block!=='string') throw Error('Missing voxel');
    return old.block===next.block && JSON.stringify(old.properties??{})===JSON.stringify(next.properties??{}) ? []
      : [{...p,before:old.block,after:next.block,beforeProperties:old.properties??{},afterProperties:next.properties??{}}];
  });
}
export function hudLatency(trace,at) {
  if(trace.findLast(e=>e.type==='hud'&&e.at<=at)?.busy===true)return 0;
  const busy=trace.find(e=>e.type==='hud'&&e.at>=at&&e.busy===true);
  return busy?busy.at-at:null;
}
export function hudCompleted(trace,at) {
  const latency=hudLatency(trace,at);
  const latest=trace.findLast(e=>e.type==='hud');
  return latency!==null&&latest?.at>=at+latency&&latest.busy===false;
}
export function movedCloser(trace,body,target,initialDistance,at) {
  const row=trace.findLast(e=>e.type==='body_state'&&e.params?.body===body&&e.at>=at);
  const pos=row?.params?.data?.pos;
  return pos&&Math.hypot(pos.x-target.x,pos.y-target.y,pos.z-target.z)<initialDistance-1;
}
export function measure(trace,usage) {
  const sent=trace.filter(e=>e.type==='prompt_sent');
  const latencies=sent.map(p=>{
    return hudLatency(trace,p.at);
  });
  return {disconnects:trace.filter(e=>e.type==='disconnect').length,
    hudLatencyMs:latencies.length && latencies.every(x=>x!==null) ? Math.max(...latencies) : null,
    tokens:Number.isSafeInteger(usage?.tokens)&&usage.tokens>=0 ? usage.tokens : null,
    usd:Number.isFinite(usage?.usd)&&usage.usd>=0 ? usage.usd : null};
}
// Lossless encoding only after every voxel has been sampled and validated.
export function compactSnapshot(snapshot) {
  return {...snapshot,encoding:'sparse-air',capturedCells:snapshot.blocks.length,
    defaultBlock:'minecraft:air',blocks:snapshot.blocks.filter(b=>b.block!=='minecraft:air')};
}
export function clearInFlight(trace,state,body) {
  const request=trace.findLast(e=>e.type==='action_request'&&e.params?.body===body
    &&['mc.clear_area','mc.dig'].includes(e.method)&&e.id===state?.task);
  return request&&!trace.some(e=>e.type==='action_receipt'&&e.id===request.id)?request:null;
}
export async function runScenarios(suite,{openSession,mode,commit,signal}) {
  const evidence={version:1,mode,commit,startedAt:new Date().toISOString(),scenarios:[]};
  for(const definition of suite.scenarios) {
    let session;
    const empty={bounds:structuredClone(suite.arena),blocks:[]};
    const result={id:definition.id,prompts:structuredClone(definition.prompts),rubric:definition.rubric,status:'error',before:empty,after:empty,diff:[],trace:[],metrics:{disconnects:null,hudLatencyMs:null,tokens:null,usd:null},errors:[]};
    evidence.scenarios.push(result);
    if(signal?.aborted){
      result.errors.push({phase:'execution',code:'cancelled_before_start'});
      evidence.interrupted=true;
      continue;
    }
    try {
      session=await openSession(definition,suite.arena,signal);
      await session.reset();
      result.before=await session.snapshot();
      const baseline=session.trace.length;
      for(const prompt of definition.prompts) {
        if(prompt.delayMs) await sleep(prompt.delayMs);
        if(prompt.requireClearInFlight){
          if(typeof session.awaitClearInFlight!=='function')throw Error('Clear-start qualification unavailable');
          await session.awaitClearInFlight(definition.timeoutMs,signal);
        }
        await session.send(prompt.text);
      }
      if(definition.ownerTarget) await session.moveOwner(definition.ownerTarget);
      await session.wait(definition.timeoutMs,signal);
      result.status='completed';
      result.trace=session.trace.slice(baseline);
    } catch(error) {
      result.status=error.code==='TIMEOUT' ? 'timeout' : 'error';
      // Error text is not retained: provider/socket errors may contain credentials.
      result.errors.push({phase:'execution',code:error.code==='TIMEOUT'?'timeout':'capture_or_transport_error'});
    } finally {
      if(session) {
        // Stop/cancel before final observation so no writer can race the snapshot.
        try { await session.quiesce(); } catch { result.errors.push({phase:'quiesce',code:'failed'}); result.status='error'; }
        try { result.after=await session.snapshot(); result.diff=blockDiff(result.before,result.after); await session.verify?.(result.diff); }
        catch { result.errors.push({phase:'snapshot',code:'incomplete_or_unverified'}); result.status='error'; }
        let usage;
        try { usage=await session.usage(); } catch { result.errors.push({phase:'usage',code:'unavailable'}); }
        result.trace=session.trace.filter(e=>e.type!=='setup');
        result.metrics=measure(result.trace,usage);
        try { await session.close(); } catch { result.errors.push({phase:'cleanup',code:'failed'}); result.status='error'; }
        if(result.before.blocks.length===cells(suite.arena).length&&result.after.blocks.length===cells(suite.arena).length){
          result.before=compactSnapshot(result.before);result.after=compactSnapshot(result.after);
        }
      }
    }
  }
  evidence.finishedAt=new Date().toISOString();
  if(signal?.aborted)evidence.interrupted=true;
  return evidence;
}
