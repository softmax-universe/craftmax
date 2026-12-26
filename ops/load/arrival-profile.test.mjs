import test from 'node:test';
import assert from 'node:assert/strict';
import {ArrivalProfile,arrivalParameters} from './arrival-profile.mjs';
const config={size:3,rounds:3,intervalMs:100,arrivalMs:50};

test('deterministic absolute clock, periodic inputs, and departure-before-arrival ties',()=>{
  const run=()=>{
    const p=new ArrivalProfile(config),events=[];
    while(Number.isFinite(p.nextAt())){
      const now=p.nextAt();p.advance(now,{arrive:i=>events.push([now,'on',i]),
        depart:i=>events.push([now,'off',i]),emit:e=>events.push([now,e.kind,e.owner,e.ordinal])});
    }
    assert.deepEqual(p.stats,{scheduled:9,emitted:9,late:0,missed:0,expectedActive:0,peakExpectedActive:3});
    return events;
  };
  assert.deepEqual(run(),run());
  const p=new ArrivalProfile({...config,size:2,rounds:1,arrivalMs:100}),events=[];
  p.advance(0);p.advance(100,{depart:i=>events.push(['off',i]),arrive:i=>events.push(['on',i]),emit:e=>events.push(['input',e.owner])});
  assert.deepEqual(events,[['off',0],['on',1],['input',1]]);
});

test('same-time inputs are owner ordered and batch overflow never catches up',()=>{
  const p=new ArrivalProfile({...config,size:100,arrivalMs:0,maxBatch:3}),events=[];
  p.advance(0,{emit:e=>events.push(e.owner)});
  assert.deepEqual(events,[0,1,2]);assert.equal(p.stats.missed,97);
  p.advance(0,{emit:()=>assert.fail('replayed input')});
  assert.equal(p.owners.length,100);assert.equal(p.nextAt(),100);
});

test('late wakes skip backlog, expire stale inputs and emit nothing after departures',()=>{
  const p=new ArrivalProfile({...config,arrivalMs:0,maxBatch:2,maxLateMs:10});
  p.advance(205);
  assert.deepEqual(p.stats,{scheduled:9,emitted:2,late:2,missed:7,expectedActive:3,peakExpectedActive:3});
  p.advance(300,{emit:()=>assert.fail('input at departure')});
  p.advance(1000,{emit:()=>assert.fail('input after departure')});
  assert.equal(p.nextAt(),Infinity);assert.equal(p.stats.expectedActive,0);
  const stale=new ArrivalProfile({...config,arrivalMs:0,maxLateMs:1});
  stale.advance(250);assert.equal(stale.stats.emitted,0);assert.equal(stale.stats.missed,9);
  const absent=new ArrivalProfile(config);let calls=0;
  absent.advance(10000,{arrive:()=>calls++,emit:()=>calls++});assert.equal(calls,0);
  assert.equal(absent.stats.missed,9);
});

test('refused emission is missed once, clicks are deterministic and clocks cannot reverse',()=>{
  const p=new ArrivalProfile({...config,size:100,rounds:1,arrivalMs:0,maxBatch:100,clickPercent:25});
  let clicks=0;
  p.advance(0,{emit:e=>{if(e.kind==='click')clicks++;return false;}});
  assert.equal(clicks,25);assert.equal(p.stats.missed,100);assert.equal(p.stats.emitted,0);
  assert.throws(()=>p.advance(-1));assert.throws(()=>p.advance(NaN));
  p.advance(10);assert.throws(()=>p.advance(9));
});

test('configuration and largest schedule remain bounded without expanding millions of inputs',()=>{
  for(const options of [{maxBatch:0},{arrivalMs:-1},{clickPercent:101},{maxLateMs:Infinity},{maxBatch:1.5}])
    assert.throws(()=>arrivalParameters(options));
  const p=new ArrivalProfile({size:3000,rounds:3600,intervalMs:60000});
  assert.equal(p.owners.length,3000);assert.equal(p.stats.scheduled,10800000);
  p.advance(p.endMs);assert.equal(p.stats.missed,p.stats.scheduled);assert.equal(p.nextAt(),Infinity);
});
