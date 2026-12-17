import {randomBytes} from 'node:crypto';

export const ROUTES=Object.freeze(['deck-http','in-game','ptt']);

export function admit({route,text,busy=false}={}) {
  if(!ROUTES.includes(route))return {ok:false,code:'unsupported_route',queued:false};
  if(typeof text!=='string' || !text.trim() || text.length>4096)return {ok:false,code:'empty',queued:false};
  if(busy)return {ok:false,code:'busy',queued:false};
  return {
    ok:true,id:randomBytes(8).toString('hex'),route,text:text.trim(),
    admitted:true,rendered:false,status:'admitted',replay:false,
  };
}

export function markRendered(command,id) {
  if(!command || command.id!==id)return command;
  return {...command,rendered:true,status:'delivered'};
}

export function onReconnect(pending=[]) {
  return pending.map(command=>command.rendered
    ? {...command,replay:false,status:'delivered'}
    : {...command,replay:false,status:'uncertain'});
}
