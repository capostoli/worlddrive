"""Bonita Beach Road. Plan dimensions in east/south metres, elevations above lot."""
from pathlib import Path
import json, math, random, sys
from math import sin,cos,atan2,pi,hypot
here=Path(__file__).resolve().parent
root=here.parents[3]
sys.path.insert(0,str(here.parents[1]))
import kit as k
ref=root/'scripts/out/blender/ref34135/beach-road'
work=root/'scripts/out/blender/work/beach-road'
out=root/'public/data/blender/bonita-springs/beach-road.glb'
read=lambda f:json.loads((ref/f).read_text(encoding='utf8'))
maps=[read(f'map{i}.json') for i in range(3)]
survey=read('survey.json')
plans={b['i']:list(zip(b['p'][::2],b['p'][1::2])) for m in maps for b in m['buildings']}
k.begin(34135)
def P(x,y,z=0): return (x+410,720-y,z)
def xy(x,y): return P(x,y)[:2]
def B(x,y,X,Y,z,h,c,m='paint',skip='b'):
    k.box(m,P(x,Y,z),P(X,y,h),c,skip=skip)
def rect(x,y,X,Y,z,m,c='ffffff',step=5):
    k.grid(m,P(x,Y,z),P(X,Y,z),P(X,y,z),P(x,y,z),c,step)
def solid(points,z,h,c,m='stucco'):
    if sum(a*d-b*f for (a,b),(f,d) in zip(points,points[1:]+points[:1]))>0: points=points[::-1]
    k.prism(m,[xy(*p) for p in points],z,h,c)
def plant(n,x,y,s=1,r=None,z=.04):
    k.inst(n,*xy(x,y),random.random()*6.28 if r is None else r,s,z)
def pipe(x,y,z,h,r,c,n=8):
    k.cylinder('metal',P(x,y,z),P(x,y,h),r,c,n)
def beam(a,b,w,h,c,m='paint'):
    k.beam(m,P(*a),P(*b),w,h,c)
white='faf6eb'
ink='393733'
bronze='5b493d'
tile='cc8265'
sand='f5ddb4'
trim='fff0d3'
def roof(x,y,X,Y,z,h,c=tile,m='tileroof',kind='hip',over=.15,f=trim):
    getattr(k,kind)(x+410,X+410,720-Y,720-y,z,h,m,c,over,f)
def flat(x,y,X,Y,z,c='d9d7cf',f=white):
    k.flat(x+410,X+410,720-Y,720-y,z,'flatroof',c,.09,f)
# Render the surveyed lettering into one cutout atlas from Blender font outlines.
import numpy as np
sheet=np.zeros((2048,1024,4),np.uint8)
cursor=0
def lettering(t,font,h,depth,c,at,right=(1,0,0),width=None):
    global cursor
    w=width
    px=min(108,1010/w,74/h)
    W,H=round(w*px),round(h*px)
    k.sign_text(t,font,H,0,c,width=W)
    glyph=k.S.pop('letters')
    points=np.array(glyph.p)[:,[0,2]]*[1,-1]+[W/2,H/2]
    col=bytes.fromhex(c.strip('#'))
    y0=cursor+4
    a=sheet[y0:y0+H,5:5+W]
    assert y0+H+4<=2048
    sheet[cursor:y0+H+4,:,:3]=list(col)
    for tri in points.reshape(-1,3,2):
        x,y=np.maximum(0,np.floor(tri.min(0)).astype(int))
        X,Y=np.minimum([W,H],np.ceil(tri.max(0)).astype(int))
        if x>=X or y>=Y:continue
        j,i=np.ogrid[y:Y,x:X]
        mask=True
        for l in range(3):
            u,v=tri[l-1]
            dx,dy=tri[l]-tri[l-1]
            mask=mask & ((i+.5-u)*dy >= (j+.5-v)*dx)
        a[y:Y,x:X,3][mask]=255
    cursor=y0+H+4
    r=k.V(right).normalized()*w/2
    up=k.V((0,0,h/2))
    p=k.V(at)
    k.decal('beach-lettering',[p-r-up,p+r-up,p+r+up,p-r+up],(5/1024,1-(y0+H)/2048,(W+5)/1024,1-y0/2048))

def label(t,x,y,z,w,h,c,font='arialbd',north=False,depth=0):
    font=Path('C:/Windows/Fonts')/(font+'.ttf')
    lettering(t,font if font.exists() else None,h,depth,c,P(x,y,z),(-1 if north else 1,0,0),width=w)
class Front:
    def __init__(self,a,b):
        self.a,self.b=a,b
        self.L,self.q=k._local(xy(*a),xy(*b))
    def bar(self,u,v,z,Z,t,d,c,m='paint'):
        k.beam(m,self.q(u,(z+Z)/2,t),self.q(v,(z+Z)/2,t),d,Z-z,c)
    def wall(self,h,c,holes=(),m='stucco',z=0):
        k.wall(xy(*self.a),xy(*self.b),z,h,m,c,holes)
    def shop(self,h,c,door=True,frame=bronze,base=.29,top=3.12):
        L=self.L
        a,b=.26,L-.26
        self.wall(h,c,[(a,b,.12,top,'open',frame)])
        def bar(u,v,z,Z): self.bar(u,v,z,Z,-.065,.105,frame)
        n=max(2,round((b-a)/1.4))
        for i in range(n):
            u=a+(b-a)*i/n
            v=a+(b-a)*(i+1)/n
            isdoor=door and i==n//2
            low=.14 if isdoor else base
            if low>.14:self.bar(u,v,.12,low,-.06,.12,c,'stucco')
            k.decal('shopglass',[self.q(j,kz,-.117) for j,kz in [(u,low),(v,low),(v,top),(u,top)]],(u/9,0,v/9,1),'d5dbda')
            if i:bar(u-.032,u+.032,.13,top)
            bar(u,v,low,low+.1)
            bar(u,v,top-.55,top-.49)
            if isdoor:
                bar(u,v,.93,1.01)
                self.bar(u+.12,u+.155,.9,1.45,.035,.04,'e3d6bd','metal')
                for zz in [.92,1.42]: self.bar(u+.12,u+.155,zz,zz+.03,0,.1,'e3d6bd')
                self.bar(u+.28,v-.28,1.62,1.82,-.09,.02,white)
    def light(self,u,z):
        self.bar(u-.14,u+.14,z,z+.32,.1,.2,ink)
        self.bar(u-.11,u+.11,z+.04,z+.25,.19,.05,'ffdfa2')
def pier(x,y,w,h,c=sand):
    for a,b,d,col in [(0,.21,.19,trim),(.21,.86,.1,c),(.86,.98,.16,trim),(.98,h-.26,0,c),(h-.26,h-.11,.12,trim),(h-.11,h,.25,trim)]:
        r=(w+d)/2
        B(x-r,y-r,x+r,y+r,a,b,col,'stucco')
def service(x,y,n=1):
    for i in range(n):
        u=x+i*.44
        B(u-.15,y,u+.15,y+.17,.93,1.58,'888a85','metal')
        k.cylinder('metal',P(u,y+.14,1.36),P(u,y+.24,1.36),.105,'c6cac1',10)
        pipe(u,y+.07,0,1,.034,'9a968e')
# Lot edges follow the yellow kerbs, including service roads through the car parks.
boxes=[]
def lot(x,y,X,Y,m='asphalt',c='ffffff'):
    boxes.append([x,y,X,Y])
    rect(x,y,X,Y,0,m,c,9)
lot(-828.6,653,-806,670,'grass')
lot(-820,670,-760.5,707.2)
lot(-806,655,-760.5,670,'concrete')
lot(-530,636.2,-459,702.1)
lot(-453,634.5,-442,701.8)
lot(-459,678,-453,702.1)
lot(-203.8,649,-183.6,687.6,'asphalt')
lot(-183.6,649,-145,685.25)
lot(-145,649,-95,677.1)
lot(-95,649,-23,693.6)
lot(-133.5,683.2,-95,694.2)
lot(-178,692.4,-149,697)
lot(-203.8,687.6,-189.6,698)
lot(-185,727.6,-152,759.5,'grass')
lot(-151,727,-95,739.8)
lot(-95,726,-31,739.8)
lot(-145.7,746.6,-112,759.85)
lot(-112,746.6,-93,758.1)
lot(-93,746.6,-83,757)
lot(-83,746.6,-78.85,756.34)
lot(-78.85,746.6,-75.4,750.8)
lot(-194,765.9,-73,800.6)
lot(-73,762,-70,800)
lot(-70,756,-68,800)
lot(-68,751,-65,800)
lot(-65,746.2,-58,800)
lot(-58,746.2,-55,794)
lot(-55,746.2,-51,788)
lot(-51,746.2,-47,783)
lot(-47,746.2,-43,777)
lot(-43,746.2,-39,770)
lot(-39,746.2,-36,765)
lot(-36,746.2,-33,760)
lot(-33,749,-31,755)
# Arts Bonita
def arts():
    c='dcc49b'
    x,X=-512.3,-466.95
    y=687.58
    bays=[-508,-502,-496,-490,-484,-479.6,-474.9,-470.7]
    holes=[]
    for u in bays:
        for j in [-.89,.89]:
            a=u+j-x
            holes.append((a-.56,a+.56,.82,2.73,'glass',bronze))
    f=Front((x,y),(X,y))
    f.wall(4.32,c,holes)
    for u in [-511,-505,-499,-493,-487,-482,-477.2,-472.7,-468]:
        B(u-.18,y,u+.18,y+.18,0,4.04,c,'stucco')
        B(u-.29,y,u+.29,y+.26,3.7,4.02,trim)
    for u in [-507,-489,-467.6]:f.light(u-x,2.94)
    B(x,642,X,y,0,4.28,c,'stucco','bs')
    B(x-.15,y-.1,X+.12,y+.14,0,.35,'b59b78','stucco')
    roof(x,642,X,y,4.15,7.66,'e89672',over=.48,f='874c37')
    B(-491.5,662.5,-488.5,665.5,11.15,14.6,c,'stucco')
    for u in [-491.5,-488.5]:
        B(u-.08,662.8,u+.08,665.2,12.13,14.13,bronze)
    for j in range(10):B(-491.22,665.5,-488.78,665.65,12+j*.21,12.14+j*.21,bronze)
    roof(-491.7,662.3,-488.3,665.7,14.58,.85)
    for a,b,d,e in [(-515.65,639.5,-505,650.4),(-514.2,658.4,-512,671.7),(-497,640.7,-484,642.2)]:
        B(a,b,d,e,0,4.15,c,'stucco')
        roof(a,b,d,e,4.15,min(d-a,e-b)*.33)
    # side entrance loggia
    for j in range(6):
        v=653+j*4.55
        pier(-465.84,v,.41,3.65,c)
        if j<5:Front((X+.02,v+4.42),(X+.02,v+.13)).shop(3.8,c,j==2)
    flat(-467,652.5,-465.35,676,3.86)
    label('BONITA PERFORMING ARTS',-477,y+.193,3.33,12,.53,'7d6a55',depth=.035)
    for u in [-510,-500,-490,-484.1,-468.4]:
        pipe(u,y+.22,.1,4.08,.067,'90654a')
    for u in [-465.9,-462.4,-458.9]:
        for v in [683.4,691.2]:pier(u,v,.37,3.55,c)
    roof(-466.45,683,-458.4,691.75,3.62,1.76)
    plant('bench',-462,689,1,pi)
    plant('trashcan',-459.6,690)
    for j in range(4):plant('acunit',-512+j*1.45,638.5,1.13,0)
arts()
# Produce Patch
def dolly():
    c='edeae0'
    red='c8303a'
    B(-796.7,685.55,-772.38,695.22,0,2.83,c,'stucco','bs')
    B(-784,672.3,-772.73,685.57,0,3.36,c,'stucco')
    flat(-784,672.3,-772.73,679.7,3.42)
    roof(-796.7,685.55,-772.38,695.22,2.81,.94,'c9ccca','metalroof','gable',.2)
    # perpendicular kitchen ridge
    for u in [-784.1,-772.62]:
        a,b=P(u,679.38,3.33),P(u,690,3.33)
        l,r=P(-778.36,679.38,4.64),P(-778.36,690,4.23)
        k.face('metalroof',[b,r,l,a] if u<-780 else [a,l,r,b],'c2c6c4')
        for i in range(24):
            yy=679.4+i*.44
            beam((u,yy,3.33),(-778.36,yy,4.64-i*.017),.026,.045,'c3c6c4')
    for u in [-782.1,-780.94]:
        pipe(u,681,3.83,4.63,.2,'898b87')
        pipe(u,681,4.6,4.76,.29,'aaa7a3')
    for j in range(6):
        x=-796.7+j*4.055
        f=Front((x,695.22),(x+4.055,695.22))
        f.shop(2.84,c,j in (1,3),white,.71,2.61)
        f.light(.17,2.05)
        B(x,695.24,x+.13,697.12,0,.53,'a5433a','stucco')
    roof(-796.75,695.2,-772.26,697.24,2.5,.37,'d4d5cc','metalroof','shed',.04)
    for j in range(9):
        u=-796.6+j*3
        B(u-.069,696.86,u+.069,697.02,0,2.53,white)
        B(u-.105,696.8,u+.105,697.08,0,.83,red)
        if j in (0,5,7,8):continue
        col=red if j in (2,3,6) else 'ffefc2'
        k.awning(xy(u+.04,697.16),xy(u+2.96,697.16),2.64,1.26,.43,col)
        for v in (u+.04,u+2.96):
            k.face('canvas',[P(v,697.16,2.64),P(v,698.42,2.21),P(v,697.16,2.21)],col)
        for l in range(12):
            v=u+.04+l*.243
            k.face('canvas',[P(v,698.43,2.04),P(v+.121,698.43,1.965),P(v+.243,698.43,2.04)],col)
        if j in (2,3,6):plant('bench',u+1.5,697.62,1,0)
    for x in [-787.12,-781.74]:
        B(x-.045,696.84,x+.045,697.01,2.46,3.51,bronze)
    B(-787.5,696.98,-781.3,697.22,2.61,3.86,white)
    label("Dolly's Produce Patch",-784.4,697.229,3.51,5.77,.5,'3a3a3a','georgiab')
    label('& Eatery',-784.4,697.229,2.94,2.08,.45,'3a3a3a','georgiab')
    service(-795,695.3,2)
    for u in [-796.1,-794.7,-793.1,-784.44,-781.8,-773.1]:
        plant('banana',u,698.06,.8)
    for u in [-796.5,-791,-786.8,-781.64,-775,-772.7]:
        pipe(u,697.42,.05,.46,.29,'b67355')
        plant('croton',u,697.42,1.14,z=.41)
        plant('grass_clump',u+.19,697.42,.84,z=.34)
    for u in [-795.3,-793,-790,-787,-784,-780,-777,-774]:
        pipe(u,696.15,.13,.86,.066,bronze)
        pipe(u,696.15,.83,.91,.51,white,12)
        for s in (-1,1):
            pipe(u+s*.75,696.15,.1,.49,.046,ink)
            pipe(u+s*.75,696.15,.44,.5,.22,red)
dolly()
# 1056 | connected strip, with the pub across the diagonal corner
def arcade(x,X,y,h,high=False):
    # chamfered shoulders under the head beam
    w=.74 if high else .53
    pier(x,y+.46,w,h)
    for u,s in [(x+w/2,1),(X-w/2,-1)]:
        a=.82 if high else .49
        q=[P(u,y+.11,h-a),P(u+s*a,y+.11,h),P(u,y+.11,h)]
        k.face('stucco',q if s<0 else q[::-1],sand)
        beam((u,y+.44,h-a),(u+s*a,y+.44,h),.72,.12,trim)
def plaza():
    p=plans[1056]
    back=p[:p.index((-189.7,776.9))+1]
    # terrace roof and service wall
    edge=back+[(-73,775.6),(-60.25,757),(-56.3,755.3),(-40.4,757.4)]
    solid(edge,5.12,5.39,'ccc9be','flatroof')
    for a,b in zip(back,back[1:]):
        f=Front(b,a)
        f.wall(5.85,sand,[(1.1,2.24,.06,2.35,'door',bronze)] if f.L>6 else [])
        f.bar(0,f.L,5.83,5.99,0,.33,trim)
        if f.L>6:
            f.light(2.52,2.64)
            k.cylinder('metal',f.q(.58,0,.08),f.q(.58,5.88,.08),.07,'998770',6)
    for x in [-175,-152,-138,-119,-105,-89,-77,-64]:
        for y in [782,792]:
            B(x-.95,y-.65,x+.95,y+.65,5.38,5.66,bronze)
            plant('acunit',x,y,1.55,0,5.65)
    # stepped shop bays
    edges=[-188.3,-180.25,-172.8,-165,-159.4,-152.4,-144.3,-138.9,-133.7,-128.1,-121.3,-113.6,-104.4,-97.1,-91.8,-86.5,-79.6,-72.9]
    for j,(x,X) in enumerate(zip(edges,edges[1:])):
        y=774.3-(x+188)*.012
        f=Front((X,777),(x,777))
        f.shop(5.23,sand,j not in (6,13,16),[bronze,'393733','71675c'][j%3],.28 if j%3 else .56,3.18 if j%2 else 3.04)
        if j in (0,3,4,7,9,10,11,13,15):
            accent=['965046','56876e','306e52'][j%3]
            f.bar(.34,f.L-.34,1.09,1.18,-.037,.022,accent)
            for s in (.52,f.L-1.21):
                f.bar(s,s+.64,1.31,1.97,-.044,.023,'ebe1c4')
                f.bar(s+.04,s+.6,1.85,1.94,-.023,.023,accent)
        f.light(.2,2.89)
        high=j in (0,2,6,7,10,13,14)
        arcade(x,X,y,3.66,high)
        B(x,y,X,777.1,3.62,4.37,sand,'stucco','')
        B(x,y-.09,X,y+.5,3.6,3.78,trim)
        if j in (1,4,5,8,9,11,12,15,16):
            roof(x,y,X,776.96,4.37,1.49,'d1977a','tileroof','shed',.03)
    for x,X,h in [(-188.28,-180.18,7.49),(-170.1,-163.36,6.96),(-144.3,-133.7,7.52),(-120,-110.6,6.85),(-97.1,-86.5,7.5)]:
        y=773.65-(x+188)*.012
        for a,b,off,d,col in [(3.63,h-.48,0,.57,sand),(h-.48,h-.31,-.12,.73,trim),(h-.31,h-.11,0,.57,'ccb697'),(h-.11,h,-.22,.9,trim)]:
            B(x+off,y+off,X-off,y+d,a,b,col,'stucco','')
        for u in (x+.18,X-.18):
            B(u-.19,y-.14,u+.19,y+.17,3.71,h-.46,trim)
        if x<-160:
            B(x,y+.5,X,y+X-x,5.35,h-.06,sand,'stucco')
            roof(x,y,X,y+X-x,h,2 if x<-180 else 1.58)
        else:
            B(x,y+.42,X,y+3.41,4.32,5.91,sand,'stucco')
            for u in [x,X-.22]:B(u,y+.34,u+.22,y+3.41,5.85,h-.06,sand,'stucco')
    B(-189.74,774.11,-188.3,777,0,5.34,sand,'stucco')
    pier(-72.9,773.5,.64,3.7)
    for x in [-139,-91.8]:
        y=773.65-(x+188)*.012
        for a,z,d in [(.06,6.98,.08),(.18,6.83,.065)]:
            B(x-4.67+a,y-.086,x+4.67-a,y+.04,z-d,z,trim)
            for u in [x-4.67+a,x+4.67-a]:
                B(u-.04,y-.086,u+.04,y+.04,4.04,z,trim)
        B(x-4.71,y-.08,x+4.71,y+.05,4.02,4.16,trim)
    for x in [-183,-163,-140,-118,-92,-75]:plant('trashcan',x,775.1)
    # turned end, sheltered deck and hipped tower
    for a,b in [((-60.1,759.5),(-65.3,767.5)),((-65.3,767.5),(-72.9,777)),((-40.35,760.9),(-60.1,759.5)),((-37.8,759),(-40.35,760.9))]:
        f=Front(a,b)
        f.shop(5.26,sand)
    for a,b in [((-60.6,756.6),(-66.2,765.27)),((-66.2,765.27),(-72.9,773)),((-40.4,757.4),(-56.3,755.3)),((-56.3,755.3),(-60.6,756.6))]:
        f=Front(a,b)
        for j in range(0 if a[0]==-40.4 else round(f.L/4)):
            v=f.q(j*f.L/round(f.L/4),0,-.28)
            pier(v.x-410,720-v.y,.53,3.45)
        f.bar(0,f.L,3.44,4.19,-1.58,3.3,sand,'stucco')
        f.bar(0,f.L,4.17,4.31,0,.42,trim)
    for x in [-55.7,-51,-46,-41]:
        pier(x,756.07+(x+55.7)*.131,.56,3.55)
    # use square hipped tower rotated to match east wall
    corners=[(-48.18,758.2),(-39.24,763.77),(-44.81,772.71),(-53.75,767.14)]
    solid(corners,5.34,7.61,sand)
    for a,b in zip(corners,corners[1:]+corners[:1]):
        k.face('tileroof',[P(*b,7.64),P(*a,7.64),P(-46.495,765.455,10.24)],tile)
        beam((*a,7.61),(*b,7.61),.34,.2,trim)
        beam((*a,7.64),(-46.495,765.455,10.24),.14,.11,tile)
    # tiled return, raised entry parapet
    f=Front((-60.6,756.6),(-66.2,765.27))
    f.bar(0,f.L,4.2,6.98,-.27,.55,sand,'stucco')
    f.bar(0,f.L,6.96,7.17,-.27,.92,trim)
    f=Front((-40.4,757.4),(-56.3,755.3))
    f.bar(0,f.L,4.25,5.28,-.27,.5,sand,'stucco')
    f.bar(0,f.L,5.26,5.49,-.27,.73,trim)
    lettering("JOHNNY MALLOY'S SPORTS PUB",'C:/Windows/Fonts/georgiab.ttf',.76,0,'1f6b45',f.q(8,4.73,.009),f.q(1,0)-f.q(0,0),width=13)
plaza()
def signage():
    for j,s in enumerate(survey['shops'][1:11],1):
        u=s['game'][0]
        look=s['look']
        w=s['w']
        y=774.3-(u+188)*.012
        tall=j in (3,6,9,10)
        # surface-mounted races over slopes and stepped stucco
        y-=.92 if tall else .46
        z=5.27 if tall else 4.73
        if j==1:z=5.46;y-=.94
        if j==8:y-=.94;z=5.62
        if j in (2,5):y-=.87
        c=look['fg']
        # Shallow framed sign trays on brackets out from the tile slopes.
        for du in [-.35*w,.35*w]:
            B(u+du-.04,y+.09,u+du+.04,y+1.65,z-.13,z+.11,bronze,'metal')
        B(u-w*.52,y,u+w*.52,y+.2,z-.54,z+.54,look.get('bg',sand),'stucco','')
        B(u-w*.525,y-.01,u+w*.525,y+.23,z+.54,z+.602,trim,'paint','')
        def text(t,h,d=0,font='arialbd',size=w,col=c,offset=0):
            label(t,u+offset,y-.019,z+d,size,h,col,font,True)
        if j==1:
            text('Cozmo',.93,0,'segoescb',3.18,c,2.37)
            text('BEAUTY SCHOOL',.47,0,'arialbd',4.5,c,-1.75)
        elif j==2:
            text('GOLD BUYER',.42,.24,'ariblk')
            text('PAWN',.48,-.24,'ariblk',3.4)
        elif j==3:
            text('ISLAND',.64,.24,'arialbd',3.95)
            text('BLINDS DRAPERY SHUTTERS',.29,-.31)
            v=u+2.61
            B(v-.045,y-.17,v+.045,y-.12,z-.09,z+.45,'a9743f')
            for i in [-1,1]:
                for a in [-.17,.16]:beam((v,y-.17,z+.41),(v+i*.44,y-.17,z+.41+a),.065,.11,'2e8b57')
        elif j==5:
            text('FIT',.56,.26,'arialbi',2.36)
            text('FOREVER',.41,-.28,'arialbi')
        elif j==8:
            text('Trulieve',.85,0,'arial',4.26,c,-.69)
            for i in [-1,0,1]:
                a=u+2.21
                k.face('paint',[P(a,y-.15,z-.29),P(a+i*.23+.16,y-.15,z+.06),P(a+i*.57,y-.15,z+.54-abs(i)*.26),P(a+i*.23-.16,y-.15,z+.06)][::-1],'6db33f')
        elif j==9:
            text('Bonita PHARMACY',.54,.19)
            text('AND COMPOUNDING',.29,-.3,'arial',5.31)
        elif j in (4,7):
            font='arialbi' if j==7 else 'ariblk'
            for a in [-.045,.045]:
                label(look['text'],u+a,y-.009,z,w,.82,look['outline'],font,True)
            text(look['text'],.71,0,font)
        else:text(look['text'],.73)
    p=survey['pylons'][0]
    u,v=p['game']
    B(u-.42,v-1.24,u+.42,v+1.24,0,5.24,p['c'],'stucco')
    B(u-.58,v-1.4,u+.58,v+1.4,0,.7,bronze)
    B(u-.56,v-1.4,u+.56,v+1.4,5.17,5.37,trim)
    for i,t in enumerate(["Johnny Malloy's",'Bonita Pharmacy','Trulieve','SUBWAY']):
        h=4.57-i*.91
        B(u-.5,v-1.08,u+.5,v+1.08,h-.42,h+.42,white)
        for a in [-1,1]:
            lettering(t,'C:/Windows/Fonts/arialbd.ttf',.29,0,'237849',P(u+a*.517,v,h),(0,a,0),width=1.95)
signage()

# Across the road: tall single pitch with a short return over the walk
def offices():
    for i in range(8):
        x=-85+i*4.94
        f=Front((x,666.03),(x+4.94,666.03))
        f.shop(5.66,'bb946d',i%2==0,bronze,.52,3.2)
        f.light(.17,2.62)
        B(x,666,x+.26,667.61,0,3.52,'926343','stucco')
        B(x+.28,665.99,x+4.91,666.17,3.61,5.34,'b08a66','stucco')
    B(-85,653.3,-45.48,666.03,0,3.55,'b08a66','stucco','bs')
    # roof rises towards south
    for j in range(2):
        y,z=[(653.18,3.5),(665.47,5.66)][j]
        Y,h=[(665.47,5.66),(667.9,3.44)][j]
        k.face('metalroof',[P(u,v,a) for u,v,a in [(-85.21,Y,h),(-45.23,Y,h),(-45.23,y,z),(-85.21,y,z)]],'c8a878')
        for i in range(82):
            x=-85.14+i*.49
            beam((x,y,z),(x,Y,h),.028,.05,'b1997b')
        for x in [-85.21,-45.23]:
            beam((x,y,z),(x,Y,h),.17,.26,bronze)
            q=[P(x,y,3.43),P(x,Y,3.43),P(x,Y,h),P(x,y,z)]
            k.face('stucco',q if x< -60 else q[::-1],'b08a66')
    B(-85.22,667.74,-45.22,668,3.18,3.49,'8a5a40')
    B(-85.22,665.9,-45.22,667.94,3.19,3.32,'b79366','paint','')
    for x in [-85,-75,-65,-55,-45.4]:
        pipe(x,667.98,0,3.45,.07,bronze)
    for x in [-81,-70,-59,-48]:plant('acunit',x,652.35)
    # flat-roof eastern office and two smaller gabled offices
    c='dfad72'
    B(-38.2,649.5,-26,669.28,0,3.81,c,'stucco','bs')
    for j in range(2):
        x=-38.2+j*6.1
        Front((x,669.28),(x+6.1,669.28)).shop(3.78,c,True,white,.79,2.93)
    flat(-38.2,649.5,-26,669.28,3.87,'77818a')
    for y in [649.5,669.24]:
        B(-38.3,y,-25.9,y+.21,3.78,5.2,c,'stucco')
        B(-38.41,y-.07,-25.79,y+.28,5.18,5.34,trim)
    for x in [-38.36,-32.1,-25.84]:pier(x,670.74,.4,3.38,c)
    flat(-38.7,669.28,-25.3,671.12,3.48)
    for y in [654,660,666]:plant('acunit',-38.83,y)
    for x,X,y,Y,h,z in [(-158,-148.14,667.6,678.1,3.16,5.24),(-179.76,-173.62,671.8,681,2.76,4.51)]:
        c='d3dce4'
        mid=(x+X)/2
        B(x,y,X,Y,0,h,c,'stucco','bs')
        for a,b in [(x,mid),(mid,X)]:
            q=[P(a,Y,h),P(b,Y,h),P(b,y,h),P(a,y,h)]
            for i in ([1,2] if a==x else [0,3]):q[i]=(*q[i][:2],z)
            k.face('tileroof',q,'d07a4e')
            for v in [y,Y]:
                beam((a,v,q[0][2]),(b,v,q[1][2]),.19,.17,white)
        beam((mid,y,z),(mid,Y,z),.18,.14,tile)
        for v in [y,Y]:
            tri=[P(x,v,h),P(X,v,h),P(mid,v,z)]
            k.face('stucco',tri if v==Y else tri[::-1],c)
        Front((x,Y),(X,Y)).shop(h,c,True,white,.62,2.53)
        B(x-.11,Y,X+.11,Y+.22,2.45,2.72,'b9cc5a')
        for u in [x,X]:
            pipe(u,Y+.16,0,h,.058,white)
            for v in [y+2,y+5,y+8]:
                B(u-.045,v-.71,u+.045,v+.71,.83,2.32,white)
                B(u-.07,v-.64,u+.07,v+.64,.9,2.25,'344350')
        plant('acunit',X+.65,y+1.4)
    for x,y,X,Y in [(-179.7,665.2,-173.7,671.8),(-173.7,677.4,-172.1,681),(-158,666.3,-155.2,667.6),(-157.7,678.1,-153.2,680.55)]:
        B(x,y,X,Y,0,2.77,c,'stucco','bs')
        Front((x,Y),(X,Y)).wall(2.77,c,[(.22,1.35,.12,2.36,'door',white)])
        flat(x,y,X,Y,2.84)
    B(-203.25,660.7,-197.2,666.7,0,2.83,'e2dbca','stucco','bs')
    Front((-203.25,666.7),(-197.2,666.7)).shop(2.85,'e2dbca',True,white,.82,2.52)
    flat(-203.25,660.7,-197.2,666.7,2.91,'76838c')
    roof(-203.3,664,-197.1,666.8,2.87,.71,'788996','metalroof','gable')
offices()

# Low white-roofed neighbour behind the west parking court, 1736.
def neighbour():
    p=plans[1736]
    c='e5dac3'
    solid(p,2.99,3.16,'deded3','flatroof')
    for a,b in zip(p,p[1:]+p[:1]):
        f=Front(a,b)
        if f.L>16:
            f.wall(3.18,c,[(1,2.6,.74,2.41),(3.25,4.85,.74,2.41),(7,8.14,.08,2.38,'door',bronze),(10,11.6,.74,2.41),(14,16,.74,2.41)])
            f.light(8.58,2.1)
        elif f.L>9:
            f.wall(3.18,c,[(1.6,3.7,1,2.41),(5,7.1,1,2.41)])
        else:f.wall(3.18,c)
        f.bar(0,f.L,3.15,3.37,0,.24,white)
        f.bar(0,f.L,3.36,3.43,0,.32,'acaca3')
    flat(-818.23,668.81,-814.06,669.94,2.73)
    for x in [-818,-814.25]:pier(x,669.74,.22,2.66,c)
    for u in [-822,-816]:plant('acunit',u,662,1.07,0,3.15)
    rect(-819,669.26,-813,676.4,.094,'concrete')
    bed(-814,669.24,-808,670.68,.97)
# Ground details. Each bay starts at its wheel-stop end.
def bays(x,y,count,r=0,w=2.72,length=5,blue=()):
    def q(a,b,z):return P(x+a*cos(r)+b*sin(r),y-a*sin(r)+b*cos(r),z)
    for i in range(count+1):
        u=i*w
        c='4884c6' if i in blue or i-1 in blue else 'f5f1dc'
        k.face('paint',[q(a,b,.023) for a,b in [(u-.055,length),(u+.055,length),(u+.055,0),(u-.055,0)]][::1 if length>0 else -1],c)
        if i<count:
            k.inst('wheelstop',*q(u+w/2,math.copysign(.69,length),0)[:2],r,1,.009)
            if i in blue:
                for j in range(6):
                    v=math.copysign(.34+j*.69,length)
                    k.face('paint',[q(a,b,.027) for a,b in [(u,v+.11),(u+w,v+.67),(u+w,v+.56),(u,v)]],c)
def walk(x,X,y,w=1.85,pattern=False):
    n=round((X-x)/2.25)
    for j in range(n):
        a=x+(X-x)*j/n
        b=x+(X-x)*(j+1)/n
        rect(a,y,b,y+w,.064,'concrete','c69b80' if pattern and j%3 else 'fff9ed')
        rect(a,y,a+.023,y+w,.073,'paint','8d8b83')
def green(x,y,X,Y):
    rect(x,y,X,Y,.027,'grass','deefbb',3)
def hedge(x,X,y,h=.86):
    n=math.ceil((X-x)/2)
    for j in range(n):
        plant('hedge',x+(X-x)*(j+.5)/n,y,((X-x)/n*1.27,.89,h*random.uniform(.94,1.05)),0)
def bed(x,y,X,Y,spacing=1.54):
    rect(x,y,X,Y,.052,'mulch','d99c81',2)
    for j in range(round((X-x)/spacing)):
        u=x+spacing*(j+.44)
        plant(random.choice(['shrub','grass_clump','croton']),u,(y+Y)/2+random.uniform(-.19,.19),random.uniform(.61,1.14))
def curb(x,y,X,Y):
    beam((x,y,.055),(X,Y,.055),.17,.12,'e3ded1','concrete')
def gardens():
    # Dolly's front drive, hedge and walk
    green(-820,703.34,-760.5,707.2)
    walk(-820,-760.5,705,1.77,True)
    bed(-812,703.48,-765,704.56,3.11)
    hedge(-816,-781.96,704.06,.59)
    hedge(-780.72,-763,704.06,.64)
    plant('powerpole',-789.82,703.95,1.06,0)
    for z in [7.7,8.36,9.1]:
        k.tube('metal',[P(u,703.94,z-.64*sin((u+789.82)*.105)) for u in [-789.82+3*j for j in range(-9,10)]],.023,ink,5)
    rect(-797.25,694.8,-771.76,698.6,.095,'concrete')
    green(-819.9,670,-800.4,685.8)
    green(-806,655,-798,670)
    green(-783.2,655,-767,672.14)
    green(-772.13,672.25,-767.9,696.8)
    for y in range(675,694,2):plant('hedge',-770.6,y,(1.21,2.08,1.12),0)
    bays(-815,686,6)
    bays(-767.36,688.4,11,pi/2)
    for u,v in [(-803,681),(-812,680),(-777,666),(-788,680)]:plant('oak',u,v,.96)
    # Arts campus
    green(-530,688,-442,701.77)
    green(-450,634.5,-442,688)
    green(-530,636.2,-528.2,688)
    walk(-530,-442,700.04,1.71,True)
    bed(-515,688.21,-467,692.67)
    hedge(-516,-456,693.35,.84)
    for u in [-502,-489.5,-482.5,-472.6]:
        plant('royal_palm',u,689.12,.97)
    for u in [-514,-508,-503,-495,-482,-474,-463]:plant('shrub',u,692.3,1.24)
    rect(-466.6,682.3,-451.6,691.76,.085,'concrete')
    bays(-504,640.97,14,0,length=-4.56)
    bays(-513.05,652.17,13,-pi/2)
    bays(-465.16,677.35,13,pi/2)
    bays(-448.2,641.2,14,-pi/2)
    # opposite offices
    for x,y,X,Y in [(-85.4,665.8,-44.76,668.62),(-39,668,-24.7,672.1),(-181,680,-171,682.7),(-158.6,678,-147.6,681.55),(-203.5,656,-191.56,661.6)]:rect(x,y,X,Y,.088,'concrete')
    green(-203.7,649,-85.4,653.34)
    for a,b in [(-203.8,-189.6),(-178,-149),(-133.5,-95),(-95,-23)]:
        walk(a,b,695.26 if a<-140 else 691.52,1.66)
    bays(-84,669,16,blue=(1,14))
    bays(-29.3,687.54,17,pi)
    bays(-115,675.94,12,pi)
    bays(-121,684,9)
    bays(-177,665,2,pi)
    bays(-172,665.34,5)
    bays(-188,654,12)
    bays(-200,669,3)
    bays(-199,687,3,pi)
    bed(-71,687.58,-39,690.7)
    bed(-203,650,-153,652.8,2.8)
    # Plaza porch and diagonal entrance paving
    rect(-190.4,772.56,-71.6,778,.104,'concrete')
    solid([(-74,773),(-61.5,755.44),(-56,753.75),(-39.7,756.3),(-37.46,759),(-52.1,779),(-74,779)],.01,.099,'efe6d8','concrete')
    bays(-187.7,772,31,0,length=-5.55,blue=(4,16,28))
    bays(-99.6,772,7,0,length=-5.48,blue=(4,))
    bays(-136,753.28,18,length=3.59,blue=(6,))
    bays(-84.32,752.53,19,pi)
    bays(-150,736.45,9,0,length=3.14)
    bays(-121,736.45,18,0,length=3.14)
    bays(-56.6,747,4)
    for a,b in [(-185,-151),(-151,-95),(-95,-31)]:
        if a!=-185:green(a,727 if a==-151 else 726,b,736.22)
        walk(a,b,728.65 if a==-185 else 727.69 if a==-151 else 726.98,1.93)
    bed(-181.46,733.36,-95.5,735.84,4.4)
    bed(-95.5,732.19,-31,735.78,3.19)
    hedge(-181.25,-95,735.38,.91)
    hedge(-95,-31.5,735.22,.85)
    for u,v in [(-140,753),(-110,753),(-80.55,750),(-101.8,768.8),(-122.8,768.4),(-76.65,769),(-188.54,768.7)]:
        bed(u-1.36,v-2.53,u+1.35,v+2.54,1.1)
        for a in [-1.4,1.4]:curb(u+a,v-2.56,u+a,v+2.56)
        curb(u-1.4,v-2.56,u+1.4,v-2.56)
        curb(u-1.4,v+2.56,u+1.4,v+2.56)
    hedge(-180,-156,739.74,.84)
    plant('royal_palm',-53.15,732.22,1.04)
    plant('sabal_palm',-178.5,735.7,1.11)
    plant('powerpole',-180.4,730.76,1.11,0)
    for u in [-149,-110,-41]:
        v=750 if u==-110 else 735.2
        pipe(u,v,0,7.8,.084,bronze)
        B(u-.7,v-.21,u+.7,v+.21,7.78,7.98,bronze)
        for a in [-.53,.53]:B(u+a-.16,v-.17,u+a+.16,v+.17,7.7,7.79,white,'paint','')
    for m in maps:
        for x,y,h in m['trees_x_z_height_negativeIsPalm']:
            if not any(a<x<c and b<y<d for a,b,c,d in boxes):continue
            if (x<-760 and y>703) or (-175<x<-155 and y>730):continue # wire returns along the utility corridor
            if h>0:
                if -514<x<-460 and y>688:
                    plant('oak',x,y,(h/20,h/19,h/9))
                elif x>-200 and 730<y<741:
                    if x==-119.8: continue
                    plant('oak',x,y,(h/13,h/13,h/8.2))
                elif -193<x<-181 and y>745:plant('oak',x,y,(h/17,h/17,h/8))
                else:plant('oak',x,y,(h/11,h/11,h/9))
            elif h<-9:plant('royal_palm',x,y,-h/11)
            else:plant('sabal_palm',x,y,-h/7)
gardens()
neighbour()


print('atlas',cursor,np.count_nonzero(sheet[:,:,3]))
k.atlas('beach-lettering',sheet)
(here/'site.json').write_text(json.dumps(dict(id='beach-road',at=[-410,.2,720],boxes=boxes),indent=2)+'\n')
import os
k.bake_ao(12)
# At 410 m from the origin the default shared exponent can round Z to 25 cm.
# Raise precision just for this export, retaining EXT_meshopt compression.
from io_scene_gltf2.io.exp import meshopt
bits=meshopt.EXP_FILTER_BITS
try:
    meshopt.EXP_FILTER_BITS=20
    k.export(str(out))
finally:
    meshopt.EXP_FILTER_BITS=bits
if os.getenv('VIEWS'):
    cameras=[(v['name'],*P(v['gx'],v['gz'],v['eye']-.2),v['heading'],v['hfov']) for v in read('views.json') if v['name'] in os.environ['VIEWS'].split(',')]
    k.preview(str(out),work/os.getenv('ROUND','preview'),cameras)




