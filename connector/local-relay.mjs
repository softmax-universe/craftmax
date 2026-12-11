// Local authenticated AIDE 2 transport. One frontend, one app, one conversation.
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
// Match v4 Relay's routed chat identity for synchronous Speaker admission custody.
export function chatEventId(thread,id) {
  const hash=createHash('sha256').update(JSON.stringify([thread,'chat.send',id])).digest('hex').slice(0,32);
  return [hash.slice(0,8),hash.slice(8,12),hash.slice(12,16),hash.slice(16,20),hash.slice(20)].join('-');
}
import { WebSocketServer } from 'ws';
export function localRelay(server, workspace, token, { onThread = () => {}, onNotice = () => {}, admitChat = () => () => {}, limit = 500, timeoutMs = 15000 } = {}) {
  const sockets = new WebSocketServer({server, maxPayload: 1048576,
    handleProtocols: protocols => protocols.has('aide.2') ? 'aide.2' : false});
  const pending = new Map(), notices = [], admissions = new Map();
  const reserve=(id)=>{
    const release=admitChat(chatEventId(thread,id));
    admissions.set(id,[...(admissions.get(id) ?? []),release]);
    return release;
  };
  const answerAdmission=(id,receipt)=>{
    const attempts=admissions.get(id);attempts?.shift()?.(receipt);
    if(!attempts?.length)admissions.delete(id);
  };
  const frontendId = randomUUID();
  let backend, frontend, thread, helloId, closed = false, frontendBound = false;
  const same = value => typeof value === 'string' && Buffer.byteLength(value) === Buffer.byteLength(token) && timingSafeEqual(Buffer.from(value), Buffer.from(token));
  const send = (ws, frame) => {
    const text = JSON.stringify(frame);
    if (ws?.readyState !== 1 || ws.bufferedAmount + Buffer.byteLength(text) > 1048576) throw Error('Relay unavailable; do not replay');
    ws.send(text);
  };
  const rejectPending = () => {
    for(const attempts of admissions.values())for(const settle of attempts)settle.uncertain?.();
    admissions.clear();
    for (const p of pending.values()) {clearTimeout(p.timer);p.reject(Error('Relay disconnected; outcome unknown; do not replay'));}
    pending.clear();
  };
  const bindFrontend = () => {
    if (!backend || !frontend || frontendBound) return;
    frontendBound = true;
    send(frontend,{binding:{backend_id:workspace,version:'2',max_message_bytes:1048576}});
    send(frontend,{jsonrpc:'2.0',id:randomUUID(),method:'aide.presence',params:{present:true}});
  };
  sockets.on('connection', (ws, req) => {
    const prefix = `/v2/workspaces/${workspace}/`;
    // The v4 lifecycle channel is not an app and grants no AIDE authority.
    if (req.url === prefix+'connection' && req.headers.authorization === `Bearer ${token}` && !req.headers.origin) return;
    const side = req.url === prefix+'aide/2/backend' ? 'backend' : req.url === prefix+'aide/2/frontend' ? 'frontend' : null;
    if (!side || ws.protocol !== 'aide.2' || req.headers.origin || req.headers.host !== server.address().address+':'+server.address().port) return ws.close(1008);
    let authenticated = false;
    const timer = setTimeout(() => ws.close(1008), 5000);
    ws.on('error', () => {});
    ws.on('message', (data, binary) => {
      try {
        if (binary) throw Error('Text required');
        const frame = JSON.parse(data);
        if (!authenticated) {
          if (!same(frame.auth?.token) || (side === 'backend' ? backend : frontend)) throw Error('Auth or duplicate peer');
          authenticated = true;clearTimeout(timer);
          if (side === 'backend') {
            backend = ws;
            send(ws,{binding:{backend_id:workspace,version:'2',max_message_bytes:1048576}});
          } else frontend = ws;
          // Binding admits hello. Wait for the backend rather than refusing a
          // legitimate bridge permanently when Controller startup is slower.
          bindFrontend();
          return;
        }
        if (side === 'frontend') {
          if (ws !== frontend) throw Error('Stale frontend');
          if (!frontendBound || !backend) return ws.close(1012);
          if (frame.method === 'hello') {
            if (frame.params?.app?.id !== 'craftmax') throw Error('Only craftmax is admitted');
            helloId = frame.id;
          }
          if(frame.method==='chat.send') {
            try {reserve(frame.id);}
            catch(error) {return send(frontend,{jsonrpc:'2.0',id:frame.id,error:{code:-32000,message:error.message}});}
          }
          try {return send(backend,{frontend_id:frontendId,message:frame});}
          catch(error) {
            // Proven unsent: no Speaker call.start will retire this admission.
            if(frame.method==='chat.send') {admissions.get(frame.id)?.pop()?.();if(!admissions.get(frame.id)?.length)admissions.delete(frame.id);}
            throw error;
          }
        }
        if (ws !== backend || frame.frontend_id !== frontendId) return;
        const m = frame.message;
        if(!m.method && admissions.has(m.id)) {
          answerAdmission(m.id,m.error?undefined:m.result ?? null);
        }
        // Intercept BEFORE forwarding/serializing: history can exceed the bridge's 64 KiB cap.
        if (!m.method && pending.has(m.id)) {
          const p = pending.get(m.id);pending.delete(m.id);clearTimeout(p.timer);
          m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result);
          return;
        }
        // Late internal replies are never bridge traffic either.
        if (!m.method && typeof m.id === 'string' && m.id.startsWith('deck:')) return;
        if (!m.method && m.id === helloId && m.result?.chat?.thread) {
          thread = m.result.chat.thread;onThread(thread);
        }
        if (['chat.message','chat.state'].includes(m.method)) {
          notices.push(m);if(notices.length>limit)notices.shift();onNotice(m);
        }
        send(frontend,m);
      } catch {ws.close(1008);}
    });
    ws.on('close', () => {
      clearTimeout(timer);
      if (frontend === ws) {
        if (backend) {try {send(backend,{frontend_id:frontendId,message:{jsonrpc:'2.0',id:randomUUID(),method:'frontend.closed'}});} catch { /* already lost */ }}
        frontend = undefined;frontendBound = false;thread = undefined;rejectPending();
      }
      if (backend === ws) {backend = undefined;thread = undefined;rejectPending();frontend?.close(1012);}
    });
  });
  return {
    notices, get ready() {return !closed && backend?.readyState===1 && frontend?.readyState===1 && !!thread;}, get thread() {return thread;},
    request(method, params = {}) {
      if (!['chat.send','chat.cancel','chat.history'].includes(method)) throw Error('Only shared-thread chat RPCs allowed');
      if (closed || backend?.readyState!==1 || frontend?.readyState!==1 || !thread) throw Error('CraftMax conversation not ready');
      if (pending.size >= 64) throw Error('Chat request capacity reached');
      const id = 'deck:'+randomUUID();
      const refused=method==='chat.send'?reserve(id):()=>{};
      let resolve,reject;
      const completion=new Promise((yes,no)=>{resolve=yes;reject=no;});
      const timer = setTimeout(() => {pending.delete(id);for(const settle of admissions.get(id) ?? [])settle.uncertain?.();admissions.delete(id);reject(Error('Chat RPC timed out; do not replay'));},timeoutMs);
      pending.set(id,{resolve,reject,timer});

      // Local refusal must be synchronous so HTTP never claims admission for
      // an unsent frame. Only outcomes of admitted RPCs use the promise.
      try {send(backend,{frontend_id:frontendId,message:{jsonrpc:'2.0',id,method,params}});}
      catch(e) {clearTimeout(timer);pending.delete(id);admissions.delete(id);refused();throw e;}
      return completion;
    },
    close() {closed = true;rejectPending();for(const ws of sockets.clients)ws.terminate();sockets.close();},
  };
}