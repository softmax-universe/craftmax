import {position, validate, checkSignal, inventoryView} from './contract.mjs';
import {createHash} from 'node:crypto';
const identity = (prefix,id) => prefix+createHash('sha256').update(id).digest('hex').slice(0,8);
const key = p => { const q=position(p); return `${q.x},${q.y},${q.z}`; };
const copy = x => JSON.parse(JSON.stringify(x));

/** In-memory adapter fixture with a JSON boundary (no sockets, no Minecraft, no model).
 * Owner inputs are player simulation messages, not new helper wire operations.
 * Only helper actions/events below use interface.md's names. Not a conformance adapter.
 */
export class FakeAdapter {
  constructor({stackSizes={}}={}) { this.stackSizes=stackSizes; this.sessions=new Map(); this.events=[]; this.seq=0; this.actions=0; }
  addOwner(id, {dataClass='adult', inventory={stick:1,dirt:64}, blocks={'0,76,0':'stone'}, position:p={x:0,y:77,z:0}, helperName='Pip'} = {}) {
    if (this.sessions.has(id)) throw new Error('duplicate owner');
    this.sessions.set(id, {id,dataClass,helperName,online:false,position:position(p),lookAt:null,region:null,
      inventory:{...inventory},blocks:{...blocks},containers:{},whispers:[],menus:[],helper:identity('h_',id),player:identity('p_',id)});
  }
  state(id) { const s=this.sessions.get(id); if (!s) throw new Error('unknown owner'); return s; }
  emit(op, owner, data) {
    const s=this.state(owner);
    // This synthetic fixture has no eye-ray/world geometry; never invent a hit.
    if (op==='mc.heard' || op==='mc.clicked') data={...data,owner_pos:s.position,looking_at:null};
    const event=copy({jsonrpc:'2.0',method:op,params:{seq:++this.seq,at:this.seq,body:s.helper,data}});
    this.events.push(event); if (this.events.length>1000) this.events.shift(); return event;
  }
  // Serializing both directions prevents accidental object sharing from making tests pass.
  async input(frame) {
    const {owner,verb,args}=JSON.parse(frame), s=this.state(owner);
    validate(verb,args);
    if (!s.online && !['logOn','logOff'].includes(verb)) throw new Error('owner offline');
    switch (verb) {
      case 'logOn': s.online=true; break;
      case 'logOff': s.online=false; break;
      case 'say':
        if(args.text.startsWith(`${s.helperName},`))this.emit('mc.heard',owner,{player:s.player,text:args.text,data_class:s.dataClass}); break;
      case 'whisper': {
        if(args.to===s.helperName) { this.emit('mc.heard',owner,{player:s.player,text:args.text,data_class:s.dataClass}); break; }
        const recipient=this.sessions.get(args.to);
        if (!recipient?.online) throw new Error('whisper recipient offline');
        recipient.whispers.push({from:owner,text:args.text});
        if(recipient.whispers.length>1000)recipient.whispers.shift(); break;
      }
      case 'lookAt': s.lookAt=position(args); break;
      case 'walkTo': s.position=position(args); break;
      case 'markRegion':
        if (!(s.inventory.stick>0)) throw new Error('markRegion requires a stick');
        for (const p of [args.from,args.to]) {
          if (!s.blocks[key(p)] || s.blocks[key(p)]==='air') throw new Error('region corner must be a visible solid block');
          if (Math.hypot(p.x-s.position.x,p.y-s.position.y,p.z-s.position.z)>5) throw new Error('region corner out of reach');
        }
        s.region={from:position(args.from),to:position(args.to)}; break;
      case 'stock': {
        if (s.blocks[key(args.at)]!=='chest') throw new Error('not a container');
        if (Math.hypot(args.at.x-s.position.x,args.at.y-s.position.y,args.at.z-s.position.z)>5) throw new Error('container out of reach');
        if ((s.inventory[args.item]??0)<args.count) throw new Error('insufficient inventory');
        const chest=s.containers[key(args.at)]??{};
        // A single chest: 27 slots, item stack limits supplied by the fixture registry.
        const limit=item=>this.stackSizes[item]??64;
        const existingSlots=Object.entries(chest).reduce((n,[item,count])=>n+Math.ceil(count/limit(item)),0);
        const current=chest[args.item]??0;
        const slots=existingSlots-Math.ceil(current/limit(args.item))+Math.ceil((current+args.count)/limit(args.item));
        if(slots>27)throw new Error('container full');
        s.inventory[args.item]-=args.count;
        chest[args.item]=current+args.count; s.containers[key(args.at)]=chest; break;
      }
      case 'clickHelper':
        if (args.helper!==s.helper) throw new Error('not owner helper');
        this.emit('mc.clicked',owner,{player:s.player,data_class:s.dataClass}); break;
      case 'chooseMenu': {
        const menu=s.menus[0];
        if (!menu || !menu.jobs.includes(args.job)) throw new Error('menu/job unavailable');
        this.emit('menu.chosen',owner,{player:s.player,job:args.job,parameters:args.parameters??{}});
        s.menus=[]; break;
      }
    }
    return JSON.stringify({ok:true});
  }
  // Scripted helper-side responses: use interface actions, never silently execute a mind.
  act(owner,op,args={}) {
    const s=this.state(owner); this.actions++;
    switch(op) {
      case 'mc.reply':
        if (!s.online) return copy({status:'rejected',code:'owner_offline'});
        s.whispers.push({from:s.helper,text:args.text}); if(s.whispers.length>1000)s.whispers.shift(); break;
      case 'menu.open':
        if (!Array.isArray(args.jobs)) throw new Error('jobs required');
        s.menus=[{jobs:[...args.jobs]}]; break;
      case 'mc.query':
        if (args.what!=='inventory') throw new Error('fake only implements inventory query');
        return copy({status:'done',evidence:{inventory:s.inventory}});
      default: throw new Error(`unsupported fake action: ${op}`);
    }
    return copy({status:'done'});
  }
  observe(id, {blocks=[]}={}) {
    const s=this.state(id);
    return copy({online:s.online,position:s.online?s.position:null,region:s.region,
      inventory:s.online?inventoryView(Object.entries(s.inventory).map(([name,count])=>({name,count}))):[],
      whispers:s.whispers,menus:s.menus,
      blocks:Object.fromEntries(blocks.map(p=>[key(p),s.online?(s.blocks[key(p)]??'air'):null]))});
  }
}
export class FakeOwner {
  constructor(adapter,id,fixtures={}) { this.adapter=adapter; this.id=id; adapter.addOwner(id,fixtures); }
  observe(request) { return this.adapter.observe(this.id,request); }
}
for (const verb of ['say','whisper','lookAt','walkTo','markRegion','stock','logOff','logOn','clickHelper','chooseMenu']) {
  FakeOwner.prototype[verb]=async function(args={}, {signal}={}) {
    checkSignal(signal); validate(verb,args);
    return JSON.parse(await this.adapter.input(JSON.stringify({owner:this.id,verb,args})));
  };
}
