// Offline selector/runner for the build catalog: `node evals/build-quality/catalog/run.mjs --list|--case <id>|--tier <1..5>|--all [--json]`.
// Runs the deterministic hard checks on each reference blueprint (no network, no world). Live/dogfood
// harnesses use selectEntries() to pick the same entries and feed entry.prompt to the builder.
import {selectEntries,caseSpec,referenceCapture,CATALOG} from './index.mjs';
import {checkCapture} from '../checks.mjs';
import {pathToFileURL} from 'node:url';
export function evaluate(entry) {
  const r=checkCapture(referenceCapture(entry),caseSpec(entry));
  return {id:entry.id,tier:entry.tier,pass:r.pass,checks:r.checks,cells:r.cells.length,dimensions:r.metrics.dimensions};
}
export function main(argv=process.argv.slice(2),out=console.log) {
  const arg=n=>{const i=argv.indexOf(`--${n}`);return i<0?undefined:argv[i+1];};
  if(argv.includes('--list')){for(const e of CATALOG)out(`${e.id}\ttier=${e.tier}\t${e.sizeClass}\t${e.prompt}`);return 0;}
  if(arg('case')===undefined&&arg('tier')===undefined&&!argv.includes('--all')){out('usage: run.mjs --list | --case <id> | --tier <1..5> | --all [--json]');return 2;}
  const results=selectEntries({case:arg('case'),tier:arg('tier')}).map(evaluate);
  if(argv.includes('--json'))out(JSON.stringify(results));else for(const r of results)out(`${r.pass?'PASS':'FAIL'} ${r.id} tier=${r.tier} cells=${r.cells}`);
  return results.every(r=>r.pass)?0:1;
}
if(import.meta.url===pathToFileURL(process.argv[1]??'').href)process.exitCode=main();
