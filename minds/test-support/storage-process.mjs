import {fork} from 'node:child_process';
export function storageProcess(input,deliver) {
  return new Promise((resolve,reject)=>{
    const child=fork(new URL('./storage-child.mjs',import.meta.url),[],{stdio:['ignore','inherit','inherit','ipc']});
    let result, failure;
    const timer=setTimeout(()=>{failure=new Error('storage child timeout');child.kill('SIGKILL');},120000);
    child.on('error',reject);
    child.on('message',async msg=>{
      if(msg.action) {
        try {child.send(await deliver(msg.action));}
        catch(e){failure=e;child.kill('SIGKILL');}
      } else result=msg;
    });
    child.on('exit',code=>{clearTimeout(timer);if(failure||code!==0||result?.error) reject(failure??new Error(result?.error??`child exit ${code}`));else resolve(result);});
    child.send(input);
  });
}
