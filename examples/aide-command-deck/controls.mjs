// Trusted host-pinned controls. Admission is not world success; receipts stream separately.
import { randomUUID } from 'node:crypto';
import { failure } from './sidecar.mjs';
export function deckControls({sidecar,relay,connector,bridge,body,owner}) {
  const live = () => {
    if(!bridge.ready || !connector.routes.has(body) || bridge.bodies.get(body)?.owner?.player !== owner) throw Error('Pinned helper/owner is not live');
  };
  const admit = (method,params) => {
    live();if(!relay.ready)throw Error('CraftMax conversation not ready');
    const id = randomUUID();
    // Never wait for Speaker completion or hold a per-turn UI lock: mid-turn chat is steering.
    relay.request(method,params).catch(e=>sidecar.error({id,message:e.message}));
    return {accepted:true,id,thread:relay.thread};
  };
  return {
    chat:text=>admit('chat.send',{text,context:{body,owner}}),
    cancel:()=>admit('chat.cancel',{}),
    history:async()=>{
      const result = await relay.request('chat.history');
      if(!sidecar.acceptThread(result.thread))throw Error('Foreign history thread');
      for(const message of result.messages ?? [])sidecar.notice({method:'chat.message',params:{thread:result.thread,message}});
      return result;
    },
    action(op,args={}) {
      live();
      if(!['mc.follow','mc.goto','mc.stop','mc.query'].includes(op))throw Error('Unknown direct action');
      if(op==='mc.follow' && args.player!==owner)throw Error('Follow is pinned to the owner');
      if(op==='mc.goto') {
        const pos = bridge.states.get(body)?.data?.owner?.pos;
        if(!pos || ['x','y','z'].some(k=>!Number.isFinite(pos[k]) || pos[k]!==args[k]))throw Error('Goto requires the observed owner XYZ');
      }
      const id = randomUUID(), started = performance.now();
      sidecar.emit('action.start',{id,op,args,wait_for:op==='mc.follow'?'started':'completed',direction:'-> Paper',status:'admitted'});
      let confirmation;
      const observed = new Promise(resolve=>{confirmation=resolve;});
      const terminal = connector.act(op,body,args,{deadline_s:op==='mc.follow'?60:10,
        ...(op==='mc.follow'?{onStarted:confirmation}:{})});
      const report = (receipt,phase) => {
        const bad=failure(receipt);
        sidecar.emit('action.result',{id,op,receipt,phase,status:bad?'refused':'received',latency_ms:performance.now()-started,direction:'<- Paper'});
        if(bad)sidecar.error({op,receipt});
        if(op==='mc.query' && receipt.source==='adapter' && receipt.result?.status==='done') {
          sidecar.emit('state.update',{state:{...sidecar.view.state,data:{...sidecar.view.state?.data,inventory:receipt.result.evidence.inventory ?? receipt.result.evidence}},inventory_at:new Date().toISOString()});
        }
      };
      if(op==='mc.follow')Promise.race([observed,terminal]).then(receipt=>report(receipt,'started-or-terminal')).catch(e=>sidecar.error({id,message:e.message}));
      terminal.then(receipt=>report(receipt,'terminal')).catch(e=>sidecar.error({id,message:e.message}));
      return {accepted:true,id,wait_for:op==='mc.follow'?'started':'completed'};
    },
  };
}
