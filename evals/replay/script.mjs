// No reducer exists in these explicitly inventoried scripted probes. Preserve real collector output,
// never manufacture mind events/actions. Offline mode rechecks assertions only.
import {openSync,writeSync,fsyncSync,closeSync,readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {canonical,readSealedRows} from './mind.mjs';
import {capturePath} from './capture-path.mjs';
import {storyBinding} from './story-census.mjs';
import {loadCatalog} from '../stories/catalog.mjs';
import {observationMatches} from '../stories/execute.mjs';
import {observationPlan,checkObservation} from './observation-checks.mjs';
const observationSources=['../stories/product-observations.mjs','./observation-checks.mjs','./script.mjs','../stories/product-observations-contract.mjs','../../driver/src/agent-session.mjs'];
const sourceHash=()=>createHash('sha256').update(observationSources.map(p=>readFileSync(new URL(p,import.meta.url),'utf8')).join('\0')).digest('hex');
const product=story=>story.fixture==='paper-product-observations';
const quote=s=>"'"+s.replaceAll("'","'\\''")+"'";
const hash=value=>createHash('sha256').update(canonical(value)).digest('hex');
function fields(row,names) {
  if(!row||!isDeepStrictEqual(Object.keys(row).sort(),names.split(' ').sort()))throw Error('invalid script tape fields');
}
export class ScriptCapture {
  #fd; #story; #steps=0; #checkpoints=0; #digest=createHash('sha256'); #bytes=0; #info;
  constructor(path,story) {
    canonical(story);
    if(storyBinding(story).mode!=='script')throw Error('script capture requires a named no-mind story');
    this.#story=structuredClone(story);
    path=capturePath(path);
    this.#info={status:'incomplete',scope:'script-observations',mind:null,path,steps:0};
    this.#fd=openSync(path,'wx',0o600);
    try {this.#write({format:'craftmax-script-tape',version:product(story)?2:1,id:story.id,fixture:story.fixture,story_sha256:hash(story),...(product(story)?{mind:null,source_sha256:sourceHash()}: {})});}
    catch {this.invalidate();throw Error('script capture failed');}
  }
  #write(row,digest=true) {
    if(this.#fd===undefined)throw Error('script capture closed');
    const raw=Buffer.from(canonical(row)+'\n');
    if(raw.length>1024*1024||this.#bytes+raw.length>64*1024*1024)throw Error('script tape size limit');
    for(let offset=0;offset<raw.length;) {
      const n=writeSync(this.#fd,raw,offset,raw.length-offset);
      if(!n)throw Error('short script tape write');
      offset+=n;
    }
    fsyncSync(this.#fd);this.#bytes+=raw.length;
    if(digest)this.#digest.update(raw);
  }
  checkpoint(label,observed) {
    try {
      if(!product(this.#story)||label!==observationPlan(this.#story.id)[this.#checkpoints])throw Error('checkpoint order changed');
      canonical(observed);const snapshot=structuredClone(observed);
      let ok=true;try{checkObservation(this.#story.id,label,snapshot);}catch{ok=false;}
      this.#write({type:'checkpoint',seq:this.#checkpoints+1,label,observed:snapshot,ok});
      this.#checkpoints++;
    }catch{this.invalidate();throw Error('script capture failed; no further probes dispatched');}
  }
  observe(step,observed) {
    try {
      if(product(this.#story)&&this.#checkpoints!==observationPlan(this.#story.id).length)throw Error('missing checkpoints');
      if(!isDeepStrictEqual(step,this.#story.steps[this.#steps]))throw Error('script order changed');
      // Validate before cloning or checking assertions; no getters/toJSON run.
      canonical(observed);
      const snapshot=structuredClone(observed);
      this.#write({type:'observation',seq:this.#checkpoints+this.#steps+1,view:step.view,observed:snapshot,
        ok:observationMatches(this.#story,step,snapshot)});
      this.#steps++;
    } catch {this.invalidate();throw Error('script capture failed; no further probes dispatched');}
  }
  invalidate() {
    if(this.#fd!==undefined){closeSync(this.#fd);this.#fd=undefined;}
    this.#info.status='invalid';delete this.#info.command;
  }
  finish() {
    if(this.#fd===undefined)return;
    if(!this.#steps&&!this.#checkpoints){closeSync(this.#fd);this.#fd=undefined;return;}
    try {
      const sha256=this.#digest.digest('hex');
      this.#write({type:'end',steps:this.#steps+this.#checkpoints,sha256},false);
      closeSync(this.#fd);this.#fd=undefined;
      readScriptTape(this.#info.path,this.#story,{expectedSha256:sha256});
      this.#info.status='recorded';
      this.#info.command=[process.execPath,fileURLToPath(new URL('./run.mjs',import.meta.url)),
        'script',this.#info.path].map(quote).join(' ');
    } catch {this.invalidate();throw Error('script capture finalization failed');}
  }
  info(){return {...this.#info,steps:this.#steps+this.#checkpoints};}
}
export function readScriptTape(path,story,options={}) {
  const rows=readSealedRows(path,options),header=rows[0];
  fields(header,'format version id fixture story_sha256'+(header.version===2?' mind source_sha256':''));
  if(header.format!=='craftmax-script-tape'||![1,2].includes(header.version)||
    !/^[a-f0-9]{64}$/.test(header.story_sha256)||storyBinding(header).mode!=='script')throw Error('unsupported script tape');
  if((header.version===2)!==product(header)||(header.version===2&&(header.mind!==null||header.source_sha256!==sourceHash())))throw Error('script source binding changed');
  if(story && (header.id!==story.id||header.fixture!==story.fixture||header.story_sha256!==hash(story)))throw Error('script story binding changed');
  const records=rows.slice(1,-1),checkpoints=records.filter(r=>r.type==='checkpoint'),steps=records.filter(r=>r.type!=='checkpoint');
  if(header.version===1&&checkpoints.length)throw Error('unexpected checkpoints');
  for(const [i,row] of checkpoints.entries()){
    fields(row,'type seq label observed ok');canonical(row);
    if(row.seq!==i+1||row.label!==observationPlan(header.id)[i]||typeof row.ok!=='boolean'||records[i]!==row)throw Error('invalid checkpoint order');
  }
  if(header.version===2&&steps.length&&checkpoints.length!==observationPlan(header.id).length)throw Error('missing checkpoints');
  for(const [i,row] of steps.entries()) {
    fields(row,'type seq view observed ok');canonical(row);
    if(row.type!=='observation'||row.seq!==checkpoints.length+i+1||!['wire','owner','server'].includes(row.view)||typeof row.ok!=='boolean')throw Error('invalid script observation');
    if(story&&(i>=story.steps.length||row.view!==story.steps[i].view))throw Error('invalid script observation order');
  }
  return {header,steps,checkpoints};
}
export async function replayScript(path) {
  const initial=readScriptTape(path);
  const entries=await loadCatalog(new URL('../../',import.meta.url));
  const story=entries.find(s=>s.id===initial.header.id);
  const tape=readScriptTape(path,story);
  if(!story)throw Error('missing script story');
  for(const row of tape.checkpoints){
    let ok=true;try{checkObservation(story.id,row.label,row.observed);}catch{ok=false;}
    if(ok!==row.ok)return {status:'diverged',step:row.seq,field:'assertion'};
  }
  for(const [i,row] of tape.steps.entries())if(observationMatches(story,story.steps[i],row.observed)!==row.ok)
    return {status:'diverged',step:row.seq,field:'assertion'};
  return {status:'passed',scope:'script-observations',mind:null,steps:tape.steps.length+tape.checkpoints.length,
    complete:tape.steps.length===story.steps.length,assertions:[...tape.checkpoints,...tape.steps].every(r=>r.ok)?'passed':'failed'};
}
export function captureScriptSession(story,createSession,path) {
  const capture=new ScriptCapture(path,story);
  let session,closed=false;
  try{session=createSession((label,value)=>{if(closed)throw Error('script session closed');capture.checkpoint(label,value);});}catch(error){capture.invalidate();throw error;}
  return {
    async collect(step,options){
      if(closed)throw Error('script session closed');
      const out=await session.collect(step,options);options.signal.throwIfAborted();
      if(closed)throw Error('script session closed');
      capture.observe(step,out);return out;
    },
    async close(){closed=true;try{await session.close();}finally{capture.finish();}},
    replay(){return capture.info();}
  };
}
