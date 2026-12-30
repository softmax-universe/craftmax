// Virtual camera only: Minecraft degrees (yaw 0 = +Z, +90 = -X;
// positive pitch looks down). Screen coordinates are normalized edge positions.
export const CAMERA_LIMITS = Object.freeze({width:320,height:240,pixels:76800});
const axes = ['x','y','z'];
export function vector(value, name='vector') {
  if (!value || !axes.every(a=>Number.isFinite(value[a]) && Math.abs(value[a])<=30000000))
    throw new TypeError(`invalid ${name}`);
  return Object.fromEntries(axes.map(a=>[a,value[a]]));
}
export function cameraView(camera) {
  if (!camera) throw new TypeError('camera required');
  const eye=vector(camera.eye,'eye');
  const {yaw=0,pitch=0,fov=70,width=144,height=96}=camera;
  if (![yaw,pitch,fov].every(Number.isFinite) || Math.abs(yaw)>360000 || Math.abs(pitch)>90
    || fov<1 || fov>150) throw new RangeError('invalid camera angles');
  if (!Number.isInteger(width) || !Number.isInteger(height) || width<1 || height<1
    || width>CAMERA_LIMITS.width || height>CAMERA_LIMITS.height
    || width*height>CAMERA_LIMITS.pixels) throw new RangeError('camera dimension cap');
  return {eye,yaw,pitch,fov,width,height};
}
const radians = degrees=>degrees*Math.PI/180;
const dot = (a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
function basis(c) {
  const y=radians(c.yaw),p=radians(c.pitch),sy=Math.sin(y),cy=Math.cos(y),sp=Math.sin(p),cp=Math.cos(p);
  return {forward:{x:-sy*cp,y:-sp,z:cy*cp},right:{x:cy,y:0,z:sy},up:{x:-sy*sp,y:cp,z:cy*sp}};
}
export function screenRay(camera, screen) {
  const c=cameraView(camera);
  if (!screen || ![screen.x,screen.y].every(n=>Number.isFinite(n)&&n>=0&&n<=1))
    throw new RangeError('screen must be normalized to [0,1]');
  const {forward,right,up}=basis(c),scale=Math.tan(radians(c.fov)/2);
  const u=(2*screen.x-1)*scale*c.width/c.height,v=(1-2*screen.y)*scale;
  const d=Object.fromEntries(axes.map(a=>[a,forward[a]+u*right[a]+v*up[a]]));
  const length=Math.hypot(d.x,d.y,d.z);
  return Object.fromEntries(axes.map(a=>[a,d[a]/length]));
}
// Returns null behind/on the eye plane or outside the viewport; does not assert
// visibility. A snapshot ray must still establish occlusion and observation.
export function projectPoint(camera, point) {
  const c=cameraView(camera),target=vector(point,'point'),b=basis(c);
  const d=Object.fromEntries(axes.map(a=>[a,target[a]-c.eye[a]])),depth=dot(d,b.forward);
  if (depth<=0) return null;
  const scale=Math.tan(radians(c.fov)/2);
  const x=(1+dot(d,b.right)/(depth*scale*c.width/c.height))/2;
  const y=(1-dot(d,b.up)/(depth*scale))/2;
  return x>=0&&x<=1&&y>=0&&y<=1 ? {x,y} : null;
}
export function turnScreen(camera, screen) {
  const c=cameraView(camera),d=screenRay(c,screen);
  return {...c,yaw:Math.atan2(-d.x,d.z)*180/Math.PI,
    pitch:Math.atan2(-d.y,Math.hypot(d.x,d.z))*180/Math.PI};
}
