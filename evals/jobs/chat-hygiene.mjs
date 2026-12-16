// Deterministic owner-facing chat audit, adapted from CoCraft's hygiene grader.
const coordinates=[/\b[xyz]\s*=\s*-?\d+(?:\.\d+)?/i,/\(\s*-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?\s*\)/,/\bblock at\s+-?\d+\s*,\s*-?\d+/i];
const jargon=[/\b[a-z][a-z0-9]*_[a-z0-9_]+\b/i,/\bminecraft:/i,/\bmc\.[a-z_]+\b/i,/\b(?:mcp|eventseq|pathfinder|jev_decide)\b/i,/\b(?:tool call|system prompt|bounding box|sensory mode)\b/i];
export function gradeChatHygiene(messages,{agentHandles=[],maxBurst=2,maxWords=24}={}) {
  if(!Array.isArray(messages)||!Number.isSafeInteger(maxBurst)||maxBurst<1||!Number.isSafeInteger(maxWords)||maxWords<1)throw new TypeError('invalid chat audit');
  const handles=new Set(agentHandles.map(h=>h.toLowerCase()));
  let burst=0,last='',maxConsecutiveAgentBurst=0,agentMessageCount=0;
  const coordLeaks=[],jargonLeaks=[],verbose=[];
  messages.forEach((m,index)=>{
    if(!m||typeof m.text!=='string')throw new TypeError('invalid chat message');
    const sender=String(m.sender??'').toLowerCase();
    if(m.role!=='agent'&&!handles.has(sender)){burst=0;last='';return;}
    agentMessageCount++;burst=last===sender?burst+1:1;last=sender;
    maxConsecutiveAgentBurst=Math.max(maxConsecutiveAgentBurst,burst);
    if(coordinates.some(p=>p.test(m.text)))coordLeaks.push(index);
    if(jargon.some(p=>p.test(m.text)))jargonLeaks.push(index);
    if(m.text.trim().split(/\s+/).filter(Boolean).length>maxWords)verbose.push(index);
  });
  const spam=Math.max(0,maxConsecutiveAgentBurst-maxBurst);
  const penalties=coordLeaks.length+jargonLeaks.length+verbose.length+spam;
  return {passed:penalties===0,score:Math.max(0,1-penalties/Math.max(1,agentMessageCount)),agentMessageCount,
    coordLeakCount:coordLeaks.length,jargonLeakCount:jargonLeaks.length,coordLeaks,jargonLeaks,verbose,maxConsecutiveAgentBurst};
}
