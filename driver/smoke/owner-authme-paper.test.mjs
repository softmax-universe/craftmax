// Owns a fresh loopback Paper + AuthMe world; no existing server or model involved.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, writeFileSync, statSync, unlinkSync, rmSync, existsSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {spawn, execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {createHash, randomBytes} from 'node:crypto';
import {joinOwner} from '../src/owner.mjs';
import {authMeState} from '../src/owner-authme.mjs';
import {Rcon} from '../src/rcon.mjs';

const paperSha='8de7c52c3b02403503d16fac58003f1efef7dd7a0256786843927fa92ee57f1e';
const authSha='80371ba80087c14e49fad908c581ea7677943db4b968760c053d3bb0d26764d1';
async function freePort() {
  const server=createServer();server.listen(0,'127.0.0.1');await once(server,'listening');
  const port=server.address().port;await new Promise(r=>server.close(r));return port;
}
async function download(url,path,sha) {
  const response=await fetch(url,{signal:AbortSignal.timeout(120_000)});
  assert.equal(response.ok,true,'pinned fixture download failed');
  const bytes=Buffer.from(await response.arrayBuffer());
  assert.equal(createHash('sha256').update(bytes).digest('hex'),sha,'fixture checksum');
  writeFileSync(path,bytes);
}
const delay=ms=>new Promise(r=>setTimeout(r,ms));

test('owned AuthMe Paper: register, private password, real rejoin login, deleted-password refusal',{
  skip:process.env.CRAFTMAX_OWNER_PAPER!=='1',timeout:240_000,
},async t=>{
  const root=mkdtempSync(join(tmpdir(),'authme-paper-'));
  // The shutdown hook removes private state only after the server exits.
  mkdirSync(join(root,'plugins','AuthMe'),{recursive:true});
  await download(`https://fill-data.papermc.io/v1/objects/${paperSha}/paper-1.21.8-60.jar`,join(root,'paper.jar'),paperSha);
  await download('https://github.com/AuthMe/AuthMeReloaded/releases/download/5.6.0/AuthMe-5.6.0.jar',join(root,'plugins','AuthMe.jar'),authSha);
  const port=await freePort(), rconPort=await freePort(), secret=randomBytes(24).toString('hex');
  writeFileSync(join(root,'eula.txt'),'eula=true\n');
  writeFileSync(join(root,'server.properties'),`server-ip=127.0.0.1\nserver-port=${port}\nonline-mode=false\nenforce-secure-profile=false\nenable-rcon=true\nrcon.port=${rconPort}\nrcon.password=${secret}\nbroadcast-rcon-to-ops=false\nspawn-protection=0\nview-distance=2\nsimulation-distance=2\nlevel-type=minecraft:flat\ngenerate-structures=false\n`,{mode:0o600});
  writeFileSync(join(root,'bukkit.yml'),'settings:\n  connection-throttle: 0\n');
  writeFileSync(join(root,'plugins','AuthMe','config.yml'),`DataSource:\n  backend: SQLITE\nsettings:\n  sessions:\n    enabled: false\n  restrictions:\n    maxRegPerIp: 0\n    kickNonRegistered: false\n    minNicknameLength: 3\n    maxNicknameLength: 16\n    ForceSingleSession: true\n    allowChat: false\n    allowedCommands: []\n  registration:\n    enabled: true\n    force: true\n    type: PASSWORD\n    secondArg: CONFIRMATION\n`);
  const java=process.env.JAVA ?? execFileSync(resolve('demo/jdk.sh'),[],{encoding:'utf8'}).trim().split('\n').at(-1);
  const child=spawn(java,['-Xms256M','-Xmx1G','-jar','paper.jar','--nogui'],{cwd:root,stdio:['pipe','pipe','pipe']});
  let ready=false, enabled=false, exited=false;
  // Consume private server output but never print commands/passwords (even on failure).
  child.stdout.on('data',b=>{const s=b.toString();if(s.includes('Done ('))ready=true;if(s.includes('[AuthMe]')&&s.includes('successfully enabled!'))enabled=true;});
  child.stderr.on('data',()=>{});
  child.on('exit',()=>{exited=true;});
  t.after(async()=>{
    if(!exited){child.stdin.write('stop\n');await Promise.race([once(child,'exit'),delay(15_000)]);}
    if(!exited){child.kill('SIGTERM');await once(child,'exit');}
    rmSync(root,{recursive:true,force:true});
  });
  const deadline=Date.now()+120_000;
  while(!ready && !exited && Date.now()<deadline)await delay(200);
  assert.equal(ready,true,'owned Paper must start');
  const r=await Rcon.connect({port:rconPort,password:secret});t.after(()=>r.close());
  assert.equal(enabled,true,'AuthMe must actually enable');
  const authMe={stateDir:join(root,'passwords'),timeoutMs:30_000,
    registerPrompt:'Please, register to the server with the command: /register <password> <ConfirmPassword>',
    loginPrompt:'Please, login with the command: /login <password>',
    registerSuccess:'Successfully registered!',loginSuccess:'Successful login!'};
  const identity={host:'127.0.0.1',port,username:'AuthOwner'};
  const state=authMeState(authMe,identity);
  let owner=await joinOwner({...identity,authMe});
  t.after(()=>owner?.quit());
  assert.equal(statSync(authMe.stateDir).mode&0o777,0o700);
  assert.equal(statSync(state.path).mode&0o777,0o600);
  assert.equal(statSync(state.path).isFile(),true);
  assert.match(await r.run('list'),/AuthOwner/,'authenticated owner remains connected');
  const password=readFileSync(state.path,'utf8');
  let ended=once(owner.bot,'end');owner.quit();await ended;await delay(500);
  owner=await joinOwner({...identity,authMe});
  assert.equal(readFileSync(state.path,'utf8'),password,'rejoin must reuse password');
  ended=once(owner.bot,'end');owner.quit();await ended;await delay(500);
  unlinkSync(state.path);
  await assert.rejects(joinOwner({...identity,authMe}),/name belongs to another player/);
  assert.equal(existsSync(state.path),false,'login refusal must not invent a replacement password');
});
