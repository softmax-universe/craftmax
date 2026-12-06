// Pure click reducer: all time and authenticated context come from its host.
// No clocks, model I/O, randomness, filesystem or conversation history here.
// Avoid legacy RegExp match statics: successful regex validation of a player
// would retain their identity in realm-global RegExp.input after handback.
const opaqueSuffix='0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_-';
const opaqueId=(value,prefix)=>typeof value==='string'&&value.startsWith(prefix)
  &&value.length>=3&&value.length<=72&&[...value.slice(2)].every(c=>opaqueSuffix.includes(c));

export function createVillagerMind(policy,{deadlineMs=2500,maxPending=128,maxCache=256}={}) {
  for(const n of [deadlineMs,maxPending,maxCache]) if(!Number.isSafeInteger(n)||n<1) throw new TypeError('positive integer limits required');
  // Private snapshot: policy fields and validation rules cannot be changed by events.
  const villagers=structuredClone(policy.villagers),schema=structuredClone(policy.schema),budgets=structuredClone(policy.budgets);
  const accept=policy.accept;
  const initialMemory=session=>({session,closed:false,lastSeq:-1,now:0,pending:[],cache:[]});
  function step(event,memory) {
    const m=structuredClone(memory),actions=[];
    const out=()=>({memory:m,actions});
    if(m.closed||!Number.isFinite(event.now)||event.now<m.now) return out();
    m.now=event.now;
    m.pending=m.pending.filter(p=>p.until>m.now);
    if(event.kind==='session.closed') {m.closed=true;m.pending=[];m.cache=[];return out();}
    if(event.kind==='clock') return out();
    const say=(p,reply)=>{
      actions.push({kind:'villager.say',correlation_id:`${p.id}:say`,body:p.body,
        payload:{villager:p.body,player:p.player,click:p.click,text:reply.lines.map(l=>l.text).join(' ')},
        until:p.until});
    };
    if(event.kind==='villager.clicked') {
      const p=event.payload;
      if(!p||!Number.isSafeInteger(event.seq)||event.seq<=m.lastSeq) return out();
      m.lastSeq=event.seq;
      if(!Object.hasOwn(villagers,p.villager)||!['minor','adult'].includes(p.data_class)
        ||!opaqueId(p.body,'h_')||!opaqueId(p.player,'p_')
        ||typeof p.click!=='string'||!p.click.length||[...p.click].length>128) return out();
      const state=typeof p.quest_state==='string'&&Object.hasOwn(villagers[p.villager].states,p.quest_state)?p.quest_state:null;
      const key=JSON.stringify([p.villager,state,p.data_class]);
      const pending={id:`${m.session}:${event.seq}`,body:p.body,player:p.player,click:p.click,
        villager:p.villager,dataClass:p.data_class,state,key,until:m.now+deadlineMs};
      const cached=m.cache.find(c=>c.key===key);
      if(cached) {
        const reply=cached.replies[cached.next%cached.replies.length];cached.next=(cached.next+1)%cached.replies.length;
        if(accept(p.villager,state,p.data_class,reply)) say(pending,reply);
        return out();
      }
      if(m.pending.length>=maxPending) return out(); // Leave the host server's fallback armed.
      m.pending.push(pending);
      // Never send player/click/body IDs, raw quest objects, chat or names to a model.
      const v=villagers[p.villager],hint=state!==null?v.states[state]:undefined;
      actions.push({kind:'llm.complete',correlation_id:pending.id,payload:{purpose:'villager-line',
        prompt:JSON.stringify({instruction:'Return one or two approved lines. Include the current hint when present. Do not ask questions.',
          villager:p.villager,quest_state:state,data_class:p.data_class,
          approved:[hint??v.script,...(v.roleLine&&(hint||v.script.kind==='grounded')?[v.roleLine]:[])]}),
        schema:structuredClone(schema)}});
    } else if(event.kind==='llm.reply') {
      const index=m.pending.findIndex(p=>p.id===event.correlation_id);
      if(index<0) return out();
      const [p]=m.pending.splice(index,1),reply=event.payload?.reply;
      if(event.payload?.error||!accept(p.villager,p.state,p.dataClass,reply)) return out();
      // The full combined wire text must fit the configured class budget too.
      const fits=r=>[...r.lines.map(l=>l.text).join(' ')].length<=budgets[p.dataClass];
      if(!fits(reply)) return out();
      const variants=[structuredClone(reply)];
      // A safe second variant omits optional role small-talk, never the quest hint.
      if(reply.lines.length===2) {
        const lines=reply.lines.filter(l=>l.kind==='grounded');
        const single={villager_id:p.villager,lines};
        if(accept(p.villager,p.state,p.dataClass,single)&&fits(single)) variants.push(single);
      }
      if(!m.cache.some(c=>c.key===p.key)) {
        if(m.cache.length>=maxCache) m.cache.shift();
        m.cache.push({key:p.key,replies:variants,next:variants.length>1?1:0});
      }
      say(p,reply);
    }
    return out();
  }
  return {initialMemory,step,deadlineMs};
}
