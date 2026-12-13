// @ts-check
// Trusted product host state. No action/tool/config payload supplies authority.
import {homedir} from 'node:os';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {validateMessage} from './schema.mjs';

// Independent of endpoint/connection/helper: all processes under this host
// account share the same owner ledger, including after restart.
export const ownerTextRoot = () => path.join(homedir(), '.craftmax-text-safety');

export class TextAuthority {
  #connector;
  #onObservation;
  #session=randomUUID();
  #epochs=new Map();
  #generations=new Map();
  #bodies=new Map();
  #clicks=new Map();
  #spentClicks=new Set();
  #seen=new WeakSet();
  #seq=-1;
  #invalid=false;
  /** @param {(message: any, custody: string) => void} onObservation */
  constructor(connector,onObservation=()=>{}) {
    this.#connector=connector;this.#onObservation=onObservation;
  }
  #bump(body) {this.#epochs.set(body,(this.#epochs.get(body)??0)+1);}
  custody(body) {return `${this.#session}:${this.#epochs.get(body)??0}`;}
  // Must run synchronously BEFORE next() removes/resolves a notification. The
  // same routine catches up inbox events at final admission, exactly once.
  observe(message) {
    if(!message || typeof message!=='object' || this.#seen.has(message))return;
    this.#seen.add(message);
    if(!validateMessage('to_runtime',message).ok) {this.#invalid=true;return;}
    const {method,params:p}=message;
    if(!method)return;
    if(p.seq<=this.#seq) {this.#invalid=true;return;}
    this.#seq=p.seq;
    if(method==='villager.clicked' && p.body!==p.data.villager) {this.#invalid=true;return;}
    if(method==='body.appeared') {
      this.#generations.set(p.body,(this.#generations.get(p.body)??0)+1);
      const previous=this.#bodies.get(p.body);
      if(previous && (previous.owner.player!==p.data.owner.player || previous.owner.data_class!==p.data.owner.data_class))
        this.#revokeClicks(previous.owner.player);
      this.#ownerObservation(p.data.owner.player,p.data.owner.online,p.data.owner.data_class);
      this.#bodies.set(p.body,structuredClone(p.data));
      this.#clicks.delete(p.body);this.#bump(p.body);
    } else if(method==='body.gone' || method==='body.departed') {
      this.#bodies.delete(p.body);this.#clicks.delete(p.body);this.#bump(p.body);
    } else if(method==='mc.state') {
      const b=this.#bodies.get(p.body);
      if(b){b.pos=structuredClone(p.data.pos);b.away_work=p.data.owner.away_work==='on'?'on':'off';this.#ownerObservation(b.owner.player,p.data.owner.online);}
    } else if(method==='mc.heard') {
      const b=this.#bodies.get(p.body);
      if(b?.owner.player===p.data.player)this.#ownerObservation(p.data.player,undefined,p.data.data_class);
    } else if(method==='villager.clicked' && p.body===p.data.villager) {
      // A click is also an authenticated observation of this player's class.
      // Revoke conflicting prior clicks/helper epochs BEFORE installing its
      // new window; class ABA must not revive older evidence.
      this.#ownerObservation(p.data.player,undefined,p.data.data_class);
      this.#bump(p.body);
      if(this.#spentClicks.has(p.data.click))this.#clicks.delete(p.body);
      else {
        // Conservative LOCAL speech deadline, NOT a server lease. Adapter alone
        // knows silent server revocations and retains final authorization.
        const age=Date.now()-p.at;
        this.#clicks.set(p.body,{...structuredClone(p.data),
          until:performance.now()+Math.max(0,2500-Math.max(0,age)),valid:age>=-1000});
      }
    }
    this.#onObservation(structuredClone(message),this.custody(p.body));
  }
  #revokeClicks(player) {
    for(const [body,c] of this.#clicks)if(c.player===player) {this.#clicks.delete(body);this.#bump(body);}
  }
  #ownerObservation(player,online,dataClass) {
    if(online===false)this.#revokeClicks(player);
    for(const c of this.#clicks.values())if(c.player===player && dataClass!==undefined && c.data_class!==dataClass) {
      this.#revokeClicks(player);break;
    }
    for(const [body,b] of this.#bodies)if(b.owner.player===player) {
      if(dataClass!==undefined&&dataClass!==b.owner.data_class)b.away_epoch=(b.away_epoch??0)+1;
      if((online!==undefined && online!==b.owner.online) || (dataClass!==undefined && dataClass!==b.owner.data_class))this.#bump(body);
      if(online!==undefined)b.owner.online=online;
      if(dataClass!==undefined)b.owner.data_class=dataClass;
    }
  }
  consumeClick(body,click) {
    if(this.#clicks.get(body)?.click===click) {
      // Bounded fail-closed session, never evict replay fences to admit work.
      if(this.#spentClicks.size>=65536)this.#invalid=true;
      this.#spentClicks.add(click);this.#clicks.delete(body);this.#bump(body);
    }
  }
  // Stop-only physical authority survives owner offline/class changes, never
  // body replacement. It grants neither speech nor ordinary movement.
  physical(body) {
    const c=this.#connector;
    for(const m of c.inbox)if(m.method)this.observe(m);
    if(this.#invalid || !c.hello || c.closed || c.closing || c.violations.length)return null;
    const b=this.#bodies.get(body);
    return b?{generation:`${this.#session}:${this.#generations.get(body)}`,
      ops:[...b.capabilities.ops]}:null;
  }
  // Existing speech custody still revokes at logout. Separate route binding for
  // an already-admitted away build; class ABA and replacement revoke it forever.
  awayContext(body) {
    const c=this.#connector;
    for(const m of c.inbox)if(m.method)this.observe(m);
    if(this.#invalid||!c.hello||c.closed||c.closing||c.violations.length)return null;
    const b=this.#bodies.get(body);if(!b||b.kind==='villager')return null;
    return {owner:b.owner.player,data_class:b.owner.data_class,online:b.owner.online,
      away_work:b.away_work==='on'?'on':'off',
      custody:`${this.#session}:away:${this.#generations.get(body)}:${b.away_epoch??0}`,
      ops:[...b.capabilities.ops]};
  }
  context(body) {
    const c=this.#connector;
    for(const m of c.inbox)if(m.method)this.observe(m);
    if(this.#invalid || !c.hello || c.closed || c.closing || c.violations.length)return null;
    const custody=this.custody(body),click=this.#clicks.get(body);
    if(click) {
      if(!click.valid || performance.now()>=click.until)return null;
      return {owner:click.player,available:true,custody,villager:body,click:click.click,ops:['villager.say'],
        policy:{data_class:click.data_class,mode:'strict-allowlist',owner_online:true,reply_allowed:true}};
    }
    const b=this.#bodies.get(body);
    if(!b || b.owner.online!==true)return null;
    return {owner:b.owner.player,name:b.name,available:true,custody,ops:[...b.capabilities.ops],
      capabilities:structuredClone(b.capabilities),pos:b.pos?structuredClone(b.pos):null,
      deadline_s_max:c.hello.limits?.deadline_s_max,
      policy:{data_class:b.owner.data_class,mode:'strict-allowlist',owner_online:true,reply_chars:structuredClone(c.hello.limits?.reply_chars),
        reply_allowed:b.capabilities.ops.includes('mc.reply') || b.capabilities.ops.includes('menu.open')}};
  }
}