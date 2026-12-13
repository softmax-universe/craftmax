import assert from 'node:assert/strict';
import vm from 'node:vm';
import {sidecarHTML as html} from '../ui.mjs';
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
export let now = 1797000000000;
export function setNow(value) { now = value; }
const iso = ms => new Date(now + ms).toISOString();
export const fixture = () => ({
  status:{body:'h_a',connected:true,mode:'coglet',adapter:'Fabric',speaker_model:'model/speaker'},
  bodies:[{body:'h_a',name:'Oak',verb:'Building'},{body:'h_b',name:'Pip'}],
  state:{bodies:[{body:'h_a',data:{hp:18,pos:{x:0,y:64,z:0},owner:{player:'David',online:true,pos:{x:3,y:64,z:4}}}}]},
  chat:[], recent_events:[], goals:[], tasks:[]
});
const packet = (type,data,id,ms=Number(id) || 0) => ({type,id,time:iso(ms),data});
export const response = (value,ok=true) => ({ok,text:async () => JSON.stringify(value)});
export const wait = () => new Promise(resolve => setImmediate(resolve));
export const walk = node => [node,...node.children.flatMap(walk)];

export function harness({page=html,boot=fixture(),fetcher,clipboard,holdFrames=false,storage=new Map()}={}) {
  const nodes = new Map(), calls = [], streams = new Map(), documentEvents = new Map(), timers = [], frames = [], timeouts = [];
  let document, serial = 1000;
  class Node {
    constructor(tag='div') {
      this.tagName = tag.toUpperCase(); this.children = []; this.dataset = {}; this.attrs = {};
      this.events = new Map(); this.style = {setProperty:(key,value) => { this.style[key] = value; }};
      this.value = ''; this.disabled = false; this.hidden = false; this.checked = false; this.open = false;
      this._text = ''; this.className = ''; this.scrollTop = 0; this.clientHeight = 100; this.scrollHeight = 400;
      this.width = 640; this.height = 300; this.canvasCalls = [];
    }
    set id(value) { this._id=value; nodes.set(value,this); }
    get id() { return this._id; }
    set selected(value) { this._selected=value; if(value && this.parent?.tagName==='SELECT') this.parent.value=this.value; }
    get selected() { return this._selected; }
    get firstChild() { return this.children[0] ?? null; }
    get nextSibling() {
      const siblings = this.parent?.children ?? [];
      return siblings[siblings.indexOf(this) + 1] ?? null;
    }
    set textContent(value) { this.replaceChildren(); this._text = String(value); }
    get textContent() { return this._text + this.children.map(child => child.textContent).join(''); }
    insertBefore(node,before) {
      if (node === before) return;
      node.remove();
      this.children.splice(before ? this.children.indexOf(before) : this.children.length,0,node);
      node.parent = this;
      if(this.tagName==='SELECT' && (node.selected || this.children.length===1))this.value=node.value;
    }
    append(...items) { for (const node of items) this.insertBefore(node,null); }
    remove() {
      if (!this.parent) return;
      const siblings = this.parent.children;
      siblings.splice(siblings.indexOf(this),1); this.parent = null;
    }
    replaceChildren(...items) {
      for (const child of [...this.children]) child.remove();
      this._text = ''; this.append(...items);
      this.replacements = (this.replacements ?? 0) + 1;
    }
    setAttribute(key,value) { this.attrs[key] = String(value); }
    getAttribute(key) { return this.attrs[key] ?? null; }
    addEventListener(name,fn) {
      if (!this.events.has(name)) this.events.set(name,[]);
      this.events.get(name).push(fn);
    }
    focus() { document.activeElement = this; }
    getBoundingClientRect() { return {left:0,top:0,width:this.width,height:this.height}; }
    setPointerCapture(id) { this.captured = id; }
    getContext() {
      return new Proxy({}, {get:(target,key) => target[key] ?? ((...args) => {
        this.canvasCalls.push([key,...args,...(key === 'fill' ? [target.fillStyle,target.globalAlpha] : [])]);
      })});
    }
    querySelectorAll(selector) {
      assert.equal(selector,'details[data-key]');
      return walk(this).slice(1).filter(node => node.tagName === 'DETAILS' && node.dataset.key !== undefined);
    }
    fire(type,extra={}) { return fire(this.events,type,extra); }
    requestSubmit() { return nodes.get('chat-form').fire('submit'); }
  }
  async function fire(events,type,extra) {
    let prevented = false;
    const event = {preventDefault(){ prevented = true; },...extra};
    await Promise.all((events.get(type) ?? []).map(fn => fn(event)));
    return prevented;
  }
  const stack = [];
  // Model real ancestry so shared panel retention is exercised, not disconnected id nodes.
  const markup = page.replace(/<script[\s\S]*?<\/script>/g,'').replace(/<style[\s\S]*?<\/style>/g,'');
  for (const token of markup.matchAll(/<(\/?)([a-z][a-z0-9]*)\b([^>]*)>/gi)) {
    const [,closing,tag,attrs] = token;
    if (closing) { while (stack.length && stack.pop().tagName !== tag.toUpperCase()) {} continue; }
    const node = new Node(tag);
    for (const attr of attrs.matchAll(/([\w-]+)="([^"]*)"/g)) {
      node.setAttribute(attr[1],attr[2]);
      if (attr[1] === 'id') node.id = attr[2];
      if (attr[1] === 'class') node.className = attr[2];
    }
    node.hidden = /(?:^|\s)hidden(?:\s|$)/.test(attrs);
    node.checked = /(?:^|\s)checked(?:\s|$)/.test(attrs);
    if (stack.length) stack.at(-1).append(node);
    if (!['input','meta','link','br','hr','img'].includes(tag.toLowerCase())) stack.push(node);
  }
  // Preserve the static Timeline nesting used by Memory search traversal.
  nodes.get('memory-timeline').append(nodes.get('timeline-list'));
  nodes.get('memory-minecraft').append(nodes.get('memory-minecraft-entries'));
  nodes.get('voice-mode').value = 'off';
  document = {
    activeElement:null, getElementById:id => nodes.get(id) ?? null,
    createElement:tag => new Node(tag), createElementNS:(_,tag) => new Node(tag),
    createTextNode:value => { const node = new Node('#text'); node.textContent = value; return node; },
    addEventListener(name,fn) {
      if (!documentEvents.has(name)) documentEvents.set(name,[]);
      documentEvents.get(name).push(fn);
    }
  };
  if (boot !== null) {
    const node = new Node('script'); node.type = 'application/json';
    node.textContent = typeof boot === 'string' ? boot : JSON.stringify(boot);
    nodes.set('cm-boot-snapshot',node);
  }
  class EventSource {
    static CLOSED = 2;
    constructor(path) { assert.equal(path,'/api/stream'); this.readyState = 0; }
    addEventListener(name,fn) { streams.set(name,fn); }
    close() { this.readyState = 2; }
  }
  const context = {
    document, EventSource, AbortSignal, navigator:{clipboard},
    window:{addEventListener(){},AbortController,RTCPeerConnection:class {},AudioContext:class {},
      navigator:{mediaDevices:{getUserMedia:() => new Promise(() => {})}},localStorage:{getItem:key => storage.get(key),setItem:(key,value) => storage.set(key,value)}},
    Date:class extends Date { static now() { return now; } },
    setTimeout:fn => { timeouts.push(fn); return timeouts.length; },clearTimeout(){},setInterval:fn => timers.push(fn),clearInterval(){},
    fetch:async (path,options={}) => {
      const request = {path,method:options.method ?? 'GET',body:options.body ? JSON.parse(options.body) : undefined};
      calls.push(request);
      if (path === '/api/build-plan' || path === '/api/introspect/slow-loop')
        return await fetcher?.(request) ?? response({},false);
      return await fetcher?.(request) ?? response({accepted:true});
    }
  };
  if (holdFrames) context.requestAnimationFrame = fn => frames.push(fn);
  vm.runInNewContext(page.match(/<script>([\s\S]*?)<\/script>/)[1],context,{timeout:1000});
  return {
    $:id => nodes.get(id), calls, document, storage, frames, timeouts,
    tick(){ for (const fn of timers) fn(); },
    flush(){ for (const fn of frames.splice(0)) fn(); },
    key(event){ return fire(documentEvents,'keydown',event); },
    raw(type,data){ streams.get(type)({data:JSON.stringify(data)}); },
    event(type,data,id=++serial,ms=Number(id) || 0){ streams.get(type)({data:JSON.stringify(packet(type,data,id,ms))}); }
  };
}

