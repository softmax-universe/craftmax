#!/usr/bin/env node
// stdout belongs exclusively to MCP; no credentials or wire dumps are logged.
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { AgentSession } from '../src/agent-session.mjs';
import { createMcpServer } from '../src/mcp.mjs';

const session = new AgentSession();
let server;
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  try { await server?.close(); } finally { session.close(); }
}
process.once('SIGINT', () => { void stop(); });
process.once('SIGTERM', () => { void stop(); });
try {
  if(process.argv.length>2) {
    const [flag,address,tokenFlag,tokenFile,...rest]=process.argv.slice(2);
    const match=/^(127\.0\.0\.1|\[::1\]):([0-9]{1,5})$/.exec(address??'');
    if(flag!=='--http'||!match||tokenFlag!=='--token-file'||!tokenFile||rest.length)throw Error('invalid HTTP options');
    const {startMcpHttp}=await import('../src/mcp-http.mjs');
    let initialized=false;
    server=await startMcpHttp(session,{host:match[1]==='[::1]'?'::1':match[1],port:Number(match[2]),tokenFile,ready:()=>initialized});
    await session.connect();
    initialized=true;
  } else {
    await session.connect();
    server = createMcpServer(session);
    server.onclose = () => { session.close(); };
    await server.connect(new StdioServerTransport());
  }
  // The SDK transport does not close on stdin EOF. A vanished MCP client must
  // relinquish the adapter connection, cancelling any in-flight helper work.
  if(process.argv.length===2) {
    process.stdin.once('end', () => { void stop(); });
    if (process.stdin.readableEnded) await stop();
  }
} catch {
  // Config/connection error strings can include a URL; never print arbitrary credentials.
  console.error('craftmax-mcp: startup failed; check endpoint, token file, and adapter availability');
  await stop();
  process.exitCode = 1;
}
