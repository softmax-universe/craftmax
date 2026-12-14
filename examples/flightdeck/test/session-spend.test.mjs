import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createUsageLogger,DEFAULT_PRICES,estimateCost} from '../../../minds/model-port/usage.js';
import {OPENAI_MODELS,OPENROUTER_MODELS} from '../native-models.mjs';
import {Sidecar} from '../sidecar.mjs';
import {harness,fixture} from './ui-harness.mjs';

test('catalog pricing covers cached tokens, tiers, provider costs and JSONL/SSE groups',t=>{
  for(const [provider,models] of [['openai',OPENAI_MODELS],['openrouter',OPENROUTER_MODELS]])
    for(const model of models)assert.ok(estimateCost({prompt_tokens:1000,cached_tokens:500,completion_tokens:100},DEFAULT_PRICES[`${provider}:${model}`])>0,model);
  assert.equal(estimateCost({prompt_tokens:1000000,cached_tokens:500000,completion_tokens:1000000},DEFAULT_PRICES['openrouter:openai/gpt-6.3-astra']),68.4);
  const dir=mkdtempSync(join(tmpdir(),'spend-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const path=join(dir,'usage.jsonl');const meter=createUsageLogger({path,timers:false,log(){}});
  const sidecar=new Sidecar();sidecar.attachUsage(meter);t.after(()=>sidecar.close());
  const events=[];sidecar.clients.add({write:frame=>{events.push(frame);return true;},end(){}});
  for(const coglet of ['fast','slow','face','factory','voice/cleaner','memory/summary'])meter.record({coglet,provider:'openai',model:'gpt-5.4-nano',billing_mode:'api',
    usage:{prompt_tokens:1000,prompt_tokens_details:{cached_tokens:500},completion_tokens:100,completion_tokens_details:{reasoning_tokens:0}}});
  const snap=sidecar.snapshot().spend;
  const live = JSON.parse(events.at(-1).split('data: ')[1]).data;
  assert.equal(live.cumulative.completion_tokens,600);
  assert.equal(snap.completion_tokens,600);
  const ui=harness({boot:fixture()});ui.event('usage.update',live);
  assert.equal(ui.$('spend').textContent,'$0.00 · 6.6k tok');
  assert.equal(snap.calls,6);assert.ok(Math.abs(snap.usd-6*0.000235)<1e-12);
  assert.equal(snap.by_model['gpt-5.4-nano'].calls,6);assert.equal(snap.by_coglet['voice/cleaner'].calls,1);assert.equal(snap.by_role.voice.calls,1);
  assert.ok(events.some(frame=>frame.includes('event: usage.update')&&frame.includes('by_model')));
  const rows=readFileSync(path,'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(rows.length,6);assert.equal(rows[5].cumulative.by_coglet['memory/summary'].cached_tokens,500);
  const row=meter.record({provider:'openrouter',model:'openai/gpt-6.3-astra',billing_mode:'api',usage:{cost:0.42}});
  assert.equal(row.estimated_usd,0.42);
});
test('spend badge renders snapshot, live SSE and safe coglet/model breakdown',async()=>{
  const boot=fixture();boot.spend={usd:0.42,prompt_tokens:80000,completion_tokens:4000,calls:2,
    by_coglet:{'voice/cleaner':{usd:0.1,calls:1,prompt_tokens:4,cached_tokens:2,completion_tokens:1}},
    by_model:{'<img src=x>':{usd:0.32,calls:1}},by_role:{fast:{usd:0.42,calls:2}}};
  const h=harness({boot});assert.equal(h.$('spend').textContent,'$0.42 · 84k tok');
  await h.$('spend').fire('click');assert.equal(h.$('spend-popover').hidden,false);
  assert.match(h.$('spend-breakdown').textContent,/voice\/cleaner/);assert.equal(h.$('spend-breakdown').querySelectorAll('table')[1].querySelector('tbody').children[0].children[4].textContent,'2');
  assert.match(h.$('spend-breakdown').textContent,/<img src=x>/);
  h.event('usage.update',{cumulative:{...boot.spend,usd:0.5,calls:3,unknown_cost_calls:1}});
  assert.equal(h.$('spend').textContent,'$0.50 · 84k tok + ?');
});
test('cost-only receipts show missing token coverage in every grouped view',()=>{
  const meter=createUsageLogger({timers:false,log(){}});
  const row=meter.record({coglet:'face',provider:'openrouter',model:'anthropic/claude-haiku-5.5',usage:{cost:0.02}});
  for(const group of [row.cumulative.by_role.face,row.cumulative.by_coglet.face,row.cumulative.by_model['anthropic/claude-haiku-5.5']])assert.equal(group.unknown_usage_calls,1);
  const h=harness({boot:{...fixture(),spend:row.cumulative}});
  assert.equal(h.$('spend').textContent,'$0.02 · 0 tok + ?');
  for (const table of h.$('spend-breakdown').querySelectorAll('table')) {
    const flag=table.querySelector('.spend-flag');
    assert.equal(flag.textContent,'tok? 1');
    assert.equal(flag.getAttribute('aria-label'),'1 calls missing token usage');
  }
});
test('spend tables align compact numeric cells and retain full names and exact values',()=>{
  const name='model/very-long-name-with-<unsafe>-markup-and-a-long-version-suffix';
  const value={usd:7.0821,calls:40,prompt_tokens:667748,cached_tokens:7100,completion_tokens:10119};
  const boot={...fixture(),spend:{...value,by_role:{fast:value},by_coglet:{'voice/cleaner':value},by_model:{[name]:value}}};
  const h=harness({boot});
  const root=h.$('spend-breakdown'), tables=root.querySelectorAll('table');
  assert.equal(root.querySelectorAll('dl').length,0);
  assert.equal(tables.length,3);
  assert.equal(h.$('spend-summary').children[0].textContent,'$7.08 · 678k tok · 40 calls');
  for(const [i,table] of tables.entries()) {
    assert.equal(table.getAttribute('aria-label'),['By role','By coglet','By model'][i]);
    assert.deepEqual(table.querySelector('thead').children[0].children.map(cell=>cell.textContent),['Name','Cost','Calls','Input','Cached','Output']);
    assert.ok(table.querySelector('thead').children[0].children.every(cell=>cell.getAttribute('scope')==='col'));
    const cells=table.querySelector('tbody').children[0].children;
    assert.deepEqual(cells.slice(1).map(cell=>cell.textContent),['$7.08','40','667.7k','7.1k','10.1k']);
    assert.equal(cells[0].getAttribute('scope'),'row');
    assert.equal(cells[3].title,'667748');
    assert.equal(table.querySelectorAll('.spend-flag').length,0);
  }
  const modelName=tables[2].querySelector('tbody').children[0].children[0];
  assert.equal(modelName.textContent,name); assert.equal(modelName.title,name); assert.equal(modelName.children.length,0);
  const flagged={...value,cached_tokens:0,unknown_cost_calls:3,unknown_usage_calls:2};
  h.event('usage.update',{cumulative:{...boot.spend,unknown_cost_calls:3,by_role:{fast:flagged,slow:value}}});
  const table=root.querySelector('table'), rows=table.querySelector('tbody').children;
  assert.equal(table.querySelector('thead').children[0].children.at(-1).textContent,'Coverage');
  assert.equal(rows[0].children[4].textContent,'0');
  assert.deepEqual(rows[0].querySelectorAll('.spend-flag').map(flag=>[flag.textContent,flag.title]),[['$? 3','3 unpriced calls'],['tok? 2','2 calls missing token usage']]);
  assert.equal(rows[1].children.length,7); assert.equal(rows[1].querySelectorAll('.spend-flag').length,0);
  h.event('usage.update',{cumulative:boot.spend});
  assert.equal(root.querySelector('table').querySelector('thead').children[0].children.length,6);
  assert.equal(h.$('spend-summary').querySelectorAll('.spend-flag').length,0);
});
test('empty spend still renders three labeled tables with no coverage noise',()=>{
  const h=harness();
  for(const table of h.$('spend-breakdown').querySelectorAll('table')) {
    assert.equal(table.querySelector('tbody').children.length,0);
    assert.equal(table.querySelector('thead').children[0].children.length,6);
  }
  assert.equal(h.$('spend-summary').textContent,'$0.00 · 0 tok · 0 calls');
});
