import {checkKit, matches, observedCondition, parseProgram} from './index.js';

const axes = ['x','y','z'];
const air = 'minecraft:air';
const stateBlockLimit = 4096; // mc.state wire limit per near or scan array
const point = p => ({x:p.x,y:p.y,z:p.z});
const xyz = p => p && axes.every(k => Number.isSafeInteger(p[k]))
  && Math.abs(p.x)<=30000000 && Math.abs(p.z)<=30000000 && p.y>=-2048 && p.y<=2047;
const inside = (p,c) => xyz(p) && xyz(c?.min) && xyz(c?.max)
  && axes.every(k => c.min[k]<=p[k] && p[k]<=c.max[k]);
const material = s => typeof s==='string' && s.length<=128 && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(s);
const samePoint = (a,b) => axes.every(k => a[k]===b[k]);
export const identity = s => typeof s==='string' && /^[a-zA-Z0-9_.:-]{1,128}$/.test(s);
const invalid = () => {throw new TypeError('invalid or unauthorized capsule evidence, slots or kit');};
const bounded = (v,max) => Array.isArray(v) && v.length<=max && Array.from(v).every(x=>x!=null);

export function projectContext(c) {
  if (!inside(c?.claim?.min,c?.claim) || !inside(c.claim.max,c.claim)
    || !bounded(c.capabilities,64) || !bounded(c.allowed_blocks,256)) return null;
  return {claim:{min:point(c.claim.min),max:point(c.claim.max)},
    capabilities:c.capabilities.filter(a=>['mc.goto','mc.dig','mc.place','mc.query'].includes(a)),
    allowed_blocks:c.allowed_blocks.filter(material)};
}

export function projectState(s) {
  const fields=['near','scan'];
  // Treat the whole observation as unknown if either array could hide a conflict.
  if (fields.some(k=>Array.isArray(s?.[k]) && s[k].length>stateBlockLimit)) return {};
  const out={};
  if (xyz(s?.pos)) out.pos=point(s.pos);
  if (s?.truncated===true) return {...out,truncated:true};
  for (const k of fields) {
    if (bounded(s?.[k],stateBlockLimit)) out[k]=s[k].filter(b=>xyz(b.pos)&&material(b.block))
      .map(b=>({pos:point(b.pos),block:b.block}));
  }
  return out;
}

export function projectReceipt(p) {
  const evidence={};
  if (xyz(p?.evidence?.pos)) evidence.pos=point(p.evidence.pos);
  const changed=p?.evidence?.changed;
  if (bounded(changed,1) && changed.length && xyz(changed[0].pos)
    && material(changed[0].from) && material(changed[0].to)) {
    evidence.changed=changed.map(c=>({pos:point(c.pos),from:c.from,to:c.to}));
  }
  return {status:p?.status==='done'?'done':'failed',
    code:['arrived','broken','placed','stopped'].includes(p?.code)?p.code:'failed',evidence};
}

function sequence(nodes) {
  if (nodes.length===1) return nodes[0];
  const middle=Math.floor(nodes.length/2);
  return {join:'&&',left:sequence(nodes.slice(0,middle)),right:sequence(nodes.slice(middle))};
}
const programFor = (regions,until) => parseProgram({version:1,do:sequence(regions.map(r=>r.node)),until});

function recordedRegion(entry,context) {
  const {kind:act,payload:a} = entry.action ?? {};
  if (!inside(a,context.claim)) invalid();
  const args=point(a);
  if (act==='mc.goto' && a.r!==undefined) args.r=a.r;
  else if (act==='mc.dig') args.expectedBlock=a.expectedBlock;
  else if (act==='mc.place') {
    args.block=a.block;
    if (a.face!==undefined) args.face=a.face;
  }
  const prior=projectState(entry.before);
  if (act==='mc.goto' && !inside(prior.pos,context.claim)) invalid();
  const before=act==='mc.goto'?{positionAt:prior.pos,radius:2}
    :{blockAt:point(a),is:act==='mc.dig'?args.expectedBlock:air};
  const after=act==='mc.goto'?{positionAt:point(a),radius:Math.min(8,(args.r??1)+2)}
    :{blockAt:point(a),is:act==='mc.dig'?air:args.block};
  const node={act,args};
  if (!checkKit(programFor([{node}],after),context)
    || !matches({kind:act,payload:args},projectReceipt(entry.receipt))
    || observedCondition(before,prior)!==true
    || observedCondition(after,projectState(entry.after))!==true) invalid();
  return {node,before,after};
}

/** Trusted host attestations plus ordered action/receipt and before/after pairs. */
export function compileCapsule(trace,{owner,body,context,anchors,recovery=[],fuel=4096}) {
  const current=projectContext(context);
  if (!identity(owner)||!identity(body)||!current||!inside(anchors?.plot,current.claim)
    || !bounded(anchors.containers??[],16) || !bounded(recovery,32)
    || !Number.isInteger(fuel)||fuel<1||fuel>4096) invalid();
  const containers=anchors.containers??[];
  if (!containers.every(p=>inside(p,current.claim))
    || containers.some((p,i)=>containers.slice(0,i).some(q=>samePoint(p,q)))) invalid();
  let leaves=0;
  const verify = recording => {
    if (recording?.owner!==owner || recording.body!==body || recording.verified!==true
      || recording.status!=='done' || !bounded(recording.steps,32) || !recording.steps.length) invalid();
    leaves+=recording.steps.length;
    if (leaves>32) invalid();
    return recording.steps.map(entry=>recordedRegion(entry,current));
  };
  const warm=verify(trace), goal=warm.at(-1).after;
  const tags=[], roles=[];
  const coordinate = p => {
    const index=containers.findIndex(c=>samePoint(c,p));
    if (index!==-1 && !roles.includes(index)) roles.push(index);
    const base=index===-1?anchors.plot:containers[index];
    return {slot:index===-1?'plot':`container${roles.indexOf(index)+1}`,
      offset:{x:p.x-base.x,y:p.y-base.y,z:p.z-base.z}};
  };
  const block = b => {
    if (b===air) return {literal:air};
    if (!tags.includes(b)) tags.push(b);
    return {slot:`material${tags.indexOf(b)+1}`};
  };
  const guard = g => g.blockAt?{blockAt:coordinate(g.blockAt),is:block(g.is)}
    :{positionAt:coordinate(g.positionAt),radius:g.radius};
  const region = ({node,before,after}) => {
    const {x,y,z,block:placed,expectedBlock,r,face}=node.args;
    return {node:{act:node.act,at:coordinate({x,y,z}),...(placed?{block:block(placed)}:{}),
      ...(expectedBlock?{expectedBlock:block(expectedBlock)}:{}),
      ...(r!==undefined?{r}:{}),...(face!==undefined?{face}:{})},
    before:guard(before),after:guard(after)};
  };
  const regions=warm.map(region);
  for (const branch of recovery) {
    const {index,phase,mode,traces}=branch;
    if (!Number.isInteger(index)||!regions[index]||!['pre','post'].includes(phase)
      ||regions[index][phase]||!['source','llm.complete'].includes(mode)
      ||!bounded(traces,mode==='source'?1:4)||!traces.length) invalid();
    regions[index][phase]={mode,paths:traces.map(recording=>{
      const path=verify(recording);
      if (observedCondition(goal,projectState(recording.steps.at(-1).after))!==true) invalid();
      return path.map(region);
    })};
  }
  const capsule={version:1,fuel,slots:{
    plot:'plot-origin',
    containers:roles.map((_,i)=>`container${i+1}`),
    materials:tags.map((_,i)=>`material${i+1}`)
  },regions,goal:guard(goal)};
  // Check the originating binding too, including prefix aliasing and fuel.
  resolveCapsule(capsule,{plot:anchors.plot,
    containers:Object.fromEntries(capsule.slots.containers.map((k,i)=>[k,containers[roles[i]]])),
    materials:Object.fromEntries(capsule.slots.materials.map((k,i)=>[k,tags[i]]))},current);
  return capsule;
}

// Only compiler-owned templates reach this resolver through private admission.
export function resolveCapsule(capsule,bindings,context) {
  const {slots}=capsule;
  const anchors=[],materials=[],branches=[];
  const bindPoint = p => {
    if (!inside(p,context?.claim)) invalid();
    const q=point(p);anchors.push(q);return q;
  };
  const bases={plot:bindPoint(bindings?.plot)};
  for (const k of slots.containers) bases[k]=bindPoint(Object.hasOwn(bindings?.containers??{},k)?bindings.containers[k]:null);
  const blocks={};
  for (const k of slots.materials) {
    const b=Object.hasOwn(bindings?.materials??{},k)?bindings.materials[k]:null;
    if (!material(b)||b===air||!context.allowed_blocks.includes(b)) invalid();
    blocks[k]=b;materials.push(b);
  }
  const at = ({slot,offset}) => bindPoint(Object.fromEntries(axes.map(k=>[k,bases[slot][k]+offset[k]])));
  const block = b => b.literal??blocks[b.slot];
  const guard = g => g.blockAt?{blockAt:at(g.blockAt),is:block(g.is)}
    :{positionAt:at(g.positionAt),radius:g.radius};
  const region = r => {
    const {act,at:position,block:placed,expectedBlock,r:radius,face}=r.node;
    return {node:{act,args:{...at(position),...(placed?{block:block(placed)}:{}),
      ...(expectedBlock?{expectedBlock:block(expectedBlock)}:{}),
      ...(radius!==undefined?{r:radius}:{}),...(face!==undefined?{face}:{})}},
    before:guard(r.before),after:guard(r.after)};
  };
  const until=guard(capsule.goal),regions=capsule.regions.map(region);
  const program=programFor(regions,until);
  if (!checkKit(program,context)) invalid();
  let requiredFuel=regions.length*3+1;
  for (const [i,r] of capsule.regions.entries()) {
    for (const phase of ['pre','post']) if (r[phase]) {
      const prefix=regions.slice(0,i+Number(phase==='post'));
      regions[i][phase]={mode:r[phase].mode,paths:r[phase].paths.map(p=>{
        const path=p.map(region), branch=programFor(path,until);
        if (!checkKit(branch,context)||path.some(({node})=>prefix.some(prior=>
          node.act===prior.node.act&&samePoint(node.args,prior.node.args)))) invalid();
        branches.push(branch);
        // A trip consumes its guard, plus any dispatched action and prior guards.
        const spent=i*3+(phase==='pre'?1:3);
        requiredFuel=Math.max(requiredFuel,spent+path.length*3+1);
        return path;
      })};
    }
  }
  if (requiredFuel>capsule.fuel) throw new TypeError('insufficient capsule fuel');
  return {program,plan:{regions,anchors,materials,branches,fuel:capsule.fuel}};
}
