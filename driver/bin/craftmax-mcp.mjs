#!/usr/bin/env node
// stdout belongs exclusively to MCP; no credentials or wire dumps are logged.
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { AgentSession } from '../src/agent-session.mjs';
import { createMcpServer } from '../src/mcp.mjs';

const session = new AgentSession();
let server;
let stopping = false;
let shutdown;
let adapterReady = false;
function stop() {
  if (stopping) return shutdown;
  stopping = true;
  if (stdio) {
    // Startup's EOF probe starts a pipe read before the SDK owns stdin.
    // Removing its listener alone leaves that read alive on an open client pipe.
    process.stdin.removeListener('readable', probeEof);
    process.stdin.destroy();
  }
  // Negotiation has no helper work to Stop; abort its socket immediately.
  // Once ready, retain HTTP's confirmed Stop-before-session-close ordering.
  if (!adapterReady) session.close();
  const owned = server;
  server = undefined;
  shutdown = Promise.resolve().then(() => owned?.close()).finally(() => {
    if (adapterReady) session.close();
  });
  return shutdown;
}
// Transfer ownership only while running. A resource completing after stop is
// still owned by startup, and must be disposed there (never by a second stop).
async function adopt(resource) {
  if (stopping) { await resource.close(); return false; }
  server = resource;
  return true;
}
process.once('SIGINT', () => { void stop(); });
process.once('SIGTERM', () => { void stop(); });
const stdio = process.argv.length === 2;
// Observe empty-pipe EOF during adapter initialization without consuming a
// client's buffered initialize request. The SDK takes over reads when ready.
const probeEof = () => { if (process.stdin.readableLength === 0) process.stdin.read(); };
if (stdio) {
  process.stdin.once('end', () => { void stop(); });
  process.stdin.on('readable', probeEof);
  process.stdin.read(0);
}
try {
  if(!stdio) {
    const [flag,address,tokenFlag,tokenFile,...rest]=process.argv.slice(2);
    const match=/^(127\.0\.0\.1|\[::1\]):([0-9]{1,5})$/.exec(address??'');
    if(flag!=='--http'||!match||tokenFlag!=='--token-file'||!tokenFile||rest.length)throw Error('invalid HTTP options');
    const {startMcpHttp}=await import('../src/mcp-http.mjs');
    if (!stopping) {
      let initialized=false;
      const listener=await startMcpHttp(session,{host:match[1]==='[::1]'?'::1':match[1],port:Number(match[2]),tokenFile,ready:()=>initialized&&!stopping});
      if (await adopt(listener) && !stopping) {
        await session.connect();
        if (!stopping) { adapterReady=true; initialized=true; }
      }
    }
  } else {
    if (!stopping) await session.connect();
    if (!stopping) {
      adapterReady = true;
      const mcp = createMcpServer(session);
      mcp.onclose = () => { session.close(); };
      // SDK connect starts its transport before resolving. Keep local ownership
      // until it settles, so stop cannot close it before a late start.
      try {
        process.stdin.removeListener('readable', probeEof);
        await mcp.connect(new StdioServerTransport());
      } catch (error) { await mcp.close(); throw error; }
      await adopt(mcp);
    }
  }
} catch {
  // Config/connection error strings can include a URL; never print arbitrary credentials.
  if (!stopping) {
    console.error('craftmax-mcp: startup failed; check endpoint, token file, and adapter availability');
    process.exitCode = 1;
  }
  await stop();
} finally {
  if (stdio) process.stdin.removeListener('readable', probeEof);
  if (stopping) await shutdown;
}
