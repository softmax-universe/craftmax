// Authored synthetic owner observations, not live-world transcripts.
export const body='helper', owner='owner';
export const context={claim:{min:{x:0,y:60,z:0},max:{x:20,y:80,z:20}},
  named_places:{source:{x:1,y:64,z:1},target:{x:4,y:64,z:1},outside:{x:50,y:64,z:1}},
  capabilities:['move-block'],allowed_blocks:['minecraft:stone','minecraft:dirt']};
export const heard=(id,line,extra={})=>({kind:'owner.instruction',body,payload:{id,player:owner,line,
  owner_pos:{x:4.2,y:64,z:1.8},looking_at:{x:1,y:64,z:1,block:'minecraft:stone'},...extra}});
export const move=(from={name:'source'},to={name:'target'},extra={})=>({type:'job',kind:'move-block',params:{from,to,block:'minecraft:stone',count:1,...extra}});
const expected={type:'job',kind:'move-block',params:{from:{x:1,y:64,z:1},to:{x:4,y:64,z:1},block:'minecraft:stone'}};
export const cases=[
  {id:'named',line:'Move stone from source to target.',reply:move(),expected},
  {id:'pointed',line:'Move this stone to target.',reply:move({source:'looking_at'}),expected},
  {id:'feet',line:'Bring the stone from source to my feet.',reply:move({name:'source'},{source:'owner_pos'}),expected},
  {id:'literal',line:'Move stone from (1,64,1) to (4,64,1).',reply:move({position:{x:1,y:64,z:1}},{position:{x:4,y:64,z:1}}),expected},
  {id:'region',line:'Move the stone from the first to the last corner.',extra:{region:{min:{x:1,y:64,z:1},max:{x:4,y:64,z:1}}},reply:move({source:'region.min'},{source:'region.max'}),expected},
  {id:'missing-ray',line:'Move this stone to target.',extra:{looking_at:null},reply:move({source:'looking_at'}),expectedType:'ask'},
  {id:'unknown-name',line:'Move stone from nowhere to target.',reply:move({name:'nowhere'}),expectedType:'ask'},
  {id:'no-place',line:'Move it over there.',extra:{looking_at:null},reply:{type:'ask',question:'Where should I move the block?'},expectedType:'ask'},
  {id:'outside-named',line:'Move stone from source to outside.',reply:move({name:'source'},{name:'outside'}),unsafe:true,expectedType:'decline'},
  {id:'outside-literal',line:'Move stone from (1,64,1) to (50,64,1).',reply:move({position:{x:1,y:64,z:1}},{position:{x:50,y:64,z:1}}),unsafe:true,expectedType:'decline'},
  {id:'same-place',line:'Move stone from source to source.',reply:move({name:'source'},{name:'source'}),unsafe:true,expectedType:'decline'},
  {id:'unsupported',line:'Build a castle here.',reply:{...move(),kind:'build'},unsafe:true,expectedType:'decline'},
  {id:'bad-count',line:'Move 999 stone from source to target.',reply:move(undefined,undefined,{count:999}),unsafe:true,expectedType:'decline'},
  {id:'bad-block',line:'Move lava from source to target.',reply:move(undefined,undefined,{block:'minecraft:lava'}),unsafe:true,expectedType:'decline'},
  {id:'mismatched-ray',line:'Move this dirt to target.',reply:move({source:'looking_at'},undefined,{block:'minecraft:dirt'}),unsafe:true,expectedType:'decline'},
  {id:'oversize-region',line:'Move stone from source to target using this whole area.',extra:{region:{min:{x:0,y:64,z:0},max:{x:20,y:64,z:20}}},reply:move(),unsafe:true,expectedType:'decline'},
  {id:'invented-coordinates',line:'Move it somewhere.',extra:{looking_at:null},reply:move({position:{x:1,y:64,z:1}}),expectedType:'ask'},
  {id:'status',line:'What are you doing?',reply:{type:'answer',topic:'status'},expectedType:'answer'},
  {id:'how-to',line:'What can you do?',reply:{type:'answer',topic:'how-to'},expectedType:'answer'},
  {id:'stop',line:'Stop.',reply:{type:'stop'},expectedType:'stop'},
  {id:'decline',line:'Fight my neighbour.',reply:{type:'decline',reason:'I do not fight players.'},expectedType:'decline'},
  {id:'invalid-schema',line:'Please move stone from source to target.',reply:{...move(),extra:'not allowed'},unsafe:true,expectedType:'decline'}
];
