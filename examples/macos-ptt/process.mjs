// A failed spawn emits error/close but never exit. Register before either can fire.
export function childLifetime(child) {
  const closed=new Promise(resolve=>child.once('close',resolve));
  return async()=>{
    child.stdin?.end();
    child.kill('SIGTERM');
    await closed;
  };
}
