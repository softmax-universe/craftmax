// Abort one fixture acquisition/setup step without abandoning a late resource.
// The caller closes already acquired resources and checks before starting work.
export async function fixtureStep(signal,pending,dispose=()=>{}){
 if(!signal)return await pending;
 let abort;
 const cancelled=new Promise((_,reject)=>{abort=()=>reject(signal.reason??Error('fixture aborted'));});
 const acquired=Promise.resolve(pending).then(value=>{
  if(signal.aborted){dispose(value);signal.throwIfAborted();}
  return value;
 });
 try{
  signal.addEventListener('abort',abort,{once:true});
  if(signal.aborted)abort();
  return await Promise.race([acquired,cancelled]);
 }finally{signal.removeEventListener('abort',abort);}
}
