import {isDeepStrictEqual} from 'node:util';
import {canonical} from './mind.mjs';
import {StoryCapture,capturePath} from './story-capture.mjs';
import {roofInitialMemory} from '../../driver/src/roof-transition.mjs';
import {roofPairMemory,assertRoofOutput} from './roof.mjs';
export class RoofCapture {
 #capture;#path;#before;
 constructor(path){this.#path=capturePath(path);}
 observer(mode){
  let opened=false;
  return (event,before,actual)=>{
   try{
    // Host snapshots are detached. Validate the exact input before reading its
    // identity; advance validates the computed full decision memory/output.
    canonical(event);
    this.#capture??=new StoryCapture(this.#path,{body:'roof-pair',initialMemory:roofPairMemory(),mind:'product-roof'});
    if(!opened){
     if(!isDeepStrictEqual(before,roofInitialMemory(event.body,mode)))throw Error('roof initial checkpoint changed');
     this.#capture.advance({kind:'roof.open',body:'roof-pair',payload:{body:event.body,mode}});opened=true;this.#before=structuredClone(before);
    }
    if(!isDeepStrictEqual(before,this.#before))throw Error('roof checkpoint discontinuity');
    const recorded=this.#capture.advance({kind:'roof.input',body:'roof-pair',payload:event});
    assertRoofOutput(recorded,actual);this.#before=structuredClone(actual.memory);
   }catch(error){this.#capture?.invalidate();throw error;}
  };
 }
 finish(){this.#capture?.finish();}
 info(){return this.#capture?.info()??{status:'incomplete'};}
}
