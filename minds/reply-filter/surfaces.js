// Host-side projection of player-visible fields; no provider or world-derived vocabulary.
import {rules,policyMode} from './index.js';
import {isVillageLine} from '../village-director/dialogue.js';
const ownKeys=(value,keys)=>value && typeof value==='object' && !Array.isArray(value)
  && Object.keys(value).length===keys.length && keys.every(k=>Object.hasOwn(value,k));
const shortId=v=>typeof v==='string' && v.length>0 && v.length<=128;
const suppress=rule=>({action:null,checks:[{text:null,decision:'suppress',rule}]});

/** Caller has already copied a and authenticated c. check() is the SAME pure
 * filterLine plus owner custody used for replies. Menus never substitute labels.
 * Transport schema validation remains required for non-visible job params/icons.
 */
export function projectText(a,c,check,purpose) {
  if(purpose==='invalid')return suppress('context');
  // Product hosts project authenticated per-body capabilities here, not a
  // caller-selected action permission. Older explicitly trusted hosts may omit it.
  if(c.ops!==undefined && (!Array.isArray(c.ops) || !c.ops.includes(a.kind)))return suppress('context');
  if(a.kind==='mc.reply') {
    if(!['answer','template'].includes(purpose))return suppress('context');
    const checked=check(a.payload?.text,c.policy,purpose);
    return {action:checked.text===null?null:{kind:a.kind,body:a.body,correlation_id:a.correlation_id,payload:{text:checked.text}},checks:[checked]};
  }
  if(a.kind==='villager.say') {
    const p=a.payload;
    if(!ownKeys(p,['villager','player','click','text']) || p.villager!==a.body
      || p.player!==c.owner || !shortId(p.click) || c.click!==p.click
      || c.villager!==a.body)return suppress('context');
    if(purpose==='village' && !isVillageLine(p.text))return suppress('game-only');
    const checked=check(p.text,c.policy,['pack','village'].includes(purpose)?purpose:'villager');
    return {action:checked.text===null?null:{kind:a.kind,body:a.body,correlation_id:a.correlation_id,
      payload:{villager:p.villager,player:p.player,click:p.click,text:checked.text}},checks:[checked]};
  }
  if(a.kind==='villager.say_local') {
    if(purpose!=='village' || c.policy?.data_class!=='minor' || c.villager!==a.body
      || !ownKeys(a.payload,['text']) || !isVillageLine(a.payload.text))return suppress('context');
    const checked=check(a.payload.text,c.policy,'village');
    return {action:checked.text===null?null:{...a,payload:{text:checked.text}},checks:[checked]};
  }
  if(a.kind==='menu.open') {
    const p=a.payload;
    if(!ownKeys(p,['title','items']) || !Array.isArray(p.items) || p.items.length>26)return suppress('shape');
    const checks=[check(p.title,c.policy,'menu-title')],slots=new Set(),items=[];
    for(const item of p.items) {
      if(!ownKeys(item,['slot','icon','label','job','params']) || !Number.isInteger(item.slot)
        || item.slot<0 || item.slot>25 || slots.has(item.slot))return suppress('shape');
      slots.add(item.slot);
      const checked=check(item.label,c.policy,'menu-label');checks.push(checked);
      if(checked.text===null)return {action:null,checks};
      // Strict labels must mean the selected job. Adult mode opts into custom
      // prose, not new job authority; retain known jobs and unchanged params.
      if(!Object.hasOwn(rules.surfaces.menuLabels,item.job)
        || (policyMode(c.policy)!=='blocklist-moderation'
          && ![rules.surfaces.menuLabels[item.job]].flat().includes(item.label)))return suppress('game-only');
      items.push({...item,label:checked.text});
    }
    return {action:checks.some(v=>v.text===null)?null:{kind:a.kind,body:a.body,correlation_id:a.correlation_id,
      payload:{title:checks[0].text,items}},checks};
  }
  throw TypeError('unsupported text action');
}
