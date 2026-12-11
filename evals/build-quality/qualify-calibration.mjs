// Explicit live calibration only. No candidate work or quality/baseline publication.
import {writeFileSync,mkdirSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {provision} from './pool-paper-host.mjs';
import {calibrate} from './calibration.mjs';
import {createSpendLedger} from './spend.mjs';
const path=resolve(process.argv[2]??'evals/out/calibration.json');
mkdirSync(dirname(path),{recursive:true});
const ledger=createSpendLedger({capUsd:15});
const {port,panel,helperModelIds,criticModelIds}=await provision({signal:AbortSignal.timeout(1200000),ledger});
const calibration=await calibrate({port,panel,helperModelIds,criticModelIds,timeoutMs:65000});
const report={diagnostic:true,quality:null,calibration,spend:ledger.snapshot()};
writeFileSync(path,JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({valid:calibration.valid,judgeDrift:calibration.judgeDrift,hardDrift:calibration.hardDrift,ungraded:calibration.ungraded,spend:ledger.snapshot(),path}));
process.exitCode=calibration.valid?0:3;
