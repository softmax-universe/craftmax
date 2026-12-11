// Attempt every independent cleanup even if an earlier operation never settles.
export async function cleanupStack(steps,{timeout=15000}={}) {
  const failures=[];
  for(const {name,run,deadline=timeout} of steps) {
    let timer;
    try {
      await Promise.race([Promise.resolve().then(run),new Promise((_,reject)=>{
        timer=setTimeout(()=>reject(Error(`${name} cleanup timed out after ${deadline}ms`)),deadline);
      })]);
    } catch(error) {failures.push(error);} finally {clearTimeout(timer);}
  }
  return failures;
}
