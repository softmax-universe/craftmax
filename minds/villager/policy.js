// Host-side pack/schema preparation. No file I/O is performed by step().
import {readFileSync} from 'node:fs';
import Ajv from 'ajv/dist/2020.js';
import {directionText} from './validate-pack.mjs';

// Closed, reviewed occupation vocabulary, not a prose filter. Unknown pack
// metadata remains valid metadata but is never promoted into uncited speech.
const speechRoles=new Set(['baker','gardener','carpenter']);

export function replySchema() {
  const defs=JSON.parse(readFileSync(new URL('./schema/defs.json',import.meta.url)));
  const inline=x=>Array.isArray(x)?x.map(inline):x&&typeof x==='object'
    ?x.$ref?inline(defs.$defs[x.$ref.split('/').at(-1)])
      :Object.fromEntries(Object.entries(x).filter(([k])=>k!=='$id').map(([k,v])=>[k,inline(v)])):x;
  return inline(JSON.parse(readFileSync(new URL('./schema/reply.json',import.meta.url))));
}

// pack MUST be produced by validatePack. Copy all admitted data so subsequent
// operator edits cannot mutate a running mind or its cache. Reload = new mind.
export function preparePolicy(pack,{minor,adult}) {
  for(const n of [minor,adult]) if(!Number.isSafeInteger(n)||n<1||n>512) throw new TypeError('explicit class budgets (1..512) required');
  const schema=replySchema(),validate=new Ajv({strict:true,addUsedSchema:false}).compile(schema);
  const villagers={};
  for(const [id,v] of pack.villagers) {
    const line=l=>l.fact_ids.length?{kind:'grounded',text:l.text,fact_ids:[...l.fact_ids]}
      :{kind:'small_talk',text:l.text,role:v.role,fact_ids:[]};
    const states={};
    for(const q of pack.quests.quests.filter(q=>q.giver===id)) for(const s of q.states) states[s.id]=line(s.hint);
    const roleLine=speechRoles.has(v.role)?{kind:'small_talk',text:`I am the ${v.role}.`,role:v.role,fact_ids:[]}:null;
    villagers[id]={role:v.role,roleLine,script:line(v.scripted_line),states};
  }
  // The pack validator proves bearings; only canonical text may use them.
  const directions=Object.fromEntries([...pack.directions].map(([id,d])=>[id,directionText(d,pack.places)]));
  const snapshot=structuredClone({villagers,directions,budgets:{minor,adult},schema});
  const canonical=x=>JSON.stringify(Object.fromEntries(Object.keys(x).sort().map(k=>[k,k==='fact_ids'?[...x[k]].sort():x[k]])));
  return {
    ...structuredClone(snapshot),
    accept(villager,state,dataClass,reply) {
      if(!validate(reply)||reply.villager_id!==villager) return false;
      const v=Object.hasOwn(snapshot.villagers,villager)?snapshot.villagers[villager]:undefined,hint=typeof state==='string'&&v&&Object.hasOwn(v.states,state)?v.states[state]:undefined;
      if(!v||!Object.hasOwn(snapshot.budgets,dataClass)) return false;
      const allowed=[hint??v.script];
      // Optional second line is the same villager's approved role, not chat.
      if(v.roleLine&&(hint||v.script.kind==='grounded')) allowed.push(v.roleLine);
      // Primary content is mandatory even without a recognized quest state.
      if(!reply.lines.some(l=>canonical(l)===canonical(hint??v.script))) return false;
      if(new Set(reply.lines.map(l=>l.text)).size!==reply.lines.length) return false;
      return reply.lines.every(l=>{
        if(/[\r\n\v\f\u0085\u2028\u2029?？]/u.test(l.text)||[...l.text].length>snapshot.budgets[dataClass]) return false;
        if(!allowed.some(a=>canonical(l)===canonical(a))) return false;
        if(l.kind==='small_talk'&&(!v.roleLine||canonical(l)!==canonical(v.roleLine))) return false;
        return l.fact_ids.every(id=>!Object.hasOwn(snapshot.directions,id)||snapshot.directions[id]===l.text);
      });
    }
  };
}
