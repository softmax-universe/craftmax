// @ts-check
// Shared, bounded observation session for coding-agent tools and examples.
import { Connector, endpointConfig } from './client.mjs';
import {TextAuthority, ownerTextRoot} from './text-authority.mjs';
import {grantHostText,grantHostPackText} from '../../minds/reply-filter/provenance.js';
import {randomUUID} from 'node:crypto';
import {AgentSession as WireSession} from '@softmax/craftmax-client';
import {NativeTasks} from './native-tasks.mjs';

// Reviewed owner lines for a refused command. Callers pick a key, never prose.
const commandFailedLines=Object.freeze({
  material:'I need 54 oak planks and nothing else. Please check what I carry and where the planks are.',
  source:'I have no usable source chest. Look at one chest or barrel holding oak planks, then ask again.',
  other:'I could not finish that. Please check your claim and that the spot is clear.',
});

export class AgentSession extends WireSession {
  #authority;
  #root;
  #hosts = new Set();
  #bodyHosts = new Map();
  #limitsHost;
  #cancellations=new WeakMap();
  #heard = new Map();
  #followDone = new Map();
  #nativeTasks;
  /** @param {Connector} [connector]
   * @param {number} [capacity]
   * @param {{endpoint?: {url: string, token?: string, tls?: import('node:tls').ConnectionOptions}}} [options]
   */
  constructor(connector, capacity = 1000, {endpoint} = {}) {
    if(connector&&endpoint)throw Error('injected and product endpoints are mutually exclusive');
    const root = connector ? undefined : ownerTextRoot();
    const nativeTasks=new NativeTasks();
    // An explicit trusted endpoint bypasses process-global routing defaults,
    // never the mandatory product policy, pacing or private socket observer.
    const address=endpoint?{url:endpoint.url,token:endpoint.token,tls:endpoint.tls}:connector?undefined:endpointConfig();
    // The closure is not invoked until after super initializes this session.
    const transport = connector ?? new Connector({...address, pace:true,
      WebSocket:nativeTasks.socketClass(),socketFactory:(url,options)=>nativeTasks.tlsSocket(url,options),
      textSafety:{root, context:body => this.#authority.context(body)}});
    super(transport, capacity);
    this.#nativeTasks=nativeTasks;
    if (!connector) {
      this.#root=root;
      this.#authority = new TextAuthority(transport,(message,custody)=>this.#observed(message,custody));
    }
    this.connector = transport;
  }
  ingest(message) { this.#authority?.observe(message); }
  #observed(message,custody) {
    this.#nativeTasks.observe(message,custody,this.connector.ws);
    for(const host of this.#hosts)host.receive(message,custody);
    const body=message.params.body;
    if(['body.gone','body.departed','body.appeared'].includes(message.method)){
      const old=this.#bodyHosts.get(body);
      if(old&&!old.mesh)this.#cancelGroup(old.host).catch(error=>{this.fault??=error;});
      if(!old?.mesh)this.#bodyHosts.delete(body);
    }
    // An owner/class observation revokes ALL same-owner bindings, including
    // changes announced through a villager or a different helper.
    for(const [id,binding] of this.#bodyHosts){
      const current=binding.away?this.#authority.awayContext(id):this.#authority.context(id);
      if(!binding.mesh&&!binding.cancelled&&current?.custody!==binding.custody)
        this.#cancelGroup(binding.host).catch(error=>{this.fault??=error;});
    }
    if(message.method==='mc.heard')this.#heard.set(message.params.body,{params:message.params,custody});
    if(['body.gone','body.departed','body.appeared'].includes(message.method)) {
      this.#heard.delete(message.params.body);this.#followDone.delete(message.params.body);
    }
  }
  /**
   * @template {keyof import('./protocol.d.ts').OpArgsMap} K
   * @param {K} op
   * @param {string | undefined} body
   * @param {import('./protocol.d.ts').OpArgsMap[K]} args
   * @param {{admit?: () => boolean}} [admission] Host-only final-write guard, never wire data.
   * @returns {Promise<import('./protocol.d.ts').OpResponse<K>>}
   */
  async request(op, body, args, deadline_s = 10, admission = {}) {
    if (admission.admit && !admission.admit()) throw Error('host_action_superseded');
    const id=this.body(body), player=/** @type {Partial<import('./protocol.d.ts').OpArgsMap['mc.follow']>} */ (args)?.player, custody=this.#authority?.context(id)?.custody;
    if(this.#bodyHosts.has(id)&&!['mc.stop','mc.query','mc.view_container','mc.reply','menu.open','villager.say'].includes(op))
      throw Error('body has an exclusive product controller');
    if(op==='mc.stop'&&this.#bodyHosts.has(id)){
      const results=await this.#cancelGroup(this.#bodyHosts.get(id).host);
      const own=results.find(r=>r?.body===id)?.response;
      if(!own)throw Error('physical controller generation unavailable');return own;
    }
    if(op==='mc.follow')this.#followDone.delete(id);
    try {
      // Host-issued unpredictable IDs prevent an already queued/premature
      // non-text result from becoming semantic completion evidence. Logical
      // producer IDs remain separate; callers cannot select this wire ID.
      const response = await super.request(op, id, args, deadline_s, admission);
      const c=this.#authority?.context(id);
      if(op==='mc.follow' && c?.owner===player && c.custody===custody && response.result?.status==='done' && response.result.code==='deadline_reached')
        this.#followDone.set(id,{owner:c.owner,data_class:c.policy.data_class,custody});
      return response;
    } finally {
      // A too_late/refused/uncertain click is terminal locally too. Never retry it.
      if(op==='villager.say') this.#authority?.consumeClick(id,/** @type {Partial<import('./protocol.d.ts').OpArgsMap['villager.say']>} */ (args)?.click);
    }
  }
  // MCP HTTP captures physical identity once. Its predicate only restricts the
  // canonical connector's final admission (including text gates and pacing).
  mcpFence(body) {
    const id=this.body(body), generation=this.#authority?.physical(id)?.generation, custody=this.#authority?.context(id)?.custody;
    if(!generation || !custody || this.#bodyHosts.has(id))throw Error('MCP physical authority unavailable');
    const current=()=>!this.closed && this.#authority.physical(id)?.generation===generation
      && this.#authority.context(id)?.custody===custody && !this.#bodyHosts.has(id);
    return {
      body:id, current,
      act:async(op,args,deadline_s,admit)=>{
        const r=await this.connector.act(op,id,args,{id:`mcp-act-${randomUUID()}`,deadline_s,
          admit:()=>current() && admit() && current()});
        this.connector.ops.delete(r.id);
        if(r.error)throw Error('MCP adapter refusal');
        return r.result;
      },
      stop:()=>this.#stopBody(id,generation),
    };
  }
  async #fixedReply(body,text,admit) {
    const c=this.#authority?.context(body);
    if(!c)throw new Error('missing authenticated text authority');
    const grant=grantHostText(this.#root,{kind:'mc.reply',body,payload:{text}},c);
    try {
      const r=await this.connector.act('mc.reply',body,grant.action.payload,{id:grant.action.correlation_id,admit});
      if(r.error || r.result?.status!=='done')throw new Error('fixed reply refused');
      this.connector.ops.delete(r.id);return r.result;
    } finally {grant.release();}
  }
  // Fixed semantic effects, deliberately NOT MCP tools or general-purpose
  // act options. Public arbitrary mc.reply remains answer-only.
  async acknowledgeOwner(body) {
    const c=this.#authority?.context(body), heard=this.#heard.get(body);
    if(!c || heard?.custody!==c.custody || heard.params.data.player!==c.owner || heard.params.data.data_class!==c.policy.data_class)
      throw new Error('no current authenticated owner utterance');
    this.#heard.delete(body);
    return this.#fixedReply(body,'I heard you.');
  }
  async sayFollowDone(body) {
    const c=this.#authority?.context(body), done=this.#followDone.get(body);
    if(!c || done?.custody!==c.custody || done.owner!==c.owner || done.data_class!==c.policy.data_class)
      throw new Error('no confirmed current follow completion');
    this.#followDone.delete(body);
    return this.#fixedReply(body,'Done following.');
  }
  /** @param {string} body
   * @param {'material'|'source'|'other'} reason
   * @param {() => boolean} admit Final-write guard: false once the command is superseded. */
  async sayCommandFailed(body,reason,admit) {
    if(!Object.hasOwn(commandFailedLines,reason))throw new Error('unknown failure reason');
    return this.#fixedReply(body,commandFailedLines[reason],admit);
  }
  // Product setup APIs, intentionally absent from MCP/CLI action schemas.
  static async createBasementMeshHost(sessions,body,{source,port,claim,params,reach=4,observeTransition}) {
    const entries=Object.entries(sessions);
    if(entries.length!==2||new Set(entries.map(([,s])=>s)).size!==2)throw Error('two distinct product sessions required');
    for(const [server,s] of entries){
      if(!(s instanceof AgentSession)||!s.#authority||s.connector.hello?.server!==server||s.#bodyHosts.has(body))
        throw Error('authenticated unbound mesh sessions required');
      s.check();
    }
    const {BasementMeshHost}=await import('./basement-mesh-host.mjs');
    // Recheck after import, before publishing either exclusive reservation.
    for(const [,s] of entries)if(s.closed||s.#bodyHosts.has(body))throw Error('mesh session changed during setup');
    const routes=Object.fromEntries(entries.map(([server,s])=>[server,{session:randomUUID(),
      context:b=>s.#authority.context(b),physical:b=>s.#authority.physical(b),
      stop:(b,g)=>s.#stopBody(b,g),
      deliver:(a,c,admit,committed,stuck,observeCurrent)=>s.#deliverProducer(a,c,undefined,admit,stuck,committed,observeCurrent)}]));
    const host=new BasementMeshHost({body,routes,source,port,claim,params,reach,observeTransition});
    for(const [server,s] of entries){
      const receiver={receive:(m,c)=>host.receive(server,m,c),close:()=>host.close(),
        cancel:()=>host.cancel().then(results=>results.filter(r=>r.server===server).map(r=>r.result))};
      s.#hosts.add(receiver);s.#bodyHosts.set(body,{host:receiver,mesh:true});
    }
    return Object.freeze({snapshot:()=>host.snapshot(),flush:()=>host.flush(),close:()=>host.close()});
  }
  // Closures are created only for the real mandatory Connector, never an injected
  // test connector or an arbitrary user-supplied send/authority callback.
  async createVillagerHost({port,bindings,questState,observeStep}) {
    if(!this.#authority)throw Error('real product session required');
    const {VillagerHost}=await import('./villager-host.mjs');
    this.check();
    const host=new VillagerHost({port,bindings,questState,observeStep,
      context:body=>this.#authority.context(body),
      deliver:(a,custody,evidence)=>this.#deliverProducer(a,custody,evidence)});
    this.#hosts.add(host);return Object.freeze({flush:()=>host.flush(),close:()=>host.close(),snapshot:()=>host.snapshot()});
  }
  async createMenuHost(body,{source,destination,claim,observeTransition}) {
    if(!this.#authority)throw Error('real product session required');
    const {MenuHost}=await import('./mind-hosts.mjs');
    this.check();body=this.body(body);
    const host=new MenuHost({body,source,destination,claim,observeTransition,context:b=>this.#authority.context(b),
      deliver:(a,custody,admit)=>this.#deliverProducer(a,custody,undefined,admit)});
    this.#bindHost(body,host);return Object.freeze({flush:()=>host.flush(),close:()=>host.close()});
  }
  /** @param {string} body
   * @param {{durable?: boolean, claim?: any, reach?: number, observeTransition?: (...args: any[]) => void, replan?: (request: any) => any}} [options]
   */
  async createMindHost(body,{durable=false,claim,reach,replan,observeTransition}={}) {
    if(!this.#authority)throw Error('real product session required');
    const {DirectMindHost,MemoryHost}=await import('./mind-hosts.mjs');
    this.check();body=this.body(body);
    if(durable&&replan)throw Error('durable scripted replans are not supported');
    if(durable&&observeTransition)throw Error('durable replay binding unsupported');
    const options={body,claim,reach,replan,observeTransition,root:this.#root,context:b=>this.#authority.context(b),
      deliver:(a,custody,admit,stuck)=>this.#deliverProducer(a,custody,undefined,admit,stuck)};
    const host=durable?new MemoryHost(options):new DirectMindHost(options);
    this.#bindHost(body,host);return Object.freeze({start:job=>host.start(job),close:()=>host.close(),
      recovery:()=>durable?/** @type {InstanceType<typeof MemoryHost>} */ (host).recovery():[],
      diagnostics:()=>host.diagnostics(),triage:()=>host.triage()});
  }
  triage() {
    return [...this.#bodyHosts].filter(([body,b])=>!b.cancelled&&this.#authority?.context(body)?.custody===b.custody)
      .flatMap(([body,b])=>{const item=b.host.triage?.();return item?[{body,...item}]:[];});
  }
  async createOwnerJobsHost(body,options) {
    if(!this.#authority)throw Error('real product session required');
    const {OwnerJobsHost}=await import('./owner-jobs-host.mjs');
    this.check();body=this.body(body);
    const host=new OwnerJobsHost({...options,root:this.#root,body,context:b=>this.#authority.context(b),
      deliver:(a,custody,admit)=>this.#deliverProducer(a,custody,undefined,admit)});
    this.#bindHost(body,host);
    return Object.freeze({snapshot:()=>host.snapshot(),flush:()=>host.flush(),close:()=>host.close()});
  }
  async createSmallJobsHost(body,{claim=[],observeTransition=undefined}={}) {
    if(!this.#authority)throw Error('real product session required');
    const {SmallJobsHost}=await import('./mind-hosts.mjs');
    this.check();body=this.body(body);
    const host=new SmallJobsHost({body,claim,observeTransition,context:b=>this.#authority.context(b),
      deliver:(a,custody,admit)=>this.#deliverProducer(a,custody,undefined,admit)});
    this.#bindHost(body,host);
    return Object.freeze({start:job=>host.start(job),snapshot:()=>host.snapshot(),flush:()=>host.flush(),close:()=>host.close()});
  }
  async createRoofHost(body,{mode='required',observeTransition=undefined}={}) {
    if(!this.#authority)throw Error('real product session required');
    const {RoofHost}=await import('./roof-host.mjs');
    this.check();body=this.body(body);
    const host=new RoofHost({body,mode,observeTransition,context:b=>this.#authority.context(b),
      deliver:(a,custody,admit)=>this.#deliverProducer(a,custody,undefined,admit)});
    this.#bindHost(body,host);
    return Object.freeze({start:()=>host.start(),close:()=>host.close()});
  }
  async createGuardHost(body,{claim,observeTransition}) {
    if(!this.#authority)throw Error('real product session required');
    const {GuardMindHost}=await import('./mind-hosts.mjs');
    this.check();body=this.body(body);
    const host=new GuardMindHost({body,claim,observeTransition,context:b=>this.#authority.context(b),
      deliver:(a,custody,admit)=>this.#deliverProducer(a,custody,undefined,admit)});
    this.#hosts.add(host);return Object.freeze({flush:()=>host.flush(),close:()=>host.close()});
  }
  async createProgramHost(body,options) {
    if(!this.#authority)throw Error('real product session required');
    const {ProgramMindHost}=await import('./mind-hosts.mjs');
    this.check();body=this.body(body);
    const host=new ProgramMindHost({...options,body,context:b=>this.#authority.context(b),
      deliver:(a,custody,admit)=>this.#deliverProducer(a,custody,undefined,admit)});
    this.#bindHost(body,host);
    return Object.freeze({snapshot:()=>host.snapshot(body),flush:()=>host.flush(),close:()=>host.close()});
  }
  async createOwnerRepliesHost(body,options) {
    if(!this.#authority)throw Error('real product session required');
    const {OwnerRepliesMindHost}=await import('./mind-hosts.mjs');
    this.check();body=this.body(body);
    const host=new OwnerRepliesMindHost({...options,body,context:b=>this.#authority.context(b),
      deliver:(a,custody,admit)=>this.#deliverProducer(a,custody,undefined,admit)});
    this.#bindHost(body,host);
    return Object.freeze({snapshot:()=>host.snapshot(body),flush:()=>host.flush(),close:()=>host.close()});
  }
  async createLimitsHost(options) {
    if(!this.#authority)throw Error('real product session required');
    if(this.#limitsHost)throw Error('session already owns one limits runtime');
    const {LimitsMindHost}=await import('./mind-hosts.mjs');this.check();
    if(options.bindings.some(b=>this.#bodyHosts.has(b.body)))throw Error('body already has a product controller');
    const host=new LimitsMindHost({...options,context:b=>this.#authority.context(b),
      deliver:(a,custody,admit)=>this.#deliverProducer(a,custody,undefined,admit)});
    for(const b of options.bindings)this.#bindHost(b.body,host);
    this.#limitsHost=host;
    return Object.freeze({snapshot:body=>host.snapshot(body),metrics:()=>host.metrics(),flush:()=>host.flush(),close:()=>host.close()});
  }
  async createBasementHost(body,options) {
    if(!this.#authority)throw Error('real product session required');
    const {BasementMindHost}=await import('./basement-host.mjs');this.check();body=this.body(body);
    const host=new BasementMindHost({...options,body,context:b=>this.#authority.context(b),
      deliver:(a,custody,admit)=>this.#deliverProducer(a,custody,undefined,admit)});
    this.#bindHost(body,host);
    return Object.freeze({snapshot:()=>host.snapshot(),flush:()=>host.flush(),close:()=>host.close()});
  }
  async createTeamHost(options) {
    if(!this.#authority)throw Error('real product session required');
    const {TeamMindHost}=await import('./mind-hosts.mjs');this.check();
    if(options.helpers.some(b=>this.#bodyHosts.has(b.body)))throw Error('body already has a product controller');
    const host=new TeamMindHost({...options,context:b=>this.#authority.context(b),
      deliver:(a,custody,admit)=>this.#deliverProducer(a,custody,undefined,admit)});
    for(const b of options.helpers)this.#bindHost(b.body,host);
    return Object.freeze({start:()=>host.start(),snapshot:()=>host.snapshot(),close:()=>host.close()});
  }
  async createRecoverableBuildHost(body,options) {
    if(!this.#authority)throw Error('real product session required');
    const {RecoverableBuildHost}=await import('./recoverable-build-host.mjs');this.check();body=this.body(body);
    if(this.#bodyHosts.has(body))throw Error('body already has a product controller');
    const host=await RecoverableBuildHost.open({...options,body,root:this.#root,context:b=>this.#authority.context(b),
      deliver:(a,custody,admit)=>this.#deliverProducer(a,custody,undefined,admit)});
    try{this.#bindHost(body,host);}catch(e){host.close();throw e;}
    return Object.freeze({start:job=>host.start(job),resume:()=>host.resume(),snapshot:()=>host.snapshot(),close:()=>host.cancel()});
  }
  /** @param {string} body @param {{observeTransition?: Function}} options */
  async createAwayBuildHost(body,{observeTransition}={}) {
    if(!this.#authority)throw Error('real product session required');
    const {AwayBuildHost}=await import('./away-build-host.mjs');this.check();body=this.body(body);
    const host=new AwayBuildHost({body,observeTransition,context:b=>this.#authority.awayContext(b),
      deliver:(a,custody,admit)=>this.#deliverAwayProducer(a,custody,admit)});
    this.#bindHost(body,host,true);
    return Object.freeze({start:job=>host.start(job),snapshot:()=>host.snapshot(),flush:()=>host.flush(),close:()=>host.close()});
  }
  async #deliverAwayProducer(a,custody,admit) {
    const current=()=>{
      const c=this.#authority.awayContext(a.body);
      return !this.closed&&c?.custody===custody&&c.ops.includes(a.kind)&&admit()
        &&(c.online||c.away_work==='on'&&a.kind!=='mc.reply');
    };
    if(!current())return {kind:'host.suppressed',reason:'away-custody'};
    if(a.kind==='mc.reply'){
      const c=this.#authority.context(a.body);
      if(!c)return {kind:'host.suppressed',reason:'owner-offline'};
      return this.#deliverProducer(a,c.custody,undefined,current);
    }
    const id=`away-act-${randomUUID()}`;
    try{
      const r=await this.connector.act(a.kind,a.body,a.payload,{id,deadline_s:10,admit:current});
      if(r.error)throw Error('away protocol refusal');
      return {kind:'mc.result',body:a.body,correlation_id:a.correlation_id,payload:r.result};
    }catch(e){if(e.message==='host_action_superseded')return {kind:'host.suppressed',reason:e.message};throw e;}
    finally{this.connector.ops.delete(id);}
  }
  #bindHost(body,host,away=false) {
    if(this.#bodyHosts.has(body)){host.close();throw Error('body already has a product controller');}
    const c=away?this.#authority.awayContext(body):this.#authority.context(body),physical=this.#authority.physical(body);
    if(!c || !physical){host.close();throw Error('missing product controller authority');}
    this.#hosts.add(host);this.#bodyHosts.set(body,{host,custody:c.custody,generation:physical.generation,away});
  }
  async #stopBody(body,generation) {
    const admit=()=>!!generation && !this.closed && this.#authority.physical(body)?.generation===generation;
    if(!admit())return;
    const r=await this.connector.act('mc.stop',body,{}, {id:`host-stop-${randomUUID()}`,admit});
    this.connector.ops.delete(r.id);
    if(r.result?.status!=='done'||r.result.code!=='stopped')throw Error('product cancellation unconfirmed');
    return {body,response:r};
  }
  #cancelGroup(host) {
    if(this.#cancellations.has(host))return this.#cancellations.get(host);
    const bindings=[...this.#bodyHosts].filter(([,b])=>b.host===host);
    for(const [,b] of bindings)b.cancelled=true;
    // Mesh owns per-endpoint generation pins and a shared confirmed Stop.
    const mesh=bindings.some(([,b])=>b.mesh);
    const cancellation=host.cancel?host.cancel():host.close();
    const pending=mesh?cancellation:Promise.all(bindings.map(([body,b])=>this.#stopBody(body,b.generation)));
    this.#cancellations.set(host,pending);return pending;
  }
  async #deliverProducer(action,custody,evidence,admit=()=>true,stuck=undefined,committed=undefined,observeCurrent=admit) {
    const c=this.#authority.context(action.body);
    if(!c || c.custody!==custody || this.closed)
      return {kind:'host.suppressed',logical_id:action.correlation_id,reason:'custody'};
    const grant=action.kind==='villager.say'?await grantHostPackText(this.#root,action,c,evidence)
      :action.kind==='mc.reply'?grantHostText(this.#root,action,c):null;
    const a=grant?.action??{...structuredClone(action),correlation_id:`host-act-${randomUUID()}`};
    const current=()=>!this.closed && admit() && this.#authority.context(action.body)?.custody===custody;
    const retire=(a.kind==='mc.goto' && stuck)||committed ? this.#nativeTasks.register({id:a.correlation_id,
      body:a.body,logical:action.correlation_id,custody,current:()=>!this.closed && observeCurrent() && this.#authority.context(action.body)?.custody===custody,stuck,method:a.kind,payload:a.payload,committed}):()=>{};
    try {
      const r=await this.connector.act(a.kind,a.body,a.payload,{id:a.correlation_id,deadline_s:a.deadline_s??10,
        admit:current});
      this.connector.ops.delete(r.id);
      if(r.error)throw Error('producer protocol refusal');
      return {kind:'mc.result',body:action.body,correlation_id:action.correlation_id,payload:r.result};
    } catch(error) {
      if(['text_suppressed','host_action_superseded'].includes(error.message))
        return {kind:'host.suppressed',logical_id:action.correlation_id,reason:error.message};
      throw error;
    } finally {
      retire();
      grant?.release();
      if(a.kind==='villager.say')this.#authority.consumeClick(a.body,a.payload.click);
    }
  }
  close() {
    this.closed = true;
    this.#nativeTasks.close();

    // A diagnostic failure must not strand later hosts, sockets or waiters.
    // Retain the first fault for check()/the owner, but never reject the pump's
    // own error handler while it is already unwinding a disconnect.
    const attempt=fn=>{try{fn();}catch(error){this.fault??=error;}};
    for(const host of this.#hosts)attempt(()=>host.close());
    this.#hosts.clear();
    super.close();
  }
}

export async function withHelper(run) {
  const session = await new AgentSession().connect();
  try {
    await session.events({ op: 'body.appeared', wait_s: 10 });
    const helper = session.helpers.get(session.body(process.env.CRAFTMAX_BODY));
    if (!helper) throw new Error('requested helper is not available');
    console.log(JSON.stringify({ ready: true, body: helper.body }));
    return await run(session, helper);
  } finally { session.close(); }
}

/**
 * @template {keyof import('./protocol.d.ts').OpArgsMap} K
 * @param {AgentSession} session
 * @param {{body: string}} helper
 * @param {K} op
 * @param {import('./protocol.d.ts').OpArgsMap[K]} args
 */
export async function done(session, helper, op, args = /** @type {import('./protocol.d.ts').OpArgsMap[K]} */ ({}), deadline_s = 10) {
  const result = await session.act(op, helper.body, args, deadline_s);
  console.log(JSON.stringify({ op, result }));
  if (result.status !== 'done') throw new Error(`${op}: ${result.status}/${result.code}`);
  return result;
}
