import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mountDaemonDeck } from '../coglet-router.mjs';

test('resident UI acknowledges real DOM insertion, late admission and reconnect without resending', async () => {
  const nodes = new Map(), listeners = {}, receipts = [], posts = [];
  const node = id => {
    if (!nodes.has(id)) nodes.set(id, {value:'', textContent:'', handlers:{}, addEventListener(k,f){this.handlers[k]=f;}});
    return nodes.get(id);
  };
  let admit, frame;
  const window = {crypto:{randomUUID}, addEventListener(){},
    requestAnimationFrame(fn){frame=fn;return 1;}, cancelAnimationFrame(){frame=null;},
    EventSource:class {addEventListener(k,f){listeners[k]=f;} close(){}},
    webkit:{messageHandlers:{craftmaxWorkspace:{postMessage(v){receipts.push(v);}}}}};
  mountDaemonDeck({window,document:{getElementById:node},mountVoice:()=>({cancel(){},reply(){}}),
    fetch:(_,options)=>{posts.push(JSON.parse(options.body));return new Promise(resolve=>{admit=()=>resolve({ok:true,json:async()=>({ok:true})});});}});
  node('input-kind').value='chat'; node('input').value='hello';
  node('chat-form').handlers.submit({preventDefault(){}});
  const id=posts[0].turn;
  listeners.chat({data:JSON.stringify({type:'chat',data:{id,role:'user',text:'hello'},sequence:1})});
  assert.notEqual(node('chat').textContent,'hello');
  assert.equal(receipts.at(-1).type,'admitted','SSE receipt is not DOM delivery before animation frame');
  frame();
  assert.equal(node('chat').textContent,'hello');
  assert.deepEqual(receipts.slice(-2),[{type:'admitted',id},{type:'rendered',id}]);
  admit(); await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(receipts.slice(-2),[{type:'admitted',id},{type:'rendered',id}], 'late HTTP admission remains rendered');
  node('input-kind').value='steer'; node('input').value='go left';
  node('chat-form').handlers.submit({preventDefault(){}});
  assert.equal(posts[1].turn,id,'steering intentionally reuses the active turn');
  admit(); await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(receipts.at(-1),{type:'admitted',id},'original chat render cannot acknowledge steering');
  listeners.chat({data:JSON.stringify({type:'chat',data:{id,role:'user',text:'go left'},sequence:2})});
  assert.deepEqual(receipts.at(-1),{type:'admitted',id},'steer SSE still waits for DOM insertion');
  frame();
  assert.deepEqual(receipts.at(-1),{type:'rendered',id});
  listeners.error(); assert.equal(receipts.at(-1).type,'lost');
  const snapshot={pid:123,sequence:2,retention:{scope:'daemon_process',per_panel:128},panels:{memory:[],spend:[],'build-plan':[],chat:[{data:{id,role:'user',text:'hello'}}]}};
  listeners.snapshot({data:JSON.stringify(snapshot)});
  assert.equal(posts.length,2,'snapshot hydrates DOM, never replays the command');
  assert.equal(node('chat').textContent,'hello');
  listeners['workspace.health']({data:JSON.stringify({status:{connected:false}})});
  assert.equal(receipts.at(-1).type,'health');
  listeners['fabric.disconnected']({data:JSON.stringify({type:'fabric.disconnected',data:{}})});
  assert.equal(receipts.at(-1).type,'lost');
});
