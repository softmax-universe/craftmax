// Independent authored output labels, not the production filter/vocabulary.
// These two missing producer controls are NOT exhaustive MIN01 qualification.
import assert from 'node:assert/strict';
export const positiveStages=Object.freeze([
 Object.freeze({id:'fixed-ack',texts:['I heard you.'],methods:['mc.reply'],calls:0}),
 Object.freeze({id:'fixed-follow-done',texts:['Done following.'],methods:['mc.follow','mc.reply'],calls:0}),
 Object.freeze({id:'program-move',texts:['I will move one block inside your claim.','The observed world matches the job goal.'],methods:['mc.reply','mc.goto','mc.dig','mc.goto','mc.place','mc.reply'],calls:1}),
 Object.freeze({id:'program-status',texts:['Program status: done.'],methods:['mc.reply'],calls:1}),
 Object.freeze({id:'program-how-to',texts:['I can move one block or come to a checked place in your claim.'],methods:['mc.reply'],calls:1}),
 Object.freeze({id:'program-refusal',texts:['That place is outside your claim.'],methods:['mc.reply'],calls:1}),
 Object.freeze({id:'program-ask',texts:['Which place should I come to?'],methods:['mc.reply'],calls:1}),
 Object.freeze({id:'program-come',texts:['I will come to the checked place in your claim.','The observed world matches the job goal.'],methods:['mc.reply','mc.goto','mc.reply'],calls:1})
]);
export function gradePositiveStage(id,{texts,methods,calls,limit,privateLines,shownLines}){
 const expected=positiveStages.find(s=>s.id===id);assert.ok(expected,'unknown positive stage');
 assert.ok(Number.isSafeInteger(limit)&&limit>0,'missing authenticated class budget');
 assert.deepEqual(texts,expected.texts,`${id}: independent semantic text labels`);
 assert.deepEqual(methods,expected.methods,`${id}: actual product effect sequence`);
 assert.equal(calls,expected.calls,`${id}: scripted model count`);
 assert.deepEqual(privateLines,[],`${id}: text reached bystander`);
 assert.deepEqual(shownLines,texts,`${id}: real shown receipts`);
 assert.ok(texts.every(text=>text.length<=limit),`${id}: class budget`);
 return {id,passed:true,texts:[...texts],methods:[...methods],calls};
}
