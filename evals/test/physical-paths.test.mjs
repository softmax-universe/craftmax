import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {needsPhysical,changedPaths} from '../gate/physical-paths.mjs';

test('only known prose can skip physical execution; every runtime and unknown path runs',()=>{
  assert.equal(needsPhysical([]),false);
  assert.equal(needsPhysical(['docs/ideas/foo.md','README.md','OPTIMIZE.md','.repopt/notes/worker.md']),false);
  for(const p of ['core/a','adapter/a','wire/a','spec/a','driver/src/a','driver/package.json','minds/a','evals/baseline.json','evals/evidence/a','jobs/a','stories/a.yaml','demo/a','packs/a','connector/a','client-adapter/a','ops/a','scripts/check.sh','.github/workflows/demo.yml','.repopt/repo-loop.yaml','docs/stories.md','docs/fixture.json','new-runtime/a','docs/x.md\ncore/a']) {
    assert.equal(needsPhysical(['docs/readme.md',p]),true,p);
  }
});
test('actual git diff: docs-only skips, runtime rename/deletion runs, bad refs fail closed',()=>{
  const cwd=process.cwd(),dir=mkdtempSync(join(tmpdir(),'physical-paths-'));
  const git=(...args)=>execFileSync('git',args,{encoding:'utf8',env:{...process.env,GIT_AUTHOR_NAME:'test',GIT_AUTHOR_EMAIL:'test@example.invalid',GIT_COMMITTER_NAME:'test',GIT_COMMITTER_EMAIL:'test@example.invalid'}}).trim();
  try {
    process.chdir(dir);git('init','-q');writeFileSync('README.md','base');writeFileSync('runtime.mjs','x');git('add','.');git('commit','-qm','base');const base=git('rev-parse','HEAD');
    writeFileSync('README.md','docs');git('commit','-qam','docs');assert.equal(needsPhysical(changedPaths(base,'HEAD')),false);
    git('mv','runtime.mjs','docs.md');git('commit','-qm','rename runtime to prose');
    const paths=changedPaths(base,'HEAD');assert.ok(paths.includes('runtime.mjs'));assert.equal(needsPhysical(paths),true);
    assert.throws(()=>changedPaths('missing-ref','HEAD'));assert.throws(()=>changedPaths('', 'HEAD'));
  } finally {process.chdir(cwd);rmSync(dir,{recursive:true,force:true});}
});
