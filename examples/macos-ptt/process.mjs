// A failed spawn emits error/close but never exit. Register before either can fire.
export function childLifetime(child,{graceMs=1500}={}) {
  let ended=false,stopping;
  const closed=new Promise(resolve=>child.once('close',()=>{ended=true;resolve();}));
  return ()=>stopping??=(async()=>{
    if(ended)return;
    child.stdin?.end();
    child.kill('SIGTERM');
    let timer;
    try {
      await Promise.race([closed,new Promise(resolve=>{timer=setTimeout(resolve,graceMs);})]);
      if(ended)return;
      child.kill('SIGKILL');
      // Even inherited stdio handles must not hold companion shutdown forever.
      clearTimeout(timer);
      await Promise.race([closed,new Promise(resolve=>{timer=setTimeout(resolve,graceMs);})]);
    } finally {clearTimeout(timer);}
  })();
}
