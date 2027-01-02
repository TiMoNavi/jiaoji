#pragma once
#include "rt.h"
// 首页磨砂小云朵（frost-cloud.tsx）的立体版：同样的五团、同样的两只胶囊眼睛。
struct Look{F x=0,y=0;int wink=0;bool happy=false;F tilt=0;F thru=.5f;V hand=V(0);};
inline Mat frost(F thru){Mat m=MG(0xe9f1fd,0x6fb4ff,-1.25f,.35f,.26f);m.coat=.8f;m.rim=.55f;m.thru=thru;m.t0=-1.35f;m.t1=-.1f;m.emit=V(.0f,.02f,.06f);return m;}
inline void cloud(Scene&s,Look k=Look()){
 s.push();s.T(0,1.2f,0);s.RZ(k.tilt);s.RY(k.x*16);s.RX(-k.y*10);s.T(0,-1.2f,0);
 Mat f=frost(k.thru);s.G();int gi=s.g.size()-1;
 struct P{F x,y,z,r;}ps[]={{115,93,0,43},{163,111,-5,39},{156,155,3,31},{107,155,8,35},{72,126,1,34},{122,128,12,40},{125,120,-22,36}};
 for(auto&p:ps){s.push();s.T((p.x-120)/50,(190-p.y)/50,p.z/50);Mat q=f;F y0=(190-p.y)/50;q.g0=.25f-y0;q.g1=1.75f-y0;if(&p==ps){q.t0=.05f-y0;q.t1=1.25f-y0;f.t0=q.t0;f.t1=q.t1;}q.t0=f.t0;q.t1=f.t1;s.sph(p.r/50,q).K(.24f);s.pop();}
 if(len(k.hand)>0){s.push();s.T(k.hand.x,k.hand.y,k.hand.z);Mat q=f;q.g0=.25f-k.hand.y;q.g1=1.75f-k.hand.y;s.sph(.27f,q).K(.30f);s.pop();}
 auto surf=[&](F x,F y){V o=mul(s.Rs.back(),V(x,y,3))*s.Ss.back()+s.Ts.back(),d=mul(s.Rs.back(),V(0,0,-1));F t=0;for(int i=0;i<200;i++){F e=s.gd(s.g[gi],o+d*t);if(e<.0006f)break;t+=e*.9f;}return 3-t/s.Ss.back();};
 Mat ey=MG(0x2b55f5,0x1526a8,-.25f,.28f,.14f),wh=M(0xffffff,.3f);ey.rim=0;
 for(int i=0;i<2;i++){F x=(i?.33f:-.29f)+k.x*.22f,y=1.37f+k.y*.13f;F z=surf(x,y);F zx=surf(x+.05f,y)-surf(x-.05f,y),zy=surf(x,y+.05f)-surf(x,y-.05f);
  s.push();s.T(x,y,z);s.RY(-atanf(zx*10)*57.3f*.8f);s.RX(atanf(zy*10)*57.3f*.7f);
  bool arcs=k.happy||(k.wink&&i==1);
  if(arcs){s.G();s.push();s.T(0,-.06f,.0f);s.RZ(180);s.arc(.17f,.062f,72,ey);s.pop();}
  else{ // 眼睛像嵌在磨砂里的深色胶囊
   s.G();s.cap(V(0,-.145f,-.05f),V(0,.145f,-.05f),.172f,.172f,ey);
   s.G();s.push();s.T(-.03f,.15f,.108f);s.sph(.048f,wh);s.pop();s.push();s.T(.04f,-.14f,.11f);s.sph(.022f,wh);s.pop();}
  s.pop();}
 s.pop();}
