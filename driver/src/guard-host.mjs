// @ts-check
// Passive product observer, not a threat model, attack action or chat command.
import {initialGuardMemory,guardStep,GUARD_REPORT} from '../../minds/core/guard.js';
import {filterLine} from '../../minds/reply-filter/index.js';
export class GuardMindHost {
  #body;#context;#deliver;#custody;#memory;#tail=Promise.resolve();#closed=false;#fault;#queued=0;#observe;
  constructor({body,context,deliver,claim,observeTransition}) {
    const c=context(body);if(!c?.custody||c.villager)throw Error('missing guard authority');
    this.#observe=observeTransition;this.#body=body;this.#context=context;this.#deliver=deliver;this.#custody=c.custody;
    this.#memory=initialGuardMemory({body,owner:c.owner,claim,capabilities:{ops:c.ops}});
  }
  receive(message,custody) {
    if(this.#closed||message.params?.body!==this.#body)return;
    if(custody!==this.#custody||['body.gone','body.appeared'].includes(message.method)){this.close();return;}
    if(message.method!=='mc.state')return;
    let out;
    try{out=this.#advance({kind:'mc.state',body:this.#body,seq:message.params.seq,payload:structuredClone(message.params.data)});}
    catch{return;} // retained by flush; never throw into Connector's receive matcher
    if(this.#closed)return;
    if(!out.actions.length)return;
    if(++this.#queued>128){this.close();return;}
    this.#tail=this.#tail.then(async()=>{
      for(const a of out.actions){
        const c=this.#context(this.#body);
        if(this.#closed||c?.custody!==this.#custody){this.close();return;}
        if(a.kind!=='mc.reply'||a.payload.text!==GUARD_REPORT||filterLine(GUARD_REPORT,{...c.policy,reply_chars:{minor:512,adult:512}},[],'template').decision!=='allow')throw Error('unreviewed guard action');
        const admit=()=>!this.#closed&&this.#context(this.#body)?.custody===this.#custody;
        const receipt=await this.#deliver(a,this.#custody,admit);
        if(admit()&&receipt)this.#advance({...receipt,body:this.#body});
      }
    }).catch(e=>{this.#fault=e;this.close();}).finally(()=>{this.#queued--;});
  }
  #advance(event){
    try{
      const before=this.#memory,out=guardStep(event,before);
      this.#observe?.(structuredClone(event),structuredClone(before),structuredClone(out));
      this.#memory=out.memory; // reserve visit before asynchronous delivery
      return out;
    }catch(error){this.#fault=error;this.close();throw error;}
  }
  async flush(){await this.#tail;if(this.#fault)throw this.#fault;return structuredClone(this.#memory);}
  close(){this.#closed=true;}
}
