import {validateArtifact} from './index.js';
import {key} from './geometry.js';
import {encodePNG} from './png.js';
import {drawText} from './font.js';
import {BUILD_PALETTE} from '../core/build-palette.js';

// Fixed illustrative solid colours, not Minecraft textures, translucency or stock.
const palette={dirt:[132,96,67],stone:[135,139,144],cobblestone:[112,118,124],oak_planks:[179,143,88],
  glass:[155,211,227],grass_block:[95,157,66],iron_block:[225,227,228],deepslate:[62,66,74],
  netherrack:[120,56,55],diamond_block:[66,211,202],gold_block:[240,201,52],emerald_block:[48,193,97],
  white_wool:[233,234,232],black_wool:[36,38,43],pink_wool:[232,142,171],green_wool:[80,108,35],
  brown_wool:[116,77,48],red_wool:[166,41,45],orange_wool:[235,113,25],yellow_wool:[244,198,36],
  blue_wool:[55,62,162],light_blue_wool:[62,175,218],lime_wool:[113,185,25],gray_wool:[63,68,72],
  light_gray_wool:[143,144,137],cyan_wool:[22,139,145],purple_wool:[123,46,172],magenta_wool:[185,72,178]};
// Preserve the original illustrative swatches/goldens; new CB-2 blocks use the
// canonical table rather than rendering importer output as unknown magenta.
for(const [block,rgb] of Object.entries(BUILD_PALETTE))palette[block.slice(10)] ??= rgb;
const hasColour = block => Object.hasOwn(palette,block.slice(10));
const colour = block => hasColour(block)?palette[block.slice(10)]:[255,0,255];
const rotate = (c,view) => {
  const [x,z]=[[c.x,c.z],[-c.z,c.x],[-c.x,-c.z],[c.z,-c.x]][view];return {...c,x,z};
};
function polygon(pixels,width,points,rgb) {
  const minX=Math.floor(Math.min(...points.map(p=>p[0]))),maxX=Math.ceil(Math.max(...points.map(p=>p[0])));
  const minY=Math.floor(Math.min(...points.map(p=>p[1]))),maxY=Math.ceil(Math.max(...points.map(p=>p[1])));
  for(let y=minY;y<maxY;y++)for(let x=minX;x<maxX;x++) {
    let positive=false,negative=false;
    for(let i=0;i<points.length;i++) {
      const a=points[i],b=points[(i+1)%points.length],cross=(b[0]-a[0])*(y+.5-a[1])-(b[1]-a[1])*(x+.5-a[0]);
      if(cross>0)positive=true;if(cross<0)negative=true;
    }
    if(!(positive&&negative))pixels.set([...rgb,255],4*(y*width+x));
  }
}
export function renderDesign(artifact) {
  const a=validateArtifact(artifact),width=768,height=768,frames=[];
  const unknown=Object.keys(a.materials).filter(b=>!hasColour(b));
  for(let view=0;view<4;view++) {
    const cells=a.cells.map(c=>rotate(c,view));
    const minX=Math.min(...cells.map(c=>c.x)),minY=Math.min(...cells.map(c=>c.y)),minZ=Math.min(...cells.map(c=>c.z));
    for(const c of cells){c.x-=minX;c.y-=minY;c.z-=minZ;}
    const dx=Math.max(...cells.map(c=>c.x))+1,dy=Math.max(...cells.map(c=>c.y))+1,dz=Math.max(...cells.map(c=>c.z))+1;
    // All cube corners fit above the labels, even at maximum allowed extents.
    const sx=2*Math.max(1,Math.min(12,Math.floor(Math.min((width-48)/(dx+dz),(height-180)/((dx+dz)/2+dy))/2)));
    const sy=sx/2,rise=sx,originX=(width-(dx-dz)*sx)/2,originY=48+dy*rise;
    const project=(x,y,z)=>[originX+(x-z)*sx,originY+(x+z)*sy-y*rise];
    const rgba=new Uint8Array(width*height*4),occupied=new Set(cells.map(key));
    cells.sort((c,d)=>(c.x+c.y+c.z)-(d.x+d.y+d.z)||c.y-d.y||c.x-d.x||c.z-d.z);
    for(const c of cells) {
      const {x,y,z}=c,rgb=colour(c.block),shade=f=>rgb.map(n=>Math.round(n*f));
      const face=(corners,f)=>polygon(rgba,width,corners.map(([dx,dy,dz])=>project(x+dx,y+dy,z+dz)),shade(f));
      if(!occupied.has(key({x:x+1,y,z})))face([[1,0,0],[1,0,1],[1,1,1],[1,1,0]],.72);
      if(!occupied.has(key({x,y,z:z+1})))face([[0,0,1],[1,0,1],[1,1,1],[0,1,1]],.86);
      if(!occupied.has(key({x,y:y+1,z})))face([[0,1,0],[1,1,0],[1,1,1],[0,1,1]],1);
    }
    const text=(s,y)=>drawText(rgba,width,height,s,24,y);
    text(`DRAFT / VIEW ${view*90} / NOT BUILD APPROVAL`,16);
    text(a.revision,28);
    text(`SIZE ${a.dimensions.x} X ${a.dimensions.y} X ${a.dimensions.z} / CELLS ${a.cells.length}`,height-124);
    text('DESIRED MATERIAL BILL / AVAILABLE STOCK UNKNOWN',height-112);
    const bill=Object.entries(a.materials);
    if(bill.length<=9)bill.forEach(([b,n],i)=>text(`${b} = ${n}`,height-100+i*10));
    else text(`${bill.length} MATERIALS / FULL BILL IN FRAME METADATA`,height-100);
    if(unknown.length)text('MAGENTA = UNMAPPED COLOUR / SEE METADATA',height-8);
    frames.push({azimuth:view*90,width,height,revision:a.revision,dimensions:{...a.dimensions},
      materials:{...a.materials},availableStock:null,draft:true,unmappedColours:[...unknown],png:encodePNG(width,height,rgba)});
  }
  return frames;
}
