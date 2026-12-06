import {isDeepStrictEqual} from 'node:util';
import {StoryCapture,capturePath} from './story-capture.mjs';
// DirectMindHost executes coreStep itself, including Stop and recorded replan
// replies. Observe its complete output before commit/effects, never wire hashes.
export function stuckCapture(path){
 if(path!==undefined)path=capturePath(path);
 let capture;
 return {
  observeTransition:path===undefined?undefined:(event,before,actual)=>{
   try{
    capture??=new StoryCapture(path,{body:event.body,initialMemory:before,mind:'helper-core'});
    if(!isDeepStrictEqual(capture.advance(event),actual))throw Error('binding mismatch');
   }catch{
    capture?.invalidate();throw Error('stuck capture failed; no further effects dispatched');
   }
  },
  finish:()=>capture?.finish(),
  info:()=>capture?.info()??(path!==undefined?{status:'incomplete'}:undefined)
 };
}
