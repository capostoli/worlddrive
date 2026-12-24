"""Small automotive surface modeller. Coordinates are in metres, Y right."""
import bpy, math, json, sys
import numpy as np
from pathlib import Path
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt
from collections import defaultdict
from math import sin, cos, pi
A=np.asarray
X,Y,Z=np.eye(3)
black=.009
silver=.58
def reset(low=False,nose=0,back=0):
    global corners
    corners=dict(nose=nose,back=back)
    global lod, parts, both, building_wheel
    lod=low
    both=True
    building_wheel=False
    parts=defaultdict(list)
    bpy.ops.wm.read_factory_settings(use_empty=True)
def unit(v):
    return v/np.maximum(np.linalg.norm(v,axis=-1,keepdims=True),1e-14)
def cross(a,b):
    return np.cross(a,b)

# Triangle records carry position and normal together through clipping.
def grid(rows,face=None,smooth=True,normals=None):
    p=A(rows,float)
    a,b,c,d=p[:-1,:-1],p[:-1,1:],p[1:,1:],p[1:,:-1]
    f=cross(c-a,d-b)
    n=np.zeros_like(p)
    for i,j in [(0,0),(0,1),(1,1),(1,0)]:
        n[i:i+len(f),j:j+f.shape[1]]+=unit(f)
    if smooth=='loop':
        n[:,0]=n[:,-1]=n[:,0]+n[:,-1]
    q=np.concatenate((p,unit(n) if normals is None else normals),axis=2)
    t=np.stack([q[:-1,:-1],q[:-1,1:],q[1:,1:],q[1:,:-1]],axis=2).reshape(-1,4,6)
    if not smooth:t[:,:,3:]=unit(f.reshape(-1,1,3))
    if face is not None and (f@face).sum()<0:
        t=t[:,::-1].copy()
        t[:,:,3:]*=-1
    return t[:,[0,1,2,0,2,3]].reshape(-1,3,6)
def _basis(p,count,creases,radius):
    # Solve for second derivatives of the basis functions. One shared
    # chord vector keeps corresponding stations aligned on every rail.
    eye=np.eye(len(p))
    h=np.maximum(1e-6,np.linalg.norm(np.diff(p,axis=0),axis=-1).mean(axis=1))
    knots=[0,*sorted(set(creases)),len(h)]
    result=[]
    for lo,hi in zip(knots,knots[1:]):
        n=hi-lo
        b=eye[lo:hi+1]
        d=h[lo:hi]
        slope=np.diff(b,axis=0)/d[:,None]
        m=np.zeros_like(b)
        diag=2*(d[:-1]+d[1:])
        m[1:-1]=6*np.diff(slope,axis=0)
        for j in range(1,n-1):
            f=d[j]/diag[j-1]
            diag[j]-=f*d[j]
            m[j+1]-=f*m[j]
        for j in range(n-1,0,-1):
            m[j]=(m[j]-d[j]*m[j+1])/diag[j-1]
        for j,L in enumerate(d):
            i=lo+j
            start=min(.24,radius/L) if i in creases and not lod else 0
            end=min(.24,radius/L) if i+1 in creases and not lod else 0
            bend=np.linalg.norm(np.einsum('ij,jkl->ikl',m[j:j+2],p),axis=2).mean(1).max()*L
            steps=1 if lod else count+int(bend>.56)+int(bend>1.3)
            for t in np.linspace(start,1-end,steps+1):
                if t==0 and i:continue
                s=1-t
                val=s*b[j]+t*b[j+1]+L*L/6*((s**3-s)*m[j]+(t**3-t)*m[j+1])
                der=slope[j]+L/6*((1-3*s*s)*m[j]+(3*t*t-1)*m[j+1])
                if start and t==start:
                    left=result[-1][0]
                    result.append(((left+2*eye[i]+val)/4,(val-left)/(2*L*start)))
                result.append((val,der))
    return np.array(result).transpose(1,0,2)

def curves(p,count,creases=(),radius=.006):
    p=A(p,float)
    return np.einsum('ij,jkl->ikl',_basis(p,count,creases,radius)[0],p)

def patch(rows,face,nu=2,nv=2,creases=(),columns=(),radius=.006,raw=False,row_reference=None):
    p=A(rows,float)
    u,du=_basis(p.transpose(1,0,2),nu,columns,radius)
    v,dv=_basis(p if row_reference is None else A(row_reference),nv,creases,radius)
    def surface(a,b):return np.einsum('ij,jkl,mk->iml',a,p,b,optimize=True)
    pts=surface(v,u)
    normals=unit(cross(surface(v,du),surface(dv,u)))
    if raw:return pts,normals
    return grid(pts,face,normals=normals)

def emit(name,t,color=.026):
    if not len(t):return
    t=A(t).copy()
    if lod:
        if name=='roof':name='body'
        if name in ('trim','lens','caliper','amber'):
            if name=='amber':color=(.85,.18,.01)
            name='dark'
    if both and not building_wheel:
        u=t[:,::-1].copy()
        u[:,:,[1,4]]*=-1
        t=np.concatenate([t,u])
    parts[name].append((t,np.broadcast_to(color,(3,))))
def panel(name,p,face=None,color=.026,smooth=True):
    emit(name,grid(p,face,smooth),color)
def shift(t,depth):
    s=t.copy()
    s[:,:,:3]+=depth*s[:,:,3:]
    s[:,:,1]=np.where(abs(t[:,:,1])<1e-6,0,s[:,:,1])
    return s
def inside(points,poly):
    x,y=points.T
    mask=np.zeros(len(x),bool)
    for (a,b),(c,d) in zip(poly,np.roll(poly,-1,axis=0)):
        if b!=d:mask^=((b>y)!=(d>y))&(x<a+(y-b)*(c-a)/(d-b))
    return mask
def split(mesh,polygon,view='side'):
    """Constrain only crossed triangles, transferring attributes barycentrically."""
    poly=A(polygon,float)
    axis={'side':1,'front':0,'rear':0,'top':2,'nose':0,'back':0}[view]
    def project(t):
        xy=np.delete(t[:,:,:3],axis,axis=2)
        if view in ('nose','back'):
            xy[:,:,0]+=corners[view]+(-1 if view=='nose' else 1)*t[:,:,0]
        return xy
    normal={'side':Y,'front':X,'rear':-X,'top':Z,'nose':X+Y,'back':Y-X}[view]
    xy=project(mesh)
    lo,hi=xy.min(1),xy.max(1)
    ok=(mesh[:,:,3:].mean(1)@normal>0)&((hi>=poly.min(0))&(lo<=poly.max(0))).all(1)
    cuts=defaultdict(list)
    for a,b in zip(poly,np.roll(poly,-1,axis=0)):
        for i in np.flatnonzero(ok&((hi>=np.minimum(a,b))&(lo<=np.maximum(a,b))).all(1)):
            cuts[i].append((a,b))
    extra=[]
    keep=np.ones(len(mesh),bool)
    for i,edges in cuts.items():
        p=xy[i]
        m=(p[1:]-p[0]).T
        if abs(np.linalg.det(m))<1e-11:continue
        inv=np.linalg.inv(m)
        pts=[(0.,0.),(1.,0.),(0.,1.)]
        lines=[(0,1),(1,2),(2,0)]
        for a,b in edges:
            l,r=0.,1.
            u,v=inv@(a-p[0]),inv@(b-a)
            for x,d in zip((*u,1-u.sum()),(*v,-v.sum())):
                if d>1e-12:l=max(l,-x/d)
                elif d< -1e-12:r=min(r,-x/d)
                elif x<0:r=-1
            if r-l>1e-8:
                lines.append((len(pts),len(pts)+1))
                for t in (l,r):
                    bary=np.maximum(0,u+t*v)
                    pts.append(tuple(bary/max(1,bary.sum())))
        if len(pts)==3:continue
        verts,_,faces,*_=delaunay_2d_cdt(pts,lines,[],0,1e-7)
        if not faces:continue
        uv=A(verts)
        q=mesh[i,0]+uv@(mesh[i,1:]-mesh[i,0])
        q[:,3:]=unit(q[:,3:])
        f=A(faces)
        a,b,c=uv[f].transpose(1,0,2)
        area=(b[:,0]-a[:,0])*(c[:,1]-a[:,1])-(b[:,1]-a[:,1])*(c[:,0]-a[:,0])
        extra.extend(q[f[area>1e-7]])
        keep[i]=False
    t=np.concatenate([mesh[keep],A(extra).reshape(-1,3,6)])
    mask=inside(project(t).mean(1),poly)&(t[:,:,3:].mean(1)@normal>0)
    return t[~mask],t[mask]
def step(t,depth,wall='dark',color=black):
    if not depth or not len(t):return t
    edges={}
    for tri in t:
        keys=[tuple(p) for p in tri[:,:3].round(5)]
        for i in range(3):
            if keys[i-1][1]==keys[i][1]==0:continue
            key=tuple(sorted((keys[i-1],keys[i])))
            if key in edges:del edges[key]
            else:edges[key]=tri[[i-1,i]]
    if edges:
        e=A(list(edges.values()))
        p=e[:,:,:3]
        q=p+depth*e[:,:,3:]
        s=np.stack([p[:,0],p[:,1],q[:,1],q[:,0]],1)
        n=unit(cross(s[:,1]-s[:,0],s[:,3]-s[:,0]))
        emit(wall,np.concatenate([s,np.repeat(n[:,None],4,1)],2)[:,[0,1,2,0,2,3]].reshape(-1,3,6),color)
    return shift(t,depth)
def cut(t,poly,name=None,view='side',depth=0,color=black):
    rest,part=split(t,poly,view)
    if name:emit(name,step(part,0 if lod else depth),color)
    return rest
def band(path,width):
    p=A(path,float)
    v=unit(np.diff(p,axis=0))[:,::-1]*[-1,1]
    n=unit(np.vstack([v[0],v[:-1]+v[1:],v[-1]]))*width*.5
    return np.vstack([p+n,(p-n)[::-1]])
def gap(t,path,view='side',width=.005,depth=.012):
    return t if lod else cut(t,band(path,width),'dark',view,-depth,.003)

def tube(name,path,r,color=.04,N=6,axis=Y):
    p=A(path)
    v=unit(np.gradient(p,axis=0))
    a=unit(cross(v,axis))
    b=cross(v,a)
    panel(name,[q+r*(np.cos(th)[:,None]*u+np.sin(th)[:,None]*w) for q,u,w,th in
        ((q,u,w,np.linspace(0,2*pi,N+1)) for q,u,w in zip(p,a,b))],None,color,'loop')
def lathe(name,o,axis,profile,color=.04,N=32,smooth='loop'):
    a=unit(cross(axis,Z if abs(axis[2])<.9 else X))
    th=np.linspace(0,2*pi,N+1)[:,None]
    ring=np.cos(th)*a+np.sin(th)*cross(axis,a)
    panel(name,[o+r*ring+h*axis for r,h in profile],None,color,smooth)
def wheel(r,width,rim_r,spokes=None,finish=.62,pocket=.065,lugs=5,cap=None,tread='road',chamfer=.003):
    global building_wheel
    building_wheel=True
    if tread=='all-terrain' and not lod:r-=.009   # the blocks stand on top
    o=np.zeros(3)
    a=rim_r
    b=width/2
    H=r-a
    if lod:
        lathe('tire',o,Y,[(a,-.8*b),(r,-.8*b),(r,.8*b),(r-.25*H,b),(a,.92*b)],N=20)
        lathe('rim',o,Y,[(a*1.02,.92*b),(a*.91,.92*b)],finish,24,False)
        lathe('rim',o,Y,[(a*.91,.92*b),(a*.89,.61*b),(0,.61*b)],pocket,24,False)
    else:
        profile=[(a,-.83*b),(a+.53*H,-b),(r-.18*H,-.93*b),(r,-.68*b)]
        if tread=='road':
            for h in np.linspace(-.49*b,.49*b,4):
                profile.extend([(r,h-.005),(r-.006,h-.003),(r-.006,h+.003),(r,h+.005)])
        elif tread=='all-terrain':
            for t in np.arange(40)*pi/20:
                d=X*cos(t)+Z*sin(t)
                v=X*sin(t)-Z*cos(t)
                for s in (-1,1):
                    panel('tire',[[d*R+v*(j+s*.18*y)+s*Y*y for j in (-.044*r,.044*r)]
                          for R,y in [(r,0),(r+.009,.01),(r+.009,.78*b),(r-.025,b),(r-.04,.94*b)]],d, smooth=False)
        profile.extend([(r,.68*b),(r-.035*H,.79*b),(r-.115*H,.895*b),(r-.27*H,.96*b),
                        (a+.44*H,b),(a+.16*H,.964*b),(a+.12*H,.966*b),(a+.095*H,b),(a+.061*H,b),(a,.92*b)])
        lathe('tire',o,Y,profile,N=64)
        if tread=='road':
            for t in np.arange(64)*pi/32:
                d=X*cos(t)+Z*sin(t)
                v=X*sin(t)-Z*cos(t)
                for s in (-1,1):
                    panel('tire',[[d*R+v*(j+.24*y)+s*Y*y for j in (-.002,.002)]
                        for R,y in [(r+.0006,.55*b),(r+.0006,.68*b),(r-.029*H,.79*b),(r-.11*H,.895*b)]],d)
        lathe('rim',o,Y,[(a*R,b*h) for R,h in [(1,-.86),(1.02,.86),(1.012,.935),(.99,.95),(.958,.93),(.92,.74)]],finish,64)
        lathe('rim',o,Y,[(.92*a,.74*b),(.91*a,-.82*b),(a,-.86*b)],pocket,48)
        lathe('rim',o,Y,[(0,.1*b),(.75*a,.1*b),(.75*a,.29*b),(.34*a,.29*b),(0,.47*b)],.17,40,False)
        rbox('caliper',(-.59*a,.38*b,.11*a),(.27*a,.28*b,.58*a),.008,.075,1)
    if spokes is None:spokes=(lugs,[[(.2*a,0,.1*a,.78*b),(a,0,.11*a,.93*b)]])
    if callable(spokes):spokes(r,width,a,finish,pocket,lod)
    else:
        count,blades=spokes
        for i in range(count):
            t=2*pi*i/count
            d,v=X*sin(t)+Z*cos(t),X*cos(t)-Z*sin(t)
            for blade in blades:
                rows=[]
                for R,c,w,h in blade:
                    e=min(chamfer,.42*w)
                    rows.append([d*R+v*(c+j)+Y*(h+dy) for j,dy in
                        [(-w,-.32*b),(-w,-e),(-w+e,0),(w-e,0),(w,-e),(w,-.32*b)]])
                q=A(rows)
                if lod:panel('rim',q[[0,len(q)//2,-1],2:4]+.006*Y,Y,finish)
                else:
                    panel('rim',q[:,1:5],Y,finish,False)
                    panel('rim',q[:,:2],-v,pocket,False)
                    panel('rim',q[:,4:],v,pocket,False)
    if lod:
        lathe('rim',o,Y,[(.32*a,.81*b),(.18*a,.9*b)],finish,14)
        lathe('rim',o,Y,[(.18*a,.9*b),(0,.9*b)],pocket,14)
    else:
        lathe('rim',o,Y,[(.32*a,.46*b),(.32*a,.71*b),(.285*a,.8*b),(.14*a,.84*b),(.125*a,.91*b),(0,.91*b)],finish,32)
        for i in range(lugs):
            t=2*pi*i/lugs
            p=.223*a*(sin(t)*X+cos(t)*Z)
            lathe('rim',p,Y,[(.082*a,.813*b),(.065*a,.87*b),(.05*a,.85*b),(0,.85*b)],pocket,10)
            lathe('rim',p,Y,[(.047*a,.85*b),(.043*a,.917*b),(0,.917*b)],.78,6,False)
        for R in (.46,.59,.71):
            lathe('rim',o,Y,[(R*a,.291*b),((R-.007)*a,.291*b)],.25,40)
        for R,h in [(a+.245*H,.978*b),(a+.61*H,.984*b)]:
            lathe('tire',o,Y,[(R-.001,h),(R,h+.0017),(R+.001,h)],N=64)
        if cap:cap(.93*b*Y,Y,.11*a,'rim')
    building_wheel=False

def bake(meta):
    w=meta['wheel']
    for name in ('tire','rim'):
        old=parts.pop(name)
        for x,y in [(w['xf'],w['z']),(w['xr'],w['zr'])]:
            for t,c in old:
                t=t.copy()
                t[:,:,:3]+=[x,y,w['r']]
                emit(name,t,c)
def fit(meta,offset):
    """Nudge the finished car onto its published length, width and height (a few mm)."""
    names=[n for n in parts if n not in ('tire','rim','caliper')]
    p=np.concatenate([a[:,:,:3].reshape(-1,3) for n in names for a,c in parts[n]])
    H,W,L=meta['height'],meta['width'],meta['length']
    lo,hi=p[:,0].min()+offset,p[:,0].max()+offset;fx=L/(hi-lo);mid=(hi+lo)/2
    fy=W/2/abs(p[p[:,2]<.6*H,1]).max();top=p[:,2].max();z0=.45*H;fz=(H-z0)/(top-z0)
    print('FIT mm',[round(1000*v,1) for v in (hi-lo-L,W/fy-W,top-H)])
    seen=set()
    for n in names:
        for a,c in parts[n]:
            if id(a) in seen:continue
            seen.add(id(a))
            a[:,:,0]=(a[:,:,0]+offset-mid)*fx-offset;a[:,:,1]*=fy
            a[:,:,2]=np.where(a[:,:,2]>z0,z0+(a[:,:,2]-z0)*fz,a[:,:,2])
    for q in meta['plates']:q['x']=round((q['x']-mid)*fx,4)
def export(file,meta,offset=0):
    fit(meta,offset)
    if lod:bake(meta)
    for name,items in parts.items():
        t=np.concatenate([a for a,c in items]).reshape(-1,6)
        if name not in ('tire','rim','caliper'):t[:,0]+=offset
        if name in ('dark','body'):
            print('body half-width',name,abs(t[t[:,2]<1.,1]).max())
        t[:,[1,4]]*=-1
        colored=name in ('dark','trim','lens','rim','caliper')
        if colored:t=np.column_stack([t,np.concatenate([np.tile(c,(len(a)*3,1)) for a,c in items])])
        q,idx=np.unique(t.round(6),axis=0,return_inverse=True)
        f=idx.reshape(-1,3)[:,::-1]
        a,b,c=q[f,:3].transpose(1,0,2)
        f=f[np.linalg.norm(cross(b-a,c-a),axis=1)>2e-7]
        # Winding follows the shading normal, so clipped slivers never face inwards.
        fn=cross(q[f[:,1],:3]-q[f[:,0],:3],q[f[:,2],:3]-q[f[:,0],:3])
        bad=(fn*q[f,3:6].sum(1)).sum(1)<0
        if bad.any():print('rewound',name,bad.sum(),np.linalg.norm(fn[bad],axis=1).max()/2,q[f[bad],:3].mean(1)[np.argsort(-np.linalg.norm(fn[bad],axis=1))[:6]].round(2).tolist())
        f[bad]=f[bad][:,::-1]
        print(name,len(f),q[:,:3].min(0),q[:,:3].max(0),flush=True)
        me=bpy.data.meshes.new(name)
        me.from_pydata(q[:,:3].tolist(),[],f.tolist())
        me.update()
        me.shade_smooth()
        me.normals_split_custom_set_from_vertices(q[:,3:6].tolist())
        if colored:
            col=me.color_attributes.new(name='Color',type='FLOAT_COLOR',domain='POINT')
            col.data.foreach_set('color',np.column_stack([q[:,6:],np.ones(len(q))]).astype('f').ravel())
            me.color_attributes.active_color=col
        mat=bpy.data.materials.new(name)
        me.materials.append(mat)
        bpy.context.collection.objects.link(bpy.data.objects.new(name,me))
    if meta:
        o=bpy.data.objects.new('meta',None)
        o['json']=json.dumps(meta)
        bpy.context.collection.objects.link(o)
    file.parent.mkdir(parents=True,exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(file),export_yup=True,export_meshopt_compression_enable=False,
        export_vertex_color='ACTIVE',export_extras=True,export_texcoords=False)
    import subprocess
    subprocess.run(['node',str(Path(__file__).with_name('pack.mjs')),str(file)],check=True,shell=False)
    print(file,file.stat().st_size,flush=True)

dest=Path.cwd()/'public/data/blender/cars'
def preview(id,outdir,views=None,scale=100,metadata=None,paint=(.25,.26,.28),metric=None,targets=None,distances=None):
    reset()
    bpy.ops.import_scene.gltf(filepath=str(dest/(id+'.glb')))
    bpy.context.view_layer.update()
    for o in bpy.data.objects:
        if o.type=='MESH':
            o.data.transform(o.matrix_world)
            o.matrix_world.identity()
    meta=metadata or json.loads(bpy.data.objects['meta']['json'])
    w=meta['wheel']
    traffic=id.endswith('-lod')
    for name in (() if traffic else ('tire','rim','caliper')):
        o=bpy.data.objects.get(name)
        if not o:continue
        for x,y in [(w['xf'],w['z']),(w['xr'],w['zr'])]:
            for sign in [-1,1]:
                q=o.copy()
                bpy.context.collection.objects.link(q)
                q.scale.y=-sign
                q.location=(x,sign*y,w['r'])
        bpy.data.objects.remove(o,do_unlink=True)
    scene=bpy.context.scene
    scene.render.engine='BLENDER_EEVEE'
    scene.eevee.taa_render_samples=6 if scale==100 else 3
    scene.world=bpy.data.worlds.new('studio')
    scene.world.color=(.85,)*3
    scene.world.use_nodes=True
    scene.world.node_tree.nodes['Background'].inputs[0].default_value=(.31,.31,.31,1)
    scene.view_settings.view_transform='AgX'
    scene.view_settings.look='AgX - Medium High Contrast'
    bpy.data.materials.new('white')
    for p in meta['plates']:
        bpy.ops.mesh.primitive_cube_add(size=1,location=(p['x'],0,p['y']))
        o=bpy.context.object
        o.dimensions=(.007,.305,.152)
        o.data.materials.append(bpy.data.materials.get('white') or bpy.data.materials.new('white'))
    bpy.ops.mesh.primitive_plane_add(size=90)
    bpy.context.object.data.materials.append(bpy.data.materials['white'])
    for m in bpy.data.materials:
        m.use_nodes=True
        m.use_backface_culling=m.name!='white'   # the game draws front faces only
        nt=m.node_tree
        s=nt.nodes.get('Principled BSDF')
        if not s:continue
        name=m.name
        col={'body':paint,'roof':paint,'glass':(.007,.011,.014),'tire':(.014,)*3,
             'head':(.86,.91,1),'tail':(.64,.003,.008),'amber':(1,.23,.006)}.get(name,(.87,)*3)
        base=s.inputs['Base Color']
        for l in list(base.links):nt.links.remove(l)
        base.default_value=(*col,1)
        if name in ('trim','rim','dark','caliper','lens'):
            v=nt.nodes.new('ShaderNodeVertexColor')
            nt.links.new(v.outputs[0],base)
        s.inputs['Roughness'].default_value={'white':.85,'dark':.42,'tire':.56,'glass':.115}.get(name,.23)
        s.inputs['Metallic'].default_value=.8 if name in ('trim','rim') else .54 if name in ('body','roof') else .76 if name=='glass' else 0
        if name in ('body','roof','glass','lens','tail'):s.inputs['Coat Weight'].default_value=.68
    # Feathered contact shadow under the chassis for the studio turntable.
    floor=bpy.data.materials['white'].copy()
    bpy.context.object.data.materials[0]=floor
    nt=floor.node_tree
    tc=nt.nodes.new('ShaderNodeTexCoord')
    dist=nt.nodes.new('ShaderNodeVectorMath')
    dist.operation='DISTANCE'
    dist.inputs[1].default_value=(.5,.5,.5)
    nt.links.new(tc.outputs['Generated'],dist.inputs[0])
    ramp=nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].position=.012
    ramp.color_ramp.elements[0].color=(.035,.035,.035,1)
    ramp.color_ramp.elements[1].position=.035
    ramp.color_ramp.interpolation='EASE'
    nt.links.new(dist.outputs[1],ramp.inputs[0])
    nt.links.new(ramp.outputs[0],nt.nodes['Principled BSDF'].inputs['Base Color'])
    bpy.context.object.scale.y=.52
    def aim(o,target):o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()
    for pos,width,height,power in [((1,3,5),6,2,420),((-3,-4,3),5,1,330),((4,-2,3),4,2,260),((-2,1,5),5,2,290)]:
        bpy.ops.object.light_add(type='AREA',location=pos)
        o=bpy.context.object
        o.data.shape='RECTANGLE'
        o.data.size=width
        o.data.size_y=height
        o.data.energy=power*1.03
        o.data.use_shadow=pos==(1,3,5)
        o.data.specular_factor=.65
        aim(o,(0,0,.7))
    bpy.ops.object.camera_add()
    cam=scene.camera=bpy.context.object
    L,W,H=meta['length'],meta['width'],meta['height']
    shots={'side':((0,1,0),(0,0,H/2),1.11*L),'front':((1,0,0),(0,0,H/2),max(W*1.35,H*1.8)),
       'rear':((-1,0,0),(0,0,H/2),max(W*1.35,H*1.8)),
       'a':((.81,.59,.13),(.046*L,0,H*.48),L*1.06),'b':((-.81,.59,.13),(-.046*L,0,H*.48),L*1.06),
       'head':((.72,.7,.17),(.45*L,.36*W,.52*H),.48*W),'tail':((-.76,.65,.1),(-.45*L,.35*W,.64*H),.57*W),
       'grille':((1,.05,.08),(.49*L,0,.4*H),.81*W),'wheel':((.12,1,.03),(w['xf'],w['z'],w['r']),3.53*w['r'])}
    shots.update(targets or {})
    for key,(mid,ppm,px,ground,mw,mh) in (metric or {}).items():
        shots[key]=((0,1,0),(mid+(px-mw/2)/ppm,0,(ground-mh/2)/ppm),mw/ppm)
    for key in ('a','b'):
        shots['zebra'+key]=shots[key]
    stripes=[]
    for name in ('body','roof'):
        mat=bpy.data.materials.get(name)
        if not mat:continue
        nt=mat.node_tree
        tc=nt.nodes.new('ShaderNodeTexCoord')
        dot=nt.nodes.new('ShaderNodeVectorMath')
        dot.operation='DOT_PRODUCT'
        dot.inputs[1].default_value=(17,9,29)
        nt.links.new(tc.outputs['Reflection'],dot.inputs[0])
        wave=nt.nodes.new('ShaderNodeMath')
        wave.operation='SINE'
        nt.links.new(dot.outputs['Value'],wave.inputs[0])
        ramp=nt.nodes.new('ShaderNodeValToRGB')
        for el,x in zip(ramp.color_ramp.elements,[.08,.19]):el.position=x
        nt.links.new(wave.outputs[0],ramp.inputs[0])
        mix=nt.nodes.new('ShaderNodeMixShader')
        em=nt.nodes.new('ShaderNodeEmission')
        nt.links.new(ramp.outputs[0],em.inputs[0])
        nt.links.new(nt.nodes['Principled BSDF'].outputs[0],mix.inputs[1])
        nt.links.new(em.outputs[0],mix.inputs[2])
        nt.links.new(mix.outputs[0],nt.nodes['Material Output'].inputs[0])
        stripes.append(mix)
    for k in views or list(shots)[:9]:
        for m in stripes:m.inputs[0].default_value=float(k.startswith('zebra'))
        v,t,width=shots[k]
        cam.location=Vector(t)+Vector(v).normalized()*(distances or {}).get(k,width*2.65)
        cam.data.type='ORTHO' if k in ('side','front','rear') or k in (metric or {}) else 'PERSP'
        cam.data.ortho_scale=width
        cam.data.clip_end=300
        cam.data.lens=58 if distances else 95.4
        aim(cam,t)
        cal=k in (metric or {})
        scene.render.resolution_x,scene.render.resolution_y=metric[k][-2:] if cal else (1100,700)
        scene.render.resolution_percentage=100 if cal else scale
        scene.render.filepath=str(outdir/(('lod-' if traffic else '')+k+'.png'))
        bpy.ops.render.render(write_still=True)
def sheet(folder,n,views,cols=2):
    imgs=[bpy.data.images.load(str(folder/(v+'.png')),check_existing=False) for v in views]
    w,h=imgs[0].size
    rows=math.ceil(len(imgs)/cols)
    pixels=np.ones((h*rows,w*cols,4),'f')
    for i,img in enumerate(imgs):
        y,x=(rows-1-i//cols)*h,(i%cols)*w
        img.pixels.foreach_get(buf:=np.empty(w*h*4,'f'))
        pixels[y:y+h,x:x+w]=buf.reshape(h,w,4)
    im=bpy.data.images.new('sheet',width=w*cols,height=h*rows)
    im.pixels.foreach_set(pixels.ravel())
    im.filepath_raw=str(folder/f'sheet_{n}.png')
    im.save()

def ellipse(name,o,a,b,r,color=silver,N=28):
    axis=unit(cross(a,b))
    tube(name,[o+a*cos(t)+b*sin(t) for t in np.linspace(0,2*pi,N+1)],r,color,4,axis)
def projector(o,axis,r):
    lathe('trim',o,axis,[(r*1.26,-.018),(r*1.18,.003),(r,.005),(r*.81,-.007)],.42,18)
    lathe('head',o,axis,[(r*.87,-.009),(r*.75,.001),(r*.42,.006),(0,.008)],.5,18)
def honeycomb(x,z0,limits,pitch=.097,dz=.047,bow=0):
    for j,limit in enumerate(limits):
        z=z0+j*dz
        for i in range(int(limit/pitch)+2):
            y=(i+.5*(j%2))*pitch
            p=A([(y+pitch*u,z+dz*v) for u,v in [(-.5,0),(-.33,.49),(.33,.49),(.5,0),(.33,-.49),(-.33,-.49),(-.5,0)]])
            if p[:,0].min()>limit:break
            q=p*.75+A([y,z])*.25
            def ring(g,d):
                w=np.clip(g[:,0],0,limit)
                return np.column_stack([x-bow*w*w+d,w,g[:,1]])
            panel('trim',[ring(p,-.004),ring(p,0),ring(q,0),ring(q,-.009)],None,.006,False)
        tube('trim',[(x-bow*y*y,y,z-.022) for y in np.linspace(0,limit,6)],.003,.006,4,Z)
def box(name,o,size,color=.03):
    for a,b,c in [(X,Y,Z),(Y,Z,X),(Z,X,Y)]:
        for s in [-1,1]:
            panel(name,[[A(o)+.5*A(size)*(s*a+i*b+j*c) for i in (-1,1)] for j in (-1,1)],s*a,color)

def mirror(o,width=.236,depth=.14,height=.14,shape=.68,stem=None):
    tube('dark',stem if stem is not None else [o+[-.015,-.155,-.106],o+[.012,-.121,-.048],o+[.018,-.055,-.036]],.038,.019,5 if lod else 10,X)
    def ring(z,w,d):
        th=np.linspace(0,2*pi,9 if lod else 21)
        def power(x):return np.sign(x)*abs(x)**shape
        return o+np.column_stack((d*power(np.cos(th)),w*power(np.sin(th)),th*0+z))*[depth/.14,width/.236,height/.14]
    panel('dark',[ring(-.068,.004,.003),ring(-.057,.098,.052),ring(-.033,.116,.068),ring(-.023,.118,.07)],None,.014,'loop')
    panel('body',[ring(-.023,.118,.07),ring(.02,.114,.067),ring(.056,.099,.055),ring(.067,.078,.044),ring(.072,0,0)],None,.1,'loop')
    if not lod:
        p=ring(-.018,.119,.071)[:7]
        panel('lens',[p,p+.009*Z],Y,.52)
        lathe('trim',o-.48*depth*X,-X,[(.35*height,-.01),(.37*height,0),(0,.002)],.28,20)
def handle(t,x,z,y=None,style='pull',length=.25):
    if y is None:y=sample(t,(x,z))[0][1]
    p=A([x,y,z])
    if not lod:
        pocket=[(x+length*.31*cos(a),z+.049*sin(a)) for a in np.arange(16)*pi/8]
        t=cut(t,pocket,'dark','side',-.017,.042)
    if style=='flush':
        return cut(t,band([(x-length*.5,z),(x+length*.5,z)],.031),'trim')
    tube('dark' if style=='black' else 'body',[p+[u*length,d,-.08*u*length] for u,d in
          [(-.5,-.022),(-.44,.01),(-.28,.028),(.28,.028),(.45,.011),(.5,-.02)]],.018,.014,5 if lod else 10,Z)
    return t

def flare(inner,outer,roll=.007,depth=.022,color=.035):
    a,b=A(inner),A(outer)
    v=unit(b-a)*roll
    panel('dark',[a-depth*Y,a,b,b-depth*Y] if lod else
          [a-depth*Y,a-.004*Y,a+v,b-v,b-.005*Y,b-depth*Y],Y,color)

def liner(path,centre,depth=.32):
    a=A(path)
    b=a-depth*Y
    panel('dark',[b,a],None,.008)   # faces the wheel
    b=np.vstack([b,b[0]])
    panel('dark',[b,np.tile(centre,(len(b),1))],Y,.004)

def spoiler(skin,thickness=.035,root=.08):
    p=A(skin)
    q=p[-1]-thickness*Z
    foot=p[0]-root*Z
    panel('body',p,Z)
    panel('body',[p[-1],q],-X)
    panel('dark',[q,foot],-Z,black)
    edge=np.vstack([p[:,-1],q[-1],foot[-1],p[0,-1]])
    panel('trim',[edge,np.tile(edge[:-1].mean(0),(len(edge),1))],Y,black)

def roof_rail(path,r=.026,bright=.52):
    tube('dark',path,r,.026,6 if lod else 8)
    if not lod and bright:tube('trim',A(path)[1:-1]+.9*r*Y+.24*r*Z,.28*r,bright,6)

def wiper(path,r=.009):
    if not lod:tube('dark',path,r,.012,6,Z)

def antenna(profile,apex):
    for s in [-1,1]:panel('body',[[[x,0,z] for x,z in profile],[A(apex)*[1,s,1]]*len(profile)],s*Y)

def exhaust(o,width=.07,height=.058,length=.075):
    th=np.linspace(0,2*pi,11 if lod else 25)[:,None]
    ring=width*.5*np.cos(th)*Y+height*.5*np.sin(th)*Z
    panel('trim',[o+length*X+ring,o+ring,o+.844*ring],-X,.54)
    panel('dark',[o+.844*ring,o+.84*ring+length*X,np.tile(o+length*X,(len(th),1))],-X,.004)

def sample(t,uv,view='side'):
    """Locate a fitting on a surface from its projected coordinates."""
    p=t[:,:,:3]
    xy=p[:,:,[0,2] if view=='side' else [0,1] if view=='top' else [1,2]]
    if view in ('nose','back'):
        xy[:,:,0]+=corners[view]+p[:,:,0]*(-1 if view=='nose' else 1)
    m=(xy[:,1:]-xy[:,:1]).transpose(0,2,1)
    valid=abs(np.linalg.det(m))>1e-11
    ab=(np.linalg.inv(m[valid])@(uv-xy[valid,0])[:,:,None])[:,:,0]
    w=np.column_stack([1-ab.sum(1),ab])
    i=np.argmax(w.min(1))
    q=w[i]@t[valid][i]
    return q[:3],unit(q[3:])
def molding(t,path,view,name,r,color,offset=.001,N=6):
    pts=[sample(t,p,view) for p in path]
    tube(name,[p+n*offset for p,n in pts],r,color,N,{'nose':X+Y,'back':Y-X,'side':Y,'front':X,'rear':-X,'top':Z}[view])
def text(word,o,width,height,font='C:/Windows/Fonts/arialbi.ttf',depth=.0025,bevel=.00032,
         axis=-X,color=.72,surface=None):
    if lod:return
    global both
    old=both
    both=False
    curve=bpy.data.curves.new('badge','FONT')
    curve.font=bpy.data.fonts.load(font,check_existing=True)
    curve.body=word
    curve.resolution_u=3
    curve.bevel_resolution=0
    curve.bevel_depth=bevel*.72/height
    curve.extrude=max(0,depth*.5-bevel)*.72/height
    ob=bpy.data.objects.new('type',curve)
    bpy.context.collection.objects.link(ob)
    bpy.context.view_layer.update()
    obj=ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh=obj.to_mesh()
    mesh.calc_loop_triangles()
    v=A([tuple(p.co) for p in mesh.vertices])
    v=(v-v.min(0))/np.ptp(v,axis=0)*[width,height,depth]
    a=cross(axis,Z)
    p=o+v[:,0,None]*a+v[:,1,None]*Z+v[:,2,None]*axis
    if surface is not None:
        ys=np.linspace(abs(o[1]),abs(o[1]+width*a[1]),12)
        xs=[sample(surface,(y,o[2]+height/2),'rear')[0][0] for y in ys]
        p[:,0]+=np.interp(abs(p[:,1]),ys if ys[0]<ys[-1] else ys[::-1],xs if ys[0]<ys[-1] else xs[::-1])-o[0]
    f=p[A([tuple(t.vertices) for t in mesh.loop_triangles])[:,::-1]]
    n=unit(cross(f[:,1]-f[:,0],f[:,2]-f[:,0]))
    emit('trim',np.concatenate([f,np.repeat(n[:,None],3,1)],2),color)
    obj.to_mesh_clear()
    bpy.data.objects.remove(ob,do_unlink=True)
    bpy.data.curves.remove(curve)
    both=old

def plate_recess(t,outline,centre,depth=.05,view='rear',plane=None):
    # The outline runs from the centre seam around the half pocket and back.
    outer,_=split(t,[*outline,(-.001,outline[-1][1]),(-.001,outline[0][1])],view)
    c=A(centre)
    border=A([sample(t,uv,view)[0] for uv in outline])
    ref,axis=sample(t,c,view)
    end=ref-depth*axis
    end[1]=0
    if plane is not None:end[0]=plane
    rings=[]
    for f,d in [(0,0),(.035,.03),(.08,.2),(.19,.86),(.24,.98),(.265,1)]:
        ring=border.copy()
        ring[:,1:]=c+(border[:,1:]-c)*(1-f)
        ring[:,0]=(1-d)*border[:,0]+d*end[0]
        rings.append(ring)
    panel('body',rings,axis)
    panel('body',[rings[-1],np.tile(end,(len(border),1))],axis)
    return outer

def lamp(t,outline,layers,view='front',housing=.009):
    rest,h=split(t,outline,view)
    for polygon,name,color in layers:h=cut(h,polygon,name,view,0,color)
    emit('trim',h,housing)
    return rest

def badge(o,a,b,shapes,name='trim'):
    # Ordered pairs of convex 2-D outlines and fills.
    for j,(points,color) in enumerate(shapes):
        if len(points)==4 and np.isscalar(points[0]):
            cx,cy,rx,ry=points
            points=[(cx+rx*cos(t),cy+ry*sin(t)) for t in np.arange(24)*pi/12]
        q=A([o+x*a+y*b+.0004*j*unit(cross(a,b)) for x,y in points])
        panel(name,[np.vstack([q,q[0]]),np.tile(q.mean(0),(len(q)+1,1))],cross(a,b),color)

def grille(t,outline,style='horizontal',pitch=.035,bar=.009,color=.035,view='front'):
    rest,q=split(t,outline,view)
    if callable(style):style(q,view)
    elif style=='hex':
        dx,dz=pitch
        lo,hi=A(outline,float).min(0),A(outline,float).max(0)
        shape=A([(-.5,0),(-.33,.5),(.33,.5),(.5,0),(.33,-.5),(-.33,-.5)])*[dx-bar,dz-bar]
        emit('dark',step(q,-.018),.004)
        for j,z in enumerate(np.arange(lo[1],hi[1]+dz,dz)):
            for y in np.arange(lo[0]-.5*dx*(j%2),hi[0]+dx,dx):
                if len(q):q=cut(q,shape+[y,z],None,view)
        emit('trim',q,color)
    else:
        lo,hi=A(outline,float).min(0),A(outline,float).max(0)
        j=int(style=='horizontal')
        for h in np.arange(lo[j]+pitch*.5,hi[j],pitch):
            a,b=lo.copy(),hi.copy()
            a[j]=b[j]=h
            q=cut(q,band([a,b],bar),'trim',view,.004,color)
        emit('dark',q,.003)
    return rest

def rbox(name,o,size,r=.01,color=.03,steps=2):
    if lod:return box(name,o,size,color)
    half=A(size)*.5
    r=min(r,min(half))
    core=half-r
    for a,b,c in [(X,Y,Z),(Y,Z,X),(Z,X,Y)]:
        for sign in (-1,1):
            u=np.r_[np.linspace(-1,-.001,steps+1),np.linspace(.001,1,steps+1)]
            def point(i,j):
                v=sign*a+i*b+j*c
                return A(o)+core*np.sign(v)+r*unit(v)
            panel(name,[[point(i,j) for i in u] for j in u],sign*a,color)
