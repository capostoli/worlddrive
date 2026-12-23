"""WorldDrive | metres, Z up, radians except preview. Colours are RRGGBB strings or linear RGB tuples.
begin(seed=41) resets scene + batches.
lin(hex) converts sRGB to linear.
box(mat, lo, hi, col, step=9, rot=0, about=None, skip='', grime=None, tilt=None) opposite XYZ corners, skip enswtb.
quad(mat, pts, col, uv=None) CCW list of XYZ, optional list of UV pairs. Also triangles.
face(mat, pts, col, uv=None, nrm=None, ao=1) like quad with optional normals.
grid(mat,a,b,c,d,col,step=.5,uv=None,grime=None) subdivided quad, uv rectangle.
beam(mat,a,b,w,h,col,up=(0,0,1)) rectangular beam between XYZ.
prism(mat, points, z0,z1,col) extrudes CCW XY polygon.
cylinder(mat,a,b,r,col,n=12,cap=True) straight between XYZ.
tube(mat,path,rad,col,n=8,cap=False,uvh=None) radius scalar or list.
wall(p0,p1,z0,z1,material,colour,openings=[]) XY left to right viewed outside, openings (start,end,bottom,top[,kind[,frame]]) metres, kind glass/shopglass/garage/door/open.
gable/hip/shed/flat(x,X,y,Y,z,rise,material,colour,overhang=.4,trim='eeeade',ribs=True) ridge along X, shed high north, flat omits rise.
awning(p0,p1,z,depth,drop,colour) XY like wall.
sign_text(text,font,height,depth,colour,at=(0,0,0),right=(1,0,0),up=(0,0,1),width=None) centred, font path or None.
atlas(name,pixels) registers HxWx3/4 numpy sRGB floats or bytes, row zero top, returns material key.
decal(mat,pts,uv=(0,0,1,1),colour='ffffff') bottom-left first CCW, UV from bottom.
inst(name,x,y,angle=0,scale=1,z=0) scale scalar or XYZ.
bake_ao(rays=12,reach=4.5) darkens occluded corners once.
export(path) writes GLB.
preview(glb,out_dir,cameras) list (name,x,y,z,heading,horizontal_fov) degrees.
_material creates a vertex colour material. _flush builds merged meshes. _local gives wall axes. _roof builds slopes.

import kit as k
k.begin(7)
cream='f3dfbf'
blue='236582'
front=[(.6,3,.55,2.6,'shopglass'),(3.4,4.6,0,2.6,'door'),(5,7.4,.55,2.6,'shopglass')]
k.wall((0,0),(8,0),0,4,'stucco',cream,front)
k.wall((8,0),(8,6),0,4,'stucco',cream)
k.wall((8,6),(0,6),0,4,'stucco',cream)
k.wall((0,6),(0,0),0,4,'stucco',cream)
k.gable(0,8,0,6,4,1,'metalroof','c6c6bb')
k.awning((.3,0),(7.7,0),3.2,1,.36,blue)
k.sign_text('GULF MARKET',None,.42,.035,blue,(4,-.04,3.56))
k.box('concrete',(-2,-4,-.15),(10,7,0),'ffffff')
k.inst('bench',1.5,-1)
k.inst('bicycle',7,-1,1.22)
k.inst('royal_palm',-1,-2)
k.inst('croton',-1,-1)
k.inst('hedge',9,2,0,(1,4,1))
k.inst('trashcan',5,-1)
k.inst('acunit',8.6,5)
k.inst('wheelstop',3,-3)
k.bake_ao()
k.export('market.glb')
views=[('front',4,-13,2,0,65)]
k.preview('market.glb','views',views)
"""
import bpy, math, os, random, time
import numpy as np
from mathutils import Vector as V, Matrix
from mathutils.bvhtree import BVHTree


KIT=os.path.abspath(os.path.join(os.path.dirname(__file__),'../../public/data/blender/kit.glb'))
TILE=dict(stucco=2,siding=2,battens=2,brick=2,block=2,metalroof=4,shingle=3,tileroof=2,flatroof=6,wood=1,concrete=4,asphalt=6,pavers=2,brickpave=2,grass=5,mulch=2,trunk=.8,bark=1)
MATS={}
def begin(seed=41):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    random.seed(seed)
    S.clear()
    MATS.clear()
def lin(c):
    if not isinstance(c,str): return tuple(c)
    c=c.lstrip('#')
    c = [int(c[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c)
class Store:
    def __init__(s): s.p, s.n, s.uv, s.c, s.k, s.f = [], [], [], [], [], []
S = {}
def face(mat, pts, col, uv=None, nrm=None, ao=1):
    """pts anticlockwise from outside. ao: 1 trace it, 0 the colour already carries its shade."""
    if isinstance(col,str): col=lin(col)
    elif isinstance(col,list) and np.isscalar(col[0]): col=tuple(col)
    s = S.setdefault(mat, Store()); p = [V(q) for q in pts]
    if nrm is None: a = (p[1] - p[0]).cross(p[-1] - p[0]); nrm = a.normalized() if a.length > 1e-12 else V((0, 0, 1))
    ns = nrm if isinstance(nrm, list) else [nrm] * len(p)
    if uv is None:
        t = TILE.get(mat, 1.); m = ns[0]; ax = max(range(3), key=lambda i: abs(m[i])); uv = [((q.y, q.z) if ax == 0 else (q.x, q.z) if ax == 1 else (q.x, q.y)) for q in p]; uv = [(a / t, b / t) for a, b in uv]
    s.f.append(len(p))
    for i, q in enumerate(p): s.p.append(q[:]); s.n.append(ns[i][:]); s.uv.append(uv[i]); s.c.append(col[i] if isinstance(col, list) else col); s.k.append(ao)
def grid(mat, a, b, c, d, col, step=.5, uv=None, grime=None):
    """Bilinear patch cut into cells so ambient shade and weathering have vertices to live on."""
    a, b, c, d = map(V, (a, b, c, d)); nu = max(1, math.ceil(max((b - a).length, (c - d).length) / step)); nv = max(1, math.ceil(max((d - a).length, (c - b).length) / step))
    P = lambda i, j: (a.lerp(b, i / nu)).lerp(d.lerp(c, i / nu), j / nv)
    base = lin(col) if isinstance(col, str) else col
    def C(q): return tuple(x * grime(q) for x in base) if grime else base
    for i in range(nu):
        for j in range(nv):
            q = [P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)]
            t = [(uv[0] + (uv[2] - uv[0]) * x / nu, uv[1] + (uv[3] - uv[1]) * y / nv) for x, y in ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))] if uv else None
            face(mat, q, [C(x) for x in q] if grime else base, t)
def box(mat, lo, hi, col, step=9, rot=0, about=None, skip='', grime=None, tilt=None):
    x, y, z = lo; X, Y, Z = hi; o = V(about) if about else (V(lo) + V(hi)) / 2; M = Matrix.Rotation(rot, 3, 'Z')
    if tilt is not None: M = tilt
    t = lambda *q: (M @ (V(q) - o)) + o
    F = {'e': ((X, y, z), (X, Y, z), (X, Y, Z), (X, y, Z)), 'w': ((x, Y, z), (x, y, z), (x, y, Z), (x, Y, Z)), 'n': ((X, Y, z), (x, Y, z), (x, Y, Z), (X, Y, Z)),
         's': ((x, y, z), (X, y, z), (X, y, Z), (x, y, Z)), 't': ((x, y, Z), (X, y, Z), (X, Y, Z), (x, Y, Z)), 'b': ((x, Y, z), (X, Y, z), (X, y, z), (x, y, z))}
    for k, q in F.items():
        if k not in skip: grid(mat, *[t(*p) for p in q], col, step, grime=grime)
def beam(mat, a, b, w, h, col, up=(0, 0, 1)):
    a, b = V(a), V(b); d = (b - a).normalized(); s = d.cross(V(up)); s = (s.normalized() if s.length > 1e-4 else V((1, 0, 0))) * w / 2; u = s.cross(d).normalized() * h / 2; L = (b - a).length; c = lin(col) if isinstance(col, str) else col
    for p, q in ((s + u, -s + u), (-s + u, -s - u), (-s - u, s - u), (s - u, s + u)): face(mat, [a + p, b + p, b + q, a + q], c, [(0, 0), (L, 0), (L, .1), (0, .1)] if mat == 'wood' else None)
    for e, sg in ((a, 1), (b, -1)): r = [e + s + u, e - s + u, e - s - u, e + s - u]; face(mat, r if sg > 0 else r[::-1], c)
def tube(mat, path, rad, col, n=8, cap=False, uvh=None):
    path = [V(p) for p in path]; rad = rad if isinstance(rad, (list, tuple)) else [rad] * len(path); cols = col if isinstance(col, list) else [lin(col) if isinstance(col, str) else col] * len(path); rings = []; ref = None; L = 0
    for i, p in enumerate(path):
        d = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized(); ref = (ref - d * ref.dot(d)).normalized() if ref else (d.orthogonal()).normalized(); w = d.cross(ref); L += (p - path[i - 1]).length if i else 0
        rings.append([(p + (ref * math.cos(t) + w * math.sin(t)) * rad[i], ref * math.cos(t) + w * math.sin(t), L) for t in [2 * math.pi * k / n for k in range(n)]])
    for i in range(len(rings) - 1):
        for k in range(n):
            q = [rings[i][k], rings[i][(k + 1) % n], rings[i + 1][(k + 1) % n], rings[i + 1][k]]; h = uvh or 1.
            face(mat, [x[0] for x in q], [cols[i], cols[i], cols[i + 1], cols[i + 1]], [(k / n, q[0][2] / h), ((k + 1) / n, q[0][2] / h), ((k + 1) / n, q[2][2] / h), (k / n, q[2][2] / h)], [x[1] for x in q])
    if cap: face(mat, [x[0] for x in rings[-1]], cols[-1]); face(mat, [x[0] for x in rings[0]][::-1], cols[0])


quad=face
def cylinder(mat,a,b,r,col,n=12,cap=True): tube(mat,[a,b],r,col,n,cap)
def prism(mat,points,z0,z1,col):
    a,b=[[(x,y,z) for x,y in points] for z in (z0,z1)]
    face(mat,a[::-1],col); face(mat,b,col)
    for i in range(len(a)): face(mat,[a[i-1],a[i],b[i],b[i-1]],col)
def inst(name,x,y,angle=0,scale=1,z=0):
    o=bpy.data.objects.new('inst:'+name,None)
    bpy.context.scene.collection.objects.link(o)
    o.location=(x,y,z); o.rotation_euler.z=angle; o.scale=(scale,)*3 if np.isscalar(scale) else scale
    return o
def decal(mat,pts,uv=(0,0,1,1),colour='ffffff'):
    a,b,c,d=uv
    face(mat,pts,colour,[(a,b),(c,b),(c,d),(a,d)])
def _material(name):
    m=bpy.data.materials.new(name); m.use_nodes=True
    nt=m.node_tree; a=nt.nodes.new('ShaderNodeVertexColor'); a.layer_name='Color'
    nt.links.new(a.outputs[0],nt.nodes['Principled BSDF'].inputs['Base Color'])
    return m
def atlas(name,pixels):
    a=np.asarray(pixels); h,w,k=a.shape
    if a.dtype.kind in 'ui': a=a/255
    rgba=np.ones((h,w,4),np.float32); rgba[:,:,:k]=a[::-1]
    im=bpy.data.images.new(name,w,h,alpha=k==4); im.pixels.foreach_set(rgba.ravel()); im.pack()
    m=MATS[name]=_material(name); nt=m.node_tree; b=nt.nodes['Principled BSDF']
    t=nt.nodes.new('ShaderNodeTexImage'); t.image=im
    nt.links.new(t.outputs[0],b.inputs['Base Color'])
    if k==4: nt.links.new(t.outputs[1],b.inputs['Alpha'])
    return name
def sign_text(text,font,height,depth,colour,at=(0,0,0),right=(1,0,0),up=(0,0,1),width=None):
    if not text.strip(): return
    s,col,res,bold,spacing,slant,mat=text,colour,4,0,1,0,'letters'
    cu = bpy.data.curves.new('t', 'FONT'); cu.body = s; cu.font = bpy.data.fonts.load(str(font),check_existing=True) if font else cu.font; cu.align_x = 'CENTER'; cu.resolution_u = res; cu.offset = bold; cu.space_character = spacing; cu.shear = slant; cu.fill_mode = 'BOTH' if depth else 'FRONT'; cu.extrude=depth*.35/height
    o = bpy.data.objects.new('t', cu); bpy.context.scene.collection.objects.link(o); bpy.context.view_layer.update(); me = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    if not len(me.vertices):
        bpy.data.objects.remove(o,do_unlink=True)
        return
    co = [v.co.copy() for v in me.vertices]; x0, x1 = min(c.x for c in co), max(c.x for c in co); y0, y1 = min(c.y for c in co), max(c.y for c in co)
    k = height / (y1 - y0); kx = k if width is None else width / (x1 - x0); r, u, at = V(right).normalized(), V(up).normalized(), V(at); nn = r.cross(u); c = lin(col)
    thickness=max(abs(v.z) for v in co)*2
    kz=depth/thickness if thickness else 0
    for p in me.polygons:
        q = [at + r * ((co[i].x - (x0 + x1) / 2) * kx) + u * ((co[i].y - (y0 + y1) / 2) * k) + nn*co[i].z*kz for i in p.vertices]
        if len(q) >= 3:
            face(mat, q, c, [(0, 0)] * len(q), None, 0)
    o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh_clear(); bpy.data.objects.remove(o)
def bake_ao(rays=12, reach=4.5):
    P, F, o = [], [], 0
    for s in S.values():
        P += s.p
        for n in s.f: F.append(tuple(range(o, o + n))); o += n
    bvh = BVHTree.FromPolygons(P, F, all_triangles=False); dirs = []
    for i in range(rays): u, t = (i + .5) / rays, i * 2.39996; r = math.sqrt(u); dirs.append((r * math.cos(t), r * math.sin(t), math.sqrt(1 - u)))
    memo = {}; cast = bvh.ray_cast; tot = 0
    for name, s in S.items():
        for i, (p, n, k) in enumerate(zip(s.p, s.n, s.k)):
            if not k: continue
            key = (round(p[0], 2), round(p[1], 2), round(p[2], 2), round(n[0], 1), round(n[1], 1), round(n[2], 1)); a = memo.get(key)
            if a is None:
                nv = V(n); t = nv.orthogonal().normalized(); b = nv.cross(t); og = V(p) + nv * .025; hit = 0.
                for x, y, z in dirs:
                    d = cast(og, t * x + b * y + nv * z, reach)[3]
                    if d is not None: hit += (1 - d / reach) ** .7
                a = memo[key] = (1. if name == 'canvas' else .42 + .58 * max(0., 1 - hit / rays)); tot += 1
            s.c[i] = tuple(c * a for c in s.c[i])
    print('traced', tot, 'points')
def _flush(parent=None):
    tris = 0
    for name, s in S.items():
        n = len(s.p); me = bpy.data.meshes.new(name); fl = np.array(s.f); st = np.concatenate([[0], np.cumsum(fl)[:-1]]); me.vertices.add(n); me.vertices.foreach_set('co', np.array(s.p, np.float32).ravel()); me.loops.add(n); me.loops.foreach_set('vertex_index', np.arange(n)); me.polygons.add(len(fl)); me.polygons.foreach_set('loop_start', st)
        me.uv_layers.new(name='UVMap').data.foreach_set('uv', np.array(s.uv, np.float32).ravel()); me.update(calc_edges=True); me.polygons.foreach_set('use_smooth', np.ones(len(fl), bool)); me.normals_split_custom_set([tuple(x) for x in s.n])
        c = me.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER'); c.data.foreach_set('color', np.concatenate([np.clip(np.array(s.c, np.float32), 0, 1), np.ones((n, 1), np.float32)], 1).ravel()); me.color_attributes.active_color = c; me.materials.append(MATS[name] if name in MATS else MATS.setdefault(name,_material('kit:'+name)))
        o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o); o.parent=parent; t = int((fl - 2).sum()); tris += t; print(f'  {name:10s} {t:7d}')
    print('triangles', tris)

    S.clear()
def export(path):
    _flush()
    path=os.path.abspath(path); os.makedirs(os.path.dirname(path),exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=path,export_format='GLB',export_yup=True,export_image_format='WEBP',export_image_quality=80,export_vertex_color='ACTIVE',export_meshopt_compression_enable=True)
    # Blender 5 maps dithered transparency to BLEND. All kit cutouts use alpha test.
    import struct,json
    with open(path,'rb') as f:
        header=f.read(20)
        data=json.loads(f.read(struct.unpack_from('<I',header,12)[0]))
        tail=f.read()
    changed=False
    for m in data.get('materials',[]):
        if m.get('alphaMode')=='BLEND':
            m.update(alphaMode='MASK',alphaCutoff=.42)
            changed=True
    if changed:
        raw=json.dumps(data,separators=(',',':')).encode()
        raw+=b' '*(-len(raw)%4)
        with open(path,'wb') as f:
            f.write(header[:8]+struct.pack('<II',20+len(raw)+len(tail),len(raw))+header[16:]+raw+tail)

def _local(p0,p1):
    a=V((*p0,0)); d=V((*p1,0))-a; L=d.length; d.normalize(); n=V((d.y,-d.x,0))
    return L,lambda x,z,t=0:a+d*x+V((0,0,z))+n*t
def wall(p0,p1,z0,z1,material,colour,openings=()):
    L,P=_local(p0,p1)
    def panel(a,b,c,d):
        if b>a and d>c:
            t=TILE.get(material,1)
            decal(material,[P(a,c),P(b,c),P(b,d),P(a,d)],(a/t,c/t,b/t,d/t),colour)
    start=0
    for a,b,c,d,*opt in sorted(openings):
        panel(start,a,z0,z1); panel(a,b,z0,c); panel(a,b,d,z1); start=b
        m=opt[0] if opt else 'glass'; f=opt[1] if len(opt)>1 else 'f4efe6'
        q=[(a,c),(b,c),(b,d),(a,d)]
        for i,(x,z) in enumerate(q):
            u,v=q[i-1]
            face(material,[P(u,v),P(x,z),P(x,z,-.12),P(u,v,-.12)],colour)
            beam('paint',P(u,v,-.035),P(x,z,-.035),.105,.16,f,up=P(0,0,1)-P(0,0))
        if m=='open': continue
        decal(m,[P(x,z,-.119) for x,z in q],(a/9,0,b/9,1) if m=='shopglass' else (0,0,1,1))
        if m=='door':
            x=b-.14; z=c+.46*(d-c)
            cylinder('metal',P(x,z,-.12),P(x,z,-.055),.038,'c6aa71')
            beam('metal',P(x,z,-.05),P(x-.11,z,-.05),.03,.024,'d9be89')
        if m in ('glass','shopglass'):
            beam('paint',P(a-.06,c),P(b+.06,c),.34,.065,f)
            beam('paint',P((a+b)/2,c,-.09),P((a+b)/2,d,-.09),.035,.04,f)
            beam('paint',P(a,c+.69*(d-c),-.09),P(b,c+.69*(d-c),-.09),.035,.04,f)
    panel(start,L,z0,z1)
def awning(p0,p1,z,depth,drop,colour):
    L,P=_local(p0,p1); a,b=P(0,z-drop,depth),P(L,z-drop,depth)
    face('canvas',[a,b,P(L,z),P(0,z)],colour)
    face('canvas',[a-V((0,0,.18)),b-V((0,0,.18)),b,a],colour)
    for x in (0,L): beam('metal',P(x,z-drop),P(x,z-drop,depth),.035,.035,'aca89b')
def _roof(kind,x,X,y,Y,z,rise,material,colour,overhang,trim,ribs):
    x-=overhang; X+=overhang; y-=overhang; Y+=overhang
    a,b,c,d=[V((i,j,z)) for i,j in [(x,y),(X,y),(X,Y),(x,Y)]]
    h=min((Y-y)/2,(X-x)/2) if kind=='hip' else 0
    l=V((x+h,(y+Y)/2,z+rise)); r=V((X-h,l.y,l.z)); u=V((0,0,1))
    if kind in ('shed','flat'):
        c.z=d.z=z+rise; slopes=[(a,b,c,d)]
        for i,j in ((b,c),(c,d),(d,a)):
            beam('paint',i-u*.08,j-u*.08,.16,.16,trim)
            if rise:
                pts=[i,j]
                if j.z>z: pts.append(V((j.x,j.y,z)))
                if i.z>z: pts.append(V((i.x,i.y,z)))
                face('paint',pts[::-1],trim)
    else:
        slopes=[(a,b,r,l),(c,d,l,r)]
        if h: slopes.extend([(b,c,r,r),(d,a,l,l)])
        else:
            for i,j,k in [(b,c,r),(d,a,l)]:
                face('paint',[i,j,k],trim)
                for e in (i,j): beam('paint',e,k,.1,.14,trim)
        if (l-r).length>.001: beam(material,l,r,.21,.09,colour)
        if h:
            for p,q in ((a,l),(b,r),(c,r),(d,l)): beam(material,p,q,.15,.064,colour)
    for i,j,k,m in slopes:
        e=(j-i).normalized(); v=e.cross(m-i).normalized().cross(e); t=TILE.get(material,1)
        pts=[i,j,k] if k==m else [i,j,k,m]
        face(material,pts,colour,[((p-i).dot(e)/t,(p-i).dot(v)/t) for p in pts])
        if ribs and material=='metalroof':
            for s in np.arange(.2,(j-i).length,.4).tolist():
                f=min(1,s/max(.001,(m-i).dot(e)),((j-i).length-s)/max(.001,(j-k).dot(e)))
                beam(material,i+s*e,i+s*e+v*((m-i).dot(v)*f),.03,.055,colour)
        beam('paint',i-u*.08,j-u*.08,.16,.16,trim)
        beam('metal',i-u*.06-v*.09,j-u*.06-v*.09,.115,.09,trim)
    face('paint',[(p.x,p.y,z-.15) for p in (d,c,b,a)],trim)
def gable(x,X,y,Y,z,rise=1,material='metalroof',colour='ffffff',overhang=.4,trim='eeeade',ribs=True): _roof('gable',**locals())
def hip(x,X,y,Y,z,rise=1,material='shingle',colour='ffffff',overhang=.4,trim='eeeade',ribs=True): _roof('hip',**locals())
def shed(x,X,y,Y,z,rise=1,material='metalroof',colour='ffffff',overhang=.4,trim='eeeade',ribs=True): _roof('shed',**locals())
def flat(x,X,y,Y,z,material='flatroof',colour='ffffff',overhang=.4,trim='eeeade',ribs=True): _roof('flat',rise=0,**locals())

def preview(glb,out_dir,cameras):
    from mathutils import Vector
    out=str(out_dir); os.makedirs(out,exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mats={}; protos={}
    if os.path.exists(KIT):
        bpy.ops.import_scene.gltf(filepath=KIT)
        mats={m.name:m for m in bpy.data.materials}
        for o in bpy.context.scene.objects:
            o.hide_render=True
            if o.name.startswith('proto:'): protos[o.name[6:]]=list(o.children)
    bpy.ops.import_scene.gltf(filepath=os.path.abspath(glb))
    sc=bpy.context.scene
    for o in list(sc.objects):
        if o.hide_render: continue
        for slot in o.material_slots:
            if slot.material:
                key=slot.material.name.split('.')[0]
                if key in mats: slot.material=mats[key]
        if o.name.startswith('inst:'):
            for child in protos.get(o.name[5:].split('.')[0],[]):
                copy=child.copy(); copy.parent=o; copy.hide_render=False; sc.collection.objects.link(copy)
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sc.collection.objects.link(sun)
    sun.data.energy = 4.2; sun.data.angle = math.radians(0.6); sun.data.color = (1, .95, .86)
    sun.rotation_euler = Vector((71.4, -55.9, 107.5)).to_track_quat('Z', 'Y').to_euler()   # the game's day sun
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND'); bg.inputs[0].default_value = (.42, .6, .9, 1); bg.inputs[1].default_value = .85
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.sensor_fit = 'HORIZONTAL'; cam.data.clip_start = .1
    r = sc.render; r.engine = 'BLENDER_EEVEE'; r.resolution_x, r.resolution_y = 1280, 800; r.image_settings.file_format = 'JPEG'; r.image_settings.quality = 90
    sc.eevee.taa_render_samples = 24
    try: sc.eevee.use_raytracing = True
    except Exception: pass
    for k,x,y,z,h,f in cameras:
        cam.location=(x,y,z); cam.rotation_euler=(math.pi/2,0,-math.radians(h)); cam.data.angle=math.radians(f)
        r.filepath=os.path.abspath(os.path.join(out,k+'.jpg')); bpy.ops.render.render(write_still=True)
