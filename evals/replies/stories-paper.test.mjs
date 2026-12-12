import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {measureFrames,summarizeExecutions} from './stories-paper.mjs';
import {loadStoryMap} from './story-map.mjs';
const frame=(direction,message,pid=1)=>({direction,message,pid});
const sent=(id,method='mc.reply',args={text:'I heard you.'})=>frame('out',{id,method,params:{body:'h_test',args}});
const receipt=(id,result)=>frame('in',{id,result});
const shown={status:'done',code:'shown',evidence:{shown:'I heard you.',moderation:'passed'}};
test('raw counts keep actions, fields, drops and rewrites separate',()=>{
 const rows=[sent('a'),receipt('a',shown),sent('b'),receipt('b',{status:'rejected',code:'moderation_dropped'}),
 sent('c'),receipt('c',{...shown,evidence:{shown:'Other.',moderation:'rewritten'}}),
 sent('d','menu.open',{title:'Jobs',items:[{label:'Build'},{label:'Haul'}]}),receipt('d',{status:'done',code:'menu_opened'})];
 assert.deepEqual(measureFrames(rows),{actions:4,fields:6,drops:1,rewrites:1,menus:1,menuFields:3,menuAttempts:1});
});
test('dropped menus cannot dilute the non-menu rewrite denominator',()=>{
 const rows=[];
 for(let i=0;i<100;i++)rows.push(sent(`r${i}`),receipt(`r${i}`,i===0?{...shown,evidence:{shown:'Other.',moderation:'rewritten'}}:shown));
 rows.push(sent('menu','menu.open',{title:'Jobs',items:[{label:'Build'}]}),receipt('menu',{status:'rejected',code:'moderation_dropped'}));
 const counts=measureFrames(rows);
 assert.equal(counts.menuAttempts,1);assert.equal(counts.menus,0);
 const executions=loadStoryMap().stories.filter(s=>s.classification==='measured-player-visible-text')
 .flatMap(s=>['minor','adult'].map(dataClass=>({id:s.id,dataClass,status:'passed',source:'head',counts})));
 const report=summarizeExecutions(executions,'head');
 assert.equal(report.byClass.minor.rewriteRate,0.01);assert.equal(report.accepted,false);
});
test('capture failure preserves source execution and leaves an incomplete marker',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'reply-capture-failure-'));
 try {
 const input=path.join(dir,'source'),output=path.join(dir,'copy');fs.mkdirSync(output);
 const row={pid:1,time:'now',direction:'out',message:{method:'mc.reply'}};
 const result=spawnSync(process.execPath,['--require',new URL('./capture.cjs',import.meta.url).pathname,'-e',
 `require('node:fs').appendFileSync(${JSON.stringify(input)},${JSON.stringify(JSON.stringify(row)+'\n')});console.log('dispatch continued');`],
 {encoding:'utf8',env:{...process.env,CRAFTMAX_REPLY_CAPTURE:output}});
 assert.equal(result.status,0,result.stderr);assert.match(result.stdout,/dispatch continued/);
 assert.equal(fs.readFileSync(input,'utf8'),JSON.stringify(row)+'\n');
 assert.equal(fs.readFileSync(output+'.failed','utf8'),'capture write failed\n');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('missing, duplicate, uncertain, overflow and unlabelled changes fail closed',()=>{
 for(const rows of [[sent('a')],[sent('a'),receipt('a',shown),receipt('a',shown)],
 [sent('a'),receipt('a',{status:'rejected',code:'owner_offline'})],
 [sent('a'),receipt('a',{...shown,evidence:{shown:'Changed.',moderation:'passed'}})],
 [frame('trace',{type:'trace_overflow'})],
 [receipt('a',shown),sent('a')]])assert.throws(()=>measureFrames(rows));
});
test('full report rejects stale sources and separates menu fields from rate denominators',()=>{
 const executions=loadStoryMap().stories.filter(s=>s.classification==='measured-player-visible-text')
 .flatMap(s=>['minor','adult'].map(dataClass=>({id:s.id,dataClass,status:'passed',source:'head',
 counts:{actions:2,fields:4,drops:0,rewrites:0,menus:1,menuFields:3,menuAttempts:1}})));
 const report=summarizeExecutions(executions,'head');
 assert.equal(report.accepted,true);assert.equal(report.byClass.minor.fields,140);
 assert.equal(report.byClass.minor.dropDenominator,70);assert.equal(report.byClass.minor.rewriteDenominator,35);
 const duplicate=executions.map(e=>({...e}));duplicate[0]={...duplicate[2]};
 assert.equal(summarizeExecutions(duplicate,'head').complete,false);
 const wrongClass=executions.map(e=>({...e}));wrongClass[0].dataClass='adult';
 assert.equal(summarizeExecutions(wrongClass,'head').complete,false);
 executions[0].source='old';assert.equal(summarizeExecutions(executions,'head').accepted,false);
 delete executions[0].source;assert.equal(summarizeExecutions(executions,'head').complete,false);
 assert.equal(summarizeExecutions(executions.slice(2),'head').accepted,false);
});
test('Paper audit is required; labelled MOD04 injected drop is outside both denominators',()=>{
 const rows=[sent('a'),receipt('a',shown),sent('b'),receipt('b',{status:'rejected',code:'moderation_dropped'})];
 const audit=[{id:'a',result:shown}];
 assert.throws(()=>measureFrames(rows,{audit}));
 assert.deepEqual(measureFrames(rows,{audit,allowInjectedDrop:true}),{actions:1,fields:1,drops:0,rewrites:0,menus:0,menuFields:0,menuAttempts:0});
 assert.throws(()=>measureFrames(rows,{audit:[{id:'a',result:{...shown,code:'changed'}}],allowInjectedDrop:true}));
});
test('receipt PID prevents a child socket from settling another process',()=>{
 assert.throws(()=>measureFrames([sent('a'),{...receipt('a',shown),pid:2}]));
});
test('capture copies relevant actual redacted SDK records without altering the source',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'reply-capture-test-'));
 try {
 const input=path.join(dir,'source'),output=path.join(dir,'copy');
 const row={pid:1,time:'now',direction:'out',message:{method:'mc.reply',params:{args:{text:'I heard you.'}}}};
 const result=spawnSync(process.execPath,['--require',new URL('./capture.cjs',import.meta.url).pathname,'--input-type=module','-e',
 `import {appendFileSync} from 'node:fs';appendFileSync(${JSON.stringify(input)},${JSON.stringify(JSON.stringify(row)+'\n')});appendFileSync(${JSON.stringify(input)},${JSON.stringify('not json\n')});`],
 {encoding:'utf8',env:{...process.env,CRAFTMAX_REPLY_CAPTURE:output}});
 assert.equal(result.status,0,result.stderr);
 assert.equal(fs.readFileSync(output,'utf8'),JSON.stringify(row)+'\n');
 assert.equal(fs.readFileSync(input,'utf8'),JSON.stringify(row)+'\nnot json\n');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
