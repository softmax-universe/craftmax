// behavior: driver-cli.usage-errors-explained
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const cli=fileURLToPath(new URL('../bin/craftmax-drive.mjs',import.meta.url));
const secret='fixture-secret-token';

// A TCP listener that drops every connection, so the runtime failure is real
// and any contact made by a usage error is counted.
async function fixture(t) {
  const dir=mkdtempSync(join(tmpdir(),'drive-cli-'));
  let connections=0;
  const server=createServer(socket=>{connections++;socket.destroy();});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(async()=>{await new Promise(r=>server.close(r));rmSync(dir,{recursive:true,force:true});});
  const tokenFile=join(dir,'adapter.token');writeFileSync(tokenFile,`${secret}\n`);
  const port=String(server.address().port);
  const env={PATH:process.env.PATH,HOME:dir,MC_HOST:'127.0.0.1',ADAPTER_PORT:port,ADAPTER_TOKEN_FILE:tokenFile};
  const run=(args,extra={})=>new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,[cli,...args],{env:{...env,...extra},timeout:10000});
    let out='',err='';child.stdout.on('data',b=>out+=b);child.stderr.on('data',b=>err+=b);
    child.once('error',reject);child.once('close',code=>resolve({code,out,err}));
  });
  return {run,dir,port,tokenFile,connections:()=>connections};
}

test('drive names the missing or invalid argument and exits 2 without connecting',async t=>{
  const f=await fixture(t);
  for(const [args,message] of [
    [['mc.goto'],/missing BODY/],
    [['mc.goto','h_x','{"x":1}'],/\/params\/args must have required property 'y'/],
    [['mc.stop','h_x','{'],/JSON_ARGS is not valid JSON/],
    [['mc.stop','h_x','{}','10','extra'],/too many arguments/],
    [[],/missing OP/],
  ]) {
    // An unreadable token file shows that no credential is read first.
    const r=await f.run(args,{ADAPTER_TOKEN_FILE:join(f.dir,'absent')});
    assert.equal(r.code,2,r.err);assert.equal(r.out,'');
    assert.match(r.err,message);
    assert.match(r.err,/\nusage: craftmax-drive helpers \| OP BODY JSON_ARGS \[DEADLINE_S\]\n$/);
  }
  assert.equal(f.connections(),0);
});

test('drive runtime failures exit 1 and print no endpoint, token or token file',async t=>{
  const f=await fixture(t);
  for(const [args,extra] of [
    [['helpers'],{}],
    [['mc.stop','h_x'],{}],
    [['mc.stop','h_x'],{ADAPTER_TOKEN_FILE:join(f.dir,'absent')}],
    [['mc.stop','h_x'],{CRAFTMAX_PROXY_URL:`ws://user:${secret}@127.0.0.1:${f.port}/#bad`}],
  ]) {
    const r=await f.run(args,extra);
    assert.equal(r.code,1,r.err);assert.equal(r.out,'');
    assert.match(r.err,/^craftmax-drive: failed \([^\n]*details suppressed[^\n]*\)\n$/);
    for(const hidden of [secret,'127.0.0.1',f.port,f.dir]) assert.ok(!r.err.includes(hidden),r.err);
  }
  assert.ok(f.connections()>0);
});
