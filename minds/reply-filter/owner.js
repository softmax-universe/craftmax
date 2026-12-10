// Host I/O boundary, never import into the pure reducers. No provider/model.
import * as fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {filterLine,rules} from './index.js';
import {projectText} from './surfaces.js';
import {claimHostText} from './provenance.js';
import codes from '../../spec/v0.1/codes.json' with {type:'json'};

const hash=text=>createHash('sha256').update(text.normalize('NFKC').toLocaleLowerCase('en-US')).digest('hex');
const identity=owner=>createHash('sha256').update(owner).digest('hex');
const sync=dir=>{const fd=fs.openSync(dir,'r');try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}};
function directory(dir) {
  const s=fs.lstatSync(dir);
  if(!s.isDirectory()||s.isSymbolicLink()||(s.mode&0o077)!==0)throw Error('unsafe reply ledger directory');
}
function exists(file) {
  try {
    const s=fs.lstatSync(file);
    if(!s.isFile()||s.isSymbolicLink()||s.size!==0)throw Error('invalid reply ledger record');
    return true;
  } catch(e) {if(e.code==='ENOENT')return false;throw e;}
}
function create(file,dir) {
  let fd;
  try{fd=fs.openSync(file,'wx',0o600);}catch(e){if(e.code!=='EEXIST')throw e;}
  if(fd===undefined) {exists(file);sync(dir);return false;}
  try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
  sync(dir);return true;
}

/** Owner-wide durable safety state + serialized mc.reply dispatch seam.
 * root is a private, host-owned local directory; all helpers for an owner MUST
 * share it. Context/receipt authentication is the caller's responsibility.
 * Empty hashed records contain no player text, owner IDs or prompts. Dropped
 * records are permanent. Pending records block uncertain sends after crashes.
 */
class DurableTextGate {
  #kinds;
  #root;
  constructor(root,owner,kinds) {
    this.#kinds=kinds;
    if(typeof owner!=='string'||!owner.length||Buffer.byteLength(owner)>512)throw TypeError('invalid reply owner');
    this.owner=owner;this.tail=Promise.resolve();this.counts={};
    root=path.resolve(root);this.#root=root;
    try{fs.mkdirSync(root,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}
    directory(root);sync(path.dirname(root));
    this.directory=path.join(root,`owner-${identity(owner)}`);
    try{fs.mkdirSync(this.directory,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}
    directory(this.directory);sync(root);
    for(const name of fs.readdirSync(this.directory)) {
      if(!/^[dp]-[a-f0-9]{64}$/.test(name))throw Error('invalid reply ledger entry');
      exists(path.join(this.directory,name));
    }
  }
  #file(kind,text) {return path.join(this.directory,`${kind}-${hash(text)}`);}
  #blocked(text) {return exists(this.#file('d',text))||exists(this.#file('p',text));}
  filter(text,policy,purpose='answer') {
    directory(this.directory);
    const fallback=purpose==='villager'?rules.surfaces.villagerFallback:rules.fallback;
    const banned=[text,fallback].filter(v=>typeof v==='string'&&this.#blocked(v));
    const checked=filterLine(text,policy,banned,purpose);
    // Sanitization may produce a different ledger key than the proposal. Fence
    // the actual emitted line too, including across helper/process restarts.
    return checked.text!==null && this.#blocked(checked.text)
      ? {text:null,decision:'suppress',rule:'repeat'} : checked;
  }
  /** No automatic retry or fallback-followup. A failed/mismatched delivery stays
   * fenced. Valid drops are persisted BEFORE returning their receipt to the mind.
   * deliver receives a normalized action and returns its authenticated mc.result.
   */
  send(action,context,deliver,{purpose='answer'}={}) {
    // Snapshot before waiting: caller mutation cannot alter the eventual send.
    const a=structuredClone(action);
    const run=()=>this.#send(a,context,deliver,purpose);
    const result=this.tail.then(run);
    this.tail=result.catch(()=>{});return result;
  }
  #count(checked) {this.counts[checked.rule]=(this.counts[checked.rule]??0)+1;}
  async #send(a,context,deliver,purpose) {
    if(!this.#kinds.includes(a?.kind)||typeof a.body!=='string'||!a.body.length
      ||typeof a.correlation_id!=='string'||!a.correlation_id.length)throw TypeError('invalid text action');
    const c=context(a.body);
    const suppressed=rule=>{const out={text:null,decision:'suppress',rule,sent:false,receipt:null};this.#count(out);return out;};
    if(c?.owner!==this.owner||c?.available!==true||c.policy?.owner_online!==true||c.policy?.reply_allowed!==true)
      return suppressed('context');
    const provenance=claimHostText(this.#root,this.owner,a,c);
    const projected=projectText(a,c,(text,policy,p)=>{
      if(!['pack','village'].includes(p) || provenance!==p)return this.filter(text,policy,p);
      // Only a claimed, exact, one-use reviewed-pack grant reaches this branch.
      // Keep the existing class/length/diagnostic/repeat checks. The finite pack
      // vocabulary was independently checked, not approved by a prose regex.
      const checked=this.filter(text,policy,'villager');
      return checked.rule==='game-only'?{text,decision:'allow',rule:'allowed'}:checked;
    },provenance??purpose);
    if(!projected.action) {
      const failed=projected.checks.find(v=>v.text===null);
      return suppressed(failed.rule);
    }
    const checks=projected.checks;
    // De-duplicate equal fields and acquire in stable order. The whole display
    // is withheld on contention; release ONLY reservations this attempt owns.
    const texts=[...new Map(checks.map(v=>[hash(v.text),v.text])).values()].sort(),reserved=[];
    const release=()=>{for(const text of reserved)fs.unlinkSync(this.#file('p',text));sync(this.directory);};
    for(const text of texts) {
      if(!create(this.#file('p',text),this.directory)) {release();return suppressed('repeat');}
      reserved.push(text);
      if(exists(this.#file('d',text))) {release();return suppressed('repeat');}
    }
    for(const checked of checks)this.#count(checked);
    // No await between trusted context/projection/reservation and deliver. The
    // host deliver callback must not enqueue behind another unchecked admission.
    const receipt=await deliver(projected.action);
    // Trusted delivery writers may prove local refusal before send custody.
    // This is not an adapter receipt and must never settle an uncertain send.
    if(receipt?.kind==='text.not_sent'&&receipt.body===a.body&&receipt.correlation_id===a.correlation_id) {
      release();return suppressed('not-sent');
    }
    const doneCode=a.kind==='menu.open'?'menu_opened':'shown';
    if(receipt?.kind!=='mc.result'||receipt.body!==a.body||receipt.correlation_id!==a.correlation_id
      ||!Object.hasOwn(codes.status,receipt.payload?.status??'')
      ||!codes.status[receipt.payload.status].includes(receipt.payload.code)
      ||(receipt.payload.status==='done'&&receipt.payload.code!==doneCode))throw Error('invalid reply delivery receipt');
    // The menu result does not identify a rejected field. Ban every proposed
    // field conservatively; no guessing which title/label the moderator dropped.
    if(receipt.payload.code==='moderation_dropped')for(const text of texts)create(this.#file('d',text),this.directory);
    release();
    const checked=checks.find(v=>v.decision!=='allow')??checks[0];
    return {...checked,sent:true,receipt:structuredClone(receipt)};
  }
}

/** Backward-compatible mc.reply-only seam. */
export class OwnerReplyGate extends DurableTextGate {
  constructor(root,owner) {super(root,owner,['mc.reply']);}
}
/** Optional multi-surface host seam; NOT a universal Connector interceptor. */
export class OwnerTextGate extends DurableTextGate {
  constructor(root,owner) {super(root,owner,['mc.reply','menu.open','villager.say','villager.say_local']);}
}
