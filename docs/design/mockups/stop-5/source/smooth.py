import struct,os,numpy as np
from PIL import Image,ImageFilter
# 玻璃部分的透明度和颜色去颗粒，轮廓保持锐利
def box(a,r):
    k=2*r+1;p=np.pad(a,((r+1,r),(r+1,r))+((0,0),)*(a.ndim-2),mode='edge').cumsum(0).cumsum(1);return (p[k:,k:]-p[:-k,k:]-p[k:,:-k]+p[:-k,:-k])/k**2
for f in os.listdir('g'):
    if not f.endswith('.raw'):continue
    b=open('g/'+f,'rb').read();w,h=struct.unpack('ii',b[:8]);x=np.frombuffer(b[8:],np.uint8).reshape(h,w,4).astype(np.float64)/255
    a=x[...,3:];a0=np.asarray(Image.fromarray((a[...,0]*255).astype(np.uint8)).filter(ImageFilter.MedianFilter(5)),dtype=np.float64)[...,None]/255;g=((a0>.04)&(a0<.97)).astype(float);gi=(box(g,2)>.995)
    pm=np.concatenate([x[...,:3]*a,a],2)
    med=np.stack([np.asarray(Image.fromarray((pm[...,k]*255).astype(np.uint8)).filter(ImageFilter.MedianFilter(7)),dtype=np.float64)/255 for k in range(4)],2)
    df=np.abs(pm-med).max(2,keepdims=True);big=box((np.abs(med-box(med,3)).max(2,keepdims=True)<.05).astype(float),1)>.9
    pm=np.where((gi>0)&big&(df>.015),med,pm)
    for _ in range(3):
        m=box(pm,2);sd=np.sqrt(np.maximum(box(pm**2,2)-m**2,0)).max(2,keepdims=True);t=np.clip((.11-sd)/.05,0,1)*gi;pm=pm*(1-t)+m*t
    al=pm[...,3:];c=np.where(al>1e-3,pm[...,:3]/np.maximum(al,1e-3),0);Image.fromarray((np.clip(np.concatenate([c,al],2),0,1)*255+.5).astype(np.uint8),'RGBA').save('g/'+f[:-4]+'.png')
