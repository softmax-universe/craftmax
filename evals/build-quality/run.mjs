// Owned Paper evaluation entry point. A live operator supplies the physical and judge ports.
import {resolve} from 'node:path';
import {tickOptions} from '../tick-control.mjs';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {runPaperRun,selectRunCases} from './paper-runner.mjs';

export function planRun(args) {
  const ticks=tickOptions(args);args=ticks.args;
  const {values}=parseArgs({args,options:{
    plan:{type:'boolean'},live:{type:'boolean'},config:{type:'string'},
    case:{type:'string'},tier:{type:'string'}
  }});
  if(Number(Boolean(values.plan))+Number(Boolean(values.live))!==1
    ||Boolean(values.config)!==Boolean(values.live)
    ||(values.case!==undefined&&values.tier!==undefined)) {
    throw new TypeError('usage: run.mjs (--plan | --live --config <module>) [--case <id> | --tier <1..5>]');
  }
  const catalog=values.case!==undefined?{case:values.case}:values.tier!==undefined?{tier:values.tier}:undefined;
  const cases=selectRunCases(catalog);
  return {tickMode:ticks.tickMode,freezeDuringLlm:ticks.freezeDuringLlm,catalog,cases,scheduled:cases.map(({id})=>({id,caseId:id})),config:values.config};
}

async function main(args) {
  const {catalog,cases,scheduled,config,tickMode,freezeDuringLlm}=planRun(args);
  if(!config) {
    console.log(JSON.stringify({mode:'plan',cases,scheduled},null,2));
    return 0;
  }
  const {default:options}=await import(pathToFileURL(resolve(config)).href);
  if(options?.physicalPort?.mode!=='live-paper'||options?.port?.mode!=='live') {
    throw new TypeError('live config must supply live-paper and live judge ports');
  }
  const {report,results}=await runPaperRun({...options,catalog,scheduled,tickMode,freezeDuringLlm});
  console.log(JSON.stringify({report,results:results.map(({id,caseId,status,passed,reason,hard})=>
    ({id,caseId,status,passed,reason,checks:hard?.checks}))},null,2));
  return results.every(result=>result.passed)?0:1;
}

if(import.meta.url===pathToFileURL(process.argv[1]??'').href) {
  try {process.exitCode=await main(process.argv.slice(2));}
  catch(error) {console.error(error.message);process.exitCode=2;}
}
