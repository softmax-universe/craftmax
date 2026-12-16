import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,readFile,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import net from 'node:net';
import {Rcon} from '../../driver/src/rcon.mjs';
const exec=promisify(execFile);
const root=fileURLToPath(new URL('../../',import.meta.url));
async function freePort() {
  const server=net.createServer();
  await new Promise((ok,no)=>server.once('error',no).listen(0,'127.0.0.1',ok));
  const port=server.address().port;
  await new Promise(ok=>server.close(ok)); return port;
}
export async function startFixture({record=()=>{}}={}) {
  const parent=process.env.TMPDIR ?? tmpdir();
  await mkdir(parent,{recursive:true});
  const state=await mkdtemp(join(parent,'craftmax-tutorial-'));
  const [mc,rconPort,adapter,paper]=await Promise.all(Array.from({length:4},freePort));
  if (new Set([mc,rconPort,adapter,paper]).size!==4) throw new Error('fixture port allocation collided');
  const env={...process.env,CRAFTMAX_STATE:state,BIND:'127.0.0.1',MC_PORT:String(mc),
    PAPER_MC_PORT:String(paper),RCON_PORT:String(rconPort),ADAPTER_PORT:String(adapter),
    PAPER_XMX:'1G',CRAFTMAX_PLAYER_KEY:'',CRAFTMAX_MESH_REGISTRY:'',CRAFTMAX_DECK_SPAWN:'0'};
  let rcon;
  const stop=async()=>{rcon?.close(); await exec(resolve(root,'demo/server.sh'),['down'],{cwd:root,env,timeout:60000});};
  try {
    // Uses the canonical checksummed Paper/JDK/bridge, never a shared running world.
    await exec(resolve(root,'demo/server.sh'),['up'],{cwd:root,env,timeout:180000,maxBuffer:2**20});
    rcon=await Rcon.connect({port:rconPort,password:(await readFile(join(state,'rcon.secret'),'utf8')).trim()});
    return {host:'127.0.0.1',port:mc,stop,
      async command(command) {
        const reply=await rcon.run(command); record('rcon',{command,reply}); return reply;
      }};
  } catch (error) {await stop().catch(()=>{}); throw error;}
}
