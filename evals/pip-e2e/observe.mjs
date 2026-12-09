// Keep transport loss distinct from locally retired work and adapter receipts.
export function observeConnector(connector,add) {
  connector.on('transport-closed',s=>{if(!s.intentional)add('disconnect',{source:'adapter',...s});});
  connector.on('action-outcome',s=>{if(s.source==='local')add('action_disposition',s);});
  connector.on('notification',event=>{if(event.message.method==='mc.state')add('body_state',{params:event.message.params});});
}
