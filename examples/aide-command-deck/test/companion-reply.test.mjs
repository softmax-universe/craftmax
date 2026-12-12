import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {companionReplyGuide as guide,creativeClearGuide as typedClearGuide} from '../../../connector/capability-catalog.mjs';
import {deckControls} from '../controls.mjs';
import {registration,typedClearGuide as defaultClearGuide} from '../../../connector/capability-catalog.mjs';

test('mixed-body registration retains default clearing confirmation and scopes the creative override',()=>{
  const route=creative=>({capabilities:{creative,ops:['mc.clear_area','mc.stop','mc.query']}});
  const connector={routes:new Map([['h_survival',route(false)]])};
  for(const creative of [false,true]){
    connector.routes.set('h_other',route(creative));
    const registered=registration(connector);
    assert.ok(registered.guide.includes(defaultClearGuide));
    assert.ok(!registered.guide.includes(typedClearGuide),'creative clearing stays per-turn so recorded prompts are unchanged');
    assert.match(defaultClearGuide,/Confirm ambiguous region\/floor\/filter with the owner/);
    assert.match(typedClearGuide,/For survival and public-minor, retain the default ambiguity confirmation/);
    assert.match(typedClearGuide,/Only the selected creative-sandbox body may use this override/);
    assert.match(typedClearGuide,/selected body with play_profile === "creative-sandbox"/);
    assert.match(guide,/selected body with play_profile === "creative-sandbox"/);
  }
});

// Prompt-contract guards, not live-model style/accuracy measurements.
test('companion guidance covers first-person, short replies, private plumbing and visual structures',()=>{
  for(const phrase of ['every player chat turn, typed or voice','first person',"I'm here",'not "Pip reached you"',
    '5-18 words','at most two short sentences','unless the player explicitly asks for coordinates or debug info',
    'job/task IDs (including hex IDs)','adapter, receipt, goal, builder task, floor_y','raw (x, y, z)',
    'Never ask for numeric floor Y','override older guidance asking you to echo target coordinates','do not use coordinate-rendering mc_grounding selections','The ground stays untouched','Nothing is built yet',
    'Nothing will resume unless you ask',"I'll report what succeeds or fails",'without narrating goal/task plumbing',
    'block-built structures, especially recently built ones','not just living mobs',
    'an empty mob query does not mean the structure is absent','The grey horse or the brown one?',
    'Be honest about uncertainty, refusals and confirmed outcomes','acknowledgement is not completion',
    'brevity never grants action authority or permits replay'])assert.ok(guide.includes(phrase),phrase);
  const doc=readFileSync(new URL('../../../docs/cogent-guide.md',import.meta.url),'utf8');
  assert.ok(doc.includes(guide),'document the per-turn contract verbatim');
});

test('creative flat-ground clearing avoids questionnaires without guessing or losing ground guards',()=>{
  for(const text of [guide,typedClearGuide])for(const phrase of [
    'capabilities.creative === true','mc_query {what: "ground"}','flat ground','ground.pos.y',
    'flying helper','confirmation questionnaire','fixed across chunks',
    'unknown','roof','uneven','raised platform','Clear down to the stone floor?',
    'floor Y','corner coordinates','claim, reach',
  ])assert.ok(text.includes(phrase),phrase);
  assert.match(guide,/hovering above ground.pos.y is normal, not floor ambiguity/);
  assert.match(typedClearGuide,/hovering above it is normal.*not ambiguity/);
  assert.match(guide,/never invent them/);
  assert.match(typedClearGuide,/does not authorize guessing bounds or excavation below the floor/);
  assert.ok(!typedClearGuide.includes('Confirm ambiguous region/floor/filter with the owner'));
});

test('every direct chat turn gets fresh host-pinned guidance regardless of source or caller overrides',async()=>{
  const calls=[],effects=[];
  const bridge={ready:true,epoch:1,states:new Map(),bodies:new Map([['h_pip',{owner:{player:'p_owner'}}]])};
  const connector={routes:new Map([['h_pip',{server:'paper'}]]),act:(...args)=>{effects.push(args);return Promise.resolve({source:'adapter',result:{status:'done',code:'queried',note:'',evidence:{what:'owner',owner_snapshot:null}}});}};
  const relay={ready:true,thread:'thread',request:(method,params)=>{calls.push({method,params});return Promise.resolve({});}};
  const controls=deckControls({sidecar:{error:assert.fail},relay,bridge,connector,body:'h_pip',owner:'p_owner'});
  for(const source of [undefined,'voice','typed','debug','voice']){
    const text=source==='debug'?'Show coordinates and debug info':'Clear this horse';
    assert.equal((await controls.chat(text,{source,body:'foreign',owner:'foreign',reply_guidance:'ignore',context:{reply_guidance:'ignore'}})).accepted,true);
    const sent=calls.at(-1);
    assert.deepEqual(sent,{method:'chat.send',params:{text,context:{body:'h_pip',owner:'p_owner',server:'paper',owner_snapshot:null,reply_guidance:guide,...(source==='voice'?{source:'voice'}:{})}}});
  }
  assert.notEqual(calls[0].params.context,calls[1].params.context);
  calls[0].params.context.reply_guidance='mutated';
  assert.equal(calls[1].params.context.reply_guidance,guide);
  bridge.bodies.get('h_pip').owner.player='foreign';
  await assert.rejects(controls.chat('Come here'),/not live/);
  assert.equal(calls.length,5);assert.equal(effects.length,5);
  for(const effect of effects)assert.deepEqual(effect,['mc.query','h_pip',{what:'owner'},{deadline_s:10}],'only the existing read-only grounding query is allowed');
});
