"""Build one data-driven frontage. blender -b --factory-startup --python street.py -- site [--preview all]
Positions are absolute game x,z. Geometry below uses complex east + north*i.
Facades read left to right from outside, levels from the bottom up. Angles in
degrees CCW about up except for the map's native w format (radians).
"""
import sys, json, random, math, cmath, time
from pathlib import Path
from mathutils import Vector
from mathutils.geometry import tessellate_polygon

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.dont_write_bytecode = True
sys.path.insert(0, str(HERE))
import kit as k
import town
from town import xyz, ring, edges, centre, dot

WHITE, BLACK, STEEL = 'fffefa', '22292a', 'adb5b4'
rand = random.uniform
def pos(x,z): return complex(x,-z)
def xy(p): return p.real,p.imag
def unit(d): return d/abs(d)
def angle(deg): return cmath.exp(1j*math.radians(deg))
def warn(*args): print('WARNING',*args)
def contains(boxes,p):
    return any(x<p.real<X and z<-p.imag<Z for x,z,X,Z in boxes)

def inside(p,q):
    return sum((a.imag>q.imag)!=(b.imag>q.imag) and
               q.real<a.real+(b.real-a.real)*(q.imag-a.imag)/(b.imag-a.imag)
               for a,b in edges(p))%2

def road_segments(raw,areas):
    for road in raw['roads']:
        points=ring(road['p'])
        r=road['w']/2+.301
        for a,b in zip(points,points[1:]):
            if b.imag>a.imag: a,b=b,a
            if any(-a.imag<=Z+r and -b.imag>=z-r and max(a.real,b.real)>=x-r
                   and min(a.real,b.real)<=X+r for x,z,X,Z in areas):
                yield a,b,r

def cut(areas,roads,tolerance):
    # Sweep half-metre bands. Intersect the band with each capsule's
    # rectangular spine and its two round ends, projecting onto X.
    strips=[]
    for x,z,X,Z in areas:
        while z<Z:
            end=min(Z,z+.5)
            ranges=[(x,X)]
            for a,b,r in roads:
                if -a.imag>end+r or -b.imag<z-r: continue
                xs=[]
                for p in (a,b):
                    d=max(0,z+p.imag,-p.imag-end)
                    if d<=r:
                        t=math.sqrt(r*r-d*d)
                        xs.extend([p.real-t,p.real+t])
                if a!=b:
                    n=unit(b-a)*1j*r
                    for p,q in edges([a+n,b+n,b-n,a-n]):
                        if z<=-p.imag<=end: xs.append(p.real)
                        for h in (z,end):
                            if (-p.imag<h)!=(-q.imag<h):
                                xs.append((p+(q-p)*((h+p.imag)/(p.imag-q.imag))).real)
                if not xs: continue
                l,h=min(xs),max(xs)
                ranges=[pair for u,v in ranges for pair in ((u,min(l,v)),(max(h,u),v))
                        if pair[1]-pair[0]>=.65]
            for u,v in ranges:
                strips.append((math.ceil(u*100)/100,z,math.floor(v*100)/100,end))
            z=end
    boxes=[]
    for a,z,b,Z in sorted(strips,key=lambda s:s[1]):
        for box in reversed(boxes):
            l,t,h,e,A,B=box
            if e==z and max(l,a)-min(A,a)<=tolerance and max(B,b)-min(h,b)<=tolerance and min(h,b)-max(l,a)>.6:
                box[:]=max(l,a),t,min(h,b),Z,min(A,a),max(B,b)
                break
        else: boxes.append([a,z,b,Z,a,b])
    return [b[:4] for b in boxes if b[3]-b[1]>=1]

def beam(a,b,w,h,c=WHITE,m='paint'):
    k.beam(m,a,b,w,h,c)
def bar(a,b,z,w,h,c=WHITE,m='paint'):
    beam(xyz(a,z),xyz(b,z),w,h,c,m)
def pole(p,z,h,w,c=BLACK,m='metal',n=8):
    k.cylinder(m,xyz(p,z),xyz(p,h),w/2,c,n)
def block(p,u,w,d,z,h,c=WHITE,m='paint'):
    x,y=xy(p)
    k.box(m,(x-w/2,y-d/2,z),(x+w/2,y+d/2,h),c,rot=cmath.phase(u),skip='b' if z<=0 else '')
def plane(p,h,m,c):
    if centre(p)[1]<0: p=p[::-1]
    for tri in tessellate_polygon([[Vector(xyz(q,h)) for q in p]]):
        k.face(m,[xyz(p[i],h) for i in tri],c)
def rect(data):
    if len(data)!=4: return ring(data)
    x,z,X,Z=data
    return [pos(x,Z),pos(X,Z),pos(X,z),pos(x,z)]

SURFACE={'asphalt':('asphalt',.004),'concrete':('concrete',.016),
         'brick':('brickpave',.028),'lawn':('grass',.04),'mulch':('mulch',.052),
         'walk':('concrete',.064),'apron':('concrete',.076),'crossing':('brickpave',.088)}

def ground(item):
    kind,data,*args=item
    opt=args[0] if args else {}
    points=ring(data)
    if kind=='parking':
        a,b=points
        count=opt['count']
        step=(b-a)/count
        d=unit(step)*angle(opt.get('angle',90))
        depth=opt.get('depth',5)
        for i in range(count+1):
            q=a+step*i
            bar(q,q+d*depth,.101,.09,.008)
            if i<count and opt.get('stops',True):
                k.inst('wheelstop',*xy(q+step*.5+d*(depth-.7)),cmath.phase(d)-math.pi/2,z=.03)
        return
    m,h=SURFACE.get(kind,SURFACE['mulch'])
    c=opt.get('c',WHITE)
    if kind in ('walk','strip'):
        if kind=='strip': m,h=SURFACE[opt.get('mat','mulch')]
        width=opt.get('width',1.85)
        normals=[unit(b-a)*1j for a,b in zip(points,points[1:])]
        offsets=[]
        for l,r in zip([normals[0]]+normals,normals+[normals[-1]]):
            offsets.append((l+r)*(.5*width/(1+dot(l,r))))
        for i,(a,b) in enumerate(zip(points,points[1:])):
            n,o=offsets[i:i+2]
            plane([a-n,b-o,b+o,a+n],h,m,c)
            count=max(1,round(abs(b-a)/1.9)) if kind=='walk' else 0
            for j in range(count):
                t=j/count
                q=a+t*(b-a)
                v=n+t*(o-n)
                bar(q-v,q+v,h+.003,.017,.004,'999687')
    else:
        p=rect(data)
        plane(p,h,m,c)
        if opt.get('curb',kind=='mulch'):
            for a,b in edges(p): bar(a,b,.079,.14,.08,'eee8db','concrete')

def kerbs(areas):
    """A poured kerb along every carriageway, open at junctions, and lawn behind it up to the first box."""
    def free(q): return all(abs(q-a-max(0,min(1,dot(q-a,b-a)/(abs(b-a)**2 or 1)))*(b-a))>r-.34 for a,b,r in roads)
    for a,b,r in roads:
        if a==b: continue
        r-=.28   # road_segments adds the kerb's width
        u=unit(b-a)
        count=max(1,math.ceil(abs(b-a)/1.5))
        for side in (1,-1):
            n=u*1j*side
            for i in range(count):
                l,h=a+(b-a)*i/count,a+(b-a)*(i+1)/count
                if side<0: l,h=h,l
                mid=(l+h)/2
                if not contains(areas,mid+n*(r+.3)) or not all(free(q+n*(r+.12)) for q in (l,mid,h)): continue
                P=lambda q,d,z: xyz(q+n*(r+d),z)
                k.face('concrete',[P(h,.02,-.21),P(l,.02,-.21),P(l,.04,.02),P(h,.04,.02)],'d3cdbf')
                k.face('concrete',[P(h,.04,.02),P(l,.04,.02),P(l,.19,.024),P(h,.19,.024)],'e2dccf')
                if free(mid+n*(r+1.2)): k.face('grass',[P(h,.19,-.011),P(l,.19,-.011),P(l,1.5,-.011),P(h,1.5,-.011)],WHITE)

def lantern(p,h,c=BLACK):
    for z,w in ((0,.19),(.32,.32)):
        pole(p,h+z,h+z+.045,w,c,n=6)
    k.tube('light',[xyz(p,h+.04),xyz(p,h+.32)],[.082,.136],'fff3cc',6)
    for j in range(4):
        u=1j**j
        beam(xyz(p+.082*u,h),xyz(p+.14*u,h+.34),.021,.021,c)
    k.tube('metal',[xyz(p,h+.36),xyz(p,h+.49)],[.205,.034],c,6,True)

def railing(a,b,z,h,c=WHITE):
    for v in (.09,h): bar(a,b,z+v,.055,.05,c)
    count=math.ceil(abs(b-a)/.17)
    for i in range(count+1):
        q=a+(b-a)*i/count
        w=.05 if i in (0,count) else .024
        beam(xyz(q,z),xyz(q,z+h),w,w,c)

def arch(P,x,y,z,H,d,c):
    # Curved intrados, faces and recessed jambs across an open arcade.
    r=(y-x)/2
    rise=min(r,.35*(H-z))
    last=None
    for j in range(17):
        t=j*math.pi/16
        b=(x+y)/2-r*math.cos(t)
        h=H-rise+rise*math.sin(t)
        if last:
            a,l=last
            for depth in (0,d):
                pts=[P(a,l,depth),P(b,h,depth),P(b,H+.08,depth),P(a,H+.08,depth)]
                k.face('stucco',pts if depth==d else pts[::-1],c)
            k.face('stucco',[P(a,l,d),P(a,l),P(b,h),P(b,h,d)],c)
        last=b,h
    for a in (x,y):
        beam(P(a,z,d/2),P(a,H-rise,d/2),d,d,c,'stucco')
        beam(P(a-.17,H-rise,d/2),P(a+.17,H-rise,d/2),d+.08,.12,c)

def bays(row):
    for item in row:
        b={'type':item} if isinstance(item,str) else item
        for _ in range(b.get('repeat',1)):
            if 'bays' in b: yield from bays(b['bays'])
            else: yield b

def facade(A,B,z,H,row,b,tag):
    L,P=k._local(xy(A),xy(B))
    u=unit(B-A)
    def Q(x,t=0): return A+u*(x-1j*t)
    trim=b.get('trim',WHITE)
    openings=[]
    bayspec=list(bays(row))
    span=sum(o.get('span',1) for o in bayspec) or 1
    end=0
    for o in bayspec:
        kind=o['type']
        if kind not in ('blank','window','double-hung','storefront','entry','door','garage',
                        'arch','arcade','loggia','balcony','awning','hood','lamp','sign'):
            raise ValueError((tag,'unknown bay',kind))
        pitch=L*o.get('span',1)/span
        mid=end+pitch/2
        end+=pitch
        if kind=='blank': continue
        shop=kind in ('storefront','arcade','loggia','entry')
        door=kind in ('entry','door','garage')
        wide=shop or kind in ('arch','garage','awning','sign')
        width=o.get('width',pitch-.3 if wide else min(pitch-.45,1.15 if door else 1.42))
        lo=z+o.get('sill',.11 if door else .39 if shop else .83)
        hi=z+o.get('top',min(H-z-.32,2.75 if shop else 2.46))
        f=o.get('trim',trim)
        if width>pitch-.099 or width<.25 or hi>=H or lo>=hi:
            warn('sign wider than wall' if kind=='sign' else 'bay does not fit',tag,kind,pitch,width)
            continue
        x,y=mid-width/2,mid+width/2
        if kind=='lamp':
            lantern(Q(mid,.17),z+1.9)
            bar(Q(mid),Q(mid,.21),z+1.91,.08,.08,BLACK)
            continue
        if kind=='sign':
            k.sign_text(o['text'],None,o.get('height',.38),0,o.get('c',BLACK),P(mid,hi,.06),xyz(u,0),width=width)
            continue
        if kind=='awning' or o.get('awning'):
            k.awning(xy(Q(x)),xy(Q(y)),hi+.19,o.get('depth',1),.39,o.get('c',f))
            if kind=='awning': continue
        if kind in ('arcade','arch','loggia'):
            d=o.get('depth',1.45)
            def front(a,h,t=0): return P(a,h,d-.26+t)
            arch(front,mid-pitch/2+.11,mid+pitch/2-.11,z,hi,.26,b['c'])
            bar(Q(mid-pitch/2,d/2),Q(mid+pitch/2,d/2),hi+.14,d+.04,.18,b['c'])
            bar(Q(mid-pitch/2,d/2),Q(mid+pitch/2,d/2),z+.05,d,.12,WHITE,'concrete')
            if kind=='loggia': lo=z+.14
        if kind in ('hood','balcony') or o.get('hood'):
            col=o.get('hood',o.get('c','85c8a4'))
            for j in range(11):
                v=j/10
                bar(Q(x-.12,.05+.88*v),Q(y+.12,.05+.88*v),hi+.17-.69*v,.11,.084,col)
            for a in (x-.09,y+.09):
                beam(P(a,hi+.2),P(a,hi-.53,.96),.06,.08,col)
                beam(P(a,hi-.98),P(a,hi-.53,.92),.03,.03,f)
        if kind=='balcony' or o.get('steps'):
            balcony=kind=='balcony'
            d=1 if balcony else 1.55
            s=min(pitch/2-.05,width/2+.3)
            lo=z+.17 if balcony else z+.32
            bar(Q(mid-s,d/2),Q(mid+s,d/2),lo-.09,d,.17,WHITE,'concrete')
            if balcony: railing(Q(mid-s,d),Q(mid+s,d),lo,.93)
            else: bar(Q(mid-s,d+.2),Q(mid+s,d+.2),z+.1,.4,.15,WHITE,'concrete')
            for a in (mid-s,mid+s): railing(Q(a),Q(a,d),lo,.93,WHITE if balcony else BLACK)
        if kind=='double-hung':
            bar(Q(x,-.058),Q(y,-.058),(lo+hi)/2,.05,.062,f)
            bar(Q(x,-.056),Q(y,-.056),lo+.28*(hi-lo),.04,.029,f)
        recess=o.get('recess',0)
        if recess:
            for a in (x,y):
                bar(Q(a),Q(a,-recess),(hi+lo)/2,.085,hi-lo,b['c'],'stucco')
            for h in (lo,hi):
                bar(Q(x,-recess/2),Q(y,-recess/2),h,recess,.07,WHITE)
            k.wall(xy(Q(x,-recess)),xy(Q(y,-recess)),lo,hi,'stucco',b['c'],
                   [(0,width,lo,hi,'shopglass',f)])
        if kind in ('entry','loggia'):
            for a in (mid-.11,mid+.11):
                beam(P(a,lo+.82,.036-recess),P(a,lo+1.31,.036-recess),.039,.04,STEEL)
                for h in (.82,1.31): beam(P(a,lo+h,-.11-recess),P(a,lo+h,.04-recess),.03,.03,STEEL)
        if kind=='entry' or o.get('light'):
            lantern(Q(x-.11,.14),z+1.91)
            bar(Q(x-.11),Q(x-.11,.17),z+1.93,.08,.08,BLACK)
        mat=kind if kind in ('garage','door') else 'shopglass' if shop else 'glass'
        openings.append((x,y,lo,hi,'open' if recess else mat,f))
    k.wall(xy(A),xy(B),z,H,b.get('wall','stucco'),b['c'],openings)
    if not z and b.get('base'):
        start=0
        for l,r,h,*_ in openings+[(L,L,0)]:
            if h<b.get('band',.51)+.03:
                h=b.get('band',.51)
                if l>start: bar(Q(start),Q(l),h/2,.07,h,b['base'])
                start=r

def building(index,b,p):
    u,wings=town.layout(b,p,0j)
    kind=b.get('r',2)
    flat=kind==0
    rh=0 if flat else b.get('rh',max(w[-1] for w in wings))
    h=max(2.45,b.get('h',4)-rh)
    levels=b.get('lv',max(1,round(h/3.55)))
    b.setdefault('c','f6efdd')
    # floors: heights of the storey lines above the first, e.g. [5.4]; wall and c may be lists, one entry per storey.
    floors=[0]+b['floors']+[h] if b.get('floors') else [h*i/levels for i in range(levels+1)]
    levels=len(floors)-1
    storeys=b
    b=b|{key:b[key][-1] for key in ('wall','c') if isinstance(b.get(key),list)}
    rc=b.get('rc','bdbbb8')
    trim=b.get('fascia',WHITE)
    over=b.get('over',.43)
    if flat:
        plane(p,h,b.get('roof','flatroof'),rc)
        if b.get('units',True):
            q=centre(p)[0]
            if not inside(p,q): q=wings[0][0]
            for off in ([-1.3,1.3] if abs(centre(p)[1])>240 else [0]):
                if inside(p,q+off*u): k.inst('acunit',*xy(q+off*u),cmath.phase(u),z=h)
    else:
        if 'rise' in b: wings=[(*v[:3],b['rise']) for v in wings]
        town.roof(b,p,h,u,wings,b.get('roof',town.roof_type(rc)),rc,b['c'],False,False,over)
    sides=b.get('facades',{})
    longest=max(abs(a-v) for a,v in edges(p))
    service=False
    for i,(a,v) in enumerate(edges(p)):
        L=abs(v-a)
        t=unit(v-a)
        n=-1j*t
        side=max('eswn',key=lambda s:dot(n,(-1j)**'eswn'.index(s)))
        rows=sides.get(str(i),sides.get(side,sides.get('*')))
        if rows and not isinstance(rows[0],list): rows=[rows]
        for level in range(levels):
            z0,z1=floors[level],floors[level+1]
            look=b|{key:storeys[key][min(level,len(storeys[key])-1)] for key in ('wall','c') if isinstance(storeys.get(key),list)}
            row=rows[min(level,len(rows)-1)] if rows else [{'type':'window','repeat':int(L/3.9)}]
            facade(a,v,z0,z1,row,look,(index,i,side,level))
            if level and b.get('course'):
                z=z0
                bar(a,v,z-.06,.28,.19,b['course'])
                bar(a,v,z+.04,.34,.054,trim)
        if flat:
            parapet=b.get('parapet',0)
            if parapet:
                bar(a,v,h+parapet/2,.24,parapet,b['c'],'stucco')
                bar(a,v,h+parapet,.34,.102,trim)
            bar(a,v,h-.14,over*2+.02,.28,trim)
            bar(a,v,h-.31,over*1.8+.02,.075,'dedfd9')
            if b.get('mansard'):
                drop=b['mansard']
                A=a+n*over
                B=v+n*over
                k.decal(b.get('skirt','shingle'),[xyz(A,h-drop),xyz(B,h-drop),xyz(v,h+.03),xyz(a,h+.03)],
                        (0,0,L/3,drop/3),b.get('skirtC','916b56'))
                bar(A,B,h-drop-.075,.17,.15,trim)
                k.face('paint',[xyz(B,h-drop),xyz(A,h-drop),xyz(a,h-drop),xyz(v,h-drop)],trim)
                for q,s in ((a,-1),(v,1)):
                    k.face('paint',[xyz(q,h-drop),xyz(q+n*over,h-drop),xyz(q,h+.03)][::s],trim)
                if side in b.get('columns',''):
                    count=max(1,round(L/4))
                    for j in range(count+1):
                        block(A+t*(.16+(L-.32)*j/count)-n*.14,t,.21,.21,0,h-drop)
        if side==b.get('pediment') and L>6:
            m=(a+v)/2+t*b.get('gableOffset',0)
            half=min(L*.45,b.get('gableWidth',13)/2)
            left,right=m-t*half,m+t*half
            H=h+b.get('parapet',0)
            peak=H+half*.32
            for q in (left,right):
                block(q+n*.14,t,.56,.63,0,H,WHITE,'stucco')
            front=n*.92
            bar(left+front/2,right+front/2,H,.99,.32)
            k.face('stucco',[xyz(left+front,H),xyz(right+front,H),xyz(m+front,peak)],WHITE)
            for q in (left,right):
                beam(xyz(q+front,H),xyz(m+front,peak),.35,.26)
                pts=[xyz(q+front,H),xyz(m+front,peak),xyz(m-n*8,peak),xyz(q-n*8,H)]
                k.face('flatroof',pts if q==left else pts[::-1],WHITE)
        if L>6:
            q=a+t*.13+n*.125
            k.tube('metal',[xyz(q+n*.16,.12),xyz(q,.34),xyz(q,h-.42),xyz(q+n*.12,h-.21)],.052,trim,6)
        if not service and L>=longest-.01:
            service=True
            q=v-t*.29+n*.13
            block(q,t,.36,.19,.91,1.47,'9d9f97','metal')
            k.cylinder('metal',xyz(q,1.28),xyz(q+n*.18,1.28),.112,STEEL)
            pole(q,0,.98,.044,STEEL)
            lantern(q,2.08)
            bar(q,q-n*.15,2.1,.09,.075,BLACK)

def label(text,p,u,z,w,h,c=BLACK):
    k.sign_text(text,None,h,0,c,xyz(p,z),xyz(u,0),width=w)

def emblem(p,u,h,r):
    n=-1j*u
    k.cylinder('paint',xyz(p,h),xyz(p+n*.032,h),r,'554538',32)
    def point(x,y): return xyz(p+n*.04+u*x*r,h+y*r)
    for s in (-1,1):
        for i in range(5):
            a=(i+1)/6
            beam(point(0,a-.67),point(s*(.82-.5*a),a-.24),.024,.026,'ead8b6')
            for j in range(3):
                leaf=Vector(point(s*(.78-.52*a-.09*j),a-.16+.09*j))
                k.cylinder('paint',leaf,leaf+Vector(xyz(n*.012,0)),.026,'ddc49d',6)
    beam(point(0,-.5),point(0,.74),.037,.045,'ecd9ab')

def pier(p,u,o):
    h=o.get('height',1.62)
    w=o.get('width',.85)
    n=-1j*u
    block(p,u,w,w,0,h,WHITE,'stucco')
    block(p,u,w+.12,w+.12,0,.16)
    block(p,u,w+.15,w+.15,h-.09,h+.02)
    block(p,u,w+.1,w+.1,h+.02,h+.11,o.get('cap','bd7155'))
    if o.get('lamp',True): lantern(p,h+.11,WHITE)
    face=p+n*(w/2+.008)
    if o.get('tree'): emblem(face,u,h-.51,.28)
    if o.get('text'): label(o['text'],face+n*.05,u,h-.67,.28,.077,WHITE)

def prop(item):
    name,x,z,*args=item
    o=args[0] if args else {}
    p=pos(x,z)
    u=angle(o.get('angle',0))
    n=-1j*u
    c=o.get('c',BLACK)
    if name=='lamp':
        pole(p,0,5.53,.105,c)
        for h,w,d in ((.16,.36,.3),(.42,.245,.6),(.78,.19,.13),(4.86,.17,.09),(5.45,.17,.06)):
            pole(p,h-d/2,h+d/2,w,c)
        k.tube('metal',[xyz(p+n*a,h) for a,h in [(0,4.85),(.12,5.18),(.35,5.35),(.61,5.35),(.82,5.22),(.9,5.03),(.9,4.89)]],.043,c)
        lantern(p+.9*n,4.42,c)
        k.tube('metal',[xyz(p+.9*n,4.74),xyz(p+.9*n,4.93)],[.36,.066],c,12,True)
        if o.get('banner'):
            block(p+.48*u,u,.76,.032,2.6,4.12,'b13342')
            for h in (2.6,4.12): bar(p,p+u*.95,h,.04,.04,c)
            for s in (-1,1):
                label('BONITA',p+.48*u+s*n*.023,u*s,3.81,.63,.13,WHITE)
                for j in range(3):
                    bar(p+u*(.18+j*.09)+s*n*.024,p+u*(.78-j*.09)+s*n*.024,2.83+j*.09,.015,.035,'ffd5ad')
    elif name=='pier': pier(p,u,o)
    elif name=='pylon':
        block(p,u,.26,.28,0,5.2)
        block(p,u,1.24,.32,2.1,4.92,WHITE,'stucco')
        k.cylinder('paint',xyz(p-n*.158,4.92),xyz(p+n*.158,4.92),.62,WHITE,32)
        for s in (1,-1):
            face=p+n*.17*s
            emblem(face,s*u,4.84,.34)
            for j,line in enumerate(o['text']):
                label(line,face,s*u,4.11-j*.37,1.09,.185,'514837')
            for h in (2.29,3.35): bar(face-u*.5,face+u*.5,h,.023,.037,'baa581')
    elif name in ('sign','billboard'):
        big=name=='billboard'
        w=o.get('width',7.5 if big else 1.2)
        h=o.get('height',8.7 if big else 2.65)
        d=o.get('size',4.1 if big else .33)
        pole(p,0,h-d/2-.04 if big else h,.54 if big else .083)
        block(p,u,w,.15,h-d/2,h+d/2,c)
        if big:
            block(p,u,w,.16,h-d/2,h-d*.31,'d97934')
            bar(p-u*w*.46,p+u*w*.46,h-d/2-.18,.55,.32,BLACK)
        if 'text' in o:
            for s in (1,-1): label(o['text'],p+s*n*.081,s*u,h,w*.87,d*.52,WHITE)
    elif name=='cabinet':
        block(p,u,2.3,1.47,0,.19,'d5cec1','concrete')
        block(p,u,2,1.21,.19,1.55,'365843','metal')
        block(p,u,2.09,1.27,1.54,1.66,'476750','metal')
        for j in (-1,1):
            block(p+j*.48*u+n*.62,u,.925,.054,.26,1.48,'42654f','metal')
            for i in range(6): bar(p+u*j*.27+n*.66,p+u*j*.77+n*.66,.39+.055*i,.023,.026,BLACK)
        block(p+n*.665,u,.24,.02,1.21,1.33,'efd56b')
    elif name=='picnic':
        for j in range(-2,3): block(p+j*.16*n,u,2,.15,.72,.8,'b78a61','wood')
        for s in (-1,1):
            q=p+u*.65*s
            block(p+s*.72*n,u,2,.31,.41,.48,'ae8057','wood')
            bar(q-n*.86,q+n*.86,.36,.1,.12,'805637','wood')
            for j in (-1,1): beam(xyz(q+j*n*.64,0),xyz(q+j*n*.21,.75),.12,.12,'926749','wood')
    elif name=='fountain':
        for z,h,w in ((0,.49,3),(.48,.54,3.16),(.54,.56,2.93),(.54,1.5,.34),(1.45,1.57,1.64),(1.55,2,.18)):
            pole(p,z,h,w,'84bec5' if z==.54 and h<1 else 'eadfc8','paint',24)
    elif name=='statue':
        block(p,u,.76,1.18,0,.24,'77716b')
        for a,h,r in ((-.28,.24,.34),(.17,.33,.32),(.23,.92,.265),(.48,.94,.147)):
            k.tube('paint',[xyz(p+n*a,h+r*v) for v in (0,.48,1.21,1.85,2.05)],
                   [r*.63,r,r*.91,r*.61,r*.13],'494640',9,True)
        for s in (-1,1):
            pole(p+s*u*.19+n*.39,.24,.83,.15,'494640')
            pole(p+s*u*.145+n*.21,1.35,1.54,.11,'494640')
    elif name in HEIGHTS: plant(p,name,o.get('scale',1))
    else: k.inst(name,x,-z,cmath.phase(u),o.get('scale',1),o.get('z',.055))

HEIGHTS=dict(shade_tree=6,ficus=10,royal_palm=11,queen_palm=8,coconut_palm=8,sabal_palm=7,oak=9,banana=3,
             shrub=1,grass_clump=.7,bougainvillea=1.4,croton=.8,hedge=1)
def plant(q,name,scale,rotation=None):
    for a,b,r in roads:
        v=b-a
        t=max(0,min(1,dot(q-a,v)/(abs(v)**2 or 1)))
        if abs(q-a-t*v)<r-.3:
            warn('plant on carriageway',name,q)
            return
    for i,p in shapes.items():
        if inside(p,q):
            warn('plant in building',name,q,i)
            return
    k.inst(name,*xy(q),rand(0,6.28) if rotation is None else rotation,scale,.04)

def line(item):
    kind,data,*args=item
    o=args[0] if args else {}
    path=ring(data)
    for a,b in zip(path,path[1:]):
        u=unit(b-a)
        n=-1j*u
        length=abs(b-a)
        count=max(1,round(length/o.get('spacing',1.26 if kind=='hedge' else 2)))
        step=(b-a)/count
        c=o.get('c',WHITE)
        h=o.get('height',1)
        if kind in ('row','hedge'):
            for j in range(count):
                jitter=o.get('jitter',.09)
                q=a+step*(j+.5)+n*rand(-jitter,jitter)
                if kind=='hedge':
                    depth=o.get('depth',1)
                    plant(q,'hedge',(abs(step)*1.06,depth*rand(.97,1.04),h*rand(.97,1.03)),cmath.phase(u)+rand(-.015,.015))
                    plant(q+n*depth*rand(-.41,.41),'shrub',h*rand(.95,1.21))
                else:
                    name=random.choice(o['plants'])
                    plant(q,name,h*rand(.81,1.18)/HEIGHTS[name])
        elif kind=='rail':
            for j in range(count+1): block(a+step*j,u,.134,.134,0,h+.12,c)
            for j in (.25,.59,.93): bar(a,b,h*j,.076,.12,c)
        elif kind=='picket':
            for j in range(count): k.inst('picket',*xy(a+step*(j+.5)),cmath.phase(u),(abs(step)/2,1,h))
        elif kind=='wood':
            count=math.ceil(length/.23)
            for j in range(count):
                q=a+(b-a)*(j+.5)/count
                block(q,u,length/count-.007,.075,0,h+rand(-.037,.037),town.shade(c,rand(.75,1.15)),'wood')
            for z in (.23,h-.24): bar(a+n*.07,b+n*.07,z,.1,.14,c,'wood')
        elif kind=='wall':
            count=max(1,round(length/2.9))
            for j in range(count):
                l=a+(b-a)*j/count
                r=a+(b-a)*(j+1)/count
                bar(l,r,h/2,.24,h,town.shade(c,rand(.9,1.03)),'stucco')
                block(l,u,.32,.32,0,h+.09,c)
                for z in (.2,.59,.98,1.37,1.76):
                    if z<h: bar(l,r,z,.25,.017,town.shade(c,.66))
            bar(a,b,h,.34,.11,c)
        elif kind=='sweep':
            def top(t): return .32+(h-.32)*(1-t)**3
            for j in range(16):
                t=j/16
                l=a+t*(b-a)
                r=l+(b-a)/16
                for s in (1,-1):
                    k.face('stucco',[xyz(l+s*n*.13,0),xyz(r+s*n*.13,0),xyz(r+s*n*.13,top(t+1/16)),xyz(l+s*n*.13,top(t))][::s],c)
                beam(xyz(l,top(t)),xyz(r,top(t+1/16)),.31,.082,c)
        elif kind=='gate':
            for q in (a,b): pier(q,u,o)
        elif kind=='arbor':
            for q in (a,b): block(q,u,.16,.16,0,2.03,c)
            k.tube('paint',[xyz(a+t*(b-a),2+.48*math.sin(math.pi*t)) for t in [j/20 for j in range(21)]],.081,c)
            railing(a,b,.06,1.18,c)
        else: raise ValueError(kind)


def main(args):
    global shapes,roads
    start=time.monotonic()
    site=args[0]
    folder=HERE/'sites'/site
    spec=json.loads((folder/'street.json').read_text())
    city=spec.get('city','bonita-springs')
    raw=json.loads((ROOT/'public/data/cities'/f'{city}.json').read_text())
    out=ROOT/'public/data/blender'/city/(site+'.glb')
    work=ROOT/'scripts/out/blender/work'/site
    at=spec['at']
    k.begin(spec.get('seed',41))
    areas=spec['areas']
    roads=list(road_segments(raw,areas))
    tolerance=spec.get('tolerance',.76)
    boxes=cut(areas,roads,tolerance)
    while len(boxes)>60 and tolerance<2.5:
        tolerance=max(.1,tolerance*1.2)
        boxes=cut(areas,roads,tolerance)
    print('boxes',len(boxes),flush=True)
    shapes={}
    config={int(i):raw['buildings'][int(i)]|v for i,v in spec['buildings'].items()}
    for i,b in enumerate(raw['buildings']):
        mid=centre(ring(b['p']))[0]
        if contains(boxes,mid)!=(i in config):
            raise ValueError(('building coverage',i,mid))
    for i,b in config.items():
        p=ring(b['p'])
        shapes[i]=p if centre(p)[1]>0 else p[::-1]
    for box in boxes:
        plane(rect(box),-.015,SURFACE[spec.get('base','lawn')][0],WHITE)
    kerbs(areas)
    for item in spec.get('ground',[]): ground(item)
    for i,p in shapes.items():
        # parts: a long building as sections side by side, each with its own outline and look.
        for n,part in enumerate(config[i].get('parts',[None])):
            if part is None: building(i,config[i],p); continue
            q=ring(part['p'])
            building(f'{i}.{n}',{k:v for k,v in config[i].items() if k not in ('parts','w','rh')}|part,q if centre(q)[1]>0 else q[::-1])
    for item in spec.get('lines',[]): line(item)
    for item in spec.get('points',[]): prop(item)
    overrides=spec.get('trees',{})
    for x,z,h in zip(raw['trees'][::2],raw['trees'][1::2],raw['treeH']):
        if not contains(boxes,pos(x,z)): continue
        o=overrides.get(f'{x:g},{z:g}',{})
        if o is None: continue
        h=o.get('height',h/10)
        name=o.get('type','royal_palm' if h<-9 else 'sabal_palm' if h<0 else 'oak' if h>4 else 'shrub')
        plant(pos(*o.get('at',[x,z])),name,abs(h)/HEIGHTS[name])
    for src,dest in spec.get('merge',{}).items():
        if src in k.S:
            source=k.S.pop(src)
            target=k.S.setdefault(dest,k.Store())
            for attr,values in vars(source).items():
                getattr(target,attr).extend(values)
    for name,s in k.S.items():
        s.p[:]=[(round((x-at[0])*512)/512,round((y+at[2])*512)/512,round(z*1024)/1024) for x,y,z in s.p]
        if name in ('paint','metal','light'):
            s.uv[:]=[(0,0)]*len(s.p)
        else:
            s.uv[:]=[(round(u*1024)/1024,round(v*1024)/1024) for u,v in s.uv]
    for obj in k.bpy.context.scene.objects:
        obj.location.x-=at[0]
        obj.location.y+=at[2]
    info=dict(id=site,at=at,boxes=boxes,maxMB=spec.get('maxMB',3.5),maxTris=spec.get('maxTris',120000))
    tris=sum(len(s.p)-2*len(s.f) for s in k.S.values())
    print('budget',tris,len(k.S),list(k.S),flush=True)
    assert len(k.S)<=18 and tris<=info['maxTris']
    k.bake_ao(6)
    # Blender 5.3's default 12-bit exponential filter rounds coordinates
    # on a 400 m street to decimetres, collapsing rails, type and paving.
    from io_scene_gltf2.io.exp import meshopt
    bits=meshopt.EXP_FILTER_BITS
    try:
        meshopt.EXP_FILTER_BITS=20
        k.export(str(out))
    finally:
        meshopt.EXP_FILTER_BITS=bits
    mb=out.stat().st_size/1e6
    print(f'{mb:.3f} MB, {tris} triangles, {time.monotonic()-start:.2f} seconds',flush=True)
    assert mb<=info['maxMB']
    (folder/'site.json').write_text(json.dumps(info,indent=2)+'\n')
    if '--preview' in args:
        names=args[args.index('--preview')+1].split(',')
        views=json.loads((ROOT/'scripts/out/blender/ref34135'/site/'views.json').read_text())
        k.preview(str(out),work/'final',[(v['name'],v['gx']-at[0],at[2]-v['gz'],2.3,v['heading'],v['hfov'])
                                       for v in views if 'all' in names or v['name'] in names])

if __name__=='__main__': main(sys.argv[sys.argv.index('--')+1:])


