import test from 'node:test';
import assert from 'node:assert/strict';
import { Sidecar } from '../sidecar.mjs';

for (const capped of [false, true]) {
  test(`multi-line shown reply emits once, capped=${capped}`, () => {
    const s = new Sidecar(); s.pinThread('native');
    const frames = [];
    s.clients.add({ writableLength: 0, write(frame) { frames.push(frame); return true; }, end() {} });
    const text = 'The first floor is ready.\n\nI am adding the next floor.';
    const shown = capped ? 'The first floor is ready.' : text.replace(/\s+/g, ' ');
    s.shown({id:'face:1',thread:'native',role:'cogent',body:'h_pip',text:shown,source:'adapter',
      ...(capped ? {conversation_text:text} : {})});
    assert.equal(s.view.chat.length, 1);
    assert.equal(s.view.chat[0].text, capped ? text : shown);
    assert.equal(s.view.chat[0].receipt, !capped);
    assert.equal(s.view.chat[0].shown_text, capped ? shown : undefined);
    assert.equal(frames.filter(f => f.includes('event: chat.message')).length, 1);
    s.close();
  });
}
test('ordinary chat cannot forge exact shown text metadata', () => {
  const s = new Sidecar(); s.pinThread('native');
  s.emit('chat.message', {id:'fake',thread:'native',role:'cogent',text:'hi',shown_text:'forged',conversation_text:'forged',receipt:true});
  assert.equal(s.view.chat[0].shown_text, undefined);
  assert.equal(s.view.chat[0].conversation_text, undefined);
  assert.equal(s.view.chat[0].receipt, undefined);
  s.close();
});
