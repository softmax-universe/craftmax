// No reducer exists in these two scripted probes. Preserve real collector output,
// never manufacture mind events/actions. Offline mode rechecks assertions only.
import {openSync,writeSync,fsyncSync,closeSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {canonical,readSealedRows} from './mind.mjs';
import {capturePath} from './capture-path.mjs';
import {storyBinding} from './story-census.mjs';
import {loadCatalog} from '../stories/catalog.mjs';
import {observationMatches} from '../stories/execute.mjs';
const quote=s=>"'"+s.replaceAll("'","'\\''")+"'";
const hash=value=>createHash('sha256').update(canonical(value)).digest('hex');
function fields(row,names) {
  if(!row||!isDeepStrictEqual(Object.keys(row).sort(),names.split(' ').sort()))throw Error('invalid script tape fields');
}
export class ScriptCapture {
  #fd; #story; #steps=0; #digest=createHash('sha256'); #bytes=0; #info;
  constructor(path,story) {
    canonical(story);
    if(storyBinding(story).mode!=='script')throw Error('script capture requires a named no-mind story');
    this.#story=structuredClone(story);
    path=capturePath(path);
    this.#info={status:'incomplete',scope:'script-observations',mind:null,path,steps:0};
    this.#fd=openSync(path,'wx',0o600);
    try {this.#write({format:'craftmax-script-tape',version:1,id:story.id,fixture:story.fixture,story_sha256:hash(story)});}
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
  observe(step,observed) {
    try {
      if(!isDeepStrictEqual(step,this.#story.steps[this.#steps]))throw Error('script order changed');
      // Validate before cloning or checking assertions; no getters/toJSON run.
      canonical(observed);
      const snapshot=structuredClone(observed);
      this.#write({type:'observation',seq:this.#steps+1,view:step.view,observed:snapshot,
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
    if(!this.#steps){closeSync(this.#fd);this.#fd=undefined;return;}
    try {
      const sha256=this.#digest.digest('hex');
      this.#write({type:'end',steps:this.#steps,sha256},false);
      closeSync(this.#fd);this.#fd=undefined;
      readScriptTape(this.#info.path,this.#story,{expectedSha256:sha256});
      this.#info.status='recorded';
      this.#info.command=[process.execPath,fileURLToPath(new URL('./run.mjs',import.meta.url)),
        'script',this.#info.path].map(quote).join(' ');
    } catch {this.invalidate();throw Error('script capture finalization failed');}
  }
  info(){return {...this.#info,steps:this.#steps};}
}
export function readScriptTape(path,story,options={}) {
  const rows=readSealedRows(path,options),header=rows[0];
  fields(header,'format version id fixture story_sha256');
  if(header.format!=='craftmax-script-tape'||header.version!==1||
    !/^[a-f0-9]{64}$/.test(header.story_sha256)||storyBinding(header).mode!=='script')throw Error('unsupported script tape');
  if(story && (header.id!==story.id||header.fixture!==story.fixture||header.story_sha256!==hash(story)))throw Error('script story binding changed');
  const steps=rows.slice(1,-1);
  for(const [i,row] of steps.entries()) {
    fields(row,'type seq view observed ok');canonical(row);
    if(row.type!=='observation'||row.seq!==i+1||!['wire','owner','server'].includes(row.view)||typeof row.ok!=='boolean')throw Error('invalid script observation');
    if(story&&(i>=story.steps.length||row.view!==story.steps[i].view))throw Error('invalid script observation order');
  }
  return {header,steps};
}
export async function replayScript(path) {
  const initial=readScriptTape(path);
  const entries=await loadCatalog(new URL('../../',import.meta.url));
  const story=entries.find(s=>s.id===initial.header.id);
  const tape=readScriptTape(path,story);
  if(!story)throw Error('missing script story');
  for(const row of tape.steps)if(observationMatches(story,story.steps[row.seq-1],row.observed)!==row.ok)
    return {status:'diverged',step:row.seq,field:'assertion'};
  return {status:'passed',scope:'script-observations',mind:null,steps:tape.steps.length,
    complete:tape.steps.length===story.steps.length,assertions:tape.steps.every(r=>r.ok)?'passed':'failed'};
}
export function captureScriptSession(story,createSession,path) {
  const capture=new ScriptCapture(path,story);
  let session,closed=false;
  try{session=createSession();}catch(error){capture.invalidate();throw error;}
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
