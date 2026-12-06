#!/usr/bin/env node
// Private offline spatial evidence. Not world replay or a game controller.
import {writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {validateSession} from '../connector/wire-log.mjs';
import {readNDJSON} from './timeline.mjs';
import {hash,keyOf,methods,statuses,causes} from './timeline/journal.mjs';
import {validatePlans,cellKey} from './inspector/plan.mjs';
const pos = p => p && ['x','y','z'].every(k => Number.isFinite(p[k]) && Math.abs(p[k])<=30000000);
const blockName = b => typeof b === 'string' && /^minecraft:[a-z0-9_]{1,100}$/.test(b) ? b : null;
export function buildInspector(rows, records=[], {body,job}={}) {
  validateSession(rows);
  if(typeof body !== 'string' || !rows.some(r=>r.body===body))throw Error('helper absent');
  const allPlans=validatePlans(records,rows);
  const plans=allPlans.filter(r=>r.body===body && (!job || r.job_id===job));
  if(job && !plans.length)throw Error('plan absent');
  // Export only selected-helper world fields and closed protocol enums. Never
  // embed raw wire rows, owner/entity positions, text, endpoint names or paths.
  const events=[];
  rows.forEach((r,index)=>{
    if(r.body!==body)return;
    const m=r.payload.message;
    const e={index,seq:r.seq,session:hash(r.session),generation:r.generation,kind:r.kind,
      method:methods.has(m?.method)?m.method:null,status:statuses.has(m?.result?.status)?m.result.status:null,
      code:causes.has(m?.result?.code)?m.result.code:null};
    if(m?.method==='mc.state' && r.direction==='to_runtime') {
      const d=m.params?.data;
      if(pos(d?.pos))e.pos={x:d.pos.x,y:d.pos.y,z:d.pos.z};
      e.observed=[...(d?.near??[]),...(d?.scan??[])].filter(c=>pos(c.pos)).slice(0,8192)
        .map(c=>({x:c.pos.x,y:c.pos.y,z:c.pos.z,block:blockName(c.block)??null}));
    }
    events.push(e);
  });
  // Resolve every receipt by the full session/server/generation/id scope. An
  // uncaused or duplicate/conflicting receipt never proves successful work.
  const scope=r=>JSON.stringify([r.session,r.server,r.generation,r.payload.message?.id]);
  const sends=new Map(),receipts=new Map();
  rows.forEach((r,index)=>{
    // Completed duplicates lose their pending context and may have body:null.
    // Index the entire wire scope before selecting a helper for success proof.
    if(r.kind!=='wire' || typeof r.payload.message.id!=='string')return;
    const map=r.direction==='to_adapter'?sends:receipts,key=scope(r);
    if(!map.has(key))map.set(key,[]);map.get(key).push({r,index});
  });
  const planViews=plans.map(p=>{
    const next=allPlans.find(n=>n.body===body && n.index>p.index);
    const end=next?.index??rows.length;
    const bySeq=new Map(rows.filter(r=>r.session===p.session).map(r=>[r.seq,r]));
    const belongs=r=>{
      let cursor=r;
      while(cursor && cursor.seq>=p.cause_seq) {
        if(cursor.seq===p.cause_seq)return true;
        cursor=bySeq.get(cursor.payload.cause_seq);
      }return false;
    };
    const updates=[],plannedByKey=new Map(p.cells.map(c=>[cellKey(c),c]));
    for(const [key,dispatches] of sends) {
      if(dispatches.length!==1)continue;
      const {r,index}=dispatches[0],m=r.payload.message,a=m.params?.args;
      if(r.body!==body || index<=p.index || index>=end || r.session!==p.session || r.server!==p.server || r.generation!==p.generation ||
          !belongs(r) || !['mc.place','mc.dig'].includes(m.method) || !pos(a))continue;
      const cell=plannedByKey.get(cellKey(a));
      if(!cell || (m.method==='mc.place'?a.block!==cell.block:cell.block!=='minecraft:air'))continue;
      const replies=receipts.get(key)??[];
      if(replies.length!==1)continue;
      const receipt=replies[0],out=receipt.r.payload.message.result;
      if(receipt.r.body!==body || receipt.index<=index || receipt.index>=end || receipt.r.payload.cause_seq!==r.seq ||
          r.payload.credential_redacted || receipt.r.payload.credential_redacted)continue;
      const done=out?.status==='done' && out.code===(m.method==='mc.place'?'placed':'broken');
      if(done || ['rejected','failed','cancelled'].includes(out?.status))updates.push({index:receipt.index,key:cellKey(cell),state:done?'done':'failed'});
    }
    return {index:p.index,end,job:p.job_id,cells:p.cells,updates:updates.sort((a,b)=>a.index-b.index)};
  });
  return {helper:keyOf(body),length:rows.length,events,plans:planViews};
}
export function snapshot(view,index=view.length-1) {
  const plan=view.plans.findLast(p=>p.index<=index && index<p.end);
  const cells=plan?plan.cells.map(c=>({...c,state:'pending'})):[];
  const byKey=new Map(cells.map(c=>[cellKey(c),c]));
  for(const u of plan?.updates??[])if(u.index<=index)byKey.get(u.key).state=u.state;
  return {cells,trail:view.events.filter(e=>e.index<=index&&e.pos).map(e=>e.pos),
    done:cells.filter(c=>c.state==='done').length,pending:cells.filter(c=>c.state==='pending').length,
    failed:cells.filter(c=>c.state==='failed').length};
}
const script=`const view=JSON.parse(document.getElementById('evidence').textContent);
const time=document.getElementById('time'),layer=document.getElementById('layer'),map=document.getElementById('map');
function draw(){
 const index=Number(time.value),plan=view.plans.findLast(p=>p.index<=index && index<p.end);
 const cells=(plan?.cells??[]).map(c=>({...c,state:'pending'})),lookup=new Map(cells.map(c=>[[c.x,c.y,c.z].join(','),c]));
 for(const u of plan?.updates??[])if(u.index<=index)lookup.get(u.key).state=u.state;
 const events=view.events.filter(e=>e.index<=index),trail=events.filter(e=>e.pos).map(e=>e.pos);
 document.getElementById('counts').textContent=plan?cells.length+' planned / '+cells.filter(c=>c.state==='done').length+' done / '+cells.filter(c=>c.state==='pending').length+' pending / '+cells.filter(c=>c.state==='failed').length+' failed':'no plan recorded';
 document.getElementById('step').textContent='Recorded step '+(index+1)+' / '+view.length;
 const y=layer.value,shown=cells.filter(c=>y==='all'||c.y===Number(y)).sort((a,b)=>a.y-b.y);
 const observed=[...new Map(events.flatMap(e=>e.observed??[]).map(c=>[[c.x,c.y,c.z].join(','),c])).values()].filter(c=>y==='all'||Math.floor(c.y)===Number(y));
 const points=[...shown,...observed,...trail];map.replaceChildren();
 if(points.length){
  const bounds=points.reduce((b,p)=>[Math.min(b[0],p.x),Math.min(b[1],p.z),Math.max(b[2],p.x),Math.max(b[3],p.z)],[Infinity,Infinity,-Infinity,-Infinity]);
  const minX=bounds[0]-1,minZ=bounds[1]-1,width=bounds[2]-minX+2,height=bounds[3]-minZ+2;
  map.setAttribute('viewBox',[minX,minZ,width,height].join(' '));
  const svg=(tag,attrs)=>{const n=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const[k,v]of Object.entries(attrs))n.setAttribute(k,v);map.append(n);return n;};
  for(const c of observed)svg('rect',{x:c.x,y:c.z,width:1,height:1,fill:'#344455'});
  for(const c of shown){const n=svg('rect',{x:c.x,y:c.z,width:.9,height:.9,fill:{done:'#41ba85',pending:'#ddbb55',failed:'#ed7777'}[c.state]});const title=document.createElementNS('http://www.w3.org/2000/svg','title');title.textContent=[c.x,c.y,c.z,c.block,c.state].join(' ');n.append(title);}
  const segments=new Map();
  for(const e of events)if(e.pos && (y==='all'||Math.floor(e.pos.y)===Number(y))){const key=e.session+'/'+e.generation;if(!segments.has(key))segments.set(key,[]);segments.get(key).push(e.pos);}
  for(const segment of segments.values())svg('polyline',{points:segment.map(p=>p.x+','+p.z).join(' '),fill:'none',stroke:'#74c9ff','stroke-width':.12});
 }
 const list=document.getElementById('timeline');list.replaceChildren();
 for(const e of events){const li=document.createElement('li');li.textContent='step '+e.seq+' / '+e.kind+' / '+(e.method??e.status??'receipt/context')+' '+(e.code??'');list.append(li);}
}
time.max=Math.max(0,view.length-1);time.value=time.max;
for(const y of [...new Set(view.plans.flatMap(p=>p.cells.map(c=>c.y)))].sort((a,b)=>a-b)){const o=document.createElement('option');o.value=y;o.textContent='Layer Y='+y;layer.append(o);}
time.addEventListener('input',draw);layer.addEventListener('change',draw);draw();`;
export function renderInspector(view) {
  const data=JSON.stringify(view).replace(/</g,'\\u003c');
  const digest=createHash('sha256').update(script).digest('base64');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${digest}'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>Helper inspector</title><style>body{font:16px system-ui;background:#101923;color:#e2ecf5;max-width:1100px;margin:auto;padding:1rem;overflow-wrap:anywhere}svg{width:100%;height:500px;background:#182630}input{width:90%}li{padding:.2rem}#timeline{max-height:16rem;overflow:auto}select{padding:.5rem}</style></head><body><h1>Helper inspector</h1><p>${view.helper}</p><p>Private offline spatial snapshot, not world replay. Only recorded helper world evidence, not the whole world. Chat, prompts, replies, players and owner/entity positions are withheld. Grey: observed cells (block names may be hashed); blue: observed trail; green: confirmed done; yellow: pending/unknown; red: failed. Done means an observed matching action receipt, not enduring world truth. No live service or network.</p><label>Recorded time <input id="time" type="range" min="0" value="0"></label><p id="step"></p><label>Top-down / layer <select id="layer"><option value="all">All layers (top-down)</option></select></label><p id="counts"></p><svg id="map" role="img" aria-label="Recorded helper plot and trail"></svg><h2>Timeline / chat</h2><p>Private chat text withheld by the shared log. Timeline is in recorded order, not wall-clock order.</p><ol id="timeline"></ol><script type="application/json" id="evidence">${data}</script><script>${script}</script></body></html>\n`;
}
export function main(args) {
  const [log,...flags]=args,options={};
  for(let i=0;i<flags.length;i+=2){if(!['--body','--plans','--job','--out'].includes(flags[i]) || !flags[i+1] || Object.hasOwn(options,flags[i]))throw Error('invalid arguments');options[flags[i]]=flags[i+1];}
  if(!log || !options['--body'])throw Error('body required');
  const view=buildInspector(readNDJSON(log),options['--plans']?readNDJSON(options['--plans']):[],{body:options['--body'],job:options['--job']});
  writeFileSync(options['--out']??'inspector.html',renderInspector(view),{flag:'wx',mode:0o600});
  const state=snapshot(view);
  return `Inspector written; ${state.cells.length} planned / ${state.done} done / ${state.pending} pending / ${state.failed} failed`;
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  try{console.log(main(process.argv.slice(2)));}catch{console.error('Inspector failed: invalid input/trace/plan, bounds or existing output. See ops/inspector/README.md.');process.exitCode=1;}
}
