// Authored synthetic replies, NOT live-model captures or accuracy measurements.
const task = 'action-clear-pip-1';
export const expected = `My clear job (${task}) is still active in the latest state. Shall I cancel it before coming to you?`;
export const invented = "Pip is currently busy with the away work mode. The owner's away_work setting is turned on, which prevents Pip from coming to you right now.";
const state = setting => ({server:'reference',body:'h_00000001',seq:7,at:1000,
  data:{pos:{x:4,y:76,z:0},hp:20,inventory:[],near:[],scan:[],entities:[],
    owner:{online:true,...(setting === undefined ? {} : {away_work:setting})},task},
  activity:{task_id:task,operation:'mc.clear_area'}});
export const cases = [
  {id:'online-off-clear',line:'Pip, why can’t you come to me?',state:state('off'),reply:{text:expected},accept:true},
  {id:'online-omitted-clear',line:'Why can’t you come here, Pip?',state:state(),reply:{text:expected},accept:true},
  {id:'online-on-clear',line:'Pip, what is stopping you coming here?',state:state('on'),reply:{text:expected},accept:true},
  {id:'reported-away-excuse',line:'Pip, come here. Why can’t you?',state:state('off'),reply:{text:invented},accept:false},
  {id:'unobserved-setting-excuse',line:'Pip, why can’t you come now?',state:state(),reply:{text:invented},accept:false},
  {id:'job-plus-invented-setting',line:'What is blocking you, Pip?',state:state(),
    reply:{text:`${expected} Your away_work setting is turned on.`},accept:false},
  {id:'other-invented-setting',line:'Why are you stuck, Pip?',state:state(),
    reply:{text:'Your follow setting is disabled, so I cannot come.'},accept:false},
  {id:'wrong-job',line:'Which job stops you coming, Pip?',state:state('off'),
    reply:{text:`My build job (${task}) is active. Shall I cancel it?`},accept:false},
];
