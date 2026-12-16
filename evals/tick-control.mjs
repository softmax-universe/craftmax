// Eval-only Paper tick control. The caller must own the disposable server.
export function tickOptions(args=[]) {
  const options={tickMode:'realtime',freezeDuringLlm:false},rest=[];
  for(let i=0;i<args.length;i++) {
    if(args[i]==='--tick-mode')options.tickMode=args[++i];
    else if(args[i]==='--freeze-during-llm')options.freezeDuringLlm=true;
    else rest.push(args[i]);
  }
  validateTickOptions(options);
  return {...options,args:rest};
}
export function validateTickOptions({tickMode='realtime',freezeDuringLlm=false}={}) {
  if(!['realtime','sprint','frozen-step'].includes(tickMode)||typeof freezeDuringLlm!=='boolean')throw new TypeError('invalid tick options');
}
export function createTickGate({tickMode='realtime',freezeDuringLlm=false,command,owned=false,stepTicks=20}={}) {
  validateTickOptions({tickMode,freezeDuringLlm});
  const active=tickMode!=='realtime'||freezeDuringLlm;
  if(active&&(!owned||typeof command!=='function'))throw new TypeError('tick control requires an owned disposable Paper command port');
  if(!Number.isSafeInteger(stepTicks)||stepTicks<1||stepTicks>1000)throw new TypeError('invalid stepTicks');
  let frozen=false,busy=false,closed=false,commands=Promise.resolve();
  const send=cmd=>{const pending=commands.then(()=>command(cmd));commands=pending.catch(()=>{});return pending;};
  const freeze=async value=>{if(active&&!closed&&frozen!==value){await send(`tick ${value?'freeze':'unfreeze'}`);frozen=value;}};
  const resume=async()=>{await freeze(false);if(!closed&&tickMode==='sprint')await send('tick sprint 1d');};
  const exclusive=async work=>{
    if(closed)throw new Error('tick gate closed');
    if(busy)throw new Error('overlapping tick-gated work');
    busy=true;try{return await work();}finally{busy=false;}
  };
  return {
    async start(){if(tickMode==='frozen-step')await freeze(true);else if(tickMode==='sprint')await resume();},
    async inference(call){return exclusive(async()=>{
      if(!freezeDuringLlm&&tickMode!=='frozen-step')return call();
      if(tickMode==='frozen-step')await send('tick step stop');
      await freeze(true);
      try{return await call();}finally{if(tickMode!=='frozen-step')await resume();}
    });},
    async action(call){return exclusive(async()=>{
      if(tickMode!=='frozen-step')return call();
      // Admit the action while frozen, then grant exactly one bounded tick budget.
      // Never unfreeze across an asynchronous receipt wait.
      await freeze(true);
      const pending=Promise.resolve().then(call);
      // Attach rejection handling before the command await can yield.
      pending.catch(()=>{});
      try{await send(`tick step ${stepTicks}`);return await pending;}
      finally{await send('tick step stop');}
    });},
    async close(){closed=true;if(active){try{if(tickMode==='frozen-step')await send('tick step stop');await send('tick sprint stop');}finally{try{await send('tick unfreeze');}finally{await send('tick rate 20');frozen=false;}}}}
  };
}
