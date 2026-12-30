import {test} from 'node:test';
import {spawn,spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';

// Each process has an independent trace circuit breaker. Fake sockets invoke the
// actual registered message callback synchronously, so callback throws fail here.
for (const fault of ['missing-parent','directory','stat','write','partial-write','stderr','stderr-async','overflow-room']) {
  for (const phase of ['out','in']) test(`optional trace ${fault} during ${phase} cannot lose Stop or receipt`, () => {
    const script=`
      import assert from 'node:assert/strict';
      import fs from 'node:fs';
      import {syncBuiltinESMExports} from 'node:module';
      import {tmpdir} from 'node:os';
      import {join} from 'node:path';
      import {Writable} from 'node:stream';
      import {Connector} from ${JSON.stringify(new URL('../src/client.mjs',import.meta.url).href)};
      const fault=process.env.TRACE_FAULT,phase=process.env.TRACE_PHASE;
      const dir=fs.mkdtempSync(join(tmpdir(),'sdk-trace-fault-'));
      const file=join(dir,'wire.jsonl');
      const append=fs.appendFileSync,stat=fs.statSync,write=process.stderr.write;
      const stderr=Object.getOwnPropertyDescriptor(process,'stderr');
      const diagnostics=[];let attempts=0;
      // Fails like a closed pipe: the error event arrives after write() returned.
      const broken=new Writable({write(chunk,encoding,callback){
        diagnostics.push(String(chunk));
        setImmediate(callback,Object.assign(Error('broken pipe'),{code:'EPIPE'}));
      }});
      function fail(){throw Error('secret payload and private destination must not escape');}
      function enable(){
        process.env.CRAFTMAX_KIT_TRACE=fault==='missing-parent'?join(dir,'absent','wire.jsonl'):fault==='directory'?dir:file;
        process.stderr.write=function(line){diagnostics.push(line);if(fault==='stderr')fail();return true;};
        if(fault==='stderr-async')Object.defineProperty(process,'stderr',{configurable:true,value:broken});
        if(fault==='overflow-room')fs.writeFileSync(file,' '.repeat(4*1024*1024-1));
        if(fault==='stat')fs.statSync=fail;
        if(['write','partial-write','stderr','stderr-async'].includes(fault))fs.appendFileSync=function(p,line,options){
          attempts++;if(fault==='partial-write')append(p,line.slice(0,12),options);fail();
        };
        syncBuiltinESMExports();
      }
      class Socket {
        static current;
        constructor(){Socket.current=this;this.handlers={};this.frames=[];queueMicrotask(()=>this.handlers.open({}));}
        addEventListener(name,fn){this.handlers[name]=fn;}
        send(raw){this.frames.push(JSON.parse(raw));}
        close(){}
      }
      const c=new Connector({url:'ws://fixture.invalid',WebSocket:Socket,token:'fixture-secret'});
      try {
        delete process.env.CRAFTMAX_KIT_TRACE;
        await c.open();
        if(phase==='out')enable();
        const pending=c.act('mc.stop','h_test',{}, {id:'stop-1',timeoutMs:500});
        const socket=Socket.current;
        assert.equal(socket.frames.length,1);
        assert.equal(socket.frames[0].method,'mc.stop');
        if(phase==='in')enable();
        const receipt={jsonrpc:'2.0',id:'stop-1',result:{status:'done',code:'stopped',note:'',evidence:{cancelled:null}}};
        assert.doesNotThrow(()=>socket.handlers.message({data:JSON.stringify(receipt)}));
        assert.deepEqual(await pending,receipt);
        assert.deepEqual(c.violations,[]);
        // Later traffic neither retries the failed sink nor repeats diagnostics.
        assert.doesNotThrow(()=>socket.handlers.message({data:JSON.stringify(receipt)}));
        assert.equal(socket.frames.length,1);
        assert.deepEqual(diagnostics,['{\"type\":\"trace_unavailable\",\"incomplete\":true,\"recordingDisabled\":true}\\n']);
        if(['write','partial-write','stderr','stderr-async'].includes(fault))assert.equal(attempts,1);
        if(fault==='partial-write')assert.equal(fs.readFileSync(file,'utf8').length,12);
        // Let a deferred stream error fire, then prove control still works.
        await new Promise(resolve=>setTimeout(resolve,10));
        const after=c.act('mc.stop','h_test',{}, {id:'stop-2',timeoutMs:500});
        socket.handlers.message({data:JSON.stringify({...receipt,id:'stop-2'})});
        assert.equal((await after).id,'stop-2');
        assert.equal(socket.frames.length,2);
        assert.equal(diagnostics.length,1);
      } finally {
        fs.appendFileSync=append;fs.statSync=stat;Object.defineProperty(process,'stderr',stderr);process.stderr.write=write;syncBuiltinESMExports();
        delete process.env.CRAFTMAX_KIT_TRACE;c.close();fs.rmSync(dir,{recursive:true,force:true});
      }
    `;
    const result=spawnSync(process.execPath,['--input-type=module','-e',script],{
      encoding:'utf8',env:{...process.env,TRACE_FAULT:fault,TRACE_PHASE:phase},timeout:5000,
    });
    assert.equal(result.status,0,result.stderr || String(result.error));
    assert.equal(result.stderr,'');
  });
}

// A real stderr pipe whose reader has gone away (EPIPE), with no stubbed write.
test('optional trace diagnostic on a closed stderr pipe cannot end the process',async()=>{
  const script=`
    import {trace} from ${JSON.stringify(new URL('../src/trace.mjs',import.meta.url).href)};
    process.stdin.once('data',()=>{
      trace('out',{id:'stop-1'});
      setTimeout(()=>{process.stdout.write('survived');process.exit(0);},100);
    });
    process.stdout.write('ready;');
  `;
  // '.' is a directory, so the trace append fails and the diagnostic is emitted.
  const child=spawn(process.execPath,['--input-type=module','-e',script],{env:{...process.env,CRAFTMAX_KIT_TRACE:'.'},timeout:5000});
  let stdout='';
  child.stdout.setEncoding('utf8').on('data',text=>{
    if(!stdout){child.stderr.destroy();child.stderr.once('close',()=>child.stdin.end('go'));}
    stdout+=text;
  });
  const code=await new Promise(resolve=>child.once('close',resolve));
  assert.equal(code,0);
  assert.equal(stdout,'ready;survived');
});
