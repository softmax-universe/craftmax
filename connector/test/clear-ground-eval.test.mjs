// Authored recorded-reply eval: tool guidance/schema and floor-preserving replay.
// Does not claim live model generalization or physical server proof.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import Ajv from '../../driver/node_modules/ajv/dist/2020.js';
import {registration} from '../capability-catalog.mjs';
import {executeOptional} from '../../driver/src/optional-acts.mjs';
const tape=JSON.parse(readFileSync(new URL('../../driver/conformance/clear-ground.recording.json',import.meta.url)));

test('recorded clear structures choices consume ground grounding and preserve the floor',async()=>{
  const body='h_recorded';
  const reg=registration({routes:new Map([[body,{capabilities:{ops:['mc.query','mc.clear_area','mc.dig']}}]])});
  const ajv=new Ajv({strict:false});
  const validateQuery=ajv.compile(reg.sensors.find(s=>s.name==='mc_query').pull.args);
  const validateClear=ajv.compile(reg.actuators.find(a=>a.name==='mc_clear_area').args);
  assert.match(tape.instruction,/Clear all the stone structures/);
  for(const phrase of ['what: "ground"','floor_y','surface+1','never lower it','ask in plain visual/spatial terms'])
    assert.ok(reg.guide.includes(phrase));
  const world=new Map();
  for(let y=75;y<=78;y++)for(let x=2;x<=3;x++)world.set(`${x},${y},0`,'minecraft:stone');
  world.set('3,78,0','minecraft:air');
  const calls=[];
  const connector={async act(op,b,args){
    assert.equal(op,'mc.dig');assert.equal(b,body);assert.ok(args.y>76);
    const key=`${args.x},${args.y},${args.z}`,from=world.get(key);
    assert.equal(args.expectedBlock,from);calls.push(args);world.set(key,'minecraft:air');
    return {result:{status:'done',code:'broken',note:'',evidence:{held:null,changed:[{
      pos:{x:args.x,y:args.y,z:args.z},from,to:'minecraft:air'}]}}};
  }};
  for(const [i,turn] of tape.turns.entries()){
    const p={body,deadline_s:30,args:turn.args};
    assert.ok((turn.op==='mc.query'?validateQuery:validateClear)(p));
    if(turn.op==='mc.query'){
      assert.equal(i,0);assert.equal(turn.args.what,'ground');continue;
    }
    assert.equal(turn.args.floor_y,76,'fixed surface across chunks');
    const r=await executeOptional(connector,{body,capabilities:{ops:['mc.dig']}},turn.op,turn.args,{
      forceFallback:true,readBlock:async p=>{assert.ok(p.y>76);return world.get(`${p.x},${p.y},${p.z}`);}});
    assert.equal(r.status,'done');
  }
  assert.equal(calls.length,3);
  for(let x=2;x<=3;x++)for(let y=75;y<=78;y++)
    assert.equal(world.get(`${x},${y},0`),y<=76?'minecraft:stone':'minecraft:air');
});
