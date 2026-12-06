// Read-only host projection. No callbacks enter Connector admission or minds/core.
import {createServer} from 'node:http';
import {definitions} from '../metrics/metrics.mjs';
export const states=Object.freeze(['working','waiting','stuck','away','killed','disconnected']);
const alias=s=>typeof s==='string'&&/^[a-z][a-z0-9-]{0,31}$/.test(s);
const blank=()=>Object.fromEntries(states.map(s=>[s,0]));
const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const terminal=new Set(['done','stopped','cancelled','failed','unsupported']);
export function stateOf(memory) {
  if(memory.job?.status==='needs-help'||memory.job?.status==='stop-failed')return 'stuck';
  if(!memory.job||terminal.has(memory.job.status)||['waiting-material','stopping-material','recovering'].includes(memory.job.status)||memory.model||memory.stop)return 'waiting';
  return 'working';
}

export class Fleet {
  #connector;#servers;#bodies=new Map();#failed=false;#metrics;#scopes=new Map();#events=[];#listener;#maxBodies;#history=[];#now;
  constructor(connector,{servers,metrics,maxBodies=10000,now=()=>performance.now()}={}) {
    if(!Array.isArray(servers)||!servers.length||servers.length>64||new Set(servers).size!==servers.length||servers.some(s=>!alias(s)))throw new TypeError('configured server aliases required');
    // <=11s watchdog detection +2s page refresh leaves scheduling margin under15s.
    if(connector.options.silenceMs>10000||connector.options.pingMs>1000)throw new TypeError('fleet requires Connector watchdog silenceMs<=10000 and pingMs<=1000');
    if(!Number.isSafeInteger(maxBodies)||maxBodies<1||maxBodies>10000)throw new TypeError('bounded roster required');
    this.#connector=connector;this.#servers=new Set(servers);this.#metrics=metrics;this.#maxBodies=maxBodies;this.#now=now;
    for(const server of servers)if(metrics){const scope=metrics.scope(server,'unknown');scope.enable('helpers');this.#scopes.set(server,scope);}
    this.#listener=({server,message:m})=>{
      try {
        const body=m.params.body;
        if(m.method==='body.gone'){
          const known=this.#bodies.get(body);
          if(known?.server===server&&!connector.routes.has(body)){
            if(['killed','switched_off'].includes(m.params.data.reason)){known.state='killed';known.tombstone=true;}
            else this.#bodies.delete(body);
          }
        } else if(m.method==='body.appeared')this.#track(body,connector.routes.get(body));
      } catch {this.#failed=true;}
    };
    connector.on('notification',this.#listener);
    try{this.#sync();}catch(e){connector.off('notification',this.#listener);throw e;}
  }
  #track(body,route) {
    if(!route||!this.#servers.has(route.server))throw new Error('unconfigured fleet route');
    const prior=this.#bodies.get(body);
    if(!prior&&this.#bodies.size>=this.#maxBodies)throw new Error('fleet roster capacity exceeded');
    if(prior?.route!==route)this.#bodies.set(body,{server:route.server,route,state:'waiting'});
  }
  #sync() {
    for(const h of this.#connector.health())if(!this.#servers.has(h.id))throw new Error('unconfigured fleet server');
    for(const [body,route] of this.#connector.routes)this.#track(body,route);
  }
  // The host must capture the route at event dispatch, not after async reduction.
  observe(body,route,{state}) {
    if(!states.includes(state)||state==='disconnected')throw new TypeError('invalid authoritative helper state');
    if(!route||this.#connector.routes.get(body)!==route)return false;
    this.#track(body,route);this.#bodies.get(body).state=state;return true;
  }
  step(reducer,routeFor) {
    return (event,memory)=>{
      let route;try{route=routeFor(memory.body);}catch{this.#failed=true;}
      const out=reducer(event,memory);
      // Telemetry failure never changes reducer output or gameplay dispatch.
      try {this.observe(memory.body,route,{state:stateOf(out.memory)});}catch{this.#failed=true;}
      return out;
    };
  }
  mark({server,type,value}) {
    const values={'kill-switch':['on','off'],'staged-opening':['none','list','share','all']};
    if(!this.#servers.has(server)||!values[type]?.includes(value))throw new TypeError('invalid policy marker');
    this.#events.push({server,type,value,at:new Date().toISOString()});
    if(this.#events.length>128)this.#events.shift();
  }
  snapshot() {
    if(this.#failed)throw new Error('fleet observation unavailable');
    try{this.#sync();}catch(e){this.#failed=true;throw e;}
    const health=new Map(this.#connector.health().map(h=>[h.id,h]));
    const rows=new Map([...this.#servers].map(server=>[server,{server,connection:health.get(server)?.ready?'connected':'disconnected',counts:blank()}]));
    for(const [body,r] of this.#bodies){
      const live=health.get(r.server)?.ready&&(this.#connector.routes.get(body)===r.route||(r.tombstone&&health.get(r.server).generation===r.route.generation));
      rows.get(r.server).counts[live?r.state:'disconnected']++;
    }
    for(const [server,row] of rows)for(const state of states)this.#scopes.get(server)?.set('helpers',row.counts[state],{state});
    // Consume existing metric signals, never invent replies/rejects or identify players.
    const text=this.#metrics?.text()??'';
    const counters=new Map(),latency=new Map();
    for(const line of text.split('\n')){
      const m=/^craftmax_(actions_total|reply_latency_seconds_sum|reply_latency_seconds_count)\{([^}]+)\} (\S+)$/.exec(line);
      if(!m)continue;
      const labels=Object.fromEntries([...m[2].matchAll(/(\w+)="([^"]*)"/g)].map(([,k,v])=>[k,v]));
      if(!rows.has(labels.server))continue;
      const n=Number(m[3]);if(!Number.isFinite(n))throw new Error('invalid metric sample');
      if(m[1]==='actions_total'&&labels.status==='rejected'&&definitions.actions_total[1].code.includes(labels.code)){
        const key=labels.server+'/'+labels.code;counters.set(key,(counters.get(key)??0)+n);
      }
      if(m[1].startsWith('reply_latency_seconds_')){
        const l=latency.get(labels.server)??{sum:0,count:0};l[m[1].endsWith('_sum')?'sum':'count']+=n;latency.set(labels.server,l);
      }
    }
    const at=this.#now();if(!Number.isFinite(at))throw new Error('invalid fleet clock');
    // At most61 one-second samples. Request bursts cannot grow the history.
    while(this.#history.length&&at-this.#history[0].at>60000)this.#history.shift();
    const baseline=this.#history[0];
    for(const [server,row] of rows){
      row.rejectsPerSecond=null;
      if(baseline&&at>baseline.at&&[...counters.keys()].some(key=>key.startsWith(server+'/'))){
        row.rejectsPerSecond={};
        for(const [key,n] of counters)if(key.startsWith(server+'/')){
          const prior=baseline.counters.get(key);
          if(prior===undefined||n<prior){row.rejectsPerSecond=null;break;}
          row.rejectsPerSecond[key.slice(server.length+1)]=(n-prior)/((at-baseline.at)/1000);
        }
        if([...baseline.counters.keys()].some(key=>key.startsWith(server+'/')&&!counters.has(key)))row.rejectsPerSecond=null;
      }
      const l=latency.get(server);row.replyMeanSeconds=l?.count?l.sum/l.count:null;
    }
    if(!this.#history.length||at-this.#history.at(-1).at>=1000)this.#history.push({at,counters});
    return {at:new Date().toISOString(),total:this.#bodies.size,servers:[...rows.values()],events:this.#events.map(e=>({...e}))};
  }
  close(){this.#connector.off('notification',this.#listener);this.#failed=true;this.#bodies.clear();this.#history=[];}
}

export function renderFleet(data) {
  const rows=data.servers.map(row=>`<tr data-server="${escape(row.server)}"><th scope="row">${escape(row.server)}</th><td>${row.connection}</td>${states.map(s=>`<td data-state="${s}">${row.counts[s]}</td>`).join('')}<td>${row.rejectsPerSecond===null?'unknown':Object.entries(row.rejectsPerSecond).filter(([,n])=>n>0).map(([code,n])=>`${escape(code)}: ${n.toFixed(3)}/s`).join(', ')||'0/s'}</td><td>${row.replyMeanSeconds===null?'unknown':row.replyMeanSeconds.toFixed(3)+'s'}</td><td><a href="#triage">Triage (${row.counts.stuck})</a></td></tr>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="2"><title>Craftmax fleet</title><style>body{font:16px system-ui;margin:2rem;color:#172638;background:#f5f7fa}main{max-width:1500px;margin:auto}table{border-collapse:collapse;background:white;width:100%}th,td{padding:.7rem;text-align:left;border-bottom:1px solid #d1d9e0}thead{background:#e3ebf3}section{margin-top:2rem}.scroll{overflow:auto}small{color:#44566b}</style></head><body><main><h1>Helper fleet</h1><p>Read-only · ${data.total} last-known helpers · refreshed ${escape(data.at)}</p><p><small>Refresh: 2s. Disconnected counts retain last-known bodies, not recovered work. Reject rates: sampled window up to60s; reply latency: cumulative mean of observed successful replies (unknown without samples).</small></p><div class="scroll"><table><thead><tr><th>Server</th><th>Connection</th>${states.map(s=>`<th>${s}</th>`).join('')}<th>Reject codes/s</th><th>Reply mean</th><th>Investigate</th></tr></thead><tbody>${rows}</tbody></table></div><section id="triage"><h2>Triage summary</h2><p>Aggregate stuck counts; use the authorized helper timeline/report tools for individual identities. This page exposes no helper IDs, player text or controls.</p><ul>${data.servers.filter(r=>r.counts.stuck).map(r=>`<li>${escape(r.server)}: ${r.counts.stuck} stuck</li>`).join('')||'<li>No stuck helpers observed.</li>'}</ul></section><section><h2>Policy changes (latest128)</h2><p>Trusted host markers only; absence is not evidence that no policy changed.</p><ol>${data.events.map(e=>`<li>${escape(e.at)} · ${escape(e.server)} · ${escape(e.type)}: ${escape(e.value)}</li>`).join('')||'<li>No markers received.</li>'}</ol></section></main></body></html>`;
}

export async function serveFleet(fleet,{metrics,refresh=()=>{},port=0}={}) {
  const server=createServer((req,res)=>{
    const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"};
    if(req.method!=='GET'){res.writeHead(405,{...headers,Allow:'GET'}).end();return;}
    if(!['/','/fleet.json','/metrics'].includes(req.url)){res.writeHead(404,headers).end();return;}
    try{
      refresh();const data=fleet.snapshot();
      if(req.url==='/metrics'){
        if(!metrics)throw new Error('metrics unavailable');
        res.writeHead(200,{...headers,'Content-Type':'text/plain; version=0.0.4; charset=utf-8'}).end(metrics.text());
      }else res.writeHead(200,{...headers,'Content-Type':req.url==='/'?'text/html; charset=utf-8':'application/json'}).end(req.url==='/'?renderFleet(data):JSON.stringify(data));
    }catch{res.writeHead(503,{...headers,'Content-Type':'text/plain; charset=utf-8'}).end('Fleet unavailable; do not trust previous counts.\n');}
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
  return server;
}
