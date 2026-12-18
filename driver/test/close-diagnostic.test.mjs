import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {execFileSync} from 'node:child_process';
import {WebSocketServer} from 'ws';
import {Connector} from '../src/client.mjs';

test('opt-in diagnostics correlate requests and closes without args, hello token or close reason',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'close-diag-'));
  const old=process.env.CRAFTMAX_CLOSE_DIAGNOSTIC;
  t.after(()=>{if(old===undefined) delete process.env.CRAFTMAX_CLOSE_DIAGNOSTIC; else process.env.CRAFTMAX_CLOSE_DIAGNOSTIC=old; rmSync(dir,{recursive:true,force:true});});
  process.env.CRAFTMAX_CLOSE_DIAGNOSTIC=join(dir,'client.jsonl');
  const s=new WebSocketServer({host:'127.0.0.1',port:0}); await once(s,'listening');
  t.after(async()=>{for(const w of s.clients) w.terminate(); await new Promise(r=>s.close(r));});
  s.on('connection',w=>w.on('message',b=>{const m=JSON.parse(b); w.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'done',code:'stopped',message:'',evidence:{cancelled:null}}}));}));
  const c=new Connector({url:`ws://127.0.0.1:${s.address().port}`,token:'SECRET',strict:false});
  await c.open(); await c.request('hello',{token:'HELLO_SECRET'}); await c.act('mc.stop','h_fixture',{private:'PRIVATE'},{id:'probe'});
  c.close(); await c.whenClosed();
  const text=readFileSync(process.env.CRAFTMAX_CLOSE_DIAGNOSTIC,'utf8'),rows=text.trim().split('\n').map(JSON.parse);
  assert.deepEqual(rows.map(r=>r.event),['request','terminal','client-close-call','client-closed']);
  assert.equal(new Set(rows.map(r=>r.connection)).size,1);
  assert.equal(rows[0].body,'h_fixture'); assert.equal(rows[1].code,'stopped'); assert.equal(rows[3].code,1000);
  assert.doesNotMatch(text,/SECRET|PRIVATE|private|reason|token/);
  process.env.CRAFTMAX_CLOSE_DIAGNOSTIC=dir; // Failed observation cannot break close.
  c.close();
});

test('pre-restart snapshots are unique, retain old bytes and audit identity, exclude fixture secrets',t=>{
  const root=mkdtempSync(join(tmpdir(),'close-capture-')); t.after(()=>rmSync(root,{recursive:true,force:true}));
  const state=join(root,'state'),out=join(root,'out');
  mkdirSync(join(state,'paper/plugins/CraftmaxAdapter'),{recursive:true});
  writeFileSync(join(state,'paper.log'),'old failed lifecycle');
  writeFileSync(join(state,'paper/plugins/CraftmaxAdapter/actions.jsonl'),'old terminal\n');
  writeFileSync(join(state,'adapter.token'),'SECRET');
  const script=new URL('../../demo/capture-close.py',import.meta.url);
  execFileSync('python3',[script.pathname,state,out,'pre-start']);
  writeFileSync(join(state,'paper.log'),'new restart');
  execFileSync('python3',[script.pathname,state,out,'failure']);
  const dirs=readdirSync(out); assert.equal(dirs.length,2);
  const first=join(out,dirs.find(d=>d.startsWith('pre-start')));
  assert.equal(readFileSync(join(first,'paper.log'),'utf8'),'old failed lifecycle');
  assert.equal(readFileSync(join(first,'actions.jsonl'),'utf8'),'old terminal\n');
  const manifest=JSON.parse(readFileSync(join(first,'manifest.json')));
  assert.equal(manifest.files.length,2); assert.ok(manifest.files.every(f=>f.inode>0 && f.size_copied>0));
  assert.deepEqual(readdirSync(first).sort(),['actions.jsonl','manifest.json','paper.log']);
});

test('CI enables diagnostics before boot only for WSS interaction and uploads only on failure',()=>{
  const workflow=readFileSync(new URL('../../.github/workflows/paper-soak.yml',import.meta.url),'utf8');
  const start=workflow.indexOf('  paper-conformance-shard:');
  const end=workflow.indexOf('  paper-golem:',start);
  const shard=workflow.slice(start,end);
  const enable=shard.indexOf('- name: Enable observation-only WSS interaction capture');
  assert.ok(enable>=0 && enable<shard.indexOf('- name: Start Paper with the adapter'));
  assert.match(shard.slice(enable),/if: matrix.transport == 'wss' && matrix.shard == 'interaction'/);
  assert.match(shard,/if: failure\(\) && matrix.transport == 'wss' && matrix.shard == 'interaction'\n        with:\n          name: wss-interaction-close-evidence/);
  const server=readFileSync(new URL('../../demo/server.sh',import.meta.url),'utf8');
  assert.ok(server.indexOf('"$HERE/capture-close.py"')<server.indexOf('> "$DIR/paper.log"'));
});
