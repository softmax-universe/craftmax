// JSON-only, synchronous program machine; the host authenticates all envelopes.
const copy = v => JSON.parse(JSON.stringify(v));
const keys = (v, required, optional = []) => v && typeof v === 'object' && !Array.isArray(v)
  && required.every(k => Object.hasOwn(v, k)) && Object.keys(v).every(k => [...required, ...optional].includes(k));
const point = p => ({x:p.x,y:p.y,z:p.z});
const xyz = p => keys(p,['x','y','z']) && Object.values(p).every(Number.isSafeInteger)
  && Math.abs(p.x)<=30000000 && Math.abs(p.z)<=30000000 && p.y>=-2048 && p.y<=2047;
const inside = (p,c) => xyz(p) && xyz(c?.min) && xyz(c?.max)
  && ['x','y','z'].every(k=>c.min[k]<=p[k] && p[k]<=c.max[k]);
const resource = s => typeof s==='string' && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(s);
const name = s => typeof s==='string' && /^[a-z][a-z0-9_]{0,31}$/.test(s);
function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v==='object') return `{${Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')}}`;
  return JSON.stringify(v);
}
export const impacts = Object.freeze({'mc.goto':0.3,'mc.dig':0.6,'mc.place':0.8});

/** Structural checks precede capability checks. Accept a JSON string or JSON data.
 * This deliberately smaller first subset does not accept code or a text DSL. */
export function parseProgram(input) {
  const text = typeof input==='string' ? input : JSON.stringify(input);
  if (typeof text!=='string' || text.length>32768) throw new TypeError('program exceeds 32768 characters');
  const p = JSON.parse(text);
  let count=0;
  const predicate = c => (keys(c,['blockAt','is']) && xyz(c.blockAt) && resource(c.is))
    || (keys(c,['positionAt','radius']) && xyz(c.positionAt) && Number.isInteger(c.radius) && c.radius>=1 && c.radius<=8);
  const condition = c => predicate(c) || (keys(c,['binding']) && name(c.binding));
  const leaf = n => {
    if (!keys(n,['act','args']) || typeof n.act!=='string' || !Object.hasOwn(impacts,n.act) || !xyz(point(n.args ?? {}))) return false;
    const a=n.args;
    if (n.act==='mc.goto') return keys(a,['x','y','z'],['r']) && (a.r===undefined || (Number.isInteger(a.r)&&a.r>=1&&a.r<=8));
    if (n.act==='mc.dig') return keys(a,['x','y','z','expectedBlock']) && resource(a.expectedBlock) && a.expectedBlock!=='minecraft:air';
    return keys(a,['x','y','z','block'],['face']) && resource(a.block) && a.block!=='minecraft:air'
      && (a.face===undefined || ['top','bottom','north','south','east','west','side'].includes(a.face));
  };
  const node = (n,depth) => {
    if (++count>64 || depth>8) return false;
    if (leaf(n)) return true;
    if (keys(n,['join','left','right']) && [';','&&','||'].includes(n.join)) return node(n.left,depth+1)&&node(n.right,depth+1);
    if (keys(n,['if','then','else']) && condition(n.if)) return node(n.then,depth+1)&&node(n.else,depth+1);
    if (keys(n,['repeat','do']) && Number.isInteger(n.repeat) && n.repeat>=1 && n.repeat<=16) return node(n.do,depth+1);
    return keys(n,['let','do']) && name(n.let) && node(n.do,depth+1);
  };
  if (!keys(p,['version','do','until']) || p.version!==1 || !predicate(p.until) || !node(p.do,1)) throw new TypeError('invalid program');
  return p;
}

/** Trusted current context: claim and action-name capabilities, allowed_blocks.
 * Gate both branches and every loop body, not just the first runnable leaf. */
export function checkKit(program, context) {
  if (!inside(program.until.blockAt ?? program.until.positionAt,context?.claim)) return false;
  const check = n => {
    if (n.act) return context.capabilities?.includes(n.act) && inside(point(n.args),context.claim)
      && (n.act==='mc.goto' || context.allowed_blocks?.includes(n.args.block ?? n.args.expectedBlock));
    if (n.join) return check(n.left)&&check(n.right);
    if (n.if) return (!(n.if.blockAt ?? n.if.positionAt) || inside(n.if.blockAt ?? n.if.positionAt,context.claim)) && check(n.then)&&check(n.else);
    return check(n.do);
  };
  return check(program.do);
}

export function initialMemory(body, owner, context) {
  if (typeof body!=='string'||!body||typeof owner!=='string'||!owner) throw new TypeError('body and owner required');
  return {version:1,body,owner,context:copy(context),sequence:0,seen:[],job:null,queued:null,
    inFlight:null,stop:null,available:true,killed:false,exhausted:false,banned:[]};
}

export function matches(action,r) {
  if (r?.status!=='done') return false;
  const a=action.payload;
  if (action.kind==='mc.goto') {
    const p=r.evidence?.pos;
    if (r.code!=='arrived' || !xyz(p)) return false;
    // Wire positions are floored cells, not exact feet. Require the reported
    // half-open unit cell to intersect the arrival sphere; checking its lower
    // corner spuriously rejects legitimate diagonal approaches. Upper faces
    // are excluded, so mere tangency there is not sufficient evidence.
    const axes=['x','y','z'];
    const distance2=axes.reduce((s,k)=>s+Math.max(p[k]-a[k],a[k]-(p[k]+1),0)**2,0);
    const radius2=(a.r??1)**2;
    return distance2<radius2 || (distance2===radius2 && axes.every(k=>a[k]<p[k]+1));
  }
  const changed=r.evidence?.changed;
  return r.code===(action.kind==='mc.dig'?'broken':'placed') && Array.isArray(changed) && changed.length===1
    && canonical(changed[0])===canonical({pos:point(a),from:action.kind==='mc.dig'?a.expectedBlock:'minecraft:air',to:action.kind==='mc.dig'?'minecraft:air':a.block});
}

export function observedCondition(c, observation, {requireComplete=true}={}) {
  if (c.positionAt) {
    const p=observation?.pos;
    // State reports floored cells: the ENTIRE cell must fit inside the sphere,
    // not just a plausible intersection. Missing/malformed state is unknown.
    if (!xyz(p)) return null;
    return ['x','y','z'].reduce((s,k)=>s+Math.max(Math.abs(p[k]-c.positionAt[k]),Math.abs(p[k]+1-c.positionAt[k]))**2,0)<=c.radius**2;
  }
  // Capsules need complete evidence; legacy programs may use an explicit
  // observed cell even when unrelated cells were omitted from the snapshot.
  if (requireComplete && observation?.truncated === true) return null;
  const cells=[...(observation?.near??[]),...(observation?.scan??[])]
    .filter(b=>canonical(b.pos)===canonical(c.blockAt));
  return cells.length && cells.every(b=>b.block===cells[0].block) ? cells[0].block===c.is : null;
}

/** Opt-in host seam; deliberately not wired to the existing grounding reducer.
 * program.offer must be a checked owner instruction, not raw mc.heard/model data.
 * mc.state is schema-validated, ordered on the same stream as action receipts.
 * The optional plan is a resolved, confirmed host admission, never an event field. */
export function step(event, memory, capsule) {
  const m=copy(memory), actions=[];
  const emit = (kind,payload) => {
    const a={kind,body:m.body,correlation_id:`${m.body}:program:${++m.sequence}`,payload:copy(payload)};
    actions.push(a);return a;
  };
  const say = text => emit('mc.reply',{text});
  const requestState = () => {
    delete m.observation;
    // Paper publishes state after the query result, even in an unchanged world.
    if (m.context.capabilities?.includes('mc.query')) {
      m.job.stateQuery=emit('mc.query',{what:'inventory'}).correlation_id;
    }
  };
  const halt = status => {
    if (m.job) {m.job.status=status;m.job.stack=[];delete m.job.pending;}
    if (!m.stop) m.stop=emit('mc.stop',{}).correlation_id;
  };
  const ban = key => {
    if (!m.banned.includes(key)) {
      if (m.banned.length<256) m.banned.push(key);
      else {m.exhausted=true;m.queued=null;m.job.status='needs-help';}
    }
  };
  const allowed = (offer, context) => checkKit(offer.program,context) && (!offer.capsule
    || (offer.capsule.anchors.every(p=>inside(p,context.claim))
      && offer.capsule.materials.every(b=>context.allowed_blocks?.includes(b))
      && offer.capsule.branches.every(p=>checkKit(p,context))));
  const frames = regions => regions.flatMap(r=>[
    {guard:r.before,recovery:r.pre}, {node:r.node}, {guard:r.after,recovery:r.post}
  ]).reverse();
  const activate = offer => {
    if (!allowed(offer,m.context)) {say('That program is no longer allowed.');return;}
    m.job={id:offer.id,program:offer.program,status:'running',stack:[{node:offer.program.do}],
      bindings:{},last:false,steps:0,failure:null};
    if (offer.capsule) {
      m.job.capsule=offer.capsule;
      m.job.stack=frames(offer.capsule.regions);
      requestState();
    }
  };
  const condition = c => c.binding
    ? (Object.hasOwn(m.job.bindings,c.binding) ? m.job.bindings[c.binding] : null)
    : observedCondition(c,m.observation,{requireComplete:!!m.job.capsule});
  const advance = () => {
    if (!m.available||m.killed||m.exhausted||m.inFlight||m.stop||!m.job||m.job.status!=='running') return;
    const j=m.job;
    // Bound each input and the whole run, including nested repeats.
    for (let fuel=0;fuel<256;fuel++) {
      if (++j.steps>(j.capsule?.fuel ?? 4096)) {j.status='needs-help';say('The program reached its step budget.');return;}
      if (!allowed(j,m.context)) {halt('revoked');say('The program is no longer allowed.');return;}
      if (!j.stack.length) {j.status='checking';if (!j.capsule) delete m.observation;return;}
      const f=j.stack.pop();
      if (f.guard) {
        j.status='guarding';j.guard=f;return;
      }
      if (f.join) {
        if (f.join===';' || (f.join==='&&' && j.last) || (f.join==='||' && !j.last)) j.stack.push({node:f.right});
      } else if (f.bind) j.bindings[f.bind]=j.last;
      else if (f.remaining) {
        if (f.remaining>1) j.stack.push({...f,remaining:f.remaining-1},{node:f.node});
      } else {
        const n=f.node;
        if (n.act) {
          const key=canonical(n);
          if (m.banned.includes(key)) {j.status='needs-help';say('That exact action previously failed.');return;}
          delete m.observation;
          m.inFlight={action:emit(n.act,n.args),key,impact:impacts[n.act]};return;
        }
        if (n.join) j.stack.push({join:n.join,right:n.right},{node:n.left});
        else if (n.if) {
          const ok=condition(n.if);
          if (ok===null) {j.status='needs-help';say('I need an observed condition before choosing a branch.');return;}
          j.stack.push({node:ok?n.then:n.else});
        } else if (n.repeat) j.stack.push({remaining:n.repeat,node:n.do},{node:n.do});
        else j.stack.push({bind:n.let},{node:n.do});
      }
    }
    j.status='needs-help';say('The program reached its per-event budget.');
  };
  if (event.body!==m.body) return {actions,memory:m};
  if (event.kind==='body.gone') {
    m.available=false;m.inFlight=null;m.stop=null;m.queued=null;
    if (m.job) {m.job.status='gone';m.job.stack=[];delete m.job.pending;}
    return {actions,memory:m};
  }
  if (!m.available) return {actions,memory:m};
  if ((event.kind==='owner.stop' && event.payload?.player===m.owner) || event.kind==='safety.kill') {
    if (event.kind==='safety.kill') m.killed=true;
    m.queued=null;halt('stopped');say('I am stopping the job.');
  } else if (event.kind==='program.context') {
    m.context=copy(event.payload);
    if (m.job && ['running','checking','guarding','residual'].includes(m.job.status) && !allowed(m.job,m.context)) {m.queued=null;halt('revoked');}
  } else if (event.kind==='program.offer') {
    const p=event.payload;
    if (m.killed||m.exhausted||p?.player!==m.owner || typeof p.id!=='string'||!p.id||p.id.length>128||m.seen.includes(p.id)) return {actions,memory:m};
    if (m.seen.length>=128) {say('The program admission ledger is full.');return {actions,memory:m};}
    let program;
    try {program=parseProgram(p.program);} catch {say('I could not read a safe program.');return {actions,memory:m};}
    const offer={id:p.id,program,...(capsule ? {capsule:copy(capsule)} : {})};
    if (!allowed(offer,m.context)) {say('That program is not allowed by your claim or kit.');return {actions,memory:m};}
    m.seen.push(p.id);
    if (m.inFlight||m.stop) {m.queued=offer;say('I will replace the job when the current act finishes.');}
    else {activate(offer);advance();}
  } else if (event.kind==='mc.result') {
    if (event.correlation_id===m.stop) {
      if (event.payload?.status==='done' && event.payload.code==='stopped') {
        m.stop=null;m.inFlight=null;
        if (m.queued) {const q=m.queued;m.queued=null;activate(q);}
        advance();
      } else {m.queued=null;say('Stopping is not confirmed. I will not start another act.');}
    } else if (m.job?.stateQuery && event.correlation_id===m.job.stateQuery) {
      delete m.job.stateQuery;
    } else if (!m.stop && m.inFlight && event.correlation_id===m.inFlight.action.correlation_id) {
      const f=m.inFlight;m.inFlight=null;
      m.job.last=matches(f.action,event.payload);
      if (m.job.capsule) delete m.observation;
      if (!m.job.last) {
        ban(f.key);
        if (m.job.capsule) {m.job.status='needs-help';m.job.stack=[];}
        m.job.failure={action:f.action,reason:copy(event.payload??{})};
        // Even a contradictory terminal receipt must pass the physical stop barrier.
        m.stop=emit('mc.stop',{}).correlation_id;
        return {actions,memory:m};
      }
      if (m.queued) {const q=m.queued;m.queued=null;activate(q);}
      advance();
    }
  } else if (event.kind==='mc.stuck' && !m.stop && m.inFlight && event.correlation_id===m.inFlight.action.correlation_id) {
    ban(m.inFlight.key);
    m.job.failure={action:m.inFlight.action,reason:copy(event.payload??{})};
    m.queued=null;halt('needs-help');say('The action is stuck. Please choose a new program.');
  } else if (event.kind==='llm.reply' && m.job?.status==='residual' && !m.stop
    && event.correlation_id===m.job.pending && allowed(m.job,m.context)) {
    const j=m.job, reply=event.payload?.reply, paths=j.guard.recovery?.paths??[];
    delete j.pending;
    // Exact semantic check of the per-request enum schema, even for direct host calls.
    if (!event.payload?.error && keys(reply,['choice']) && Number.isInteger(reply.choice)
      && reply.choice>=0 && reply.choice<paths.length) {
      j.stack=frames(paths[reply.choice]);j.recovering=true;j.status='running';
      requestState();advance();
    } else {j.status='needs-help';say('I need help continuing this job.');}
  } else if (event.kind==='mc.state') {
    m.observation=copy(event.payload);
    const j=m.job;
    while (!m.killed && !m.exhausted && j?.status==='guarding' && !j.stateQuery && !m.inFlight && !m.stop && allowed(j,m.context)) {
      const {guard,recovery}=j.guard;
      const ok=condition(guard);
      if (ok===null) break;
      if (ok===true) {j.status='running';advance();}
      else {
        j.stack=[];
        if (recovery?.mode==='source') {j.stack=frames(recovery.paths[0]);j.recovering=true;j.status='running';advance();}
        else if (!j.recovering) {
          j.status='residual';
          const paths=recovery?.paths??[], choices=[-1,...paths.map((_,i)=>i)];
          j.pending=emit('llm.complete',{purpose:'program-capsule-residual',
            prompt:'Choose a prepared continuation after a failed world check, or -1 if none applies. '
              + canonical({guard,goal:j.program.until,paths}),
            schema:{type:'object',additionalProperties:false,required:['choice'],
              properties:{choice:{type:'integer',enum:choices}}}}).correlation_id;
        } else {j.status='needs-help';say('A program guard failed.');}
      }
    }
    if (!m.killed && !m.exhausted && j?.status==='checking' && !m.inFlight && !m.stop && allowed(j,m.context)) {
      const ok=condition(m.job.program.until);
      if (ok===true) {m.job.status='done';say('The observed world matches the job goal.');}
      // False and unknown both stay checking; no model event can set done.
    }
  }
  return {actions,memory:m};
}
