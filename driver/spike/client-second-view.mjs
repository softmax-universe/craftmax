// Owned disposable Paper proof. RCON arranges/reads; separate clients act/observe.
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { joinOwner } from '../src/owner.mjs';
import { joinNativeOwner } from '../../client-adapter/native-owner.mjs';
import { Rcon } from '../src/rcon.mjs';
import { Connector } from '../src/client.mjs';
import { loadUpstream } from '../../client-adapter/upstream.mjs';
import { createBodyBridge } from '../../client-adapter/body-bridge.mjs';
import { createWireSession } from '../../client-adapter/session.mjs';
import { startEndpoint } from '../../client-adapter/endpoint.mjs';
if (process.env.CRAFTMAX_CLIENT_SECOND_VIEW_SMOKE !== 'yes') throw new Error('explicit owned disposable opt-in required');
const upstream = await loadUpstream(process.env.COWORLD_DIR);
if (process.env.CRAFTMAX_SECOND_VIEW_CHILD !== 'yes') {
  const state = mkdtempSync(join(tmpdir(),'craftmax-second-view-'));
  const home = execFileSync('demo/jdk.sh',['home'],{encoding:'utf8'}).trim();
  const guardHome = execFileSync('demo/jdk.sh',['--major','21','home'],{encoding:'utf8'}).trim();
  const env = {...process.env,JAVA_HOME:home,JAVA_TOOL_OPTIONS:'-XX:ActiveProcessorCount=4',
    CRAFTMAX_STATE:state,MC_PORT:'48665',RCON_PORT:'48675',ADAPTER_PORT:'48680',PAPER_XMX:'1G'};
  console.log(`Owned second-view fixture logs: ${state}`);
  const run=(command,args)=>execFileSync(command,args,{env,stdio:'inherit'});
  try {
    run('adapter/gradlew',['--no-daemon',`-Dorg.gradle.java.installations.paths=${guardHome}`, '-p',join(upstream.root,'server/plugins/cogent-guard'),'build']);
    run('adapter/gradlew',['--no-daemon','-p','adapter','jar']);
    const plugins=join(state,'paper/plugins');mkdirSync(join(plugins,'CogentGuard'),{recursive:true});
    copyFileSync(join(upstream.root,'server/plugins/cogent-guard/build/libs/cogent-guard.jar'),join(plugins,'cogent-guard.jar'));
    writeFileSync(join(state,'roster.json'),JSON.stringify({cogents:[{name:'SecondProof',owner:'SecondObserver'}]}));
    writeFileSync(join(plugins,'CogentGuard/config.yml'),`cogent-files: ["${state}/roster.json"]\ncogents: [SecondProof]\noffline-uuid-is-cogent: true\ndev-humans: [SecondObserver]\ncogents-open-containers: false\nchat-throttle-ms: 0\n`);
    run('demo/server.sh',['up']);
    // Generated exports include a secret; capture internally, never print it.
    const exports=execFileSync('demo/server.sh',['env'],{env,encoding:'utf8'});
    const child=spawnSync('bash',['-c',`${exports}\nexec node driver/spike/client-second-view.mjs`],{env:{...env,CRAFTMAX_SECOND_VIEW_CHILD:'yes'},stdio:'inherit'});
    assert.equal(child.status,0,'physical second-view child failed');
  } finally { run('demo/server.sh',['down']); }
} else {
  assert.equal(process.env.MC_HOST,'127.0.0.1');
  let r,observer,actor,bridge,endpoint,client;
  const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const until=async fn=>{for(let i=0;i<200;i++){if(await fn())return;await sleep(50);}throw new Error('physical observation did not converge');};
  try {
    r=await Rcon.connect({host:'127.0.0.1',port:+process.env.RCON_PORT,password:process.env.RCON_PASSWORD});
    observer=await joinOwner({port:+process.env.MC_PORT,username:'SecondObserver'});
    actor=await joinNativeOwner({port:+process.env.MC_PORT,username:'SecondProof',createBot(options){
      const bot=upstream.createBot(options),write=bot._client.write.bind(bot._client);
      // Same real movement framing as the owner fixture, with the pinned actor
      // factory/postinstall intact. ViaProxy 26.x needs end-of-client-tick.
      bot._client.write=(name,params)=>{const result=write(name,params);if(['position','position_look','look','flying'].includes(name))write('tick_end',{});return result;};
      return bot;
    }});
    assert.match(await r.run('cogent status SecondProof'),/cogent=true frozen=false/);
    await r.run('fill -4 77 -4 8 77 4 stone');await r.run('fill -4 78 -4 8 85 4 air');
    await r.run('gamemode creative SecondObserver');await r.run('tp SecondObserver 3.5 78 3.5');await r.run('give SecondObserver dirt 4');
    await r.run('tp SecondProof .5 78 .5');await r.run('gamemode survival SecondProof');await r.run('clear SecondProof');
    await until(()=>Math.abs(actor.bot.entity.position.y-78)<.1);
    await Promise.all([observer.bot.waitForChunksToLoad(),actor.bot.waitForChunksToLoad()]);
    const V=observer.bot.entity.position.constructor;
    await until(()=>observer.bot.inventory.items().some(i=>i.name==='dirt'));
    await observer.bot.equip(observer.bot.inventory.items().find(i=>i.name==='dirt'),'hand');
    await observer.bot.placeBlock(observer.bot.blockAt(new V(2,77,0)),new V(0,1,0));
    const at=(bot)=>bot.blockAt(new bot.entity.position.constructor(2,78,0))?.name;
    await until(()=>at(actor.bot)==='dirt'&&at(observer.bot)==='dirt');
    const events={get dead(){return actor.bot.health<=0;},drain:()=>[],snapshot:()=>({events:[],chat:[]})};
    const token=randomBytes(32).toString('hex');
    endpoint=await startEndpoint({token,async createSession(){
      bridge=await createBodyBridge(actor.bot,upstream,{events,controls:{guiOpen:true},isOwnerUuid:uuid=>uuid===observer.bot.player.uuid},
        {protection:'cogent-guard',secondView:observer.bot});
      return createWireSession({bridge,bodyId:'h_second',name:'[AI] SecondProof',owner:{player:'p_observer',data_class:'minor'},
        authorize:req=>req.method==='mc.stop'||(req.params.args.x===2&&req.params.args.y===78&&req.params.args.z===0)?true:'not_in_claim'});
    }});
    client=new Connector({url:endpoint.url,token});await client.connect();
    await client.next(m=>m.method==='body.appeared');await client.next(m=>m.method==='mc.state');
    const dig=id=>client.act('mc.dig','h_second',{x:2,y:78,z:0,expectedBlock:'minecraft:dirt'},{id,deadline_s:8});
    const denied=await dig('second-denied');assert.equal(denied.result.status,'failed',JSON.stringify(denied));
    assert.equal(denied.result.code,'interrupted');assert.deepEqual(denied.result.evidence,{});
    assert.equal(at(observer.bot),'dirt');assert.match(await r.run('execute if block 2 78 0 dirt'),/Test passed/);
    assert.equal(bridge.body.unwound,true);
    console.log('PASS server-rejected native dig: separate observer and RCON retain solid; failed, no changed evidence');
    observer.bot.chat('/cogenttrust SecondProof all on');await sleep(300);
    assert.deepEqual(await dig('second-denied'),denied);
    const confirmed=await dig('second-confirmed');assert.equal(confirmed.result.status,'done',JSON.stringify(confirmed));
    assert.equal(confirmed.result.code,'broken');assert.equal(at(observer.bot),'air');
    assert.match(await r.run('execute if block 2 78 0 air'),/Test passed/);
    await r.run('setblock 2 78 0 stone');await until(()=>at(observer.bot)==='stone'&&at(actor.bot)==='stone');
    assert.deepEqual(await dig('second-confirmed'),confirmed);
    assert.match(await r.run('execute if block 2 78 0 stone'),/Test passed/);
    assert.deepEqual(client.violations,[]);
    console.log(`PASS fresh independent exact-cell confirmation + immutable replay; upstream ${upstream.commit}; NOT full conformance or placement-ledger acceptance`);
  } finally {
    client?.close();try {if(endpoint)await endpoint.close();else await bridge?.close();}
    finally {actor?.quit();observer?.quit();r?.close();}
  }
}
