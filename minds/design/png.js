// PNG encoding only; deterministic CPU compression, no I/O or ambient inputs.
import {deflateSync,constants} from 'node:zlib';
const u32 = n => [n>>>24,(n>>>16)&255,(n>>>8)&255,n&255];
const crc = bytes => {
  let n=0xffffffff;
  for(const b of bytes){n^=b;for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0);}
  return (n^0xffffffff)>>>0;
};
const chunk = (type,data) => {
  const body=new Uint8Array(4+data.length);body.set([...type].map(c=>c.charCodeAt(0)));body.set(data,4);
  const out=new Uint8Array(12+data.length);out.set(u32(data.length));out.set(body,4);out.set(u32(crc(body)),out.length-4);return out;
};
export function encodePNG(width,height,rgba) {
  const scan=new Uint8Array(height*(1+width*4));
  for(let y=0;y<height;y++)scan.set(rgba.subarray(y*width*4,(y+1)*width*4),y*(1+width*4)+1);
  const pieces=[Uint8Array.from([137,80,78,71,13,10,26,10]),
    chunk('IHDR',Uint8Array.from([...u32(width),...u32(height),8,6,0,0,0])),
    chunk('IDAT',deflateSync(scan,{level:9,strategy:constants.Z_FIXED})),chunk('IEND',new Uint8Array())];
  const out=new Uint8Array(pieces.reduce((s,p)=>s+p.length,0));let at=0;
  for(const p of pieces){out.set(p,at);at+=p.length;}return out;
}
