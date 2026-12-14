import { mkdir, writeFile, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { runNoReset } from './no-reset.mjs';
export async function runNoResetCLI(){
  const output=new URL('../out/no-reset.json',import.meta.url);
  const persist=async report=>{
    await mkdir(new URL('../out/',import.meta.url),{recursive:true});
    const temporary=new URL('no-reset.json.tmp',output);
    await writeFile(temporary,JSON.stringify(report,null,2)+'\n');await rename(temporary,output);
  };
  const report=await runNoReset({openHost:async()=>{
    const {openNoResetPaper}=await import('./no-reset-paper.mjs');return openNoResetPaper();
  },persist});
  console.log(JSON.stringify({scope:report.scope,passed:report.passed,passRate:report.passRate,
    tasks:report.tasks.length,requested:report.requested,output:fileURLToPath(output),error:report.error,cleanupError:report.cleanupError}));
  process.exitCode=report.passed?0:1;
}
