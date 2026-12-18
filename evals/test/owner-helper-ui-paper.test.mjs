import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fixture, until, sleep} from '../../driver/conformance/fixture.mjs';
import {PlayerOwner} from '../owner/player.mjs';
import {HelperUI} from '../owner/helper-ui.mjs';

// Opt-in means prerequisites are mandatory: no catch-and-skip or mock fallback.
test('scripted owner clicks a real helper and chooses exactly one server-owned job',
  {skip:process.env.CRAFTMAX_REAL_OWNER !== '1',timeout:60000},async t=>{
    const f=await fixture(t);
    const menu={title:'Scripted jobs',items:[{slot:5,icon:'minecraft:chest',label:'Haul exactly',job:'haul',params:{count:3}}]};
    const ui=new HelperUI({helper:f.body,entityUuid:f.e.uuid,menu,timeoutMs:5000});
    t.after(()=>ui.invalidate());
    const owner=new PlayerOwner({}, {helperUI:ui}); owner.client=f.o;
    const clicked=()=>f.c.next(m=>m.method==='mc.clicked' && m.params.body===f.body);
    const noChoice=()=>assert.rejects(f.c.next(m=>m.method==='menu.chosen',{timeoutMs:350}),/no matching message/);
    async function openOnClick() {
      const click=clicked();
      const input=owner.clickHelper({helper:f.body});
      // Attach both error handlers before waiting for the server receipt.
      input.catch(()=>{});
      const event=await click;
      assert.equal(event.params.data.player,f.data.owner.player);
      const result=await f.c.act('menu.open',f.body,menu);
      assert.equal(result.result.code,'menu_opened');
      await input; return f.o.bot.currentWindow;
    }
    await assert.rejects(owner.clickHelper({helper:'foreign'}),/foreign/);
    const absent=new HelperUI({helper:f.body,entityUuid:'00000000-0000-0000-0000-000000000000',menu});
    await assert.rejects(absent.clickHelper(owner,{helper:f.body}),/absent/);
    const aborted=new AbortController();aborted.abort(new Error('cancelled'));
    await assert.rejects(owner.clickHelper({helper:f.body},{signal:aborted.signal}),/cancelled/);
    await assert.rejects(owner.chooseMenu({job:'haul'}),/stale/);
    await openOnClick();
    await owner.chooseMenu({job:'haul'});
    const chosen=await f.c.next(m=>m.method==='menu.chosen');
    assert.equal(chosen.params.body,f.body);
    assert.equal(chosen.params.data.player,f.data.owner.player);
    assert.equal(chosen.params.data.job,'haul');
    assert.deepEqual(chosen.params.data.params,{count:3});
    await until(()=>!f.o.bot.currentWindow);
    await assert.rejects(owner.chooseMenu({job:'haul'}),/stale/);
    await noChoice();
    await openOnClick();
    await f.c.act('menu.open',f.body,{...menu,title:'Replacement'});
    await until(()=>!ui.bound);
    await assert.rejects(owner.chooseMenu({job:'haul'}),/stale/);
    await noChoice();
    f.o.bot.closeWindow(f.o.bot.currentWindow);await sleep(100);
    const old=await openOnClick();
    f.o.bot.closeWindow(old);await until(()=>!ui.bound);
    await assert.rejects(owner.chooseMenu({job:'haul'}),/stale/);
    await noChoice();
    assert.equal(f.o.bot.inventory.items().length,0);
    assert.deepEqual(f.c.violations,[]);
  });
