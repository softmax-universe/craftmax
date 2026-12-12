// Parsing belongs to the schema retry boundary, not provider availability.
// Never log malformed text; askJudge validates it and retries at most once.
export function bindJudgeReply(text,binding) {
  if(typeof text!=='string')return null;
  const match=text.match(/\{[\s\S]*\}/);
  try {
    const reply=JSON.parse(match?.[0]??text);
    if(!reply||typeof reply!=='object'||Array.isArray(reply))return text;
    return {...reply,binding};
  } catch {return text;}
}
