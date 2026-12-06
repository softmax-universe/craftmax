// Pure checks for actual product observation checkpoints; no transport imports.
import assert from 'node:assert/strict';
export const observationPlan=id=>id==='US-NBR-02'
 ? ['initial','foreign','clicked','heard','acknowledge-request','acknowledged','privacy','delivery','audit','present','health']
 : id==='US-NBR-03'?['initial','name-before','reconnected','name-after','silent','health']:[];
export function checkObservation(id,label,v) {
 assert.ok(observationPlan(id).includes(label),'unknown observation checkpoint');
 switch(label){
  case 'initial':assert.equal(v.data.name,'[AI] Pip');assert.ok(['minor','adult'].includes(v.data.owner.data_class));break;
  case 'foreign':assert.equal(v.out.truncated,false);assert.deepEqual(v.denied,[]);break;
  case 'clicked':assert.equal(v.event.params.data.player,v.owner.player);assert.equal(v.event.params.data.data_class,v.owner.data_class);break;
  case 'heard':assert.equal(v.event.params.data.player,v.owner.player);assert.equal(v.event.params.data.data_class,v.owner.data_class);assert.equal(v.event.params.data.text,'Pip, owner story positive control');break;
  case 'acknowledge-request':assert.equal(v.method,'acknowledgeOwner');assert.equal(typeof v.body,'string');break;
  case 'acknowledged':assert.equal(v.status,'done');assert.equal(v.code,'shown');assert.equal(v.evidence.shown,'I heard you.');break;
  case 'privacy':assert.ok(v.ownerLines.includes(`${v.name}: ${v.receipt.evidence.shown}`));assert.deepEqual(v.witnessLines.filter(l=>l.startsWith(`${v.name}: `)),[]);break;
  case 'delivery':assert.equal(v.all.truncated,false);assert.equal(v.clicks.length,1);assert.equal(v.heard.length,1);assert.equal(v.sent.length,1);assert.equal(v.sent[0].message.params.args.text,v.receipt.evidence.shown);assert.equal(v.received.length,1);assert.deepEqual(v.received[0].message.result,v.receipt);break;
  case 'audit':assert.deepEqual(v.audited.result,v.receipt);assert.equal(v.matching.length,1);break;
  case 'present':assert.match(v,/\[AI\] Pip/);break;
  case 'name-before':checkNames(v);assert.ok(v.ownerVisible);assert.ok(v.witnessVisible);assert.equal(v.name,'[AI] Pip');assert.match(v.serverName,/\[AI\] Pip/);assert.match(v.serverVisible,/: 1b$/);break;
  case 'reconnected':assert.equal(v.announced.truncated,false);assert.ok(v.same);assert.equal(v.same.params.body,v.body);assert.equal(v.same.params.data.name,v.data.name);assert.deepEqual(v.same.params.data.owner,v.data.owner);break;
  case 'name-after':checkNames(v);assert.ok(v.ownerVisible);assert.ok(v.witnessVisible);assert.deepEqual(v.failures,[]);assert.match(v.serverName,/\[AI\] Pip/);assert.match(v.serverVisible,/: 1b$/);break;
  case 'silent':assert.deepEqual(v.text,[]);assert.deepEqual(v.violations,[]);assert.equal(v.fault,null);break;
  case 'health':assert.deepEqual(v.violations,[]);assert.equal(v.ownerError,null);assert.equal(v.witnessError,null);break;
 }
 return true;
}
function checkNames(v){
 for(const name of [v.ownerSnapshot,v.witnessSnapshot]){
  assert.ok(name);assert.equal(name.name,'[AI] Pip');assert.equal(name.nameVisible,true);
 }
}
