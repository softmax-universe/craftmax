export const SCENARIO_IDS=Object.freeze(['follow_me','say_hi_in_game','clear_buildings_keep_ground','build_5x5_house_with_door_and_roof','build_castle_with_walls_and_towers','goal_pivot_reconciliation']);
export function requireCompleteSuite(scenarios) {
  if(!Array.isArray(scenarios)||scenarios.length!==SCENARIO_IDS.length
    ||new Set(scenarios.map(s=>s.id)).size!==SCENARIO_IDS.length
    ||SCENARIO_IDS.some(id=>!scenarios.some(s=>s.id===id))) {
    throw Error('Pip judge: suite must contain exactly the six required scenario IDs (no missing, foreign or duplicate IDs)');
  }
}
