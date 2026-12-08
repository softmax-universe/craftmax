// Fixed product AwayBuildHost binding; no durable reference-state projection.
import {isDeepStrictEqual} from 'node:util';
import {awayStep} from '../../minds/away/index.js';
import {StoryCapture,capturePath} from './story-capture.mjs';
export function productAwayStep(event,memory){
 if(event.body!==memory.body||memory.state?.core?.body!==memory.body)
  throw Error('foreign product away input');
 const out=awayStep(event,memory.state);
 return {actions:out.actions,memory:{body:memory.body,state:out.memory,
  control:{discard:out.discard,dropText:out.dropText}}};
}
export function productAwayCapture(path){
 if(path!==undefined)path=capturePath(path);
 let capture;
 return {
  observeTransition:path===undefined?undefined:(event,before,actual)=>{
   try{
    capture??=new StoryCapture(path,{body:event.body,initialMemory:before,mind:'product-away'});
    const recorded=capture.advance(event);
    if(!isDeepStrictEqual(recorded,actual))throw Error('product away binding mismatch');
   }catch{capture?.invalidate();throw Error('product away capture failed; no further effects dispatched');}
  },
  finish:()=>capture?.finish(),
  info:()=>capture?.info()??(path!==undefined?{status:'incomplete'}:undefined)
 };
}
