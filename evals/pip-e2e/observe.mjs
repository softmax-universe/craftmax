// Keep transport loss distinct from locally retired work and adapter receipts.
export function observeWireLog(row,add) {
  const m=row.message;
  if(row.direction==='to_adapter' && m?.id!=null && m?.method?.startsWith('mc.'))
    add('action_request',{id:m.id,method:m.method,params:m.params});
  else if(row.direction==='to_runtime' && m?.id!=null && !m.method && (m.result || m.error))
    add('action_receipt',{id:m.id,source:'adapter',result:m.result,error:m.error});
}
export function observeConnector(connector,add) {
  connector.on('transport-closed',s=>{if(!s.intentional)add('disconnect',{source:'adapter',...s});});
  connector.on('action-outcome',s=>{if(s.source==='local')add('action_disposition',s);});
  connector.on('notification',event=>{if(event.message.method==='mc.state')add('body_state',{params:event.message.params});});
}
