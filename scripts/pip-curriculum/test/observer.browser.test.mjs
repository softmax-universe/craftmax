import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {nativeSidecarHTML} from '../../../examples/aide-command-deck/ui.mjs';
import {openDeck} from '../../smoke-coglet/dom.mjs';
import {inspectPage} from '../ui-observer.mjs';

test('observer invokes S8 on real Flightdeck and checks JSON memory parity, goal and disclosure persistence',async t=>{
  const world={available:true,world:'test',landmarks:[{id:'house',name:'Oak cottage',fact:'Built beside the path',materials:['oak_planks'],complete:true}],builds:[]};
  const timeline={entries:[{id:'t1',at:1700000000000,category:'build',text:'Placed oak planks.',count:1}]};
  const overview={status:{connected:true,body:'pip'},state:{body:'pip'},memory:{world,'memory/timeline':{pip:timeline}},
    chat:[{id:'request',role:'user',body:'pip',text:'Please build me a cottage out of oak'}],
    coglets:[{name:'product',health:'healthy',status:'ready',code_revision:'recorded-build'}],
    native:{slow_loop:{active_goal:{title:'Build an oak cottage',status:'active'}},factory:{tasks:[]}},recent_events:[]};
  const server=http.createServer((req,res)=>{
    res.setHeader('content-type','application/json');
    if(req.url==='/') {
      res.setHeader('content-type','text/html');
      res.end(nativeSidecarHTML.replace('<script>',()=>'<script id="cm-boot-snapshot" type="application/json">'+JSON.stringify(overview)+'</script><script>'));
    } else if(req.url==='/api/overview')res.end(JSON.stringify(overview));
    else if(req.url==='/api/stream'){res.writeHead(204);res.end();}
    else res.end(JSON.stringify({layers:[]}));
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
  const deck=await openDeck(`http://127.0.0.1:${server.address().port}`);t.after(()=>deck.close());
  const result=await inspectPage(deck.page,{settleMs:50});
  assert.equal(result.checked,true,JSON.stringify(result.violations));
  for(const field of ['worldParity','timelineParity','goalSynthesized','detailsStable']) assert.equal(result[field],true,field+' '+JSON.stringify(result));
  assert.deepEqual(result.violations,[]);
  overview.native.slow_loop.active_goal.title='yes';
  overview.memory.world.landmarks[0].name='unknown';
  await deck.page.reload({waitUntil:'domcontentloaded'});
  const bad=await inspectPage(deck.page,{settleMs:50});
  assert.equal(bad.goalSynthesized,false);assert.equal(bad.checked,false);
  assert.ok(bad.violations.some(v=>v.check==='S8'));
});
