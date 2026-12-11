#!/usr/bin/env node
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {superviseAttached as supervise} from './verify-parent.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
if(process.argv.includes('--help')) {
  console.log('Usage: AIDE2_HARNESS_V4=/path/to/aide-harness-v4 node demo/verify-live-loop.mjs\nRequires Node >=24.12, installed driver/connector/minds dependencies and Fabric jars.\nOwns a disposable loopback fixture and worker process group; eight-minute work deadline.');
} else {
  const state=mkdtempSync(join(tmpdir(),'craftmax-live-loop-'));
  const abort=new AbortController();
  const stop=()=>abort.abort(Error('verification interrupted'));
  process.on('SIGINT',stop);process.on('SIGTERM',stop);
  supervise({worker:{file:process.execPath,args:[join(root,'demo/verify-live-loop-worker.mjs')]},
    shutdown:{file:join(root,'demo/fabric-server.sh'),args:['down']},
    env:{...process.env,CRAFTMAX_STATE:state},cwd:root,signal:abort.signal,
  }).then(()=>console.log('[verify] PASS: supervised live loop and owned teardown'),error=>{
    console.error(`[verify] FAIL: ${error.stack}`);process.exitCode=1;
  }).finally(()=>{process.off('SIGINT',stop);process.off('SIGTERM',stop);});
}
