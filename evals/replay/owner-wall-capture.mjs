import {isDeepStrictEqual} from 'node:util';
import {StoryCapture,capturePath} from './story-capture.mjs';
// One fixed binding: actual wall controller and every nested core transition.
export function ownerWallCapture(path){
 const mind='product-owner-wall';
 if(path!==undefined)path=capturePath(path);
 let capture;
 return {
  observeTransition:path===undefined?undefined:(event,before,actual)=>{
   try{
    capture??=new StoryCapture(path,{body:event.body,initialMemory:before,mind});
    const recorded=capture.advance(event);
    if(!isDeepStrictEqual(recorded,actual))throw Error('owner-wall binding mismatch');
   }catch{
    capture?.invalidate();throw Error('owner-wall capture failed; no further effects dispatched');
   }
  },
  finish:()=>capture?.finish(),
  info:()=>capture?.info()??(path!==undefined?{status:'incomplete'}:undefined)
 };
}