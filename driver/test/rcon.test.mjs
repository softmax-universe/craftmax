import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import {spawnSync,spawn} from 'node:child_process';
import {once} from 'node:events';
import { Rcon } from '../src/rcon.mjs';

/** A fake Minecraft RCON server: checks the password, echoes commands, answers unknown types like vanilla. */
function fakeServer(password, {rejectPipelining = false, disconnectOn = 0} = {}) {
  const server = net.createServer((sock) => {
    let buf = Buffer.alloc(0);
    let responsePending = false;
    const send = (id, type, body) => {
      const b = Buffer.from(body, 'utf8');
      const p = Buffer.alloc(14 + b.length);
      p.writeInt32LE(10 + b.length, 0); p.writeInt32LE(id, 4); p.writeInt32LE(type, 8); b.copy(p, 12);
      sock.write(p);
    };
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 4 && buf.length >= 4 + buf.readInt32LE(0)) {
        const len = buf.readInt32LE(0), id = buf.readInt32LE(4), type = buf.readInt32LE(8);
        const body = buf.toString('utf8', 12, 4 + len - 2);
        buf = buf.subarray(4 + len);
        if (type === disconnectOn) { sock.destroy(); return; }
        if (type === 3) send(body === password ? id : -1, 2, '');
        else if (type === 2) {
          const reply = () => {
            responsePending = false;
            if (sock.destroyed) return;
            if (body === 'long') { send(id, 0, 'a'.repeat(4096)); send(id, 0, 'b'); }
            else send(id, 0, body === 'empty' ? '' : `ran ${body}`);
          };
          responsePending = true;
          if (rejectPipelining) setTimeout(reply, 25); else reply();
        } else if (rejectPipelining && responsePending) sock.destroy();
        else send(id, 0, `Unknown request ${type.toString(16)}`);
      }
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

test('fixture closes acquired RCON when owner join fails (process exits without watchdog)',{timeout:10000},async t=>{
  const server=await fakeServer('fixture-test');
  t.after(()=>server.close());
  // Keep the failure endpoint owned: a released "unused" port can be claimed
  // by another parallel test before the child connects.
  const unavailable=net.createServer(socket=>{
    socket.on('error',()=>{});
    socket.on('data',()=>socket.destroy());
  });
  await new Promise(resolve=>unavailable.listen(0,'127.0.0.1',resolve));
  t.after(()=>unavailable.close());
  const port=unavailable.address().port;
  // This is an independent test process, not a child of Node's binary reporter.
  const env={...process.env,MC_HOST:'127.0.0.1',MC_PORT:String(port),RCON_PORT:String(server.address().port),RCON_PASSWORD:'fixture-test'};
  delete env.NODE_TEST_CONTEXT;
  const fixtureURL=new URL('../conformance/fixture.mjs',import.meta.url).href;
  const child=spawn(process.execPath,['--input-type=module','-e',
    `import {test} from 'node:test'; import {fixture} from ${JSON.stringify(fixtureURL)}; test('expected owner failure',fixture);`],
    {env,stdio:['ignore','pipe','pipe']});
  let output='';child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>output+=b);
  const timer=setTimeout(()=>child.kill('SIGKILL'),5000);t.after(()=>{clearTimeout(timer);child.kill('SIGKILL');});
  const [code,signal]=await once(child,'exit');
  assert.equal(signal,null,output);
  assert.equal(code,1,output);
  assert.match(output,/Owner disconnected before spawn/);
});

for (const disconnectOn of [2, 200]) test(`disconnect during RCON ${disconnectOn === 2 ? 'command' : 'marker'} clears its long timer`, async t => {
  const server = await fakeServer('pw', {disconnectOn});
  t.after(() => server.close());
  const module = new URL('../src/rcon.mjs', import.meta.url).href;
  const child = spawn(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import {Rcon} from ${JSON.stringify(module)};
    const r = await Rcon.connect({port:${server.address().port},password:'pw',timeoutMs:10000});
    await assert.rejects(r.run('list'), /connection closed/);
  `], {stdio:['ignore','ignore','pipe']});
  let output = ''; child.stderr.on('data', b => output += b);
  const timer = setTimeout(() => child.kill('SIGKILL'), 750);
  t.after(() => { clearTimeout(timer); child.kill('SIGKILL'); });
  const [code, signal] = await once(child, 'exit');
  assert.equal(signal, null, output || 'RCON timeout retained after disconnect');
  assert.equal(code, 0, output);
});

test('runs commands in order and joins split responses', async () => {
  const server = await fakeServer('pw');
  const r = await Rcon.connect({ port: server.address().port, password: 'pw' });
  const [a, b, long] = await Promise.all([r.run('list'), r.run('time set day'), r.run('long')]);
  assert.equal(a, 'ran list');
  assert.equal(b, 'ran time set day');
  assert.equal(long, 'a'.repeat(4096) + 'b');
  r.close();
  server.close();
});

test('waits for command output before marker, including empty and multipart replies', async t => {
  const server = await fakeServer('pw', {rejectPipelining:true});
  t.after(() => server.close());
  const r = await Rcon.connect({port:server.address().port,password:'pw',timeoutMs:500});
  t.after(() => r.close());
  // Force same-turn writes into one TCP write, reproducing Paper's strict
  // one-request-per-read parser instead of depending on host TCP timing.
  r.sock.cork();
  setImmediate(() => r.sock.uncork());
  assert.deepEqual(await Promise.all([r.run('list'),r.run('empty'),r.run('long')]),
    ['ran list','','a'.repeat(4096)+'b']);
});

test('refuses a wrong password', async () => {
  const server = await fakeServer('pw');
  await assert.rejects(Rcon.connect({ port: server.address().port, password: 'nope' }), /wrong password/);
  server.close();
});

for (const cancel of [false,true]) test(`silent RCON auth ${cancel?'abort':'timeout'} destroys its socket`,async t=>{
  let peer;
  const server=net.createServer(socket=>{peer=socket;socket.on('data',()=>{});});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>{peer?.destroy();server.close();});
  const controller=new AbortController();
  const connected=Rcon.connect({port:server.address().port,password:'pw',timeoutMs:100,signal:controller.signal});
  await new Promise(resolve=>server.once('connection',resolve));
  const closed=new Promise(resolve=>peer.once('close',resolve));
  if(cancel)controller.abort(new Error('test cancellation'));
  await assert.rejects(connected,cancel?/test cancellation/:/auth timeout/);
  await Promise.race([closed,new Promise((_,reject)=>{const timer=setTimeout(()=>reject(new Error('socket leaked')),500);timer.unref();})]);
  assert.equal(peer.destroyed,true);
});

test('RCON pre-aborted connect does not open a socket',async()=>{
  const controller=new AbortController();controller.abort(new Error('already cancelled'));
  await assert.rejects(Rcon.connect({port:1,password:'pw',signal:controller.signal}),/already cancelled/);
});
test('synchronous RCON connection refusal clears its long timer',()=>{
  const module=new URL('../src/rcon.mjs',import.meta.url).href;
  const result=spawnSync(process.execPath,['--input-type=module','-e',`import {Rcon} from ${JSON.stringify(module)};try{await Rcon.connect({port:65536,password:'pw'});process.exitCode=1;}catch(error){if(error.code!=='ERR_SOCKET_BAD_PORT')process.exitCode=2;}`],{timeout:2000,encoding:'utf8'});
  assert.equal(result.error,undefined);
  assert.equal(result.status,0,result.stderr);
});
