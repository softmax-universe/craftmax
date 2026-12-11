// Hard per-run dollar cap. Unknown cost is charged at its reservation, never as zero.
export function createSpendLedger({capUsd=15}={}) {
  if(!Number.isFinite(capUsd)||capUsd<=0||capUsd>100)throw new TypeError('invalid spend cap');
  let spent=0,held=0,calls=0,unknown=0,stopped=false;
  return {
    capUsd,
    // Returns null (and latches stopped) when the worst case would exceed the cap.
    reserve(maxUsd) {
      if(!Number.isFinite(maxUsd)||maxUsd<=0)throw new TypeError('invalid reservation');
      if(stopped||spent+held+maxUsd>capUsd){stopped=true;return null;}
      held+=maxUsd;let done=false;
      return {settle(actualUsd) {
        if(done)return;done=true;held-=maxUsd;calls++;
        if(Number.isFinite(actualUsd)&&actualUsd>=0) {
          spent+=actualUsd;
          if(actualUsd>maxUsd)stopped=true; // Broken cost bound: retain the actual bill and stop.
        } else {unknown++;spent+=maxUsd;stopped=true;}
        if(spent>=capUsd)stopped=true;
      }};
    },
    get stopped(){return stopped;},
    snapshot(){return {capUsd,spentUsd:Number(spent.toFixed(6)),calls,unknownCostCalls:unknown,stopped};}
  };
}
