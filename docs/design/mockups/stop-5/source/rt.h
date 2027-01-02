// 小型 SDF 光线渲染器：圆润融合、柔光、清漆高光
#pragma once
#include <cmath>
#include <vector>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <functional>
#include <thread>
#include <atomic>
#include <algorithm>
typedef float F;
struct V{F x,y,z; V(F a=0):x(a),y(a),z(a){} V(F a,F b,F c):x(a),y(b),z(c){}};
inline V operator+(V a,V b){return V(a.x+b.x,a.y+b.y,a.z+b.z);} inline V operator-(V a,V b){return V(a.x-b.x,a.y-b.y,a.z-b.z);}
inline V operator*(V a,V b){return V(a.x*b.x,a.y*b.y,a.z*b.z);} inline V operator*(V a,F b){return V(a.x*b,a.y*b,a.z*b);} inline V operator/(V a,F b){return a*(1/b);}
inline F dot(V a,V b){return a.x*b.x+a.y*b.y+a.z*b.z;} inline F len(V a){return sqrtf(dot(a,a));} inline V norm(V a){return a/(len(a)+1e-12f);}
inline V cross(V a,V b){return V(a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x);}
inline F cl(F x,F a=0,F b=1){return x<a?a:x>b?b:x;} inline F mix(F a,F b,F t){return a+(b-a)*t;} inline V mix(V a,V b,F t){return a+(b-a)*t;}
inline F sst(F a,F b,F x){x=cl((x-a)/(b-a));return x*x*(3-2*x);}
inline V hex(unsigned h){auto f=[](F c){c/=255;return c<=.04045f?c/12.92f:powf((c+.055f)/1.055f,2.4f);};return V(f(h>>16&255),f(h>>8&255),f(h&255));}
struct M3{V a,b,c;}; // 列向量
inline V mul(const M3&m,V p){return m.a*p.x+m.b*p.y+m.c*p.z;} inline V tmul(const M3&m,V p){return V(dot(m.a,p),dot(m.b,p),dot(m.c,p));}
inline M3 mm(const M3&m,const M3&n){return {mul(m,n.a),mul(m,n.b),mul(m,n.c)};}
struct Mat{V c,c2; F g0=0,g1=0; F rough=.35f,coat=1,metal=0; int kind=0; F rim=.25f; V emit=V(0); F thru=0,t0=0,t1=1;};
inline Mat M(unsigned a,F rough=.35f,F coat=1){Mat m;m.c=m.c2=hex(a);m.rough=rough;m.coat=coat;return m;}
inline Mat MG(unsigned top,unsigned bot,F y0,F y1,F rough=.35f){Mat m=M(top,rough);m.c2=hex(bot);m.g0=y0;m.g1=y1;return m;}
inline Mat Me(unsigned a,F rough=.22f){Mat m=M(a,rough);m.metal=1;return m;}
enum{SPH,ELL,BOX,CYL,CAP,TOR,ARC,EXT,ISL}; enum{ADD,SUB,PAINT}; enum{STAR,HEART,LEAF,DEE,TRI,HEX,SPARK};
struct Prim{int t,op=ADD;F p[8]={0};V a,b;F k=0,bump=0,bf=1,soft=0;int m;M3 R;V o;F s;F br;
 Prim&K(F x){k=x;return*this;} Prim&sub(F x=0){op=SUB;k=x;return*this;} Prim&paint(F x=0){op=PAINT;soft=x;return*this;} Prim&noise(F a_,F f){bump=a_;bf=f;return*this;}};
struct Group{std::vector<Prim>p;V c;F r;bool glass=false;};
struct Hit{F t;V p,n;int g;bool water=false;};
inline unsigned hsh(int x,int y,int z){unsigned h=x*374761393u+y*668265263u+z*2147483647u*3;h=(h^(h>>13))*1274126177u;return h^(h>>16);}
inline F vn(V p){int x=floorf(p.x),y=floorf(p.y),z=floorf(p.z);V f(p.x-x,p.y-y,p.z-z);f=f*f*(V(3)-f*2);F r=0;for(int i=0;i<8;i++){int a=i&1,b=i>>1&1,c=i>>2;r+=(hsh(x+a,y+b,z+c)&65535)/65535.f*(a?f.x:1-f.x)*(b?f.y:1-f.y)*(c?f.z:1-f.z);}return r*2-1;}
inline F smin(F a,F b,F k,F&h){if(k<=0){h=a<b?1:0;return a<b?a:b;}h=cl(.5f+.5f*(b-a)/k);return mix(b,a,h)-k*h*(1-h);}
inline F sd2(int sh,F x,F y,F r){switch(sh){
 case STAR:{const F k1x=.809017f,k1y=-.587785f;F rf=.52f;x=fabsf(x);F d=std::max(k1x*x+k1y*y,0.f);x-=2*d*k1x;y-=2*d*k1y;d=std::max(-k1x*x+k1y*y,0.f);x-=-2*d*k1x;y-=2*d*k1y;x=fabsf(x);y-=r;F bx=rf*-k1y,by=rf*k1x-1;F h=cl((x*bx+y*by)/(bx*bx+by*by),0,r);F dx=x-bx*h,dy=y-by*h;return sqrtf(dx*dx+dy*dy)*((y*bx-x*by)>0?1:-1);}
 case HEART:{x=fabsf(x)/r;y=y/r+.55f;F d;if(y+x>1)d=sqrtf((x-.25f)*(x-.25f)+(y-.75f)*(y-.75f))-.35355f;else{F a=x*x+(y-1)*(y-1),q=.5f*std::max(x+y,0.f);F b=(x-q)*(x-q)+(y-q)*(y-q);d=sqrtf(std::min(a,b))*(x>y?1:-1);}return d*r;}
 case LEAF:{F d=r*.62f,R=sqrtf(r*r+d*d)*1.f;R=(r*r+d*d)/(2*d)*1.0f;F off=R-d;x=fabsf(x);F b=r; if((y>0?y:-y)*off>x*0+ (b)*(off)) {F q=fabsf(y)-b;return sqrtf(x*x+q*q);} F xx=x+off;return std::max(sqrtf(xx*xx+y*y)-R,0.f)>0?sqrtf(xx*xx+y*y)-R:sqrtf(xx*xx+y*y)-R;}
 case DEE:{F d=sqrtf(x*x+y*y)-r;return std::max(d,y);}
 case SPARK:{F ax=fabsf(x)/r,ay=fabsf(y)/r;F q=powf(powf(ax,.62f)+powf(ay,.62f),1/.62f);return (q-1)*r*.42f;}
 case TRI:{const F k=1.7320508f;x=fabsf(x)-r;y=y+r/k;if(x+k*y>0){F nx=(x-k*y)/2,ny=(-k*x-y)/2;x=nx;y=ny;}x-=cl(x,-2*r,0);return -sqrtf(x*x+y*y)*(y>0?1:-1);}
 default:{F ax=fabsf(x),ay=fabsf(y);return std::max(ax*.866f+ay*.5f,ay)-r;}}}
inline F sdp(const Prim&q,V w){V p=tmul(q.R,w-q.o)/q.s;F d;const F*a=q.p;switch(q.t){
 case SPH:d=len(p)-a[0];break;
 case ELL:{V r(a[0],a[1],a[2]);V u(p.x/r.x,p.y/r.y,p.z/r.z);F k0=len(u),k1=len(V(u.x/r.x,u.y/r.y,u.z/r.z));d=k1<1e-6f?-std::min(r.x,std::min(r.y,r.z)):k0*(k0-1)/k1;break;}
 case BOX:{V e(fabsf(p.x)-a[0]+a[3],fabsf(p.y)-a[1]+a[3],fabsf(p.z)-a[2]+a[3]);d=len(V(std::max(e.x,0.f),std::max(e.y,0.f),std::max(e.z,0.f)))+std::min(std::max(e.x,std::max(e.y,e.z)),0.f)-a[3];break;}
 case CYL:{F y=p.y,h=a[1];F r=mix(a[3],a[0],cl((y+h)/(2*h)));F ex=sqrtf(p.x*p.x+p.z*p.z)-r+a[2],ey=fabsf(y)-h+a[2];d=sqrtf(std::max(ex,0.f)*std::max(ex,0.f)+std::max(ey,0.f)*std::max(ey,0.f))+std::min(std::max(ex,ey),0.f)-a[2];break;}
 case CAP:{V pa=p-q.a,ba=q.b-q.a;F h=cl(dot(pa,ba)/dot(ba,ba));d=len(pa-ba*h)-mix(a[0],a[1],h);break;}
 case TOR:{F x=sqrtf(p.x*p.x+p.y*p.y)-a[0];d=sqrtf(x*x+p.z*p.z)-a[1];break;}
 case ARC:{F x=fabsf(p.x),y=-p.y;F s=sinf(a[2]),c=cosf(a[2]);if(c*x>s*y){F dx=x-s*a[0],dy=y-c*a[0];d=sqrtf(dx*dx+dy*dy+p.z*p.z)-a[1];}else{F r=sqrtf(x*x+y*y)-a[0];d=sqrtf(r*r+p.z*p.z)-a[1];}break;}
 case EXT:{F e=sd2((int)a[4],p.x,p.y,a[0])+a[2]; F z=p.z; if(a[5]!=0)z-=a[5]*p.y*p.y; F f=fabsf(z)-a[1]+a[2];d=std::min(std::max(e,f),0.f)+sqrtf(std::max(e,0.f)*std::max(e,0.f)+std::max(f,0.f)*std::max(f,0.f))-a[2];break;}
 default:{F th=atan2f(p.z,p.x);F r=a[0]*(1+a[3]*(.5f*sinf(3*th+a[4])+.35f*sinf(5*th+a[4]*2.3f)+.15f*sinf(9*th+a[4]*4)));F x=sqrtf(p.x*p.x+p.z*p.z),h=a[1];F rr=r-a[5]*cl((h-p.y)/(2*h));F ex=x-rr+a[2],ey=fabsf(p.y)-h+a[2];d=(sqrtf(std::max(ex,0.f)*std::max(ex,0.f)+std::max(ey,0.f)*std::max(ey,0.f))+std::min(std::max(ex,ey),0.f)-a[2])*.85f;}}
 d*=q.s; if(q.bump)d+=q.bump*vn(w*q.bf); return d;}
struct Cam{V o,t;F fov;int w,h;F sx=0,sy=0;};
struct Scene{std::vector<Group>g;std::vector<Mat>m;
 std::vector<M3>Rs{{V(1,0,0),V(0,1,0),V(0,0,1)}};std::vector<V>Ts{V(0)};std::vector<F>Ss{1};
 bool water=false;V sun=norm(V(-.55f,1.f,.75f));V sunc=V(2.0f,1.86f,1.68f);F sunr=.16f;V top=hex(0x4fa9ff),hor=hex(0xffe3ee);F envk=.80f;std::vector<int>isl;
 void push(){Rs.push_back(Rs.back());Ts.push_back(Ts.back());Ss.push_back(Ss.back());} void pop(){Rs.pop_back();Ts.pop_back();Ss.pop_back();}
 Scene&T(F x,F y,F z){Ts.back()=Ts.back()+mul(Rs.back(),V(x,y,z))*Ss.back();return*this;}
 Scene&S(F s){Ss.back()*=s;return*this;}
 Scene&RX(F d){d*=.0174533f;F c=cosf(d),s=sinf(d);Rs.back()=mm(Rs.back(),{V(1,0,0),V(0,c,s),V(0,-s,c)});return*this;}
 Scene&RY(F d){d*=.0174533f;F c=cosf(d),s=sinf(d);Rs.back()=mm(Rs.back(),{V(c,0,-s),V(0,1,0),V(s,0,c)});return*this;}
 Scene&RZ(F d){d*=.0174533f;F c=cosf(d),s=sinf(d);Rs.back()=mm(Rs.back(),{V(c,s,0),V(-s,c,0),V(0,0,1)});return*this;}
 void G(){g.push_back({});}
 Prim&add(int t,const Mat&mt,F br){Prim q;q.t=t;m.push_back(mt);q.m=m.size()-1;q.R=Rs.back();q.o=Ts.back();q.s=Ss.back();q.br=br*q.s;g.back().p.push_back(q);return g.back().p.back();}
 Prim&sph(F r,const Mat&a){auto&q=add(SPH,a,r);q.p[0]=r;return q;}
 Prim&ell(F x,F y,F z,const Mat&a){auto&q=add(ELL,a,std::max(x,std::max(y,z)));q.p[0]=x;q.p[1]=y;q.p[2]=z;return q;}
 Prim&box(F x,F y,F z,F r,const Mat&a){auto&q=add(BOX,a,len(V(x,y,z)));q.p[0]=x;q.p[1]=y;q.p[2]=z;q.p[3]=r;return q;}
 Prim&cyl(F r,F h,F rd,const Mat&a,F rb=-1){if(rb<0)rb=r;auto&q=add(CYL,a,sqrtf(std::max(r,rb)*std::max(r,rb)+h*h));q.p[0]=r;q.p[1]=h;q.p[2]=rd;q.p[3]=rb;return q;}
 Prim&cap(V a_,V b_,F r1,F r2,const Mat&a){auto&q=add(CAP,a,std::max(len(a_)+r1,len(b_)+r2));q.a=a_;q.b=b_;q.p[0]=r1;q.p[1]=r2;return q;}
 Prim&tor(F R,F r,const Mat&a){auto&q=add(TOR,a,R+r);q.p[0]=R;q.p[1]=r;return q;}
 Prim&arc(F R,F r,F half,const Mat&a){auto&q=add(ARC,a,R+r);q.p[0]=R;q.p[1]=r;q.p[2]=half*.0174533f;return q;}
 Prim&ext(int sh,F r,F h,F rd,const Mat&a,F bend=0){auto&q=add(EXT,a,sqrtf(r*r*2.2f+h*h)+fabsf(bend)*r*r);q.p[0]=r;q.p[1]=h;q.p[2]=rd;q.p[4]=sh;q.p[5]=bend;return q;}
 Prim&isle(F r,F h,F rd,F wob,F ph,F taper,const Mat&a){auto&q=add(ISL,a,sqrtf(r*r*1.5f+h*h));q.p[0]=r;q.p[1]=h;q.p[2]=rd;q.p[3]=wob;q.p[4]=ph;q.p[5]=taper;return q;}
 void done(){std::vector<Group>k;for(auto&x:g)if(x.p.size())k.push_back(x);g=k;for(auto&x:g){x.glass=m[x.p[0].m].kind==5;V lo(1e9f),hi(-1e9f);for(auto&q:x.p)if(q.op==ADD){lo=V(std::min(lo.x,q.o.x-q.br),std::min(lo.y,q.o.y-q.br),std::min(lo.z,q.o.z-q.br));hi=V(std::max(hi.x,q.o.x+q.br),std::max(hi.y,q.o.y+q.br),std::max(hi.z,q.o.z+q.br));}x.c=(lo+hi)*.5f;x.r=0;for(auto&q:x.p)if(q.op==ADD)x.r=std::max(x.r,len(q.o-x.c)+q.br+q.k*.3f+q.bump);}}
 F gd(const Group&x,V p)const{F d=1e9f,h;for(auto&q:x.p){if(q.op==PAINT)continue;F e=sdp(q,p);if(q.op==SUB){if(q.k>0){d=-smin(-d,e,q.k,h);}else d=std::max(d,-e);}else d=smin(d,e,q.k,h);}return d;}
 V sky(V d,bool cam)const{F y=d.y;V c=cam?(y<.11f?mix(hor,hex(0xbfe6ff),sst(0,.11f,y)):mix(hex(0xbfe6ff),top,sst(.11f,.36f,y)))*1.16f:mix(hor,top,powf(cl(y*1.15f+.02f),.62f));if(y<0)c=mix(hor,hex(0xbfd9ff),cl(-y*2));if(cam)return c;c=c*envk*.92f;
  // 柔光箱：给亮面一个干净的高光
  auto sb=[&](V n,F sz,V e){F k=dot(d,n);return e*sst(1-sz,1-sz*.72f,k);};
  c=c+sb(norm(V(-.7f,.75f,.55f)),.10f,V(6.5f))+sb(norm(V(.95f,.35f,.35f)),.07f,V(2.2f,2.4f,3.f))+sb(norm(V(.1f,.3f,-1.f)),.16f,V(1.6f,1.7f,2.1f));return c;}
 bool hit(V o,V d,F tm,Hit&h,bool any=false,int skip=-1)const{static thread_local std::vector<std::pair<F,int>>ls;ls.clear();F tw=1e9f;if(water&&d.y<-1e-5f&&o.y>0){tw=-o.y/d.y;if(tw>tm)tw=1e9f;}F lim=std::min(tm,tw);
  F far=0;for(int i=0;i<(int)g.size();i++){if(i==skip||(any&&g[i].glass))continue;V c=g[i].c-o;F b=dot(c,d),q=dot(c,c)-b*b,r=g[i].r;if(q>r*r)continue;F s=sqrtf(r*r-q);if(b+s<0||b-s>lim)continue;ls.push_back({std::max(b-s,0.f),i});far=std::max(far,b+s);}
  if(!ls.empty()){std::sort(ls.begin(),ls.end());F t=ls[0].first;far=std::min(far,lim);for(int i=0;i<170&&t<far;i++){V p=o+d*t;F dm=1e9f;int bi=-1;for(auto&e:ls){if(e.first>t){if(e.first-t+2e-3f<dm){dm=e.first-t+2e-3f;bi=-1;}break;}const Group&x=g[e.second];F bs=len(p-x.c)-x.r;if(bs>dm)continue;F q;if(bs>.3f)q=bs+.02f;else{q=gd(x,p);}if(q<dm){dm=q;bi=e.second;}}
    if(bi>=0&&dm<.0006f+t*.00004f){h.t=t;h.g=bi;h.p=p;h.water=false;if(any)return true;const Group&x=g[bi];F e=.0012f;V k1(1,-1,-1),k2(-1,-1,1),k3(-1,1,-1),k4(1,1,1);h.n=norm(k1*gd(x,p+k1*e)+k2*gd(x,p+k2*e)+k3*gd(x,p+k3*e)+k4*gd(x,p+k4*e));return true;}
    t+=std::max(dm*.93f,.0004f);}}
  if(tw<1e8f){h.t=tw;h.p=o+d*tw;h.n=V(0,1,0);h.g=-1;h.water=true;return true;}return false;}
 Mat mat(const Hit&h)const{const Group&x=g[h.g];F d=1e9f,hh;Mat r;for(auto&q:x.p){if(q.op==SUB)continue;F e=sdp(q,h.p);Mat c=m[q.m];if(c.g0!=c.g1&&c.kind!=5){F y=(tmul(q.R,h.p-q.o)/q.s).y;c.c=mix(c.c2,c.c,sst(c.g0,c.g1,y));}
   if(q.op==PAINT){F a=q.soft>0?sst(q.soft,-q.soft,e):(e<0?1:0);if(a>0){if(a>.5f){F k=c.kind;Mat o=r;V cc=mix(o.c,c.c,a);r=c;r.c=cc;(void)k;}else r.c=mix(r.c,c.c,a);}continue;}
   F nd=smin(d,e,q.k,hh);if(d>1e8f)r=c;else{V cc=mix(c.c,r.c,hh);Mat b=hh>.5f?r:c;b.c=cc;r=b;}d=nd;}return r;}
};
struct Rng{unsigned long long s;Rng(unsigned long long a):s(a*0x9E3779B97F4A7C15ull+0x123456789ull){for(int i=0;i<3;i++)u();}F u(){s^=s<<13;s^=s>>7;s^=s<<17;return (s>>40)/16777216.f;}};
inline void onb(V n,V&a,V&b){a=fabsf(n.x)>.8f?norm(cross(n,V(0,1,0))):norm(cross(n,V(1,0,0)));b=cross(n,a);}
inline V cosd(V n,Rng&r){F a=6.2831853f*r.u(),u=r.u(),s=sqrtf(u);V t,b;onb(n,t,b);return norm(t*(cosf(a)*s)+b*(sinf(a)*s)+n*sqrtf(1-u));}
inline V cone(V n,F rad,Rng&r){F a=6.2831853f*r.u(),s=rad*sqrtf(r.u());V t,b;onb(n,t,b);return norm(n+t*(cosf(a)*s)+b*(sinf(a)*s));}
struct Px{V c,al,n;F a,z,v;};
inline V trace(const Scene&s,V o,V d,Rng&r,Px*aux){V L(0),T(1);bool cam=true;int skip=-1;for(int b=0;b<8;b++){Hit h;if(!s.hit(o,d,200,h,false,skip)){if(cam&&aux){aux->a=0;return V(0);}L=L+T*s.sky(d,cam);break;}
  if(cam&&aux){aux->a=h.water?1-sst(24,62,h.t):1;aux->z=h.t;}
  V n=h.n;Mat m;F f0=.04f;
  if(h.water){V p=h.p;F w1=vn(V(p.x*1.1f,0,p.z*2.6f)),di=1e9f;for(int i:s.isl){const Group&x=s.g[i];F bs=len(V(p.x-x.c.x,0,p.z-x.c.z))-x.r;if(bs<di)di=std::min(di,bs>3.f?bs+.3f:s.gd(x,V(p.x,.0f,p.z)));}
   F e=.05f;auto H=[&](F x,F z){return vn(V(x*1.5f,3,z*3.6f))*.030f+vn(V(x*4.f,7,z*8.f))*.008f;};F h0=H(p.x,p.z);n=norm(V(-(H(p.x+e,p.z)-h0)/e,1,-(H(p.x,p.z+e)-h0)/e));
   m=M(0,.06f);F far=sst(4,26,h.t-14);m.c=mix(mix(hex(0x35d6ee),hex(0x0f74ee),sst(.0f,1.7f,di+w1*.15f)),hex(0x2b8cf5),far*.5f);F wv=vn(V(p.x*2.2f,1,p.z*2.2f))*.05f;F foam=sst(.075f,.03f,di+wv)+.75f*sst(.035f,.012f,fabsf(di-.24f+wv*1.4f))*(vn(V(p.x*1.7f,9,p.z*1.7f))>-.25f);m.c=mix(m.c,V(.95f),cl(foam));if(foam>.4f)m.rough=.6f;f0=.07f;
  }else{m=s.mat(h);if(m.kind==1){F k=vn(h.p*9)*.5f+vn(h.p*26)*.5f;m.c=m.c*(1+.16f*k);V q=h.p*34;n=norm(n+V(vn(q),vn(q+V(9)),vn(q+V(21)))*.16f);}if(m.kind==2){F k=vn(V(h.p.x*30,h.p.y*3,h.p.z*3));m.c=m.c*(1+.1f*k);}}
  if(!h.water&&m.kind==5){if(dot(n,d)>0)n=n*-1;F nv=cl(-dot(n,d),.001f);F ed=powf(1-nv,2.4f);if(skip!=h.g){L=L+T*(V(.42f,.50f,.62f)*ed*m.rim*1.3f);F fr=.05f+.8f*powf(1-nv,5),u=r.u();
    if(u<fr+.10f){V rf=norm(d-n*(2*dot(d,n)));rf=norm(rf+V(r.u()-.5f,r.u()-.5f,r.u()-.5f)*(m.rough*.6f));T=T*(fr/(fr+.10f));if(cam&&aux){aux->al=m.c;aux->n=n;}d=rf;o=h.p+h.n*.004f;skip=-1;cam=false;continue;}
    if(r.u()<m.thru*(1-ed*.55f)){skip=h.g;if(cam&&aux)aux->a=0;T=T*m.c2;d=norm(d+V(r.u()-.5f,r.u()-.5f,r.u()-.5f)*m.g0);o=h.p+d*.01f;continue;}}}
  if(!h.water&&m.thru>0&&m.kind!=5&&skip<0){F y=(tmul(s.g[h.g].p[0].R,h.p-s.g[h.g].p[0].o)/s.g[h.g].p[0].s).y;F nv0=fabsf(dot(n,d));F q=m.thru*sst(m.t1,m.t0,y)*nv0*nv0;if(r.u()<q){skip=h.g;if(cam&&aux){aux->a=0;}T=T*V(.93f,.97f,1.f);d=norm(d+V(r.u()-.5f,r.u()-.5f,r.u()-.5f)*.22f);o=h.p+d*.01f;continue;}}
  skip=-1;
  if(dot(n,d)>0)n=norm(n-d*(dot(n,d)*1.02f));
  if(cam&&aux){aux->al=m.c;aux->n=n;}cam=false;
  L=L+T*m.emit;F nv=cl(-dot(n,d),.001f);
  if(m.rim>0&&!h.water)m.c=mix(m.c,V(powf(m.c.x,.6f),powf(m.c.y,.6f),powf(m.c.z,.6f)),m.rim*powf(1-nv,2.2f));
  F fr=(f0+(1-f0)*powf(1-nv,5))*m.coat;if(h.water)fr=std::min(fr,.24f); V po=h.p+h.n*.003f;
  F ps=m.metal>0?1.f:cl(fr*1.0f+.06f*m.coat,0,.9f);
  if(r.u()<ps){V w=m.metal>0?mix(m.c,V(1),powf(1-nv,5)*.7f):V(fr/ps);F a=m.rough*m.rough,u=r.u(),ph=6.2831853f*r.u();F ct=sqrtf((1-u)/(1+(a*a-1)*u)),st=sqrtf(1-ct*ct);V t,bb;onb(n,t,bb);V hn=norm(t*(cosf(ph)*st)+bb*(sinf(ph)*st)+n*ct);V nd=norm(d-hn*(2*dot(d,hn)));if(dot(nd,h.n)<0)nd=norm(nd-h.n*(dot(nd,h.n)*2));T=T*w;d=nd;o=po;
    // 太阳在镜面里的光斑由柔光箱代替
  }else{T=T*m.c*((m.metal>0?0:1-fr)/(1-ps));V l=cone(s.sun,s.sunr,r);F nl=dot(n,l);F wr=(nl+.18f)/1.18f;if(wr>0){Hit q;if(nl<.02f||!s.hit(po,l,60,q,true)||q.water)L=L+T*s.sunc*wr*(nl<.02f?.55f:1.f)*.62f;}d=cosd(n,r);o=po;}
  F mx=std::max(T.x,std::max(T.y,T.z));if(b>1){if(r.u()>mx)break;T=T/std::min(1.f,std::max(mx,.05f));}}
 F q=std::max(L.x,std::max(L.y,L.z));if(q>12)L=L*(12/q);return L;}
static F sat=1.08f;
inline F tone(F x){x*=.98f;const F a=.62f;return x<a?x:a+(1-a)*(1-expf(-(x-a)/(1-a)*.86f));}
inline void render(Scene&s,Cam c,int spp,const char*out){s.done();int W=c.w,H=c.h;std::vector<Px>px(W*H);V f=norm(c.t-c.o),rt=norm(cross(f,V(0,1,0))),up=cross(rt,f);F k=tanf(c.fov*.00872665f);std::atomic<int>row{0};int nt=std::thread::hardware_concurrency();std::vector<std::thread>th;
 for(int q=0;q<nt;q++)th.emplace_back([&]{for(int y;(y=row++)<H;)for(int x=0;x<W;x++){Rng r(y*(unsigned long long)W+x+1);V sum(0),al(0),nn(0);F a=0,z=0,l2=0,l1=0;int n=0;int cap=spp;for(int i=0;i<cap;i++){F u=(x+r.u())/W*2-1+c.sx,v=1-(y+r.u())/H*2+c.sy;V d=norm(f+rt*(u*k*W/H)+up*(v*k));Px p{};V L=trace(s,c.o,d,r,&p);sum=sum+L*p.a;{F q=(L.x+L.y+L.z)/3;l1+=q;l2+=q*q;}al=al+p.al;nn=nn+p.n;a+=p.a;z+=p.z;n++;if(i==7&&a==0){bool e=true;if(e)break;}}Px&o=px[y*W+x];o.c=a>0?sum/a:V(0);o.al=a>0?al/a:V(0);o.n=nn/n;o.a=a/n;{F w=std::max(a,1.f);F mn=l1/w;o.v=std::max(0.f,l2/w-mn*mn)/w;}o.z=a>0?z/a:0;}});
 for(auto&t:th)t.join();
 // 按法线、底色、深度和本像素噪声大小引导的去噪
 auto par=[&](std::function<void(int)>fn){std::atomic<int>r2{0};std::vector<std::thread>t2;for(int q=0;q<nt;q++)t2.emplace_back([&]{for(int y;(y=r2++)<H;)fn(y);});for(auto&t:t2)t.join();};
 {std::vector<F>vv(W*H);par([&](int y){for(int x=0;x<W;x++){F a=0,w=0;for(int j=-2;j<=2;j++)for(int i=-2;i<=2;i++){int X=x+i,Y=y+j;if(X<0||Y<0||X>=W||Y>=H||px[Y*W+X].a<=0)continue;a+=px[Y*W+X].v;w++;}vv[y*W+x]=w?a/w:0;}});for(int i=0;i<W*H;i++)px[i].v=vv[i];}
 for(int it=0;it<5;it++){std::vector<V>nc(W*H);std::vector<F>nv(W*H);int st=1<<it;par([&](int y){for(int x=0;x<W;x++){Px&p=px[y*W+x];if(p.a<=0){nc[y*W+x]=p.c;continue;}V sm(0);F ws=0,vs=0;F lp=(p.c.x+p.c.y+p.c.z)/3;for(int j=-2;j<=2;j++)for(int i=-2;i<=2;i++){int X=x+i*st,Y=y+j*st;if(X<0||Y<0||X>=W||Y>=H)continue;Px&q2=px[Y*W+X];if(q2.a<=0)continue;V da=p.al-q2.al,dn=p.n-q2.n;F lq=(q2.c.x+q2.c.y+q2.c.z)/3;
   F w=expf(-(i*i+j*j)*.25f-dot(da,da)*700-dot(dn,dn)*(s.water?60:45)-(lp-lq)*(lp-lq)/(5.f*(p.v+q2.v)+2e-5f)-fabsf(p.z-q2.z)*2/st);sm=sm+q2.c*w;ws+=w;vs+=q2.v*w*w;}nc[y*W+x]=sm/ws;nv[y*W+x]=vs/(ws*ws);}});for(int i=0;i<W*H;i++){px[i].c=nc[i];px[i].v=nv[i];}}
 FILE*fo=fopen(out,"wb");int hd[2]={W,H};fwrite(hd,4,2,fo);std::vector<unsigned char>b(W*H*4);for(int i=0;i<W*H;i++){{V&c=px[i].c;F y=dot(c,V(.3f,.55f,.15f));c=V(y)+(c-V(y))*sat;c=V(std::max(c.x,0.f),std::max(c.y,0.f),std::max(c.z,0.f));}auto g=[](F x){x=tone(x);x=x<=.0031308f?12.92f*x:1.055f*powf(x,1/2.4f)-.055f;return (unsigned char)(cl(x)*255+.5f);};b[i*4]=g(px[i].c.x);b[i*4+1]=g(px[i].c.y);b[i*4+2]=g(px[i].c.z);b[i*4+3]=(unsigned char)(cl(px[i].a)*255+.5f);}fwrite(b.data(),1,b.size(),fo);fclose(fo);}
