"""Bonita Springs town. Blender -b --factory-startup --python scripts/blender/town.py -- bonita-springs
--jobs-part is zero-based. Each part computes the full manifest, part zero publishes it.
XY is represented by complex numbers in Blender space (imaginary north).
"""
import sys, math, cmath, json, random, time, struct, ctypes as ct
from pathlib import Path
from collections import defaultdict, Counter
from functools import lru_cache
import bpy
import numpy as np
from mathutils import Vector
from mathutils.geometry import tessellate_polygon

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
DATA = ROOT/'public/data'
REF = ROOT/'scripts/out/blender/ref34135'
sys.dont_write_bytecode = True
sys.path.insert(0,str(HERE))
import kit as k

SIZE = 240
WHITE = 'fffdf6'
PALETTE = 'ede2cb f6f0e4 e4c7a2 f8f6ec e7ddcd f3e5b0 ebba9d b6d5c7 bdd5df d2d4d1 e7d2ad eeeae1'.split()
ACCENT = '285965 36534b 526779 925640 626657 5a4537 316f74'.split()
stats = Counter()
lin = lru_cache(None)(k.lin)
def shade(c,s):
    return tuple(x*s for x in lin(c))
def xyz(p,h):
    return p.real,p.imag,h
def dot(a,b):
    return (a*b.conjugate()).real
def clamp(x,a,b):
    return max(a,min(x,b))
def ring(p):
    return [complex(x,-z) for x,z in zip(p[::2],p[1::2])]
def edges(p):
    return zip(p,p[1:]+p[:1])
def centre(p):
    total = 0
    c = 0j
    for a,b in edges(p):
        f = (a.conjugate()*b).imag
        total += f
        c += f*(a+b)
    return (c/(3*total) if total else p[0]),total/2
def plane(p,h,mat,col):
    if len(p)==4:
        k.face(mat,[xyz(a,h) for a in p],col)
    else:
        for tri in tessellate_polygon([[Vector(xyz(a,h)) for a in p]]):
            k.face(mat,[xyz(p[i],h) for i in tri],col)
def panel(a,b,lo,hi,col,mat='paint',uv=None):
    pts = [xyz(a,lo),xyz(b,lo),xyz(b,hi),xyz(a,hi)]
    if uv: k.decal(mat,pts,uv,col)
    else: k.face(mat,pts,col)
def slab(a,b,d,lo,hi,col,mat='paint',bottom=False):
    p=[a+d,b+d,b,a]
    for u,v in edges(p): panel(u,v,lo,hi,col,mat)
    plane(p,hi,mat,col)
    if bottom: plane(p[::-1],lo,mat,shade(col,.64))
def post(a,u,w,h,col,lo=0):
    v=u*w*.5
    for x,y in edges([a-v-v*1j,a+v-v*1j,a+v+v*1j,a-v+v*1j]):
        panel(x,y,lo,h,col)
def unit(p,u,h):
    n=-1j*u
    a,b=p-u*.46-n*.46,p+u*.46-n*.46
    slab(a,b,n*.92,h,h+.83,'798183','metal')
    slab(a-u*.03,b+u*.03,n*.95,h+.83,h+.91,'c4c7bc','metal')
    plane([p+u*z for z in (-.31-.31j,.31-.31j,.31+.31j,-.31+.31j)],h+.925,'metal','343d41')
    for i in range(4):
        v=u*1j**i
        panel(p-v*.38-v*.48j,p+v*.38-v*.48j,h+.12,h+.72,'485256','metal')

# Feed kit face batches directly to Blender's bundled encoder. One buffer view
# per stream per tile, local primitive indices. Keep positions in metres so
# the game's mesh transforms, culling bounds and UV repeats need no decoding.
EXT='EXT_meshopt_compression'
@lru_cache(None)
def encoder():
    from io_scene_gltf2.io.exp.meshopt import MeshoptEncoder
    opts={'gltf_meshopt_extension':EXT}
    MeshoptEncoder.load_library(opts)
    return opts['meshopt_encoder']

def export(path):
    lib=encoder()
    meshes=[]; mats=[]; nodes=[]; views=[]; acc=[]; binary=bytearray()
    streams=[[] for _ in range(5)]
    offsets=[0]*5
    tris=0
    for name,s in k.S.items():
        n=len(s.p)
        pos=np.array(s.p,'f')[:,[0,2,1]].copy()
        pos[:,2]*=-1
        pos=np.rint(pos*256)/256
        normal=np.array(s.n,'f')[:,[0,2,1]].copy()
        normal[:,2]*=-1
        normal=np.rint(normal*127).astype('i1')
        uv=np.array(s.uv,'f')
        uv[:,1]=1-uv[:,1]
        uv=np.rint(uv*256)/256
        if name in ('metal','paint'): uv.fill(0)
        col=np.rint(np.clip(np.array(s.c,'f'),0,1)*255).astype('u1')
        lengths=np.asarray(s.f)
        starts=np.cumsum(lengths)-lengths
        idx=np.empty((len(lengths),6),'I')
        idx[:]=starts[:,None]+[0,1,2,0,2,3]
        idx=idx.ravel() if lengths.min()==4 else idx.reshape(-1,3)[np.column_stack((np.ones(len(lengths),bool),lengths==4)).ravel()].ravel()
        tris+=len(idx)//3
        slot=len(mats)
        mats.append(dict(name='kit:'+name))
        nodes.append(dict(mesh=slot))
        first=len(acc)
        for i,(a,t,kind) in enumerate(zip((pos,normal,uv,col,idx),(5126,5120,5126,5121,5125),('VEC3','VEC3','VEC2','VEC4','SCALAR'))):
            if i in (1,3): a=np.pad(a,((0,0),(0,1)),constant_values=0 if i==1 else 255)
            entry=dict(bufferView=i,componentType=t,type=kind,count=len(a),byteOffset=offsets[i])
            if i==0: entry.update(min=a.min(0).tolist(),max=a.max(0).tolist())
            if i in (1,3): entry['normalized']=True
            acc.append(entry)
            streams[i].append(a)
            offsets[i]+=a.nbytes
        attrs=dict(POSITION=first,NORMAL=first+1,TEXCOORD_0=first+2,COLOR_0=first+3)
        meshes.append(dict(primitives=[dict(material=slot,attributes=attrs,indices=first+4)]))
    virtual=0
    for i,parts in enumerate(streams):
        a=np.ascontiguousarray(np.concatenate(parts))
        stride=a.strides[0]
        if i==4:
            size=lib.encodeIndexBufferBound(len(a),int(a.max())+1)
            dst=ct.create_string_buffer(size)
            used=lib.encodeIndexBuffer(dst,size,a.ctypes.data,len(a))
        else:
            size=lib.encodeVertexBufferBound(len(a),stride)
            dst=ct.create_string_buffer(size)
            used=lib.encodeVertexBuffer(dst,size,a.ctypes.data,len(a),stride)
        assert used
        ext=dict(buffer=0,byteOffset=len(binary),byteLength=used,byteStride=stride,count=len(a),mode='TRIANGLES' if i==4 else 'ATTRIBUTES')
        view=dict(buffer=1,byteOffset=virtual,byteLength=a.nbytes,extensions={EXT:ext})
        if i!=4: view['byteStride']=stride
        views.append(view)
        virtual+=a.nbytes
        binary.extend(dst.raw[:used])
        binary.extend(bytes(-used%4))
    doc=dict(asset=dict(version='2.0'),scene=0,scenes=[dict(nodes=list(range(len(nodes))))],nodes=nodes,meshes=meshes,materials=mats,accessors=acc,bufferViews=views,
             buffers=[dict(byteLength=len(binary)),dict(byteLength=virtual,extensions={EXT:dict(fallback=True)})],extensionsUsed=[EXT,'KHR_mesh_quantization'],extensionsRequired=[EXT,'KHR_mesh_quantization'])
    raw=json.dumps(doc,separators=(',',':')).encode()
    raw+=b' '*(-len(raw)%4)
    path.write_bytes(struct.pack('<4sIII4s',b'glTF',2,len(raw)+len(binary)+28,len(raw),b'JSON')+raw+struct.pack('<I4s',len(binary),b'BIN\0')+binary)
    k.S.clear()
    return tris


def roof_type(c):
    r,g,b=bytes.fromhex(c.lstrip('#'))
    if r-g>18 and g-b>5: return 'tileroof'
    if min(r,g,b)>166 or min(g,b)>r+10: return 'metalroof'
    return 'shingle'

def layout(b,p,origin):
    w=b.get('w')
    if w:
        u=cmath.exp(-1j*w[0])
        wings=[(complex(x,-y)-origin,l,d,r) for x,y,l,d,r in np.array(w[1:]).reshape(-1,5).tolist()]
    else:
        e=max((v-a for a,v in edges(p)),key=abs)
        u=e/abs(e)
        q=[a/u for a in p]
        x,X=min(a.real for a in q),max(a.real for a in q)
        y,Y=min(a.imag for a in q),max(a.imag for a in q)
        wings=[(u*complex(x+X,y+Y)/2,X-x,Y-y,b.get('rh',min(X-x,Y-y)*.13))]
    return u,wings

def roof(b,p,eave,u,wings,mat,col,wall,shed,shop,over):
    if shed and len(wings)>1: wings=wings[:1]
    if mat=='flatroof':
        plane(p,eave-.26,mat,col)
        for a,v in edges(p):
            d=(v-a)/abs(v-a)*.095
            panel(v+d*1j,a+d*1j,eave-.28,eave,'bfbab0')
            plane([a,v,v+d*1j,a+d*1j],eave,'metal',WHITE)
            panel(a,v,eave,eave+.075,WHITE)
        if not shed:
            c,l,d,_=wings[0]
            unit(c,u,eave-.26)
            if shop and l>12: unit(c+u*3,u,eave-.26)
        return
    # Deck closes slivers that the half-metre rectangle fit leaves on bays.
    plane(p,eave-.065,mat,col)
    for j,(c,l,d,rise) in enumerate(wings):
        t=u
        if d>l: l,d,t=d,l,u*1j
        a=l*.5+over
        h=d*.5+over
        z=eave+.13+j*.016
        peak=z+max(.2,rise-.13)
        def P(x,y): return c+t*complex(x,y)
        corners=[P(-a,-h),P(a,-h),P(a,h),P(-a,h)]
        ends=[]
        for side in (-1,1):
            # An end buried in a cross wing is hipped to avoid a slice of
            # vertical gable showing through the neighbouring slope.
            end=P(side*(a-.18),0)
            buried=any(i!=j and abs(dot(end-q,u))<w/2+.55 and abs(dot(end-q,u*1j))<f/2+.55 for i,(q,w,f,_) in enumerate(wings))
            hip=b.get('r',2)!=1 or buried
            ends.append(P(side*(a-min(h,a-.04) if hip else a),0))
        left,right=ends
        for i,(s,v) in enumerate(edges(corners)):
            top=[[right,left],[right],[left,right],[left]][i]
            axis=(v-s)/abs(v-s)
            isgable=len(top)==1 and abs(dot(top[0]-s,axis*1j))<.01
            if isgable:
                # Inset the gable face and run rake trim out along the roof.
                m=top[0]
                shift=axis*1j*over
                k.face('siding',[xyz(s+shift,eave-.05),xyz(v+shift,eave-.05),xyz(m+shift,peak)],wall)
                for A,B,H,J in [(s,m,z,peak),(m,v,peak,z)]:
                    k.face('paint',[xyz(A,H-.16),xyz(B,J-.16),xyz(B,J),xyz(A,H)],WHITE)
                    k.face('paint',[xyz(A,H-.16),xyz(A+shift,H-.16),xyz(B+shift,J-.16),xyz(B,J-.16)],'d4d0c6')
            else:
                pts=[xyz(s,z),xyz(v,z)]+[xyz(m,peak) for m in top]
                scale=k.TILE[mat]
                uv=[(dot(complex(x,y)-s,axis)/scale,math.hypot(dot(complex(x,y)-s,axis*1j),r-z)/scale) for x,y,r in pts]
                k.face(mat,pts,col,uv)
            panel(s,v,z-.19,z-.04,'d6d3c9')
            panel(s,v,z-.04,z,WHITE)
        plane(corners[::-1],z-.19,'paint','c5c2b9')

def cage(data,origin):
    x,z,deg,w,d,h=data
    c=complex(x,-z)-origin
    u=cmath.exp(-1j*math.radians(deg))
    col='51483d' if int(x*17)%3 else WHITE
    e=max(2.2,h-.9)
    corners=[c+u*complex(a*w/2,b*d/2) for a,b in [(-1,-1),(1,-1),(1,1),(-1,1)]]
    cap=[]
    for a,b in edges(corners):
        v=(b-a)/abs(b-a)
        n=-1j*v
        A=a+(v-n)*1.05
        B=b-(v+n)*1.05
        cap.append(A)
        count=max(2,round(abs(b-a)/2.15))
        panel(a,b,0,e,WHITE,'screen',(0,0,count,2))
        k.face('screen',[xyz(a,e),xyz(b,e),xyz(B,h),xyz(A,h)],WHITE)
        for j in range(count):
            t=j/count
            q=a+(b-a)*t
            post(q,v,.052,e,col)
            k.beam('paint',xyz(q,e),xyz(A+(B-A)*t,h),.05,.05,col)
        for H in (.93,e): panel(a+n*.025,b+n*.025,H-.065,H,col)
        k.beam('paint',xyz(A,h),xyz(B,h),.06,.06,col)
    plane(cap,h,'screen',WHITE)
    for j in range(1,max(2,round(w/2))):
        t=j/max(2,round(w/2))
        k.beam('paint',xyz(cap[0]+(cap[1]-cap[0])*t,h),xyz(cap[3]+(cap[2]-cap[3])*t,h),.05,.05,col)

def window(P,x,y,lo,hi,kind,accent,shutters):
    # Four bevel faces between the proud casing and inset sash.
    frame='edece5' if kind!='shopglass' else '555d60'
    c=accent if kind in ('garage','door') else WHITE
    uv=(x/9,0,y/9,1) if kind=='shopglass' else (0,0,1,1)
    k.decal(kind,[P(x,lo,-.09),P(y,lo,-.09),P(y,hi,-.09),P(x,hi,-.09)],uv,c)
    rect=[(x,lo),(y,lo),(y,hi),(x,hi)]
    outer=[(x-.072,lo-.062),(y+.072,lo-.062),(y+.072,hi+.072),(x-.072,hi+.072)]
    for i,(a,b) in enumerate(rect):
        f,g=rect[i-1]
        k.face('paint',[P(f,g,.038),P(a,b,.038),P(a,b,-.09),P(f,g,-.09)],shade(frame,.57))
        k.face('paint',[P(*outer[i-1],.038),P(*outer[i],.038),P(a,b,.038),P(f,g,.038)],frame)
    def strip(a,b,l,h,d,col):
        k.face('paint',[P(a,l,d),P(b,l,d),P(b,h,d),P(a,h,d)],col)
    if kind in ('glass','shopglass'):
        m=(x+y)*.5
        if y-x>1.65: strip(m-.024,m+.024,lo,hi,-.054,frame)
        if hi-lo<1.85 or kind=='shopglass':
            level=lo+(hi-lo)*(.78 if kind=='shopglass' else .48)
            strip(x,y,level-.021,level+.021,-.042,frame)
        if lo>.4 and kind=='glass':
            strip(x-.115,y+.115,lo-.078,lo,.136,'e2ded3')
            k.face('paint',[P(x-.115,lo,.136),P(y+.115,lo,.136),P(y+.115,lo,0),P(x-.115,lo,0)],WHITE)
            if shutters:
                for a in (x-.41,y+.09):
                    k.decal('battens',[P(a,lo,.044),P(a+.32,lo,.044),P(a+.32,hi,.044),P(a,hi,.044)],(0,0,.26,.7),accent)
    if kind=='door': strip(y-.16,y-.09,lo+.92,lo+1.04,-.05,'d1ac65')


def frontage(p,origin,roads,drives):
    A,D,L,W=roads
    pts=np.array([(a+b)*.5+origin for a,b in edges(p)])
    near=pts.mean()-A
    mask=abs(near)<100+L
    if not mask.any(): mask=slice(None)
    delta=pts[:,None]-A[mask]
    along=np.clip((delta*D[mask].conj()).real,0,L[mask])
    path=along*D[mask]-delta
    length=abs(path)
    ns=np.array([-1j*(b-a)/abs(b-a) for a,b in edges(p)])
    score=length-W[mask]+12*(1-(path*ns[:,None].conj()).real/np.maximum(length,.01))
    cost=score.min(1)
    drive={}
    for i,(a,v) in enumerate(edges(p)):
        l=abs(v-a)
        if l<2.1: cost[i]+=30
        if l<3.7: continue
        t=(v-a)/l
        for q,n,w in drives:
            x=dot(q-origin-a,t)
            if 0<x<l and abs(dot(q-origin-a,t*1j))<.16 and dot(-1j*t,n)>.97:
                drive[i]=(x,w)
    return cost,ns,drive

def build(index,b,p,area,origin,roads,drives):
    rng=random.Random(index*7109+73)
    choose=rng.choice
    p=[a-origin for a,v in edges(p) if abs(a-v)>.001]
    if area<0: p.reverse()
    area=abs(area)
    t,wings=layout(b,p,origin)
    c,l,d,r=wings[0]
    shop=b.get('use') in ('retail','office','civic','hotel') and area>72
    shed=area<54 and not shop
    flat=b.get('r')==0 or (not b.get('w') and len(p)>10)
    total=b.get('h',3.2*b.get('lv',1)+1)
    eave=max(2.12 if shed else 2.59,total-(0 if flat else b.get('rh',r)))
    mobile=not shop and not shed and eave<4.35 and max(l,d)>12 and min(l,d)<7.5 and max(l,d)>2.38*min(l,d) and area<175
    kind='shed' if shed else 'shop' if shop else 'mobile' if mobile else 'house'
    stats[kind]+=1
    wall=b.get('c') or choose(PALETTE)
    accent=b.get('trim') or choose(ACCENT)
    material='siding' if mobile or shed or (not shop and rng.random()<.24) else 'stucco'
    rc=b.get('rc','a5a3a0')
    mat='metalroof' if mobile else 'flatroof' if flat else roof_type(rc)
    stats[mat]+=1
    roof(b,p,eave,t,wings,mat,rc,wall,shed,shop,rng.uniform(.45,.58))
    cost,ns,drive=frontage(p,origin,roads,drives)
    lengths=[abs(a-v) for a,v in edges(p)]
    garage=None
    if drive and not (mobile or shop or shed):
        i=min(drive,key=lambda i:cost[i])
        x,w=drive[i]
        width=4.94 if w>=4.4 and lengths[i]>5.6 else 2.76
        x=clamp(x,width/2+.33,lengths[i]-width/2-.33)
        garage=(i,x-width/2,x+width/2)
        stats['garage']+=1
    runs=[]
    for i,L in enumerate(lengths):
        if garage and i==garage[0]:
            runs.extend([(i,0,garage[1]),(i,garage[2],L)])
        else: runs.append((i,0,L))
    front,a,v=min(runs,key=lambda s:cost[s[0]]+100*(s[2]-s[1]<1.85)-.14*min(12,s[2]-s[1]))
    face=ns[front]
    door=a+(v-a)*choose([.25,.5,.5,.75])
    door=clamp(door,a+.93,v-.93)
    side=max(range(len(p)),key=lambda i:min(lengths[i],12)-abs(dot(ns[i],face))*9-25*(i in drive))
    levels=1 if shed else 2 if eave>5.5 or b.get('lv',1)>1 else 1
    step=eave/levels
    shutters=not shop and rng.random()<.36
    glass=choose([1.16,1.38,1.52,1.93])
    base=.46 if mobile else .14
    limit=2 if shed else max(7,min(15,21-len(p)//2-2*len(wings)))
    used=0
    order=sorted(range(len(p)),key=lambda i:(i!=front,i not in drive,cost[i]))
    for i in order:
        A,B=p[i],p[(i+1)%len(p)]
        L=lengths[i]
        u=(B-A)/L
        n=-1j*u
        def Q(x,d=0): return A+u*x+n*d
        def P(x,h,d=0): return xyz(Q(x,d),h)
        def fill(x,y,h,H):
            if y-x<.001 or H-h<.001: return
            t=k.TILE[material]
            def tone(z):
                return shade(wall,1-.17*z/eave)
            k.decal(material,[P(x,h),P(y,h),P(y,H),P(x,H)],(x/t,h/t,y/t,H/t),[tone(h),tone(h),tone(H),tone(H)])
        facing=dot(n,face)
        if not shed:
            if garage and i==garage[0]:
                _,g0,g1=garage
                panel(A,Q(g0),-.24,base,shade(wall,.64))
                panel(Q(g1),B,-.24,base,shade(wall,.64))
                panel(Q(g0),Q(g1),-.24,.025,shade(wall,.64))
            else: panel(A,B,-.24,base,shade(wall,.64))
            if mobile: panel(Q(0,.024),Q(L,.024),0,base,WHITE,'lattice',(0,0,L,base))
            if L>2 and (material=='siding' or facing>.6):
                for x in (.015,L-.135): panel(Q(x,.017),Q(x+.12,.017),base,eave-.07,WHITE)
        for level in range(levels):
            low=step*level+(base if not level else 0)
            high=step*(level+1)
            if not level and shed: low=-.24
            if level+1==levels and mat!='flatroof': high-=.056
            ops=[]
            spaces=[(0,L)]
            if not level and garage and i==garage[0]:
                _,x,y=garage
                ops.append((x,y,.025,2.28,'garage'))
                spaces=[(0,x),(y,L)]
            if not level and i==front and v-a>=1.85:
                x,y=door-.52,door+.52
                ops.append((x,y,base,base+min(2.14,high-base-.14),'shopglass' if shop else 'door'))
                spaces.remove((a,v))
                margin=min(1.32,door-a-.09,v-door-.09)
                spaces.extend([(a,door-margin),(door+margin,v)])
                if not shed and not shop:
                    h=min(high-.09,base+2.41)
                    depth=rng.uniform(1.05,1.62)
                    style=index%5
                    radius=.095 if style in (0,3) else .064
                    if mobile:
                        for j in (1,2):
                            slab(Q(door-.71,depth+(j-1)*.32),Q(door+.71,depth+(j-1)*.32),n*.32,-.04,base-j*.153,'c8bca8','concrete')
                    slab(Q(door-margin),Q(door+margin),n*depth,-.14,base,'c8bca8','concrete')
                    slab(Q(door-margin),Q(door+margin),n*depth,h-.145,h,WHITE,'paint',True)
                    for s in (-1,1):
                        loc=Q(door+s*(margin-.13),depth-.135)
                        post(loc,u,2*radius,h-.145,WHITE,base)
                        if style==0: post(loc,u,.245,.85,wall,base)
                    if style in (1,2,4) and not mobile:
                        peak=h+margin*(.39 if style==2 else .28)
                        a0,a1=door-margin,door+margin
                        k.face('siding',[P(a0,h,depth),P(a1,h,depth),P(door,peak,depth)],wall)
                        for x,y,H,J in [(a0,door,h,peak),(door,a1,peak,h)]:
                            k.face(mat,[P(x,H,depth+.075),P(y,J,depth+.075),P(y,J),P(x,H)],rc)
                            k.face('paint',[P(x,H-.09,depth+.075),P(y,J-.09,depth+.075),P(y,J,depth+.075),P(x,H,depth+.075)],WHITE)
            if not shed:
                for start,end in spaces:
                    span=end-start
                    storefront=shop and facing>.48 and not level
                    count=min(6 if storefront else 4,int((span+.5)/(2.85 if facing>.6 else 4.05)))
                    if span<2.08: continue
                    for j in range(count):
                        if used>=limit: break
                        m=start+span*(j+.5)/count
                        slider=facing<-.65 and not level and j==0 and span>4.3
                        width=min(span/count-.76,3.4 if storefront else 2.6 if slider else glass if facing>.6 else 1.24)
                        if storefront: width=span/count-.36
                        hi=min(high-(.38 if flat else .19),low+(2.65 if storefront else 2.12))
                        lo=low+(.03 if slider else .18 if storefront else choose([.65,.84]) if facing>.6 else .94)
                        if hi-lo>.62 and width>.69:
                            ops.append((m-width/2,m+width/2,lo,hi,'shopglass' if storefront else 'glass'))
                            used+=1
            start=0
            for x,y,h,H,typ in sorted(ops):
                fill(start,x,low,high)
                fill(x,y,low,h)
                fill(x,y,H,high)
                color=choose([WHITE,'e6dac7','d1d4d0']) if typ=='garage' else accent
                window(P,x,y,h,H,typ,color,shutters and facing>.6 and x>.47 and y<L-.47)
                start=y
            fill(start,L,low,high)
        if shop and facing>.64 and L>3 and b.get('awn')!='none':
            height=min(step-.14,3.2)
            slab(Q(.12),Q(L-.12),n*1.32,height-.19,height,accent,'paint',True)
        if i==side and not shed and L>3:
            unit(Q(L*.47,.68),u,0)
            slab(Q(L*.47+.72),Q(L*.47+1.06),n*.16,1.06,1.58,'a5aca9','metal')
        if mobile and i==max(range(len(p)),key=lambda j:lengths[j]-8*abs(dot(ns[j],face))):
            span=min(6,L-.36)
            start=.18 if dot(u,face)<0 else L-span-.18
            h=min(eave-.14,2.62)
            slab(Q(start),Q(start+span),n*2.96,h-.14,h,WHITE,'metalroof',True)
            for j in range(3): post(Q(start+.1+j*(span-.2)/2,2.83),u,.095,h-.14,WHITE)
    return kind


def grid(name,key):
    path=REF/(name+'.npz')
    if not path.exists(): return None
    with np.load(path) as f:
        half=float(f['half'])
        data=f[key]
    def sample(p):
        scale=len(data)/(2*half)
        return data[np.clip(((half-p.imag)*scale).astype(int),0,len(data)-1),np.clip(((half+p.real)*scale).astype(int),0,len(data)-1)]
    return sample

def prepare(city):
    raw=json.loads((DATA/'cities'/(city+'.json')).read_text('utf8'))
    survey=DATA/'lee'/(city+'.json')
    boxes=[[12,-405.5,43.7,-363]]
    for file in (HERE/'sites').glob('*/site.json'):
        boxes+=json.loads(file.read_text('utf-8-sig'))['boxes']
    # A shop whose own site is not modelled yet stays with the game's generator, which hangs its surveyed signs.
    shops=set(); lat0,lon0=raw['center']; kx=111320*math.cos(math.radians(lat0))
    if survey.exists():
        for q in json.loads(survey.read_text('utf8')).get('shops',[]):
            x,z=(q['at'][1]-lon0)*kx,(lat0-q['at'][0])*110540; best=(12,None)
            for i,o in enumerate(raw['buildings']):
                P=np.array(o['p'],float).reshape(-1,2)
                if abs(P-[x,z]).min(0).max()>90: continue
                E=np.roll(P,-1,0)-P; t=np.clip((([x,z]-P)*E).sum(1)/np.maximum((E*E).sum(1),1e-9),0,1); best=min(best,(float(np.hypot(*(P+E*t[:,None]-[x,z]).T).min()),i),key=lambda v:v[0])
            if best[1] is not None: shops.add(best[1])
    def skip(c):
        return any(x<=c.real<=X and z<=-c.imag<=Z for x,z,X,Z in boxes)
    def key(c): return f'{math.floor(c.real/SIZE)}_{math.floor(-c.imag/SIZE)}'
    buildings=raw['buildings']
    shapes=[ring(b['p']) for b in buildings]
    mid,area=zip(*(centre(p) for p in shapes))
    tiles=defaultdict(list)
    cages=defaultdict(list)
    for i,c in enumerate(mid):
        if not skip(c) and i not in shops: tiles[key(c)].append(i)
    for row in np.array(raw.get('cages',[])).reshape(-1,6).tolist():
        c=complex(row[0],-row[1])
        if not skip(c):
            cages[key(c)].append(row)
            tiles.setdefault(key(c),[])
    if survey.exists():
        lat,lon=raw['center']
        for look in json.loads(survey.read_text('utf8')).get('buildings',[]):
            y,x=look['at']
            q=111320*complex((x-lon)*math.cos(math.radians(lat)),y-lat)
            for i in np.argsort(abs(np.array(mid)-q))[:18]:
                if sum((a.imag>q.imag)!=(b.imag>q.imag) and q.real<a.real+(b.real-a.real)*(q.imag-a.imag)/(b.imag-a.imag) for a,b in edges(shapes[i]))%2:
                    buildings[i].update({k:v for k,v in look.items() if k not in ('at','p')})
                    break
    roads=[(a,(b-a)/abs(b-a),abs(b-a),r['w']/2) for r in raw['roads'] if r['c']!=7 and not r.get('br') for a,b in zip(ring(r['p']),ring(r['p'])[1:]) if a!=b]
    drives=[(complex(x,-z),cmath.exp(-1j*math.radians(angle)),w) for x,z,angle,w,_,_ in np.array(raw.get('drives',[])).reshape(-1,6)]
    return tiles,cages,buildings,shapes,mid,area,tuple(map(np.array,zip(*roads))),drives

def main(args):
    start=time.monotonic()
    city=args[0]
    part,n=map(int,args[args.index('--jobs-part')+1].split('/')) if '--jobs-part' in args else (0,1)
    assert 0<=part<n
    selected={s for s in args[1:] if '_' in s}
    out=DATA/'blender'/city/'town'
    out.mkdir(parents=True,exist_ok=True)
    tiles,cages,buildings,shapes,mid,area,roads,drives=prepare(city)
    if selected-set(tiles): raise ValueError(selected-set(tiles))
    height=grid('height','h')
    aerial=grid('aerial','rgbn')
    k.begin()
    counts=defaultdict(list)
    for name in sorted(selected or tiles)[part::n]:
        col,row=map(int,name.split('_'))
        origin=SIZE*complex(col,-row)
        nearby=[d for d in drives if abs(d[0]-origin-120+120j)<250]
        for i in tiles[name]:
            b=buildings[i]
            # Map values are already vegetation-filtered aerial/lidar estimates.
            # Sample a small central patch for missing or suspect measurements.
            q=mid[i]+np.array([0,1,-1,1j,-1j])
            if height and (not b.get('h') or 'r' not in b):
                h=float(np.median(height(q)))
                if 2.5<h<16: b['h']=round(h,1)
            if aerial and (not b.get('rc') or max(bytes.fromhex(b['rc']))<85):
                rgb=np.median(aerial(q)[:,:3],axis=0)
                if min(rgb)>78: b['rc']=bytes((rgb*.86).astype('u1')).hex()
            before=sum(len(s.p)-2*len(s.f) for s in k.S.values())
            kind=build(i,b,shapes[i],area[i],origin,roads,nearby)
            counts[kind].append(sum(len(s.p)-2*len(s.f) for s in k.S.values())-before)
        for data in cages[name]: cage(data,origin)
        file=out/(name+'.glb')
        stats['tris']+=export(file)
        stats['bytes']+=file.stat().st_size
        stats['tiles']+=1
        stats['cages']+=len(cages[name])
        if stats['tiles']%15==0: print(name,stats,flush=True)
    if part==0:
        (out/'index.json').write_text(json.dumps(dict(size=SIZE,tiles=tiles),separators=(',',':')))
    for kind,values in counts.items():
        print(kind,np.percentile(values,[0,10,50,90,100]),sum(x>900 for x in values),sum(x<250 for x in values))
    print(stats,time.monotonic()-start,flush=True)

if __name__=='__main__': main(sys.argv[sys.argv.index('--')+1:])



