// Disposable acceptance process. The parent supplies recorded replies and wire delivery.
import {StorageSession} from '../memory/storage.js';
import {createModelPort,recordedBackend,recordingKey} from '../model-port/index.js';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
const request = action => new Promise(resolve=>{process.once('message',resolve);process.send({action});});
process.once('message',async input=>{
  let directory;
  try {
    directory=await mkdtemp(join(tmpdir(),'storage-recording-'));
    const port=createModelPort({backend:recordedBackend({directory})});
    const authored={dispatch:async action=>{
      const reply=action.payload.purpose==='storage-instruction'?input.reply:{plan:[]};
      await writeFile(join(directory,`${recordingKey(action.payload)}.json`),JSON.stringify({version:1,request:action.payload,reply}));
      return port.dispatch(action);
    }};
    const session=new StorageSession(input.root,input.event.body,input.owner,input.context);
    const outcome=await session.accept(input.event,authored);
    const state=await session.runtime.drain(async action=>action.kind==='llm.complete'
      ? {...await authored.dispatch(action),body:action.body} : request(action));
    process.send({outcome,core:state.core,places:state.places,pid:process.pid});
  } catch(error) {process.send({error:error.stack});process.exitCode=1;}
  finally {if(directory)await rm(directory,{recursive:true,force:true});process.disconnect();}
});
