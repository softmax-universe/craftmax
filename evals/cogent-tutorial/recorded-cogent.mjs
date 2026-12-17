// Recorded decisions, real Minecraft actions. No inference, RCON, grants or teleports.
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {joinOwner} from '../../driver/src/owner.mjs';
const require=createRequire(new URL('../../driver/package.json',import.meta.url));
const {Vec3}=require('vec3');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
export async function recordedCogent({host,port,signal,record=()=>{},speechOnly=false}) {
  const tape=JSON.parse(await readFile(new URL('./recordings/tutorial.json',import.meta.url),'utf8'));
  let owner;
  const count=(bot,item)=>bot.inventory.items().filter(i=>i.name===item).reduce((n,i)=>n+i.count,0);
  async function walk(bot,x,z,stopAt=1.2) {
    const deadline=Date.now()+30000;
    try {
      while (Math.hypot(bot.entity.position.x-x,bot.entity.position.z-z)>stopAt) {
        signal?.throwIfAborted();
        if (Date.now()>deadline) throw new Error('recorded walk timed out');
        await bot.lookAt(new Vec3(x,bot.entity.position.y+1.6,z),true);
        bot.setControlState('forward',true); await sleep(50);
      }
    } finally {bot.clearControlStates();}
  }
  return {
    async act(task) {
      const actions=tape.tasks[task.id];
      if (!actions) throw new Error('missing recorded task');
      for (const action of actions) {
        signal?.throwIfAborted(); record('recorded_action',action);
        if (action.op==='join') {
          owner=await joinOwner({host,port,username:'TutorialCogent',signal});
          continue;
        }
        const bot=owner.bot;
        if (action.op==='say') {bot.chat(action.text); continue;}
        if (speechOnly && action.op==='craft') {bot.chat('I crafted the table!'); continue;}
        if (action.op==='walk') await walk(bot,action.x,action.z,action.stopAt);
        else if (action.op==='gather') {
          for (let tries=0;tries<12 && count(bot,'oak_log')<3;tries++) {
            const spots=bot.findBlocks({matching:bot.registry.blocksByName.oak_log.id,maxDistance:48,count:64});
            const p=bot.entity.position;
            const spot=spots.sort((a,b)=>Math.hypot(a.x-p.x,a.z-p.z)+(a.y-p.y)*0.01-(Math.hypot(b.x-p.x,b.z-p.z)+(b.y-p.y)*0.01))[0];
            if (!spot) throw new Error('recorded cogent sees no logs');
            await walk(bot,spot.x+0.5,spot.z+0.5,2);
            const block=bot.blockAt(spot);
            if (block?.name==='oak_log') await bot.dig(block);
            // Remaining trunk can block the player's head; pickup reach is wider than feet.
            await walk(bot,spot.x+0.5,spot.z+0.5,1.1); await sleep(600);
          }
        } else if (action.op==='craft') {
          for (const item of ['oak_planks','crafting_table']) {
            const recipe=bot.recipesFor(bot.registry.itemsByName[item].id,null,1,null)[0];
            if (!recipe) throw new Error('recorded craft has no recipe');
            await bot.craft(recipe,1,null); await sleep(1000);
          }
        } else throw new Error('unknown recorded action');
      }
    },
    async stop() {owner?.bot.clearControlStates(); owner?.quit();}
  };
}
