// Authored wire-only regression fixture, NOT a physical roof acceptance claim.
import {WireLog} from '../../connector/wire-log.mjs';
import {recordPlan} from './plan.mjs';
import {randomUUID} from 'node:crypto';
export function roofFixture(path,{count=200,failure=false}={}) {
 const log=new WireLog(path),body='h_inspector_fixture';
 const wire=(direction,message,trace)=>log.wire({server:'fixture',generation:1,direction,message},trace);
 const trigger=wire('to_runtime',{jsonrpc:'2.0',method:'mc.state',params:{body,data:{pos:{x:0,y:80,z:0},owner:{pos:{x:12345.125,y:1,z:6789.375}},near:[],scan:[]}}});
 const cells=Array.from({length:count},(_,i)=>({x:i%20,y:81,z:Math.floor(i/20),block:'minecraft:oak_planks'}));
 const plan=recordPlan(log,trigger,{job_id:'roof-fixture',cells});
 try {
  for(const [i,c] of cells.entries()){
   const sent=wire('to_adapter',{jsonrpc:'2.0',id:`action-${randomUUID()}`,method:'mc.place',params:{body,args:c}},plan.trace);
   wire('to_runtime',{jsonrpc:'2.0',id:sent.wire_id,result:failure&&i===0?{status:'rejected',code:'no_item'}:{status:'done',code:'placed'}},sent);
  }
  return {body,plan:plan.record};
 }finally{log.close();}
}
