import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {generateTypes} from '../../../driver/bin/gen-types.mjs';
const pkg=fileURLToPath(new URL('../',import.meta.url));
const run=(cmd,args,cwd=pkg)=>{
  const r=spawnSync(cmd,args,{cwd,encoding:'utf8',timeout:120000});
  assert.equal(r.status,0,r.stdout+r.stderr);return r.stdout;
};
test('package preparation and source-socket tests are serialized',()=>{
  // npm pack runs prepare, replacing staged schemas. Do not race live readers.
  assert.match(JSON.parse(readFileSync(join(pkg,'package.json'))).scripts.test,/--test-concurrency=1/);
});
test('generated protocol, API declarations and standalone trace have no drift',()=>{
  assert.equal(readFileSync(join(pkg,'src/protocol.d.ts'),'utf8'),generateTypes());
  assert.equal(readFileSync(join(pkg,'src/trace.mjs'),'utf8'),readFileSync(join(pkg,'../../driver/kit/trace.mjs'),'utf8'));
  run(process.execPath,['gen-declarations.mjs','--check']);
});
test('typed README is exactly 20 lines and type fixtures compile',()=>{
  const readme=readFileSync(join(pkg,'README.md'),'utf8');
  const example=readme.match(/```ts\n([\s\S]*?)\n```/)[1];
  assert.equal(example.split('\n').length,20);
  assert.ok(readFileSync(join(pkg,'test/types/client.mts'),'utf8').startsWith(example));
  run(process.execPath,['node_modules/typescript/bin/tsc','--noEmit','-p','tsconfig.json']);
});
test('actual tarball installs production-only in isolation and exposes strict TypeScript package exports',t=>{
  const dir=mkdtempSync(join(tmpdir(),'craftmax-package-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const packed=JSON.parse(run('npm',['pack','--json','--pack-destination',dir]))[0];
  const files=packed.files.map(f=>f.path);
  assert.ok(files.includes('src/protocol.d.ts'));assert.ok(files.includes('src/index.d.ts'));
  assert.ok(!files.some(p=>/node_modules|^test\/|^driver\/|^minds\//.test(p)));
  writeFileSync(join(dir,'package.json'),JSON.stringify({name:'sdk-consumer',version:'0.0.0',type:'module',private:true}));
  run('npm',['install','--omit=dev','--no-audit','--no-fund',join(dir,packed.filename)],dir);
  const tree=JSON.parse(run('npm',['ls','--all','--omit=dev','--json'],dir));
  const names=[];function walk(n){for(const [name,dep]of Object.entries(n.dependencies??{})){names.push(name);walk(dep);}}walk(tree);
  for(const name of ['mineflayer','minecraft-data','prismarine-block','typescript','@types/ws'])assert.ok(!names.includes(name),name);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(dir,'node_modules/@softmax/craftmax-client/package.json'))).dependencies).sort(),['ajv','ws']);
  run(process.execPath,['--input-type=module','-e',"import {Connector,AgentSession,endpointConfig,WireError} from '@softmax/craftmax-client'; const c=new Connector({url:'ws://127.0.0.1:1'}); if(!(new AgentSession(c).connector===c) || !(new WireError('x') instanceof Error) || typeof endpointConfig!=='function')process.exit(1);"],dir);
  // Typecheck the INSTALLED package with no @types/ws and no skipLibCheck.
  const source=readFileSync(join(pkg,'test/types/client.mts'),'utf8');
  writeFileSync(join(dir,'consumer.mts'),source);
  const config={compilerOptions:{strict:true,noEmit:true,module:'NodeNext',target:'ES2023',typeRoots:[join(pkg,'node_modules/@types')],types:['node']},files:['consumer.mts']};
  writeFileSync(join(dir,'tsconfig.json'),JSON.stringify(config));
  run(process.execPath,[join(pkg,'node_modules/typescript/bin/tsc'),'--noEmit','-p',join(dir,'tsconfig.json')],dir);
  writeFileSync(join(dir,'consumer.mts'),source.replace(/^.*@ts-expect-error.*\n/gm,''));
  const bad=spawnSync(process.execPath,[join(pkg,'node_modules/typescript/bin/tsc'),'--noEmit','-p',join(dir,'tsconfig.json')],{encoding:'utf8'});
  assert.notEqual(bad.status,0);
  for(const field of ['duration','mc.typo','options','click_token','items','click'])assert.ok(bad.stdout.includes(field),bad.stdout);
});
