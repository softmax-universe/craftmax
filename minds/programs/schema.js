// Model-port output shape. The semantic parser additionally bounds depth/nodes.
const object = properties => ({type:'object',additionalProperties:false,required:Object.keys(properties),properties});
const ref = name => ({$ref:`#/$defs/${name}`});
const resource = {type:'string',pattern:'^[a-z0-9_.-]+:[a-z0-9_./-]+$'};
const name = {type:'string',pattern:'^[a-z][a-z0-9_]{0,31}$'};
const coords = {x:{type:'integer',minimum:-30000000,maximum:30000000},
  y:{type:'integer',minimum:-2048,maximum:2047},z:{type:'integer',minimum:-30000000,maximum:30000000}};
const leaf = (act,extra,optional={}) => {
  const args=object({...coords,...extra});Object.assign(args.properties,optional);
  return object({act:{const:act},args});
};
export const programSchema = {
  ...object({version:{const:1},do:ref('node'),until:ref('world')}),
  $defs:{
    world:{oneOf:[object({blockAt:object(coords),is:resource}),
      object({positionAt:object(coords),radius:{type:'integer',minimum:1,maximum:8}})]},
    condition:{oneOf:[ref('world'),object({binding:name})]},
    node:{oneOf:[
      leaf('mc.goto',{}, {r:{type:'integer',minimum:1,maximum:8}}),
      leaf('mc.dig',{expectedBlock:{...resource,not:{const:'minecraft:air'}}}),
      leaf('mc.place',{block:{...resource,not:{const:'minecraft:air'}}},{face:{enum:['top','bottom','north','south','east','west','side']}}),
      object({join:{enum:[';','&&','||']},left:ref('node'),right:ref('node')}),
      object({if:ref('condition'),then:ref('node'),else:ref('node')}),
      object({repeat:{type:'integer',minimum:1,maximum:16},do:ref('node')}),
      object({let:name,do:ref('node')})
    ]}
  }
};
