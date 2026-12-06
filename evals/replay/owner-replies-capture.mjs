import {isDeepStrictEqual} from 'node:util';
import {StoryCapture,capturePath} from './story-capture.mjs';
// Shared only by the actual OwnerRepliesMindHost story fixtures.
export function ownerRepliesCapture(path){
 if(path!==undefined)path=capturePath(path);
 let capture;
 return {
  observeTransition:path===undefined?undefined:(event,before,actual)=>{
   try{
    capture??=new StoryCapture(path,{body:event.body,initialMemory:before,mind:'product-owner-replies'});
    const recorded=capture.advance(event);
    if(!isDeepStrictEqual(recorded,actual))throw Error('owner-replies binding mismatch');
   }catch{
    capture?.invalidate();throw Error('owner-replies capture failed; no further effects dispatched');
   }
  },
  finish:()=>capture?.finish(),
  info:()=>capture?.info()??(path!==undefined?{status:'incomplete'}:undefined)
 };
}
