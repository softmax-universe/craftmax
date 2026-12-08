// Trusted LOCAL parent, not a policy engine or a public observation/RPC API.
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {performance} from 'node:perf_hooks';
import {NativeBody} from './body.mjs';
import {HelperSurface} from './helper-surface.mjs';
import {MinecraftSurface} from '../../../connector/runtime/minecraft-surface.mjs';
import {MinecraftVillageClient} from '../../../connector/runtime/minecraft-village-client.mjs';
import {dialogue} from '../../../minds/village-director/dialogue.js';

export const VILLAGERS = Object.freeze(['tavi','mira','ada','cora','oren']);
const lineFor = new Map(Object.entries(dialogue).map(([id,text])=>[text,id]));
const point = p => p && ['x','y','z'].every(k=>Number.isFinite(p[k]));
const location = p => typeof p?.world==='string' && p.world.length>0 && point(p.pos);
const near = (a,b) => location(a) && location(b) && a.world===b.world &&
  ['x','y','z'].reduce((n,k)=>n+(a.pos[k]-b.pos[k])**2,0)<=144;
const player = p => /^p_[A-Za-z0-9_-]{1,126}$/.test(p??'');
const clone = value => structuredClone(value);

/**
 * Observation capability contract (trusted host code ONLY):
 *   attach(theSharedConnector, onLoss) -> synchronous detach function
 *   snapshot(body) -> null OR {
 *     generation: nonempty string, validUntil: performance.now() milliseconds,
 *     location: {world, pos:{x,y,z}},
 *     players:[{id, data_class:'minor'|'adult', online:true, location}],
 *     click:null|{player, token, validUntil}
 *   }
 * The source must authenticate roster, body generation, world, positions,
 * presence/class, click and revocations from the CURRENT adapter session; it
 * must call onLoss synchronously, before returning from a revocation callback.
 * It must not refresh an old snapshot's expiry without new evidence. No model,
 * guest, browser or command payload may implement this capability.
 *
 * Paper's ordinary wire emits clicks, not a position/presence stream. The
 * owned-demo PaperObservations capability polls the staff-only authenticated
 * snapshot command and binds its nonce to this exact action connection. It is
 * never a permissive default: production hosts must provide their own trusted
 * source. Spawn coordinates, model claims and move intentions are NOT evidence.
 * A confirmed move receipt alone does not authenticate player presence.
 *
 * model({route,alias,body,request,signal}) -> model output, not an action. Only
 * the independent WASM guest chooses and constructs work. Source/model hooks
 * are local installation capabilities, never network enrollment or grants.
 */
export class VillageSupervisor {
  #entries=new Map(); #client; #source; #model; #route; #live=true; #started=false;
  #detach; #shutdown; #inflight; #abort=new AbortController(); #fault=null;
  #session; #timer; #expiryTimer; #helperSurface; #observationNow;
  // Trusted local observation-clock capability for deterministic fixtures only.
  // Native work/IPC deadlines keep their separate real monotonic clock.
  // Independent of the scheduler and pending IPC/actuator futures. Each body's
  // last accepted observation owns its deadline; another body cannot renew it.
  #watchExpiry() {
    clearTimeout(this.#expiryTimer);
    if(!this.#live)return;
    const deadlines=[...this.#entries.values()].map(e=>e.validUntil).filter(Number.isFinite);
    if(!deadlines.length)return;
    const remaining=Math.min(...deadlines)-this.#observationNow();
    if(remaining<=0){this.#fence(Error('body observation expired'));return;}
    this.#expiryTimer=setTimeout(()=>{
      // Sample independently before expiry, so genuinely NEW source evidence
      // can renew its own body while native/physical work is pending. Reading
      // the same stale sample never invents time, and #snapshot rejects any
      // renewal after that body's previously accepted deadline was missed.
      for(const e of this.#entries.values())if(Number.isFinite(e.validUntil))this.#snapshot(e.body);
      this.#watchExpiry();
    },Math.min(100,Math.ceil(remaining)));
  }
  static async start(options) {
    const supervisor=new VillageSupervisor(options);
    try {await supervisor.#start(options);return supervisor;}
    catch(error) {supervisor.#fence(error);await supervisor.close();throw error;}
  }
  constructor(o) {
    if(!o || !Array.isArray(o.villagers) || o.villagers.length!==5 ||
        typeof o.observations?.attach!=='function' || typeof o.observations?.snapshot!=='function' ||
        typeof o.model!=='function' || typeof o.route!=='string' || !o.route.length || o.route.length>128)
      throw Error('five villagers and trusted observation/model capabilities required');
    const names=new Set(), bodies=new Set();
    for(const v of o.villagers) {
      if(!VILLAGERS.includes(v.alias) || names.has(v.alias) || !/^h_[A-Za-z0-9_-]{1,126}$/.test(v.body??'') ||
          bodies.has(v.body) || typeof v.target!=='string' || !v.target.length || v.target.length>128 ||
          typeof v.persona!=='string' || !v.persona.length) throw Error('invalid isolated villager provisioning');
      names.add(v.alias);bodies.add(v.body);
      this.#entries.set(v.body,{...clone(v),native:null,surface:null,sequence:0,generation:null,heard:[],seen:new Set(),pending:null});
    }
    for(const key of ['binary','wasm','sourceArchive','recipe','policy','stateDirectory','textRoot'])
      if(typeof o[key]!=='string'||!o[key].length)throw Error(`missing ${key}`);
    if(o.observationNow!==undefined&&typeof o.observationNow!=='function')throw Error('invalid observation clock');
    this.#observationNow=o.observationNow??(()=>performance.now());
    this.#source=o.observations;this.#model=o.model;this.#route=o.route;
    this.#client=new MinecraftVillageClient({endpoint:o.endpoint,root:o.textRoot,
      current:body=>this.#entries.has(body)?this.#current(body):!!this.#helperSurface?.current(body),contextFor:(body,request)=>this.#context(body,request),
      now:request=>{
        const e=this.#entries.get(request?.body);
        if(!e?.native)throw Error('unknown native deadline clock');
        return e.native.clock.now();
      }});
  }
  // Trusted local launcher capability, never exported to guest/model/browser.
  attachOwnerHelper(helper,onCompletion) {
    if(!this.active||this.#helperSurface)throw Error('helper installation unavailable');
    this.#helperSurface=new HelperSurface({helper,client:this.#client,observations:this.#source,
      onLoss:error=>this.#fence(error),onCompletion});
    return this.#helperSurface;
  }
  // Trusted local voice install. Only confirmed moderated ambient Surface speech
  // fans out; no private replies, raw adapter text, or browser-supplied positions.
  subscribeVoice({location,receive}) {
    if(!this.active)throw Error('village unavailable');
    const detach=[...this.#entries.values()].map(e=>e.surface.subscribe('local-voice',{
      location,receive:event=>receive({...event,name:e.alias})}));
    return ()=>detach.forEach(fn=>fn());
  }
  addressVoice({body,player:who,text}) {
    const e=this.#entries.get(body),s=e&&this.#snapshot(body);
    const p=s?.players.find(p=>p.id===who&&p.data_class==='adult'&&near(p.location,s.location));
    if(!this.active||!p||typeof text!=='string'||!text.trim()||text.length>512)throw Error('voice address unavailable');
    if(e.voice)throw Error('villager voice busy');
    e.voice={player:who,text};
    return {status:'accepted',note:'queued for the next fresh authorized villager observation, not a speech receipt'};
  }
  get fault() {return this.#fault;}
  get active() {return this.#live && this.#started;}
  // Read-only public install identities; no native IPC, Surface or actuator leaks.
  get identities() {return [...this.#entries.values()].map(e=>clone({alias:e.alias,body:e.body,config:e.native?.config??null}));}
  #fence(error) {
    if(!this.#live)return;
    this.#live=false;this.#fault=error??null;
    this.#helperSurface?.fence();
    clearTimeout(this.#timer);
    clearTimeout(this.#expiryTimer);
    // Must be synchronous and BEFORE abort callbacks, native termination or any
    // await. Connector.close fences queued and last-hop writes immediately;
    // socket teardown also causes Paper to cancel its walkers. Not a stop receipt.
    try {this.#client.close();} catch(error) {
      this.#fault??=error;
      // Diagnostic hooks must not prevent physical socket retirement either.
      try {this.#client.client.ws?.close(1000);}catch(failure){this.#fault??=failure;}
    } finally {
      this.#abort.abort();
      if(this.#started)queueMicrotask(()=>{void this.close();});
    }
  }
  async #start(o) {
    await mkdir(o.stateDirectory,{mode:0o700}); // never adopt an old namespace
    this.#detach=this.#source.attach(this.#client.client,error=>this.#fence(error??Error('observation authority lost')));
    if(typeof this.#detach!=='function')throw Error('observation source must return a detach function');
    if(!this.#live)throw Error('authority lost during observation attachment');
    await this.#client.connect();
    if(!this.#live||this.#client.client.closed||this.#client.client.closing)throw Error('authority lost during startup');
    // Close events are handled synchronously, not after a pending model/tick.
    this.#client.client.ws.addEventListener('close',()=>this.#fence(Error('adapter connection lost')));
    this.#client.client.ws.addEventListener('error',()=>this.#fence(Error('adapter transport failed')));
    this.#session=this.#client.client.hello.server;
    const principals=new Set();
    for(const e of this.#entries.values()) {
      if(!this.#live)throw Error('authority lost during startup');
      e.native=await NativeBody.start({binary:o.binary,timeoutMs:o.timeoutMs??30_000,
        args:[o.wasm,e.persona,e.body,e.target,o.sourceArchive,o.recipe,o.policy,join(o.stateDirectory,e.alias),o.route],
        onLoss:error=>{this.#fault??=error;this.#fence(error);}});
      if(!this.#live)throw Error('native authority lost during startup');
      const c=e.native.config;
      if(c.alias!==`coglet:${e.alias}`||c.body!==e.body||c.target!==e.target||c.route!==o.route||
          c.coglet===c.executor||principals.has(c.coglet)||principals.has(c.executor))throw Error('native provisioning mismatch');
      principals.add(c.coglet);principals.add(c.executor);
      e.surface=new MinecraftSurface({binding:{type:'villager',body:e.body,owner:c.coglet,executor:c.executor,target:e.target},
        client:this.#client,now:()=>e.native.clock.now(),current:()=>this.#current(e.body),
        locate:body=>this.#snapshot(body)?.location,speak:this.#client.speak});
    }
    for(const speaker of this.#entries.values())for(const listener of this.#entries.values()) {
      if(speaker===listener)continue;
      speaker.surface.subscribe(listener.native.config.executor,{
        location:()=>this.#snapshot(listener.body)?.location,
        receive:event=>{
          if(!this.#current(listener.body))return;
          const line=lineFor.get(event.text), key=`${event.speaker}:${event.request}`;
          if(!line||listener.seen.has(key))return;
          if(listener.seen.size>=64||listener.heard.length>=64)return; // finite, no replay-fence eviction
          listener.seen.add(key);
          listener.heard.push({request:event.request,speaker:event.speaker,line});
        }});
    }
    this.#started=true;
  }
  #snapshot(body) {
    if(!this.#live)return null;
    const e=this.#entries.get(body);if(!e)return null;
    let s;
    try {s=clone(this.#source.snapshot(body));}catch(error){this.#fence(error);return null;}
    if(!s) {
      if(e.generation!==null)this.#fence(Error('body observation lost'));
      return null;
    }
    const now=this.#observationNow();
    if(Number.isFinite(e.validUntil)&&e.validUntil<=now) {
      this.#fence(Error('body observation expired'));return null;
    }
    if(typeof s.generation!=='string'||!s.generation.length||s.generation.length>256||
        !Number.isFinite(s.validUntil)||s.validUntil<=now||s.validUntil>now+5000||!location(s.location)||
        !Array.isArray(s.players)||s.players.length>256||s.players.some(p=>!player(p.id)||
          !['minor','adult'].includes(p.data_class)||p.online!==true||!location(p.location))||
        new Set(s.players.map(p=>p.id)).size!==s.players.length||
        (e.generation!==null&&e.generation!==s.generation)) {
      this.#fence(Error('stale/invalid body observation'));return null;
    }
    if(s.click && (!player(s.click.player)||typeof s.click.token!=='string'||!s.click.token.length||
        s.click.token.length>128||!Number.isFinite(s.click.validUntil)||s.click.validUntil>s.validUntil)) {
      this.#fence(Error('invalid authenticated click'));return null;
    }
    e.generation=s.generation;
    e.validUntil=s.validUntil;
    this.#watchExpiry();
    return s;
  }
  #current(body) {return this.#started && !!this.#snapshot(body) && !this.#client.client.closed && !this.#client.client.closing;}
  #click(s) {
    if(!s?.click || this.#observationNow()>=s.click.validUntil)return null;
    const p=s.players.find(p=>p.id===s.click.player&&near(s.location,p.location));
    return p?{player:p.id,click:s.click.token}:null;
  }
  #context(body,request) {
    if(!this.#current(body))return null;
    const s=this.#snapshot(body);if(!s)return null;
    const click=this.#click(s), privateSpeech=request?.kind==='minecraft.villager.say';
    if(privateSpeech && (!click||request.payload?.player!==click.player||request.payload?.click!==click.click))return null;
    const audience=s.players.filter(p=>near(s.location,p.location));
    if(!audience.length)return null;
    return {owner:privateSpeech?click.player:'village-ambient',
      custody:`${this.#session}:${body}:${s.generation}`,available:true,villager:body,
      ...(privateSpeech?{click:click.click}:{}),ops:[privateSpeech?'villager.say':'villager.say_local'],
      // Broadcast and finite reviewed private village text use the conservative
      // minor profile even for an authenticated adult. Never infer adulthood.
      policy:{data_class:'minor',owner_online:true,reply_allowed:true,
        reply_chars:clone(this.#client.client.hello.limits.reply_chars)}};
  }
  #request(e,request) {
    if(request?.model!==this.#route||request.capability!=='llm.complete'||
        !/^[0-9a-f]{32}$/.test(request.id??'')||!/^[0-9a-f]{32}$/.test(request.correlation_id??''))
      throw Error('native model route mismatch');
    if(e.pending?.request===request.id)throw Error('duplicate native model request');
    e.pending?.cancel();
    const controller=new AbortController();
    const cancel=()=>controller.abort();this.#abort.signal.addEventListener('abort',cancel,{once:true});
    const pending={request:request.id,ready:false,output:null,controller,
      cancel:()=>{controller.abort();this.#abort.signal.removeEventListener('abort',cancel);}};e.pending=pending;
    Promise.resolve().then(()=>{
      if(!this.#live||e.pending!==pending)return;
      return this.#model({route:this.#route,alias:e.alias,body:e.body,request:clone(request),signal:controller.signal});
    }).then(output=>{
      if(this.#live && e.pending===pending && !controller.signal.aborted && output!==undefined) {
        const copy=clone(output);
        if(Buffer.byteLength(JSON.stringify(copy))>8192)throw Error('model reply exceeded limit');
        pending.output=copy;pending.ready=true;
      }
    }).catch(()=>{/* Missing/bad model replies are silence, never fallback decisions. */})
      .finally(()=>this.#abort.signal.removeEventListener('abort',cancel));
  }
  /** One scheduling round; concurrent calls join, never interleave body IPC. */
  tick() {
    if(!this.active)return Promise.reject(this.#fault??Error('supervisor closed'));
    if(this.#inflight)return this.#inflight;
    this.#inflight=Promise.all([...this.#entries.values()].map(e=>this.#tick(e)))
      .catch(error=>{this.#fence(error);throw error;}).finally(()=>{this.#inflight=null;});
    return this.#inflight;
  }
  async #tick(e) {
    const s=this.#snapshot(e.body);if(!s)return;
    if(e.sequence>=3600)throw Error('native observation lifetime exhausted');
    const nearby=[...this.#entries.values()].find(other=>other!==e && near(s.location,this.#snapshot(other.body)?.location))?.body??null;
    const pending=e.pending, answer=pending?.ready?{request:pending.request,output:pending.output}:null;
    if(answer)e.pending=null;
    if(!this.#live)return;
    const voice=e.voice;e.voice=null;
    const addressed=voice&&s.players.some(p=>p.id===voice.player&&p.data_class==='adult'&&near(p.location,s.location))
      ?{player:voice.player,text:voice.text}:null;
    const output=await e.native.exchange({op:'tick',observation:{sequence:e.sequence++,active:true,
      nearby,said:e.heard.shift()??null,click:this.#click(s),voice:addressed},answer});
    if(!this.#live)return; // late native reply cannot regain actuator authority
    if(output.coglet!==e.native.config.coglet||output.actions!==undefined||!Array.isArray(output.assigned)||
        output.assigned.length>8||!Array.isArray(output.llm_requests)||output.llm_requests.length>1||output.stopped!==false)
      throw Error('invalid native tick output');
    for(const assigned of output.assigned) {
      if(!this.#live)return;
      const {report}=await e.surface.executeAssigned(assigned);
      if(!this.#live)return; // uncertain physical effects stay native pending, never fabricate cancellation
      const ack=await e.native.exchange({op:'complete',report});
      if(ack.completed!==assigned.request)throw Error('native completion mismatch');
    }
    for(const request of output.llm_requests)this.#request(e,request);
  }
  /** Optional timer driver; policy still lives exclusively in the WASM guests. */
  run({intervalMs=1000}={}) {
    if(!Number.isSafeInteger(intervalMs)||intervalMs<100||intervalMs>5000||this.#timer)
      throw Error('invalid supervisor scheduling');
    const next=async()=>{
      try {await this.tick();}catch(error){this.#fence(error);await this.close();return;}
      if(this.active)this.#timer=setTimeout(next,intervalMs);
    };
    if(!this.active)throw Error('supervisor closed');
    this.#timer=setTimeout(next,0);
  }
  close() {
    this.#fence(null);
    if(this.#shutdown)return this.#shutdown;
    this.#shutdown=(async()=>{
      try {this.#detach?.();}catch(error){this.#fault??=error;}
      // The physical fence is already latched. Drain an existing IPC reply (it
      // cannot dispatch new work after #live=false), then request guest shutdown.
      // A hung future still has a finite bound and is aborted, never called clean.
      let timer;
      const busy=this.#inflight?await Promise.race([
        this.#inflight.then(()=>false,()=>false),
        new Promise(resolve=>{timer=setTimeout(()=>resolve(true),30_000);})
      ]):false;
      clearTimeout(timer);
      const results=await Promise.allSettled([...this.#entries.values()].filter(e=>e.native)
        .map(e=>busy?e.native.abort():e.native.close()));
      if(!busy)await this.#inflight?.catch(()=>{});
      for(const r of results)if(r.status==='rejected')this.#fault??=r.reason;
      for(const e of this.#entries.values()){e.pending?.controller.abort();e.pending=null;e.heard=[];}
    })();
    return this.#shutdown;
  }
}
