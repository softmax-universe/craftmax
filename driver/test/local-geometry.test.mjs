import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateMessage, validateResult} from '../src/schema.mjs';
const p={x:0,y:64,z:0};
const action=args=>({jsonrpc:'2.0',id:'q',method:'mc.query',params:{body:'h_test',deadline_s:10,args}});
test('local query args discriminate strict bounded shapes',()=>{
 for(const args of [{what:'blocks',min:p,max:p},{what:'nearest_open',near:p,radius:6}]) assert.equal(validateMessage('to_adapter',action(args)).ok,true);
 for(const args of [{what:'blocks',min:p},{what:'blocks',min:p,max:p,radius:2},{what:'nearest_open',near:p,radius:7},{what:'ground',near:p}]) assert.equal(validateMessage('to_adapter',action(args)).ok,false);
});
test('local geometry query results conform',()=>{
 for(const evidence of [{what:'blocks',palette:['unknown','minecraft:air'],dims:[2,1,1],cells:[0,1]},{what:'nearest_open',pos:null,reachable:false},{what:'nearest_open',pos:p,reachable:true}]) {
  const frame={jsonrpc:'2.0',id:'q',result:{status:'done',code:'queried',note:'',evidence}};
  const result=validateMessage('to_runtime',frame,{op:'mc.query'});assert.equal(result.ok,true,JSON.stringify(result.errors));
 }
});
