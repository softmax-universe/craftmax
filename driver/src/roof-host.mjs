// @ts-check
// Trusted, bounded roof product controller. No caller-supplied sends or receipts.
import {randomUUID} from 'node:crypto';
import {runJob,roofPatches,cells} from './job-paths.mjs';
import {executeOptional} from './optional-acts.mjs';
const key=p=>`${p.x},${p.y},${p.z}`;
export class RoofHost {
 #body; #context; #deliver; #custody; #closed=false; #started=false; #mode;
 constructor({body,context,deliver,mode='required'}) {
  if(!['required','optional'].includes(mode))throw Error('invalid roof mode');
  const c=context(body);
  if(!c?.custody||c.villager)throw Error('missing roof authority');
  this.#body=body;this.#context=context;this.#deliver=deliver;this.#custody=c.custody;this.#mode=mode;
 }
 receive(message,custody){if(message.params?.body===this.#body&&(custody!==this.#custody||['body.gone','body.appeared'].includes(message.method)))this.close();}
 #current=()=>!this.#closed&&this.#context(this.#body)?.custody===this.#custody;
 async start() {
  if(this.#started||!this.#current())throw Error('roof controller unavailable');
  this.#started=true;
  const ops=this.#context(this.#body).ops;
  for(const op of ['mc.goto','mc.take','mc.place','mc.reply',...(this.#mode==='optional'?['mc.fill_area']:[])])
   if(!ops.includes(op))throw Error(`roof requires advertised ${op}`);
  const changed=[],outcomes=[];
  const act=async(op,args,options={})=>{
   if(!this.#current())throw Error('roof custody lost');
   const event=await this.#deliver({kind:op,body:this.#body,correlation_id:`roof-${randomUUID()}`,payload:args,deadline_s:options.deadline_s??60},this.#custody,this.#current);
   if(!this.#current()||event.kind!=='mc.result')throw Error('roof action superseded');
   const r=event.payload;outcomes.push({op,args:structuredClone(args),result:structuredClone(r)});
   if(r.status!=='done')throw Error(`roof ${op}: ${r.status}/${r.code}`);
   if(op==='mc.take'&&r.evidence.count!==args.count)throw Error('partial roof stock transfer');
   if(op==='mc.place') {
    const cs=r.evidence.changed;
    if(cs?.length!==1||key(cs[0].pos)!==key(args)||cs[0].from!=='minecraft:air'||cs[0].to!==args.block)throw Error('roof placement lacks committed cell');
    changed.push(...cs);
   }
   return r;
  };
  const start=performance.now();
  const done=await runJob('roof',this.#mode,async(op,args)=>{
   if(op!=='mc.fill_area')return act(op,args);
   const r=await executeOptional({act:async(kind,body,payload,options)=>({result:await act(kind,payload,options)})},
    {body:this.#body,capabilities:{ops}},op,args);
   changed.push(...r.evidence.changed);return r;
  });
  const planned=new Set(roofPatches().flatMap(cells).map(key));
  if(changed.length!==200||new Set(changed.map(c=>key(c.pos))).size!==200||changed.some(c=>!planned.has(key(c.pos))))throw Error('roof incomplete/duplicate cells');
  await act('mc.reply',{text:'Build complete: 200 / 200 cells verified.'});
  return {...done,wallMs:performance.now()-start,changed,outcomes,mode:this.#mode};
 }
 close(){this.#closed=true;}
}
