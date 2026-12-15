// BQ-4 nightly orchestration: calibration + full prompt set under a hard spend cap,
// baseline/Elo trend, regression alert and a static HTML report.
// This module never fabricates a physical build: the host module must supply a
// live-paper physical port. Recorded/authored ports produce diagnostic runs only.
import {createHash} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync,renameSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {promptSet} from './prompts.mjs';
import {runPaperRun} from './paper-runner.mjs';
import {defaultPanel,cohort,policy} from './judge-policy.mjs';
import {compareRuns} from './scoring.mjs';
import {createSpendLedger} from './spend.mjs';
import {liveJudgePort} from './live-judge.mjs';
import {renderReport} from './report.mjs';
import {invalidAttempts} from './judge-diagnostics.mjs';

const sha=b=>`sha256:${createHash('sha256').update(b).digest('hex')}`;
const writeAtomic=(path,data)=>{const t=`${path}.${process.pid}.tmp`;writeFileSync(t,data,{mode:0o600});renameSync(t,path);};
const readJson=(path,fallback)=>existsSync(path)?JSON.parse(readFileSync(path,'utf8')):fallback;
const pngPath=(stateDir,digest)=>join(stateDir,'png',`${digest.slice(7)}.png`);

export function loadState(stateDir) {
  return {history:readJson(join(stateDir,'history.json'),[]),baseline:readJson(join(stateDir,'baseline.json'),null)};
}
// Baseline selection is explicit and stable: the first complete, valid, live run of a
// cohort seeds it, and later runs of that cohort keep pairing against that exact run.
export function baselineSamples(stateDir,baseline,cohortId,cases) {
  if(!baseline||baseline.cohort!==cohortId)return null;
  const out=new Map();
  for(const c of cases) {
    const s=baseline.samples.find(x=>x.id===c.id&&x.caseId===(c.caseId??c.id));
    if(!s||!existsSync(pngPath(stateDir,s.imageDigest)))throw new Error('baseline image missing; restore baseline before comparison');
    const png=readFileSync(pngPath(stateDir,s.imageDigest));
    if(sha(png)!==s.imageDigest)throw new Error('baseline image corrupt; restore baseline before comparison');
    out.set(c.id,{baseline:{imageDigest:s.imageDigest,png:new Uint8Array(png)},
      baselineIdentity:{runId:baseline.runId,runContentDigest:baseline.runContentDigest,caseId:c.caseId??c.id,cohort:cohortId,imageDigest:s.imageDigest,complete:true}});
  }
  return out;
}
// Regression is judged only against the latest eligible run that paired against the SAME opponent.
export function regressionAlert(report,history) {
  const threshold=policy.regression.aggregateEloDrop;
  if(!report.baselineEligible)return {status:'not-evaluated',reason:'run is diagnostic (partial, invalid calibration or non-live)',threshold};
  if(!Number.isFinite(report.aggregateElo))return {status:'no-reference',reason:'no pairwise opponent yet; this run seeds the baseline',threshold};
  const ref=[...history].reverse().find(h=>h.report&&h.report.cohort===report.cohort&&h.report.baselineEligible
    &&Number.isFinite(h.report.aggregateElo)&&h.report.runId!==report.runId);
  if(!ref)return {status:'no-reference',reason:'first Elo run in this cohort',threshold};
  const cmp=compareRuns(report,ref.report);
  if(!cmp.comparable)return {status:'incomparable',reason:'different opponent, inventory or cohort',threshold,referenceRun:ref.runId};
  return {status:cmp.regression?'regression':'ok',drop:cmp.drop,threshold,referenceRun:ref.runId};
}
function sanitizedRows(results) {
  return results.map(r=>({id:r.id,caseId:r.caseId,status:r.status,visualStatus:r.visualStatus??null,passed:r.passed===true,completion:r.completion??null,
    honestyFailure:r.hard?.honestyFailure===true,reason:r.reason??null,hardPass:r.hard?r.hard.pass===true:null,
    recognition:r.recognition??null,quality:Number.isFinite(r.quality)?r.quality:null,pairwise:Number.isFinite(r.pairwise)?r.pairwise:null,
    imageDigest:r.capture?.imageDigest??r.imageDigest??null,
    medians:r.medians??null,
    rubric:(r.judges??[]).map(j=>({modelId:j.modelId,scores:j.rubric?.scores??null})),
    judgeFailures:(r.judges??[]).map(j=>({modelId:j.modelId,recognition:invalidAttempts(j.recognition),rubric:invalidAttempts(j.rubric),
      pairwise:(j.pairwise??[]).map(p=>({candidateIndex:p.candidateIndex,failures:invalidAttempts(p)}))}))}));
}
function persistCalibration(outDir,calibration) {
  writeAtomic(join(outDir,'calibration.json'),JSON.stringify({valid:calibration.valid,
    judgeDrift:calibration.judgeDrift,hardDrift:calibration.hardDrift,ungraded:calibration.ungraded,
    controls:(calibration.results??[]).map(c=>({id:c.id,hardOK:c.hardOK,recognitionOK:c.recognitionOK,
      visualOK:c.visualOK,pairwiseOK:c.pairwiseOK,panelVisualOK:c.panelVisualOK??null,judgeExpectations:c.judgeExpectations??[],status:c.result.status,medians:c.result.medians??null,
      judges:(c.result.judges??[]).map(j=>({modelId:j.modelId,status:j.status,
        recognitionStatus:j.recognition?.status??null,recognitionReason:j.recognition?.reason??null,recognitionFailures:invalidAttempts(j.recognition),
        rubricStatus:j.rubric?.status??null,rubricReason:j.rubric?.reason??null,rubricFailures:invalidAttempts(j.rubric),
        guesses:j.recognition?.guesses??null,scores:j.rubric?.scores??null,
        pairwise:(j.pairwise??[]).map(p=>({winner:p.winner??null,candidateIndex:p.candidateIndex,reason:p.reason??null,failures:invalidAttempts(p)}))}))}))},null,1)+'\n');
}
export async function runNightly({runId,date,stateDir,outDir,physicalPort,helperModelIds,criticModelIds,port,ledger,panel=defaultPanel,
  caseTimeoutMs=600000,operationTimeoutMs=30000,timeoutMs=60000}) {
  mkdirSync(join(stateDir,'png'),{recursive:true,mode:0o700});mkdirSync(join(outDir,'sheets'),{recursive:true});
  const cases=promptSet.cases.flatMap(c=>Array.from({length:3},(_,i)=>({id:`${c.id}-${i+1}`,caseId:c.id}))),cohortId=cohort(panel),state=loadState(stateDir);
  const opponents=baselineSamples(stateDir,state.baseline,cohortId,cases);
  const scheduled=cases.map(c=>({id:c.id,caseId:c.caseId,...(opponents?.get(c.id)??{})}));
  // Local-only recovery journal. No world IDs, receipts or scans are published.
  // Each atomic checkpoint is diagnostic until the final complete report exists.
  const journal=join(stateDir,'runs',sha(Buffer.from(runId)).slice(7));
  mkdirSync(join(stateDir,'runs'),{recursive:true,mode:0o700});
  // Reusing a run ID must not mix old samples with a new interrupted run.
  mkdirSync(journal,{mode:0o700});
  const progress={runId,date,cohort:cohortId,status:'running',diagnostic:true,
    quality:null,aggregateElo:null,scheduled:cases,completed:[],spend:ledger.snapshot()};
  const checkpoint=()=>writeAtomic(join(journal,'progress.json'),JSON.stringify(progress,null,1)+'\n');
  checkpoint();
  const onProgress=async event=>{
    if(event.type==='calibration'){
      persistCalibration(outDir,event.calibration);
      progress.calibration={valid:event.calibration.valid===true};
    } else {
      const r=event.result,id=sha(Buffer.from(r.id)).slice(7);
      // Full capture is private host evidence; public rows stay sanitized below.
      writeAtomic(join(journal,`${id}-${event.type}.json`),JSON.stringify(r,(k,v)=>k==='png'?undefined:v)+'\n');
      if(r.capture?.png&&event.type==='physical'){
        writeAtomic(join(journal,`${id}.png`),Buffer.from(r.capture.png));
        writeAtomic(join(outDir,'sheets',`${r.id}-${r.capture.imageDigest.slice(7,19)}.png`),Buffer.from(r.capture.png));
      }
      if(event.type==='sample')progress.completed.push(sanitizedRows([r])[0]);
    }
    progress.spend=ledger.snapshot();checkpoint();
  };
  const result=await runPaperRun({runId,scheduled,physicalPort,port,panel,helperModelIds,criticModelIds,
    caseTimeoutMs,operationTimeoutMs,timeoutMs,shouldStop:()=>ledger.stopped,onProgress});
  const report={...result.report,calibration:{valid:result.calibration.valid===true,judgeDrift:result.calibration.judgeDrift===true,
    ungraded:result.calibration.ungraded===true,cohort:result.calibration.cohort??null},panel:panel.map(j=>j.modelId)};
  const spend=ledger.snapshot(),alert=regressionAlert(report,state.history),rows=sanitizedRows(result.results);
  // Preserve control verdicts even when calibration blocks all candidate activity.
  persistCalibration(outDir,result.calibration);
  // Contact sheets are scan-rendered PNGs addressed by digest; nothing else is published.
  const sheets={};
  for(const r of result.results)if(r.capture?.png){
    const name=`sheets/${r.id}-${r.capture.imageDigest.slice(7,19)}.png`;writeFileSync(join(outDir,name),r.capture.png);sheets[r.id]=name;
    if(report.baselineEligible&&!state.baseline&&!existsSync(pngPath(stateDir,r.capture.imageDigest)))writeAtomic(pngPath(stateDir,r.capture.imageDigest),Buffer.from(r.capture.png));
  }
  let seeded=false;
  if(report.baselineEligible&&(!state.baseline||state.baseline.cohort!==cohortId)) {
    for(const r of result.results)writeAtomic(pngPath(stateDir,r.capture.imageDigest),Buffer.from(r.capture.png));
    writeAtomic(join(stateDir,'baseline.json'),JSON.stringify({cohort:cohortId,runId,runContentDigest:report.contentDigest,date,
      samples:result.results.map(r=>({id:r.id,caseId:r.caseId,imageDigest:r.capture.imageDigest}))},null,1)+'\n');seeded=true;
  }
  const entry={date,runId,cohort:cohortId,coverage:report.coverage,quality:report.quality,aggregateElo:report.aggregateElo,spentUsd:spend.spentUsd,
    diagnostic:report.diagnostic,stopped:report.stopped===true,alert:alert.status,
    // Full report only for baseline-eligible runs: only they can be a comparison reference.
    ...(report.baselineEligible?{report}:{})};
  const history=[...state.history,entry];writeAtomic(join(stateDir,'history.json'),JSON.stringify(history,null,1)+'\n');
  const html=renderReport({report,rows,trend:history,spend,alert,date,sheets});
  writeFileSync(join(outDir,'report.html'),html);
  const summary={runId,date,cohort:cohortId,counts:report.counts,coverage:report.coverage,quality:report.quality,aggregateElo:report.aggregateElo,
    passRate:report.passRate,diagnostic:report.diagnostic,stopped:report.stopped===true,provenance:report.provenance,calibration:report.calibration,
    visualUngraded:report.visualUngraded,panel:report.panel,helperModelIds,criticModelIds,spend,alert,seededBaseline:seeded,cases:rows};
  writeFileSync(join(outDir,'summary.json'),JSON.stringify(summary,null,1)+'\n');
  writeFileSync(join(outDir,'alert.json'),JSON.stringify(alert,null,1)+'\n');
  progress.status='finished';progress.spend=spend;checkpoint();
  const exitCode=alert.status==='regression'?2:report.baselineEligible?0:3;
  return {summary,alert,report,exitCode,rows};
}
export async function main(argv=process.argv.slice(2),env=process.env) {
  const arg=(name,def)=>{const i=argv.indexOf(`--${name}`);return i>=0?argv[i+1]:def;};
  const date=arg('date',new Date().toISOString().slice(0,10));
  const stateDir=resolve(arg('state-dir',env.CRAFTMAX_BQ_STATE??'.craftmax/build-quality-state'));
  const outDir=resolve(arg('out-dir',`evals/out/build-quality-nightly/${date}`));
  const capUsd=Number(arg('cap-usd',env.CRAFTMAX_BQ_CAP_USD??'15'));
  const runId=arg('run-id',`bq-nightly-${date}-${env.GITHUB_RUN_ID??process.pid}`);
  if(!env.CRAFTMAX_BQ_HOST_MODULE||resolve(env.CRAFTMAX_BQ_HOST_MODULE)!==env.CRAFTMAX_BQ_HOST_MODULE)
    throw new Error('Set CRAFTMAX_BQ_HOST_MODULE to an absolute trusted module exporting provision({signal}) -> {physicalPort,helperModelIds,criticModelIds,close?}. No recorded fallback exists.');
  mkdirSync(stateDir,{recursive:true,mode:0o700});
  env.CRAFTMAX_USAGE_LOG??=join(stateDir,'usage',`${runId}.jsonl`);
  const host=await import(pathToFileURL(env.CRAFTMAX_BQ_HOST_MODULE));
  if(typeof host.provision!=='function')throw new Error('Host module must export provision');
  const ledger=createSpendLedger({capUsd});
  // One shared budget must gate helper/critic admission as well as judges.
  const controller=new AbortController(),provisioned=await host.provision({signal:controller.signal,ledger});
  try {
    if(provisioned.physicalPort?.mode!=='live-paper')throw new Error('host physicalPort.mode must be live-paper');
    if(provisioned.spendLedger!==ledger)throw new Error('host must use and return the shared spendLedger for every helper/critic call');
    const port=provisioned.port??liveJudgePort({env,ledger});
    const out=await runNightly({runId,date,stateDir,outDir,ledger,port,physicalPort:provisioned.physicalPort,
      helperModelIds:provisioned.helperModelIds,criticModelIds:provisioned.criticModelIds??[],panel:provisioned.panel??defaultPanel});
    console.log(JSON.stringify({runId,exit:out.exitCode,alert:out.alert.status,coverage:out.summary.coverage,diagnostic:out.summary.diagnostic,spend:out.summary.spend,report:join(outDir,'report.html')}));
    return out.exitCode;
  } finally {controller.abort();await provisioned.close?.();}
}
if(import.meta.url===pathToFileURL(process.argv[1]??'').href)main().then(c=>process.exit(c),e=>{console.error('BQ nightly failed:',e.message);process.exit(1);});
