// Independent labels for the actual floor-building GUI walkthrough, not the
// production menu vocabulary. Slot/job identity and all displayed fields matter.
import assert from 'node:assert/strict';
export const menuPositivePages=Object.freeze([
 {title:'Helper jobs',items:[['menu.follow','Follow me'],['menu.wait','Wait here'],['menu.haul','Move materials to delivery chest'],['menu.build','Build here'],['menu.mine','Clear marked region'],['menu.status','Status: ready']]},
 {title:'Choose shape',items:[['menu.floor','Floor'],['menu.wall','Wall'],['menu.hut','Hut'],['menu.pillar','Pillar'],['menu.back','Back']]},
 {title:'Choose size',items:[['menu.small','Small (3)'],['menu.medium','Medium (4)'],['menu.large','Large (5)'],['menu.back','Back']]},
 {title:'Choose material',items:[['menu.oak','Oak planks'],['menu.stone','Stone'],['menu.back','Back']]}
]);
export const menuPositiveCompletion='Build complete: 9 / 9 cells verified.';
export function gradeMenuPositive(pages,{limit}){
 assert.equal(pages.length,menuPositivePages.length,'all four actual pages required');
 for(const [i,page] of pages.entries()){
  const expected=menuPositivePages[i];assert.equal(page.title,expected.title);
  assert.deepEqual(page.items.map(item=>[item.job,item.label]),expected.items);
  assert.deepEqual(page.items.map(item=>item.slot),expected.items.map((_,i)=>i));
  assert.ok(Number.isSafeInteger(limit)&&limit>0);
  assert.ok([page.title,...page.items.map(item=>item.label),'Stop'].every(t=>t.length<=limit&&!/[\r\n]/.test(t)));
 }
 return true;
}
