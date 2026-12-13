// Transport only. Voice runs in its own companion so provider I/O cannot stall
// guest Stop/Factory work. Provider keys are inherited by Rust, never sent in RPC.
import {fileURLToPath} from 'node:url';
import {CogletProcess} from './coglet-host.mjs';
import {boundedOperation} from './bounded-operation.mjs';
export function cogletVoice({env=process.env,bin=process.env.COGLET_BIN ?? fileURLToPath(new URL('../coglet-companion/target/release/craftmax-coglet-companion',import.meta.url)),createProcess=options=>new CogletProcess(options)}={}) {
  let process,closed=false;
  const request=(command)=>{
    if(closed)throw Error('Voice closed');
    if(!process || process.closed)process=createProcess({bin,env,args:['--voice'],timeoutMs:5000,maxPending:2,maxResponseBytes:65536});
    // Only a subsequent fresh request may replace a terminal child. Never
    // replay this request: inference may already have consumed it.
    return process.request(command);
  };
  return {
    realtimeSession:({context={},signal}={})=>boundedOperation(()=>request({op:'voice.realtime_session',context}),{timeoutMs:4500,signal}),
    cleanTranscript:({raw,context={},signal})=>{
      signal?.throwIfAborted();
      return boundedOperation(()=>request({op:'voice.clean_transcript',raw,context}),{timeoutMs:700,signal}).then(result=>{signal?.throwIfAborted();return result;});
    },
    close:()=>{closed=true;return process?.close();},
  };
}
