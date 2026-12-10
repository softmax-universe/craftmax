// Structured semantic choices come from Speaker, never a host regex router.
const terminal = new Set(['done','failed','cancelled']);
const fail = code => {throw Object.assign(Error(code),{code});};
const text = value => typeof value === 'string' ? value.slice(0,240) : '';
export const intentArgs = {type:'object',additionalProperties:false,required:['intent'],properties:{
  intent:{type:'string',enum:['pause','amend','replace','resume','status']},
  goal_id:{type:'string',minLength:1,maxLength:128},task_id:{type:'string',minLength:1,maxLength:128},
  title:{type:'string',minLength:1,maxLength:240},description:{type:'string',maxLength:4000},
}};
export class Blackboard {
  constructor(){this.goal=null;this.recentActs=[];this.pinned=[];this.turns=[];this.deep=[];}
  note(kind,value){if(!['recentActs','pinned','turns','deep'].includes(kind))fail('invalid');this[kind].push(text(value));this[kind]=this[kind].slice(-4);}
  snapshot(){
    const out={goal:this.goal,...Object.fromEntries(['recentActs','pinned','turns','deep'].map(k=>[k,[...this[k]]]))};
    // A conservative UTF-8 byte budget (<=600 tokens even for non-ASCII text).
    while(Buffer.byteLength(JSON.stringify(out))>600){
      const key=['turns','recentActs','deep','pinned'].find(k=>out[k].length);
      if(key)out[key].shift();else {out.goal=null;break;}
    }
    return out;
  }
}
export class ConversationIntent {
  constructor({factory,stop,refresh,clear=()=>{},live=()=>{}}){
    Object.assign(this,{factory,stop,refresh,clear,live});this.board=new Blackboard();this.epoch=0;this.stopGen=0;this.busy=false;this.suspended=null;
  }
  ticket(){return {epoch:this.epoch,stopGen:this.stopGen};}
  current(ticket,{deep=false}={}){return ticket.stopGen===this.stopGen&&(deep||ticket.epoch===this.epoch);}
  async apply(p){
    if(!p||!intentArgs.properties.intent.enum.includes(p.intent)||Object.keys(p).some(k=>!Object.hasOwn(intentArgs.properties,k)))fail('invalid');
    for(const [k,v] of Object.entries(p))if(typeof v!=='string'||(k!=='description'&&!v.trim())||v.length>(k==='description'?4000:k==='title'?240:128))fail('invalid');
    if(this.busy)fail('busy');
    if(p.intent==='status')return this.snapshot();
    this.busy=true;
    // Barge-in invalidates quick effects; an explicit stop also retires deep dispatches.
    this.epoch++;if(p.intent==='replace')this.stopGen++;
    const ticket=this.ticket();
    const check=()=>{this.live();if(!this.current(ticket))fail('superseded');};
    const rpc=async(type,args)=>{check();const result=await this.factory(type,args);check();if(!result||typeof result!=='object'||result.error)fail('factory_unconfirmed');return result;};
    try {
      check();
      const goals=(await rpc('goal.list',{include_finished:true})).goals;
      const tasks=(await rpc('task.list',{include_finished:true})).tasks;
      if(!Array.isArray(goals)||!Array.isArray(tasks))fail('factory_unconfirmed');
      const goalId=p.goal_id??this.suspended?.goal_id;
      let goal=goalId?goals.find(g=>g.id===goalId):null;
      const task=p.task_id?tasks.find(t=>t.id===p.task_id):null;
      if((goalId&&!goal)||(p.task_id&&!task)||(task&&goal&&task.goal_id!==goal.id))fail('not_found');
      if(task&&!goal&&task.goal_id)goal=goals.find(g=>g.id===task.goal_id);
      if(goal&&['reached','dropped'].includes(goal.status)&&p.intent!=='amend')fail('terminal_goal');
      // Terminal work must never be edited, including its description/summary.
      if(p.intent==='amend'&&(!task||terminal.has(task.status)))fail('successor_required');
      if(p.intent==='pause'&&!goal)fail('goal_required');
      if(p.intent==='resume'&&(!goal||goal.id!==this.suspended?.goal_id||goal.status!=='paused'))fail('not_paused');
      if(p.intent==='amend'&&(!p.description||!goal||goal.status!=='active'))fail('invalid');
      if(p.intent==='replace'&&!goal&&!task&&tasks.some(t=>!terminal.has(t.status)))fail('target_required');
      if(p.intent==='pause'||p.intent==='amend'){
        await rpc('goal.update',{goal_id:goal.id,status:'paused',revision:goal.revision});
        this.suspended={goal_id:goal.id};this.board.goal=text(goal.title);
      }else if(p.intent==='replace'){
        if(goal)await rpc('goal.update',{goal_id:goal.id,status:'dropped',revision:goal.revision});
        else if(task&&!terminal.has(task.status))await rpc('task.update',{task_id:task.id,status:'cancelled',revision:task.revision});
        this.suspended=null;this.board.goal=null;this.board.deep=[];
      }
      if(p.intent!=='resume'){
        const receipt=await this.stop();check();
        if(receipt?.source!=='adapter'||receipt.result?.status!=='done'||receipt.result?.code!=='stopped')fail('stop_unconfirmed');
        this.clear();
      }
      // Reconcile actual world/claim/inventory before any builder can resume.
      if(p.intent==='resume'||p.intent==='amend'){
        const observation=await this.refresh();check();if(!observation)fail('world_unconfirmed');
        if(p.intent==='amend')await rpc('task.update',{task_id:task.id,description:p.description,revision:task.revision});
        // Refresh revision after the acknowledged pause, and after world reconciliation.
        const latest=(await rpc('goal.list',{include_finished:true})).goals.find(g=>g.id===goal.id);
        if(!latest||latest.status!=='paused')fail('conflict');
        await rpc('goal.update',{goal_id:goal.id,status:'active',revision:latest.revision});
        this.suspended=null;this.board.goal=text(goal.title);
      }
      if(p.intent==='replace'&&p.title){
        // No replacement is published until cancellation and terminal Stop both succeeded.
        const created=await rpc('goal.create',{title:p.title,description:p.description??''});
        this.board.goal=text(p.title);this.board.note('deep',created.goal_id);
        await rpc('task.create',{goal_id:created.goal_id,title:p.title,description:p.description??''});
      }
      this.board.note('recentActs',p.intent);return this.snapshot();
    }finally{this.busy=false;}
  }
  snapshot(){return {epoch:this.epoch,stopGen:this.stopGen,suspended:this.suspended&&{...this.suspended},blackboard:this.board.snapshot()};}
}
