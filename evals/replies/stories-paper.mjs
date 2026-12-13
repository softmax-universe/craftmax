// Full public product-story execution; no replay and no injected receipts.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {loadStoryMap,validateStoryMap,runStory,checkStoryExecution} from './story-map.mjs';
const root=fileURLToPath(new URL('../../',import.meta.url));
export function measureFrames(rows,{audit,allowInjectedDrop=false}={}) {
  assert.ok(!rows.some(r=>r.direction==='trace'),'incomplete wire capture');
  const sends=rows.filter(r=>r.direction==='out'&&['mc.reply','villager.say','menu.open'].includes(r.message?.method));
  const counts={actions:sends.length,fields:0,drops:0,rewrites:0,menus:0,menuFields:0,menuAttempts:0};
  for(const row of sends) {
    const m=row.message;
    // Match only within the issuing process and after this actual socket send.
    // A stale response before issuance is never a moderator observation.
    const start=rows.indexOf(row);
    const matches=rows.slice(start+1).filter(r=>r.pid===row.pid&&r.direction==='in'&&r.message?.id===m.id&&r.message.result);
    assert.equal(matches.length,1,`unmatched or duplicate receipt: ${m.id}`);
    const result=matches[0].message.result;
    if(audit) {
      const records=audit.filter(r=>r.id===m.id);
      if(records.length===0&&allowInjectedDrop&&result.code==='moderation_dropped') {
        counts.actions--; // Explicit MOD04 transport control, never a Paper rate.
        continue;
      }
      assert.equal(records.length,1,`missing/duplicate Paper audit: ${m.id}`);
      assert.deepEqual(records[0].result,result,`Paper audit mismatch: ${m.id}`);
    }
    const menu=m.method==='menu.open';
    const fields=menu?1+m.params.args.items.length:1;
    counts.fields+=fields;
    if(menu)counts.menuAttempts++;
    if(result.code==='moderation_dropped'){counts.drops++;continue;}
    assert.equal(result.status,'done',`non-moderator refusal: ${m.id} ${result.code}`);
    assert.equal(result.code,menu?'menu_opened':'shown');
    if(menu){counts.menus++;counts.menuFields+=fields;}
    else {
      assert.ok(['passed','rewritten'].includes(result.evidence?.moderation));
      if(result.evidence.moderation==='rewritten')counts.rewrites++;
      else assert.equal(result.evidence.shown,m.params.args.text,'unlabelled rewrite');
    }
  }
  return counts;
}
export function summarizeExecutions(executions,source) {
  const expected=loadStoryMap().stories.filter(s=>s.classification==='measured-player-visible-text')
    .flatMap(s=>['minor','adult'].map(cls=>`${s.id}/${cls}`)).sort();
  const actual=executions.map(e=>`${e.id}/${e.dataClass}`).sort();
  const complete=isDeepStrictEqual(actual,expected)&&executions.every(e=>e.status==='passed'&&e.source===source);
  const byClass=Object.fromEntries(['minor','adult'].map(cls=>{
    const totals={executions:0,actions:0,fields:0,drops:0,rewrites:0,menus:0,menuFields:0,menuAttempts:0};
    for(const e of executions.filter(e=>e.dataClass===cls&&e.status==='passed'&&e.source===source)) {
      totals.executions++;
      for(const key of Object.keys(totals).filter(k=>k!=='executions'))totals[key]+=e.counts[key];
    }
    return [cls,{...totals,dropDenominator:totals.actions,rewriteDenominator:totals.actions-totals.menuAttempts,
      dropRate:totals.actions?totals.drops/totals.actions:null,
      rewriteRate:totals.actions-totals.menuAttempts?totals.rewrites/(totals.actions-totals.menuAttempts):null}];
  }));
  return {source,executions,complete,byClass,accepted:complete&&Object.values(byClass).every(c=>
    c.actions>0&&c.rewriteDenominator>0&&c.dropRate<0.01&&c.rewriteRate<0.01)};
}
export function main() {
  const map=loadStoryMap();validateStoryMap(map);
  const selected=map.stories.filter(s=>s.classification==='measured-player-visible-text');
  assert.ok(selected.every(s=>s.productReadiness.status==='executable-on-product-path'));
  const dir=path.resolve(process.env.CRAFTMAX_REPLY_EVIDENCE??'.reply-evidence');fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const requested=process.env.CRAFTMAX_REPLY_IDS?.split(',');
  if(requested)assert.ok(requested.every(id=>selected.some(s=>s.id===id)));
  for(const {id} of selected.filter(s=>!requested||requested.includes(s.id)))for(const dataClass of ['minor','adult'].filter(c=>!process.env.CRAFTMAX_REPLY_CLASS||process.env.CRAFTMAX_REPLY_CLASS===c)) {
    const key=`${id}-${dataClass}`,capture=path.join(dir,`${key}.wire.jsonl`),output=path.join(dir,`${key}.json`);
    // Resume only actual matching-source executions; never reuse another HEAD.
    const source=spawnSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).stdout.trim();
    if(fs.existsSync(output)) {
      const saved=JSON.parse(fs.readFileSync(output));
      if(saved.status==='passed'&&saved.source===source)continue;
    }
    fs.rmSync(capture+'.failed',{force:true});
    fs.writeFileSync(capture,'',{mode:0o600});
    process.env.CRAFTMAX_REPLY_CAPTURE=capture;
    const prior=process.env.NODE_OPTIONS;
    process.env.NODE_OPTIONS=`${prior??''} --require=${path.join(root,'evals/replies/capture.cjs')}`;
    console.error(`START ${key}`);
    const result=runStory(id,dataClass);
    if(prior===undefined)delete process.env.NODE_OPTIONS;else process.env.NODE_OPTIONS=prior;
    delete process.env.CRAFTMAX_REPLY_CAPTURE;
    fs.writeFileSync(path.join(dir,`${key}.stdout`),result.stdout,{mode:0o600});
    let record;
    try {
      checkStoryExecution(id,dataClass,result);
      assert.ok(!fs.existsSync(capture+'.failed'),'incomplete wire capture: observer write failed');
      const frames=fs.readFileSync(capture,'utf8').split('\n').filter(Boolean).map(JSON.parse);
      const auditPath=process.env.CRAFTMAX_ACTION_LOG??path.join(process.env.CRAFTMAX_STATE,'paper/plugins/CraftmaxAdapter/actions.jsonl');
      const audit=fs.readFileSync(auditPath,'utf8').split('\n').filter(Boolean).map(JSON.parse);
      record={id,dataClass,status:'passed',counts:measureFrames(frames,{audit,allowInjectedDrop:id==='US-MIN-05'})};
    }catch(e){record={id,dataClass,status:'failed',reason:e.message,exitCode:result.exitCode,error:result.error};}
    record.source=source;
    fs.writeFileSync(output,JSON.stringify(record)+'\n',{mode:0o600});console.error(JSON.stringify(record));
  }
  const executions=selected.flatMap(({id})=>['minor','adult'].map(dataClass=>{
    const file=path.join(dir,`${id}-${dataClass}.json`);
    return fs.existsSync(file)?JSON.parse(fs.readFileSync(file)):{id,dataClass,status:'not-run'};
  }));
  const source=spawnSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).stdout.trim();
  const report=summarizeExecutions(executions,source);
  fs.writeFileSync(path.join(dir,'report.json'),JSON.stringify(report,null,2)+'\n',{mode:0o600});
  console.log(JSON.stringify(report));return report.accepted?0:1;
}
if(process.argv[1]===fileURLToPath(import.meta.url))process.exitCode=main();
