const ORDER=['adapter','runtime','deck','minecraft'];
const VIA={
  adapter:'supported-runtime',runtime:'supported-runtime',
  deck:'flightdeck-run',minecraft:'installed-launcher',
};

export function launchPlan({wanted,components={}}={}) {
  if(wanted?.persistent && wanted?.demo) {
    return {ok:false,code:'refuse_disposable_demo',launch:[],kill:[],ptt:'leave'};
  }
  const launch=[],kill=[];
  for(const component of ORDER) {
    const current=components[component]??{classification:'absent'};
    if(current.classification==='unknown' || current.classification==='incompatible') {
      return {ok:false,code:current.classification,launch:[],kill:[],ptt:'leave',
        detail:`${component} is ${current.classification}; refusing to kill or replace it.`};
    }
    if(current.classification==='match')launch.push({component,action:'reconnect',via:null,pid:current.pid});
    else launch.push({component,action:'start',via:VIA[component]});
  }
  return {ok:true,launch,kill,ptt:'leave'};
}

export function shutdownPlan({owned=[],external=[]}={}) {
  return {
    stop:owned.filter(item=>item.identityMatch).map(item=>({id:item.id,pid:item.pid,save:'owned-services'})),
    kill:[],
    resetWorld:false,
    leave:external.map(item=>item.id),
  };
}
