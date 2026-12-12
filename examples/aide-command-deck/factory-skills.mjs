// Factory produces data recipes over installed primitives, never arbitrary code or wire authority.
import { createHash } from 'node:crypto';
export const hash = v => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const step = {type:'object',additionalProperties:false,required:['skill','args_json'],properties:{skill:{type:'string'},args_json:{type:'string'}}};
const recipe = {type:'object',additionalProperties:false,required:['id','description','steps'],properties:{
  id:{type:'string'},description:{type:'string'},steps:{type:'array',minItems:1,maxItems:8,items:step}}};
export async function generateSkill(port, ticket, details, catalog) {
  const reply = await port.dispatch({kind:'llm.complete',correlation_id:ticket,payload:{purpose:'native-factory-skill',
    prompt:JSON.stringify({instruction:'Produce a bounded data skill patch for this Factory ticket using only installed primitives with fully grounded literal arguments. Never invent entity/world support, permissions, positions or new primitives. If impossible, return skill:null. No arbitrary code. The skill ID must start learned_ and contain only lowercase ASCII letters/underscores.',ticket,request:details,catalog}),
    schema:{type:'object',additionalProperties:false,required:['skill'],properties:{skill:{anyOf:[{type:'null'},recipe]}}}}});
  if (reply?.kind !== 'llm.reply' || reply.correlation_id !== ticket || reply.payload?.error) throw Error('Factory generation failed');
  return reply.payload.reply?.skill ?? null;
}
