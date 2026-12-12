// Read-only model availability. Broker keys stay in this process environment.
const probes=[
 {provider:'anthropic',model:'claude-sonnet-4-5-20250929',url:'https://api.anthropic.com/v1/models/claude-sonnet-4-5-20250929',headers:{'x-api-key':process.env.ANTHROPIC_API_KEY,'anthropic-version':'2023-06-01'}},
 {provider:'openai',model:'gpt-5.1',url:'https://api.openai.com/v1/models/gpt-5.1',headers:{authorization:`Bearer ${process.env.OPENAI_API_KEY}`}}
];
for(const p of probes){
 try{
  const r=await fetch(p.url,{headers:p.headers,signal:AbortSignal.timeout(30000)});
  // Never inspect provider error bodies, which can echo sensitive content.
  const j=r.ok?await r.json():null;
  console.log(JSON.stringify({provider:p.provider,requestedModel:p.model,status:r.status,returnedModel:j?.id??null}));
 }catch(e){console.log(JSON.stringify({provider:p.provider,error:e.name}));}
}
