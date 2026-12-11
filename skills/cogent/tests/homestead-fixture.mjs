// Pure Node synthetic world, not a live Paper qualification. Canonical wire
// validation runs for every dispatch and receipt, including partial transfers.
import assert from 'node:assert/strict';
import { skills, checkTask } from '../library.mjs';
import { translate } from '../adapter.mjs';
import { validateReceipt } from '../schema.mjs';
import { fullConfig } from './survival-fixture.mjs';
export const key = p => `${p.x},${p.y},${p.z}`;
export class Homestead {
  constructor() {
    this.blocks = new Map(); this.chests = new Map(); this.items = {'minecraft:wooden_hoe':1}; this.mature = new Set();
    this.pos = { x: 0, y: 64, z: 0 }; this.calls = []; this.limit = 64;
  }
  block(x,y,z,name) { this.blocks.set(`${x},${y},${z}`, `minecraft:${name}`); return this; }
  chest(x,y,z,items) { this.block(x,y,z,'chest'); this.chests.set(`${x},${y},${z}`, { ...items }); return this; }
  obs(task,act,sequence) {
    return { task, act, sequence, own: { pos: { ...this.pos }, hp: 20 }, items: { ...this.items },
      near: [...this.blocks].filter(([,name]) => !this.omitAir || name !== 'minecraft:air').map(([k,name]) => { const [x,y,z] = k.split(',').map(Number); return { pos: { x,y,z }, name }; }), view: [], truncated: this.truncated };
  }
  execute(a) {
    if (this.refuse?.(a)) return { status: 'rejected', code: 'not_in_claim', note: '', evidence: {} };
    const e = {}, k = key(a), before = this.blocks.get(k);
    let code;
    if (a.kind === 'goto') { this.pos = { x:a.x, y:a.y, z:a.z }; e.pos = this.pos; code = 'arrived'; }
    else if (a.kind === 'view_container') {
      e.items = Object.entries(this.chests.get(k)).flatMap(([item,count]) => {
        const out = []; for (let n=count; n>0; n-=64) out.push({ item, count: Math.min(64,n) }); return out;
      }).map((s,slot) => ({ ...s, slot })); code = 'container_viewed';
    } else if (a.kind === 'take' || a.kind === 'store') {
      const chest = this.chests.get(k), from = a.kind === 'take' ? chest : this.items, to = a.kind === 'take' ? this.items : chest;
      const n = Math.min(a.count,from[a.item] || 0,this.limit);
      assert.ok(n > 0); from[a.item] -= n; to[a.item] = (to[a.item] || 0)+n;
      Object.assign(e,{ item:a.item,count:n,held:null }); code = a.kind === 'take' ? 'taken' : 'stored';
    } else if (a.kind === 'dig') {
      assert.ok(Math.hypot(a.x+.5-this.pos.x,a.y+.5-this.pos.y,a.z+.5-this.pos.z)<=4,'native four-block dig reach');
      assert.equal(before,a.expectedBlock); this.blocks.set(k,'minecraft:air');
      this.items[before] = (this.items[before] || 0)+1;
      e.changed = [{ pos:{ x:a.x,y:a.y,z:a.z },from:before,to:'minecraft:air' }]; e.held = null; code = 'broken';
    } else if (a.kind === 'place') {
      assert.equal(before,'minecraft:air'); assert.ok(this.items[a.block] > 0);
      this.items[a.block]--; this.blocks.set(k,a.block);
      e.changed = [{ pos:{ x:a.x,y:a.y,z:a.z },from:before,to:a.block }]; e.held = null; code = 'placed';
    } else if (a.kind === 'harvest') {
      const crop = `minecraft:${a.crop}`, seed = { wheat:'wheat_seeds',carrots:'carrot',potatoes:'potato',beetroots:'beetroot_seeds' }[a.crop];
      const produce = { wheat:'wheat',carrots:'carrot',potatoes:'potato',beetroots:'beetroot' }[a.crop];
      let n=0;
      for (const k of [...this.mature]) {
        const [x,y,z]=k.split(',').map(Number);
        if (this.blocks.get(k)!==crop || Math.hypot(x-this.pos.x,y-this.pos.y,z-this.pos.z)>4 || n>=a.count) continue;
        this.mature.delete(k); n++;
        this.items[`minecraft:${produce}`] = (this.items[`minecraft:${produce}`] || 0)+(produce==='wheat' || produce==='beetroot'?1:2);
        if (seed !== produce) this.items[`minecraft:${seed}`] = (this.items[`minecraft:${seed}`] || 0)+1;
      }
      if (!n) return { status:'rejected',code:'none_found',note:'',evidence:{} };
      Object.assign(e,{ changed:n,replanted:n }); code='harvested';
    } else if (a.kind === 'till_sow') {
      assert.ok(Math.hypot(a.x+.5-this.pos.x,a.y+.5-this.pos.y,a.z+.5-this.pos.z)<=4,'native four-block sow reach');
      assert.equal(before,'minecraft:farmland'); assert.equal(this.blocks.get(`${a.x},${a.y+1},${a.z}`),'minecraft:air');
      assert.ok(Object.entries(this.items).some(([item,n])=>item.endsWith('_hoe') && n>0),'native carried hoe prerequisite');
      assert.ok(this.items[a.seed]>0); this.items[a.seed]--;
      const crop={ 'minecraft:wheat_seeds':'wheat','minecraft:carrot':'carrots','minecraft:potato':'potatoes','minecraft:beetroot_seeds':'beetroots' }[a.seed];
      this.block(a.x,a.y+1,a.z,crop); Object.assign(e,{ seed:a.seed,pos:{ x:a.x,y:a.y,z:a.z } }); code='sown';
    } else throw new Error(`unimplemented fixture op ${a.kind}`);
    return { status:'done',code,note:'',evidence:e };
  }
  run(skill,params={}) {
    const task=checkTask({ id:'homestead',skill,params }); let mem={},last=null;
    for (let sequence=1; sequence<1024; sequence++) {
      const output=skills[skill].policy(this.obs(task,last,sequence),mem);
      if (output.done || output.failed) return { ...output,mem };
      if (output.act) {
        const a=output.act, { op,payload }=translate(a,fullConfig);
        this.calls.push(a); this.before?.(a);
        const r=this.receipt?.(a) || this.execute(a);
        validateReceipt(r,op,payload); last={ ...r,tag:a.tag };
        this.after?.(a);
      }
      mem=structuredClone(mem); // Every tick can resume from its durable memory.
    }
    throw new Error('nonterminating homestead fixture');
  }
}
