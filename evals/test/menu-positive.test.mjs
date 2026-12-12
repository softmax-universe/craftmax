import test from 'node:test';
import assert from 'node:assert/strict';
import {menuPositivePages,gradeMenuPositive} from '../stories/menu-positive-contract.mjs';
const actual=()=>menuPositivePages.map(p=>({...p,items:p.items.map(([job,label],slot)=>({job,label,slot}))}));
test('independent floor menu oracle rejects missing, relabelled, reordered, oversized and multiline fields',()=>{
 assert.equal(gradeMenuPositive(actual(),{limit:128}),true);
 for(const mutate of [p=>p.pop(),p=>p[0].title='Help',p=>p[1].items[0].label='Build',p=>p[2].items.reverse(),p=>p[3].items[0].job='menu.stone',p=>p[0].items[0].slot=26,p=>p[0].items[0].label+='\n']){
  const pages=actual();mutate(pages);assert.throws(()=>gradeMenuPositive(pages,{limit:128}));
 }
 assert.throws(()=>gradeMenuPositive(actual(),{limit:1}));
});
