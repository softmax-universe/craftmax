#!/usr/bin/env node
// Explicit fake-game display fixture, not Paper or a production runtime host.
import {pathToFileURL} from 'node:url';
import {Connector} from '../../connector/index.mjs';
import {endpoint,until,bodyId} from '../../connector/test/endpoint.mjs';
import {Metrics,observeConnector} from '../metrics/metrics.mjs';
import {Fleet,serveFleet,states} from './fleet.mjs';

export async function startDemo({port=0}={}) {
  const cleanups=[],t={after:fn=>cleanups.push(fn)};
  const close=async()=>{for(const fn of cleanups.splice(0).reverse())await fn();};
  try{
    const servers=['demo-east','demo-west'],endpoints=[];
    for(const [i,id] of servers.entries())endpoints.push(await endpoint(t,{id,bodies:Array.from({length:500},(_,n)=>bodyId(i*500+n+1))}));
    const connector=new Connector({servers:endpoints.map(e=>e.config),minIntervalMs:1,silenceMs:10000,pingMs:1000});
    const metrics=new Metrics({servers});
    const observed=observeConnector(connector,id=>metrics.scope(id,'unknown'),{localScope:metrics.scope(servers[0],'unknown')});
    const fleet=new Fleet(connector,{servers,metrics});
    t.after(()=>{fleet.close();observed.close();connector.stop();});
    connector.start();await until(()=>connector.routes.size===1000);
    for(const e of endpoints)for(const [i,body] of e.bodies.entries())fleet.observe(body,connector.routes.get(body),{state:states[i%5]});
    const server=await serveFleet(fleet,{metrics,port,refresh:()=>observed.refresh()});
    t.after(()=>new Promise(r=>server.close(r)));
    return {url:`http://127.0.0.1:${server.address().port}`,close,killServer(){
      const e=endpoints[0];e.wss.removeAllListeners('connection');for(const ws of e.wss.clients)ws.terminate();
      fleet.mark({server:servers[0],type:'kill-switch',value:'on'});
    }};
  }catch(e){await close();throw e;}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const port=Number(process.env.FLEET_PORT??0);
  if(!Number.isSafeInteger(port)||port<0||port>65535)throw new TypeError('invalid FLEET_PORT');
  const demo=await startDemo({port});
  console.log(`SIMULATED fleet: 1000 helpers / 2 fake-game endpoints. Open ${demo.url}`);
  console.log('SIGUSR1 terminates demo-east; SIGINT/SIGTERM closes the fixture. No models or Paper.');
  process.on('SIGUSR1',()=>demo.killServer());
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,async()=>{await demo.close();process.exitCode=0;});
}
