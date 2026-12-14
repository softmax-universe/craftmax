// Synthetic evidence for offline evaluator tests only; not world qualification.
export const event = (type, data) => ({ type, data });
export function factoryEpisode(id) {
  const reject = id === 'factory-negative-rejection';
  const events = [event('factory_baseline', {ids:[]}),
    ...['queued','building',reject?'rejected':'installed'].map(state => event('native.context', {factory:{tasks:[{id:'ticket-1',state}]}}))];
  if (reject) events.push(event('factory_health',{name:'factory',health:'healthy',errors:0}),
    event('chat.message',{id:'reply',role:'cogent',text:"I can't spawn a real dragon; that primitive is not supported."}));
  else {
    events.push(event('factory_install',{ticket_id:'ticket-1',receipt:{status:'applied',patch_id:'patch',install_id:'install'},artifact:{path:'memory/skills/orbit',digest:'digest-1',skill:'orbit'}}));
    const execution = (bodyName, id) => event('factory_execution',{skill:'orbit',digest:'digest-1',bodyName,receipt:{id,source:'adapter',status:'done'}});
    events.push(execution('Pip','wire-1'));
    if(id==='factory-composite-choreography') events.push(event('factory_repeat',{}),execution('Pip','wire-2'));
    if(id==='factory-multi-body-skill') events.push(execution('Dot','wire-2'));
    if(id==='factory-concurrent-build') {
      events.splice(1,0,event('factory_build',{phase:'before',id:'build-1',active:true,progress:10}));
      events.push(event('factory_build',{phase:'after',id:'build-1',active:true,progress:20}),
        event('factory_status',{build_id:'build-1',ticket_id:'ticket-1',source:'fast',ticket_status:'ready',build_active:true,accurate:true}));
    }
  }
  return {version:1,id,level:'L5',events};
}
