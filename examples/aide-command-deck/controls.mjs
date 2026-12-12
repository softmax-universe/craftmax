// Trusted host-pinned controls. Admission is not world success; receipts stream separately.
import { randomUUID } from 'node:crypto';
import { actionOutcome, unsuccessful } from './outcome.mjs';
import { companionReplyGuide } from '../../connector/aide2.mjs';
import { freshOwnerCommand } from '../../connector/owner-grounding.mjs';

export function deckControls({sidecar,relay,connector,bridge,body:initialBody,owner,settings,getBody=()=>initialBody}) {
  const inventories=new Map(), warming=new Set();
  const inventoryQueries=new Map();
  let submissionGeneration=0;
  const bodyGenerations=new Map(), pendingSubmissions=new Set();
  const roster=()=>[...bridge.bodies.values()].filter(b=>connector.routes.has(b.body) && b.owner?.player===owner);
  const addressedBody=text=>{
    const matches=roster().filter(b=>{
      const name=typeof b.name==='string' ? b.name.replace(/^\[AI\]\s*/i,'').trim() : '';
      return name && text.toLocaleLowerCase().startsWith(name.toLocaleLowerCase()) && /^[\s,:!?.-]/u.test(text.slice(name.length));
    });
    if(matches.length>1)throw Error('Ambiguous helper name; select a helper explicitly');
    return matches[0]?.body ?? getBody();
  };
  bridge?.on?.('grounding-result',event=>{
    const body=event.body, r=event.result, result=r?.result, c=event.custody;
    if(!roster().some(b=>b.body===body) || !c || c.body!==body || c.owner!==owner || c.epoch!==bridge.epoch ||
        c.route!==connector.routes.get(body) || c.thread!==relay.thread || c.thread!==bridge.thread ||
        !bridge.ready || !relay.ready || bridge.bodies.get(body)?.owner?.player!==owner || !c.thread ||
        r?.source!=='adapter' || result?.status!=='done' || result.code!=='shown' ||
        typeof result.evidence?.shown!=='string')return;
    sidecar.shown({id:`shown:${r.id}`,thread:c.thread,role:'cogent',
      text:result.evidence.shown,source:'adapter',command_id:event.command_id,at:Date.now()});
  });
  const live = (body=getBody()) => {
    if(!bridge.ready || !connector.routes.has(body) || bridge.bodies.get(body)?.owner?.player !== owner) throw Error('Pinned helper/owner is not live');
  };
  const admit = (method,params,body=getBody()) => {
    live(body);if(!relay.ready)throw Error('CraftMax conversation not ready');
    const id = randomUUID();
    // Never wait for Speaker completion or hold a per-turn UI lock: mid-turn chat is steering.
    const pending=method==='chat.send' ? {body,thread:relay.thread,stopped:false} : null;
    if(pending)pendingSubmissions.add(pending);
    relay.request(method,params).then(result=>{
      // A scoped Stop during admission must also retire a late accepted turn.
      // Rejections leave the previously admitted sibling untouched.
      if(pending?.stopped && result?.accepted===true && relay.thread===pending.thread)
        admit('chat.cancel',{},body);
    }).catch(e=>sidecar.error({id,message:e.message}))
      .finally(()=>{if(pending)pendingSubmissions.delete(pending);});

    return {accepted:true,id,thread:relay.thread};
  };
  const projectState = () => {
    const body=getBody();let inventory=inventories.get(body);
    const current = bridge.states.get(body);
    if(!bridge.ready || !connector.routes.has(body) || bridge.bodies.get(body)?.owner?.player!==owner ||
        current?.data?.owner?.player!==owner) {inventories.delete(body);return null;}
    const route=connector.routes.get(body), epoch=bridge.epoch;
    if(inventory && (inventory.route !== route || inventory.epoch !== epoch)) inventory = undefined;
    if(current?.data?.inventory !== undefined && Number.isSafeInteger(current.seq) && (!inventory || current.seq > inventory.seq))
      inventory = {route,epoch,seq:current.seq,value:current.data.inventory};
    if(inventory)inventories.set(body,inventory);
    return inventory && current ? {...current,data:{...current.data,inventory:inventory.value}} : current ?? null;
  };
  connector?.on?.('notification',({message})=>{if(message.method==='mc.state' && message.params.body===getBody())projectState();});
  return {
    projectState,
    getSettings:()=>settings.get(),
    applySettings:value=>settings.apply(value),
    async chat(text,{source}={}) {
      const generation=submissionGeneration, body=addressedBody(text), bodyGeneration=bodyGenerations.get(body);
      live(body);
      const target=bridge.commandTarget?.(body) ?? bridge;
      const command=await freshOwnerCommand({connector,bridge:target,relay,body,owner,valid:()=>generation===submissionGeneration && bodyGenerations.get(body)===bodyGeneration});
      if(!command.current())throw Error('Owner context changed during command; not delivered');
      return command.send(context=>admit('chat.send',{text,context:{...context,
        reply_guidance:bridge.replyGuidance?.() ?? companionReplyGuide,...(source==='voice'?{source:'voice'}:{})}},body));
    },
    cancel:({body,fleet=false}={})=>{
      if(body!==undefined)live(body);
      const helpers=roster();
      const selected=getBody();
      const target=body ?? (fleet && !helpers.some(b=>b.body===selected) ? helpers[0]?.body : selected);
      // Grounding commits at send time. Only Speaker admission owns the shared turn.
      const command=sidecar.lastCommand;
      const active=command?.thread===relay.thread ? command?.context?.body : undefined;
      const pending=[...pendingSubmissions].filter(p=>p.thread===relay.thread &&
        (fleet || body===undefined || p.body===target));
      for(const p of pending)p.stopped=true;
      const admission=fleet || body===undefined || active===target || (!active && pending.length)
        ? admit('chat.cancel',{},target) : pending.length ? {accepted:true,pending:true} : {accepted:true,skipped:true};
      if(fleet || body===undefined)submissionGeneration++;
      else bodyGenerations.set(target,(bodyGenerations.get(target) ?? 0)+1);
      for(const b of fleet || body===undefined ? helpers : [{body:target}])bridge.cancelGrounding?.(b.body);
      return admission;
    },
    prewarm() {
      const body=getBody();live(body);
      if(warming.has(body))return {accepted:true,coalesced:true};
      // Read-only owner/gaze capture also prompts a fresh mc.state publication.
      // Do not wait for Paper, synthesize state, interrupt work or retry a miss.
      warming.add(body);
      Promise.resolve(connector.act('mc.query',body,{what:'owner'},{deadline_s:2}))
        .catch(e=>sidecar.error({message:e.message})).finally(()=>warming.delete(body));
      return {accepted:true};
    },
    history:async()=>{
      let after_seq=0,result,messages=[];
      for(let page=0;page<1000;page++) {
        result = await relay.request('chat.history',{after_seq,limit:200});
        if(!sidecar.acceptThread(result.thread))throw Error('Foreign history thread');
        const batch=result.messages ?? [];
        messages=[...messages,...batch].slice(-sidecar.limit);
        if(!result.more) {
          for(const message of messages)sidecar.notice({method:'chat.message',params:{thread:result.thread,message}});
          return {...result,messages};
        }
        const next=batch.at(-1)?.seq;
        if(!Number.isSafeInteger(next) || next<=after_seq)throw Error('History cursor did not advance');
        after_seq=next;
      }
      throw Error('History page limit exceeded');
    },
    action(op,args={},explicitBody) {
      // Only Stop may address a sibling; other reflexes remain target-locked.
      if(explicitBody!==undefined && (op!=='mc.stop' || typeof explicitBody!=='string'))throw Error('Invalid Stop target');
      const body=explicitBody ?? getBody();live(body);
      if(!['mc.follow','mc.goto','mc.stop','mc.query'].includes(op))throw Error('Unknown direct action');
      if(bridge.skillController?.active(body)) {
        if(op==='mc.stop')bridge.skillController.cancel(body);
        else if(op!=='mc.query')throw Error('Live skill trial owns this body; Stop before replacing it');
      }
      if(op!=='mc.stop' && bridge.builds?.active(body))throw Error('Build is active; Stop it before direct actions');
      if(op==='mc.follow' && args.player!==owner)throw Error('Follow is pinned to the owner');
      if(op==='mc.goto') {
        const pos = bridge.states.get(body)?.data?.owner?.pos;
        if(!pos || ['x','y','z'].some(k=>!Number.isFinite(pos[k]) || pos[k]!==args[k]))throw Error('Goto requires the observed owner XYZ');
      }
      const route = connector.routes.get(body), epoch = bridge.epoch, seq = bridge.states.get(body)?.seq ?? -1;
      const id = randomUUID(), started = performance.now(), query = op==='mc.query' && args.what==='inventory' ? (inventoryQueries.get(body)??0)+1 : null;
      if(query !== null)inventoryQueries.set(body,query);
      sidecar.emit('action.start',{id,op,body,args,wait_for:op==='mc.follow'?'started':'completed',direction:'-> Paper',status:'admitted'});
      let confirmation;
      const observed = new Promise(resolve=>{confirmation=resolve;});
      const terminal = op==='mc.stop' && bridge.builds ? bridge.builds.stop(body) : connector.act(op,body,args,{deadline_s:op==='mc.follow'?60:10,
        ...(op==='mc.stop'?{safetyStop:true}:{}),
        ...(op==='mc.follow'?{onStarted:confirmation}:{})});
      const report = (receipt,phase) => {
        if(op==='mc.query' && (!bridge.ready || bridge.epoch!==epoch || connector.routes.get(body)!==route ||
            bridge.bodies.get(body)?.owner?.player!==owner)) {
          receipt={error:{code:'not_found',message:'Pinned helper/owner is not live'}};
        }
        const outcome=actionOutcome(receipt);
        sidecar.emit('action.result',{id,op,body,receipt,phase,...outcome,latency_ms:performance.now()-started,direction:'<- Paper'});
        if(unsuccessful(outcome.status))sidecar.error({op,receipt});
        if(query !== null)projectState();
        const inventory=inventories.get(body);
        if(query !== null && query === inventoryQueries.get(body) && (inventory?.seq ?? -1) <= seq && receipt.source==='adapter' && receipt.result?.status==='done' &&
            bridge.ready && connector.routes.get(body) === route && bridge.epoch === epoch) {
          inventories.set(body,{route,epoch,seq,value:receipt.result.evidence.inventory ?? receipt.result.evidence});
          sidecar.emit('state.update',{state:projectState(),inventory_at:new Date().toISOString()});
        }
      };
      if(op==='mc.follow')Promise.race([observed,terminal]).then(receipt=>report(receipt,'started-or-terminal')).catch(e=>sidecar.error({id,message:e.message}));
      terminal.then(receipt=>report(receipt,'terminal')).catch(e=>report({error:{code:'transport_error',message:e.message}},'terminal'));
      return {accepted:true,id,wait_for:op==='mc.follow'?'started':'completed'};
    },
  };
}
