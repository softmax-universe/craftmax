import {dialogue, replySchema} from './dialogue.js';
import {AuthorityLedger, tagEvidence, containsEvidence} from './evidence.js';
import {groundMove, groundLine, GROUNDING} from './grounding.js';

export const landmarks = Object.freeze({
  Forge: {x:-15,y:78,z:0}, Bakery: {x:15,y:78,z:0},
  Library: {x:0,y:78,z:15}, Apothecary: {x:0,y:78,z:-15},
  Garden: {x:-15,y:78,z:-16}, Square: {x:5,y:78,z:0},
  Fountain: {x:0,y:78,z:5},
});
export const personas = Object.freeze({
  Tavi: {role:'Blacksmith', voice:'Practical and warm; cares about tools and neighbours.', route:['Forge','Square']},
  Mira: {role:'Baker', voice:'Cheerful; enjoys bread and meeting neighbours.', route:['Bakery','Fountain','Square']},
  Ada: {role:'Librarian', voice:'Thoughtful; enjoys books and quiet village life.', route:['Library','Square']},
  Cora: {role:'Herbalist', voice:'Patient; enjoys herbs and the garden.', route:['Apothecary','Fountain','Square']},
  Oren: {role:'Farmer', voice:'Steady and friendly; cares about the harvest.', route:['Garden','Square']},
});
const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const success = r => r?.result?.status==='done';

/** Session-scoped host scheduler. Adapter receipts alone advance positions.
 * No player identities or raw player/world prose enter the shared prompt memory.
 * Model selection is an injected port; wire effects are an injected trusted host.
 */
export class VillageDirector {
  constructor({villagers, port, act, speak, now=()=>performance.now(),
    routineMs=60_000, gapMs=6_000, cooldownMs=45_000, turns=4, presenceTtlMs=15_000,
    ledger=new AuthorityLedger()}) {
    if(!Number.isInteger(turns)||turns<2||turns>4 || [routineMs,gapMs,cooldownMs].some(n=>!Number.isFinite(n)||n<1))
      throw TypeError('invalid village timing/turn budget');
    if(!Array.isArray(villagers)||villagers.length<2||villagers.length>6
      || new Set(villagers.map(v=>v.id)).size!==villagers.length
      || villagers.some(v=>!/^h_[0-9A-Za-z_-]{1,70}$/.test(v.id)||!personas[v.name]
        || ![v.x,v.y,v.z].every(Number.isInteger)))throw TypeError('invalid village roster');
    this.villagers=villagers.map(v=>({...v,pos:{x:v.x,y:v.y,z:v.z},route:0,nextMove:now()+routineMs,moving:false}));
    Object.assign(this,{port,act,speak,now,routineMs,gapMs,cooldownMs,turns,ledger});
    this.grounding=[]; // bounded audit of non-grounded intents (never acted on)
    this.memory=[]; this.conversation=null; this.nextSpeech=now(); this.nextMeeting=now();
    this.epoch=0; this.sequence=0; this.grants=0; this.closed=false; this.working=false; this.cursor=0;
    this.pauseUntil=0; this.lastSeq=0; this.pending=new Set();
    if(!Number.isFinite(presenceTtlMs)||presenceTtlMs<1)throw TypeError('invalid presence TTL');
    this.presenceTtlMs=presenceTtlMs;this.online_players=null;this.presenceAt=-Infinity;
  }
  setOnlinePlayers(count) {
    if(count!==null && (!Number.isSafeInteger(count)||count<0))throw TypeError('invalid online_players');
    this.online_players=count;this.presenceAt=this.now();
    if(!count)this.pauseForPlayers();
  }
  pauseForPlayers() {
    if(this.conversation){this.epoch++;this.revokeConversation();}
    this.modelAbort?.abort();
  }
  playersOnline() {
    const online=this.online_players>0 && this.now()-this.presenceAt<this.presenceTtlMs;
    if(!online)this.pauseForPlayers();
    return online;
  }
  // Entries derived from player/world prose are Evidence (min-authority inheritance):
  // they may inform finite dialogue context but never Policy (see policyMemory()).
  remember(kind, value) {
    if(['sighting','topic'].includes(kind) && this.memory.some(e=>e.kind===kind&&e.value===value))return;
    this.memory.push({kind,value,authority:'evidence'});
    this.memory=this.memory.slice(-16);
  }
  promptMemory() { return this.memory.map(({kind,value})=>({kind,value})); }
  policyMemory() { return this.memory.filter(e=>e.authority==='policy'); }
  revokeConversation() {
    if(this.conversation?.stamp)this.ledger.revoke(this.conversation.stamp.key);
    this.conversation=null;
  }
  /** Ground an intent; only `grounded` may act. Ambiguous/missing never act or speak. */
  proposeMove(intent) {
    const g=groundMove(intent,{villagers:this.villagers,landmarks});
    if(g.status!==GROUNDING.grounded) {
      this.grounding=[...this.grounding,{status:g.status,reason:g.reason}].slice(-16);
      return {acted:false,status:g.status,reason:g.reason};
    }
    return {acted:true,status:g.status,villager:g.villager,landmark:g.landmark};
  }
  // Out-of-band ledger decides validity; a restored checkpoint cannot resurrect a
  // revoked conversation grant, and restored memory can never be promoted to Policy.
  checkpoint() {
    const c=this.conversation;
    return structuredClone({memory:this.memory,conversation:c?{pair:c.pair.map(v=>v.id),turn:c.turn,history:c.history,stamp:c.stamp}:null});
  }
  restore(cp) {
    if(this.closed)return false;
    // All restored summaries remain Evidence, regardless of checkpoint labels.
    this.memory=(Array.isArray(cp?.memory)?cp.memory:[]).slice(-16)
      .filter(e=>typeof e?.kind==='string'&&typeof e.value==='string')
      .map(e=>({kind:e.kind,value:e.value,authority:'evidence'}));
    const c=cp?.conversation, online=this.playersOnline();
    const previous=this.conversation;
    this.modelAbort?.abort();this.epoch++;
    if(previous?.stamp && (previous.stamp.key!==c?.stamp?.key || previous.stamp.generation!==c?.stamp?.generation
      ||previous.stamp.issuer!==c?.stamp?.issuer))
      this.revokeConversation();
    this.conversation=null;
    if(!online) {
      if(this.ledger.valid(c?.stamp))this.ledger.revoke(c.stamp.key);
      return true;
    }
    if(!c||!this.ledger.valid(c.stamp))return true;
    const discard=()=>{this.ledger.revoke(c.stamp.key);return true;};
    if(!Array.isArray(c.pair)||!Array.isArray(c.history)||containsEvidence(c)
      ||!this.ledger.valid(c.stamp,c.pair))return discard();
    const pair=c.pair.map(id=>this.villagers.find(v=>v.id===id));
    if(pair.length!==2||pair.includes(undefined)||pair[0]===pair[1]
      ||!Number.isSafeInteger(c.turn)||c.turn<0||c.turn>=this.turns||c.history.length>this.turns)return discard();
    const history=[];
    for(const h of c.history) {
      if(!h||Object.keys(h).some(k=>!['speaker','line'].includes(k))
        ||typeof h.line!=='string'||!pair.some(v=>v.name===h.speaker)||!Object.hasOwn(dialogue,h.line))return discard();
      history.push({speaker:h.speaker,line:h.line});
    }
    this.conversation={pair,turn:c.turn,history,stamp:{key:c.stamp.key,generation:c.stamp.generation,issuer:c.stamp.issuer}};
    return true;
  }
  // Only finite classifications escape this boundary. Never retain input text.
  observe(event) {
    if(this.closed || !Number.isSafeInteger(event?.params?.seq) || event.params.seq<=this.lastSeq)return null;
    this.lastSeq=event.params.seq;
    const {body,data}=event.params;
    const v=this.villagers.find(v=>v.id===body);
    if(event.method==='body.gone' && v) { this.close(); return null; }
    if(event.method==='body.appeared' && !v) this.remember('sighting','helper nearby');
    if(event.method==='mc.state' && !v && data.near?.some(b=>b.block==='minecraft:oak_planks'))
      this.remember('sighting','building work nearby');
    if(event.method!=='villager.clicked' || !v || data.villager!==body)return null;
    this.epoch++; this.revokeConversation(); this.pauseUntil=this.now()+15_000;
    this.nextMeeting=this.pauseUntil+this.cooldownMs;
    this.remember('visit',typeof data.text==='string'?'a player joined by chat':'a player joined by click');
    if(typeof data.text==='string') {
      // Raw chat is Evidence; it is classified into closed labels and then dropped.
      const chat=tagEvidence('chat',data.text);
      if(/\b(build|house|wall)\b/i.test(chat.value))this.remember('topic','building work');
      else if(/\b(helper|allay|golem)\b/i.test(chat.value))this.remember('topic','helpers');
    }
    return {villager:v, epoch:this.epoch};
  }
  close() { this.modelAbort?.abort();this.closed=true; this.epoch++; this.revokeConversation(); this.memory=[]; }
  track(promise) {
    this.pending.add(promise);
    promise.catch(error=>{this.failure=error;this.close();});
    promise.finally(()=>this.pending.delete(promise)).catch(()=>{});
    return promise;
  }
  async idle() { await Promise.all([...this.pending]); }
  tick() {
    if(this.failure)throw this.failure;
    if(this.closed || !this.playersOnline() || this.now()<this.pauseUntil)return;
    for(const v of this.villagers) {
      if(v.moving || this.now()<v.nextMove || this.conversation?.pair.includes(v))continue;
      const route=personas[v.name].route;
      const next=(v.route+1)%route.length;
      const g=this.proposeMove({villager:v.id,landmark:route[next]});
      if(!g.acted)continue;
      const goal=landmarks[g.landmark];
      v.moving=true; v.nextMove=this.now()+this.routineMs;
      this.track((async()=>{
        try {
          const r=await this.act('villager.move',v.id,goal,{deadline_s:20});
          if(!this.closed && r?.result?.evidence?.pos) {
            v.pos={...r.result.evidence.pos};
            if(success(r) && r.result.code==='arrived')v.route=next;
          }
        } finally {v.moving=false;}
      })());
    }
    if(this.working || this.now()<this.nextSpeech)return;
    if(!this.conversation) {
      if(this.now()<this.nextMeeting)return;
      const pairs=[];
      for(let i=0;i<this.villagers.length;i++)for(let j=i+1;j<this.villagers.length;j++) {
        const a=this.villagers[i], b=this.villagers[j];
        if(!a.moving&&!b.moving&&distance(a.pos,b.pos)<=8)pairs.push([a,b]);
      }
      if(!pairs.length)return;
      const pair=pairs[this.cursor++%pairs.length];
      this.conversation={pair,turn:0,history:[],stamp:this.ledger.issue(`conversation:${++this.grants}`,pair.map(v=>v.id))};
    }
    this.working=true;
    this.nextSpeech=this.now()+this.gapMs; // attempts, not just successful speech
    this.track(this.turn().finally(()=>{this.working=false;}));
  }
  async turn() {
    const c=this.conversation, epoch=this.epoch;
    const controller=this.modelAbort=new AbortController();
    const current=()=>!this.closed&&this.playersOnline()&&this.epoch===epoch&&this.conversation===c&&this.ledger.valid(c.stamp);
    const speaker=c.pair[c.turn%2], listener=c.pair[(c.turn+1)%2];
    try {
      if(!current()) {this.finish();return;}
      const look=await this.act('villager.look',speaker.id,{target:listener.id},{deadline_s:2});
      if(!current() || !success(look)) {if(current())this.finish();return;}
      const prompt=JSON.stringify({
        instruction:'Choose one line ID for the next spoken turn. React to the preceding turn and recent village memory. Do not repeat the last line. Return JSON only.',
        speaker:{name:speaker.name,...personas[speaker.name]}, listener:listener.name,
        memory:this.promptMemory(), history:c.history, lines:dialogue,
      });
      const reply=await this.port.dispatch({kind:'llm.complete',correlation_id:`village-${++this.sequence}`,
        payload:{purpose:'village-conversation',prompt,schema:replySchema}}, {signal:controller.signal});
      if(!current())return;
      const key=reply.payload?.reply?.line;
      const line=groundLine(key);
      if(line.status!==GROUNDING.grounded || c.history.at(-1)?.line===key) {this.finish();return;}
      const r=await this.speak(speaker.id,dialogue[key],{epoch,current});
      if(!current())return;
      if(!success(r) || r.result.evidence?.shown!==dialogue[key]) {this.finish();return;}
      c.history.push({speaker:speaker.name,line:key});
      this.remember('gossip',`${speaker.name}: ${dialogue[key]}`);
      c.turn++;
      if(c.turn>=this.turns)this.finish();
    } finally {
      if(this.modelAbort===controller)this.modelAbort=null;
      // No catch/retry: missing recordings and transport failures must be visible.
      this.nextSpeech=Math.max(this.nextSpeech,this.now()+this.gapMs);
    }
  }
  finish() { this.revokeConversation(); this.nextMeeting=this.now()+this.cooldownMs; }
}
