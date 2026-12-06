import {mkdtempSync,readdirSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
const out=mkdtempSync(join(tmpdir(),'craftmax-declarations-'));
try {
  execFileSync(process.execPath,['node_modules/typescript/bin/tsc','--ignoreConfig','--allowJs','--declaration','--emitDeclarationOnly','--module','NodeNext','--target','ES2023','--skipLibCheck','--strict','false','--outDir',out,...readdirSync('src').filter(n=>n.endsWith('.mjs')).map(n=>'src/'+n)],{stdio:'inherit'});
  for(const name of readdirSync(out).filter(n=>n.endsWith('.d.mts'))) {
    const text=readFileSync(join(out,name),'utf8');
    if(process.argv.includes('--check')) {if(readFileSync('src/'+name,'utf8')!==text)throw Error(name+' stale; run npm run gen:declarations');}
    else writeFileSync('src/'+name,text);
  }
} finally {rmSync(out,{recursive:true,force:true});}