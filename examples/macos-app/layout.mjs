function screenFor(screens,window) {
  if(!window || window.x==null)return screens[0];
  return screens.find(screen=>window.x>=screen.x && window.x<screen.x+screen.w) || screens[0];
}

function halves(screen) {
  const gap=8,w=Math.floor((screen.w-gap*3)/2),h=screen.h-gap*2,y=screen.y+gap;
  return {
    left:{x:screen.x+gap,y,w,h},
    right:{x:screen.x+gap*2+w,y,w,h},
  };
}

export function arrange({screens=[],deck=null,minecraft=null,accessibility={granted:false}}={}) {
  if(!accessibility.granted) {
    return {ok:false,state:'denied',apply:[],minecraft:minecraft?'found':'missing',
      detail:'Window layout needs Accessibility. Enable CraftMax in Privacy & Security > Accessibility, then retry. TCC is never bypassed.'};
  }
  const screen=screenFor(screens,minecraft)||screens[0];
  if(!screen)return {ok:false,state:'denied',apply:[],detail:'No display available.'};
  const {left,right}=halves(screen);
  const apply=[];
  if(deck)apply.push({id:deck.id,unminimize:!!deck.minimized,...left});
  if(!minecraft)return {ok:true,minecraft:'missing',apply,state:'ok'};
  apply.push({id:minecraft.id,unminimize:true,...right});
  return {ok:true,minecraft:minecraft.minimized?'minimized':'found',apply,state:'ok'};
}

export function dockRestore(previous,current) {
  return arrange(current);
}
