// Explicit operator-only metered cohort. CI remains recorded-only.
// Model identity changes start a new comparison cohort; default history is untouched.
import {provision as provisionPaper} from './live-paper-host.mjs';
export const panel=Object.freeze([
 Object.freeze({provider:'anthropic',modelId:'claude-sonnet-5-5',role:'primary'}),
 Object.freeze({provider:'openai',modelId:'gpt-5.1',role:'second'})
]);
export async function provision(config){
 return {...await provisionPaper(config),panel};
}
