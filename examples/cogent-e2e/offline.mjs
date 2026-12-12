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
  let current;
  const send = (method, data, session=current) => session && session===current && session.authenticated && session.ws.readyState === 1 && session.ws.send(JSON.stringify({jsonrpc:'2.0',method,params:{body,seq:++session.seq,at:session.seq*100,data}}));
  const state = (session=current) => { const s=world.state(); send('mc.state',s.data,session); };
  const announce = (session=current) => {
    const data=structuredClone(appeared.params.data); data.owner.player=owner; data.pos=world.position; data.capabilities.ops=[...ops];
    send('body.appeared',data,session); state(session);
  };
  wss.on('connection', ws => {
    current?.ws.terminate();
    const session={ws,seq:0,authenticated:false}; current=session;
    ws.on('message', async bytes => {
      if(session!==current)return;
      const m=JSON.parse(bytes);
      try {
        if(m.method==='hello') {
          if(m.params.token!=='offline-demo') return ws.close(4001);
          session.authenticated=true;
          ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{version:'0.1',server:'demo',limits:{...limits,deadline_s_max:60,scan_radius_max:16,reply_chars:{minor:120,adult:300}}}})); announce(session); return;
        }
        if(!session.authenticated)return ws.close(4001);
        let result;
        if(m.method==='mc.reply') result={status:'done',code:'shown',note:'',evidence:{shown:m.params.args.text,moderation:'passed'}};
        else if(m.method==='mc.query') result=await world.pull(fixtureConfig.query,m.params,fixtureConfig.app);
        else result=await world.act(fixtureConfig.operations[m.method],m.params,fixtureConfig.app);
        if(session!==current || ws.readyState!==1)return;
        if(stateBeforeReply)state(session);
        ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result}));
        if(!stateBeforeReply)state(session);
      } catch { ws.close(1011); }
    });
  });
  const timer=heartbeatMs>0?setInterval(()=>state(),heartbeatMs):null;
  return {body,owner,world,server:{id:'demo',url:`ws://127.0.0.1:${wss.address().port}`,token:'offline-demo'},
    request(text){send('mc.heard',{player:owner,data_class:'adult',text:`Pip, ${text}`,owner_pos:{x:0,y:78,z:0},looking_at:null});},
    async refresh({resetSeq=false}={}){
      if(!ops.includes('mc.collect'))ops.push('mc.collect');
      if(resetSeq){current.ws.close(1012,'offline restart');}
      else announce();
    },
    async close(){clearInterval(timer);for(const ws of wss.clients)ws.terminate();await new Promise(r=>wss.close(r));}
  };
}
