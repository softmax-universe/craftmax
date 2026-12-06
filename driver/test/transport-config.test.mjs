// Config-file credentials must reach every transport helper, not only Connector.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import tls from 'node:tls';
import https from 'node:https';
import { WebSocketServer } from 'ws';
import { endpointConfig } from '../src/client.mjs';
import { networkSocket } from '../src/transport.mjs';
import { rawConnect, rawSend } from '../src/rawws.mjs';
import { FaultProxy } from '../src/faultproxy.mjs';
import { childEnvironment } from '../kit/environment.mjs';

for (const transport of ['wss', 'tls']) for (const auth of ['token', 'mtls']) {
  test(`config-only ${transport}/${auth} credentials reach raw liveness and fault proxy`, {timeout: 10000}, async t => {
    const saved = {...process.env};
    for (const key of ['CRAFTMAX_PROXY_URL','CRAFTMAX_TRANSPORT','ADAPTER_AUTH','ADAPTER_CA_FILE','ADAPTER_CERT_FILE','ADAPTER_KEY_FILE','ADAPTER_TOKEN','ADAPTER_TOKEN_FILE','ADAPTER_PORT','MC_HOST']) delete process.env[key];
    t.after(() => { for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key]; Object.assign(process.env,saved); });
    const dir = mkdtempSync(join(tmpdir(),'craftmax-config-'));
    t.after(() => rmSync(dir,{recursive:true,force:true}));
    const key = join(dir,'key.pem'), cert = join(dir,'cert.pem');
    assert.equal(spawnSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,'-days','1','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost,IP:127.0.0.1'],{stdio:'ignore'}).status,0);
    const options = {key:readFileSync(key),cert:readFileSync(cert),ca:readFileSync(cert),requestCert:auth==='mtls',rejectUnauthorized:true};
    const peers = new Set();
    const received = [];
    const server = transport === 'tls' ? tls.createServer(options, peer => {
      peer.on('error',()=>{});
      let buffer=''; peer.on('data', data => { buffer+=data; let end; while((end=buffer.indexOf('\n'))>=0) { const line=buffer.slice(0,end); buffer=buffer.slice(end+1); received.push(line); peer.write(line+'\n'); } });
    }) : https.createServer(options);
    let wss;
    if (transport === 'wss') {
      wss=new WebSocketServer({server});
      wss.on('connection', peer=>peer.on('message', data=>{received.push(data.toString());peer.send(data.toString());}));
    }
    server.on('connection', peer=>{peers.add(peer);peer.on('close',()=>peers.delete(peer));});
    t.after(async()=>{ for(const peer of peers) peer.destroy(); wss?.close(); await new Promise(resolve=>server.close(resolve)); });
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const tokenFile=join(dir,'token'); writeFileSync(tokenFile,'fixture',{mode:0o600});
    const config={transport,auth,host:'127.0.0.1',port:server.address().port,token_file:tokenFile,ca_file:cert,...(auth==='mtls'?{cert_file:cert,key_file:key}:{})};
    const ep=endpointConfig(config);
    // MCP/examples inherit paths and modes, never credential contents, from both runners.
    const projected=childEnvironment(config,{PATH:process.env.PATH});
    assert.equal(projected.CRAFTMAX_PROXY_URL,ep.url);
    assert.equal(projected.ADAPTER_AUTH,auth);
    const script=`import {endpointConfig} from ${JSON.stringify(new URL('../src/client.mjs',import.meta.url).href)}; const e=endpointConfig(); console.log(JSON.stringify({url:e.url,ca:!!e.tls.ca,cert:!!e.tls.cert,key:!!e.tls.key,bearer:e.token!==undefined}));`;
    const child=spawnSync(process.execPath,['--input-type=module','-e',script],{env:projected,encoding:'utf8'});
    assert.equal(child.status,0,child.stderr);
    assert.deepEqual(JSON.parse(child.stdout),{url:ep.url,ca:true,cert:auth==='mtls',key:auth==='mtls',bearer:auth==='token'});
    const override=childEnvironment(config,{CRAFTMAX_TRANSPORT:'ws',ADAPTER_AUTH:'token',ADAPTER_CA_FILE:'/override/ca',CRAFTMAX_PROXY_URL:'ws://override:1'});
    assert.equal(override.ADAPTER_CA_FILE,'/override/ca'); assert.equal(override.ADAPTER_AUTH,'token');
    assert.equal(override.CRAFTMAX_PROXY_URL,'ws://override:1'); assert.equal(override.CRAFTMAX_TRANSPORT,'ws');
    const raw=await rawConnect(ep.url,ep.tls);
    t.after(()=>raw.sock.destroy());
    rawSend(raw,'raw-config-credentials');
    await new Promise((resolve,reject)=>{const limit=setTimeout(()=>reject(new Error('raw message missing')),1000); const check=setInterval(()=>{if(received.includes('raw-config-credentials')) {clearTimeout(limit);clearInterval(check);resolve();}},5);t.after(()=>{clearInterval(check);clearTimeout(limit);});});
    raw.sock.destroy();
    const proxy=await new FaultProxy({upstream:ep.url,tls:ep.tls}).start();
    t.after(()=>proxy.close());
    const socket=networkSocket(proxy.url);
    socket.on('error',()=>{}); t.after(()=>socket.terminate());
    await once(socket,'open');
    const reply=once(socket,'message'); socket.send('proxy-config-credentials');
    assert.equal((await reply)[0].toString(),'proxy-config-credentials');
  });
}
