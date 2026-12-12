// Offline selector/runner: --list | --case <id> | --tier <1..5> | --all [--json].
import {parseArgs} from 'node:util';
import {selectEntries,checkCatalogCapture,referenceCapture,CATALOG} from './index.mjs';
import {pathToFileURL} from 'node:url';
export function evaluate(entry) {
  const r=checkCatalogCapture(referenceCapture(entry),entry);
  return {id:entry.id,tier:entry.tier,pass:r.pass,checks:r.checks,cells:r.cells.length,dimensions:r.metrics.dimensions};
}
export function main(argv=process.argv.slice(2),out=console.log) {
  try {
    const {values:v,tokens}=parseArgs({args:argv,strict:true,allowPositionals:false,tokens:true,options:{
      list:{type:'boolean'},case:{type:'string'},tier:{type:'string'},all:{type:'boolean'},json:{type:'boolean'}}});
    const selectors=tokens.filter(t=>['list','case','tier','all'].includes(t.name));
    if(selectors.length!==1||tokens.length!==new Set(tokens.map(t=>t.name)).size)throw new Error('choose exactly one selector');
    if(v.list){for(const e of CATALOG)out(`${e.id}\ttier=${e.tier}\t${e.sizeClass}\t${e.prompt}`);return 0;}
    const results=selectEntries({case:v.case,tier:v.tier}).map(evaluate);
    if(v.json)out(JSON.stringify(results));else for(const r of results)out(`${r.pass?'PASS':'FAIL'} ${r.id} tier=${r.tier} cells=${r.cells}`);
    return results.every(r=>r.pass)?0:1;
  } catch(error) {
    out(`usage: run.mjs --list | --case <id> | --tier <1..5> | --all [--json]: ${error.message}`);return 2;
  }
}
if(import.meta.url===pathToFileURL(process.argv[1]??'').href)process.exitCode=main();
