// Reproducible fresh-process captures; report failures too, never manufacture passes.
import {execFileSync,spawnSync} from 'node:child_process';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {resolve,sep} from 'node:path';
const root=resolve(fileURLToPath(new URL('../..',import.meta.url)));
if(process.argv.length>3)throw Error('expected at most one fresh output directory');
const path=resolve(root,process.argv[2]??'docs/evidence/load/wire-baseline');
if(!path.startsWith(root+sep))throw Error('output must be inside this checkout');
const output=pathToFileURL(path+sep);
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const sourcePaths=['ops/load/fleet.mjs','ops/load/capture.mjs','ops/load/run.sh','connector/index.mjs','connector/test/endpoint.mjs','ops/metrics/metrics.mjs','evals/owner/fake.mjs','evals/personas.mjs'];
const sources={};
for(const path of sourcePaths)sources[path]=hash(await readFile(new URL('../../'+path,import.meta.url)));
const manifest={version:1,capturedAt:new Date().toISOString(),baseCommit:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),
  dirtyPaths:execFileSync('git',['status','--porcelain'],{cwd:root,encoding:'utf8'}).trim().split('\n').filter(Boolean),sources,runs:[]};
// Refuse existing evidence directories, including partial/failed captures.
await mkdir(new URL('..',output),{recursive:true});
await mkdir(output);
let failed=false;
for(const size of [300,1000,3000]){
  const args=['ops/load/fleet.mjs','--size',String(size),'--rounds','5','--interval-ms','1000','--adapters','3'];
  const run=spawnSync(process.execPath,args,{cwd:root,encoding:'utf8',timeout:180000,maxBuffer:4*1024*1024});
  const file=`fleet-${size}.json`;
  // Raw subprocess result retained even if parsing fails; stderr is not copied:
  // it may contain arbitrary dependency/payload reflections.
  await writeFile(new URL(file,output),run.stdout??'');
  let report;
  try {report=JSON.parse(run.stdout);}catch {failed=true;}
  const status=run.status===0&&report?.status==='passed-fixture-only'?'passed-fixture-only':'failed';
  failed ||= status==='failed';
  const entry={command:`node ${args.join(' ')}`,file,sha256:hash(run.stdout??''),exitCode:run.status,status,
    expected:report?.expected??null,completed:report?.completed??null,wallMs:report?.wallMs??null};
  manifest.runs.push(entry);console.log(JSON.stringify(entry));
}
await writeFile(new URL('manifest.json',output),JSON.stringify(manifest,null,2)+'\n');
if(failed)process.exitCode=1;
