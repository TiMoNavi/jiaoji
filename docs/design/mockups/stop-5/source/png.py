import sys,struct;from PIL import Image
for a in sys.argv[1:]:
    b=open(a,'rb').read();w,h=struct.unpack('ii',b[:8]);Image.frombytes('RGBA',(w,h),b[8:]).save(a[:-4]+'.png')
