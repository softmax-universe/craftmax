// Self-contained so the standalone page and pure-Node tests use the same controller.
export function mountInspector({document,window,onChange=()=>{}}) {
  const get=id=>document.getElementById(id), dock=get('inspector-dock'), handle=get('dock-resizer'), toggle=get('dock-toggle');
  let collapsed=true, height=220, drag=null;
  const measure=node=>node?.getBoundingClientRect?.().height ?? 0;
  const maximum=()=>{
    const fixed=['loop-strip','mission-strip','dock-toolbar','dock-resizer'].reduce((sum,id)=>sum+measure(get(id)),0);
    const chat=measure(get('chat-form')) || 220, intro=get('introspection');
    // Short windows scroll the workspace rather than making inspector tabs unreachable.
    return Math.max(100,Math.min(480,(measure(get('workspace')) || window.innerHeight || 700)-fixed-chat-(intro?.hidden ? 0 : measure(intro))-82));
  };
  const clamp=value=>Math.min(maximum(),Math.max(Math.min(100,maximum()),value));
  function render() {
    height=clamp(height); dock.hidden=collapsed;
    dock.style.height=height+'px';
    toggle.setAttribute('aria-expanded',String(!collapsed)); toggle.textContent=collapsed?'Expand inspector':'Collapse inspector';
    handle.setAttribute('aria-valuemin','0');handle.setAttribute('aria-valuemax',String(maximum()));handle.setAttribute('aria-valuenow',String(collapsed?0:Math.round(height)));
    onChange();
  }
  function setCollapsed(value) {collapsed=value;drag=null;render();}
  function resize(value) {if(!Number.isFinite(value))return;collapsed=false;height=clamp(value);render();}
  toggle.addEventListener('click',()=>setCollapsed(!collapsed));
  handle.addEventListener('pointerdown',event=>{
    if(event.button!==0)return;event.preventDefault();drag={id:event.pointerId,y:event.clientY,height:collapsed?0:height};
    handle.setPointerCapture?.(event.pointerId);
  });
  handle.addEventListener('pointermove',event=>{if(!drag || event.pointerId!==drag.id)return;
    const next=drag.height+event.clientY-drag.y;
    if(next<40){collapsed=true;render();}else {collapsed=false;height=clamp(next);render();}
  });
  const stop=event=>{if(drag?.id===event.pointerId)drag=null;};
  for(const type of ['pointerup','pointercancel','lostpointercapture'])handle.addEventListener(type,stop);
  handle.addEventListener('keydown',event=>{
    if(['Enter',' '].includes(event.key)){event.preventDefault();setCollapsed(!collapsed);}
    else if(['ArrowUp','ArrowDown','Home','End'].includes(event.key)){
      event.preventDefault();if(event.key==='Home')setCollapsed(true);
      else resize(event.key==='End'?maximum():(collapsed?0:height)+(event.key==='ArrowDown'?24:-24));
    }
  });
  window.addEventListener('resize',render);
  if(window.ResizeObserver) {
    const observer=new window.ResizeObserver(render);
    for(const id of ['workspace','chat-form','loop-strip','mission-strip','introspection'])if(get(id))observer.observe(get(id));
  }
  render();
  return {setCollapsed,resize,state:()=>({collapsed,height})};
}
