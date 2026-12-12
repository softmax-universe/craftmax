import assert from 'node:assert/strict';
import vm from 'node:vm';
import {sidecarHTML as html} from '../ui.mjs';

export const fixture = () => ({status:{body:'helper-a',busy:true}, bodies:[{body:'helper-a',name:'Oak'}], state:{body:'helper-a',data:{hp:18,pos:{x:0,y:64,z:0},owner:{player:'David',online:true,pos:{x:3,y:64,z:4}}}},tasks:[{id:'t',title:'Build shelter',status:'running'}],goals:[{title:'Stay safe',status:'active'}]});
export function harness({page=html,boot=fixture(),mobile=false,fetcher,clipboard,requestAnimationFrame,now=Date.now(),AbortSignal=globalThis.AbortSignal}={}) {
  const nodes = new Map(), calls = [], streamEvents = new Map(), docEvents = new Map(), timers = [];
  let document;
  class Node {
    constructor(tag='div') { this.tagName=tag.toUpperCase(); this.children=[]; this.dataset={}; this.attrs={}; this.events=new Map(); this.value=''; this.disabled=false; this.hidden=false; this._text=''; this.className=''; this.inert=false; this.style={}; }
    set textContent(v) { this._text=String(v); this.children=[]; }
    get textContent() { return this._text + this.children.map(n=>n.textContent).join(''); }
    append(...children) { this.children.push(...children);
      if (this.tagName==='SELECT') for (const child of children) { if (child.selected || !this.value) this.value=child.value; }
    }
    replaceChildren(...children) { this.children=children; this._text=''; }
    setAttribute(k,v) { this.attrs[k]=String(v); }
    removeAttribute(k) { delete this.attrs[k]; }
    addEventListener(k,fn) { this.events.set(k,fn); }
    focus() { document.activeElement=this; }
    querySelectorAll(selector) {
      const all=this.children.flatMap(n=>[n,...n.querySelectorAll('*')]);
      if (selector==='*') return all;
      if (selector==='details[data-key]') return all.filter(n=>n.tagName==='DETAILS' && n.dataset.key!==undefined);
      if (selector.includes('button:not')) return all.filter(n=>!n.disabled && ['BUTTON','SELECT','SUMMARY','INPUT','TEXTAREA'].includes(n.tagName));
      return [];
    }
    async fire(type,extra={}) { let prevented=false; await this.events.get(type)?.({preventDefault(){prevented=true;},...extra}); return prevented; }
    requestSubmit() { return this.fire('submit'); }
  }
  for (const match of page.matchAll(/<([a-z]+)\b([^>]*\bid="([^"]+)"[^>]*)>/g)) {
    const node = new Node(match[1]);
    for (const attr of match[2].matchAll(/([\w-]+)="([^"]*)"/g)) {
      node.attrs[attr[1]]=attr[2];
      if (attr[1].startsWith('data-')) node.dataset[attr[1].slice(5)]=attr[2];
    }
    node.hidden=/\bhidden\b/.test(match[2]); nodes.set(match[3],node);
  }
  const filters=['all','actions','bus','state','errors'].map(filter=>{ const n=new Node('button');n.dataset.filter=filter;return n; });
  const telemetry=new Node('header'), body=new Node('body'), classes=new Set();
  body.classList={toggle(name,on){if(on)classes.add(name);else classes.delete(name);},contains:name=>classes.has(name)};
  const drawer=nodes.get('helper-drawer');
  drawer.append(...['drawer-close','helper','action-follow','action-goto','action-stop','action-inventory'].map(id=>nodes.get(id)));
  document={body,activeElement:null,getElementById:id=>nodes.get(id)??[...nodes.values()].flatMap(walk).find(node=>node.id===id)??null,createElement:tag=>new Node(tag),createTextNode:text=>{const n=new Node('#text');n.textContent=text;return n;},querySelector:()=>telemetry,querySelectorAll:selector=>selector==='[data-tab]'?[...nodes.values()].filter(n=>n.dataset.tab):selector==='[data-filter]'?filters:[],addEventListener:(name,fn)=>docEvents.set(name,fn)};
  if (boot!==null) { const n=new Node('script');n.type='application/json';n.textContent=typeof boot==='string'?boot:JSON.stringify(boot);nodes.set('cm-boot-snapshot',n); }
  let constructedWithTask;
  class EventSource {
    static CLOSED=2;
    constructor(path) { assert.equal(path,'/api/stream');this.readyState=0;constructedWithTask=nodes.get('current-task').textContent; }
    addEventListener(name,fn){streamEvents.set(name,fn);}
    close(){this.readyState=2;}
  }
  const media={matches:mobile,addEventListener(name,fn){this.change=fn;}};
  const context={document,EventSource,AbortSignal,navigator:{clipboard},window:{matchMedia:()=>media,addEventListener(){}},setInterval(fn){timers.push(fn);},fetch:async(path,options={})=>{calls.push({path,...options,body:options.body?JSON.parse(options.body):undefined});return fetcher?fetcher(path,options):{ok:true,text:async()=>JSON.stringify(path==='/api/action'?{status:'done',result:{inventory:[{item:'stone',count:12}]}}:{accepted:true})};}};
  context.Date=class extends Date { static now() { return now; } };
  if(requestAnimationFrame)context.requestAnimationFrame=requestAnimationFrame;
  const script = page.match(/<script>([\s\S]*?)<\/script>/)[1];
  vm.runInNewContext(script,context,{timeout:1000});
  return {nodes,calls,document,media,constructedWithTask,streamEvents,docEvents,$:id=>document.getElementById(id),tick(ms){now+=ms;for(const fn of timers)fn();},event(type,data,id){streamEvents.get(type)({data:JSON.stringify({type,data,id,time:new Date(now).toISOString()})});},key(event){let prevented=false;docEvents.get('keydown')({preventDefault(){prevented=true;},...event});return prevented;}};
}
export const walk = node => [node,...node.children.flatMap(walk)];
