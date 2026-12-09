// Authored Pi RPC transport only; the unmodified Speaker owns all tool dispatch.
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { createInterface } from 'node:readline';
import { readFileSync, appendFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const here=fileURLToPath(import.meta.url);
if(process.argv[1]!==here){
  const spawn=childProcess.spawn;
  childProcess.spawn=(program,args,options)=>program==='bwrap'
    ?spawn(process.execPath,[here],{stdio:options.stdio,env:{PATH:process.env.PATH,PREEMPT_TAPE:process.env.PREEMPT_TAPE}})
    :spawn(program,args,options);
  syncBuiltinESMExports();
}else{
  const path=process.env.PREEMPT_TAPE, out=x=>console.log(JSON.stringify(x));
  let tape,pending=[],current,count=0;
  const settle=()=>{writeFileSync(path+'.done','');out({type:'message_end',message:{role:'assistant',stopReason:'stop'}});out({type:'agent_settled'});};
  const refuse=async()=>{
    pending=tape.refusal?[{name:'send_message',args:{content:tape.refusal}}]:[];
    await advance();
  };
  const advance=async()=>{
    if(!pending.length)return settle();
    current=pending.shift();
    if(current.wait_ms)await new Promise(r=>setTimeout(r,current.wait_ms));
    const id='preemption-'+ ++count;
    out({type:'extension_ui_request',id,title:'speaker_tool',placeholder:JSON.stringify({id,name:current.name,args:current.args})});
  };
  for await(const line of createInterface({input:process.stdin})){
    const frame=JSON.parse(line);
    if(frame.type==='prompt'){
      out({type:'response',id:frame.id,success:true});
      tape=JSON.parse(readFileSync(path,'utf8'));
      const context=JSON.parse(frame.message.slice(frame.message.indexOf('\n')+1));
      const user=context.messages.find(m=>m.role==='user');
      if(user?.content!==tape.request)throw Error('Unrecorded owner input');
      pending=structuredClone(tape.calls);await advance();
    }else if(frame.type==='extension_ui_response'){
      appendFileSync(path+'.results',JSON.stringify({name:current.name,reply:JSON.parse(frame.value)})+'\n');
      const reply=JSON.parse(frame.value);
      let result;try{result=JSON.parse(reply.result);}catch{result=reply.result;}
      if(reply.error || current.name.endsWith('_update') && result!=='Done'){await refuse();continue;}
      if(current.name==='aide_capabilities' && !JSON.stringify(result).includes('Owner control of running work'))throw Error('Missing app-owned guidance');
      if(current.name==='aide_act'){
        const receipt=result?.result?.result;
        const code=current.args.actuator==='mc_stop'?'stopped':'arrived';
        if(receipt?.source!=='adapter' || receipt.result?.status!=='done' || receipt.result.code!==code){await refuse();continue;}
        if(current.args.actuator==='mc_stop'){
          writeFileSync(path+'.stop','');
          const {existsSync}=await import('node:fs');
          while(!existsSync(path+'.continue'))await new Promise(r=>setTimeout(r,10));
        }
      }
      await advance();
    }else if(frame.type==='steer')throw Error('Unexpected fixture steering');
  }
}
