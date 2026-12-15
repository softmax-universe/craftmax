// Controlled native hosts/transport: admission proof, not live Minecraft execution.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nativeDeck } from '../native-deck.mjs';
import { ownerCanWork } from '../owner-work.mjs';

for (const [online, away_work, expected] of [[true,'off',true],[false,'on',true],
  [false,'off',false],[false,undefined,false],[undefined,'on',false],[false,true,false]]) {
  test(`work presence ${online}/${away_work}`, () => assert.equal(ownerCanWork({online,away_work}), expected));
}

for (const discovery of [true, false]) test(`offline away owner admits Flightdeck chat and controls (discovery=${discovery})`, async t => {
  const directory = mkdtempSync(join(tmpdir(), 'away-deck-'));
  const connector = new EventEmitter(), calls = [], requests = [], errors = [];
  connector.routes = new Map([['h_pip', {server:'paper', generation:1}]]);
  connector.act = async (op, body, args, options) => {
    assert.equal(options.admit()(), true);
    calls.push(op);
    return {source:'adapter',result:{status:'done',code:op === 'mc.stop' ? 'stopped' : 'queried'}};
  };
  const deck = await nativeDeck({env:{LLM_MODEL:'test'}, directory, connector,
    ...(discovery ? {} : {body:'h_pip'}), owner:'p_owner',
    sidecar:{thread:'away',view:{},emit(){},projectPresence(){},error(e){errors.push(e.message);}},
    modelPort:{dispatch(){assert.fail('unexpected model');}},
    createHost({onOutput}){return {boot:async()=>{},close(){},trace:()=>[],async event(guest,event){
      if(event.kind === 'user.request') {
        requests.push(event.payload);
        onOutput({guest:'face',type:'speech.speak_chunk',action:{id:'a'.repeat(32),
          correlation_id:event.correlation_id,args:{text:'Working from Flightdeck.'}}});
      }
    }};},
  });
  t.after(async()=>{await deck.close();rmSync(directory,{recursive:true,force:true});});
  let seq=0;
  const notify=(method,data)=>connector.emit('notification',{server:'paper',message:{method,
    params:{body:'h_pip',seq:++seq,data}}});
  const owner={player:'p_owner',online:false,away_work:'on',data_class:'adult'};
  notify('body.appeared',{owner});
  // Let auto-selection finish before controls; no owner client is connected.
  await new Promise(setImmediate);
  assert.equal(deck.isLive('h_pip'),true);
  assert.equal((await deck.controls.chat('Keep building.')).accepted,true);
  await new Promise(setImmediate);
  assert.equal(requests.length,1);
  assert.ok(!calls.includes('mc.reply'),'offline speech remains in Flightdeck, not Minecraft');
  const product=deck.products.get('h_pip'), epoch=product.epoch;
  notify('mc.state',{owner});
  assert.equal(deck.products.get('h_pip'),product);
  assert.equal(product.current(epoch),true,'offline tick does not revoke active work');
  notify('body.appeared',{owner:{...owner,online:true}});
  notify('body.appeared',{owner});
  assert.equal(deck.products.get('h_pip'),product,'presence-only announcement retains the host');
  assert.equal(product.current(epoch),true);
  assert.throws(()=>deck.controls.action('mc.follow',{player:'p_owner'}),/online owner/);
  assert.equal(deck.textContext('h_pip').policy.owner_online,false,'work is not Minecraft presence');
  assert.equal(deck.textContext('h_pip').policy.reply_allowed,false);
  assert.equal(deck.controls.action('mc.query',{what:'inventory'}).accepted,true);
  await new Promise(setImmediate);
  assert.ok(calls.includes('mc.query'));
  assert.equal((await deck.controls.cancel()).paused,true);
  notify('body.stopped',{reason:'owner_stop',stop_epoch:'stop-1'});
  assert.equal(deck.isLive('h_pip'),false);
  notify('mc.state',{owner:{...owner,stop_epoch:'wrong'}});
  assert.equal(deck.isLive('h_pip'),false);
  notify('mc.state',{owner:{...owner,stop_epoch:'stop-1'}});
  assert.equal(deck.isLive('h_pip'),true,'same-route Stop epoch reconciles offline');
  notify('mc.state',{owner:{...owner,away_work:'off'}});
  assert.equal(deck.isLive('h_pip'),false);
  await assert.rejects(deck.controls.chat('No permission.'),/not live/);
  assert.deepEqual(errors, ['Turn ended: no_progress'], 'incomplete fixture turn reports its typed terminal');
});
