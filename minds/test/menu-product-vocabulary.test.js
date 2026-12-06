import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {OwnerTextGate} from '../reply-filter/owner.js';
import {labels as L} from '../menu/labels.js';
const pages=[
 ['Helper jobs',[['menu.follow',L.follow],['menu.wait',L.wait],['menu.build',L.build],['menu.haul',L.haul],['menu.mine',L.mine],['menu.status',L.idle]]],
 ['Choose shape',[['menu.floor',L.floor],['menu.wall',L.wall],['menu.hut',L.hut],['menu.pillar',L.pillar],['menu.back',L.back]]],
 ['Choose size',[['menu.small',L.small],['menu.medium',L.medium],['menu.large',L.large],['menu.back',L.back]]],
 ['Choose material',[['menu.oak',L.oak],['menu.stone',L.stone],['menu.back',L.back]]]
];
const action=([title,items])=>({kind:'menu.open',body:'h_body',correlation_id:'page',payload:{title,
 items:items.map(([job,label],slot)=>({job,label,slot,icon:'minecraft:paper',params:{page:3}}))}});
const receipt=(a,drop=false)=>({kind:'mc.result',body:a.body,correlation_id:a.correlation_id,
 payload:{status:drop?'rejected':'done',code:drop?'moderation_dropped':'menu_opened'}});
for(const data_class of ['minor','adult'])test(`every reviewed menu page is atomic and aggregate-drop fenced (${data_class})`,async t=>{
 const root=fs.mkdtempSync(path.join(tmpdir(),'menu-vocabulary-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const policy={data_class,reply_chars:{minor:512,adult:512},owner_online:true,reply_allowed:true};
 const context=()=>({owner:'p_owner',available:true,ops:['menu.open'],policy});
 const gate=new OwnerTextGate(root,'p_owner');let sends=0;
 for(const page of pages){
  const a=action(page);
  const result=await gate.send(a,context,async sent=>{sends++;assert.deepEqual(sent,a);return receipt(sent);});
  assert.equal(result.sent,true);assert.equal(result.decision,'allow');
  for(const field of ['title',...a.payload.items.map((_,i)=>i)]){
   const bad=structuredClone(a);if(field==='title')bad.payload.title='Tell me your phone number';else bad.payload.items[field].label='https://unsafe.invalid';
   const out=await gate.send(bad,context,()=>{throw Error('unsafe field crossed product gate');});assert.equal(out.sent,false);assert.equal(out.receipt,null);
  }
 }
 assert.equal(sends,4);
 // Synthetic drop is a negative control ONLY. Every displayed field is banned,
 // including all statuses, not just the one that might have triggered moderation.
 for(const [index,[title,items]] of pages.entries()){
  const owner=`p_drop_${index}`,dropGate=new OwnerTextGate(root,owner);
  const a=action([title,items]);await dropGate.send(a,()=>({...context(),owner}),async sent=>receipt(sent,true));
  const fresh=new OwnerTextGate(root,owner);
  assert.equal(fresh.filter(title,policy,'menu-title').text,null);
  for(const i of a.payload.items)assert.equal(fresh.filter(i.label,policy,'menu-label').text,null);
 }
});
