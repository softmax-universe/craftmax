import {inspectorAssets} from '../../../examples/flightdeck/ui-inspector.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {nativeSidecarHTML} from '../../../examples/flightdeck/ui.mjs';
import {openDeck} from '../../smoke-coglet/dom.mjs';
import {inspectPage} from '../ui-observer.mjs';

test('observer invokes S8 on real Flightdeck and checks JSON memory parity, goal and disclosure persistence',async t=>{
  const world={available:true,world:'test',landmarks:[{id:'house',name:'Oak cottage',fact:'Built beside the path',materials:['oak_planks'],complete:true}],builds:[]};
  const timeline={entries:[{id:'t1',at:1700000000000,category:'build',text:'Placed oak planks.',count:1}]};
  const overview={status:{connected:true,body:'pip'},state:{body:'pip'},memory:{world,'memory/timeline':{pip:timeline}},
    chat:[{id:'request',role:'user',body:'pip',text:'Please build me a cottage out of oak'}],
    coglets:[{name:'product',health:'healthy',status:'ready',code_revision:'recorded-build'},
      {name:'memory/world',health:'projected',available:false}],
    native:{slow_loop:{active_goal:{title:'Build an oak cottage',status:'active'}},factory:{tasks:[]}},recent_events:[]};
  const server=http.createServer((req,res)=>{
    const asset = inspectorAssets(req.url);
    if (asset) { res.writeHead(200,{'content-type':asset[0]}); res.end(asset[1]); return; }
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
test('failed navigation closes browser and allows bounded process exit',async()=>{
  const server=http.createServer();
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const url=`http://127.0.0.1:${server.address().port}`;
  await new Promise(r=>server.close(r));
  const code=`import {inspectUI} from './scripts/pip-curriculum/ui-observer.mjs';
    try {await inspectUI(${JSON.stringify(url)});process.exitCode=2;}catch(e){console.error(e.message);}`;
  const child=spawn(process.execPath,['--input-type=module','-e',code],{stdio:['ignore','ignore','pipe']});
  let stderr='';child.stderr.on('data',d=>stderr+=d);
  const timer=setTimeout(()=>child.kill('SIGTERM'),8000);
  try {
    const [status,signal]=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',(...args)=>resolve(args));});
    assert.equal(signal,null,'navigation leaked browser handles: '+stderr);
    assert.equal(status,0,stderr);assert.match(stderr,/ERR_CONNECTION_REFUSED/);
  } finally {clearTimeout(timer);}
});