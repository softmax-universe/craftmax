import {dialogue, replySchema} from './dialogue.js';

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
    routineMs=60_000, gapMs=6_000, cooldownMs=45_000, turns=4, presenceTtlMs=15_000}) {
    if(!Number.isInteger(turns)||turns<2||turns>4 || [routineMs,gapMs,cooldownMs].some(n=>!Number.isFinite(n)||n<1))
      throw TypeError('invalid village timing/turn budget');
    if(!Array.isArray(villagers)||villagers.length<2||villagers.length>6
      || new Set(villagers.map(v=>v.id)).size!==villagers.length
      || villagers.some(v=>!/^h_[0-9A-Za-z_-]{1,70}$/.test(v.id)||!personas[v.name]
        || ![v.x,v.y,v.z].every(Number.isInteger)))throw TypeError('invalid village roster');
    this.villagers=villagers.map(v=>({...v,pos:{x:v.x,y:v.y,z:v.z},route:0,nextMove:now()+routineMs,moving:false}));
    Object.assign(this,{port,act,speak,now,routineMs,gapMs,cooldownMs,turns});
    this.memory=[]; this.conversation=null; this.nextSpeech=now(); this.nextMeeting=now();
    this.epoch=0; this.sequence=0; this.closed=false; this.working=false; this.cursor=0;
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
    if(this.conversation){this.epoch++;this.conversation=null;}
    this.modelAbort?.abort();
  }
  playersOnline() {
    const online=this.online_players>0 && this.now()-this.presenceAt<this.presenceTtlMs;
    if(!online)this.pauseForPlayers();
    return online;
  }
  remember(kind, value) {
    if(['sighting','topic'].includes(kind) && this.memory.some(e=>e.kind===kind&&e.value===value))return;
    this.memory.push({kind,value});
    this.memory=this.memory.slice(-16);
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
    this.epoch++; this.conversation=null; this.pauseUntil=this.now()+15_000;
    this.nextMeeting=this.pauseUntil+this.cooldownMs;
    this.remember('visit',typeof data.text==='string'?'a player joined by chat':'a player joined by click');
    if(typeof data.text==='string') {
      if(/\b(build|house|wall)\b/i.test(data.text))this.remember('topic','building work');
      else if(/\b(helper|allay|golem)\b/i.test(data.text))this.remember('topic','helpers');
    }
    return {villager:v, epoch:this.epoch};
  }
  close() { this.modelAbort?.abort();this.closed=true; this.epoch++; this.conversation=null; this.memory=[]; }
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
      const goal=landmarks[route[next]];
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
      this.conversation={pair:pairs[this.cursor++%pairs.length],turn:0,history:[]};
    }
    this.working=true;
    this.nextSpeech=this.now()+this.gapMs; // attempts, not just successful speech
    this.track(this.turn().finally(()=>{this.working=false;}));
  }
  async turn() {
    const c=this.conversation, epoch=this.epoch;
    const controller=this.modelAbort=new AbortController();
    const current=()=>!this.closed&&this.playersOnline()&&this.epoch===epoch&&this.conversation===c;
    const speaker=c.pair[c.turn%2], listener=c.pair[(c.turn+1)%2];
    try {
      const look=await this.act('villager.look',speaker.id,{target:listener.id},{deadline_s:2});
      if(!current() || !success(look)) {if(current())this.finish();return;}
      const prompt=JSON.stringify({
        instruction:'Choose one line ID for the next spoken turn. React to the preceding turn and recent village memory. Do not repeat the last line. Return JSON only.',
        speaker:{name:speaker.name,...personas[speaker.name]}, listener:listener.name,
        memory:this.memory, history:c.history, lines:dialogue,
      });
      const reply=await this.port.dispatch({kind:'llm.complete',correlation_id:`village-${++this.sequence}`,
        payload:{purpose:'village-conversation',prompt,schema:replySchema}}, {signal:controller.signal});
      if(!current())return;
      const key=reply.payload?.reply?.line;
      if(!Object.hasOwn(dialogue,key??'') || c.history.at(-1)?.line===key) {this.finish();return;}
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
  finish() { this.conversation=null; this.nextMeeting=this.now()+this.cooldownMs; }
}
