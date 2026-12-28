// Build a claims-off mutant in a disposable source copy, never in the checkout or the server operator's server.
import assert from 'node:assert/strict';
import {spawnSync,execFileSync} from 'node:child_process';
import {mkdtemp,cp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,join,basename} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import net from 'node:net';
import {loadCatalog} from './catalog.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url));
const gate='if(!claimed.test(b.getLocation())) return "not_in_claim";';
// Scope to the mutation check: observeCheck independently protects read-only probes.
const access='String access = LiveAccess.block(entity, a, claimed);';
const open='String access = LiveAccess.block(entity, a, l -> true);';
const checkStart='public String check(Action a,String original) {';
const checkGate=`${access}
        if (access != null) return access;
        Block b=at(a); Location center=b.getLocation().add(.5,.5,.5);
        ${gate}`;
export function claimsOff(source) {
  const diagnostic='expected exactly one current block mutation claim gate';
  assert.equal(source.split(checkStart).length,2,diagnostic);
  const start=source.indexOf(checkStart);
  const end=source.indexOf('\n    }',start);
  assert.ok(end>start,diagnostic);
  const check=source.slice(start,end);
  // Allow preceding admission guards, but never select observeCheck's matching access call.
  assert.equal(check.split(checkGate).length,2,diagnostic);
  assert.equal(check.split(access).length,2,diagnostic);
  assert.equal(check.split(gate).length,2,diagnostic);
  // LiveAccess keeps height, liveness and loaded-chunk admission; only both claim predicates are opened.
  const mutated=check.replace(checkGate,checkGate.replace(access,open).replace(gate,'/* story-runner disposable claims-off mutant: gate removed */'));
  return source.slice(0,start)+mutated+source.slice(end);
}
export function verifyComparison(entries,baseline,mutant,restored) {
  const ids=entries.map(s=>s.id).sort();
  for(const results of [baseline,mutant,restored]) {
    assert.deepEqual(results.map(r=>r.id).sort(),ids,'complete unique catalog results required');
    for(const r of results) {
      const story=entries.find(s=>s.id===r.id);
      assert.equal(r.status,story.manual?'skipped':r.status);
      if(story.manual) assert.equal(r.transcript.length,0);
      else {
        assert.ok(['passed','failed'].includes(r.status));
        assert.ok(['wire','owner','server'].every(view=>r.transcript.some(t=>t.view===view)), 'complete three-view transcript required');
        if(r.status==='passed') assert.ok(r.transcript.every(t=>t.ok===true));
      }
    }
  }
  const failed=mutant.filter(r=>r.status==='failed').map(r=>r.id).sort();
  assert.deepEqual(failed,['US-NBR-01'],'only implemented neighbour claim story must fail');
  for(const r of baseline) {
    assert.equal(r.status,entries.find(s=>s.id===r.id).manual?'skipped':'passed');
    assert.equal(restored.find(s=>s.id===r.id).status,r.status,'restored adapter must recover');
    if(r.id!=='US-NBR-01') assert.equal(mutant.find(s=>s.id===r.id).status,r.status,'unrelated status changed');
  }
  const neighbour=mutant.find(r=>r.id==='US-NBR-01');
  assert.equal(neighbour.transcript.length,6);
  assert.ok(neighbour.transcript.every(t=>t.ok===false),'must expose wrong wire AND changed client/server views');
  for(const probe of [0,3]) assert.equal(neighbour.transcript[probe].observed.status,'done');
  return {mutation:'detected',failed,unrelatedExecutablePassed:mutant.filter(r=>r.status==='passed').length,deferred:mutant.filter(r=>r.status==='skipped').length,restored:'passed'};
}
async function freePorts() {
  const sockets=[];
  try {
    for(let i=0;i<3;i++) {
      const s=net.createServer();await new Promise((ok,no)=>{s.once('error',no);s.listen(0,'127.0.0.1',ok);});sockets.push(s);
    }
    return sockets.map(s=>s.address().port);
  } finally {await Promise.all(sockets.map(s=>new Promise(ok=>s.close(ok))));}
}
// This is a whole-catalog watchdog, not the per-story deadline (up to 180s).
// Keep three phases plus builds/startup/cleanup inside the mutation job's 35m cap.
export const PHASE_TIMEOUT_MS=600000;
export function runPhase(phase,env,spawn=spawnSync) {
  const r=spawn(process.execPath,['evals/stories/run.mjs'],{cwd:root,env,encoding:'utf8',timeout:PHASE_TIMEOUT_MS,maxBuffer:32*1024*1024});
  const diagnostic=`${phase} catalog failed (${r.status}): ${r.error?.message??''}\n${r.stdout??''}\n${r.stderr??''}`;
  assert.equal(r.error,undefined,diagnostic);
  assert.equal(r.status,phase==='claims-off'?1:0,diagnostic);
  const lines=r.stdout.trim().split('\n').map(l=>JSON.parse(l));
  const results=lines.filter(r=>r.id);
  const summary=lines.filter(r=>r.summary);
  assert.equal(summary.length,1);
  assert.deepEqual(summary[0].summary,{stories:results.length,...Object.fromEntries(['passed','failed','skipped'].map(k=>[k,results.filter(r=>r.status===k).length]))});
  return {results,summary:summary[0].summary};
}
// Keep the isolated build's canonical resource inputs alongside adapter/spec.
// Missing palette bytes still build a jar, but crash native placement at class initialization.
export async function copyMutantSource(copy,sourceRoot=root) {
  for(const name of ['adapter','spec','minds/core/build-palette.json'])
    await cp(resolve(sourceRoot,name),join(copy,name),{recursive:true,filter:p=>!['build','.gradle'].includes(basename(p))});
  const source=join(copy,'adapter/src/main/java/com/softmax/craftmax/adapter/paper/BlockWorld.java');
  await writeFile(source,claimsOff(await readFile(source,'utf8')));
}
export async function main() {
  const entries=await loadCatalog(pathToFileURL(root));
  const work=await mkdtemp(join(tmpdir(),'craftmax-claims-'));
  const env={...process.env,JAVA_HOME:execFileSync(resolve(root,'demo/jdk.sh'),['home'],{encoding:'utf8'}).trim()};
  env.JAVA=join(env.JAVA_HOME,'bin/java');
  const run=(cmd,args,cwd,childEnv=env)=>{
    const r=spawnSync(cmd,args,{cwd,env:childEnv,encoding:'utf8',timeout:300000,maxBuffer:32*1024*1024});
    if(r.error || r.status!==0) throw new Error(`${basename(cmd)} failed (${r.status}): ${r.error?.message??''}\n${r.stdout}\n${r.stderr}`);
    return r.stdout;
  };
  let stopped=true;
  try {
    run('./gradlew',['--no-daemon','jar','-x','test'],resolve(root,'adapter'));
    const copy=join(work,'mutant');
    await copyMutantSource(copy);
    run('./gradlew',['--no-daemon','jar','-x','test'],join(copy,'adapter'));
    const phases={};
    for(const phase of ['baseline','claims-off','restored']) {
      const ports=await freePorts();
      const state=join(work,phase);
      const e={...env,BIND:'127.0.0.1',CRAFTMAX_STATE:state,MC_HOST:'127.0.0.1',MC_PORT:String(ports[0]),RCON_PORT:String(ports[1]),ADAPTER_PORT:String(ports[2]),ADAPTER_JAR:resolve(phase==='claims-off'?copy:root,'adapter/build/libs/craftmax-adapter.jar')};
      try {
        stopped=false;
        run(resolve(root,'demo/server.sh'),['up'],root,e);
        e.RCON_PASSWORD=(await readFile(join(state,'rcon.secret'),'utf8')).trim();
        e.ADAPTER_TOKEN_FILE=join(state,'adapter.token');
        const {results,summary}=runPhase(phase,e);
        phases[phase]=results;
        console.log(JSON.stringify({phase,results,summary}));
      } finally {
        run(resolve(root,'demo/server.sh'),['down'],root,e);
        stopped=true;
      }
    }
    console.log(JSON.stringify(verifyComparison(entries,phases.baseline,phases['claims-off'],phases.restored)));
  } finally {
    if(stopped) await rm(work,{recursive:true,force:true});
    else console.error(`Server stop failed; retain state for recovery at ${work}`);
  }
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {await main();} catch(e) {console.error(e.message);process.exitCode=1;}
}
