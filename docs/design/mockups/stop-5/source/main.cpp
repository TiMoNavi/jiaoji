#include "props.h"
int main(int c,char**v){std::string n=v[1];int w=atoi(v[2]),spp=atoi(v[3]);Scene s;
 auto fl=[&](V q,unsigned a,F k=1){P;s.T(q.x,q.y,q.z);flower(s,a,k);O;};
 if(n.rfind("c-",0)==0){n=n.substr(2);Look k;if(n=="wink"){k.wink=1;k.tilt=-6;}if(n=="look"){k.x=-.6f;k.y=.35f;}if(n=="happy")k.happy=true;cloud(s,k);
  if(n=="find"){s.g.clear();s.m.clear();k.x=-.35f;k.hand=V(-.9f,.62f,1.0f);cloud(s,k);P;s.T(-1.45f,.1f,1.45f);s.RY(14);s.RZ(8);s.S(1.06f);lens(s);O;}
  if(n=="card"){P;s.T(1.15f,-.28f,1.05f);s.RY(-14);s.RZ(-9);s.S(.86f);idcard(s);O;}
  if(n=="win"){P;s.T(1.2f,.0f,1.0f);s.RY(-16);s.RZ(-8);s.S(.95f);trophy(s);O;}
  if(n=="mail"){P;s.T(1.0f,-.1f,1.15f);s.RY(-14);s.RZ(-8);s.S(.95f);envelope(s);O;}
  if(n=="team"){P;s.T(1.3f,.05f,.9f);s.RY(-10);s.S(.98f);team(s);O;}
  F ox=n=="find"?-.45f:(n=="hi"||n=="happy"||n=="wink"||n=="look")?0.f:.38f;render(s,{V(.5f+ox,2.0f,10.5f),V(ox,1.22f,0),ox==0?21.f:24.f,w,w},spp,v[4]);return 0;}
 if(n.rfind("p-",0)==0){n=n.substr(2);P;s.RY(-24);
  if(n=="trophy")trophy(s);if(n=="calendar")calendar(s);if(n=="ticket")ticket(s);if(n=="team")team(s);if(n=="cube")cube(s);if(n=="ballot")ballot(s);if(n=="flag")flag(s);if(n=="gift")gift(s);if(n=="chat")chat(s);if(n=="idcard")idcard(s);if(n=="lens")lens(s);if(n=="rocket")rocket(s);if(n=="laptop")laptop(s);if(n=="envelope")envelope(s);if(n=="camera")camera(s);if(n=="horn")horn(s);O;
  F cy=n=="idcard"?1.1f:n=="rocket"?.95f:n=="flag"?1.f:n=="laptop"?.6f:n=="envelope"||n=="camera"?.66f:.84f;F z=n=="idcard"?1.3f:n=="rocket"||n=="flag"?1.1f:1;render(s,{V(0,cy+2.3f*z,7.6f*z),V(0,cy,0),16,w,w},spp,v[4]);return 0;}
 // 比赛场景
 s.water=true;s.top=hex(0x3f9dff);s.hor=hex(0xffc9e0);s.sunc=V(1.72f,1.60f,1.42f);s.envk=.70f;sat=1.13f;
 P;s.T(.1f,0,2.3f);island(s,2.55f,.6f);
  P;s.T(.55f,.38f,-.15f);s.G();s.cyl(.72f,.36f,.06f,M(0x4b8dff,.3f));P;s.T(-1.02f,-.11f,.12f);s.G();s.cyl(.50f,.24f,.06f,M(0x7cc4ff,.3f));O;P;s.T(1.0f,-.16f,.14f);s.G();s.cyl(.50f,.19f,.06f,M(0xffa24d,.3f));O;P;s.T(0,.34f,0);s.RY(-12);s.S(.98f);trophy(s);O;P;s.T(1.0f,.02f,.14f);s.S(.52f);gift(s);O;O;
  P;s.T(-1.45f,.38f,.35f);s.S(.62f);pawn(s,0x2f6bff,SKY);s.T(.85f,0,.45f);s.S(.92f);pawn(s,0xff7a1f,YE);s.T(-.95f,0,.55f);s.S(.9f);pawn(s,0x12a67c,0x6fe6bd);O;
  P;s.T(-1.75f,.3f,-.95f);tree(s);O;P;s.T(1.95f,.3f,-.75f);s.S(.85f);tree(s,1,0x6fdc72);O;P;s.T(1.95f,.3f,.55f);bush(s,.26f);O;P;s.T(-2.1f,.3f,.15f);bush(s,.22f);O;
  fl(V(.1f,.44f,1.45f),0xffffff,1.3f);fl(V(.7f,.44f,1.7f),PK,1.2f);fl(V(1.35f,.44f,1.3f),YE,1.3f);fl(V(-.4f,.44f,1.85f),YE,1.1f);fl(V(-1.9f,.44f,.95f),PK,1.2f);fl(V(1.75f,.44f,1.05f),0xffffff,1.1f);O;
 P;s.T(-3.35f,0,-1.5f);island(s,1.75f,2.1f);P;s.T(-.1f,.36f,0);s.RY(22); // 签到门
  for(int i=-1;i<=1;i+=2){s.G();P;s.T(i*.82f,.72f,0);s.box(.15f,.76f,.15f,.07f,M(0x3f7dff,.28f));O;}s.G();P;s.T(0,1.58f,0);s.box(1.12f,.26f,.20f,.12f,MG(SKY,BL,-.25f,.25f,.25f));O;P;s.T(0,1.58f,.24f);s.G();s.cap(V(-.15f,0,0),V(-.03f,-.12f,0),.05f,.05f,M(WH));s.cap(V(-.03f,-.12f,0),V(.18f,.12f,0),.05f,.05f,M(WH));O;
  for(int i=0;i<5;i++){s.G();P;s.T(-.8f+i*.4f,1.96f,0);unsigned q[]={YE,PK,0xffffff,GR,OR};s.sph(.12f,M(q[i],.25f));O;}P;s.T(0,.02f,.62f);s.RY(8);s.S(.42f);ticket(s,OR);O;O;
  P;s.T(-1.15f,.3f,-.45f);s.S(.95f);tree(s,1.1f);O;P;s.T(1.2f,.3f,-.5f);bush(s,.26f);O;fl(V(-1.05f,.44f,.75f),0xffffff,1.1f);fl(V(1.05f,.44f,.7f),YE,1.1f);O;
 P;s.T(3.45f,0,-1.7f);island(s,1.85f,4.0f);P;s.T(-.45f,.38f,.35f);s.RY(-14);s.G();P;s.T(0,.30f,0);s.box(.98f,.07f,.60f,.05f,M(0xf0a561,.5f));O;for(int i=-1;i<=1;i+=2){s.G();P;s.T(i*.75f,.12f,0);s.box(.08f,.16f,.45f,.03f,M(0xd9853f,.5f));O;}P;s.T(0,.37f,-.02f);s.S(.78f);laptop(s);O;O;P;s.T(.85f,.55f,-.35f);s.RZ(-10);s.S(1.08f);rocket(s);O;P;s.T(-1.2f,.3f,-.7f);s.S(.95f);tree(s,1,0x6fdc72);O;P;s.T(1.4f,.3f,.45f);bush(s,.24f);O;fl(V(.5f,.44f,1.1f),PK,1.1f);fl(V(-1.3f,.44f,.65f),0xffffff,1.1f);O;
 P;s.T(-.55f,0,-7.2f);island(s,2.1f,1.2f);P;s.T(0,.36f,0);s.G();s.cyl(1.25f,.16f,.06f,M(0xffffff,.3f));s.G();P;s.T(0,1.05f,-.75f);s.box(1.15f,.95f,.12f,.1f,MG(PU,0x6c3df5,-1,1,.3f));O;P;s.T(0,1.15f,-.58f);s.G();s.ext(STAR,.55f,.1f,.06f,M(YE,.22f));O;P;s.T(.1f,.16f,.35f);s.S(.72f);gift(s,BL,YE);O;O;P;s.T(-1.6f,.3f,.1f);tree(s,1.15f);O;P;s.T(1.65f,.3f,.1f);tree(s,1,0x6fdc72);O;O;
 P;s.T(5.6f,0,-8.6f);island(s,1.5f,3.3f);P;s.T(-.1f,.36f,0);s.RY(-18);s.S(1.15f);camera(s);O;P;s.T(1.0f,.3f,-.4f);tree(s,1);O;O;
 bridge(s,V(-2.35f,.34f,-.35f),V(-1.35f,.34f,.55f),.38f);bridge(s,V(2.35f,.34f,-.55f),V(1.55f,.34f,.45f),.38f);bridge(s,V(-2.6f,.34f,-2.95f),V(-1.35f,.34f,-5.6f),.55f);
 auto cl3=[&](V q,F k){P;s.T(q.x,q.y,q.z);s.S(k);s.G();Mat w=MG(0xffffff,0xe3ecff,-.6f,.5f,.8f);w.coat=.1f;V b[]={V(0,0,0),V(1.1f,-.15f,.1f),V(-1.1f,-.2f,0),V(.45f,.55f,-.1f),V(-.5f,.4f,0)};F r[]={.85f,.62f,.58f,.62f,.5f};for(int i=0;i<5;i++){P;s.T(b[i].x,b[i].y,b[i].z);s.sph(r[i],w).K(.18f);O;}O;};
 cl3(V(-10.5f,5.4f,-22),1.35f);cl3(V(9.5f,6.6f,-24),1.6f);cl3(V(1.5f,8.0f,-30),1.1f);cl3(V(-3.5f,3.7f,-30),.9f);
 bool wide=n=="wide";Cam kk{V(.1f,5.4f,14.2f),V(.1f,1.45f,0),wide?24.f:35.f,w,(int)(w*(wide?.42f:.90f))};if(wide){kk.o=V(0,5.0f,17.5f);kk.t=V(0,1.5f,0);kk.sx=-.30f;}render(s,kk,spp,v[4]);}
