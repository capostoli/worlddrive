"""Old 41 Road. Run with Blender 5.3 on Windows."""
import bpy, numpy as np, os, random, ctypes as C, struct
from math import *
from mathutils import Vector as V
from collections import defaultdict
root=os.path.dirname(os.path.abspath(__file__))
bpy.ops.wm.read_factory_settings(use_empty=True)
random.seed(433)
R=random.uniform
rng=np.random.default_rng(502)
def noise(n,k):
    a=rng.normal(size=(k,k)).astype('f')
    t=np.arange(n,dtype='f')*k/n
    i=t.astype(int); u=t-i; j=(i+1)%k
    b=a[:,i]*(1-u)+a[:,j]*u
    return (b[i]*(1-u[:,None])+b[j]*u[:,None]).astype('f')
def grain(n):
    return sum(noise(n,k)*w for k,w in [(4,.36),(12,.27),(40,.25),(128,.24),(n,.48)])
def rgb(h):
    return np.array(bytes_to_list(h),dtype='f')/255
def bytes_to_list(h):return list(bytes.fromhex(h))
materials={}
def material(key,rough=.85,metal=0,tex=None,alpha=None):
    m=bpy.data.materials.new(key); materials[key]=m
    m.use_nodes=True
    tree=m.node_tree; bs=tree.nodes.get('Principled BSDF')
    bs.inputs['Roughness'].default_value=rough
    bs.inputs['Metallic'].default_value=metal
    bs.inputs['Base Color'].default_value=(1,1,1,1)
    if tex is None:return
    if tex.ndim==2:tex=tex[:,:,None]
    h,w=tex.shape[:2]
    pix=np.ones((h,w,4),dtype='f');pix[:,:,:3]=tex
    if alpha is not None:pix[:,:,3]=alpha
    im=bpy.data.images.new(key,w,h,alpha=alpha is not None)
    im.colorspace_settings.name='sRGB'
    im.pixels.foreach_set(pix.clip(0,1).ravel());im.pack()
    node=tree.nodes.new('ShaderNodeTexImage');node.image=im
    tree.links.new(node.outputs['Color'],bs.inputs['Base Color'])
    if alpha is not None:
        tree.links.new(node.outputs['Alpha'],bs.inputs['Alpha'])
        m.surface_render_method='DITHERED'
material('paint',.59)
material('steel',.36,.55)
material('stucco',tex=.955+.057*grain(512)-.061*np.maximum(0,noise(512,46)[:64].repeat(8,axis=0)))
material('wood',tex=.864+.116*grain(512)+.06*noise(512,90).repeat(8,0)[:512])
material('zinc',.54,.38,.864+.089*grain(512))
material('canvas',tex=.93+.066*grain(512))
def surfaces():
    n=1024;y,x=np.indices((n,n),dtype='f')/n
    f=grain(n)
    material('walk',tex=.918+.114*f-.094*np.maximum(0,noise(n,7))-.131*np.clip(noise(n,34)+f-1.7,0,1))
    chips=noise(512,81)+.64*noise(512,231)+.43*noise(512,13)
    material('weathered',tex=.917+.054*chips-.392*np.clip((chips-1.12)*2.8,0,1))
    material('soil',tex=.73+.33*grain(n))
    # Interlocking weathered diagonal block paving
    u=(x+y)*19;v=(y-x)*19
    d=np.minimum(abs((u+np.floor(v)*.5)%1-.5),.5)*2
    edge=np.maximum(d,abs(v%1-.5)*2)
    blocks=rng.uniform(.71,.99,(32,32))[np.floor(u+np.floor(v)*.5).astype(int)%32,np.floor(v).astype(int)%32]
    material('pavers',tex=blocks*(1-.46*np.clip((edge-.793+f*.151)*6,0,1))+.139*f)
    # Tinted display glazing with a layered, stylized streetscape reflection
    cloud=noise(n,9)+noise(n,45)*.45+noise(n,108)*.3
    t=y+.005*noise(n,6)
    a=np.zeros((n,n,3),dtype='f')
    a[:]=rgb('202327')
    a[t>.22]=rgb('474540');a[t>.30]=rgb('312f2c')
    a[t>.425]=rgb('666564');a[t>.45]=rgb('39402d')
    a[t>.54]=rgb('394657');a[t>.72]=rgb('566474')
    mask=(cloud>2.6*(t-.54))&(t>.46)
    a[mask]=rgb('1b2419')+cloud[mask,None]*.029
    for i in range(44):
        l=R(0,1);b=R(.04,.9)
        a[(x>l)&(x<l+R(.01,.12))&(y>b)&(y<b+R(.01,.095))]+=rgb(random.choice(['b18460','6394bc','816357']))*R(.05,.26)
    for l in [.15,.45,.85]:a[abs(x-l-.018*y)<.012]*=.48
    # Broken canopy, shop fixtures and two vehicle silhouettes across the street
    detail=noise(n,198)+noise(n,64)
    canopy=(t>.49)&(cloud+.286*detail>2.6*(t-.54))
    a[canopy]=rgb('27301e')+.023*detail[canopy,None]
    for l,r,base,height,body in [(.028,.247,.369,.296,'993129'),(.573,.962,.348,.42,'b6b6ad')]:
        u=(x-l)/(r-l);v=(t-base)/height
        van=(u>0)&(u<1)&(v>0)&(v<1)&(u>.21*(v-.38))
        a[van]=.352*a[van]+.648*rgb(body)*(.63+.384*v[van,None])
        window=van&(v>.476)&(v<.929)&(u<.388)
        a[window]=rgb('283740')+.018*detail[window,None]
        a[van&(v<.144)]*=.42
        a[van&(abs(v-.253)<.017)]+=.123
        a[van&(abs(u-.425)<.004)]*=.722
        for offset in (.19,.823):
            dist=(u-offset)**2+(v*.594)**2
            a[dist<.006]=rgb('16181a')
            a[dist<.002]=rgb('676261')
    a[t<.18]*=.69
    a+=.014*noise(n,221)[:,:,None]
    material('display',.184,.28,a+f[:,:,None]*.025)
surfaces()
# Rasterize original lettering into one transparent atlas using Windows GDI.
N=2048
g=C.windll.gdi32
P=C.c_void_p
for fn in ['CreateCompatibleDC','CreateDIBSection','SelectObject','CreateFontW']:
    getattr(g,fn).restype=P
dc=P(g.CreateCompatibleDC(None));bits=P()
header=struct.pack('<IiiHHIIiiII',40,N,-N,1,32,0,0,0,0,0,0)
bm=P(g.CreateDIBSection(dc,header,0,C.byref(bits),None,0))
g.SelectObject(dc,bm);g.SetTextColor(dc,0xffffff);g.SetBkMode(dc,1)
atlas=np.ctypeslib.as_array((C.c_ubyte*(N*N*4)).from_address(bits.value)).reshape(N,N,4)
tx=ty=row=0;cache={}
def lettering(s,font):
    global tx,ty,row
    if (s,font) in cache:return cache[s,font]
    face=['Arial','Georgia','Georgia','Impact','Segoe Script','Arial'][font]
    for size in [112,86,65,48]:
        ft=P(g.CreateFontW(-size,0,0,0,700,int(font in (2,4,5)),0,0,1,0,0,4,0,face))
        old=P(g.SelectObject(dc,ft))
        out=(C.c_int*2)();g.GetTextExtentPoint32W(dc,s,len(s),out)
        w,h=out[0]+50,out[1]+12
        if w<1540:break
        g.SelectObject(dc,old);g.DeleteObject(ft)
    if tx+w>N:tx=0;ty+=row;row=0
    assert ty+h<N,(ty,s)
    g.TextOutW(dc,tx+20,ty+4,s,len(s))
    g.SelectObject(dc,old);g.DeleteObject(ft)
    j,i=np.where(atlas[ty:ty+h,tx:tx+w,0]>40)
    a,b=(tx+i.min()-2)/N,(tx+i.max()+3)/N
    c,d=1-(ty+j.max()+3)/N,1-(ty+j.min()-2)/N
    tx+=w;row=max(h,row)
    cache[s,font]=[(a,c),(b,c),(b,d),(a,d)]
    return cache[s,font]
# Geometry batches with per-vertex albedo and metric UVs
batches=defaultdict(lambda:[[],[],[],[]])
from functools import lru_cache
@lru_cache(None)
def col(h):
    return tuple(float(c)**2.2 for c in rgb(h))
def face(p,c,m='paint',uv=None,k=1):
    verts,faces,colors,uvs=batches[m]
    l=len(verts);verts.extend(p);faces.append(tuple(range(l,l+len(p))))
    base=col(c)
    for j,q in enumerate(p):
        f=k[j] if isinstance(k,(tuple,list)) else k
        colors.append((*[min(1,v*f) for v in base],1))
    if uv is None:
        n=(V(p[1])-V(p[0])).cross(V(p[2])-V(p[0]))
        axis=max(range(3),key=lambda i:abs(n[i]))
        scale={'weathered':1.538,'walk':3.75,'soil':1.4,'wood':1.15,'pavers':4.1}.get(m,2.7)
        uv=[(q[1 if axis==0 else 0]/scale,q[1 if axis==2 else 2]/scale) for q in p]
    uvs.extend(uv)
def box(x,y,z,a,b,h,c,m='paint',k=1):
    p=[(x+i*a/2,y+j*b/2,z+l*h/2) for l in (-1,1) for i,j in [(-1,-1),(1,-1),(1,1),(-1,1)]]
    for ids in [(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]:
        if ids[0]==4 and m=='walk' and abs(z+h/2-.012)<.0001 and a>.2:
            top=p[4:]
            face(top,c,'forecourt',[(u/16,(v+21.05)/42.6) for u,v,_ in top],k)
        else:face([p[i] for i in ids],c,m,k=k)
def slab(x,X,y,Y,z,Z,c,m='paint',k=1):
    box((x+X)/2,(y+Y)/2,(z+Z)/2,X-x,Y-y,Z-z,c,m,k)
def rod(a,b,r,c,m='paint',n=8,end=None,cap=True):
    a=V(a);b=V(b);w=(b-a).normalized()
    u=w.orthogonal().normalized();v=w.cross(u)
    ring=[u*cos(i*tau/n)+v*sin(i*tau/n) for i in range(n)]
    p=[a+r*t for t in ring];q=[b+(r if end is None else end)*t for t in ring]
    for i in range(n):face([p[i-1],p[i],q[i],q[i-1]],c,m)
    if cap:face(p[::-1],c,m);face(q,c,m)
def pole(x,y,z,Z,r,c,m='paint',n=10,end=None):rod((x,y,z),(x,y,Z),r,c,m,n,end)
W='f3eee0';B='211e20';D='39282a';A='f5e4ab';T='6c392f';S='a7a6a0';L='9a403b';G='313d52';F='f9f7ed'
def sign(x,y,z,w,h,s,c=W,font=0,side=0):
    p=[(x+side*i,y+(1-abs(side))*i,z+j) for i,j in [(-w/2,-h/2),(w/2,-h/2),(w/2,h/2),(-w/2,h/2)]]
    face(p,c,'letters',lettering(s,font))
def board(x,y,z,w,h,c,s,ink=W,font=0):
    box(x,y,z,.045,w,h,c,'wood')
    sign(x+.026,y,z,w*(.55 if s=="FUJI" else .91),h*.73,s,ink,font)
def stripe(x,X,y,Y,z,w,c):
    v=V((X-x,Y-y,0)).normalized();u=V((-v.y,v.x,0))*w*.5
    a=V((x,y,z));b=V((X,Y,z))
    face([a-u,b-u,b+u,a+u],c,'walk')
# Continuous plan-space concrete texture. Dirt, wear and diffuse contact only.
def forecourt():
    n=2048
    y,x=np.ogrid[:n,:n]
    x=x.astype('f')*16/n;y=y.astype('f')*42.6/n-21.05
    state=rng.bit_generator.state
    f=grain(n)
    mottling=noise(n,27)
    a=.868+.102*f+.033*mottling-.075*np.maximum(0,noise(n,9))
    a-=.177*np.clip(noise(n,190)+f-1.37,0,1)
    a-=.12*np.exp(-abs((y+21)%2.96-1.48-1.48)*12)
    for u in (3.9,7.6,10.6,11.89,12.19,15.42):
        a-=.145*np.exp(-abs(x-u)*22)
    def contact(l,r,b,t,w,d):
        dx=np.maximum(0,np.maximum(l-x,x-r))
        dy=np.maximum(0,np.maximum(b-y,y-t))
        a[:]-=d*np.exp(-(dx*dx+dy*dy)/w**2)
    for l,r,b,t in [(0,3.14,-15.6,-5.33),(0,2.8,7.62,19.9),(0,6.43,-5,2.62),(6.2,9.31,-6.32,-5.13),(12.2,13.84,-6.71,1.47),(12.3,13.84,18.39,21.5),(3.19,9.72,2.67,3.883)]:
        contact(l,r,b,t,.39,.173)
    for u,v in [(10.2,-20.49),(10.24,.84),(10.19,2.6),(9.26,18.934),(3.17,-18.34)]:
        contact(u-.1,u+.1,v-.12,v+.12,.267,.312)
    for start,num,u in [(-20.8,5,4.117),(3.82,6,3.86)]:
        for j in range(num):
            q=start+2.88*j+1.44
            contact(u-.12,u+.12,q-1.04,q+1.04,.167,.34)
            for side in (-1,1):
                dy=y-q-.795*side-.008*(x-5)**2*sin(q)
                a-=.048*np.exp(-(dy/.146)**2-((x-6.15)/2.46)**2)
            a-=.095*np.exp(-((y-q)/.303)**2-((x-5.37-.251*sin(q))/.467)**2)*np.clip(.7+f,0,1)
    material('forecourt',tex=a)
    rng.bit_generator.state=state
forecourt()
# Ground and expansion joints
slab(-16,15.7,-21,21.5,-.2,-.037,'827562','soil')
slab(-16,.15,-21,21.5,-.036,.004,'809245','soil')
for i,(a,b) in enumerate(zip([.15,3.9,7.6,10.6,11.89,12.19,15.42],[3.9,7.6,10.6,11.89,12.19,15.42,15.7])):
    for j in range(15):
        y=-21+2.96*j
        slab(a+.008,b-.008,y+.009,min(y+2.945,21.5),-.034,.012,'ead8bb' if i<6 else 'c6bfb3','walk',R(.91,1.05))
for i in range(3):
    for j in range(195):
        y=-21+.22*j-.11*(i%2)
        if y+.21>-21 and y<21.49:slab(11.89+.1*i,11.985+.1*i,max(y,-21),min(21.5,y+.212),.013,.021,random.choice(['aa6654','965343','b97960','93574c']),'walk')
slab(6.419,9.937,-5.12,2.94,.016,.043,'817873','pavers')
for start,num,x in [(-20.8,5,4.117),(3.82,6,3.86)]:
    for i in range(num):
        y=start+i*2.88
        box(x,y+1.44,.086,.218,2.06,.144,'ccc9bc','weathered')
        box(x,y+1.44,.168,.177,2.02,.024,'e9e5db','weathered')
        if i:
            color=F if start<0 else ['','7da6c9','739bc9',F,'bd5347',W][i]
            if start<0:stripe(x,x+6,y,y,.026,.073,color)
            else:
                for j in range(23):
                    q=x+j*.26
                    stripe(q,q+.17,y,y,.027,.082,color)
                    for a in [-1,1]:stripe(q,q+.083,y+a*.075,y,.027,.045,color)
# Shop carpentry
def glass(x,y,z,w,h,trim=D,door=False):
    box(x+.028,y,z,.075,w+.1,h+.11,trim,'wood')
    l,r=(.49,.841) if x>6 and y>0 else ((.247,.548) if x>6 and y<-2 else ((.01,.172) if x>6 and y<-1 else ((.172,.312) if x>6 else (y*.174,y*.174+w*.113))))
    if x<6:
        l=.256+.03*sin(y);r=l+.225
    face([(x+.069,y+i*w/2,z+j*h/2) for i,j in [(-1,-1),(1,-1),(1,1),(-1,1)]],F,'display',[(l,0),(r,0),(r,1),(l,1)],k=[.635,.635,.777,.777] if x<6 else [.815,.815,.955,.955])
    for a in [-1,1]:
        box(x+.082,y+a*w/2,z,.086,.047,h+.08,trim)
        box(x+.082,y,z+a*h/2,.086,w,.05,trim)
        box(x+.091,y+a*(w/2-.029),z,.02,.009,h,'94867b','steel')
    if door:
        box(x+.105,y,z-h*.44,.049,w,h*.115,B)
        rod((x+.16,y-w*.31,z-.17),(x+.16,y-w*.31,z+.09),.017,S,'steel')
        for a in [-.17,.09]:rod((x+.1,y-w*.31,z+a),(x+.16,y-w*.31,z+a),.017,S,'steel')
    else:box(x+.085,y,z-h/2-.055,.19,w+.18,.068,trim)
def rail(x,y,X,Y,h=1.07,c=T,base=.035,gap=.31):
    dx=X-x;dy=Y-y;d=hypot(dx,dy);n=ceil(d/gap)
    for i in range(n+1):
        a=x+dx*i/n;b=y+dy*i/n
        big=i in (0,n) or i%6==0
        t=.103 if big else .051
        box(a,b,base+h/2,t,t,h,c,'wood',R(.72,1))
        if big:box(a,b,base+h+.015,.128,.128,.041,'553731')
    for z in [.06,h*.49,h-.044]:
        box((x+X)/2,(y+Y)/2,base+z,abs(dx)+.075,abs(dy)+.075,.085,c,'wood')
def gable(x,X,y,Y,r,e,top,c):
    for u in [x+.31,X-.31]:
        face([(u,y,e-.03),(u,Y,e-.03),(u,r,top)],c,'stucco')
    for a in [y,Y]:
        roof([(x,a,e),(X,a,e),(X,r,top),(x,r,top)])
        for u in np.arange(x,X,.42):rod((u,a,e+.01),(u,r,top+.01),.016,'b9b6ac','zinc',5)
def roof(p):
    if (V(p[1])-V(p[0])).cross(V(p[2])-V(p[0])).z<0:p=p[::-1]
    face(p,'d9d5c9','zinc')
    for a,b in zip(p,p[1:]+p[:1]):
        rod(a,b,.056,'a6a092','zinc',6)
        rod(V(a)-V((0,0,.076)),V(b)-V((0,0,.076)),.054,'756555','wood',5)

def mark():return {m:len(b[0]) for m,b in batches.items()}
def adjust(start,fn):
    for m,b in batches.items():
        for i in range(start.get(m,0),len(b[0])):
            b[0][i]=fn(*b[0][i])
def centre(x,y,z):return (x-.39*min(1,max(0,(x+7)/13)),.977*y-.149,z*.939+.204*min(z*3,1))
def north(x,y,z):return (x-.72,14.297+.852*(y-14),z*.949+.208*min(z*3,1))
def south(x,y,z):return (x-.253,y,z*.971+.041*min(z*3,1))
begin=mark()
# Engel's
slab(-9.2,6.74,-5,2.9,0,3.18,A,'stucco')
gable(-9.53,6.59,-5.28,3.18,-1.05,3.2,4.48,A)
slab(6.46,6.84,-5,2.9,0,4.19,A,'stucco')
slab(6.46,6.84,-3.08,1.03,4.18,5.2,A,'stucco')
for y,Y,h in [(-5,-3.08,4.2),(-3.08,1.03,5.21),(1.03,2.9,4.2)]:
    slab(6.41,6.89,y-.02,Y+.02,h-.024,h+.034,'88755b','zinc')
box(6.88,-1.05,4.34,.09,.81,.65,'573b30')
for i in range(13):box(6.936,-1.05,4.12+i*.036,.054,.64,.023,'d6b882')
box(6.962,-1.05,4.34,.024,.027,.49,A)
for y in [-3.53,1.41]:
    glass(6.84,y,1.54,1.48,1.57)
    for a in [-1,1]:
        q=y+a*.97
        box(6.905,q,1.53,.094,.354,1.65,'20283b','wood')
        for h in [1.15,1.92]:box(6.96,q,h,.052,.27,.672,G,'wood')
    x=7.72
    for a in [-.78,.78]:
        for u in [-.245,.245]:
            rod((x+u,y+a,.087),(x,y+a,.9),.021,S,'steel')
        rod((x-.245,y+a,.087),(x+.245,y+a,.087),.025,S,'steel')
    for h in [.113,.9]:rod((x,y-.78,h),(x,y+.78,h),.025,S,'steel')
    for t in np.arange(-.72,.77,.305):
        for b in [0,.064]:rod((x,y+t+b,.113),(x,y+t+b,.9),.011,S,'steel')
sign(6.93,-3.53,2.16,1.28,.257,'Bicycles',W,1)
sign(6.93,1.41,1.72,.91,.16,"Engel's",W,4)
for y in [-1.47,-.63]:glass(6.84,y,1.21,.804,2.25,B,True)
for z,s,w,h,f in [(1.95,'27310',.46,.118,0),(1.67,"Engel's",.46,.137,4),(1.505,'BICYCLES',.51,.083,0),(1.35,'Monday - Saturday',.52,.052,0),(1.278,'10 AM - 5 PM',.34,.042,0)]:
    sign(6.937,-.63,z,w,h,s,W,f)
for i in range(7):box(6.944,-1.55+(i%2)*.27,1.24+i*.106,.016,.226,.069,[W,L,'367999'][i%3])
for i in range(5):
    y=-4.33+1.312*i
    face([(6.84,y,3.9),(7.84,y,2.69),(7.84,y+1.312,2.69),(6.84,y+1.312,3.9)],'996779','canvas',k=R(.92,1.04))
    rod((6.85,y,3.9),(7.842,y,2.695),.007,'985760')
for y in [-4.33,2.23]:face([(6.84,y,3.9),(7.84,y,2.69),(6.84,y,2.39)],'924755','canvas')
box(7.84,-1.05,2.55,.044,6.56,.296,'a44d58','canvas')
box(7.86,-1.05,2.408,.025,6.57,.022,'78343b')
sign(7.886,.01,2.442,.78,.047,'27310   OLD 41 RD','da9390')
rail(6.8,2.88,10.1,2.88)
rail(4.2,4.27,9.13,4.27)
slab(3.2,10.15,2.96,4.21,.015,.089,'c2bfbb','walk')
box(7.18,4.273,.82,2.96,.06,.385,L)
sign(7.18,4.337,.82,2.77,.243,'FISHING CENTER',W,1,-1)
box(3.66,2.943,2.53,3.95,.018,.74,W)
sign(3.66,2.973,2.53,3.67,.59,'BICYCLES',B,3,-1)
for i in range(6):
    for j in range(6):box(.2+i*.204,2.95,1.47+j*.205,.197,.063,.198,'85918e','display')
for i in range(29):box(2.78+i*.157,-5.34,1.21,.147,.082,2.32,'513535','wood',R(.74,1.1))
slab(6.68,9.64,-6.36,-5.12,.029,.349,W,'stucco')
for i in range(9):
    box(9.1,-5.74,.383+i*.119,1.083,1.236,.115,W,'stucco')
box(9.1,-5.74,1.416,1.15,1.282,.05,F)
for i,s in enumerate(['27310','ENJOY','THE','RIDE']):
    sign(9.65,-5.74 if i==0 else -6.022,1.225-i*.215,.62 if i==0 else .466,.158,s,B if i==0 else L,1)
box(9.03,-5.72,2.04,.13,.13,1.87,T,'wood')
for x,w,h,c in [(9.08,.987,1.25,W),(9.103,.943,1.209,'426360')]:
    box(x,-5.72,2.52,.063,w,h,c)
sign(9.143,-5.72,2.924,.87,.243,"Engel's",W,4)
sign(9.143,-5.72,2.087,.802,.176,"BICYCLES",W,3)
adjust(begin,centre)
begin=mark()
# South porch
slab(-13.8,1.25,-15.68,-5.32,0,3.33,'f7e9ba','stucco')
slab(-13.8,-7.7,-20.2,-15.68,0,3.03,W,'stucco')
slab(-14,-7.51,-20.43,-15.65,3.03,3.17,S,'zinc')
slab(1.25,3.38,-15.68,-5.32,.02,.138,'ada69d','walk')
for y in [-15.67,-5.34]:
    face([(-13.8,y,3.3),(3.28,y,3.3),(-3,y,5.2)],W,'stucco')
    for x in [-2.1,-5.2]:
        box(x,y-.044,1.91,.789,.112,1.18,W)
        box(x,y-.109,1.91,.641,.043,1.025,G)
for x,e in [(-14.17,3.37),(3.76,3.37)]:
    roof([(x,-16.05,e),(-3,-16.05,5.2),(-3,-5.02,5.2),(x,-5.02,e)])
    for y in np.arange(-16,-5.03,.383):rod((x,y,e+.014),(-3,y,5.219),.018,'ece6d7','zinc',5)
dy=-11.24
box(.12,dy,4.477,.78,2.64,.839,W,'wood')
face([(.526,dy-1.32,4.88),(.526,dy+1.32,4.88),(.526,dy,5.363)],W)
for a in [-1,1]:
    y=dy+a*1.72
    roof([(.85,y,4.734),(.85,dy,5.388),(-3,dy,5.388),(-3,y,4.734)])
    box(.55,dy+a*1.292,4.49,.118,.094,.77,T)
    glass(.52,dy+a*.397,4.529,.737,.554,W)
box(.636,dy,4.52,.069,1.66,.052,W)
for y,w in [(-14.01,2.53),(-8.73,2.34)]:
    glass(1.26,y,1.577,w,1.57)
    box(1.38,y,1.577,.11,.071,1.61,D)
for y in [-11.45,-6.08]:glass(1.255,y,1.345,.89,2.254,D,True)
for y in [-15.58,-12.55,-9.34,-5.43]:box(3.19,y,1.76,.115,.118,3.25,T,'wood')
box(3.18,-10.5,3.374,.143,10.36,.29,D,'wood')
box(3.18,-10.5,3.155,.18,10.36,.366,D,'wood')
rail(3.32,-15.57,3.32,-5.41,1.46,base=.142,gap=.34)
rail(1.28,-15.57,3.32,-15.57,1.46,base=.142)
for y in [-13.7,-10.56,-7.42]:board(3.292,y,3.143,3.14,.336,'a03838','THE BICYCLE SHOP',W,1)
for y,w,s,f in [(-14.2,2.65,'FUJI',0),(-10.53,2.556,'WELCOME',0),(-6.84,2.33,'RALEIGH',5)]:
    board(3.44,y,1.365,w,.398,F,s,B,f)
for i in range(29):
    y=-20.92+i*.188
    box(3.27,y,.58,.062,.113,1.12,W,'wood',R(.78,1))
    pole(3.27,y,1.14,1.22,.058,W,n=5,end=.009)
for z in [.21,.94]:box(3.21,-18.25,z,.081,5.48,.083,W)
adjust(begin,south)
begin=mark()
# North store
salmon='e97d6d'
slab(-8.2,1.255,7.82,19.96,.007,3.25,salmon,'stucco')
slab(-10.4,-8.2,12,19.91,0,3.21,salmon,'stucco')
slab(1.255,2.936,7.82,19.96,.02,.247,'b76957','walk')
slab(2.936,3.44,13.53,16.55,.02,.125,'ac9e94','walk')
def hip(x,X,y,Y,z,a,b,c,d,h):
    low=[(x,y,z),(X,y,z),(X,Y,z),(x,Y,z)]
    high=[(a,c,h),(b,c,h),(b,d,h),(a,d,h)]
    for i in range(4):
        p,q,r,s=low[i-1],low[i],high[i],high[i-1]
        roof([p,q,r,s])
        count=ceil((V(p)-V(q)).length/.394)
        for j in range(count):
            u=j/count
            rod(V(p).lerp(V(q),u)+V((0,0,.013)),V(s).lerp(V(r),u)+V((0,0,.013)),.017,'ebe5d9','zinc',5)
    face(high,'ddd6c8','zinc')
hip(-10.83,3.431,7.32,20.49,3.32,-4.93,-1.21,12.32,16.75,5.166)
box(-3.07,14.53,5.43,3.718,4.43,.56,'968e7b','wood')
for y in [12.92,14.01,15.1,16.19]:
    box(-1.19,y,5.44,.06,.95,.4,'514c41')
    for j in range(5):box(-1.14,y,5.297+j*.071,.089,.951,.026,'b8ad94')
hip(-5.42,-.72,11.86,17.18,5.74,-3.77,-2.37,13.76,15.29,6.276)
for y in [7.89,10.98,13.53,16.59,19.85]:box(2.844,y,1.752,.133,.128,3.04,T,'wood')
for y,Y in [(7.846,13.51),(16.59,19.94)]:rail(2.943,y,2.943,Y,1.021,base=.25)
rail(2.94,19.94,7.235,19.94)
box(2.855,13.914,3.328,.178,12.157,.316,T,'wood')
rail(2.94,4.33,2.94,7.84)
for y,w in [(10.73,2.176),(14.34,2.021),(18.502,2.02)]:
    glass(1.265,y,1.91,w,1.419)
    box(1.404,y,1.91,.082,.064,1.421,D)
glass(1.265,16.26,1.433,.789,2.21,D,True)
for y in [8.635,12.548]:
    glass(1.265,y,1.842,1.366,1.1,W)
    for i in range(6):
        for j in range(4):
            a=y+(i-2.5)*.211;z=1.48+j*.24
            box(1.346,a,z,.011,.2,.231,random.choice([W,'b7b6a9','a0917b']))
            box(1.355,a,z,.009,R(.112,.181),R(.079,.194),random.choice(['796858','67665a','51484b']))
for x in [-.16,-3.48,-6.68]:
    box(x,7.789,1.728,.87,.106,1.76,W)
    box(x,7.72,1.728,.724,.066,1.596,G)
for y,s,f in [(10.76,"Engel's",4),(14.337,'Rods & Reels',1),(18.51,'Bait & Tackle',1)]:
    sign(1.355,y,2.368,1.77,.261,s,'e3d4bd',f)
box(3.04,13.9,3.033,.178,12.16,.389,'8c3731','wood')
for y in [9.921,15.566]:sign(3.137,y,3.036,3.848,.273,'THE FISHING CENTER',W,1)
def fish(x,y,z,s,d=1,c=W):
    p=[(-.33,0),(-.49,.14),(-.47,-.122),(-.33,0),(-.03,-.104),(.213,-.082),(.508,.008),(.256,.083),(.068,.104),(-.107,.201),(-.072,.094)]
    face([(x,y+d*a*s,z+b*s) for a,b in p[2:]],c)
    face([(x,y+d*a*s,z+b*s) for a,b in p[:3]],c)
    rod((x,y+d*.281*s,z+.024*s),(x+.009,y+d*.281*s,z+.024*s),.019*s,D)
for y,d in [(12.32,1),(13.18,1),(18.02,-1),(18.91,-1)]:fish(3.149,y,3.013,.811,d)
fish(1.378,10.74,1.729,1.76,-1)

adjust(begin,north)
# Leaf masks. Each frond bends in 3D with individually drawn pinnae.
def masks():
    n=1024
    y,x=np.indices((n,n),dtype='f')/n
    a=np.zeros_like(x);v=np.zeros_like(x)
    for side in [-1,1]:
        for j in range(57):
            b=.066+j*.0159+R(-.006,.006)
            length=(sin(pi*b)**.61)*R(.32,.473)
            slope=R(.14,.36)+b*.19
            q=int((b-.019)*n);r=min(n,int((b+.28)*n))
            t=(x[q:r]-.5)*side/length
            w=(y[q:r]-b-slope*t*length+.045*t*t)/(.0069*(1-.73*t).clip(.19,1))
            mask=(abs(w)<1)&(t>=0)&(t<1)
            a[q:r][mask]=1
            v[q:r][mask]=R(.67,.97)+.1*w[mask]-.126*t[mask]
    a[abs(x-.5)<.013*(1-y)+.003]=1
    v[abs(x-.5)<.013*(1-y)+.003]=1.12
    material('pinnae',tex=v+.048*grain(n),alpha=a)
    n=512
    y,x=np.indices((n,n),dtype='f')/n
    v=np.zeros_like(x)
    for i in range(294):
        t=R(0,tau);r=.434*sqrt(random.random())
        X=x-.5-r*cos(t);Y=y-.5-r*sin(t)
        theta=t+R(-1.6,1.6)
        u=(X*cos(theta)+Y*sin(theta))/R(.029,.066)
        w=(Y*cos(theta)-X*sin(theta))/R(.009,.026)
        test=u*u+abs(w)**1.6<1
        v[test]=R(.46,1.09)+.209*w[test]+.102*(abs(w[test])<.07)
    material('foliage',tex=v,alpha=(v>0).astype('f'))
masks()
square=[(0,0),(1,0),(1,1),(0,1)]
def palm(x,y,h,length,rad,lean=.14):
    def axis(t):return V((x+lean*sin(t*2.36),y-.13*t*t,.03+h*t))
    count=int(h/.082)
    for i in range(count):
        t=i/count
        r=rad*(1+.72*exp(-t*19)+.065*sin(t*7)+R(-.024,.024))
        a=axis(t);b=axis((i+1)/count)
        rod(a,b,r,random.choice(['998d80','92867c','a0978a','998e80']) if t<.807 else '757346','wood',12,r*.978,False)
        if t<.81:rod(a,a.lerp(b,R(.075,.224)),r*1.023,'83786b','wood',12,r,False)
    for i in range(23):
        phi=2.4*i+R(-.18,.18);up=i/22
        e=V((cos(phi),sin(phi),0));d=V((-sin(phi),cos(phi),0));z=V((0,0,1))
        l=length*R(.863,1.17)
        p=axis(.968+up*.032)
        shade=random.choice(['69802c','456521','516626','758035','395f29','728728']) if i>1 else '906938'
        def point(t,a):
            return p+e*(l*t*(.678+.351*sin(pi*up)-.42*up*up))+z*l*(t*(.37+up*.93)-t*t*(1.109-.317*up)-.159*abs(a))+d*(l*.216*a)
        for j in range(9):
            t=j/9;u=(j+1)/9
            for s in [-1,0]:
                quad=[(t,s),(t,s+1),(u,s+1),(u,s)]
                face([point(b,a) for b,a in quad],shade,'pinnae',[(.5+a*.5,b) for b,a in quad],k=[(.67+.34*b)*(.82 if a else 1) for b,a in quad])
            if j<5:rod(point(t,0),point(u,0),.007*l*(1-t),'858142','wood',5,cap=False)
def shrub(x,y,r,h,flowers=False):
    # Layered leaf clusters distributed around a clipped crown
    for i in range(149):
        a=R(0,tau);t=R(-.72,1)
        v=(1-t**4)**.25*R(.698,1.058)
        p=V((x+r*v*cos(a),y+r*v*sin(a),h*(.483+.504*t)))
        n=V((cos(a)+R(-.46,.46),sin(a)+R(-.46,.46),t+.454)).normalized()
        u=n.orthogonal().normalized()*r*.34;w=n.cross(u)
        c=random.choice(['609022','56801c','63952b','48701c','82a731'])
        if flowers and i%18==0:c='e991be';u*=.24;w*=.24
        face([p-u-w,p+u-w,p+u+w,p-u+w],c,'foliage',square,k=.485+.383*t)
    pole(x,y,.028,h*.562,r*.666,'344415','soil',10,r*.74)
slab(12.204,13.914,-6.71,1.47,.016,.046,'905e43','soil')
for x,y,h in [(13.27,-.353,8.144),(13.37,-4.011,8.672)]:palm(x,y,h,3.29,.086)
for y in np.arange(-6.18,1.101,.817):
    for x in (12.788,13.368):shrub(x,y,.456,R(.599,.761),True)
for y in (-6.1,.887):shrub(13.308,y,.423,.676)
slab(2.56,3.385,4.71,13.38,.026,.052,'715344','soil')
slab(2.56,3.385,16.65,19.85,.026,.052,'715344','soil')
slab(3.38,10.24,19.35,20.486,.026,.046,'8b6544','soil')
for y in [5.16,5.87,6.49,8.036,9.182,10.234,11.02,12.141,13.038,16.97,17.74,18.69]:
    shrub(2.924,y,.367,.863)
for x in np.arange(3.94,10,.678):shrub(x,19.858,.382,.498)
palm(3.29,19.425,3.061,1.892,.09,.425)
palm(3.39,19.693,2.678,1.494,.074,-.359)
palm(13.505,20.036,4.407,2.225,.113)
slab(12.3,13.881,18.391,21.49,.016,.048,'77523e','soil')
for i in range(6):shrub(12.846+i%2*.589,19+i//2*.893,.473,.629)
for x,y in [(-13,9),(-13.845,5),(-11,7),(-13.784,16),(-14,-2),(-12,-4.36),(-3,-18.69)]:
    palm(x,y,R(4.44,7.61),2.436,.13)
    for i in range(4):shrub(x+R(-.8,.8),y+R(-.8,.8),.758,R(.96,1.591))
# Bicycle frames, wheels and shop decals
def cycle(x,y,z,s,c,real=False):
    def p(a,b):return (x,y+a*s,z+b*s)
    def line(a,b,r=.019,col=c):rod(p(*a),p(*b),r*s,col,'paint',5,cap=False)
    for a in [-.533,.533]:
        for j in range(22):
            def rim(i):return (a+.33*cos(tau*i/22),.33+.33*sin(tau*i/22))
            line(rim(j),rim(j+1),.026 if real else .02,B if real else c)
            if real and j%2==0:line((a,.33),rim(j),.005,S)
    A=(-.533,.33);B1=(-.154,.826);M=(-.072,.276);H=(.328,.779);J=(.533,.33)
    for a,b in [(A,B1),(A,M),(B1,M),(B1,H),(M,H),(H,J),(H,(.281,.907)),((.281,.907),(.125,.954)),(B1,(-.18,.945))]:line(a,b)
    line((-.3,.944),(-.074,.944),.036,B if real else c)
    if real:
        rod((x-.282,y+.186,z+.95),(x+.282,y+.186,z+.95),.018,S,'steel')
        rod((x-.081,y-.072,z+.276),(x+.079,y-.072,z+.276),.091,D,'steel')
for i in range(10):cycle(2.48-.52*(i%2),-14.62+i*.895,.188,1,random.choice(['b74935','7296b0',W,S,G,'cba047']),True)
cycle(8.781,-5.681,2.258,.398,'192926')
cycle(6.559,1.171,1.398,.321,W)
for y in [.729,1.174,1.619]:cycle(6.556,y,2.076,.218,'aaa38b')
for y in [-15.235,-13.165]:cycle(3.221,y,1.256,.304,B)
# Hydrant and message boards
x=10.174;y=.815;gold='ffad16'
for z,Z,r,c in [(.018,.09,.152,B),(.09,.222,.107,D),(.204,.239,.152,gold),(.239,.781,.109,gold),(.759,.809,.148,gold),(.81,.89,.114,gold),(.89,.925,.048,D)]:
    pole(x,y,z,Z,r,c,n=16,end=.069 if z==.81 else None)
for a in [0,pi/2,-pi/2]:
    d=V((cos(a),sin(a),0));p=V((x,y,.596))
    for t,u,r in [(.069,.196,.072),(.152,.184,.086),(.195,.229,.045)]:rod(p+d*t,p+d*u,r,gold,n=8)
for j in range(8):pole(x+.127*cos(j*pi/4),y+.127*sin(j*pi/4),.234,.259,.014,gold,n=6)
def sandwich(x,y,lines):
    box(x,y,.73,.096,.744,1.178,W)
    for a in [-1,1]:
        q=y+a*.406
        box(x,q,.671,.098,.081,1.256,B)
        box(x,q,.057,.694,.108,.076,B)
        for d in [-1,1]:rod((x,q,.449),(x+d*.289,q,.072),.036,B)
    for i,t in enumerate(lines):sign(x+.056,y,1.133-i*.224,min(.587,len(t)*.098),.119,t,B,0)
cur=mark()
sandwich(10.126,2.517,['E-BIKES','STARTING','AT','$999'])
adjust(cur,lambda x,y,z:(10.161+.65*(x-10.126)-.76*(y-2.517),2.628+.76*(x-10.126)+.65*(y-2.517),z*.938))
sandwich(9.262,18.934,['LIVE','SHINERS','SHRIMP','FROZEN','BAIT'])
pole(10.201,-20.49,.011,10,.161,'82775b','wood',12,.104)
box(10.211,-20.206,.517,.39,.207,1,'9d997e','steel')

# Roadside markers and flags
def flag(x,y,z,dx,dy,drop,w):
    start=V((x,y,z));along=V((dx,dy,-drop))
    normal=V((-dy,dx,0)).normalized()
    rod(start-along*.046,start+along*.08,.018,S,'steel')
    def pt(u,v):
        return start+along*u+V((0,0,-v*w+.044*sin(12*u+v*2)*u))+normal*(.106*sin(13*u+v*2)*u+.065*sin(24*u-3*v)*u)
    for i in range(26):
        for j in range(13):
            c='223e6b' if j<7 and i<11 else ('bf3941' if j%2==0 else F)
            face([pt(a/26,b/13) for a,b in [(i,j),(i+1,j),(i+1,j+1),(i,j+1)]],c,'canvas')
    for i in range(10):
        for j in range(5):
            u=(.89+i)/26;v=(.72+j*1.33+i%2*.39)/13
            face([pt(u+a,v+b)+normal*(.012 if dy<0 else -.012) for a,b in [(-.011,0),(0,.019),(.011,0),(0,-.019)]],F)
rod((8.65,-5.68,3.07),(9.39,-6.302,4.075),.026,S,'steel')
flag(9.39,-6.302,4.075,.221,.619,.781,.928)
pole(6.448,19.236,.026,6.138,.043,S,'steel',10,.026)
flag(6.448,19.236,6.126,.26,-.494,1.083,1.005)
for q in [18.687,20.337]:
    box(7.543,q,.877,.112,.104,1.693,T,'wood')
    pole(7.543,q,1.714,1.811,.096,D,n=6,end=.041)
box(7.57,19.514,1.132,.088,1.636,.806,W)
box(7.628,19.514,1.132,.056,1.576,.754,'405f54')
sign(7.663,19.25,1.268,.936,.239,'Engel\'s',W,4)
sign(7.663,19.505,.914,1.33,.129,'Fishing Center',W,2)
fish(7.679,19.977,1.228,.475,-1)
for x in np.arange(8.55,10.521,.156):pole(x,19.531,.019,R(.243,.341),.075,'88836b','wood')
for j in range(6):pole(10.493,19.594+.143*j,.034,R(.184,.294),.07,'827762','wood')
# Porch lighting and small notices
for y in [-13.42,-7.37]:
    rod((3.031,y,3.136),(3.751,y,3.782),.022,B)
    pole(3.751,y,3.528,3.799,.114,'37414b','steel',10,.036)
    pole(3.751,y,3.488,3.537,.074,W)
for y in [9.704,16.976]:
    board(2.501,y,.965,.616,.347,W,'PARKING',L)
    sign(2.532,y,.835,.441,.064,'CUSTOMERS',B)
for i in range(4):
    box(6.098+i*.613,-5.147,1.428,.126,.125,2.712,D,'wood')
box(6.728,-5.129,2.937,2.283,.162,.223,T,'wood')
# Utility lines, storm grates and seams
for j in range(2):
    for i in range(20):
        def wire(t):
            return (10.214-23.86*t,-20.472+.176*j,8.98+.28*j-1.937*sin(pi*t))
        rod(wire(i/20),wire((i+1)/20),.011,'433c32',n=5,cap=False)
pole(-13.646,-20.48,.051,9.571,.132,'83755f','wood',9,.076)
for x,y in [(11.218,.886),(10.474,-19.735),(9.774,18.576)]:
    pole(x,y,.016,.031,.131,'736655','steel',18)
    for t in range(-3,4):box(x+.03*t,y,.035,.016,.17,.008,D)
def crack(x,y,l,a):
    for i in range(19):
        b=a+R(-.66,.66)
        X=x+l/19*cos(b);Y=y+l/19*sin(b)
        stripe(x,X,y,Y,.018,R(.003,.016),'95836e')
        x,y=X,Y
for x,y,l,a in [(6.98,5.965,2.112,1.67),(8.18,-15.32,2.27,.65),(11.059,8.54,1.032,1.337),(7.283,16.656,1.682,1.353),(8.556,-7.642,1.364,-.82)]:crack(x,y,l,a)
# Contact darkening in the concrete at the wheel stops
for start,num,x in [(-20.8,5,4.117),(3.82,6,3.86)]:
    for i in range(num):
        y=start+i*2.88+1.44
        for a in [-1,1]:
            face([(x+.09*a,y-1,.016),(x+.09*a,y+1,.016),(x+.196*a,y+1.058,.016),(x+.196*a,y-1.058,.016)],'efdab5','walk',k=[.24,.24,.645,.645])

# Extra layers of small leaves fill the foreground hedge and the rear garden.
for y in np.arange(-5.95,1.02,.64):
    shrub(13.078,y,.424,R(.48,.655),True)
for x,y in [(-13.84,8.531),(-11.737,6.454),(-13.772,3.52),(-13.51,-1.071),(-12.52,18.751),(-14.36,13.24),(-5.94,-18.745)]:
    h=R(2.778,4.324)
    if y<-17:h*=.63
    pole(x,y,0,h,.174,'58412a','wood',8,.086)
    for j in range(8):
        a=j*2.4
        p=V((x+1.236*cos(a),y+1.217*sin(a),h+R(-.627,1.549)))
        rod((x,y,h*.614),p,.068,'58412a','wood',6,.027)
        for i in range(87):
            d=V((R(-1,1),R(-1,1),R(-1,1))).normalized()
            q=p+d*R(.51,1.59)
            u=d.orthogonal().normalized()*.536
            v=d.cross(u)
            face([q-u-v,q+u-v,q+u+v,q-u+v],random.choice(['3c5e27','62803d','526631','587438']),'foliage',square,k=.696+.29*d.z)
# Small hardware, service meters, bike shop divider and corner planting
for j in range(17):
    box(5.897+j*.124,-5.188,1.339,.114,.078,2.512,'624138','wood',R(.693,1.067))
for z in [.51,2.324]:box(6.863,-5.24,z,2.259,.073,.079,'62382a','wood')
for j in range(3):
    x=-.831-j*.347
    box(x,2.718,1.351,.238,.14,.376,'aaa99e','steel')
    pole(x,2.748,.019,1.293,.029,'b1afa3','steel')
    rod((x,2.774,1.397),(x,2.856,1.397),.081,S,'steel')
for x in (5.25,5.818,6.454,7.124,7.723,8.492):
    shrub(x,19.157,.339,.41)
for x in [8.076,8.325,8.558,8.749,8.965]:
    pole(x,19.192,.025,.176,.087,'806249','wood')
for y in [18.74,20.826]:shrub(13.133,y,.486,.56)
# Small pink flamingo ornament on the walkway fence
pink='f97792'
for a,b in [((6.28,3.97,1.11),(6.28,3.97,1.413)),((6.27,3.97,1.379),(6.502,3.97,1.476)),((6.502,3.97,1.476),(6.398,3.97,1.649)),((6.398,3.97,1.649),(6.503,3.97,1.708)),((6.503,3.97,1.708),(6.588,3.97,1.65))]:
    rod(a,b,.02,pink)
rod((6.091,3.97,1.35),(6.356,3.97,1.382),.027,pink,end=.106)
rod((6.356,3.97,1.382),(6.423,3.97,1.416),.107,pink,end=.03)
rod((6.588,3.97,1.65),(6.612,3.97,1.596),.018,B)
for x in [6.082,6.535]:
    for i in range(10):
        a=i*tau/10
        face([(x,3.966,1.163),(x+.109*cos(a),3.966,1.163+.109*sin(a)),(x+.119*cos(a+.565),3.966,1.163+.119*sin(a+.565))],['ff9584','feb41a','45c5b2','ef4758','76b945'][i%5])

# Slatted threshold under the double doors
box(6.638,-1.175,.052,.198,1.723,.032,'958b7c','steel')
for i in range(4):box(6.581+.04*i,-1.175,.072,.009,1.712,.009,'494544','steel')
# Irregular shoots and small flower clusters break up the clipped surfaces.
for x,y,r,h in [(12.78+i*.595,y,.452,.695) for y in np.arange(-6.18,1.101,.817) for i in (0,1)]+[(2.924,y,.36,.83) for y in (5.16,5.87,6.49,8.036,9.182,10.234,11.02,12.141,13.038,16.97,17.74,18.69)]:
    for j in range(165):
        a=R(0,tau);b=R(-.49,1)
        r1=r*(1-b**4)**.25*R(.9,1.101)
        p=V((x+r1*cos(a),y+r1*sin(a),h*(.532+.472*b)))
        n=V((cos(a+.71),sin(a+.71),R(-.2,1.1))).normalized()
        u=n.orthogonal().normalized()*R(.065,.121);v=n.cross(u)
        c=random.choice(['629633','578321','729c27','55802c','8db133'])
        face([p-u-v,p+u-v,p+u+v,p-u+v],c,'foliage',square,k=.578+.356*b)
        if x>12 and j%48==0 and b>.42:
            for t in range(5):
                d=(u*cos(t*tau/5)+v*sin(t*tau/5))*.23
                w=n.cross(d)*.58
                face([p,p+d-w,p+d*1.326,p+d+w],'e792c2')
# Hydrant bolts and shop hardware
for a in range(6):
    q=a*tau/6
    rod((10.329,.815+.061*cos(q),.596+.061*sin(q)),(10.369,.815+.061*cos(q),.596+.061*sin(q)),.009,'d2821d','steel',6)



def export():
    for key,(v,f,c,u) in batches.items():
        if key=='pinnae':
            for i,(x,y,z) in enumerate(v):v[i]=(min(16.22,max(-16.475,x)),min(22,max(-21.475,y)),z)
        if key=='foliage':
            for i,(x,y,z) in enumerate(v):v[i]=(min(15.699,max(-15.999,x)),min(21.499,max(-20.999,y)),max(.012,z))
        if key not in ('foliage','pinnae'):
            for x,y,z in v:
                if not (-16.001<=x<=15.701 and -21.001<=y<=21.501 and z>=-.201):
                    raise ValueError((key,x,y,z))
    material('letters',tex=np.ones((N,N),'f'),alpha=atlas[::-1,:,0]/255.)
    for key,(v,f,c,u) in batches.items():
        mesh=bpy.data.meshes.new(key);mesh.from_pydata(v,[],f);mesh.update()
        mesh.materials.append(materials[key])
        ob=bpy.data.objects.new(key,mesh);bpy.context.collection.objects.link(ob)
        mesh.uv_layers.new().data.foreach_set('uv',np.array(u,'f').ravel())
        color=mesh.color_attributes.new(name='Tint',type='BYTE_COLOR',domain='POINT')
        color.data.foreach_set('color',np.array(c,'f').ravel())
        mesh.color_attributes.active_color=color
    path=os.path.join(root,'site.glb')
    bpy.ops.export_scene.gltf(filepath=path,export_format='GLB',export_vertex_color='ACTIVE',export_all_vertex_colors=True,export_apply=True,export_yup=True)
    import json
    with open(path,'rb') as file:
        head=file.read(20);size=struct.unpack_from('<I',head,12)[0]
        data=json.loads(file.read(size));tail=file.read()
    for m in data['materials']:
        if m['name'] in ('letters','foliage','pinnae'):
            m.update(alphaMode='MASK',alphaCutoff=.42)
        m['doubleSided']=True
    raw=json.dumps(data,separators=(',',':')).encode()
    raw+=b' '*(-len(raw)%4)
    with open(path,'wb') as file:
        file.write(head[:8]+struct.pack('<II',20+len(raw)+len(tail),len(raw))+head[16:]+raw+tail)
    print('Output',os.path.getsize(path),data['meshes'][0]['primitives'][0])
export()












