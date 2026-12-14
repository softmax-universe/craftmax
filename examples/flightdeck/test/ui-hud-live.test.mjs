import test from 'node:test';
import assert from 'node:assert/strict';
import {harness} from './ui-harness.mjs';
test('voice and status HUD share one in-place run; blank ends the run',async()=>{
  const h=harness(); await h.$('filter-hud').fire('click');
  h.event('hud.update',{body:'h_a',text:'🎙️ [->Pip] ▌'},1);
  const row=h.$('chat-list').firstChild;
  for(const [i,text] of ['🎙️ [->Pip] Build a unicorn sculpture.','Revising plan…'].entries()) {
    h.event('hud.update',{body:'h_a',text},i+2);
    assert.equal(h.$('chat-list').children.length,1);
    assert.equal(h.$('chat-list').firstChild,row);
    assert.match(row.textContent,new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
  }
  h.event('hud.update',{body:'h_a',text:''},4);
  assert.equal(h.$('chat-list').firstChild,row);
  h.event('hud.update',{body:'h_a',text:'Next run'},5);
  assert.equal(h.$('chat-list').children.length,2);
});
