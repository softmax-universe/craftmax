import {plannedPaperPort} from './planned-paper-port.mjs';
import {liveHelper,STOCK,HELPER_MODEL} from './live-helper.mjs';
export async function provision({signal,ledger}){
 signal.throwIfAborted();
 return {spendLedger:ledger,helperModelIds:[HELPER_MODEL],criticModelIds:[],
  physicalPort:plannedPaperPort({mode:'live-paper',plan:liveHelper({ledger}),stock:()=>STOCK})};
}
