import Ajv2020 from 'ajv/dist/2020.js';

// A replacement is bounded JSON text interpreted only by parseDesign; no effects,
// authority, world coordinates, stock, safety settings or limits are reply fields.
export const CRITIQUE_SCHEMA = {
  type:'object', additionalProperties:false,
  required:['version','baseRevision','decision','findings','revision'],
  properties:{
    version:{const:1},
    baseRevision:{type:'string',pattern:'^sha256:[a-f0-9]{64}$'},
    decision:{enum:['accept','revise']},
    findings:{type:'array',maxItems:16,items:{
      type:'object',additionalProperties:false,required:['feature','severity','detail'],
      properties:{feature:{type:'string',minLength:1,maxLength:80},
        severity:{enum:['info','warning','error']},detail:{type:'string',minLength:1,maxLength:512}},
    }},
    revision:{anyOf:[{type:'null'},{type:'string',minLength:1,maxLength:131072}]},
  },
};
const validate = new Ajv2020({strict:true,allErrors:false}).compile(CRITIQUE_SCHEMA);
export function validCritique(reply, revision) {
  return validate(reply) && reply.baseRevision === revision
    && (reply.decision === 'accept' ? reply.revision === null : typeof reply.revision === 'string');
}
