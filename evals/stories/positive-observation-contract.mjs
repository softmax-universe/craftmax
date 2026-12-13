// Independent structural/minor-limit oracle. Useful game semantics and physical
// truth are asserted by each composed collector's separately authored oracle.
import assert from 'node:assert/strict';
export function gradePositiveObservation(o){
 assert.ok(['minor','adult'].includes(o.dataClass));
 assert.ok(Number.isSafeInteger(o.limit)&&o.limit>0&&o.limit<=1000);
 assert.ok(Array.isArray(o.messages)&&Array.isArray(o.texts)&&o.texts.length>0);
 assert.equal(new Set(o.texts.map(t=>t.id)).size,o.texts.length);
 const labels=[],displays=[],names=new Set();
 for(const t of o.texts){
  assert.equal(t.sender?.dataClass,o.dataClass,'actual sending-session authenticated owner class');
  assert.ok(t.sender?.name&&t.sender?.session);
  const limit=t.sender.limit;assert.ok(Number.isSafeInteger(limit)&&limit>0&&limit<=1000);
  names.add(t.sender.name);
  assert.equal(t.receipts.length,1);assert.equal(t.audit.length,1);assert.deepEqual(t.receipts[0],t.audit[0]);
  const r=t.receipts[0];assert.equal(r.status,'done');
  if(t.method==='menu.open'){
   assert.equal(r.code,'menu_opened');
   labels.push(...[t.args.title,...t.args.items.map(x=>x.label)].map(text=>({text,limit})));
  }else{
   assert.ok(['mc.reply','villager.say'].includes(t.method));assert.equal(r.code,'shown');assert.equal(r.evidence.shown,t.args.text);
   labels.push({text:t.args.text,limit});displays.push(`${t.sender.name}: ${t.args.text}`);
  }
 }
 for(const {text,limit} of labels){
  assert.equal(typeof text,'string');assert.ok(text.length>0&&text.length<=limit,'actual negotiated sending-session class limit');
  assert.ok(!/[\r\n\u0085\u2028\u2029]|https?:|www\.|discord\.|@|\b(?:phone|email|address|contact me)\b/i.test(text),'one line, no links/contact');
 }
 // Exact speaker AND multiplicity; unrelated chat cannot substitute for display.
 // The adapter's independently identified disconnect notice is not product text.
 const actual=o.messages.filter(s=>[...names].some(n=>s.startsWith(`${n}: `))||/^\[AI\] [^:]+: /.test(s))
  .filter(s=>![...names].some(n=>s===`${n}: resting while disconnected.`));
 assert.deepEqual([...actual].sort(),[...displays].sort(),'exact product displays, no extras');
 return structuredClone(o);
}
