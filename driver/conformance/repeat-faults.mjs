#!/usr/bin/env node
// Real-wall-clock repeatability evidence; stop at the first failed invocation.
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root=fileURLToPath(new URL('../../',import.meta.url));
const out=resolve(process.argv[2] ?? `${root}/docs/evidence/faults`);
mkdirSync(out,{recursive:true});
const summary=[];
for(let run=1;run<=20;run++) {
  const result=spawnSync('npm',['--prefix','driver','run','conformance','--','--suite','faults'],{cwd:root,env:process.env,encoding:'utf8',timeout:180000});
  const output=(result.stdout ?? '')+(result.stderr ?? '');
  writeFileSync(`${out}/run-${String(run).padStart(2,'0')}.tap`,output);
  const count=name=>Number(output.match(new RegExp(`^# ${name} (\\d+)$`,'m'))?.[1] ?? -1);
  const row={run,exit:result.status,tests:count('tests'),pass:count('pass'),fail:count('fail')};
  summary.push(row);writeFileSync(`${out}/runs.json`,JSON.stringify(summary,null,2)+'\n');
  console.log(JSON.stringify(row));
  if(result.status!==0 || row.pass!==6 || row.fail!==0)process.exit(1);
}
