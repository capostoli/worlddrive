"""2023 RAV4 XLE Premium. Station x is relative to the wheelbase until export."""
import sys
from pathlib import Path
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).parent))
import carkit as k
from carkit import A,X,Y,Z,pi,cos,sin,np,patch,grid,emit,panel,cut,split,gap,tube,lathe
work=Path.cwd()/'scripts/out/cars/work/rav4'
meta=dict(length=4.595,width=1.855,height=1.7,wheel=dict(xf=1.3675,xr=-1.3225,z=.8025,zr=.8125,r=.37,w=.235),
    plates=[dict(x=-2.148,y=.866,z=0,ry=pi)],
    roof=dict(x0=-1.35,x1=.02,z=.56,y=[1.623,1.651,1.63]),wing=dict(x=-1.94,y=1.54,z=.644))
# x, shoulder width, belt height, inboard edge of roof or hood, crown
stations=A([
[2.02,.854,.962,.705,1.011],[1.82,.888,1.008,.714,1.052],[1.59,.91,1.041,.735,1.085],
[1.31,.914,1.073,.752,1.108],[.96,.89,1.131,.771,1.135],
[.81,.88,1.12,.741,1.233],[.58,.868,1.10,.693,1.39],[.35,.861,1.102,.656,1.532],
[.14,.86,1.111,.635,1.597],[-.16,.863,1.13,.626,1.632],[-.58,.874,1.153,.623,1.648],
[-1.04,.898,1.181,.625,1.65],[-1.3,.913,1.193,.632,1.644],[-1.49,.917,1.206,.65,1.624],
[-1.65,.911,1.21,.664,1.54],[-1.87,.896,1.207,.699,1.39],[-2.04,.86,1.19,.755,1.27]])
def toyota(o,axis,r,name='trim'):
    k.both=False
    a=k.cross(Z,axis)
    if name=='rim':lathe(name,o,axis,[(r,-.006),(r,.0),(.001,.0)],k.black,24)
    else:
        ring=[o+r*(a*cos(t)+Z*.7*sin(t)) for t in np.linspace(0,2*pi,33)]
        panel(name,[A(ring)-.028*axis,ring,[o]*33],axis,k.black,False)
    k.ellipse(name,o+.002*axis,a*r,Z*r*.69,r*.065)
    k.ellipse(name,o+.004*axis,a*r*.221,Z*r*.64,r*.062,N=16)
    k.ellipse(name,o+axis*.003+Z*r*.258,a*r*.72,Z*r*.292,r*.059,N=20)
    k.both=True
def arch(t,x):
    top=.851 if x>0 else .868
    pts=A([(.423,.20),(.423,.432),(.473,.478),(.456,.554),(.347,top-.078),
           (.285,top-.014),(.165,top),(-.14,top),(-.265,top-.009),(-.331,top-.066),
           (-.464,.548),(-.472,.489),(-.414,.437),(-.427,.20)])
    if not k.lod:
        pts=A([pts[0],*[a*(1-u)**2+2*b*u*(1-u)+c*u*u for a,b,c in
            zip((pts[:-2]+pts[1:-1])/2,pts[1:-1],(pts[1:-1]+pts[2:])/2)
            for u in np.arange(4)/4],(pts[-2]+pts[-1])/2,pts[-1]])
    if x<0:pts[:,1]+=.009*np.clip((.15-pts[:,0])/.27,0,1)*np.clip((pts[:,1]-.715)/.1,0,1)
    pts[:,0]+=x
    v=k.unit(np.gradient(pts,axis=0))[:,::-1]*[1,-1]
    t=cut(t,pts-.021*v)
    inside=pts-.056*v
    pts[[0,-1],1]=inside[[0,-1],1]=.249
    y=.9275-.065*np.clip((.493-pts[:,1])/.244,0,1)
    def path(p):return np.column_stack([p[:,0],y,p[:,1]])
    a=path(inside)
    k.flare(a,path(pts),.008,.062)
    k.liner(a-.014*Y,[x,.55,.38],.34)
    k.box('dark',(x,.527,.303),(.695,.136,.152),.009)
    return t

def lamp(t,front):
    view='nose' if front else 'back'
    if front:
        outline=[(.46,.853),(.83,.915),(1.111,.963),(1.377,1.01),(1.199,.905),(.919,.832),(.605,.753)]
        guide=[(.511,.848),(.564,.815),(1.089,.915),(1.145,.954),(1.09,.944),(1.067,.928),(.571,.832),(.54,.852)]
        indicator=[(1.147,.905),(1.204,.961),(1.326,.99),(1.193,.915)]
        block=[(.587,.802),(.733,.826),(.717,.8),(.619,.767)]
    else:
        outline=[(.338,1.112),(.399,1.145),(.88,1.177),(1.085,1.179),(1.156,1.156),
                 (1.34,.935),(.705,.966),(.671,.988),(.485,1.019)]
        guide=[(.37,1.112),(.415,1.132),(.893,1.159),(1.065,1.159),(1.126,1.137),
               (1.217,1.042),(1.093,1.049),(1.018,1.111),(.932,1.12),(.873,1.096),
               (.801,.987),(.753,.985),(.822,1.108),(.433,1.089)]
        indicator=[(.706,.981),(.73,.989),(.808,1.097),(.706,1.092)]
        block=[(.418,1.078),(.684,1.097),(.691,.995),(.506,1.031)]
    t,h=split(t,outline,view)
    if len(h):
        # Keep one optical surface across the sheet-metal folds.
        s=h[:,:,1]+k.corners[view]+h[:,:,0]*(-1 if front else 1)
        angle=np.interp(s,[.35,.6,.77,.91,1.07,1.25,1.4],[.04,.13,.32,.69,1.13,1.42,1.51])
        h[:,:,3:]=k.unit(np.stack([np.cos(angle)*(1 if front else -1),np.sin(angle),
                                    .095+.46*(h[:,:,2]-(.86 if front else 1.08))],2))
    if not k.lod and len(h):
        # Keep the bezel in the same tessellation as the lens.
        if front and h[:,:,0].max()>2.1:
            p,n=k.sample(h,(.848,.85),view)
            lathe('trim',p,n,[(.026,-.012),(.025,.002),(.023,.004),(.019,.004),(.016,.002)],.195,32)
            k.projector(p+n*.004,n,.013)
        if not front and h[:,:,0].min()<-2.1:
            for x in np.arange(.514,.682,.009):
                k.molding(h,[(x,1.034),(x,1.071)],view,'lens',.0014,.6,.005,4)
            for x in np.arange(.711,.775,.008):
                k.molding(h,[(x,1.007+1.43*(x-.711)),(x,1.086)],view,'lens',.0013,.55,.003,4)
            for x in np.arange(.449,.706,.023):
                k.molding(h,[(x,1.101),(x+.012,1.114)],view,'lens',.004,(.54,.008,.005),.003,5)
        if front and h[:,:,0].max()>2.1:
            for x in np.arange(.63,.718,.012):
                z=.781+(x-.63)*.26
                k.molding(h,[(x,z),(x+.015,z+.021)],view,'lens',.0023,.65,.005,5)
    h=k.shift(h,.0005) if not k.lod else h
    h=cut(h,guide,'head' if front else 'tail',view,0)
    h=cut(h,indicator,'amber' if front else 'lens',view,0,.29)
    if not k.lod:
        h=cut(h,block,'lens',view,0,.36)
        if front:
            h=cut(h,[(.606,.85),(.63,.866),(.81,.897),(.796,.883)],'lens',view,0,.49)
            h=cut(h,[(.835,.892),(.849,.905),(1.052,.939),(1.035,.926)],'lens',view,0,.42)
        else:
            h=cut(h,[(.371,1.103),(1.088,1.17),(1.239,1.032),(1.096,1.029),(1.04,.97),(.779,.981),(.832,1.088),(.394,1.077)],'lens',view,0,(.175,.002,.004))
    if k.lod and not front:
        h=cut(h,block,'lens',view,0,.25)
        h=cut(h,[(.81,.981),(1.02,.973),(1.186,1.063),(.87,1.133)],'lens',view,0,(.17,.002,.004))
    emit('trim',h,.012)
    return t
def fascia(t):
    grille=[(-.01,.781),(.371,.781),(.421,.764),(.56,.623),(.566,.594),(.542,.533),(.456,.555),(-.01,.555)]
    t,insert=split(t,grille,'front')
    insert=k.step(insert,-.059 if not k.lod else 0)
    if k.lod:insert[:,:,3:]=X
    emit('dark',insert,.002)
    t=cut(t,[(-.02,.865),(.477,.865),(.56,.812),(.464,.829),(-.02,.831)],'trim','front',-.008)
    pod=[(.762,.674),(.825,.663),(.857,.596),(.866,.443),(.811,.401),(.73,.532)]
    t=cut(t,pod,'dark','front',-.037,.012)
    if k.lod:
        p,n=k.sample(t,(.789,.565),'front')
        lathe('head',p,n,[(.027,.014),(0,.014)],N=8)
        for j,y in enumerate([.534,.52,.48,.436,.394]):
            z=.577+j*.044
            panel('trim',[[[2.253-.087*w*w,w,z+d] for w in np.linspace(0,y,5)] for d in (-.006,.006)],X,.012)
        for z in [.34,.369,.396]:
            panel('trim',[[[2.275-.083*w*w,w,z+d] for w in np.linspace(0,.437,5)] for d in (-.004,.004)],X,.012)
        k.both=False
        k.ellipse('trim',A([2.27,0,.767]),Y*.067,Z*.045,.006,.59,14)
        k.ellipse('trim',A([2.27,0,.767]),Y*.014,Z*.043,.005,.59,8)
        k.both=True
        return t
    k.honeycomb(2.219,.58,[.535,.542,.5,.456,.405],pitch=.102,dz=.044,bow=.081)
    for y in [.09,.19,.29,.39,.48]:
        k.box('trim',(2.179,y,.635),(.015,.009,.143),.019)

    k.projector(A([2.174,.785,.556]),k.unit(A([1,.41,0])),.026)
    k.molding(t,[(.002,.788),(.352,.788),(.397,.782),(.433,.762),(.558,.64),(.574,.608),(.551,.535)],'front','body',.008,.13,.001,8)
    # Swept ledge above the fog pod tapers into the opening.
    ridge=[(.536,.707),(.619,.693),(.765,.68),(.828,.659),(.854,.59)]
    ledge=[]
    for j,(y,z) in enumerate(ridge):
        p,n=k.sample(t,(y,z),'front')
        d=[.001,.022,.024,.017,.001][j]
        ledge.append([p-.01*X+.018*Z,p+d*X,p+.97*d*X-.004*Z,p-.019*X-.057*Z])
    panel('body',ledge,X)
    k.both=False
    badge=A([2.241,0,.77])
    angles=np.linspace(0,2*pi,33)[:,None]
    oval=Y*np.cos(angles)+.714*Z*np.sin(angles)
    panel('body',[badge+X*h+oval*rad for rad,h in [(.108,-.027),(.098,.002),(.089,.018),(.08,.021),(0,.021)]],X,.2,'loop')
    toyota(A([2.268,0,.769]),X,.074)
    return t
def hatch(t):
    outline=[(0,.755),(.18,.755),(.36,.755),(.44,.756),(.467,.763),(.474,.778),(.465,.792),(.33,.954),(.31,.967),(.27,.972),(.14,.972),(0,.972)]
    t=k.plate_recess(t,outline,(0,.866),.061,plane=-2.1655)
    if k.lod:
        t=cut(t,k.band([(0,.978),(.334,.978),(.671,.969)],.012),'dark','rear')
        k.both=False
        k.ellipse('trim',A([-2.237,0,1.04]),Y*.05,Z*.034,.005,.57,12)
        k.both=True
    if not k.lod:
        k.molding(t,[(0,.979),(.299,.979),(.456,.974),(.665,.971)],'rear','trim',.005,.028)
        k.molding(t,[(0,1.096),(.339,1.096),(.458,.988),(.67,.974)],'rear','body',.008,.2)
    t=gap(t,[(.69,1.21),(.69,.78),(.674,.66),(.59,.521)],'rear')
    if not k.lod:
        toyota(A([-2.242,0,1.036]),-X,.051)
        k.both=False
        k.text('RAV4',A([-2.226,-.653,.79]),.17,.031,surface=t)
        k.text('XLE',A([-2.226,.525,.79]),.104,.024,surface=t)
        k.both=True

    k.box('dark',(-2.137,.612,.272),(.16,.102,.066),.009)
    k.exhaust(A([-2.215,.612,.236]),.074,.061,.096)
    return t
def endcap(side,ends,i,sign,side_norm):
    # section at centre, nose to chin; wrap to the fender
    front=sign==1
    section=([(2.203,.241),(2.265,.29),(2.275,.355),(2.246,.49),(2.214,.562),
        (2.229,.62),(2.249,.70),(2.247,.806),(2.224,.87),(2.217,.93)] if front else
        [(2.21,.262),(2.29,.321),(2.32,.423),(2.31,.49),(2.273,.57),(2.246,.66),
         (2.224,.765),(2.228,.965),(2.231,1.047),(2.202,1.18)])
    # Allow for the fillet at the maximum overhang.
    if not k.lod:section[2]=(2.2799 if front else 2.3229,section[2][1])
    rows=[]
    for j,((d,h),(x,y,z)) in enumerate(zip(section,side[:,i])):
        rows.append([(x+(d*sign-x)*f,y*g,z+(h-z)*l) for f,g,l in
                     [(0,1,0),(.43,.995,.38),(.757,.93,.74),(.921,.785,.956),(.977,.55,1),(1,0,1)]])
    # Use the actual bumper sections to space the transverse spline.
    skin,norm=patch(rows,X*sign,4,2,creases=(2,4,6,7),raw=True)
    ref=k.curves(side,2,(2,4,6,7))[:,i]
    coord=np.interp(skin[:,0,2],ref[:,2],np.arange(len(ref)))
    seam=np.column_stack([np.interp(coord,np.arange(len(ref)),v) for v in side_norm[:,i].T])
    skin[:,0]=np.column_stack([np.interp(coord,np.arange(len(ref)),v) for v in ref.T])
    # Ease the wrap into the shared fender tangent.
    if (norm[:,0]@Y).mean()<0:norm=-norm
    for j in range(3):
        norm[:,j]=k.unit((3-j)*seam+j*norm[:,j])
    if sign==1:norm=-norm
    t=grid(skin,X*sign,normals=norm)
    view='front' if front else 'rear'
    line=([(-.1,.518),(.447,.518),(.51,.503),(.774,.354),(.94,.36)] if front else
          [(-.1,.67),(.746,.67),(.82,.60),(.882,.484),(.94,.482)])
    t,d=split(t,line+[(1,0),(-.1,0)],view)
    # The plastic continues around the nearly side-facing bumper returns.
    low=t[:,:,2].mean(1)<(.358 if front else .483)
    d=np.concatenate([d,t[low]])
    t=t[~low]
    if front:
        d=cut(d,[(-.01,.313),(.472,.313),(.509,.34),(.426,.408),(-.01,.408)],'trim',view,-.034,.005)
        if not k.lod:
            for z in [.329,.351,.373,.395]:
                tube('trim',[(2.264-.117*y*y,y,z) for y in np.linspace(0,.46,7)],.005,.032,4,Z)
    else:
        d=cut(d,[(.414,.498),(.61,.498),(.648,.47),(.44,.47)],'lens',view,.005,(.38,.004,.008))
        d=cut(d,[(-.02,.444),(.628,.444),(.726,.351),(.671,.264),(-.02,.26)],'trim',view,-.013,.017)
    if not k.lod:
        if front:
            k.molding(d,[(0,.504),(.427,.504),(.47,.498),(.514,.475),(.754,.321)],view,'dark',.01,.053)
            for y in np.arange(.032,.437,.051):
                k.box('trim',(2.251-.117*y*y,y,.361),(.012,.007,.081),.019)
        else:
            k.molding(d,[(0,.46),(.55,.46),(.63,.451),(.701,.395)],view,'dark',.006,.052,-.004)
            d=gap(d,[(0,.527),(.594,.527),(.665,.662)],view,.01,.005)
    if front:
        # Raised edge of the moulded lower bumper, swept back to the arch.
        depth=.019*np.clip((.523-d[:,:,2])/.042,0,1)*np.clip((d[:,:,2]-.38)/.08,0,1)
        d[:,:,0]+=depth
    emit('dark',d,.021)
    if front:
        # Under-cut below the headlamp shelf dies out before the wheel opening.
        p=t[:,:,:3]
        depth=.036*np.exp(-((p[:,:,1]-.693)/.134)**2-((p[:,:,2]-.734)/.052)**2)
        p[:,:,0]-=depth
        t[:,:,3:]=k.unit(t[:,:,3:]-np.stack([0*depth,2*depth*(p[:,:,1]-.693)/.134**2,2*depth*(p[:,:,2]-.734)/.052**2],2))
    t=fascia(t) if front else hatch(t)
    emit('body',lamp(t,front))
    # Match the crown to the swept leading edge.
    edge=skin[-1]
    top=ends[sign]
    # Carry both bonnet folds through the curved leading strip.
    ys=np.unique(np.r_[edge[:,1],top[:,1]].round(6))[::-1]
    def at(path):
        return np.column_stack([np.interp(ys,path[::-1,1],v[::-1]) for v in path.T])
    a,b=at(edge),at(top)
    lip=[]
    for f in np.linspace(0,1,2 if k.lod else 7):
        p=(1-f)*a+f*b
        p[:,2]+=(.049 if front else .024)*f*(1-f)*np.clip((p[:,0]*sign-abs(b[:,0]))/.075,0,1)
        lip.append(p)
    lip=A(lip)
    normals=k.unit(k.cross(np.gradient(lip,axis=1),np.gradient(lip,axis=0)))
    if front:
        # Blend into the longitudinal bonnet tangent at the last ring.
        for j in range(1,4 if not k.lod else 2):
            target=-k.unit(np.column_stack([np.interp(ys,top[::-1,1],d[::-1]) for d in ends['tangent'].T]))
            normals[-j]=k.unit((j-1)*normals[-j]+(4-j)*target)
    emit('body',grid(lip,Z,normals=normals))
def shell():
    upper=[]
    side=[]
    for x,y,z,e,h in stations:
        base=.266 if abs(x)<1 else .249
        flare=.5+.5*np.tanh((abs(x)-.887)*4.25)
        b=.868+.041*flare
        rise=.066*np.tanh(x)
        side.append([(x,b-.061,base),(x,b-.022,.323),(x,b-.002,.375),(x,b-.002,.438),
          (x,b-.04+.039*flare,.52-rise),(x,b-.035+.035*flare,.559-rise),
          (x,b+.013-.008*flare,.791-rise),(x,b+.008,.866-rise),(x,y-.008,z-.054),(x,y-.022,z)])
        edge=h-min(.054,(h-z)*.48)
        if x>=.96:edge=h-.022
        valley=.016 if x>=.96 else .006
        upper.append([(x,y-.022,z),(x,e+(.046 if x>=.96 else .05*(h-z)),edge),(x,e,h-.015),
                      (x,e*.843,h-valley),(x,e*.732,h-.003),(x,0,h)])
    side=A(side).transpose(1,0,2)
    skin,side_norm=patch(side,Y,3,2,creases=(2,4,6,7),raw=True)
    t=grid(skin,Y,normals=side_norm)
    for x in [1.345,-1.345]:t=arch(t,x)
    t=cut(t,[(3,0),(3,.36),(1.82,.36),(.91,.373),(.795,.36),(.57,.426),(-.59,.453),(-.79,.39),(-.935,.413),(-1.82,.39),(-2.04,.484),(-2.5,.52),(-2.5,0)],'dark',color=.028)
    t=k.handle(t,-.057,.962)
    t=k.handle(t,-1.063,1.05)
    for path in [[(.832,1.14),(.858,1.018),(.858,.762),(.817,.384),(.784,.25)],
        [(-.248,1.14),(-.213,.917),(-.196,.36),(-.212,.245)],
        [(-1.228,1.208),(-1.275,1.099),(-1.272,.983),(-1.23,.866)],
        [(2.04,.965),(1.63,1.016),(1.225,1.054),(.977,1.126)]]:
        t=gap(t,path,depth=.005)
    if not k.lod:
        flap=[(-1.451,1.123),(-1.472,1.14),(-1.636,1.145),(-1.66,1.122),(-1.665,1.013),(-1.646,.99),(-1.48,.984),(-1.45,1.006),(-1.451,1.123)]
        # The filler door is cut after the symmetric lamp openings.
    for front in [True,False]:
        # Only the end stations intersect the wrap-around lenses.
        mask=(t[:,:,0].mean(1)*(1 if front else -1)>1.42)
        t=np.concatenate([t[~mask],lamp(t[mask],front)])
    if k.lod:emit('body',t)
    else:
        k.both=False
        emit('body',t)
        start=len(k.parts['dark'])
        left=gap(t,flap,depth=.004)
        for a,c in k.parts['dark'][start:]:
            a[:]=a[:,::-1].copy()
            a[:,:,[1,4]]*=-1
        left=left[:,::-1].copy()
        left[:,:,[1,4]]*=-1
        emit('body',left)
        k.both=True
    u=A(upper).transpose(1,0,2)
    ends={}
    boundaries=[]
    last=None
    for i,j,name in [(0,4,'body'),(4,8,'glass'),(8,13,'roof'),(13,16,'glass')]:
        crown=u[1:,i:j+1]
        full=np.concatenate([crown,crown[-2::-1]*[1,-1,1]])
        p,n=patch(full,Z,3,2,creases=(2,3,5,6) if i==0 else (1,7),raw=True)
        half=len(p)//2+1
        if last is not None:
            # The transverse sampling changes at each pane. Bridge the two
            # profiles with a narrow weatherstrip across the whole cowl.
            start=p[:half,0]
            ys=np.unique(np.r_[last[:,1],start[:,1]].round(6))[::-1]
            def profile(edge):
                return np.column_stack([np.interp(ys,edge[::-1,1],v[::-1]) for v in edge.T])
            l0,l1=profile(last),profile(start)
            panel('dark',[l0+.004*X,(l0+l1)*.5+.003*Z,l1-.004*X],Z,.009)
        last=p[:half,-1]
        boundaries.append(p[0])
        if i==0:
            ends[1]=np.vstack([u[0,0],p[:half,0]])
            ends['tangent']=np.vstack([k.unit(A([.2,.35,1.])),n[:half,0]])
        if j==13:wing_root=p[:half,-1]
        if j==16:ends[-1]=np.vstack([u[0,-1],p[:half,-1]])
        emit(name,grid(p[:half],Z,normals=n[:half]))
    # A shared rail at the glass-to-pillar join prevents gaps at the cowl.
    boundary=np.vstack([boundaries[0],*[b[1:] for b in boundaries[1:]]])
    lower=k.curves(side.transpose(1,0,2),3)[:,-1]
    # Sample in station order instead of interleaving two nearly equal
    # x coordinates. Equal spacing within each span avoids sliver triangles.
    xs=boundary[:,0]
    lo=np.column_stack([np.interp(xs,lower[::-1,0],d[::-1]) for d in lower.T])
    hi=boundary
    belt=A([(1-f)*lo+f*hi+Y*.11*f*(1-f)*(hi-lo)[:,2,None] for f in np.linspace(0,1,2 if k.lod else 5)])
    norm=k.unit(k.cross(np.gradient(belt,axis=1),np.gradient(belt,axis=0)))
    for j,x in enumerate(xs):
        blend=np.clip(min((.9-x)*2.7,(1.72+x)*3),0,1)
        for i in range(len(norm)):
            slope=.44+.18*i/(len(norm)-1)
            norm[i,j]=k.unit((1-blend)*norm[i,j]+blend*A([.065*x,1,slope]))
    t=grid(belt,Y,normals=norm)
    outline=[(.806,1.121),(.555,1.307),(.34,1.438),(.18,1.49),(.02,1.518),(-.36,1.538),
        (-.72,1.547),(-1.08,1.543),(-1.204,1.535),(-1.28,1.498),(-1.526,1.327),(-1.546,1.285),
        (-1.528,1.248),(-1.472,1.211),(-.98,1.18),(.49,1.099)]
    if not k.lod:
        for path,name,r,c in [(outline[:12],'trim',.005,.81),(outline[11:]+[outline[0]],'dark',.005,.009)]:
            line=[v for a,b in zip(path,path[1:]) for v in np.linspace(a,b,6,endpoint=False)]
            k.molding(t,line,'side',name,r,c,.003,7)
    t,g=split(t,outline)
    for a,b,w in [(-.21,-.296,.134),(-1.213,-1.085,.052)]:
        g=cut(g,k.band([(a,1.08),(b,1.565)],w),'trim')
    emit('glass',g)
    t=cut(t,[( -1.285,1.496),(-1.9,1.536),(-1.96,1.295),(-1.584,1.446),(-1.351,1.448)],'trim')
    if k.lod:t=cut(t,k.band(outline[:9],.023),'trim',color=.49)
    if not k.lod:
        t=cut(t,k.band(outline[:9],.016),'trim',color=.58)
        t=gap(t,[(-.245,1.114),(-.308,1.607)])
        t=gap(t,[(-1.23,1.18),(-1.055,1.589)])
        k.wiper([(.97,.035,1.14),(.94,.39,1.143),(.927,.692,1.15)])
        k.box('tail',(-1.958,.104,1.49),(.009,.208,.014))
        k.both=False
        tube('dark',[(-2.002,-.06,1.291),(-2.001,.315,1.283),(-1.998,.445,1.277)],.012,.014,6,Z)
        lathe('dark',A([-2.002,-.06,1.291]),-X,[(.021,-.06),(.018,.017),(0,.017)],.018,12)
        fin=[(-1.39,1.62),(-1.367,1.699),(-1.329,1.69),(-1.19,1.635),(-1.39,1.62)]
        k.antenna(fin,[-1.338,.039,1.63])
        k.both=True
    emit('body',t)
    k.mirror(A([.555,.954,1.156]),height=.149)
    endcap(side,ends,0,1,side_norm)
    endcap(side,ends,-1,-1,side_norm)
    wing=[(-1.49,1.624,.65),(-1.61,1.607,.66),(-1.8,1.571,.669),(-1.967,1.538,.673)]
    fs=wing_root[::-1,1]/wing_root[0,1]
    k.spoiler([wing_root[::-1],*[A([[x,w*f,z-.032*f*f] for f in fs]) for x,z,w in wing[1:]]])
    panel('trim',[[(-1.55,.663,1.534),(-1.941,.67,1.473),(-2.053,.754,1.262)],
                  [(-1.55,.637,1.484),(-1.82,.683,1.39),(-2.038,.754,1.242)]],Y,.008)
    k.roof_rail([(x,.565,z) for x,z in [(.21,1.555),(.108,1.612),(-.16,1.647),(-.64,1.667),(-1.19,1.664),(-1.39,1.64),(-1.46,1.59)]],.033)
    panel('dark',[[[x,y,z] for y in [0,.641]] for x,z in [(2.245,.27),(1.78,.21),(-1.8,.21),(-2.28,.26)]],-Z)
def build(low):
    k.reset(low,2.21,2.21)
    shell()
    blades=[[(R,s*c,w,h) for R,c,w,h in [(.055,.025,.016,.089),(.092,.032,.011,.102),
            (.158,.039,.016,.109),(.211,.046,.027,.113),(.236,.046,.036,.108)]] for s in (-1,1)]
    k.wheel(.37,.235,.2413,(5,blades),.61,.048,5,toyota)
    k.export(k.dest/('rav4-lod.glb' if low else 'rav4.glb'),meta,.0225)
if __name__=='__main__':
    args=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else ['5']
    n=int(args[0])
    if n>=4:build(True)
    build(False)
    views=args[1:] or list(('a','b','side','front','rear','head','tail','grille','wheel'))
    paint=(.205,.254,.231)
    calibration=dict(sf=(.0225,521,1225,676,1280,677),sr=(.0225,484,97,847,1280,677))
    targets=dict(a=((.785,.62,.087),(.2,0,.842),4.71),b=((-.785,.62,.087),(-.2,0,.842),4.71))
    k.preview('rav4',work,views+(['sf','sr','zebraa','zebrab'] if n==5 else ['sf','sr'] if n>5 else []),100 if n>=5 else 60,paint=paint,metric=calibration,targets=targets)
    k.sheet(work,'final' if n==5 else n,views,3 if len(views)==9 else 2)
    if n>=4:
        targets.update(far=targets['a'],near=targets['b'])
        k.preview('rav4-lod',work,['a','near','far','b'],100,paint=paint,distances=dict(a=8,near=8,far=25,b=25),targets=targets)
        k.sheet(work,'lod',['lod-a','lod-near','lod-far','lod-b'])
