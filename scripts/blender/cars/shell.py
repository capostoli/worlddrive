"""Whole car skin from one description, on top of carkit.

x is measured from mid wheelbase (forward +), y to the right, z up; metres. Only
the right half is built, carkit mirrors it. A car gives:
 front/rear  [(z, x)]   centre-line profile, chin to bonnet edge / to deck edge
 fcorner/rcorner (depth, power)  plan rounding: how far the corner sweeps back, 2=ellipse, 3=boxy
 width       [(x, half width)]   at the widest height
 section     [(t, inset)]        side section, t 0 sill .. 1 belt
 bottom      [(x, z)]   belt [(x, z)] edge of bonnet/window line/deck   crown [(x, z)] centre line of bonnet and deck
 screen/back (x centre, x corner)          foot of windscreen and rear window
 roof        [(x, z)] centre line, rooffront/roofrear (x centre, x corner), roofwidth [(x, half)], roofdrop
 bow         sideways bulge of the glasshouse
 bulge(x,z)  extra outward metres on the flanks, vectorised
Skin(car) gives .t (lower body triangles, to be cut), .side (upper side), and emits glass, bonnet, roof."""
import carkit as k
from carkit import A,X,Y,Z,np,pi,cos,sin
def table(rows,smooth=.05):
    p=A(sorted(rows),float)
    x=np.linspace(p[0,0]-.4,p[-1,0]+.4,900)
    d=np.diff(p[:,1])/np.diff(p[:,0])
    m=np.r_[d[0],[0 if a*b<=0 else 2*a*b/(a+b) for a,b in zip(d,d[1:])],d[-1]]
    i=np.clip(np.searchsorted(p[:,0],x)-1,0,len(p)-2)
    h=p[i+1,0]-p[i,0];t=np.clip((x-p[i,0])/h,0,1)
    y=(1+2*t)*(1-t)**2*p[i,1]+t*(1-t)**2*h*m[i]+t*t*(3-2*t)*p[i+1,1]+t*t*(t-1)*h*m[i+1]
    y+=np.where(x<p[0,0],(x-p[0,0])*m[0],0)+np.where(x>p[-1,0],(x-p[-1,0])*m[-1],0)
    if smooth:
        s=smooth/(x[1]-x[0]);n=int(3*s)+1
        g=np.exp(-.5*(np.arange(-n,n+1)/s)**2);g/=g.sum()
        y=np.convolve(np.pad(y,n,'reflect',reflect_type='odd'),g,'valid')
    return lambda q:np.interp(q,x,y)
def surf(p,face,edges=None):
    """Grid with central-difference normals; edges slices columns into separate smooth groups."""
    p=A(p)
    du,dv=np.gradient(p,axis=1),np.gradient(p,axis=0)
    n=k.unit(np.cross(du,dv))
    return k.grid(p,face,normals=n)
class Skin:
    def __init__(s,**c):
        s.__dict__.update(c)
        low=k.lod
        s.W=table(c['width'],.12);s.B=table(c['bottom'],.03);s.E=table(c['belt'],c.get('beltsmooth',.06))
        s.C=table(c['crown'],.05);s.R=table(c['roof'],.09);s.RW=table(c['roofwidth'],.09)
        s.I=table(c['section'],.012)
        s.F=table(c['front'],c.get('sharp',.012));s.K=table(c['rear'],c.get('sharp',.012))
        s.fz=c['front'][0][0],c['front'][-1][0];s.rz=c['rear'][0][0],c['rear'][-1][0]
        s.xf=c['front'][-1][1];s.xr=c['rear'][-1][1]
        s.bulge=c.get('bulge') or (lambda x,z:0*x)
        # Corners may not reach past the foot of the glass, or the grid folds.
        s.fcorner=(min(s.fcorner[0],s.xf-s.screen[1]-.05),s.fcorner[1]);s.rcorner=(min(s.rcorner[0],s.back[1]-s.xr-.03),s.rcorner[1])
        # rows and columns
        s.t0=np.linspace(0,1,(7 if low else 25)) if 'rows' not in c or low else A(c['rows'])
        s.th=np.linspace(0,pi/2,6 if low else 19)
        s.build()
    def topw(s,x):return s.W(x)-s.I(1.)
    def edge(s,x,u,front):
        c=s.C(x);e=s.E(x)
        p=getattr(s,'crownpower',3.)
        return c-(c-e)*np.clip(u,0,1)**p
    def plan(s,front):
        D,n=s.fcorner if front else s.rcorner
        return np.sin(s.th)**(2/n),D*(1-np.cos(s.th)**(2/n))
    def y(s,x,z):
        """Half width of the flank at a height."""
        b,e=s.B(x),s.E(x)
        return s.W(x)-s.I(np.clip((z-b)/(e-b),0,1))+s.bulge(A(x),A(z))
    def build(s):
        low=k.lod
        uf,df=s.plan(True);ur,dr=s.plan(False)
        Df,Dr=s.fcorner[0],s.rcorner[0]
        x1,x4=s.xf-Df,s.xr+Dr
        x2,x3=s.screen[1],s.back[1]
        n=(3,7,3) if low else (12,34,8)
        xs=[np.linspace(x1,x2,n[0]),np.linspace(x2,x3,n[1]),np.linspace(x3,x4,n[2])]
        side=np.r_[xs[0],xs[1][1:],xs[2][1:]]
        cols=[]
        def column(x,u,xc,zr,prof,top):
            # x at the top edge; lower rows follow the end profile
            zt=s.edge(top,u,True)
            zb=s.B(np.clip(x,s.xr+.0,s.xf))
            z=zb+(zt-zb)*s.t0
            w=np.clip(top,x4,x1)
            yy=(s.W(w)-s.I(s.t0)+s.bulge(np.full(len(z),w),z))*u
            xx=np.full(len(z),x)
            if prof is not None:
                f=1-max(0,(abs(x-xc))/(Df if xc>0 else Dr))**2
                zz=zr[0]+(zr[1]-zr[0])*s.t0
                xx=xx+(prof(zz)-xc)*f if getattr(s,'fade',True) else xx+(prof(zz)-xc)
            return np.column_stack([xx,yy,z])
        for u,d in zip(uf,df):cols.append(column(s.xf-d,u,s.xf,s.fz,s.F,s.xf-d))
        for x in side[1:-1]:cols.append(column(x,1,0,None,None,x))
        for u,d in list(zip(ur,dr))[::-1]:cols.append(column(s.xr+d,u,s.xr,s.rz,s.K,s.xr+d))
        g=A(cols).transpose(1,0,2)
        s.g=g
        i,j=len(uf)-1,len(uf)-1+len(side)-1
        du,dv=np.gradient(g,axis=1),np.gradient(g,axis=0)
        nn=k.unit(np.cross(du,dv))
        assert nn[len(nn)//2,(i+j)//2,1]>0
        nn[:,0,1]=nn[:,-1,1]=0;nn=k.unit(nn)
        s.t=np.concatenate([k.grid(g[:,:i+1],X,normals=nn[:,:i+1]),k.grid(g[:,i:j+1],Y,normals=nn[:,i:j+1]),
                            k.grid(g[:,j:],-X,normals=nn[:,j:])])
        # bonnet and deck patches
        def deck(foot,edge,xsamp,us):
            rows=[]
            for x in xsamp:
                a=(x-foot[1])/(edge[1]-foot[1])
                r=[]
                for q,u in enumerate(us):
                    xc=foot[0]+(foot[1]-foot[0])*u*u
                    xx=xc+(edge[2][q]-xc)*a
                    r.append((xx,u*s.y(np.clip(xx,x4,x1),9.),s.edge(xx,u,True)))
                rows.append(r)
            return A(rows)
        s.bonnet=deck(s.screen,(0,x1,s.xf-df),xs[0],uf)
        s.boot=deck(s.back,(0,x4,s.xr+dr),xs[2],ur)
        # glasshouse
        def foot(f,us):
            r=[]
            for u in us:
                x=f[0]+(f[1]-f[0])*u*u;r.append((x,u*s.y(np.clip(x,x4,x1),9.),s.edge(x,u,True)))
            return A(r)
        def top(x,u):return np.column_stack([x,u*s.RW(x),s.R(x)-s.roofdrop*u**2.6])
        rf,rr=s.rooffront,s.roofrear
        a=(xs[1]-x2)/(x3-x2)
        xt=rf[1]+(rr[1]-rf[1])*a
        base=np.column_stack([xs[1],s.y(xs[1],9.),s.edge(xs[1],1.,True)])
        tops=top(xt,np.ones(len(xt)))
        r=np.linspace(0,1,3 if low else 10)[:,None,None]
        def sheet(b,t,out,bow):return b+(t-b)*r+4*r*(1-r)*bow*out
        # The corner posts follow both curves, so side and end glass share one edge.
        sb=getattr(s,'screenbow',.02);lean=(1-a)[:,None]**8-a[:,None]**8
        s.side=surf(base+(tops-base)*r+4*r*(1-r)*(s.bow*Y+sb*lean*X),Y)
        def cell(b,t,face,glass,frame,name='glass'):
            us=b[:,1]/max(b[-1,1],1e-6)
            g=b+(t-b)*r+4*r*(1-r)*(sb*face+s.bow*us[:,None]**8*Y)
            m=surf(g,face)
            q=len(us)-1
            idx=np.arange(len(m))//2
            row,col=idx//q,idx%q
            u=(us[col]+us[col+1])/2;v=(row+.5)/(len(g)-1)
            hit=(u<glass[0])&(v>glass[1])&(v<glass[2])
            k.emit(name,m[hit]);k.emit(frame,m[~hit],k.black)
        def fine(us,cutu):
            v=np.sort(np.unique(np.r_[us,cutu]));return v
        fg=getattr(s,'frontglass',(.93,0,1,'body'));bg=getattr(s,'rearglass',(.9,0,1,'body'))
        us=uf
        fx=lambda f,us:f[0]+(f[1]-f[0])*us*us
        cell(foot(s.screen,us),top(fx(rf,us),us),X,fg[:3],fg[3])
        us=ur
        cell(foot(s.back,us),top(fx(rr,us),us),-X,bg[:3],bg[3])
        rows=[]
        us=np.linspace(0,1,4 if low else 12)
        for q in np.linspace(0,1,4 if low else 14):
            xx=fx(rf,us)+(fx(rr,us)-fx(rf,us))*q
            rows.append(top(xx,us))
        s.top=surf(rows,Z)
        s.bonnetmesh=surf(s.bonnet,Z);s.bootmesh=surf(s.boot,Z)
    def arch(s,t,x,r,z0,flat=2.4,lip=.02,name='body',color=.03,bottom=None,depth=.03,proud=.004,skew=0):
        """Wheel opening: superellipse of radius r round (x,z0); lip is the width of the moulding."""
        a=np.linspace(-.0,pi,13 if k.lod else 41)
        def path(R,H):
            c,q=np.cos(a),np.sin(a)
            p=np.column_stack([x+R*np.sign(c)*abs(c)**(2/flat),z0+H*q**(2/flat)])
            p[:,0]+=skew*(p[:,1]-z0)
            b=s.B(x) if bottom is None else bottom
            return np.vstack([[p[0,0],b],p,[p[-1,0],b]])
        ih,oh=path(r,r),path(r+lip,r+lip)
        t=k.cut(t,oh)
        def lift(p,o):return np.column_stack([p[:,0],s.y(p[:,0],p[:,1])+o,p[:,1]])
        inn,out=lift(ih,proud),lift(oh,proud)
        inn[:,1]=np.minimum(inn[:,1],out[:,1]+.01)
        if name=='body':
            k.panel('body',[inn-depth*Y,inn,out-proud*Y],Y)
        else:k.flare(inn,out,min(.008,lip*.3),depth,color)
        q=inn-[0,.012,0]
        k.liner(q,[x,.5,z0+.05],.34)
        return t
    def windows(s,outline,pillars=(),frame=.012,bright=None,name='glass',low=False):
        if low:
            keep=s.side;s.side=s.t;s.windows(outline,pillars,frame,bright,name);s.t=s.side;s.side=keep
        t=s.side
        if frame and not k.lod:
            c=.6 if bright else k.black
            t=k.cut(t,k.band([*outline,outline[0]],2*frame),'trim','side',0,c)
        t,g=k.split(t,outline)
        for a,b,w in pillars:g=k.cut(g,k.band([a,b],w),'trim','side',0,.012)
        k.emit(name,g)
        s.side=t
    def bed(s,x0,x1,half,floor=.88,cap=.02,name='dark'):
        """Open load bed: cap rails, inner walls, floor and wheel boxes. x0 cab end, x1 tailgate."""
        hole=[(x0,-.2),(x0,half),(x1,half),(x1,-.2)]
        rim,_=k.split(s.bootmesh,hole,'top')
        k.emit(name,k.shift(rim,.004),cap)
        z=lambda x:float(s.E(x))+.004
        xs=np.linspace(x0,x1,8)
        k.panel('dark',[[(x,half,z(x)) for x in xs],[(x,half-.02,floor) for x in xs]],-Y,.05)
        for x,d in ((x0,-X),(x1,X)):
            k.panel('dark',[[(x,y,z(x)) for y in (0,half)],[(x,y,floor) for y in (0,half-.02)]],d,.05)
        k.panel('dark',[[(x,y,floor) for x in (x0,x1)] for y in (0,half)],Z,.04)
        if not k.lod:
            for y in np.arange(.06,half,.12):k.box('dark',(x0/2+x1/2,y,floor+.006),(x0-x1-.06,.05,.012),.06)
            k.rbox('dark',(-s.axle,half-.09,floor+.09),(.95,.18,.2),.04,.05)
    def under(s,z=.2):
        ends=[float(s.B(s.xf-.1)),float(s.B(s.xr+.1))]
        x=[(s.F(s.fz[0])-.015,ends[0]+.03),(s.F(s.fz[0])-.09,ends[0]-.01),(s.xf-.5,z),(s.xr+.5,z),(s.K(s.rz[0])+.09,ends[1]-.01),(s.K(s.rz[0])+.015,ends[1]+.03)]
        k.panel('dark',[[(float(a)-(0 if abs(a)<1.9 else .16*(q/.7)**3*np.sign(a)),q*(float(s.W(a))-.10)/.8,h) for q in (0,.3,.55,.8)] for a,h in x],-Z,.012)
    def plate(s,z,meta,off,gap=.006):
        """Rest the rear plate on the finished tail surface."""
        t=np.concatenate([a for v in ('body','dark','trim') for a,c in k.parts.get(v,[])])
        t=t[(t[:,:,0].mean(1)<s.xr+.35)&(t[:,:,3:].mean(1)[:,0]<-.3)]
        p=t[:,:,:3];near=(abs(p[:,:,1])<.16).any(1)&(abs(p[:,:,2]-z)<.09).any(1)
        meta['plates'][0].update(x=round(float(p[near][:,:,0].min()+off-gap),4),y=z)
    def wrap(s,pts,front=True):
        """Outline points to the unwrapped corner view: (y,z) when |first|<1.05, else (x,z)."""
        out=[]
        i=len(s.th)+3
        for a,z in pts:
            g=s.g[:,:len(s.th)+(3 if k.lod else 12)] if front else s.g[:,-len(s.th)-(3 if k.lod else 8):][:,::-1]
            j=np.argmin(abs(g[:,0,2]-z));c=g[j]
            q=c[:,1]+(1 if front else -1)*(k.corners['nose' if front else 'back']-abs(c[:,0]))*(1 if front else 1)*(1 if front else -1)
            m=len(s.th)+1;m=min(m,1+int(np.argmax(c[:m,1])))
            if abs(a)<1.05:q=q[:m];v=c[:m,1]
            else:v=abs(c[:,0])
            if -1.05<a<0:out.append((q[0]+a,z))
            elif abs(a)>=1.05:out.append((np.interp(-abs(a),-v,q),z))
            else:out.append((np.interp(a,v,q),z))
        return out
    def mask(s,front,x):
        """Split off the end of the car so that wrapped outlines cannot hit the other end."""
        m=s.t[:,:,0].mean(1)*(1 if front else -1)>x
        return s.t[m],s.t[~m]
    def zmap(s,t,f):
        """Move triangles by f(p, n) -> displaced p; normals are bent with it numerically."""
        p,n=t[:,:,:3].copy(),t[:,:,3:]
        a=k.unit(np.cross(n,Z+.01*X));b=np.cross(n,a);e=.002
        q=f(p);qa=f(p+e*a);qb=f(p+e*b)
        m=k.unit(np.cross(qa-q,qb-q));m*=np.sign((m*n).sum(2,keepdims=True)+1e-9)
        return np.concatenate([q,m],2)
def photo(pts,zc=1.486,r=1.16):
    """Front/rear photo grid to real metres: the nose stands nearer to the camera than the grid."""
    return [(y/r,zc-(zc-z)/r) for y,z in pts]
def ends(s,cutx=1.45):
    """Split the lower body into nose, middle and tail."""
    m=s.t[:,:,0].mean(1)
    return s.t[m>cutx],s.t[(m<=cutx)&(m>=-cutx)],s.t[m<-cutx]
def emblem(o,axis,fills):
    """Flat badge: list of (outline, material, grey) in metres, x to the viewer's right."""
    a=k.unit(np.cross(axis,Z));b=k.unit(Z-(Z@axis)*axis);both=k.both;k.both=False
    for j,(p,name,c) in enumerate(fills):
        if k.lod and j>1:continue
        q=A([o+x*a+y*b+axis*(.002+.0016*j) for x,y in p]);w=q-axis*.006
        m=np.tile(q.mean(0),(len(q)+1,1));q=np.vstack([q,q[0]]);w=np.vstack([w,w[0]])
        k.panel(name,[q,m],axis,c);k.panel(name,[w,q],None,c)
    k.both=both
def flank_text(s,word,x,z,w,h,c,font='ariblk.ttf',lift=.004):
    """Lettering centred at x,z on both flanks, readable on each."""
    old=k.both;k.both=False
    for g in (1,-1):k.text(word,A([x-g*w/2,g*(float(s.y(x,z))+lift),z-h/2]),w,h,'C:/Windows/Fonts/'+font,axis=g*Y,color=c,bevel=0)
    k.both=old
def tail_text(s,word,y,z,w,h,c=.5,font='ariblk.ttf',body=False,front=False,lift=.004,x=None):
    """Lettering centred on y (viewer's right +) on nose or tail; body=True makes it stamped sheet metal."""
    old=k.both;k.both=False;g=1 if front else -1;a=k.unit(np.cross(g*X,Z))
    px=float((s.F if front else s.K)(z)) if x is None else x
    k.text(word,A([px+g*lift,0,z-h/2])+a*(y-w/2),w,h,'C:/Windows/Fonts/'+font,axis=g*X,color=c,bevel=0,depth=.005)
    if body and not k.lod:k.parts['body'].append(k.parts['trim'].pop())
    k.both=old
def oval(rx,ry,cx=0,cy=0,n=28):
    t=np.arange(n)*2*pi/n
    return [(cx+rx*cos(a),cy+ry*sin(a)) for a in t]
def bars(surface,view,rows,r,color=.012,name='trim',offset=.004):
    """Grille bars laid on a surface: rows of paths."""
    if k.lod:return
    for p in rows:
        try:k.molding(surface,[q for a,b in zip(p,p[1:]) for q in np.linspace(a,b,4,endpoint=False)]+[p[-1]],view,name,r,color,offset,5)
        except Exception as e:print('bar',e)
def spokes(count,pieces):
    """Blades: each piece [(radius, centre offset, half width, height)]."""
    return (count,pieces)
def smooth(path,n=6,closed=True):
    """Rounded outline through its corner points (quadratic corner blending)."""
    p=A(path,float)
    if k.lod:return p
    if not closed:
        m=(p[1:]+p[:-1])/2;out=[p[0]]
        for a,b,c in zip([p[0],*m[1:-1]],p[1:-1],[*m[1:-1],p[-1]]):
            out+=[a*(1-u)**2+2*b*u*(1-u)+c*u*u for u in np.linspace(0,1,n)[1:]]
        return A(out)
    m=(p+np.roll(p,-1,0))/2;out=[]
    for a,b,c in zip(m,np.roll(p,-1,0),np.roll(m,-1,0)):
        out+=[a*(1-u)**2+2*b*u*(1-u)+c*u*u for u in np.arange(n)/n]
    return A(out)
def rounded(path,r=.02,n=4):
    """Polygon with small corner radii, straight in between."""
    p=A(path,float)
    if k.lod:return p
    out=[]
    for a,b,c in zip(np.roll(p,1,0),p,np.roll(p,-1,0)):
        d,e=np.linalg.norm(a-b),np.linalg.norm(c-b)
        q=b+(a-b)*min(r/d,.45);w=b+(c-b)*min(r/e,.45)
        out+=[q*(1-u)**2+2*b*u*(1-u)+w*u*u for u in np.linspace(0,1,n)]
    return A(out)
def run(id,build,paint,length_mid,metric_mid=0,argv=None):
    """Command line of every car: -- 1 quick look, 5 final sheet with LOD."""
    import sys
    from pathlib import Path
    args=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else ['5']
    n=int(args[0]);work=Path.cwd()/'scripts/out/cars/work'/id
    work.mkdir(parents=True,exist_ok=True)
    if n>=4:build(True)
    build(False)
    tri=sum(len(t) for v in k.parts.values() for t,c in v)
    print('TRIANGLES',tri,{a:sum(len(t) for t,c in v) for a,v in k.parts.items()})
    views=args[1:] or ['a','b','side','front','rear','head','tail','grille','wheel']
    k.preview(id,work,views,100 if n>=5 else 60,paint=paint)
    k.sheet(work,'final' if n>=5 else n,views,3 if len(views)==9 else 2)
    if n>=4:
        k.preview(id+'-lod',work,['a','b'],60,paint=paint,distances=dict(a=9,b=9))
        k.sheet(work,'lod',['lod-a','lod-b'])
