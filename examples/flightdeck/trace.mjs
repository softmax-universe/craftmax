// Session-local observation only: admission/dispatch never implies world success.
export function createTrace({sanitize, limit=500, maxBytes=524288}) {
  if (!Number.isSafeInteger(limit) || limit<1 || limit>2000 || !Number.isSafeInteger(maxBytes) || maxBytes<256 || maxBytes>524288) throw Error('Invalid trace bounds');
  const rows=[]; let bytes=2, seq=0;
  return {
    append(kind,data,at=new Date().toISOString()) {
      if (!['user','cogent','hud','action','task','error'].includes(kind)) return;
      let entry=sanitize({...data,seq:++seq,at,kind}), encoded=JSON.stringify(entry);
      // Never cut JSON or secret-bearing strings mid-token. Oversize observations
      // retain identity/order but explicitly omit their payload.
      if(Buffer.byteLength(encoded)+2>maxBytes) {
        entry={seq:entry.seq,at,kind,truncated:true,note:'Oversize trace payload omitted'};
        encoded=JSON.stringify(entry);
      }
      const size=Buffer.byteLength(encoded)+1;
      rows.push({entry,size});bytes+=size;
      while(rows.length>limit || bytes>maxBytes)bytes-=rows.shift().size;
    },
    entries:()=>structuredClone(rows.map(r=>r.entry)),
  };
}
export function traceMarkdown({thread,body,entries}) {
  const scalar=value=>String(value ?? 'unknown').replace(/[\r\n]+/g,' ');
  const json=value=>JSON.stringify(value ?? null);
  const lines=['# CraftMax session trace',`Thread: ${scalar(thread)} | Body: ${scalar(body)}`,''];
  for(const e of entries) {
    const prefix=`${scalar(e.at)} #${e.seq} ${e.kind}`;
    if(e.kind==='user' || e.kind==='cogent')lines.push(`${prefix} (${scalar(e.role)}): ${e.text ?? ''}`);
    else if(e.kind==='action')lines.push(`${prefix}: ${scalar(e.op)} ${json(e.args)} | ${scalar(e.phase)} source=${scalar(e.source)} status=${scalar(e.status)} code=${scalar(e.code)} changed=${e.changed ?? 'unknown'} skipped=${e.skipped ?? 'unknown'} duration_ms=${e.duration_ms ?? 'unknown'}${e.note ? ' | '+e.note : ''}`);
    else if(e.kind==='hud')lines.push(`${prefix}: ${e.text ?? e.command ?? ''}`);
    else lines.push(`${prefix}: ${json(e)}`);
  }
  return lines.join('\n')+'\n';
}
// Log callbacks occur BEFORE final admission. Keep this distinction visible;
// only action-outcome's source=adapter is an authoritative receipt.
export function observeTraceConnector(sidecar,body,ownedRoute) {
  const pending=new Map();
  const selected = () => typeof body === 'function' ? body() : body;
  sidecar.transportTrace=true;
  return {
    log({direction,message}) {
      const target=message.params?.body;
      if(direction!=='to_adapter' || message.method==='hello' || !target || body!==undefined && target!==selected())return;
      const route=ownedRoute?.(target);
      if(ownedRoute && !route)return;
      const data={id:message.id,op:message.method,args:message.params.args,body:message.params.body,phase:'dispatch-attempt',source:'connector',status:'unconfirmed'};
      pending.set(message.id,{...data,started:performance.now(),route,keepsPreview:message.params.preview_lease!==undefined});
      while(pending.size>sidecar.limit)pending.delete(pending.keys().next().value);
      sidecar.emit('trace.action',data);
    },
    outcome(value) {
      const start=pending.get(value.id);
      if (!value.body) return;
      if (start) {
        if (start.body !== value.body) return;
      } else if (ownedRoute) {
        const route = ownedRoute(value.body);
        // Without a dispatch observation, require the Connector's origin scope.
        if (value.source !== 'local' || !route || value.server === undefined ||
            value.generation === undefined || value.server !== route.server ||
            value.generation !== route.generation) return;
      } else if (value.body !== selected()) return;
      pending.delete(value.id);
      if(['mc.query','mc.preview','mc.clear_area','mc.stop'].includes(value.op) && ownedRoute && start && start.route!==ownedRoute(value.body))return;
      const r=value.result ?? value.error ?? {};
      sidecar.emit('trace.action',{id:value.id,body:value.body,op:value.op,args:start?.args,phase:'result',source:value.source,keepsPreview:start?.keepsPreview,
        status:r.status ?? (value.error?'error':'unknown'),code:r.code,note:r.note ?? r.message,
        changed:value.source==='adapter' && Array.isArray(r.evidence?.changed)?r.evidence.changed.length:undefined,
        skipped:value.source==='adapter' && Array.isArray(r.evidence?.skipped)?r.evidence.skipped.length:undefined,
        duration_ms:start?Math.max(0,performance.now()-start.started):undefined,receipt:value});
    },
  };
}

export function ownerTraceConnector(sidecar, ownedRoute) {
  return observeTraceConnector(sidecar, undefined, ownedRoute);
}
