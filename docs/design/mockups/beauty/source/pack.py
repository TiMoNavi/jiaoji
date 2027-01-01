from PIL import Image; import glob,os
for f in glob.glob('out/*.png'):
    i=Image.open(f).convert('RGBA'); i=i.crop(i.getbbox()); n=os.path.basename(f)[:-4]; m=1600 if n.startswith('world') else 760 if n.startswith('scene') else 480 if n.startswith('pose') else 320 if n.startswith('isle') else 200; i.thumbnail((m,m)); i.save(f'page/art/{n}.webp',quality=86,method=5)
for f in glob.glob('old/*.png'):
    i=Image.open(f).convert('RGBA'); n=os.path.basename(f)[:-4]
    if n=='me': i.thumbnail((160,160)); i.save('page/art/me.webp',quality=86)
    else: i.convert('RGB').resize((780,int(i.height*780/i.width)) if n.endswith('m') else (1440,int(i.height*1440/i.width))).save(f'page/art/old-{n}.webp',quality=80)
