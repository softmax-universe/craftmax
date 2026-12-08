import {isDeepStrictEqual} from 'node:util';
import {StoryCapture,capturePath} from './story-capture.mjs';
// Fixed bindings for actual OwnerRepliesMindHost / LimitsMindHost story fixtures.
export function ownerRepliesCapture(path,mind='product-owner-replies'){
 if(!['product-owner-replies','product-limits','product-owner-storage'].includes(mind))throw Error('unsupported instruction capture');
 if(path!==undefined)path=capturePath(path);
 let capture;
 return {
  observeTransition:path===undefined?undefined:(event,before,actual)=>{
   try{
    capture??=new StoryCapture(path,{body:event.body,initialMemory:before,mind});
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
