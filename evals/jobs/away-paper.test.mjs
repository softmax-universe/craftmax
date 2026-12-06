import {test} from 'node:test';
import {runAwayScenario} from '../stories/away.mjs';
const enabled=process.env.CRAFTMAX_AWAY_PAPER==='1';
for(const scenario of ['off','on','cap'])test(`away build Paper three views: ${scenario}`,{skip:!enabled,timeout:120000},
  async t=>runAwayScenario(t,scenario));
