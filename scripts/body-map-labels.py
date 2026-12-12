# Builds the My Body map assets from the owner's anatomy diagram (1536x1024,
# female then male, front/side/back, each muscle group in its own colour):
#   python3 scripts/body-map-labels.py <diagram.png> <debug-dir> public/workout/body
# Writes body-map.webp (the picture) and body-map-labels.png (grey/16 = group
# index in MUSCLE_GROUPS order, 12 = skin, 0 = background). Colours and the
# y lines below are tuned to that one diagram: re-check debug.png after any change.
import numpy as np, sys, json
from PIL import Image, ImageFilter
SRC=sys.argv[1]; OUT=sys.argv[2]
img=Image.open(SRC).convert('RGB')
a=np.asarray(img).astype(float)/255
r,g,b=a[...,0],a[...,1],a[...,2]
mx=a.max(2); mn=a.min(2); d=mx-mn
v=mx; s=np.where(mx>0,d/np.maximum(mx,1e-6),0)
h=np.zeros_like(mx); dd=np.maximum(d,1e-6)
h=np.where(mx==r,((g-b)/dd)%6,np.where(mx==g,(b-r)/dd+2,(r-g)/dd+4))*60
H,W=mx.shape
yy=np.repeat(np.arange(H)[:,None],W,1)
G=['shoulders','chest','back','biceps','triceps','forearms','abs','glutes','quads','hamstrings','calves']
gi={n:i+1 for i,n in enumerate(G)}; NEUTRAL=12
runs=[(36,298),(350,475),(508,759),(804,1079),(1110,1244),(1270,1530)]
kinds=['front','side','back','front','side','back']
lab=np.zeros((H,W),np.uint8)
col=(s>0.55)&(v>0.3)
def hue(lo,hi): return col&(h>=lo)&(h<hi) if lo<hi else col&((h>=lo)|(h<hi))
red=hue(345,14); orange=hue(14,40); yellow=hue(40,75); green=hue(75,160)
cyan=hue(160,197); blue=hue(197,252); purple=hue(252,300); pink=hue(300,345)
grey=(s<0.2)&(v>0.5)
for (x0,x1),k in zip(runs,kinds):
    m=np.zeros((H,W),bool); m[:,x0:x1]=True
    L=np.zeros((H,W),np.uint8)
    L[m&(v>0.16)]=NEUTRAL
    upper=yy<430; lower=~upper
    L[m&red]=gi['chest']
    L[m&yellow&(yy>240)]=gi['biceps']
    # From the front, the upper arm's orange is the outer biceps edge.
    L[m&orange&(yy>240)]=gi['biceps'] if k=='front' else gi['triceps']
    L[m&pink]=gi['forearms']
    L[m&cyan]=gi['abs']
    xx=np.repeat(np.arange(W)[None,:],H,0); cx=(x0+x1)/2
    near=np.abs(xx-cx)<0.3*(x1-x0) if k!='side' else True   # not the hands
    L[m&green&near&(yy>350)]=gi['glutes']
    purp2=(s>0.3)&(v>0.3)&(h>=252)&(h<300)
    L[m&cyan&lower]=gi['hamstrings'] if k=='back' else gi['quads']
    L[m&grey&(yy>600)&(yy<870)]=gi['calves']
    if k=='back':
        L[m&blue&upper&(yy>=130)]=gi['back']
        L[m&(blue|purple)&(yy>=430)&(yy<700)]=gi['hamstrings']
    elif k=='front':
        L[m&blue&upper&(yy>=170)]=gi['back']
        L[m&(blue|purple)&(yy>=430)&(yy<700)]=gi['quads']
    else:
        L[m&blue&upper&(yy>=170)]=gi['back']
        L[m&blue&(yy>=430)&(yy<700)]=gi['quads']
        L[m&purple&(yy>=430)&(yy<700)]=gi['hamstrings']
    L[m&purp2&(yy<330)&(yy>180)]=gi['shoulders']
    lab=np.where(m,L,lab)
# Dark fibre lines and creases inside a muscle: hand them the muscle
# around them. Skin (tan, mid saturation) and the head stay neutral.
skin=(h>=5)&(h<45)&(s>0.12)&(s<0.62)&(v>0.35)
unk=(lab==NEUTRAL)&~skin&(yy>175)&(yy<880)
lab[unk]=255
for _ in range(14):
    u=lab==255
    if not u.any(): break
    for dy,dx in ((1,0),(-1,0),(0,1),(0,-1)):
        n=np.roll(np.roll(lab,dy,0),dx,1)
        take=u&(n>0)&(n<NEUTRAL)
        lab[take]=n[take]; u=lab==255
lab[lab==255]=NEUTRAL
lab[yy>=900]=0
# smooth isolated noise inside the body
li=Image.fromarray(lab).filter(ImageFilter.ModeFilter(5))
lab2=np.asarray(li).copy()
lab2[lab==0]=0
pal=np.array([[0,0,0],[160,90,255],[255,40,40],[40,110,255],[255,230,0],[255,140,0],[255,80,200],[0,230,230],[0,200,60],[90,170,255],[150,60,200],[230,230,230],[90,70,60]],np.uint8)
Image.fromarray(pal[lab2]).save(OUT+'/debug.png')  # eyeball this
for i,n in enumerate(G): print(n,int((lab2==i+1).sum()))

# Calves: brown shading inside the grey shins, between knee and ankle.
lab2[(lab2==NEUTRAL)&(yy>660)&(yy<840)]=gi['calves']
Y0,Y1=30,905
out=sys.argv[3]
img.crop((0,Y0,W,Y1)).save(out+'/body-map.webp',quality=86,method=6)
Image.fromarray((lab2[Y0:Y1]*16).astype(np.uint8),'L').save(out+'/body-map-labels.png',optimize=True)
# Figure columns for VIEWS in src/components/workout/BodyMap.tsx:
print([{'view':k,'x':int(x0-8),'w':int(x1-x0+16)} for (x0,x1),k in zip(runs,kinds)])
