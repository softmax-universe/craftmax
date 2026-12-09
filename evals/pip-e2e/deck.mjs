// Live AIDE 2 chat/HUD monitor; receipts still come from the exclusive Connector.
import { randomUUID } from 'node:crypto';
import { until } from './evidence.mjs';
export function commandDeck(bridge,{add,signal}) {
  const ws=bridge.ws;
  if(!ws||!bridge.ready)throw Error('AIDE bridge is not registered');
  const replies=new Map();
  let intentionalClose=false;
  ws.on('message',data=>{
    let m;try{m=JSON.parse(data);}catch{return;}
    if(m.method==='chat.state'&&m.params?.thread===bridge.thread)add('hud',{...m.params});
    if(m.method==='chat.message'&&m.params?.thread===bridge.thread)add('chat_message',{message:m.params.message});
    if(!m.method&&m.id)replies.set(m.id,m);
    if(m.method==='act')add('aide_action',{id:m.id,params:m.params});
  });
  ws.on('close',()=>{if(!intentionalClose)add('disconnect',{source:'aide'});});
  return {
    teardown:()=>{intentionalClose=bridge.ws===ws&&ws.readyState===1;},
    healthy:()=>bridge.ready&&bridge.ws===ws,
    async request(method,params){
      if(!['chat.send','chat.cancel'].includes(method))throw Error('Only chat submission/cancellation is allowed');
      if(!bridge.ready||bridge.ws!==ws)throw Error('AIDE binding lost; do not replay');
      const id=randomUUID();
      ws.send(JSON.stringify({jsonrpc:'2.0',id,method,params}));
      try {
        await until(()=>{
          if(bridge.ws!==ws||!bridge.ready)throw Error('AIDE binding lost; do not replay');
          return replies.has(id);
        },10000,signal);
        const reply=replies.get(id);
        if(reply.error)throw Error('AIDE request refused');
        return reply.result;
      } finally {replies.delete(id);}
    },
  };
}
