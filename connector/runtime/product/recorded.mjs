// Bounded external recorded reply only; never selects a provider or inference.
export async function recordedReply(url, token, request, {timeoutMs=10000,maxBytes=65536}={}) {
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),timeoutMs);
 let reader;
 try {
  const response=await fetch(url,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${token}`},body:JSON.stringify(request),signal:controller.signal});
  if(!response.ok||!response.body)throw Error('recorded endpoint unavailable');
  reader=response.body.getReader();let size=0;const chunks=[];
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>maxBytes){controller.abort();throw Error('recorded reply bound');}chunks.push(value);}
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
 } finally {clearTimeout(timer);if(reader)await reader.cancel().catch(()=>{});}
}
export function dispatchDeadline(nowUs, appearedUs, limits) {
 return Math.min(appearedUs+limits.grantUs,nowUs+limits.actionDeadlineUs);
}
