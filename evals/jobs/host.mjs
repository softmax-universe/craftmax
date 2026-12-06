import { requireDisposable } from './safety.mjs';
// One adapter connector at a time. Mine/build own fresh three-view fixtures per run.
export async function openSavedPaper(){
  requireDisposable(process.env);
  let haul;
  return {
    async run(task){
      if(task.category==='haul'){
        haul??=await (await import('./paper.mjs')).openPaper();
        return haul.run(task);
      }
      if(['mine','build','collect','follow','mixed','fault'].includes(task.category)){
        if(haul){const previous=haul;haul=undefined;await previous.close();}
        if(task.category==='fault')return (await import('./fault-paper.mjs')).runFault(task);
        if(['collect','follow','mixed'].includes(task.category))return (await import('./small-saved-paper.mjs')).runSmallSaved(task);
        if(task.category==='mine')return (await import('./mine-paper.mjs')).runMine(task);
        return (await import('./build-paper.mjs')).runBuild(task);
      }
      throw Error(`unsupported saved job category: ${task.category}`);
    },
    async close(){if(haul){const previous=haul;haul=undefined;await previous.close();}},
  };
}
