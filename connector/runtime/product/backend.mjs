// Product host: unmodified pinned v4 Controller, AIDE 2 bridge, original SDK acts.
import {createServer} from 'node:http';
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync,readFileSync,symlinkSync,chmodSync,cpSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {randomUUID,createHash} from 'node:crypto';
import {createInterface} from 'node:readline';
import {EventEmitter} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';
import {isDeepStrictEqual} from 'node:util';
import {Aide2Bridge,aideName} from '../../aide2.mjs';
import {unpackEvent} from '../event-numbers.mjs';
import {LiveAuthority} from './authority.mjs';
import {productRelay} from './relay.mjs';
import {runPolicy} from './policy.mjs';
const here=dirname(fileURLToPath(import.meta.url));
const config=JSON.parse(readFileSync(process.argv[2],'utf8'));
const source=resolve(process.env.PRODUCT_BACKEND_SOURCE??'/opt/aide');
const runtime=resolve(process.env.PRODUCT_RUN_ROOT??'/run/helper','backend');
const state=join(config.state,'backend'),boot=resolve(process.env.PRODUCT_RUN_ROOT??'/run/helper','boot');
const expected=JSON.parse(readFileSync(join(source,'product-source.json'),'utf8'));
if(expected.revision!==config.backend.revision)throw Error('backend revision mismatch');
for(const [path,hash] of Object.entries(expected.files))if(createHash('sha256').update(readFileSync(join(source,path))).digest('hex')!==hash)throw Error('backend source mismatch');
mkdirSync(runtime,{recursive:true});mkdirSync(boot,{recursive:true,mode:0o700});mkdirSync(state,{recursive:true});
const git=(cwd,...args)=>execFileSync('git',['-c','core.hooksPath=/dev/null','-c','user.name=helper-product','-c','user.email=helper@localhost',...args],{cwd,encoding:'utf8'}).trim();
const store=join(state,'coglets.git');git(state,'init','--quiet','--bare',store);
const bundled=JSON.parse(readFileSync(join(source,'registry.json'),'utf8')),registry={};
for(const name of ['aide-interface','message-router','product-port']){
 const directory=join(runtime,name);mkdirSync(directory,{recursive:true});
 if(name==='product-port'){cpSync(join(here,'port.mjs'),join(directory,'port.mjs'));chmodSync(join(directory,'port.mjs'),0o755);}
 else cpSync(join(source,name),directory,{recursive:true,dereference:true});
 git(directory,'init','--quiet','--initial-branch','main');git(directory,'add','.');git(directory,'commit','--quiet','-m','Pinned product coglet');
 git(store,'fetch','--quiet',directory,`HEAD:refs/heads/${name}`);
 const {source:unused,...entry}=name==='product-port'?{entrypoint:'port.mjs',mode:'daemon',publishes:['act','pull','subscribe','unsubscribe'],subscribes:['product.request','frontend.answered']}:bundled[name];
 registry[name]={...entry,commit:git(directory,'rev-parse','HEAD')};
}
writeFileSync(join(state,'registry.json'),JSON.stringify(registry));
symlinkSync(join(source,'controller/node_modules'),join(state,'node_modules'));
let closing=false,fatal,controller,bridge,pending,prepared,started=false;
const authority=new LiveAuthority(config);
const fail=error=>{fatal??=error;authority.revoke();};
const out=m=>{const raw=JSON.stringify(m)+'\n';if(Buffer.byteLength(raw)>1048576||process.stdout.writableLength>1048576)throw Error('output bound');process.stdout.write(raw);};
const server=createServer((req,res)=>res.writeHead(403).end());
const workspace=randomUUID(),credential=randomUUID()+randomUUID();
const relay=productRelay(server,workspace,credential,fail);
class SurfaceConnector extends EventEmitter {
 routes=new Map();
 start(){}
 stop(){this.routes.clear();if(started&&!closing)fail(Error('bridge authority lost'));}
 async act(op,body,args,{deadline_s}={}){
  authority.authorize();
  const wire=prepared,action=wire?.action;
  if(pending||!action||body!==config.binding.body||op!==action.capability||!isDeepStrictEqual(args,action.args)||deadline_s!==config.limits.actionDeadlineUs/1000000)throw Error('unmapped action');
  prepared=null;
  const id=randomUUID();
  return await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>{pending=null;reject(Error('surface timeout'));fail(Error('surface timeout'));},15000);
   pending={id,resolve,reject,timer};out({id,wire});
  });
 }
}
const connector=new SurfaceConnector();
async function dispatch(wire){
 authority.authorize();if(prepared||pending)throw Error('concurrent action');prepared=structuredClone(wire);
 const result=await controller.request({id:randomUUID(),type:'product.request',params:{method:'act',params:{frontend_id:relay.frontend,params:{actuator:aideName(wire.action.capability),args:{body:config.binding.body,args:wire.action.args,deadline_s:config.limits.actionDeadlineUs/1000000}}}}});
 if(result.error||!result.result?.result)throw Error('backend action unavailable');
 return {result:result.result.result};
}
async function begin(event){
 if(started)throw Error('new instruction required');started=true;
 const end=Date.now()+10000;
 while(!bridge.ready||bridge.registering||!bridge.registered){if(fatal||closing||Date.now()>end)throw Error('registration unavailable');await sleep(10);}
 await runPolicy(event,config,join(state,'data/general'),dispatch);
}
const lines=createInterface({input:process.stdin});
lines.on('line',line=>{if(fatal||closing)return;try{
 if(Buffer.byteLength(line)>1048576)throw Error('input bound');
 const message=JSON.parse(line);
 if(message.id!==undefined){
  if(!pending||pending.id!==message.id)throw Error('foreign surface reply');
  const held=pending;pending=null;clearTimeout(held.timer);authority.authorize();
  if(message.error)held.reject(Error('surface refused'));else held.resolve(message.result);return;
 }
 if(!['event','kill','health','capabilities','grants'].includes(message.type))throw Error('surface input');
 authority.observe({params:{data:{kind:'coglet.'+message.type,message}}});
 if(message.type!=='event')return;
 const event=message.body;
 if(!config.binding.events.includes(event.kind))throw Error('unselected event');
 const data=unpackEvent(event.payload);
 if(event.kind==='body.appeared')connector.routes.set(config.binding.body,{capabilities:{...data.capabilities,ops:data.capabilities.ops.filter(op=>config.binding.operations.includes(op))}});
 connector.emit('notification',{server:config.servers[0].id,message:{method:event.kind,params:{body:config.binding.body,seq:event.seq,at:Date.now(),data}}});connector.emit('status');
 if(event.kind==='body.appeared')begin({...event,payload:data}).catch(fail);
}catch(error){fail(error);}});
lines.on('close',()=>{closing=true;});
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{closing=true;});
try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const platformURL=`http://127.0.0.1:${server.address().port}`;
 const bootstrap=join(boot,'bootstrap.json');writeFileSync(bootstrap,JSON.stringify({workspace_id:workspace,platform_url:platformURL,credential,aide_version:'2'}),{mode:0o600});
 process.env.AIDE_BOOTSTRAP=bootstrap;
 // Expose the hash-verified external Controller as a named package boundary.
 // The source pin above, not a computed import exemption, owns its identity.
 const dependencies=join(boot,'node_modules');mkdirSync(dependencies);
 symlinkSync(join(source,'controller'),join(dependencies,'aide-product-controller'));
 const require=createRequire(join(boot,'package.json'));
 const {Controller}=require('aide-product-controller/controller.ts');
 controller=new Controller(state);
 const end=Date.now()+30000;
 while(!relay.ready){if(fatal||closing||Date.now()>end)throw Error('backend unavailable');await sleep(10);}
 bridge=new Aide2Bridge({connector,platformURL,workspaceId:workspace,token:credential});
 bridge.on('status',s=>{if(['refused','registration-failed'].includes(s.state))fail(Error('bridge refused'));});bridge.start();
 while(!bridge.ready){if(fatal||closing||Date.now()>end)throw Error('bridge unavailable');await sleep(10);}
 out({product:'ready',backendPid:process.pid,aideVersion:'2'});
 while(!closing){if(fatal)throw fatal;await sleep(20);}
 if(fatal)throw fatal;
}catch{process.stderr.write('product backend failed; private artifacts retained\n');process.exitCode=1;}
finally{
 closing=true;authority.revoke();if(pending){clearTimeout(pending.timer);pending.reject(Error('closed'));pending=null;}
 bridge?.stop();controller?.stop();relay.close();lines.close();process.stdin.destroy();await new Promise(r=>server.close(r));
}
