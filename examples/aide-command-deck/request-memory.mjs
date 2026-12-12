// Bounded advisory memory. Status is explicit; speech and queue admission are not completion.
import { readFileSync, mkdirSync, writeFileSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';
export const REQUEST_STATUSES = new Set(['active','completed','waiting_for_factory','waiting_for_capability','failed','cancelled']);
export class RequestMemory {
  constructor(path, publish = () => {}) {
    this.path = path; this.publish = publish; this.requests = []; this.skills = [];
    try { if (!path) return; const v = JSON.parse(readFileSync(path,'utf8')); this.requests = v.requests.slice(-24); this.skills = v.skills.slice(-32); }
    catch (e) { if (e.code !== 'ENOENT') throw e; }
  }
  save() {
    if (this.path) { mkdirSync(dirname(this.path),{recursive:true}); const tmp = this.path + '.tmp';
      writeFileSync(tmp,JSON.stringify({requests:this.requests,skills:this.skills}),{mode:0o600}); renameSync(tmp,this.path); }
    this.publish(this.snapshot());
  }
  start(id,text) {
    if (!this.requests.some(r => r.id === id)) this.requests.push({id,text:text.slice(0,512),status:'active'});
    this.requests = this.requests.slice(-24); this.save();
  }
  update(id,status,extra = {}) {
    if (!REQUEST_STATUSES.has(status)) throw Error('invalid request status');
    const r = this.requests.find(r => r.id === id); if (!r) return;
    Object.assign(r,extra,{status}); this.save();
  }
  install(skill) { this.skills = [...this.skills.filter(s => s.id !== skill.id),skill].slice(-32); this.save(); }
  snapshot() { return structuredClone({requests:this.requests,skills:this.skills}); }
}
