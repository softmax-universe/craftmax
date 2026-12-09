#!/usr/bin/env node
import { readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { runScenarios, cells } from './evidence.mjs';
export const SCENARIO_IDS=['follow_me','say_hi_in_game','clear_buildings_keep_ground','build_5x5_house_with_door_and_roof','build_castle_with_walls_and_towers','goal_pivot_reconciliation'];
export function loadSuite(){
  const suite=JSON.parse(readFileSync(new URL('./scenarios.json',import.meta.url),'utf8'));
  if(suite.version!==1 || suite.scenarios.length!==SCENARIO_IDS.length || new Set(suite.scenarios.map(s=>s.id)).size!==SCENARIO_IDS.length || SCENARIO_IDS.some(id=>!suite.scenarios.some(s=>s.id===id)))throw Error('Scenario suite must contain exactly the six required IDs');
  cells(suite.arena);
  for(const s of suite.scenarios)if(!Number.isSafeInteger(s.timeoutMs)||s.timeoutMs<=0||!s.prompts.length||s.prompts.some(p=>typeof p.text!=='string'||!p.text))throw Error('Invalid scenario');
  return suite;
}
export async function run({fixture=false,signal}={}){
  const suite=loadSuite();
  const commit=execFileSync('git',['rev-parse','HEAD'],{cwd:fileURLToPath(new URL('../..',import.meta.url)),encoding:'utf8'}).trim();
  let openSession;
  if(fixture)({openFixtureSession:openSession}=await import('./fixture.mjs'));
  else {
    const {loadHost,openLiveSession}=await import('./live.mjs');
    const host=await loadHost();
    if(process.env.EULA!=='TRUE')throw Error('Set EULA=TRUE to accept the Minecraft EULA for this disposable local server');
    openSession=(definition,arena,signal)=>openLiveSession(definition,arena,signal,{host});
  }
  return runScenarios(suite,{openSession,mode:fixture?'fixture':'live',commit,signal});
}
async function main(args){
  let fixture=false,output;
  for(let i=0;i<args.length;i++){
    if(args[i]==='--fixture')fixture=true;
    else if(args[i]==='--output'&&args[i+1])output=resolve(args[++i]);
    else if(args[i]==='--help'){console.log('node evals/pip-e2e/run.mjs [--fixture] --output PATH');return;}
    else throw Error('Unknown or incomplete argument');
  }
  if(!output)throw Error('--output is required');
  if(existsSync(output))throw Error('Refusing to overwrite benchmark evidence');
  const controller=new AbortController();
  const abort=()=>controller.abort(new Error('Interrupted'));
  process.once('SIGINT',abort);process.once('SIGTERM',abort);
  try {
    const evidence=await run({fixture,signal:controller.signal});
    mkdirSync(dirname(output),{recursive:true,mode:0o700});
    writeFileSync(output,JSON.stringify(evidence)+'\n',{flag:'wx',mode:0o600});
    if(evidence.interrupted)process.exitCode=2;
    console.log(JSON.stringify({output,mode:evidence.mode,scenarios:evidence.scenarios.map(s=>({id:s.id,status:s.status}))}));
  } finally {process.off('SIGINT',abort);process.off('SIGTERM',abort);}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=2;});
