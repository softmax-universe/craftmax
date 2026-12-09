// Offline packaged-source proof, not a Docker/Paper execution claim.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,mkdirSync,copyFileSync,symlinkSync,chmodSync,rmSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

const repo=fileURLToPath(new URL('../../',import.meta.url));
test('quickstart allowlisted entrypoint meters a successful call with read-only cwd and private writable usage volume',t=>{
  const dir=mkdtempSync(join(tmpdir(),'quickstart-usage-')),app=join(dir,'app'),usage=join(dir,'usage');
  mkdirSync(app);mkdirSync(usage,{mode:0o700});
  t.after(()=>{chmodSync(app,0o700);rmSync(dir,{recursive:true,force:true});});
  const rules=readFileSync(join(repo,'demo/quickstart.Dockerfile.dockerignore'),'utf8').split('\n');
  // This deny-all context uses explicit file inclusions; copy exactly those,
  // never a whole working tree (which could hide an excluded dependency).
  for(const line of rules){
    if(!line.startsWith('!') || line.endsWith('/'))continue;
    const file=line.slice(1);
    assert.doesNotMatch(file,/[?*\[\]]/,'fixture must interpret any future glob before copying');
    if(!/^(minds\/|driver\/|sdk\/js\/|examples\/|spec\/|LICENSE$)/.test(file))continue;
    const source=join(repo,file);
    if(!statSync(source).isFile())continue;
    const target=join(app,file);mkdirSync(dirname(target),{recursive:true});copyFileSync(source,target);
  }
  // Reuse installed dependencies only, not excluded application source.
  symlinkSync(join(repo,'driver/node_modules'),join(app,'driver/node_modules'),'dir');
  chmodSync(app,0o555);
  const path=join(usage,'llm-usage.jsonl');
  const result=spawnSync(process.execPath,['--input-type=module','-e',`
    import assert from 'node:assert/strict';
    import {createChat} from './examples/quickstart-sidecar.mjs';
    const chat=createChat(process.env,{fetchImpl:async()=>new Response(JSON.stringify({
      model:'gpt-4o-mini-2024-07-18',usage:{prompt_tokens:1000,completion_tokens:200,
      completion_tokens_details:{reasoning_tokens:50}},choices:[{message:{content:'Minecraft answer.'}}]
    }))});
    assert.equal(await chat('private question'),'Minecraft answer.');
  `],{cwd:app,encoding:'utf8',env:{...process.env,CRAFTMAX_USAGE_LOG:path,OPENAI_API_KEY:'test-placeholder',
    OPENAI_BASE_URL:'https://api.openai.com/v1',LLM_MODEL:'gpt-4o-mini',LLM_PROVIDER:'openai',LLM_BILLING_MODE:'api'}});
  assert.equal(result.status,0,result.stderr);
  const rows=readFileSync(path,'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(rows.length,1);assert.equal(rows[0].prompt_tokens,1000);
  assert.equal(rows[0].completion_tokens,200);assert.equal(rows[0].reasoning_tokens,50);
  assert.equal(rows[0].estimated_usd,0.00027);assert.equal(rows[0].status,'ok');
  assert.equal(readFileSync(`${path}.metrics.json`,'utf8').includes('"calls":1'),true);
  assert.equal(statSync(path).mode & 0o777,0o600);
  assert.doesNotMatch(JSON.stringify(rows),/private question|test-placeholder/);
});

test('read-only quickstart deployment provisions a private persistent usage destination',()=>{
  const compose=readFileSync(join(repo,'docker-compose.yml'),'utf8');
  const image=readFileSync(join(repo,'demo/quickstart.Dockerfile'),'utf8');
  const sidecar=compose.split('  quickstart-sidecar:')[1].split('\nvolumes:')[0];
  assert.match(sidecar,/read_only: true/);
  assert.match(sidecar,/CRAFTMAX_USAGE_LOG: \/usage\/llm-usage.jsonl/);
  assert.match(sidecar,/- llm-usage:\/usage/);
  assert.match(compose,/fs.chownSync\('\/usage',1000,1000\)/);
  assert.match(compose,/fs.chmodSync\('\/usage',0o700\)/);
  assert.match(image,/ENV CRAFTMAX_USAGE_LOG=\/usage\/llm-usage.jsonl/);
});
