import { createRequire } from 'node:module';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
const require = createRequire(new URL('../../connector/package.json', import.meta.url));
const { WebSocketServer } = require('ws');
export async function createOffline({ FixtureAide, fixtureConfig, heartbeatMs = 60, stateBeforeReply = false }) {
  const world = new FixtureAide(); world.position = {x:0,y:78,z:0};
  const body = fixtureConfig.body, owner = fixtureConfig.owner;
  const appeared = JSON.parse(await readFile(new URL('../../spec/v0.1/examples/valid/event.body.appeared.json', import.meta.url))).message;
  const limits = JSON.parse(await readFile(new URL('../../spec/v0.1/reference-limits.json', import.meta.url)));
  const ops = ['mc.goto','mc.query','mc.stop','mc.reply'];
  const wss = new WebSocketServer({host:'127.0.0.1',port:0}); await once(wss,'listening');
  let socket, seq=0, authenticated=false;
  const send = (method, data) => authenticated && socket?.readyState === 1 && socket.send(JSON.stringify({jsonrpc:'2.0',method,params:{body,seq:++seq,at:seq*100,data}}));
  const state = () => { const s=world.state(); send('mc.state',s.data); };
  const announce = () => {
    const data=structuredClone(appeared.params.data); data.owner.player=owner; data.pos=world.position; data.capabilities.ops=[...ops];
    send('body.appeared',data); state();
  };
  wss.on('connection', ws => {
    socket=ws;authenticated=false;
    ws.on('close',()=>{if(socket===ws)authenticated=false;});
    ws.on('message', async bytes => {
      const m=JSON.parse(bytes);
      try {
        if(m.method==='hello') {
          if(m.params.token!=='offline-demo') return ws.close(4001);
          // Each authenticated transport owns a fresh adapter event sequence.
          seq=0;authenticated=true;
          ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{version:'0.1',server:'demo',limits:{...limits,deadline_s_max:60,scan_radius_max:16,reply_chars:{minor:120,adult:300}}}})); announce(); return;
        }
        let result;
        if(m.method==='mc.reply') result={status:'done',code:'shown',note:'',evidence:{shown:m.params.args.text,moderation:'passed'}};
        else if(m.method==='mc.query') result=await world.pull(fixtureConfig.query,m.params,fixtureConfig.app);
        else result=await world.act(fixtureConfig.operations[m.method],m.params,fixtureConfig.app);
        if(stateBeforeReply)state();
        ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result}));
        if(!stateBeforeReply)state();
      } catch { ws.close(1011); }
    });
  });
  const timer=heartbeatMs>0?setInterval(state,heartbeatMs):null;
  return {body,owner,world,server:{id:'demo',url:`ws://127.0.0.1:${wss.address().port}`,token:'offline-demo'},
    request(text){send('mc.heard',{player:owner,data_class:'adult',text:`Pip, ${text}`,owner_pos:{x:0,y:78,z:0},looking_at:null});},
    async refresh({resetSeq=false}={}){
      if(!ops.includes('mc.collect'))ops.push('mc.collect');
      if(resetSeq){authenticated=false;socket.close(1012,'offline restart');}
      else announce();
    },
    async close(){clearInterval(timer);for(const ws of wss.clients)ws.terminate();await new Promise(r=>wss.close(r));}
  };
}
