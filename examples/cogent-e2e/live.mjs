// Disposable Paper scaffolding only. No RCON helper actions or forged observations.
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { joinOwner } from '../../driver/src/owner.mjs';
import { Rcon } from '../../driver/src/rcon.mjs';
import { until } from './support.mjs';
const exec=promisify(execFile);
const root=resolve(new URL('../..',import.meta.url).pathname);
// The new catalog can wake policy ticket chat immediately. Restore the actual
// owner before publishing it; never retry a reply rejected while owner is away.
export async function refreshWithOwner(connector,{leave,down,up,join}) {
  connector.stop();
  leave();
  await down();
  await up();
  await join();
  connector.start();
}
export async function createLive({connector,disposable}) {
  if(!disposable) throw Error('live scripted demo changes a disposable plot and restarts Paper: pass --disposable');
  if((process.env.MC_HOST??'127.0.0.1')!=='127.0.0.1'||!process.env.CRAFTMAX_STATE) throw Error('live demo requires loopback demo/server.sh env and CRAFTMAX_STATE');
  let player,rcon;
  const messages=[];
  const join=async()=>{
    player=await joinOwner({port:Number(process.env.MC_PORT),username:'CogentDemo'});
    player.bot.on('messagestr',s=>messages.push(s));
    rcon=await Rcon.connect({port:Number(process.env.RCON_PORT),password:process.env.RCON_PASSWORD??(await readFile(resolve(process.env.CRAFTMAX_STATE,'rcon.secret'),'utf8')).trim()});
  };
  const command=async(text,match)=>{const start=messages.length;player.bot.chat(text);await until(()=>messages.slice(start).some(s=>s.includes(match)),10000);};
  try {
    await join();
    await rcon.run('gamemode creative CogentDemo');await rcon.run('tp CogentDemo 0 78 0');
    await rcon.run('helper class CogentDemo adult');
    await rcon.run('fill -6 77 -6 6 77 6 stone');await rcon.run('fill -6 78 -6 6 84 6 air');
    player.bot.chat('/helper dismiss');await new Promise(r=>setTimeout(r,300));
    await command('/helper claim','claimed');
    let appeared;
    const observe=({message})=>{if(message.method==='body.appeared')appeared=message.params;};
    connector.on('notification',observe);connector.start(); await command('/helper spawn Pip','spawned');
    await until(()=>appeared&&connector.routes.size===1);
    connector.off('notification',observe);
    const body=appeared.body, owner=appeared.data.owner.player;
    connector.stop();
    return {body,owner,messages,request(text){player.bot.chat(`Pip, ${text}`);},
      async refresh(){
        await refreshWithOwner(connector,{
          leave(){player.quit();rcon.close();},
          down:()=>exec('bash',['demo/server.sh','down'],{cwd:root,env:process.env,timeout:120000}),
          up:()=>exec('bash',['demo/server.sh','up'],{cwd:root,env:{...process.env,CRAFTMAX_COLLECT:'true'},timeout:260000}),
          join,
        });
        await until(()=>connector.routes.has(body),20000);
      },
      async verify(){
        const e=await until(()=>player.entities('allay').find(e=>player.customName(e)==='[AI] Pip'));
        const text=await rcon.run(`data get entity ${e.uuid} Pos`);
        const list=/\[((?:[-+\d.eE]+d?,?\s*){3})\]\s*$/.exec(text)?.[1];
        const numbers=list?.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[Ee][-+]?\d+)?/g)?.map(Number);
        assert.equal(numbers?.length,3,`RCON position must have three coordinates: ${text}`);
        assert.ok(Math.hypot(numbers[0],numbers[2]-2)<=1.5,`helper did not reach final marker: ${text}`);
        assert.ok(Math.abs(numbers[1]-78)<=1.5,`helper wrong height: ${text}`);
        if(!messages.some(s=>s.includes('Factory ticket')))throw Error('owner never observed ticket chat');
        return {paper:'1.21.8',entityPosition:text,ownerSawTicket:true};
      },
      async close(){player?.quit();rcon?.close();}
    };
  }catch(e){player?.quit();rcon?.close();connector.stop();throw e;}
}
