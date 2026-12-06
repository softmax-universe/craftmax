#!/usr/bin/env node
// Build a source-only kit; dependencies are installed from the included lockfile.
// Haul, build and mine import minds/: repo integration gates, not adapter interface checks.
import {mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync, copyFileSync, rmSync, lstatSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve, relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync, execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const out=resolve(process.argv[2] ?? join(root,'dist'));
const version=JSON.parse(readFileSync(join(root,'driver/kit/version.json'))).version;
const stage=mkdtempSync(join(tmpdir(),'craftmax-kit-'));
const kit=join(stage,`craftmax-conformance-${version}`);
const excluded=new Set(['wire-log.test.mjs','run.mjs','repeat-faults.mjs','config.demo.json','build.mjs','build.test.mjs','haul.test.mjs','haul-owner-fixture.mjs','mine.test.mjs','mine-fixture.mjs']);
export const forbidden=['aide-harness','cogletd','coglet','coworld'];
try {
  mkdirSync(kit,{recursive:true});
  function copy(source,target) {
    if(lstatSync(source).isSymbolicLink()) throw new Error('source symlink forbidden');
    if(lstatSync(source).isDirectory()) {
      mkdirSync(target,{recursive:true});
      for(const name of readdirSync(source).sort()) if(!(source.endsWith('/conformance') && excluded.has(name)) && !(source.endsWith('/kit') && name==='build.mjs')) copy(join(source,name),join(target,name));
    } else {
      const bytes=readFileSync(source);
      if(forbidden.some(term=>bytes.toString('utf8').toLowerCase().includes(term))) throw new Error(`partner boundary: ${relative(root,source)}`);
      mkdirSync(dirname(target),{recursive:true});copyFileSync(source,target);
    }
  }
  for(const name of ['spec','driver/src','driver/bin','driver/examples','driver/conformance','driver/kit','driver/package.json','driver/package-lock.json','driver/tsconfig.json','driver/.npmrc']) copy(join(root,name),join(kit,name));
  for(const name of ['src','spec','package.json','README.md','LICENSE'])
    copy(join(root,'sdk/js',name),join(kit,'driver/vendor/client',name));
  const sdkManifest=join(kit,'driver/vendor/client/package.json');
  const sdkPackage=JSON.parse(readFileSync(sdkManifest,'utf8'));
  delete sdkPackage.scripts;
  writeFileSync(sdkManifest,JSON.stringify(sdkPackage,null,2)+'\n');
  for(const name of ['package.json','package-lock.json']) {
    const file=join(kit,'driver',name);
    writeFileSync(file,readFileSync(file,'utf8').replaceAll('file:../sdk/js','file:vendor/client'));
  }
  // Only this deliberately raw test transport belongs in the conformance kit.
  // Product entrypoints never import it; its shared primitives import product code.
  copy(join(root,'driver/test-support/fixture-client.mjs'),join(kit,'driver/test-support/fixture-client.mjs'));
  // Ship only product gate/controller dependencies, never legacy callback hosts,
  // model ports, recordings or evals. Archive paths remain under spec/ + driver/.
  for(const name of ['owner.js','index.js','surfaces.js','provenance.js','reviewed-pack.js','rules.json']) {
    copy(join(root,'minds/reply-filter',name),join(kit,'driver/vendor/reply-filter',name));
  }
  // Closed speech policy only: no director host, provider, model port or recordings.
  copy(join(root,'minds/village-director/dialogue.js'),join(kit,'driver/vendor/village-director/dialogue.js'));
  for(const name of readdirSync(join(root,'minds/core')).filter(n=>n.endsWith('.js')))
    copy(join(root,'minds/core',name),join(kit,'driver/vendor/core',name));
  for(const name of ['index.js','labels.js'])
    copy(join(root,'minds/menu',name),join(kit,'driver/vendor/menu',name));
  for(const directory of ['programs','instructions','limits','replies'])
    for(const name of readdirSync(join(root,'minds',directory)).filter(n=>n.endsWith('.js')&&n!=='measure.js'))
      copy(join(root,'minds',directory,name),join(kit,'driver/vendor',directory,name));
  for(const name of ['mind.js','policy.js','validate-pack.mjs','schema'])
    copy(join(root,'minds/villager',name),join(kit,'driver/vendor/villager',name));
  for(const name of ['villagers.json','places.json','quests.json','lore.md'])
    copy(join(root,'packs/demo-town',name),join(kit,'driver/packs/demo-town',name));
  for(const name of ['client.mjs','agent-session.mjs','mind-hosts.mjs','small-jobs-host.mjs','guard-host.mjs','instruction-host.mjs','team-host.mjs','villager-host.mjs']) {
    const source=join(kit,'driver/src',name);
    writeFileSync(source,readFileSync(source,'utf8').replaceAll('../../minds/','../vendor/'));
  }
  const gate=join(kit,'driver/vendor/reply-filter/owner.js');
  writeFileSync(gate,readFileSync(gate,'utf8').replaceAll('../../spec/','../../../spec/'));
  copy(join(root,'driver/kit/README.md'),join(kit,'README.md'));
  const files={};
  function hashes(dir) {for(const name of readdirSync(dir).sort()) {const p=join(dir,name);if(lstatSync(p).isDirectory()) hashes(p);else files[relative(kit,p)]=createHash('sha256').update(readFileSync(p)).digest('hex');}}
  hashes(kit);
  const revision=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
  const dirty=Boolean(execFileSync('git',['status','--porcelain','--untracked-files=no'],{cwd:root,encoding:'utf8'}).trim());
  const manifest=JSON.stringify({version,revision,dirty,files},null,2)+'\n';
  if(forbidden.some(term=>manifest.toLowerCase().includes(term))) throw new Error('partner boundary: manifest');
  writeFileSync(join(kit,'MANIFEST.json'),manifest);
  mkdirSync(out,{recursive:true});
  const archive=join(out,`craftmax-conformance-${version}.tar.gz`);
  const r=spawnSync('tar',['--sort=name','--mtime=@0','--owner=0','--group=0','--numeric-owner','-czf',archive,'-C',stage,`craftmax-conformance-${version}`],{encoding:'utf8'});
  if(r.status!==0) throw new Error(r.stderr);
  console.log(`partner-boundary PASS ${Object.keys(files).length+1} files (including manifest)`);
  console.log(archive);
} finally {rmSync(stage,{recursive:true,force:true});}