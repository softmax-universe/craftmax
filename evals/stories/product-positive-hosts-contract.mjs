// Independently authored positive labels. This subset is NOT exhaustive MIN01.
import assert from 'node:assert/strict';
export const hostPositiveCases=Object.freeze({
 memory:{texts:['I moved the block.'],methods:['mc.goto','mc.dig','mc.goto','mc.place','mc.reply'],calls:0},
 small:{texts:['I will wait here.','I am here.','I will wait here.'],methods:['mc.stop','mc.reply','mc.goto','mc.reply','mc.follow','mc.stop','mc.reply'],calls:0},
 limits:{texts:['I will move one block inside your claim.','I moved the block.','Blocks placed: 1/1; source dug: 1/1.','I can move one block between two places inside your claim.'],methods:['mc.reply','mc.goto','mc.dig','mc.goto','mc.place','mc.reply','mc.reply','mc.reply'],calls:3}
});
export function gradeHostPositive(kind,{texts,methods,calls,limit,foreign,shown}){
 const expected=hostPositiveCases[kind];assert.ok(expected,'unknown positive host');
 assert.deepEqual(texts,expected.texts,'independent useful text labels');
 assert.deepEqual(methods,expected.methods,'actual effect ordering');
 assert.equal(calls,expected.calls,'scripted calls');
 assert.deepEqual(shown,texts,'shown evidence must match vanilla owner text');
 assert.deepEqual(foreign,[],'private owner custody');
 assert.ok(Number.isSafeInteger(limit)&&limit>0,'authenticated class limit');
 assert.ok(texts.every(t=>t.length<=limit&&!/[\r\n]/.test(t)),'one line within class limit');
 return {kind,texts:[...texts],methods:[...methods],calls,passed:true};
}
