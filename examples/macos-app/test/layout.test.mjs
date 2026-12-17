import test from 'node:test';
import assert from 'node:assert/strict';
import {arrange,dockRestore} from '../layout.mjs';

const screen={id:1,x:0,y:0,w:1920,h:1080};
const two=[{...screen},{id:2,x:1920,y:0,w:1280,h:800}];

test('denied Accessibility does not apply frames and reports an honest retry',()=>{
  const result=arrange({screens:[screen],deck:null,minecraft:null,
    accessibility:{granted:false,reason:'TCC denied'}});
  assert.equal(result.ok,false);
  assert.equal(result.state,'denied');
  assert.deepEqual(result.apply,[]);
  assert.match(result.detail,/Privacy & Security > Accessibility/);
});

test('missing or minimized Minecraft is reported; deck still layouts honestly',()=>{
  const missing=arrange({screens:[screen],accessibility:{granted:true},
    deck:{id:'deck',x:10,y:10,w:400,h:400},minecraft:null});
  assert.equal(missing.ok,true);
  assert.equal(missing.minecraft,'missing');
  assert.equal(missing.apply.length,1);
  assert.equal(missing.apply[0].id,'deck');
  const minimized=arrange({screens:[screen],accessibility:{granted:true},
    deck:{id:'deck'},minecraft:{id:'mc',minimized:true}});
  assert.equal(minimized.minecraft,'minimized');
  assert.ok(minimized.apply.some(step=>step.id==='mc' && step.unminimize));
});

test('side-by-side layout prefers the screen that already hosts Minecraft',()=>{
  const result=arrange({screens:two,accessibility:{granted:true},
    deck:{id:'deck'},minecraft:{id:'mc',x:2000,y:20,w:640,h:400}});
  assert.equal(result.ok,true);
  const mc=result.apply.find(step=>step.id==='mc');
  const deck=result.apply.find(step=>step.id==='deck');
  assert.ok(mc.x>=1920);assert.ok(deck.x>=1920);
  assert.ok(deck.x+deck.w<=mc.x+1 || mc.x+mc.w<=deck.x+1);
});

test('Dock activation restores both windows without inventing a missing Minecraft',()=>{
  const previous=arrange({screens:[screen],accessibility:{granted:true},
    deck:{id:'deck'},minecraft:{id:'mc',minimized:true}});
  const restored=dockRestore(previous,{screens:[screen],accessibility:{granted:true},
    deck:{id:'deck',minimized:true},minecraft:{id:'mc',minimized:true}});
  assert.equal(restored.apply.filter(step=>step.unminimize).length,2);
  const gone=dockRestore(previous,{screens:[screen],accessibility:{granted:true},
    deck:{id:'deck'},minecraft:null});
  assert.equal(gone.minecraft,'missing');
  assert.equal(gone.apply.some(step=>step.id==='mc'),false);
});
