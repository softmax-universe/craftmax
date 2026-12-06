import {performance} from 'node:perf_hooks';
import {writeFileSync} from 'node:fs';
import {ReferenceAdapter} from '../../../../ops/aide-scale/reference.mjs';
import {Rcon} from '../../../../driver/src/rcon.mjs';
import {Connector} from '../../../../driver/src/client.mjs';
import {PlayerOwner} from '../../../../evals/owner/player.mjs';
const rows=[]; let phase='setup';
function wrap(proto,name,label){const orig=proto[name];proto[name]=async function(...args){const started=performance.now();let outcome='ok';try{return await orig.apply(this,args);}catch(e){outcome=String(e);throw e;}finally{rows.push({phase,op:label(args),ms:performance.now()-started,outcome});}};}
wrap(Rcon.prototype,'run',args=>'rcon.'+args[0].split(' ')[0]);
wrap(Connector.prototype,'act',args=>'wire.'+args[0]);
wrap(PlayerOwner.prototype,'logOn',()=> 'owner.logOn');
wrap(PlayerOwner.prototype,'logOff',()=> 'owner.logOff');
wrap(ReferenceAdapter.prototype,'open',()=> 'fixture.open');
wrap(ReferenceAdapter.prototype,'instruction',()=> 'fixture.instruction');
wrap(ReferenceAdapter.prototype,'close',()=> 'fixture.close');
const count=Number(process.argv[2]??10),adapter=new ReferenceAdapter();let status='complete',error;
const started=performance.now();
try {await adapter.open(count);phase='admission';for(let i=0;i<count;i++)await adapter.instruction(i,'profile',0);}
catch(e){status='failed';error=String(e);process.exitCode=1;}
finally {phase='teardown';await adapter.close();const report={scope:'shared-host fixture diagnostic, not AIDE or capacity measurement',count,status,error,wallMs:performance.now()-started,rows};writeFileSync(process.argv[3]??'fixture-profile.json',JSON.stringify(report,null,2));console.log(JSON.stringify({...report,rows:rows.length}));}