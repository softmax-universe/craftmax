// @ts-check
// Loopback-only HTTP admission; all MCP framing belongs to the installed SDK.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {timingSafeEqual} from 'node:crypto';
import {StreamableHTTPServerTransport} from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {CancelledNotificationSchema} from '@modelcontextprotocol/sdk/types.js';
import {createMcpServer} from './mcp.mjs';
import {McpHttpFence} from './mcp-http-fence.mjs';

/** @param {any} session @param {{host?:string,port?:number,tokenFile?:string,capacity?:number,ready?:()=>boolean}} options */
export async function startMcpHttp(session,{host='127.0.0.1',port,tokenFile,capacity=256,ready=()=>true}={}) {
  if(!['127.0.0.1','::1'].includes(host))throw Error('HTTP requires literal loopback');
  if(!Number.isInteger(port)||port<0||port>65535)throw Error('invalid HTTP port');
  const token=(await readFile(tokenFile,'utf8')).trim();
  if(!/^[A-Za-z0-9_-]{32,256}$/.test(token))throw Error('invalid HTTP token file');
  const expected=Buffer.from(`Bearer ${token}`);
  const fence=new McpHttpFence(session,{capacity}), active=new Set();
  let closing=false;
  const reject=(res,status,code)=>{res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify({error:code}));};
  const http=createServer(async(req,res)=>{
    // Authenticate even discovery and errors. Never reflect headers or bodies.
    const supplied=Buffer.from(req.headers.authorization??'');
    if(supplied.length!==expected.length||!timingSafeEqual(supplied,expected)) {
      res.setHeader('www-authenticate','Bearer');return reject(res,401,'unauthorized');
    }
    const address=/** @type {import('node:net').AddressInfo} */ (http.address());
    const authority=`${host==='::1'?'[::1]':host}:${address.port}`;
    if(req.headers.host!==authority || req.headers.origin!==undefined)return reject(res,403,'invalid_origin');
    if(req.url!=='/mcp')return reject(res,404,'not_found');
    if(req.method!=='POST')return reject(res,405,'method_not_allowed');
    const raw=req.headers['x-craftmax-generation'];
    if(typeof raw!=='string'||! /^[1-9][0-9]{0,15}$/.test(raw)||!Number.isSafeInteger(Number(raw)))return reject(res,400,'invalid_generation');
    if(!ready())return reject(res,503,'http_initializing');
    if(closing||active.size>=32)return reject(res,503,'http_capacity');
    let holder;
    try {holder=fence.select(Number(raw));}
    catch(error){return reject(res,409,error.message==='stale_generation'?'stale_generation':'http_closed');}
    const server=createMcpServer(session,{action:request=>fence.action(holder,request)});
    // Stateless SDK transports are per POST. Route cancellation through the
    // process-local holder rather than another transport's request-ID table.
    server.setNotificationHandler(CancelledNotificationSchema, notification=>
      fence.cancelRequest(holder,notification.params.requestId).catch(()=>{}));
    const transport=new StreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true,maxRequestBodySize:65536});
    active.add(server);
    const cleanup=()=>{active.delete(server);void server.close().catch(()=>{});};
    res.once('close',cleanup);
    res.setHeader('cache-control','no-store');
    try {await server.connect(transport);await transport.handleRequest(req,res);}
    catch {if(!res.headersSent)reject(res,500,'http_error');else res.destroy();cleanup();}
  });
  // Own TCP peers before HTTP headers exist (and before authentication).
  const sockets=new Set();
  http.on('connection',socket=>{
    if(closing){socket.destroy();return;}
    sockets.add(socket);
    socket.once('close',()=>sockets.delete(socket));
  });
  http.requestTimeout=15000;http.headersTimeout=10000;
  await new Promise((resolve,reject)=>{http.once('error',reject);http.listen(port,host,()=>resolve(undefined));});
  return {address:http.address(),fence,async close(){
    closing=true;
    try { await fence.close(); } finally {
      try { await Promise.all([...active].map(server=>server.close())); }
      finally {
        // Stop accepting before draining peers; do not wait for header timers.
        const closed=new Promise(resolve=>http.close(resolve));
        for(const socket of sockets)socket.destroy();
        await closed;
      }
    }
  }};
}
