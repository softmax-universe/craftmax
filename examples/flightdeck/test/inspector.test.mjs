import test from 'node:test';
import assert from 'node:assert/strict';
import {mountInspector} from '../inspector.mjs';
function fixture() {
  const nodes=new Map(), events=new Map();let available=650, observed;
  const sizes={'chat-form':220,'loop-strip':40,'mission-strip':70,'dock-toolbar':30,'dock-resizer':12};
  for(const id of ['inspector-dock','dock-toggle','workspace',...Object.keys(sizes)])nodes.set(id,{style:{},attrs:{},events:new Map(),setAttribute(k,v){this.attrs[k]=v;},addEventListener(k,fn){this.events.set(k,fn);},getBoundingClientRect(){return {height:id==='workspace'?available:sizes[id]??0};},setPointerCapture(id){this.pointer=id;}});
  const controller=mountInspector({document:{getElementById:id=>nodes.get(id)},window:{addEventListener:(k,fn)=>events.set(k,fn),ResizeObserver:class {constructor(fn){observed=fn;}observe(){}}}});
  return {controller,node:id=>nodes.get(id),fire(id,type,props={}){let prevented=false;nodes.get(id).events.get(type)?.({preventDefault(){prevented=true;},...props});return prevented;},shrink(){available=380;events.get('resize')();},growComposer(){sizes['chat-form']=300;observed();}};
}
test('toggle remembers expanded size; collapse never removes bottom chat',()=>{
  const h=fixture();assert.equal(h.controller.state().collapsed,true);
  h.fire('dock-toggle','click');assert.equal(h.node('dock-toggle').attrs['aria-expanded'],'true');
  h.controller.resize(180);h.fire('dock-toggle','click');assert.equal(h.node('inspector-dock').hidden,true);
  h.fire('dock-toggle','click');assert.equal(h.node('inspector-dock').style.height,'180px');
});
test('pointer drag clamps bounds, ignores foreign pointer, stops on up/cancel/lost capture',()=>{
  for(const end of ['pointerup','pointercancel','lostpointercapture']) {
    const h=fixture();h.fire('dock-resizer','pointerdown',{button:2,pointerId:1,clientY:0});
    h.fire('dock-resizer','pointermove',{pointerId:1,clientY:200});assert.equal(h.controller.state().collapsed,true);
    h.fire('dock-resizer','pointerdown',{button:0,pointerId:1,clientY:100});assert.equal(h.node('dock-resizer').pointer,1);
    h.fire('dock-resizer','pointermove',{pointerId:2,clientY:300});assert.equal(h.controller.state().collapsed,true);
    h.fire('dock-resizer','pointermove',{pointerId:1,clientY:250});assert.equal(h.controller.state().height,150);
    h.fire('dock-resizer',end,{pointerId:1});h.fire('dock-resizer','pointermove',{pointerId:1,clientY:900});assert.equal(h.controller.state().height,150);
    h.controller.resize(900);assert.equal(h.controller.state().height,196);
    h.shrink();assert.equal(h.controller.state().height,100);
  }
});
test('keyboard separator supports expand/collapse and bounded resize with ARIA',()=>{
  const h=fixture();
  for(const key of ['Enter',' ','ArrowDown','ArrowUp','Home','End'])assert.equal(h.fire('dock-resizer','keydown',{key}),true);
  assert.equal(h.node('dock-resizer').attrs['aria-valuenow'],'196');
  h.fire('dock-resizer','keydown',{key:'Home'});assert.equal(h.node('dock-resizer').attrs['aria-valuenow'],'0');
  h.controller.resize(NaN);assert.equal(h.controller.state().collapsed,true);
});
test('composer growth reclamps inspector without waiting for viewport resize',()=>{
  const h=fixture();h.controller.resize(900);h.growComposer();
  assert.equal(h.controller.state().height,116);
});
