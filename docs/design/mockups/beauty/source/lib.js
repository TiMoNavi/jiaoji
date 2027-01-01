/* eslint-disable */
import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
export { T };
export const C = { violet:"#6a4bff", deep:"#4327c9", night:"#2a2058", lime:"#d4f84a", white:"#ffffff", lilac:"#d9d0ff", pink:"#ff8fc0", coral:"#ff7f63", orange:"#ffb14a", yellow:"#ffd84d", sky:"#7cc8ff", mint:"#5fe0b0", grass:"#9fe06a", leaf:"#57c27a", soil:"#c9a5ff", wood:"#e2a368", cream:"#fff4e2", ink:"#2b2350" };
export const mat = (c, o={}) => new T.MeshPhysicalMaterial({ color:c, roughness:.48, clearcoat:.35, clearcoatRoughness:.35, sheen:.4, sheenRoughness:.6, sheenColor:new T.Color(c).lerp(new T.Color("#fff"),.5), ...o });
export const mesh = (g, m, p=[0,0,0], r=[0,0,0], s=1) => { const x=new T.Mesh(g, typeof m==="string"?mat(m):m); x.position.set(...p); x.rotation.set(...r); typeof s==="number"?x.scale.setScalar(s):x.scale.set(...s); x.castShadow=x.receiveShadow=true; return x; };
export const grp = (kids, p=[0,0,0], r=[0,0,0], s=1) => { const g=new T.Group(); g.add(...kids.flat(9).filter(Boolean)); g.position.set(...p); g.rotation.set(...r); typeof s==="number"?g.scale.setScalar(s):g.scale.set(...s); return g; };
export const box=(w,h,d,c,p,r,rad=.08)=>mesh(new RoundedBoxGeometry(w,h,d,6,Math.min(rad,w/2.01,h/2.01,d/2.01)),c,p,r);
export const ball=(r,c,p,s)=>mesh(new T.SphereGeometry(r,48,32),c,p,[0,0,0],s);
export const cap=(r,l,c,p,ro)=>mesh(new T.CapsuleGeometry(r,l,12,32),c,p,ro);
export const torus=(R,r,c,p,ro,arc=Math.PI*2)=>mesh(new T.TorusGeometry(R,r,20,64,arc),c,p,ro);
// 圆角圆柱
export const cyl=(r1,r2,h,c,p,ro,b=.06)=>{ const pts=[[0,-h/2]]; const n=6; for(let i=0;i<=n;i++){const a=-Math.PI/2+i/n*Math.PI/2; pts.push([r2-b+Math.cos(a)*b,-h/2+b+Math.sin(a)*b]);} for(let i=0;i<=n;i++){const a=i/n*Math.PI/2; pts.push([r1-b+Math.cos(a)*b,h/2-b+Math.sin(a)*b]);} pts.push([0,h/2]); return mesh(new T.LatheGeometry(pts.map(q=>new T.Vector2(Math.max(q[0],0),q[1])),64),c,p,ro); };
export const lathe=(pts,c,p,ro)=>{ if(pts[0][1]>pts[pts.length-1][1])pts=[...pts].reverse(); return mesh(new T.LatheGeometry(new T.SplineCurve(pts.map(q=>new T.Vector2(...q))).getPoints(60),64),typeof c==='string'?mat(c,{side:T.DoubleSide}):c,p,ro);};
export const extrude=(shape,d,c,p,ro,s=1,b=.06)=>{const g=new T.ExtrudeGeometry(shape,{depth:d,bevelEnabled:true,bevelSize:b,bevelThickness:b,bevelSegments:6,curveSegments:32}); g.center(); return mesh(g,c,p,ro,s);};
export const star=(R,c,p,ro,s=1)=>{const sh=new T.Shape(); const pts=[]; for(let i=0;i<10;i++){const a=i*Math.PI/5+Math.PI/2; const r=i%2?R*.55:R; pts.push(new T.Vector2(Math.cos(a)*r,Math.sin(a)*r));} sh.moveTo((pts[9].x+pts[0].x)/2,(pts[9].y+pts[0].y)/2); pts.forEach((q,i)=>{const n=pts[(i+1)%10]; sh.quadraticCurveTo(q.x,q.y,(q.x+n.x)/2,(q.y+n.y)/2);}); return extrude(sh,R*.25,c,p,ro,s,R*.13);};
export const spark=(R,c,p,ro)=>{const sh=new T.Shape(); sh.moveTo(0,R); sh.quadraticCurveTo(R*.14,R*.14,R,0); sh.quadraticCurveTo(R*.14,-R*.14,0,-R); sh.quadraticCurveTo(-R*.14,-R*.14,-R,0); sh.quadraticCurveTo(-R*.14,R*.14,0,R); return extrude(sh,R*.12,c,p,ro,1,R*.07);};
export const heart=(s,c,p,ro)=>{const h=new T.Shape(); h.moveTo(0,-.9); h.bezierCurveTo(-1.5,.1,-.9,1.1,0,.45); h.bezierCurveTo(.9,1.1,1.5,.1,0,-.9); return extrude(h,.25,c,p,ro,s,.16);};
export const tube=(pts,r,c,p,ro)=>{const cv=new T.CatmullRomCurve3(pts.map(q=>new T.Vector3(...q))); return grp([mesh(new T.TubeGeometry(cv,64,r,16),c),ball(r,c,pts[0]),ball(r,c,pts[pts.length-1])],p,ro);};
// 圆滑融合：有向距离场 + surface nets
const smin=(a,b,k)=>{const h=Math.max(k-Math.abs(a-b),0)/k; return Math.min(a,b)-h*h*k*.25;};
export const blob=(balls,k,c,{n=72,color}={})=>{ // balls:[x,y,z,r,(sy)]
  const f=(x,y,z)=>{let d=1e9; for(const [bx,by,bz,r,sy=1] of balls){const q=Math.hypot(x-bx,(y-by)/sy,z-bz)-r; d=smin(d,q*Math.min(1,sy),k);} return d;};
  const lo=[1e9,1e9,1e9],hi=[-1e9,-1e9,-1e9]; for(const [x,y,z,r,sy=1] of balls){[x,y,z].forEach((v,i)=>{const e=(i===1?r*sy:r)+k*.7+.1; lo[i]=Math.min(lo[i],v-e); hi[i]=Math.max(hi[i],v+e);});}
  const h=Math.max(...hi.map((v,i)=>v-lo[i]))/n, N=hi.map((v,i)=>Math.ceil((v-lo[i])/h)+2), id=(i,j,l)=>i+N[0]*(j+N[1]*l), V=new Float32Array(N[0]*N[1]*N[2]);
  for(let l=0;l<N[2];l++)for(let j=0;j<N[1];j++)for(let i=0;i<N[0];i++)V[id(i,j,l)]=f(lo[0]+i*h,lo[1]+j*h,lo[2]+l*h);
  const vi=new Int32Array(V.length).fill(-1),pos=[],nor=[],idx=[],col=[];
  for(let l=0;l<N[2]-1;l++)for(let j=0;j<N[1]-1;j++)for(let i=0;i<N[0]-1;i++){ let s=[0,0,0],m=0; const v=q=>V[id(i+(q&1),j+(q>>1&1),l+(q>>2&1))];
    for(let a=0;a<8;a++)for(const bit of[1,2,4]){ if(a&bit)continue; const b=a|bit,va=v(a),vb=v(b); if((va<0)===(vb<0))continue; const t=va/(va-vb); const pa=[a&1,a>>1&1,a>>2&1],pb=[b&1,b>>1&1,b>>2&1]; for(let q=0;q<3;q++)s[q]+=pa[q]+(pb[q]-pa[q])*t; m++; }
    if(!m)continue; const x=lo[0]+(i+s[0]/m)*h,y=lo[1]+(j+s[1]/m)*h,z=lo[2]+(l+s[2]/m)*h; vi[id(i,j,l)]=pos.length/3; pos.push(x,y,z); const e=h*.5,nx=f(x+e,y,z)-f(x-e,y,z),ny=f(x,y+e,z)-f(x,y-e,z),nz=f(x,y,z+e)-f(x,y,z-e),L=Math.hypot(nx,ny,nz)||1; nor.push(nx/L,ny/L,nz/L); if(color){const q=new T.Color(color(x,y,z,ny/L)); col.push(q.r,q.g,q.b);} }
  const quad=(a,b,c2,d,fl)=>{if([a,b,c2,d].some(q=>q<0))return; fl?idx.push(a,b,c2,a,c2,d):idx.push(a,c2,b,a,d,c2);};
  for(let l=1;l<N[2]-1;l++)for(let j=1;j<N[1]-1;j++)for(let i=1;i<N[0]-1;i++){ const s=V[id(i,j,l)]<0;
    if(s!==V[id(i+1,j,l)]<0)quad(vi[id(i,j-1,l-1)],vi[id(i,j,l-1)],vi[id(i,j,l)],vi[id(i,j-1,l)],s);
    if(s!==V[id(i,j+1,l)]<0)quad(vi[id(i-1,j,l-1)],vi[id(i-1,j,l)],vi[id(i,j,l)],vi[id(i,j,l-1)],s);
    if(s!==V[id(i,j,l+1)]<0)quad(vi[id(i-1,j-1,l)],vi[id(i,j-1,l)],vi[id(i,j,l)],vi[id(i-1,j,l)],s); }
  const g=new T.BufferGeometry(); g.setAttribute("position",new T.Float32BufferAttribute(pos,3)); g.setAttribute("normal",new T.Float32BufferAttribute(nor,3)); if(color)g.setAttribute("color",new T.Float32BufferAttribute(col,3)); g.setIndex(idx);
  const m=typeof c==="string"?mat(c,{side:T.DoubleSide}):c; if(color){m.vertexColors=true;m.color.set("#fff");} return mesh(g,m);
};
// 多次采样：主光抖动 + 半球天光，得到柔和阴影
let R,env;
export async function render(root,{w=900,h=900,az=.55,el=.5,fov=22,pad=1.06,samples=48,key=2.75,sky=1.75,look}={}){
  if(!R){R=new T.WebGLRenderer({alpha:true,antialias:false,preserveDrawingBuffer:true}); R.shadowMap.enabled=true; R.shadowMap.type=T.PCFShadowMap; R.toneMapping=T.NoToneMapping; env=new T.PMREMGenerator(R).fromScene(new RoomEnvironment(),.04).texture;}
  const S=new T.Scene(); S.environment=env; S.environmentIntensity=.55; S.add(root); root.updateMatrixWorld(true);
  const bb=new T.Box3().setFromObject(root),c=bb.getCenter(new T.Vector3()),rad=bb.getSize(new T.Vector3()).length()/2;
  const cam=new T.PerspectiveCamera(fov,w/h,.1,200),dir=new T.Vector3(Math.sin(az)*Math.cos(el),Math.sin(el),Math.cos(az)*Math.cos(el));
  let dist=rad/Math.sin(fov*Math.PI/360); const place=()=>{cam.position.copy(c).addScaledVector(dir,dist); cam.lookAt(c); cam.updateMatrixWorld(true); cam.updateProjectionMatrix();};
  // 按真实投影边界取景
  const P=[]; root.traverse(o=>{if(o.isMesh){const a=o.geometry.attributes.position,st=Math.max(1,a.count/400|0); for(let i=0;i<a.count;i+=st)P.push(new T.Vector3().fromBufferAttribute(a,i).applyMatrix4(o.matrixWorld));}});
  for(let it=0;it<6;it++){place(); let x0=9,x1=-9,y0=9,y1=-9; for(const p of P){const q=p.clone().project(cam); x0=Math.min(x0,q.x);x1=Math.max(x1,q.x);y0=Math.min(y0,q.y);y1=Math.max(y1,q.y);} const right=new T.Vector3().setFromMatrixColumn(cam.matrixWorld,0),up=new T.Vector3().setFromMatrixColumn(cam.matrixWorld,1),H=dist*Math.tan(fov*Math.PI/360); c.addScaledVector(right,(x0+x1)/2*H*w/h).addScaledVector(up,(y0+y1)/2*H); dist*=Math.max(x1-x0,y1-y0)/2*pad;}
  place();
  const mk=()=>{const l=new T.DirectionalLight("#fff",1); l.castShadow=true; l.shadow.mapSize.set(1024,1024); l.shadow.bias=-.0006; l.shadow.normalBias=.012*rad/3; Object.assign(l.shadow.camera,{left:-rad,right:rad,top:rad,bottom:-rad,near:.1,far:rad*6}); S.add(l,l.target); l.target.position.copy(bb.getCenter(new T.Vector3())); return l;};
  const K=mk(),Y=mk(); K.color.set("#fff3e6"); K.intensity=key; Y.intensity=sky; const base=bb.getCenter(new T.Vector3()); const rt=new T.WebGLRenderTarget(w,h,{type:T.HalfFloatType,colorSpace:T.LinearSRGBColorSpace}); const acc=new Float32Array(w*h*4),buf=new Uint16Array(w*h*4);
  R.setSize(w,h); R.setClearColor(0,0); const ht=(i,b)=>{let f=1,r=0;while(i){f/=b;r+=f*(i%b);i=i/b|0}return r;};
  for(let s=0;s<samples;s++){ const a=ht(s+1,2),b=ht(s+1,3),d=ht(s+1,5),e=ht(s+1,7); cam.setViewOffset(w,h,a-.5,b-.5,w,h);
    const kd=new T.Vector3(-.75+(a-.5)*.5,1.25+(d-.5)*.3,.85+(b-.5)*.5).applyAxisAngle(new T.Vector3(0,1,0),az); K.position.copy(base).addScaledVector(kd.normalize(),rad*3);
    const ph=b*Math.PI*2,ct=Math.sqrt(1-d*.92),st=Math.sqrt(1-ct*ct); Y.position.copy(base).add(new T.Vector3(Math.cos(ph)*st,ct,Math.sin(ph)*st).multiplyScalar(rad*3)); Y.color.set(e<.5?"#e9e4ff":"#ffeaf6");
    R.setRenderTarget(rt); R.clear(); R.render(S,cam); R.readRenderTargetPixels(rt,0,0,w,h,buf); for(let i=0;i<acc.length;i++)acc[i]+=T.DataUtils.fromHalfFloat(buf[i]); }
  const cv=document.createElement("canvas"); cv.width=w;cv.height=h; const cx=cv.getContext("2d"),im=cx.createImageData(w,h);
  const tone=x=>{x*=.92; x=x<.6?x:.6+(1-Math.exp(-(x-.6)/.45))*.42; x=Math.min(1,x); return 255*(x<.0031308?x*12.92:1.055*x**(1/2.4)-.055);};
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4,o=((h-1-y)*w+x)*4,al=acc[i+3]/samples; for(let q=0;q<3;q++)im.data[o+q]=al>0?tone(acc[i+q]/samples/al):0; im.data[o+3]=al*255;}
  cx.putImageData(im,0,0); rt.dispose(); S.remove(root); return cv.toDataURL("image/png");
}
