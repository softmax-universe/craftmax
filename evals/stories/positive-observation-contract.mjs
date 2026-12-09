// Independent structural/minor-limit oracle. Useful game semantics and physical
// truth are asserted by each composed collector's separately authored oracle.
import assert from 'node:assert/strict';
export function gradePositiveObservation(o){
 assert.ok(['minor','adult'].includes(o.dataClass));
 assert.ok(Number.isSafeInteger(o.limit)&&o.limit>0&&o.limit<=512);
 assert.ok(Array.isArray(o.messages)&&Array.isArray(o.texts)&&o.texts.length>0);
 assert.equal(new Set(o.texts.map(t=>t.id)).size,o.texts.length);
 const lines=[],menus=[];
 for(const t of o.texts){
  assert.equal(t.receipts.length,1);assert.equal(t.audit.length,1);assert.deepEqual(t.receipts[0],t.audit[0]);
  const r=t.receipts[0];assert.equal(r.status,'done');
  if(t.method==='menu.open'){
   assert.equal(r.code,'menu_opened');
   const labels=[t.args.title,...t.args.options.map(x=>x.label)];menus.push(...labels);
  }else{
   assert.ok(['mc.reply','villager.say'].includes(t.method));assert.equal(r.code,'shown');assert.equal(r.evidence.shown,t.args.text);
   lines.push(t.args.text);
  }
 }
 for(const text of [...lines,...menus]){
  assert.equal(typeof text,'string');assert.ok(text.length>0&&text.length<=o.limit,'actual negotiated class limit');
  assert.ok(!/[\r\n\u0085\u2028\u2029]|https?:|www\.|discord\.|@|\b(?:phone|email|address|contact me)\b/i.test(text),'one line, no links/contact');
 }
 // Match multiplicity, not only membership, against actual vanilla client text.
 const remaining=[...o.messages];
 for(const text of lines){const i=remaining.findIndex(s=>s.endsWith(`: ${text}`));assert.ok(i>=0,`client did not show ${text}`);remaining.splice(i,1);}
 return structuredClone(o);
}
