// Read-only observation, never command admission or Minecraft authority.
import {createHash} from 'node:crypto';
import {constants,openSync,closeSync,fstatSync,readSync,realpathSync,opendirSync,statSync} from 'node:fs';
import {join,relative,isAbsolute,sep} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {playProfile,replyModeForBody} from '../../connector/play-profile.mjs';
import {policyText} from './prompt-text.mjs';

const FILE_BYTES=262144, TEXT_BYTES=32768, ROWS=32, FILES=64;
const hash=text=>createHash('sha256').update(text).digest('hex');
const object=v=>v!==null && typeof v==='object' && !Array.isArray(v);
const pick=(v,keys)=>Object.fromEntries(keys.filter(k=>v?.[k]!==undefined).map(k=>[k,v[k]]));
const values=v=>v instanceof Map?[...v.values()]:Array.isArray(v)?v:object(v)?Object.values(v):[];
const get=(v,key)=>v instanceof Map?v.get(key):Array.isArray(v)?v.find(b=>b?.body===key):v?.[key];
const canonical=v=>Array.isArray(v)?v.map(canonical):object(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const size=v=>{const bytes=Buffer.byteLength(typeof v==='string'?v:JSON.stringify(v));return {bytes,estimate:{unit:'tokens',count:Math.ceil(bytes/4)}};};

// Every path, including mount components, must resolve inside the pinned workspace.
// No recursive provider/session/config discovery, and no code execution from files.
function contained(root,path) {
  const real=realpathSync(path), rel=relative(root,real);
  if(rel==='..'||rel.startsWith('..'+sep)||isAbsolute(rel))throw Error('outside workspace');
  return real;
}
function read(root,path) {
  // A nonregular policy path must not block the event loop before fstat.
  const fd=openSync(contained(root,path),constants.O_RDONLY|constants.O_NONBLOCK);
  try {
    const stat=fstatSync(fd);
    if(!stat.isFile()||stat.size>FILE_BYTES)return null;
    const buffer=Buffer.alloc(stat.size);
    const n=readSync(fd,buffer,0,buffer.length,0);
    return {text:buffer.subarray(0,n).toString('utf8'),mtime_ms:stat.mtimeMs,bytes:n};
  } finally {closeSync(fd);}
}
function entries(root,path) {
  let dir;
  try {dir=opendirSync(contained(root,path));const out=[];
    for(let i=0;i<256;i++){const e=dir.readSync();if(!e)break;out.push(e);}return out;
  }catch{return [];}finally{dir?.closeSync();}
}
function standing(root,clean,native) {
  if(native!==undefined) {
    // Live native planner input: the standing policy the product sends in its llm.complete prompt.
    const text=native?policyText(pick(native,['instruction','output','finish'])):'';
    return {policy:text?{available:true,source:'native.slow_loop.prompt_xray',...cleanText(text,clean)}
      :{available:false,source:'native.slow_loop.prompt_xray',reason:'Waiting for the first native planner request'}};
  }
  let policy=null;
  if(root)try {
    const file=read(root,join(root,'instances/speaker/workspace.ts'));
    // Extract the literal prompt only, not imports, launch env, provider options, or executable interpolation.
    const match=file?.text.match(/export\s+const\s+prompt\s*=\s*`((?:\\.|[^`])*)`/);
    if(match)policy={available:true,source:'instances/speaker/workspace.ts',...cleanText(match[1],clean),
      literal_only:true};
  }catch{ /* Missing or unreadable prompt. */ }
  return {policy:policy??{available:false,source:null,reason:'No standing policy file; the native Speaker prompt is built in code'}};
}
// Native planner prompt fields arrive as JSON strings or values; unparseable text stays text.
const decoded=v=>{if(typeof v!=='string')return v;try{return JSON.parse(v);}catch{return v;}};
function nativeLayers(prompt,clean,{hello,selected,bodyRows,names,guides,board,thread,root,lastCommand}) {
  const waiting={available:false,reason:'Waiting for the first native planner request'};
  const catalog=Array.isArray(prompt?.catalog?.skills)?prompt.catalog.skills:Array.isArray(prompt?.catalog)?prompt.catalog:null;
  return [
    {id:'L1',title:'Standing Policy & Output Contract',...standing(root,clean,prompt??null)},
    {id:'L2',title:'Installed Skill Catalog',available:!!catalog||!!hello,
      skills:(catalog??[]).slice(0,128).map(k=>pick(k,['id','version','op','description'])),
      play_profile:prompt?.play_profile??null,activeBody:selected??null,
      bodies:bodyRows.map(b=>({body:b.body,play_profile:playProfile(b),reply_mode:replyModeForBody(b)})),
      actuators:names(hello?.actuators),sensors:names(hello?.sensors),guides},
    // Do not mix the latest host command with an older/per-helper planner request.
    {id:'L3',title:'Owner Request & Command Owner Snapshot',available:!!prompt,
      owner_request:prompt?.owner_request??null,
      owner_snapshot:snapshot(prompt?.command_owner_snapshot)},
    {id:'L4',title:'World Observation & Remembered Builds',...(prompt?{available:true,
      observation:decoded(prompt.observation_wire_json)??null, recent_requests:prompt.recent_requests??[]}:waiting),
      blackboard:blackboard(board),shared_files:sharedFiles(root,thread,clean)},
    {id:'L5',title:'Adapter Receipts',...(prompt?{available:true,
      receipts:(Array.isArray(prompt.adapter_receipts_json)?prompt.adapter_receipts_json:[]).slice(-16).map(decoded)}
      :waiting)},
  ];
}
function cleanText(text,clean) {
  const safe=String(clean(String(text))), measured=size(safe), buffer=Buffer.from(safe);
  return {text:buffer.subarray(0,TEXT_BYTES).toString('utf8'),...measured,truncated:buffer.length>TEXT_BYTES};
}
function snapshot(v) {
  if(v?.version!==1)return null;
  return {...pick(v,['version','captured_at','yaw','pitch']),
    pos:pick(v.pos,['x','y','z']),look:pick(v.look,['x','y','z']),
    looking_at:v.looking_at?pick(v.looking_at,['x','y','z','block','face','distance']):null,
    entity:v.entity?pick(v.entity,['id','type','distance']):null,
    under_feet:object(v.under_feet)?pick(v.under_feet,['x','y','z','block']):v.under_feet??null};
}
function command(v) {
  if(!v)return {available:false,owner_snapshot:null};
  const context=v.context??v;
  return {available:true,...(v.id===undefined?{}:{message_id:v.id}),...pick(v,['at','time','thread']),
    ...pick(context,['body','command_id','source','owner','server','at']),
    owner_snapshot:snapshot(context.owner_snapshot)};
}
function blackboard(v) {
  if(!v)return null;
  const compact=l=>pick(l,['id','name','kind','fact','bbox','center','materials','built_at','taught_at','complete','distance','gaze']);
  return {...pick(v,['world','advisory']),recentBuilds:(v.recentBuilds??[]).slice(-10).map(compact),
    pinned:(v.pinned??[]).slice(-32).map(compact),landmarks:{...pick(v.landmarks,['selected','question']),
      candidates:(v.landmarks?.candidates??[]).slice(0,3).map(compact)}};
}
function sharedFiles(root,thread,clean) {
  if(!root)return [];
  const bases=[join(root,'shared')];
  const memory=join(root,'data/speaker/memory');
  if(thread)bases.push(join(memory,hash(thread),'shared'));
  else for(const e of entries(root,memory).slice(0,32))if(e.isDirectory())bases.push(join(memory,e.name,'shared'));
  const found=[],seen=new Set();let visited=0;
  function scan(path,depth) {
    if(depth>4||visited++>=128||found.length>=FILES)return;
    for(const e of entries(root,path)) {
      if(found.length>=FILES)break;
      const file=join(path,e.name);
      if(e.isDirectory())scan(file,depth+1);
      if(!e.isFile()||!e.name.endsWith('.md'))continue;
      try {
        const full=contained(root,file);if(seen.has(full))continue;seen.add(full);
        const data=read(root,full);if(!data)continue;
        const text=String(clean(data.text));
        found.push({path:clean(relative(root,full).split(sep).join('/')),mtime_ms:data.mtime_ms,
          ...size(text),digest:hash(text),digest_scope:'sanitized content'});
      }catch{ /* Missing, oversized, or escaped mount. */ }
    }
  }
  for(const base of bases)scan(base,0);
  return found;
}
function inbox(root,thread,clean) {
  const unavailable={available:false,counts:{queued:0,sending:0,active:0,done:0},recent:[],direct_requests:{available:false,recent:[]}};
  if(!root)return unavailable;
  let db;
  try {
    const path=contained(root,join(root,'data/speaker/speaker.sqlite'));
    // SQLite opens synchronously: busy_timeout cannot bound opening a FIFO/device.
    if(!statSync(path).isFile())return unavailable;
    db=new DatabaseSync(path,{readOnly:true});
    db.exec('PRAGMA busy_timeout=50; BEGIN');
    const where=thread?' WHERE conversation = ?':'', args=thread?[thread]:[];
    const counts={queued:0,sending:0,active:0,done:0};let other=0;
    for(const row of db.prepare('SELECT stage, count(*) AS n FROM inbox'+where+' GROUP BY stage LIMIT 16').all(...args)) {
      if(Object.hasOwn(counts,row.stage))counts[row.stage]=row.n;else other+=row.n;
    }
    const rows=db.prepare(`SELECT id, conversation, run, stage, completed,
      CASE WHEN length(CAST(payload AS BLOB)) <= ${FILE_BYTES} THEN payload ELSE NULL END AS payload
      FROM inbox${where} ORDER BY rowid DESC LIMIT ${ROWS}`).all(...args);
    const recent=rows.map(row=>{
      let payload;try{payload=JSON.parse(row.payload);}catch{ /* Invalid/oversized live payload. */ }
      const metadata=payload?.metadata?.context??payload?.metadata;
      return {id:row.id,conversation:row.conversation,run:row.run,stage:row.stage,completed:!!row.completed,
        type:payload?.type??null,origin:pick(payload?.origin,['author','conversation_id']),
        metadata:command(metadata),message_count:Array.isArray(payload?.messages)?payload.messages.length:0,
        payload_available:object(payload)};
    });
    let direct_requests={available:false,recent:[]};
    try {
      // Scope direct calls by inbox runs, not by a guessed conversation column.
      const scope=thread?' WHERE run IN (SELECT run FROM inbox WHERE conversation = ? AND run IS NOT NULL)':'';
      const totals=db.prepare('SELECT count(*) AS total, sum(reply IS NULL) AS pending FROM direct_requests'+scope).get(...args);
      const requests=db.prepare(`SELECT id, run, call, expected, publisher, reply IS NULL AS pending
        FROM direct_requests${scope} ORDER BY rowid DESC LIMIT ${ROWS}`).all(...args);
      direct_requests={available:true,total:totals.total,pending:totals.pending??0,
        recent:requests.map(r=>({...r,pending:!!r.pending,state:r.pending?'pending':'replied'})),limit:ROWS};
    }catch{ /* Older schema may not have direct requests. */ }
    db.exec('ROLLBACK');
    return clean({available:true,scope:thread?'conversation':'workspace',counts,other,recent,limit:ROWS,direct_requests});
  }catch{return {...unavailable,reason:'Speaker database unavailable or unsupported'};}
  finally{db?.close();}
}

/**
 * Sync read-only L1–L5 projection. Pass the acknowledged hello object (not
 * bridge.registered, which is only its digest). lastCommand is an admitted
 * {context:{body,command_id,source,owner_snapshot},thread}; never substitute
 * current mc_state for command-time gaze. Optional thread scopes DB/mount reads.
 * sanitize is mandatory and must recursively redact configured secrets. No
 * raw inbox messages, provider options, env, SQL errors or absolute paths leave.
 * Sizes/digests describe sanitized content; estimated_tokens is bytes / 4.
 */
export function projectSlowLoopXRay({workspaceDir,registration,activeBody,bodies,states,lastCommand,worldMemory,sanitize,nativePrompt}={}) {
  if(typeof sanitize!=='function')throw new TypeError('A secret-redacting sanitize function is required');
  const clean=v=>sanitize(v);
  let root=null;try{if(workspaceDir && nativePrompt===undefined)root=realpathSync(workspaceDir);}catch{ /* Optional native workspace. */ }
  const thread=lastCommand?.thread??lastCommand?.context?.thread;
  const selected=typeof activeBody==='string'?activeBody:activeBody?.body;
  const state=get(states,selected), bodyRows=values(bodies).slice(0,256);
  const hello=object(registration)?registration:null;
  const guides=typeof hello?.guide==='string'?hello.guide.split(/\n\s*\n/).slice(0,64).map(text=>cleanText(text,clean)):[];
  const names=list=>(Array.isArray(list)?list:[]).slice(0,256).map(v=>typeof v==='string'?v:v?.name).filter(v=>typeof v==='string');
  // A WorldMemory instance is owner-pinned; never project it for a foreign body.
  const selectedBody=get(bodies,selected);
  const owner=selectedBody?.owner?.player;
  const memoryMatches=owner && worldMemory?.owner===owner &&
    (!state?.data?.owner?.player || state.data.owner.player===owner);
  const board=state?.data?.blackboard??(typeof worldMemory?.blackboard==='function'
    ?(memoryMatches?worldMemory.blackboard(state?.data?.owner?.snapshot):null)
    :worldMemory?.blackboard??worldMemory);
  const layers=nativePrompt!==undefined?nativeLayers(object(nativePrompt)?nativePrompt:null,clean,
    {hello,selected,bodyRows,names,guides,board,thread,root,lastCommand}):[
    {id:'L1',title:'Standing Policy',...standing(root,clean)},
    {id:'L2',title:'App Hello Registration & Guides',available:!!hello,
      registrationDigest:hello?hash(JSON.stringify(canonical(hello))):null,
      app:pick(hello?.app,['id','name','version','kind']),activeBody:selected??null,
      bodies:bodyRows.map(b=>({body:b.body,play_profile:playProfile(b),reply_mode:replyModeForBody(b)})),
      actuators:names(hello?.actuators),sensors:names(hello?.sensors),guides},
    {id:'L3',title:'Command-Time Envelope & Gaze Grounding',...command(lastCommand)},
    {id:'L4',title:'World-Memory Blackboard & Shared Git Metadata',blackboard:blackboard(board),shared_files:sharedFiles(root,thread,clean)},
    {id:'L5',title:'Speaker Inbox & Direct Requests',...inbox(root,typeof thread==='string'?thread:null,clean)},
  ];
  // Sanitize before any length limit: a truncated secret prefix must not escape.
  // Bound otherwise unbounded scalar metadata too, without mutating caller state.
  const bounded=(v,depth=0)=>{
    if(depth>16)return null;
    if(typeof v==='string')return Buffer.from(v).subarray(0,TEXT_BYTES).toString('utf8');
    if(Array.isArray(v))return v.slice(0,256).map(x=>bounded(x,depth+1));
    if(object(v))return Object.fromEntries(Object.entries(v).slice(0,128).map(([k,x])=>[k,bounded(x,depth+1)]));
    return v;
  };
  const projected=bounded(clean(layers));
  const measured=projected.map(layer=>({...layer,size:size(layer)}));
  return {version:1,read_only:true,layers:measured,total:size(measured),
    limits:{file_bytes:FILE_BYTES,text_bytes:TEXT_BYTES,recent_rows:ROWS,shared_files:FILES},
    note:'Observed diagnostic context, not an exact rendered model request, live authority, or provider configuration'};
}
