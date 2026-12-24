"""Build WorldDrive's shared library with Blender 5.3 in factory background mode."""
import os, sys, random, math, bpy
from math import sin,cos,pi,tau,sqrt
import numpy as np
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import kit as K
from kit import V,face,beam,tube,box,lin,cylinder,TILE,MATS,quad,decal
TMP=os.path.abspath(os.path.join(os.path.dirname(K.KIT),'../../../scripts/out/blender/work/foliage'))
os.makedirs(TMP,exist_ok=True)
K.begin()
R=random.random
RNG=np.random.default_rng(41)
def U(a,b): return random.uniform(a,b)
def srgb(h): return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)], np.float32)
def fbm(h, w, beta=1.7, lo=1, hi=1e9, ax=1., ay=1.):
    """Tileable noise by shaping a random spectrum: beta is the roughness, lo..hi the kept cycles per tile, ax/ay stretch it."""
    fy = np.fft.fftfreq(h)[:, None] * h * ay; fx = np.fft.rfftfreq(w)[None, :] * w * ax
    f = np.hypot(fx, fy); f[0, 0] = 1
    s = np.where((f >= lo) & (f <= hi), f ** -beta, 0) * np.exp(2j * np.pi * RNG.random(f.shape)); s[0, 0] = 0
    n = np.fft.irfft2(s, (h, w)); return (n / (n.std() + 1e-9)).astype(np.float32)
def sm(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def mix(a, b, t): return a + (b - a) * (t[..., None] if np.ndim(t) == 2 else t)
def normal_from(height, px):
    """height in metres, px metres per pixel."""
    gx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / (2 * px); gy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) / (2 * px)
    n = np.stack([-gx, -gy, np.ones_like(gx)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True); return n * .5 + .5
def image(name, a, data=False):
    a = np.clip(a, 0, 1)
    if a.ndim == 2: a = np.repeat(a[..., None], 3, -1)
    h, w = a.shape[:2]; im = bpy.data.images.new(name, w, h, alpha=a.shape[2]==4)
    if data: im.colorspace_settings.name = 'Non-Color'
    im.pixels.foreach_set(np.concatenate([a[..., :3], a[...,3:] if a.shape[2]==4 else np.ones((h, w, 1))], -1).astype(np.float32).ravel())
    im.filepath_raw = os.path.join(TMP, name + '.png'); im.file_format = 'PNG'; im.save(); return im

# ------------------------------------------------------------------ materials

def material(name, col=None, nrm=None, rgh=None, rough=.8, metal=0., strength=1., two=False):
    m = bpy.data.materials.new('kit:'+name); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']
    b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal; m.use_backface_culling = not two
    b.inputs['Base Color'].default_value = (1, 1, 1, 1)
    if col:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = col; nt.links.new(t.outputs[0], b.inputs['Base Color'])
        if col.channels==4 and name in ('screen','lattice','leaf','spray'):
            nt.links.new(t.outputs[1],b.inputs['Alpha'])
    if nrm:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = nrm; k = nt.nodes.new('ShaderNodeNormalMap'); k.inputs[0].default_value = strength
        nt.links.new(t.outputs[0], k.inputs['Color']); nt.links.new(k.outputs[0], b.inputs['Normal'])
    if rgh:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = rgh; s = nt.nodes.new('ShaderNodeSeparateColor')
        nt.links.new(t.outputs[0], s.inputs[0]); nt.links.new(s.outputs[1], b.inputs['Roughness'])
    attr=nt.nodes.new('ShaderNodeVertexColor'); attr.layer_name='Color'
    x=nt.nodes.new('ShaderNodeMix'); x.data_type='RGBA'; x.blend_type='MULTIPLY'; x.inputs[0].default_value=1
    nt.links.new(b.inputs['Base Color'].links[0].from_socket,x.inputs[6])
    nt.links.new(attr.outputs[0],x.inputs[7]); nt.links.new(x.outputs[2],b.inputs['Base Color'])
    MATS[name] = m


def glass_texture():
    """One wide shopfront seen from the road: street reflections over a dim interior. Windows take slices of it."""
    h, w = 512, 2048; v, u = np.mgrid[0:h, 0:w].astype(np.float32); v /= h; u /= w
    skyline = .60 + .05 * fbm(h, w, 1.7, 2, 24)[:1] + .02 * fbm(h, w, 1., 20, 160)[:1]
    im = mix(srgb('1b1d1d'), srgb('0d0e10'), sm(.1, .7, v))
    im = mix(im, srgb('242a1f') * (1 + .35 * fbm(h, w, .9, 10, 300)[..., None]), sm(0, .02, v - .33) * (v < skyline) * .9)       # trees across the road
    im = mix(im, srgb('7f8b95') * (1 + .06 * fbm(h, w, 1.8, 1, 12)[..., None]), sm(0, .012, v - skyline) * .74)       # sky
    im = mix(im, srgb('6f6a61'), sm(.33, .30, v) * sm(.13, .2, v) * .5)                                            # pale road
    for _ in range(9):                                                                                              # parked cars across the road
        x, l, c = R(), U(.03, .05), srgb(random.choice(['8d2f2b', 'a9adb0', '35506b', 'b9b7b0', '2a2c2f'])); d = np.abs(((u - x + .5) % 1) - .5) / l
        body = (d < 1) * (v > .24) * (v < .33 - .02 * d) + (d < .55) * (v >= .31) * (v < .385 - .05 * d); im = mix(im, c * .62, np.clip(body, 0, 1) * .75)
    for _ in range(60):                                                                                             # goods inside
        x, y, a, b = R(), U(.05, .8), U(.004, .02), U(.02, .12); c = np.array([.30, .27, .23], np.float32) * U(.5, 1.3) + np.array([U(-.04, .05), 0, U(-.04, .05)], np.float32)
        im = mix(im, c, ((np.abs(u - x) < a) & (np.abs(v - y) < b)) * U(.25, .6))
    for x in np.arange(.03, 1, .085):                                                                               # lit tubes
        im = mix(im, srgb('d8dcd6'), ((np.abs(u - x) < .018) & (np.abs(v - .86) < .006)) * .55)
    return np.clip(im * 1.35 + .03, 0, 1)

def flag_texture():
    h, w = 520, 988; v, u = np.mgrid[0:h, 0:w]; im = np.where(((v // 40) % 2 == 0)[..., None], srgb('a32638'), srgb('eeeae2')); canton = (v >= 240) & (u < 395); im[canton] = srgb('2b3a63')
    for r in range(9):
        for c in range(11):
            if (r + c) % 2 == 0:
                cy, cx = 240 + (r + 1) * 28, (c + 1) * 33; a = np.arctan2(v - cy, u - cx); im[np.hypot(v - cy, u - cx) < 6 + 3.5 * np.cos(5 * (a - np.pi / 2))] = .93
    return im[np.arange(512)*h//512][:,np.arange(512)*w//512]


def texture(name):
    n=1024 if name in 'stucco shingle tileroof metalroof concrete asphalt grass wood brick bark'.split() else 512
    h,w=n,2048 if name=='shopglass' else n
    y,x=np.indices((h,w),dtype='f')/n
    b=fbm(h,w,1.6,1,14); m=fbm(h,w,1.1,6,100); g=fbm(h,w,.45,60,490)
    tint=np.ones(3,'f'); c=.95+.012*b+.009*m
    z=.00015*m; rough=.8; gloss=None; met=0; mask=None
    if name=='stucco':
        c=.969+.017*b+.012*m+.013*g
        z=.00055*m+.00023*g-.00032*sm(.9,2,g)
        rough=.92
    elif name in ('wood','bark','metalroof','trunk','battens','siding'):
        vertical=name not in ('wood','siding')
        streak=fbm(n,n,1.1,3,360,ax=1 if vertical else 10,ay=10 if vertical else 1)
        c=.91+.025*b+.031*streak+.012*g; z=.00065*streak
        if name=='metalroof':
            f=abs((x*10)%1-.5)
            stain=sm(1,2.6,fbm(n,n,1.4,3,120,ay=5))
            c=.873+.031*streak+.028*b-.16*stain-.12*sm(.067,.015,f)
            z=.006*sm(.047,.012,f)+.0008*streak+.0004*cosine(80*x)
            gloss=.5+.06*streak+.13*stain
        if name=='battens':
            f=abs(x*6%1-.5); z+=.017*sm(.15,.11,f); c-=.2*sm(.05,0,abs(f-.15))
        if name=='siding':
            f=y*10%1; z+=.015*(1-f); c-=.27*np.exp(-f*17)
        if name=='wood':
            c-=.13*sm(1.5,2.5,streak+m*.4)
        if name=='bark':
            grooves=sm(.65,1.5,streak+.45*m)
            c=.61+.073*b+.052*g-.28*grooves
            z=.002*m-.006*grooves+.00038*g; tint=srgb('ffebd1')
        if name=='trunk':
            r=0
            for k in np.cumsum([.1,.13,.11,.14,.12,.13,.12,.15]):
                r=np.maximum(r,np.exp(-(((y+.009*b-k+.5)%1-.5)/.013)**2))
            c=.685+.044*streak+.057*b-.14*r+.024*g; tint=srgb('fff3dd')
            z=.003*r+.0009*streak+.0003*g
    elif name in ('brick','block','pavers','brickpave','shingle','tileroof','garage','door'):
        nx,ny=dict(brick=(9,25),block=(5,10),pavers=(6,6),brickpave=(10,20),shingle=(9,20),tileroof=(9,6),garage=(4,5),door=(2,3))[name]
        row=np.floor(y*ny); v=y*ny%1
        u=x*nx+(0 if name in ('door','garage','tileroof','pavers') else .5*(row%2))
        var=RNG.uniform(-1,1,(ny,nx))[row.astype(int),np.floor(u).astype(int)%nx]
        u%=1; dx=np.minimum(u,1-u); dy=np.minimum(v,1-v)
        edge=np.minimum(dx/nx,dy/ny)
        mortar=sm(.004,.001,edge+.0004*g)
        c=.835+.058*var+.023*m+.02*g-.22*mortar; z=.001*m+.00038*g-.006*mortar
        if name in ('brick','brickpave'):
            tint=srgb('ffbd98'); c-=.13
            c=mix(c[...,None]*tint,srgb('b8afa0'),mortar)
        if name=='shingle':
            gap=sm(.025,.005,dx)*(v<.78)
            c=.69+.073*var+.037*b+.033*m+.064*g-.21*v**4-.29*gap
            z=.005*(1-v)-.0035*gap+.00055*g
        if name=='tileroof':
            arch=np.maximum(0,1-((u-.5)*2)**2)**.65
            c=.78+.06*var+.025*m+.025*g-.23*v**7-.13*(1-arch)
            tint=srgb('ffab7c'); z=.054*arch+.016*(1-v)+.00055*m
        if name in ('garage','door'):
            f=np.minimum(dx-.1,dy-.12)
            z=.022*sm(0,.05,f)-.009*sm(.07,.095,f)
            c=.93+.012*b-.19*sm(.05,.005,abs(f))-.1*sm(.035,0,abs(f-.08))
            if name=='garage': c-=.32*(dy<.014); z-=.006*(dy<.014)
    elif name in ('concrete','asphalt','flatroof','grass','mulch'):
        c=.775+.032*b+.025*m+.03*g; tint=srgb('fffaf1')
        z=.0018*m+.00055*g; rough=.94
        if name=='asphalt':
            p=sm(.53,.58,b+.13*m+.011*g)
            crack=sm(.021,.002,abs(fbm(n,n,1.65,1,8)+.081*m))*(b<-.2)
            c=.39+.027*b+.021*m+.059*g-.096*p-.17*crack
            z+=.005*p-.004*crack; gloss=.83-.12*p+.033*m
        if name=='concrete':
            pits=sm(1.55,2.45,g+.35*m)
            c-=.12*pits+.065*sm(1,2,b+m*.2); z-=.0013*pits
            gloss=.792+.033*b+.025*m
        if name=='grass':
            c=mix(srgb('62763a'),srgb('9b955e'),sm(-.6,1.6,b))*(1+.145*g[...,None]+.065*m[...,None])
        if name=='mulch':
            c=.53+.09*m+.08*g+.045*b; tint=srgb('ffac73'); z*=2
    elif name=='glass':
        waves=np.sin(x*133+.34*m+.7*b)
        curtain=sm(.34,.415,abs(x-.5)+.015*b)
        c=mix(srgb('1c272d'),srgb('728da3'),sm(.54,.59,y+.038*b+.014*m))
        c=mix(c,srgb('a99e90')*(.72+.23*waves[...,None]),curtain*.56)
        rough=.13; z=.00016*b
    elif name=='shopglass':
        c=glass_texture(); rough=.105; z=.00017*b
    elif name in ('screen','lattice'):
        lattice=name=='lattice'
        mask=(np.minimum(abs((x+y)*5%1-.5),abs((x-y)*5%1-.5))<.105 if lattice else
              ((x*64%1<.12)|(y*64%1<.12)))
        c*=1 if lattice else .28; z=.003*mask
    elif name=='leaf':
        v=np.zeros_like(x)
        for i in range(294):
            t=U(0,tau);r=.434*sqrt(random.random())
            X=x-.5-r*cos(t);Y=y-.5-r*sin(t)
            theta=t+U(-1.6,1.6)
            u=(X*cos(theta)+Y*sin(theta))/U(.029,.066)
            w=(Y*cos(theta)-X*sin(theta))/U(.009,.026)
            test=u*u+abs(w)**1.6<1
            v[test]=U(.46,1.09)+.209*w[test]+.102*(abs(w[test])<.07)
        mask=v>0; c=np.where(mask,v,.72); z=.001*v
    elif name=='flag': c=flag_texture()
    elif name=='frond':
        c=.905+.045*b+.04*m+.055*cosine(24*x+2*y); z=.00035*cosine(24*x+2*y)
    elif name=='canvas':
        c=.917+.021*b+.018*g; z=.00025*g
    else:
        rough=.56 if name!='metal' else .35
        met=.68 if name=='metal' else 0
    if c.ndim==2: c=c[...,None]*tint
    if mask is not None: c=np.dstack((c,mask))
    material(name,image(name+'_c',c),image(name+'_n',normal_from(z,TILE.get(name,1)/n),True),
             image(name+'_r',gloss,True) if gloss is not None else None,rough,met,two=True)
def cosine(a): return np.cos(tau*a)
names='stucco siding battens brick block metalroof shingle tileroof flatroof wood concrete asphalt pavers brickpave grass mulch glass shopglass garage door screen lattice canvas metal paint letters trunk bark leaf frond flag'.split()
for name in names:
    texture(name)
    decal(name,[(0,0,0),(.1,0,0),(.1,0,.1),(0,0,.1)])
    K._flush()
    bpy.context.scene.objects[name].name='mat:'+name

Z=V((0,0,1))
def direction(t): return V((cos(t),sin(t),0))
def mul(c,k): return tuple(v*k for v in lin(c))
def proto(name):
    heights=dict(royal_palm=11,sabal_palm=7,queen_palm=8,coconut_palm=8,oak=9,shade_tree=6,ficus=10,
                 hedge=1,shrub=1,croton=.8,grass_clump=.7,banana=3,bougainvillea=1.4)
    if name in heights:
        points=np.array([p for batch in K.S.values() for p in batch.p])
        low=points.min(0); high=points.max(0)
        scale=np.array([1.,1.,heights[name]/(high[2]-low[2])])
        offset=np.array([0.,0.,low[2]])
        if name=='hedge':
            scale[:2]=1/(high-low)[:2]
            offset[:2]=(high+low)[:2]/2
        for batch in K.S.values():
            batch.p=((np.array(batch.p)-offset)*scale).tolist()
            normals=np.array(batch.n)/scale
            batch.n=(normals/np.maximum(np.linalg.norm(normals,axis=1,keepdims=True),1e-8)).tolist()
    o=bpy.data.objects.new('proto:'+name,None)
    bpy.context.scene.collection.objects.link(o)
    print(name)
    K._flush(o)

def palm(x, y, h, r=.105, lean=(0., 0.), fronds=12, L=2.6, seed=1, dead=1, seeds=True):
    random.seed(seed); base = V((x, y, 0)); path, rad = [], []
    for k in range(15): t = k / 14; path.append(base + V((lean[0] * t * t, lean[1] * t * t, h * t))); rad.append(r * (1 + .65 * math.exp(-t * h / .22) + .06 * math.sin(k * 1.7)) * (1 - .22 * t))
    tube('trunk', path, rad, (1, 1, 1), 12, uvh=TILE['trunk']); top = path[-1]
    cs = [(0, .95, '8c8f58'), (.12, 1.18, '8fa157'), (.45, 1.0, '7f9a4c'), (.8, .62, '86a04e'), (1.0, .3, '7d9a48')]; tube('paint', [top + V((0, 0, a * .85)) for a, _, _ in cs], [r * .78 * b for _, b, _ in cs], [lin(c) for *_, c in cs], 10); hub = top + V((0, 0, .72))
    if seeds:
        for t in (U(0, 6), U(0, 6)):
            for _ in range(4):
                a = t + U(-.5, .5); d = V((math.cos(a), math.sin(a), 0)); q = top + d * r; m = q + d * U(.25, .5) + V((0, 0, U(-.1, .12))); e = m + d * U(.05, .22) + V((0, 0, -U(.15, .4))); tube('frond', [q, m, e], [.007, .005, .003], random.choice(['c9bd8a', 'b7aa72', 'a8a468']), 3)
    for k in range(fronds + dead):
        old = k >= fronds; t = k / fronds; az = k * 2.39996 + U(-.2, .2); el = math.radians(-38 if old else 81 - 91 * t ** .9 + U(-5, 5)); d = V((math.cos(az), math.sin(az), 0)); side = V((-d.y, d.x, 0)); l = L * (U(.85, 1.05) if not old else .8); pts = []; p = hub.copy(); a = el; m = 8
        for i in range(m + 1): pts.append(p.copy()); a -= (.128 + .132 * i / m) * (.72 if t < .25 else 1); p = p + (d * math.cos(a) + V((0, 0, math.sin(a)))) * l / m
        green = lin(random.choice(['64893a', '5a8232', '709642'])); stem = lin('a7a552' if not old else '8a6a3c')
        tube('frond', pts, [.022 * (1 - .8 * i / m) + .004 for i in range(m + 1)], stem, 3); yel = max(0., t - .62) * 1.9
        for i in range(1, 29):
            s = i / 29; f = s * m; j = min(int(f), m - 1); q = pts[j].lerp(pts[j + 1], f - j); dr = (pts[j + 1] - pts[j]).normalized(); upv = side.cross(dr); upv = upv if upv.z > 0 else -upv; ln = l * (.32 if seed==41 else .285) * (math.sin(math.pi * min(1, .16 + s * .86)) ** .65) * U(.9, 1.08)
            for sg in (-1, 1):
                if old and R() < .25: continue
                o = (side * sg * (1 - .42 * s) + dr * (.5 + .65 * s) + upv * (U(-.19,.58) if not old else -.2)).normalized(); w = o.cross(upv).normalized() * (.054 if not old else .025); sag = V((0, 0, -1)) * ln * ((.51 if seed==53 else .31) + .32 * t + (.45 if old else 0)); a0, b0, c0 = q, q + o * ln * .55 + sag * .28, q + o * ln * .94 + sag
                mixc = min(1, yel * U(.4, 1.3) * (.35 + s)); c1 = tuple(g * (1 - mixc) + y_ * mixc for g, y_ in zip(green, lin('b0852f' if R() < .7 else '8a4f22'))); c1 = lin(random.choice(['8b6a3f', '75522d', '9a7a4a'])) if old else tuple(v * U(.8, 1.2) for v in c1); c2 = tuple(v * 1.25 for v in c1); nn = (upv * .9 + o * .1 + V((0, 0, .3))).normalized(); w2 = w * .85
                if (w * sg).cross(o).dot(nn) < 0: w, w2 = -w, -w2
                g = sg; pa, pb, pc, pd = a0 - w * .5 * g, a0 + w * .5 * g, b0 + w2 * g, b0 - w2 * g
                if (pb - pa).cross(pd - pa).dot(nn) < 0: pa, pb, pc, pd = pb, pa, pd, pc
                face('frond', [pa, pb, pc, pd], [c1, c1, c2, c2], [(0,0),(1,0),(1,.54),(0,.54)], nn, 0); tn = (nn + o * .35).normalized(); face('frond', [pd, pc, c0], c2, [(0,.54),(1,.54),(.5,1)], tn, 0)
    random.seed(seed + 99)


palm(0,0,7.72,.235,(.12,.07),12,3.55,41)
proto('royal_palm')
palm(0,0,5.48,.146,(-.28,.1),12,2.9,53)
proto('queen_palm')
palm(0,0,5.26,.18,(1.38,-.26),12,3.68,7,seeds=False)
proto('coconut_palm')

def spray_atlas():
    """Three branching sprays and a dense tile for the clipped interior."""
    rng=np.random.default_rng(73)
    u=rng.uniform
    atlas=np.ones((1024,1024,4),'f')
    for k in range(4):
        tile=atlas[k//2*512:k//2*512+512,k%2*512:k%2*512+512]
        tile[:,:,:3]=.82 if k<3 else .51
        # A low alpha floor keeps thin leaves in box-filtered mips at cutoff .42.
        tile[:,:,3]=.14 if k<3 else 1
        def blade(x,y,a,l,w,value,stem=False):
            dx,dy=cos(a),sin(a)
            cx,cy=x+dx*l/2,y+dy*l/2
            r=int(l/2+w+2)
            x0,x1=max(0,int(cx)-r),min(512,int(cx)+r)
            y0,y1=max(0,int(cy)-r),min(512,int(cy)+r)
            if x1<=x0 or y1<=y0: return
            Y,X=np.mgrid[y0:y1,x0:x1]; X=X-cx; Y=Y-cy
            s=(X*dx+Y*dy)*2/l; t=(Y*dx-X*dy)/w
            mask=s*s+abs(t)**1.42<1
            color=value*(1+.13*t+.12*(abs(t)<.09)+.09*s)
            part=tile[y0:y1,x0:x1]
            part[mask,:3]=color[mask,None] * ([1,.81,.58] if stem else [1,1,.96])
            part[mask,3]=1
        if k==3:
            for _ in range(820):
                blade(u(-60,560),u(-60,560),u(0,tau),u(28,63),u(8,17),u(.56,1.03))
        else:
            blade(253,14,pi/2,420,5,.61,True)
            for j in range(13):
                side=(-1)**j
                y=67+27*j
                a=pi/2+side*u(.64,1.37)
                length=min(u(138,220),(448-y)/cos(a-pi/2))
                blade(253,y,a,length,3,.67,True)
                for i in range(15):
                    f=(i+1)/16; x=253+length*f*cos(a); h=y+length*f*sin(a)
                    b=a+(-1)**i*u(.38,1.44)
                    blade(x,h,b,u(40,76),u(8,17),u(.63,.98)+f*.05)
            for i in range(12):
                blade(253,378+i*4,pi/2+u(-1,1),u(44,74),u(10,18),u(.78,1))
            tile[:9,:,3]=tile[-9:,:,3]=tile[:,:9,3]=tile[:,-9:,3]=.14
        print('spray coverage',k,(tile[:,:,3]>.42).mean())
    material('spray',image('spray_c',atlas),rough=.82,two=True)

spray_atlas()
random.seed(831)
square=[(0,0),(1,0),(1,1),(0,1)]
def spray(points,normal,col,k=None):
    if k is None: k=random.randrange(3)
    inset=.04 if k==3 else .005
    uv=[((k%2+inset+x*(1-2*inset))/2,(k//2+inset+y*(1-2*inset))/2) for x,y in square]
    if (points[1]-points[0]).cross(points[3]-points[0]).dot(normal)<0:
        points=points[::-1]; uv=uv[::-1]
    face('spray',points,col,uv,normal,0)

def tuft(p,center,r,count,color):
    """A fork terminates in several small sprays, each lit as part of the crown."""
    outward=(p-center).normalized()
    for i in range(count):
        a=i*2.4+U(-.5,.5); d=direction(a)
        v=d*U(.28,1)+Z*U(-.65,.82)
        q=p+v*r*U(.29,1.05)
        if r<.5: q=p.lerp(q,.48); q.z=max(.18,q.z)
        n=(outward*.55+v*.88+Z*.18).normalized()
        axis=(v+Z*U(.13,1.2)).normalized()
        w=axis.cross(direction(U(0,tau))+Z*U(-1,1)).normalized()
        size=r*U(.54,1.02)*(1.26 if r<.5 else 1)
        u=w*size*.51; b=axis*size*.55
        c=mul(color,U(.88,1.14)*(.87+.09*v.z+.09*outward.dot(v)))
        spray([q-u-b,q+u-b,q+u+b,q-u+b],n,[mul(c,.77)]*2+[mul(c,1.08)]*2)

# Low, crooked scaffolds fork again before reaching the live oak's outer canopy.
tube('bark',[Z*z for z in (0,.4,1.35,2.45,3.4)],[.63,.45,.36,.34,.235],'b3a99c',10)
for i in range(10):
    d=direction(i*2.4); w=Z.cross(d)
    tube('bark',[Z*.74,d*.45+Z*.15,d*U(.78,1.36)],[.21,.165,.018],'978975',4)
    high=i>=7
    p=Z*(U(1.82,2.65) if not high else 3.02)
    q=p+d*U(.69,1.25)+Z*U(.77,1.54)
    r=q+d*(.48 if high else U(1.25,2.1))+w*U(-.7,.7)+Z*(2 if high else U(.28,1.22))
    tip=r+d*(.31 if high else U(.78,1.64))+Z*U(.77,1.58)
    tube('bark',[p,q,r,tip],[.216,.149,.087,.026],'ad9e90',6)
    for j in (-1,0,1):
        end=tip
        if j:
            base=q if j<0 else r
            mid=base+w*j*U(.55,1.07)+d*.45+Z*U(.25,.92)
            end=mid+w*j*.48+Z*U(.67,1.48)
            tube('bark',[base,mid,end],[.092,.055,.014],'a39884',4)
        tuft(end+Z*.28,Z*5.4,U(1.14,1.55),27,'647f40')
proto('oak')

random.seed(45)
for i in range(6):
    d=direction(i*2.4); w=Z.cross(d)
    p=d*.13; q=d*U(.24,.63)+Z*1.58
    r=q+d*.53+w*U(-.54,.54)+Z*1.04
    tip=r+d*U(.32,1.14)+Z*U(1.04,2.08)
    tube('bark',[p,q,r,tip],[.09,.069,.048,.014],'dfc8ae',6)
    for j in (-1,0,1):
        end=tip
        if j:
            mid=r+w*j*.48+Z*.58
            end=mid+w*j*.32+d*U(-.6,.5)+Z*U(.36,1.36)
            tube('bark',[r,mid,end],[.041,.023,.008],'c8b595',4)
        tuft(end,Z*3.9,U(.66,.94),29,'94ad47')
proto('shade_tree')

random.seed(182)
tube('bark',[Z*z for z in (0,.32,2,5,8)],[.5,.33,.28,.165,.04],'bcad97',9)
for i in range(18):
    d=direction(i*2.4); z=2.65+i*.33
    q=d*U(.66,1.22)+Z*(z-.56)
    end=d*U(1.75,2.45)*(1-.6*(i/18)**4)+Z*z
    tube('bark',[Z*max(.65,z-2),q,end],[.146,.09,.023],'a59784',5)
    tuft(end,Z*5.6,1.61,39,'44733b')
    tuft(q+Z*.81,Z*5.6,1.43,20,'3b6936')
proto('ficus')

random.seed(72)
for i in range(10):
    d=direction(i*2.4)
    p=d*U(.14,.39)+Z*U(.18,.51)
    tip=p+d*.095+Z*U(.13,.34)
    tube('bark',[Z*0,p,tip],[.018,.011,.003],'b29963',3)
    tuft(p,Z*.38,.39,5,'749437')
    w=Z.cross(d)*.11
    spray([tip-w-Z*.13,tip+w-Z*.13,tip+w+Z*.15,tip-w+Z*.15],d,'87a447')
proto('shrub')

# Recessed leafy backing with five beds of overlapping shoots.
random.seed(73)
for side in range(5):
    top=side==4
    n=Z if top else direction(side*pi/2)
    x=direction(0) if top else Z.cross(n)
    y=n.cross(x)
    p=Z*.465+n*(.465 if top else (.42 if side%2 else .44))
    a=x*(.5 if top or side%2 else .42); b=y*(.42 if top else .465)
    spray([p-a-b,p+a-b,p+a+b,p-a+b],n,'638331' if top else '688338',3)
    for j in range(25):
        q=p+x*((j%5-2)*.21+U(-.042,.042))+y*((j//5-2)*.18+U(-.085,.085))+n*.037
        u=x*U(.15,.22)+y*U(-.105,.105)+n*U(-.016,.016)
        v=y*U(.16,.235)+n*U(.011,.028)+x*U(-.12,.12)
        pts=[q-u-v,q+u-v,q+u+v,q-u+v]
        pts=[V((max(-.5,min(.5,t.x)),max(-.5,min(.5,t.y)),max(0,min(1,t.z)))) for t in pts]
        spray(pts,(n+Z*.38+x*U(-.29,.29)).normalized(),mul('75933c',U(.83,1.13)*(.71+.36*q.z)))
proto('hedge')

# Sabal boots, arching costa and pleated, split blades.
random.seed(106)
hub=Z*5.04
tube('trunk',[Z*z for z in (0,.15,.55,2,4,4.8,5.1)],[.24,.19,.146,.135,.134,.17,.19],'dbd0be',10,uvh=.8)
for i in range(54):
    d=direction(i*2.4); w=Z.cross(d); p=Z*(3.96+i*.018)+d*.137
    for sign in (-1,1):
        tip=p+d*U(.05,.13)+Z*U(.15,.29)+w*sign*.09
        face('frond',[p-w*.055,p+w*.055,tip+w*.034,tip-w*.034],random.choice(['8d6d47','745435','ac895f','a69373']))
for i in range(23):
    t=i/22; old=i>=20
    d=direction(i*2.4+U(-.19,.19)); w=Z.cross(d)
    a=1.5-2.39*t+U(-.22,.22)
    axis=d*cos(a)+Z*sin(a); up=axis.cross(w)
    p=hub+axis*U(.64,1.16)-Z*(t*.18)
    tube('frond',[hub,p,p+axis*.37],[.034,.019,.007],'aa9a52',3)
    col=random.choice(['769647','527536','85a44b','64823a'] if not old else ['927345','b59563'])
    span=U(1.05,1.44); length=U(.98,1.33)
    for j in range(17):
        b=(j/8-1)*span
        rib=axis*cos(b)+w*sin(b)
        v=rib*length*(1-.22*abs(b))
        m=p+v*.57+up*(.13*b*b-.068+.07*(j%2))-Z*.09*t
        e=p+v+up*(.18*b*b-.09)-Z*(.13+.53*t+U(-.09,.1))
        if j:
            c=mul(col,U(.72,1.19))
            face('frond',[p,m0,m],c)
            tip=(e+e0)*.5-Z*U(-.06,.11)
            face('frond',[m0,m,tip],mul(c,1.13))
            face('frond',[m0,tip,tip.lerp(e0,.68)],c)
            face('frond',[tip,m,tip.lerp(e,.68)],mul(c,1.17))
        m0,e0=m,e
proto('sabal_palm')

# Legacy random stream offsets in 32-bit words preserve the other seeded plants.
random.seed(106)
for _ in range(3370+9798+6502): random.getrandbits(32)


def crown(center,rad,count,boxy=1,flowers=False,tree=False):
    # Clipped superellipsoid with overlapping clusters, shaded into the crown.
    for i in range(count):
        t=U(-1,1); a=U(0,tau)
        v=direction(a)*sqrt(1-t*t)+Z*t
        d=V([math.copysign(abs(q)**boxy,q) for q in v])
        if boxy<.4:
            # Stratify the five visible faces, including the square corners.
            j=i//5
            u=((j%9)+U(.1,.9))/4.5-1
            w0=((j//9)%9+U(.1,.9))/4.5-1
            d=V([(1,u,w0),(-1,u,w0),(u,1,w0),(u,-1,w0),(u,w0,1)][i%5])
            v=d.normalized(); t=d.z
        p=center+V([r*q for r,q in zip(rad,d)])*U(.83 if boxy<.4 else .62,.99)
        n=(v+V((U(-.65,.65),U(-.65,.65),U(-.34,.81)))).normalized()
        u=n.orthogonal().normalized()*min(rad)*U(.32,.51)*(1.83 if tree else 1)
        w=n.cross(u)
        if boxy<.4:
            normal=Z if i%5==4 else direction((0,pi,pi/2,-pi/2)[i%5])
            p=center+d*rad[0]*U(.935,1.02)
            n=(normal*.84+n*.16).normalized()
            u=n.orthogonal().normalized()*rad[0]*U(.31,.39)
            w=n.cross(u)
        col=random.choice(['52712f','779341','456728','739037','91a94d'] if not tree else ['536e34','4a602b','829245','637c38'])
        if flowers and i%5==0: col=random.choice(['fc5683','e13773','c7286a']); u*=.53; w*=.53
        face('leaf',[p-u-w,p+u-w,p+u+w,p-u+w],mul(col,.89+.33*t),square,(v+Z*.39).normalized())
crown(Z*(.626*1.1),(.626,)*3,416,.7,True)
proto('bougainvillea')
for _ in range(32654): random.getrandbits(32)

for name,num,h in [('grass_clump',122,.69),('croton',66,.8),('banana',14,3)]:
    for i in range(num):
        d=direction(i*2.4); w=Z.cross(d); t=i/num
        grass=name=='grass_clump'; banana=name=='banana'
        base=Z*(0 if grass else (.41 if banana else .62)*(1-t))*h
        root=base+d*U(0,.14)
        col=random.choice(['778e34','566d2e','819940','9fa74b'] if name!='croton' else ['7e3523','cd5924','e1ae34','918629','4c672d'])
        if not grass: cylinder('frond',Z*0,root,.035 if banana else .009,'77803a',5,False)
        prev=None
        for j in range(11 if banana else 4):
            s=j/(10 if banana else 3)
            q=root+h*(d*s*(.12+.5*t)+Z*s*((1 if grass else .53)-s*(.13+.48*t)))
            width=(.225 if banana else .012 if grass else .064)*sin(pi*(.03+.97*s))**.68
            l,r=q-w*width,q+w*width-Z*(width*.45)
            if prev:
                a,b=prev; face('frond',[a,b,r,l],mul(col,.58+s*.55),square)
                if banana: cylinder('frond',(a+b)/2,(l+r)/2,.009,'a6b858',4,False)
                if banana and j%3==0: l+=d*.065
            prev=l,r
    proto(name)

B,S,D='262525','c7c8c1','4c4a45'
def rod(a,b,r,c,m='paint',n=8,end=None,cap=True):
    tube('metal' if m=='steel' else m,[a,b],[r,end or r],c,n,cap)
def pole(x,y,z,Z,r,c,m='paint',n=10,end=None):rod((x,y,z),(x,y,Z),r,c,m,n,end)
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

cycle(0,0,.022,1,'b94534',True)
proto('bicycle')
x=y=0; gold='ffad16'
for z,top_z,r,c in [(.018,.09,.152,B),(.09,.222,.107,D),(.204,.239,.152,gold),(.239,.781,.109,gold),(.759,.809,.148,gold),(.81,.89,.114,gold),(.89,.925,.048,D)]:
    pole(x,y,z,top_z,r,c,n=16,end=.069 if z==.81 else None)
for a in [0,pi/2,-pi/2]:
    d=V((cos(a),sin(a),0));p=V((x,y,.596))
    for t,u,r in [(.069,.196,.072),(.152,.184,.086),(.195,.229,.045)]:rod(p+d*t,p+d*u,r,gold,n=8)
for j in range(8):pole(x+.127*cos(j*pi/4),y+.127*sin(j*pi/4),.234,.259,.014,gold,n=6)

proto('hydrant')
def flag(base, d, staff, L, H, seed):
    """Hangs from the top of its staff: the fly droops, folded by gravity."""
    base, d = V(base), d.normalized(); top = base + d * staff; tube('metal', [base, top], [.073,.033], 'c9c2ae', 6); tube('paint', [top, top + d * .05], [.03, .02], 'c9a640', 8, True); out = V((d.y * .2 + .5, .8, 0)).normalized(); n, m = 14, 8; P = {}
    for i in range(n + 1):
        for j in range(m + 1):
            s, t = i / n, j / m; droop = .38; p = top - d * (H * (1 - t) + .04) + out * L * s * (1 - .5 * s * .6) * 1.14 + V((0, 0, -1)) * L * s * droop; side = out.cross(V((0, 0, 1))); P[i, j] = p + side * (.075 * math.sin(s * 9 + t * 2.4 + seed) * s ** .5)
    for i in range(n):
        for j in range(m): q = [P[i, j], P[i + 1, j], P[i + 1, j + 1], P[i, j + 1]]; face('flag', q, (1, 1, 1), [(i / n, j / m), ((i + 1) / n, j / m), ((i + 1) / n, (j + 1) / m), (i / n, (j + 1) / m)])


flag((0,0,0),Z,7.95,2.05,1.08,20)
pole(0,0,0,.21,.126,S,'metal')
proto('flagpole')
for panel in ('rail','picket'):
    c='f5f2e8' if panel=='picket' else '9b8060'
    for z in (.28,.84):
        box('wood',(-1,-.034,z),(1,.034,z+.104),c)
    for x in (-.947,.947):
        box('wood',(x-.052,0,0),(x+.052,.11,1.14),c)
        box('wood',(x-.063,-.01,1.14),(x+.063,.12,1.18),c)
    if panel=='picket':
        for i in range(14):
            x=(i-6.5)/7
            box('wood',(x-.05,-.059,.06),(x+.05,-.035,1.014),c)
            for y in (-.059,-.035): face('wood',[(x-.05,y,1.014),(x+.05,y,1.014),(x,y,1.13)],c)
    proto(panel)
for j in range(6):
    y=j*.09-.24
    box('wood',(-.94,y,.423),(.94,y+.078,.47),'b68659')
for j in range(4):
    y=.21+j*.018
    box('wood',(-.94,y,.542+j*.101),(.94,y+.048,.628+j*.101),'986242')
for x in (-.72,.72):
    for y in (-.19,.19):
        cylinder('metal',(x,y,0),(x,y,.42),.035,D)
    beam('metal',(x,-.23,.392),(x,.24,.392),.07,.064,B)
    beam('metal',(x,.24,.392),(x,.324,.94),.058,.053,B)
    tube('metal',[(x,-.17,.43),(x,-.17,.68),(x,.24,.68)],.023,D)
proto('bench')
tube('paint',[Z*z for z in (0,.04,.76,.78,.83,.89,.91)],[.255,.28,.307,.33,.32,.257,.18],'234039',20)
cylinder('paint',Z*.79,Z*.81,.29,'111712',20)
for i in range(24):
    d=direction(i*tau/24)
    beam('metal',d*.28+Z*.06,d*.306+Z*.75,.03,.027,'39544e')
proto('trashcan')
for i in (-1,1):
    face('concrete',[(i*.9,y,z) for y,z in [(-.096,0),(.096,0),(.063,.135),(-.063,.135)]],'c6c6ba')
    cylinder('metal',(.68*i,0,.135),(.68*i,0,.141),.021,D)
for a,b in [((-.096,0),(-.063,.135)),((-.063,.135),(.063,.135)),((.063,.135),(.096,0))]:
    face('concrete',[(-.9,*a),(.9,*a),(.9,*b),(-.9,*b)],'ffffff')
proto('wheelstop')
pole(0,0,0,10,.17,'ad977f','bark',12,.092)
for z in (8.36,9.53):
    box('wood',(-1.21,.1,z),(1.21,.215,z+.145),'8e7559')
    for x in (-1.04,-.51,.51,1.04):
        pole(x,.157,z+.145,z+.35,.037,B)
        for a in (.21,.268,.326): pole(x,.157,z+a,z+a+.024,.073,'9ca9a1')
    for x in (-.76,.76): beam('metal',(0,.12,z-.54),(x,.12,z),.032,.036,S)
pole(.35,0,6.85,7.92,.25,'a6aba1','paint',16)
for z in (6.86,7.22,7.88): pole(.35,0,z,z+.047,.27,D,'metal',16)
proto('powerpole')
box('paint',(-.43,-.43,.02),(.43,.43,.84),'a9a8a0')
for z in (.025,.8): box('metal',(-.444,-.444,z),(.444,.444,z+.053),S)
for i in range(4):
    d=direction(i*pi/2); w=Z.cross(d)
    a=d*.432-w*.368+Z*.128; b=a+w*.736
    face('paint',[a,b,b+Z*.61,a+Z*.61],D)
    for j in range(17): beam('metal',a+Z*(j*.036),b+Z*(j*.036),.028,.017,'989b92')
pole(0,0,.85,.86,.367,B,'paint',24)
pole(0,0,.86,.885,.087,S)
for i in range(9): cylinder('metal',Z*.882,direction(tau*i/9)*.362+Z*.88,.008,S,5)
proto('acunit')
K.export(K.KIT)
