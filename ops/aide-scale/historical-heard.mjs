// Preserved pre-pointing evidence is not a current-wire recording. Never use this
// validator for the live connector or select it by whether current validation fails.
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(new URL('../../driver/package.json',import.meta.url));
const Ajv2020=require('ajv/dist/2020.js').default;
const snapshot=JSON.parse(readFileSync(new URL('./historical-heard-schema.json',import.meta.url)));
export const HISTORICAL_WIRE=snapshot.revision;
export const HISTORICAL_JAR='ad6450f2a8142d241669c880a9f03e1b78bc19b8df1becd0f3f8654fbcdf60c7';
const ajv=new Ajv2020({strict:true,allErrors:true});
for(const schema of snapshot.schemas)ajv.addSchema(schema);
const params=ajv.getSchema('https://softmax.com/craftmax/spec/v0.1/events/mc.heard.json');
const framing=ajv.getSchema('https://softmax.com/craftmax/spec/v0.1/jsonrpc/notification.json');
export function validateHistoricalHeard(message){
  return framing(message)&&message.method==='mc.heard'&&params(message.params);
}
