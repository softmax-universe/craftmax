import test from 'node:test';
import assert from 'node:assert/strict';
import {ROUTES,admit,markRendered,onReconnect} from '../commands.mjs';

test('supported routes are in-game, Deck HTTP and PTT; others refuse',()=>{
  assert.deepEqual([...ROUTES].sort(),['deck-http','in-game','ptt']);
  assert.equal(admit({route:'browser',text:'hi'}).code,'unsupported_route');
  assert.equal(admit({route:'deck-http',text:'  '}).code,'empty');
});

test('busy turns refuse without queueing or admitting a second command',()=>{
  const first=admit({route:'deck-http',text:'come here',busy:false});
  assert.equal(first.ok,true);assert.equal(first.admitted,true);assert.equal(first.rendered,false);
  const second=admit({route:'in-game',text:'stop',busy:true,pending:[first]});
  assert.equal(second.ok,false);assert.equal(second.code,'busy');
  assert.equal(second.queued,false);
});

test('reconnect marks in-flight commands uncertain and never replays them',()=>{
  const first=admit({route:'ptt',text:'hello',busy:false});
  const rendered=markRendered(first,first.id);
  assert.equal(rendered.rendered,true);
  const pending=admit({route:'deck-http',text:'build a wall',busy:false});
  const recovered=onReconnect([rendered,pending]);
  assert.deepEqual(recovered.map(c=>c.replay),[false,false]);
  assert.equal(recovered[0].status,'delivered');
  assert.equal(recovered[1].status,'uncertain');
  assert.equal(recovered[1].admitted,true);
  assert.equal(recovered[1].rendered,false);
});
