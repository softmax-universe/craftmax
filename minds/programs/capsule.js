import {randomUUID} from 'node:crypto';
import {initialMemory, step as programStep} from './index.js';
import {compileCapsule, identity, projectContext, projectReceipt, projectState, resolveCapsule} from './capsule-compile.js';

export {compileCapsule};

/** Authenticated host seam. The public draft is a detached, inert preview. */
export class CapsuleLearning {
  #enabled; #owner; #body; #machine; #draft; #confirmed; #closed=false;
  constructor({enabled=false,owner,body,context}) {
    const current=projectContext(context);
    if (!identity(owner)||!identity(body)||!current) throw new TypeError('invalid capsule binding or kit');
    this.#enabled=enabled===true;this.#owner=owner;this.#body=body;
    this.#machine=initialMemory(body,owner,current);
  }
  draft(trace,options) {
    if (!this.#enabled||this.#closed||this.#machine.job) throw new Error('capsule recording disabled or closed');
    const capsule=compileCapsule(trace,{...options,owner:this.#owner,body:this.#body,context:this.#machine.context});
    this.#draft={id:`capsule:${randomUUID()}`,capsule};this.#confirmed=null;
    return structuredClone(this.#draft);
  }
  confirm({owner,draftId}) {
    if (!this.#enabled||this.#closed||owner!==this.#owner||!this.#draft||draftId!==this.#draft.id) {
      throw new Error('explicit owner confirmation required');
    }
    this.#confirmed=draftId;
  }
  #checked(bindings,context) {
    if (!this.#enabled||this.#closed||!this.#draft||this.#confirmed!==this.#draft.id) throw new Error('unconfirmed capsule');
    const current=projectContext(context);
    const {program,plan}=resolveCapsule(this.#draft.capsule,bindings,current);
    return {program,plan,current};
  }
  save(bindings,context) {
    this.#checked(bindings,context);
    return structuredClone(this.#draft.capsule);
  }
  #send(kind,payload,correlation_id,plan) {
    const out=programStep({kind,body:this.#body,payload,correlation_id},this.#machine,plan);
    this.#machine=out.memory;
    return out.actions;
  }
  replay(bindings,context,id=this.#draft?.id) {
    const {program,plan,current}=this.#checked(bindings,context);
    if (!identity(id)) throw new TypeError('invalid capsule invocation ID');
    const actions=this.#send('program.context',current);
    actions.push(...this.#send('program.offer',{id,player:this.#owner,program},undefined,plan));
    return {actions};
  }
  accept(e,context) {
    if (e?.body!==this.#body) return {actions:[]};
    if (e.kind==='body.gone'||e.kind==='safety.kill'||(e.kind==='owner.stop'&&e.payload?.player===this.#owner)) {
      this.#closed=true;this.#draft=null;this.#confirmed=null;
      return {actions:this.#send(e.kind,{player:this.#owner})};
    }
    if (!['program.context','mc.state','mc.result','mc.stuck','llm.reply'].includes(e.kind)) return {actions:[]};
    const current=projectContext(context);
    const actions=this.#send('program.context',current??{});
    const correlation=e.correlation_id;
    if (e.kind==='mc.state' && current) actions.push(...this.#send(e.kind,projectState(e.payload)));
    if (typeof correlation!=='string') return {actions};
    if (['mc.result','mc.stuck'].includes(e.kind)
      && (correlation===this.#machine.stop||correlation===this.#machine.inFlight?.action.correlation_id
        ||(e.kind==='mc.result' && correlation===this.#machine.job?.stateQuery))) {
      actions.push(...this.#send(e.kind,e.kind==='mc.result'?projectReceipt(e.payload):{},correlation));
    }
    if (e.kind==='llm.reply' && correlation===this.#machine.job?.pending) {
      const r=e.payload?.reply;
      const valid=r && typeof r==='object' && !Array.isArray(r) && Object.keys(r).length===1
        && Object.hasOwn(r,'choice') && Number.isInteger(r.choice) && !e.payload.error;
      actions.push(...this.#send(e.kind,valid?{reply:{choice:r.choice}}:{},correlation));
    }
    return {actions};
  }
}
