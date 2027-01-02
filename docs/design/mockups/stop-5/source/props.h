#pragma once
#include "cloud.h"
#define P s.push()
#define O s.pop()
const unsigned BL=0x2f7bff,SKY=0x5cc8ff,OR=0xff9426,YE=0xffc531,PK=0xff6aa8,PU=0x8a5cff,GR=0x45cf78,WH=0xf2f6ff,NV=0x22336e,RD=0xff5a4d;
inline Mat gold(){Mat m=M(0xffc93f,.30f);m.metal=1;m.emit=V(.20f,.095f,.0f);return m;}
inline void trophy(Scene&s){Mat g=gold();
 s.G();P;s.T(0,.08f,0);s.cyl(.46f,.08f,.04f,M(NV,.3f));O;P;s.T(0,.22f,0);s.cyl(.36f,.08f,.04f,M(0x3554c9,.3f));O;
 s.G();P;s.T(0,.48f,0);s.cyl(.09f,.22f,.03f,g,.2f);O;P;s.T(0,.68f,0);s.sph(.13f,g).K(.05f);O;
 s.G();P;s.T(0,1.18f,0);s.cyl(.56f,.42f,.06f,g,.20f);O;P;s.T(0,.86f,0);s.sph(.30f,g).K(.16f);O;P;s.T(0,1.66f,0);s.cyl(.47f,.30f,.05f,g).sub(.05f);O;P;s.T(0,1.60f,0);s.RX(90);s.tor(.53f,.055f,g).K(.03f);O;
 for(int i=-1;i<=1;i+=2){s.G();P;s.T(i*.60f,1.25f,0);s.tor(.24f,.06f,g);O;}
 s.G();P;s.T(0,1.18f,.46f);s.RX(-8);s.ext(STAR,.24f,.06f,.03f,M(0xfff6dd,.25f));O;}
inline void calendar(Scene&s){s.G();P;s.T(0,.82f,0);s.box(.78f,.74f,.17f,.15f,M(WH,.3f));P;s.T(0,.60f,0);s.box(1.f,.30f,.4f,.01f,M(RD,.28f)).paint();O;O;
 for(int i=-1;i<=1;i+=2){s.G();P;s.T(i*.38f,1.54f,0);s.cap(V(0,-.15f,0),V(0,.13f,0),.065f,.065f,M(0x3554c9,.25f));O;}
 for(int r=0;r<2;r++)for(int c=0;c<3;c++){s.G();P;s.T(-.40f+c*.40f,.80f-r*.38f,.17f);bool k=r==1&&c==1;s.box(.125f,.115f,.05f,.045f,M(k?BL:0xbfd2f5,.3f));O;}}
inline void ticket(Scene&s,unsigned a=BL){s.G();P;s.T(0,.8f,0);s.RZ(-14);s.box(.92f,.52f,.10f,.09f,MG(SKY,a,-.5f,.5f,.28f));for(int i=-1;i<=1;i+=2){P;s.T(i*.94f,0,0);s.RX(90);s.cyl(.17f,.4f,.01f,M(a)).sub(.02f);O;}
 s.G();s.cap(V(-.36f,.0f,.13f),V(-.10f,-.24f,.13f),.085f,.085f,M(WH,.3f));s.cap(V(-.10f,-.24f,.13f),V(.38f,.24f,.13f),.085f,.085f,M(WH,.3f)).K(.02f);O;}
inline void pawn(Scene&s,unsigned a,unsigned b){s.G();P;s.T(0,.44f,0);s.cyl(.20f,.42f,.12f,MG(b,a,-.4f,.4f,.3f),.44f);O;s.G();P;s.T(0,1.12f,0);s.sph(.30f,M(0xffd9b8,.35f));O;}
inline void team(Scene&s){P;s.T(-.42f,0,-.1f);s.S(1.04f);pawn(s,0x2f6bff,SKY);O;P;s.T(.46f,0,.14f);s.S(.94f);pawn(s,0xff7a1f,YE);O;}
inline void cube(Scene&s){s.G();P;s.T(0,.70f,0);s.box(.62f,.56f,.62f,.13f,MG(0x8fe3ff,BL,-.6f,.6f,.25f));P;s.box(.14f,.9f,.9f,.01f,M(0xfff1cf,.35f)).paint();O;O;s.G();P;s.T(0,1.30f,0);s.box(.70f,.13f,.70f,.09f,M(0x62b8ff,.25f));P;s.box(.14f,.9f,.9f,.01f,M(0xfff1cf,.35f)).paint();O;O;s.G();P;s.T(.02f,.68f,.64f);s.ext(STAR,.26f,.07f,.04f,M(YE,.25f));O;}
inline void ballot(Scene&s){s.G();P;s.T(0,.55f,0);s.box(.78f,.52f,.52f,.13f,MG(0xb18bff,0x6c3df5,-.5f,.5f,.28f));P;s.T(0,.52f,0);s.box(.46f,.12f,.09f,.02f,M(NV)).sub(.02f);O;O;s.G();P;s.T(0,1.26f,0);s.RZ(7);s.box(.38f,.44f,.045f,.04f,M(WH,.35f));O;P;s.T(0,1.34f,.04f);s.RZ(7);s.G();s.ext(HEART,.25f,.06f,.035f,M(RD,.28f));O;s.G();P;s.T(0,.55f,.53f);s.ext(STAR,.25f,.06f,.04f,M(YE,.25f));O;}
inline void flag(Scene&s,unsigned a=OR){s.G();P;s.T(0,.08f,0);s.ell(.52f,.13f,.52f,M(GR,.5f));O;s.G();s.cap(V(-.34f,.1f,0),V(-.34f,1.85f,0),.06f,.055f,M(WH,.3f));P;s.T(-.34f,1.92f,0);s.sph(.11f,gold());O;
 s.G();P;s.T(.22f,1.36f,0);s.box(.54f,.36f,.055f,.05f,MG(a,RD,-.4f,.4f,.3f)).noise(.0f,1);P;s.T(.60f,0,0);s.RZ(45);s.box(.25f,.25f,.3f,.02f,M(a)).sub(.03f);O;O;}
inline void gift(Scene&s,unsigned a=PK,unsigned b=YE){s.G();P;s.T(0,.50f,0);s.box(.62f,.46f,.62f,.11f,M(a,.28f));P;s.box(.13f,.9f,.9f,.01f,M(b,.28f)).paint();O;P;s.box(.9f,.9f,.13f,.01f,M(b,.28f)).paint();O;O;s.G();P;s.T(0,1.02f,0);s.box(.72f,.15f,.72f,.09f,M(0xff86ba,.25f));P;s.box(.13f,.9f,.9f,.01f,M(b,.28f)).paint();O;P;s.box(.9f,.9f,.13f,.01f,M(b,.28f)).paint();O;O;
 for(int i=-1;i<=1;i+=2){s.G();P;s.T(i*.27f,1.40f,0);s.RZ(i*38);s.S(1);s.ell(.30f,.19f,.15f,M(b,.25f));P;s.ell(.17f,.09f,.4f,M(b)).sub(.03f);O;O;}s.G();P;s.T(0,1.30f,0);s.sph(.14f,M(0xffb014,.25f));O;}
inline void bubble(Scene&s,F w,F h,unsigned a,unsigned b,int sd){s.G();s.box(w,h,.20f,.19f,MG(a,b,-h,h,.24f));P;s.T(sd*w*.5f,-h-.02f,0);s.RZ(sd*-30);s.cap(V(0,.1f,0),V(0,-.13f,0),.14f,.03f,M(b,.24f)).K(.09f);O;}
inline void chat(Scene&s){P;s.T(.20f,1.16f,-.16f);bubble(s,.66f,.44f,SKY,BL,1);for(int i=-1;i<=1;i++){s.G();P;s.T(i*.27f,.02f,.20f);s.sph(.09f,M(WH,.3f));O;}O;P;s.T(-.30f,.56f,.28f);bubble(s,.52f,.34f,0xffd45e,OR,-1);s.G();s.T(0,.0f,.2f);s.ext(HEART,.19f,.06f,.04f,M(WH,.3f));O;}
inline void idcard(Scene&s){s.G();P;s.T(0,.86f,0);s.box(.66f,.86f,.10f,.09f,M(WH,.3f));P;s.T(0,.78f,0);s.box(.9f,.34f,.4f,.01f,M(BL,.3f)).paint();O;O;
 s.G();P;s.T(0,1.80f,0);s.tor(.15f,.045f,gold());O;s.G();s.cap(V(0,1.92f,0),V(-.30f,2.45f,-.05f),.06f,.06f,M(PU,.35f));s.cap(V(0,1.92f,0),V(.30f,2.45f,-.05f),.06f,.06f,M(PU,.35f));
 s.G();P;s.T(0,1.10f,.12f);s.cyl(.01f,.01f,.0f,M(SKY));s.RX(90);s.cyl(.34f,.04f,.03f,M(0xbfe2ff,.3f));O;s.G();P;s.T(0,1.18f,.20f);s.sph(.135f,M(0xffc79a,.35f));O;s.G();P;s.T(0,.92f,.18f);s.ell(.22f,.13f,.09f,M(OR,.3f));O;
 for(int i=0;i<2;i++){s.G();F w=i?.26f:.40f;s.cap(V(-w,.55f-i*.22f,.11f),V(w,.55f-i*.22f,.11f),.055f,.055f,M(i?0xc5d4f2:0x8fb4ff,.35f));}}
inline void lens(Scene&s){s.G();s.cap(V(.42f,.52f,0),V(.86f,.06f,0),.11f,.14f,MG(OR,0xff6b2c,0,1,.25f));s.G();P;s.T(0,1.04f,0);s.tor(.54f,.115f,M(0x2f5bff,.2f));O;s.G();P;s.T(0,1.04f,0);Mat g=M(0xbfeaff,.05f);g.thru=.75f;g.t0=3;g.t1=-3;g.t0=-9;g.t1=9;s.ell(.50f,.50f,.09f,g);O;s.G();P;s.T(0,1.04f,.05f);s.RZ(118);s.T(0,0,.06f);s.arc(.34f,.035f,26,M(0xffffff,.3f));O;}
inline void rocket(Scene&s){s.G();P;s.T(0,1.05f,0);s.ell(.40f,.86f,.40f,M(WH,.24f));P;s.T(0,-.95f,0);s.box(1,.28f,1,.02f,M(WH)).sub(.04f);O;P;s.T(0,.78f,0);s.box(1,.36f,1,.01f,M(RD,.24f)).paint();O;O;s.G();P;s.T(0,1.18f,.395f);s.RX(-8);s.tor(.16f,.05f,M(BL,.2f));s.ell(.15f,.15f,.045f,M(0x8fe3ff,.08f));O;
 for(int i=0;i<3;i++){s.G();P;s.RY(i*120+60);s.T(0,.48f,.40f);s.RX(18);s.ell(.07f,.34f,.20f,M(OR,.25f));O;}s.G();P;s.T(0,.34f,0);s.cyl(.26f,.09f,.04f,M(NV,.3f),.2f);O;
 Mat f=M(YE,.5f);f.emit=V(.9f,.35f,.03f);s.G();P;s.T(0,.04f,0);s.ell(.17f,.30f,.17f,f);O;}
inline void laptop(Scene&s){s.G();P;s.T(0,.07f,.1f);s.box(.85f,.07f,.56f,.06f,M(0xdfe8fb,.28f));P;s.T(0,.1f,-.06f);s.box(.68f,.06f,.30f,.01f,M(0x8ea4d8,.4f)).paint();O;O;s.G();P;s.T(0,.66f,-.52f);s.RX(-12);s.box(.85f,.56f,.06f,.055f,M(0xdfe8fb,.28f));Mat k=M(0x2450ea,.1f);k.emit=V(.0f,.04f,.22f);P;s.T(0,0,.1f);s.box(.74f,.45f,.09f,.01f,k).paint();O;for(int i=0;i<3;i++){F w[]={.34f,.5f,.24f};unsigned c[]={0xffd23f,0x8fe3ff,0xff8fc0};s.G();s.cap(V(-.56f,.22f-i*.2f,.075f),V(-.56f+w[i]*1.5f,.22f-i*.2f,.075f),.045f,.045f,M(c[i],.4f));}O;}
inline void envelope(Scene&s){s.G();P;s.T(0,.66f,0);s.box(.90f,.60f,.14f,.10f,MG(0xffd35a,OR,-.6f,.6f,.28f));O;for(int i=-1;i<=1;i+=2){s.G();s.cap(V(i*.82f,1.15f,.13f),V(0,.60f,.17f),.05f,.05f,M(0xfff0c9,.35f));}s.G();P;s.T(0,.66f,.17f);s.ext(HEART,.24f,.07f,.05f,M(RD,.22f));O;}
inline void camera(Scene&s){s.G();P;s.T(0,.62f,0);s.box(.84f,.52f,.28f,.16f,MG(0xa78bff,PU,-.5f,.5f,.28f));P;s.T(-.1f,.55f,0);s.box(.30f,.15f,.2f,.07f,M(PU,.28f)).K(.06f);O;O;s.G();P;s.T(0,.60f,.34f);s.RX(90);s.cyl(.36f,.12f,.05f,M(WH,.25f));O;s.G();P;s.T(0,.60f,.44f);s.ell(.25f,.25f,.10f,M(0x17266b,.06f));O;s.G();P;s.T(-.07f,.69f,.53f);s.sph(.045f,M(0xffffff));O;s.G();P;s.T(.58f,.92f,.27f);s.sph(.08f,M(YE,.25f));O;}
inline void horn(Scene&s){s.G();P;s.T(0,.9f,0);s.RZ(-68);s.cyl(.56f,.44f,.06f,MG(OR,0xff6b2c,-.5f,.5f,.25f),.17f);P;s.T(0,.5f,0);s.cyl(.46f,.30f,.04f,M(0xfff1cf,.4f)).sub(.03f);O;O;s.G();P;s.T(-.55f,.68f,0);s.RZ(-68);s.cyl(.22f,.17f,.06f,M(BL,.25f));O;s.G();s.cap(V(-.40f,.62f,0),V(-.28f,.16f,0),.10f,.09f,M(0x3554c9,.3f));}
// 场景零件
inline void tree(Scene&s,F h=1,unsigned a=0x58d06b){s.G();P;s.T(0,.35f*h,0);s.cyl(.09f,.38f*h,.03f,M(0xb9733c,.6f),.13f);O;s.G();Mat l=MG(a,0x2aa55c,-.5f,.5f,.6f);l.kind=1;P;s.T(0,.98f*h,0);s.sph(.46f,l).noise(.035f,5);O;P;s.T(.28f,.80f*h,.10f);s.sph(.31f,l).K(.08f).noise(.035f,5);O;P;s.T(-.28f,.83f*h,.05f);s.sph(.29f,l).K(.08f).noise(.035f,5);O;}
inline void bush(Scene&s,F r=.3f,unsigned a=0x3fc069){s.G();Mat l=MG(a,0x1f9a55,-.3f,.3f,.6f);l.kind=1;P;s.T(0,r*.6f,0);s.sph(r,l).noise(.03f,7);O;P;s.T(r*.8f,r*.4f,.06f);s.sph(r*.7f,l).K(.06f).noise(.03f,7);O;}
inline void flower(Scene&s,unsigned a,F k=1){P;s.S(k);s.G();for(int i=0;i<5;i++){P;s.RY(i*72);s.T(.095f,.12f,0);s.ell(.085f,.035f,.07f,M(a,.45f));O;}P;s.T(0,.14f,0);s.sph(.055f,M(a==YE?0xff8a2a:YE,.4f));O;O;}
inline void island(Scene&s,F r,F ph,F h=.34f){Mat sand=MG(0xffe7c2,0xf0c796,-.3f,.3f,.7f);sand.coat=.2f;s.G();P;s.T(0,-.05f,0);s.isle(r*1.09f,.22f,.14f,.10f,ph,.0f,sand);O;int id=s.g.size()-1;s.isl.push_back(id);s.G();Mat gr=MG(0x7be06a,0x3db85c,-.25f,.22f,.75f);gr.kind=1;gr.coat=.15f;gr.rim=.5f;P;s.T(0,h-.08f,0);s.isle(r,.20f,.16f,.13f,ph,.10f,gr);O;}
inline void bridge(Scene&s,V a,V b,F up){int n=(int)(len(b-a)/.30f);V d=norm(b-a),sd=norm(cross(d,V(0,1,0)));F yaw=atan2f(d.x,d.z)*57.2958f;auto at=[&](F t){V q=mix(a,b,t);q.y+=up*4*t*(1-t);return q;};Mat w=M(0xe79a55,.55f),w2=M(0xd9853f,.55f);w.kind=w2.kind=2;
 for(int i=0;i<=n;i++){F t=(F)i/n;V q=at(t),e=at(t+.01f)-at(t-.01f);P;s.T(q.x,q.y,q.z);s.RY(yaw);s.RX(-atan2f(e.y,sqrtf(e.x*e.x+e.z*e.z))*57.3f);s.G();s.box(.46f,.05f,.125f,.03f,i%2?w:w2);O;}
 for(int k=-1;k<=1;k+=2){int m=6;s.G();for(int i=0;i<m;i++){V p=at((F)i/m)+sd*(k*.43f)+V(0,.42f,0),q=at((i+1.f)/m)+sd*(k*.43f)+V(0,.42f,0);s.cap(p,q,.045f,.045f,M(0xfff4e4,.4f));}for(int i=0;i<=m;i+=1){V p=at((F)i/m)+sd*(k*.43f);s.G();s.cap(p,p+V(0,.42f,0),.04f,.04f,M(0xfff4e4,.4f));}}}
