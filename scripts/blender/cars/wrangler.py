"""2023 Jeep Wrangler Unlimited Sport S (JL, four doors), black hardtop."""
import sys
from pathlib import Path
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).parent))
import carkit as k, shell
from shell import Skin,smooth,rounded,oval,np,A,X,Y,Z,pi
L,F,R=4.785,2.33,-2.455
off=-(F+R)/2;AX=1.504
meta=dict(length=L,width=1.875,height=1.868,wheel=dict(xf=AX+off,xr=-AX+off,z=.80,zr=.80,r=.39,w=.245),
    plates=[dict(x=-2.215+off,y=.76,z=-.60,ry=pi)],roof=dict(x0=-1.8,x1=.1,z=.62,y=[1.85,1.86,1.83]),wing=dict(x=-2.0,y=1.84,z=.65))
G=1.945   # grille face
T=-2.185  # tailgate
car=dict(
 front=[(.70,G-.02),(.76,G),(.98,G),(1.05,G-.018),(1.095,G-.05),(1.118,G-.10)],
 rear=[(.56,T+.02),(.60,T),(1.15,T),(1.235,T+.004)],
 fcorner=(.13,2.8),rcorner=(.075,3.0),sharp=.006,beltsmooth=.03,
 width=[(-2.2,.785),(-1.0,.79),(.5,.785),(.85,.775),(.98,.745),(1.2,.71),(1.6,.655),(1.95,.605)],
 section=[(0,.015),(.04,.0),(.55,.0),(.62,.004),(.72,.010),(.93,.016),(.97,.024),(1,.036)],
 bottom=[(-2.2,.56),(-1.0,.50),(.9,.49),(1.0,.52),(1.25,.62),(2.0,.70)],
 belt=[(-2.2,1.235),(.55,1.235),(.80,1.225),(.92,1.205),(1.3,1.155),(1.7,1.095),(1.92,1.055)],
 crown=[(-2.2,1.236),(.6,1.275),(.86,1.268),(1.2,1.245),(1.6,1.195),(1.84,1.14),(1.92,1.095)],
 crownpower=5,screen=(.75,.665),back=(-2.10,-2.095),
 roof=[(-2.1,1.838),(-1.8,1.858),(-1.0,1.868),(-.2,1.858),(.2,1.832),(.45,1.80)],
 rooffront=(.40,.325),roofrear=(-2.045,-2.04),roofwidth=[(-2.1,.695),(-1,.70),(.2,.69),(.4,.675)],roofdrop=.035,bow=.004,screenbow=.004,
 frontglass=(.93,.0,.90,'body'),rearglass=(.90,.0,.92,'dark'))
def cap(o,axis,r,name):k.lathe(name,o,axis,[(r*1.7,-.014),(r*1.6,.004),(0,.008)],.45,24)
def fender(outer,inner,y0,drop=.022):
    """Flat plastic flare: top plate, rounded outer edge, face and underside."""
    o,i=A(outer),A(inner);c=lambda p,y:np.column_stack([p[:,0],np.full(len(p),y),p[:,1]])
    n=k.unit(np.gradient(o,axis=0))[:,::-1]*[1,-1];n*=np.sign((n*(o-i)).sum(1).mean());y1=.9375
    rows=[c(o-n*.004,y0),c(o,y1-.075),c(o-n*.006,y1-.03),c(o-n*.026,y1-.006),c(o-n*.045,y1),c(i,y1-.004),c(i+n*.004,y1-.03),c(i+n*.012,y0)]
    k.panel('dark',rows,None,.024)
    # close the two ends
    r=A(rows)
    for e in (0,-1):
        q=r[:,e];k.panel('dark',[q,np.tile(q.mean(0),(len(q),1))],Z*-1 if q[:,2].mean()<.8 else X,.02)
def slab(name,path,h,d,color,r=.02):
    """Bumper bar: path of (x,y,z) centres, height and depth, rounded section."""
    s=rounded([(-d/2,-h/2),(d/2,-h/2),(d/2,h/2),(-d/2,h/2)],r,4);s=np.vstack([s,s[:1]])
    p=A(path,float);t=k.unit(np.gradient(p,axis=0));n=np.column_stack([t[:,1],-t[:,0],0*t[:,0]])
    k.panel(name,[p+n*a+Z*b for a,b in s],None,color)
    k.panel(name,[A([p[-1]+n[-1]*a+Z*b for a,b in s]),np.tile(p[-1],(len(s),1))],t[-1],color)
def shellcar():
    s=Skin(**car);t=s.t
    t=s.arch(t,-AX,.455,.42,2.6,.012,'dark',.02)
    # doors with flat, exposed hinges
    for p in [[(.575,1.24),(.575,.62),(.56,.585),(.5,.575),(-.24,.575),(-.32,.60),(-.365,.68),(-.375,.80),(-.375,1.24)],[(-.415,1.24),(-.415,.61),(-.44,.58),(-.80,.575),(-.88,.61),(-1.02,.82),(-1.15,1.0),(-1.17,1.24)],[(.90,1.24),(.90,1.13),(.82,1.12)] ]:t=k.gap(t,p,width=.008,depth=.008)
    t=k.gap(t,[(.86,.555),(-.95,.555)],width=.005,depth=.004)
    for x,z in [(-.20,1.055),(-.93,1.06)]:t=k.handle(t,x,z,y=float(s.y(x,z))-.014,style='black',length=.235)
    fc=[(-1.985+.105*np.cos(a),1.04+.095*np.sin(a)) for a in np.arange(20)*pi/10]
    t=k.cut(t,fc,'dark','side',.006,.014)
    t=k.cut(t,[(-1.985+.06*np.cos(a),1.04+.055*np.sin(a)) for a in np.arange(16)*pi/8],'dark','side',-.02,.006)
    t=k.cut(t,oval(.036,.036,.685,1.045,n=16),'dark','side',.004,.012)
    s.t=t
    # black hardtop behind and above the doors
    side=s.side
    side,top=k.split(side,[(-1.172,2.2),(-1.172,1.0),(-3,1.0),(-3,2.2)])
    s.side=side
    s.windows(rounded([(.485,1.262),(.485,1.33),(.36,1.60),(.33,1.64),(.28,1.655),(-.24,1.665),(-.31,1.64),(-.325,1.58),(-.325,1.30),(-.29,1.262)],.03),[],.016)
    s.windows(rounded([(-.47,1.262),(-.47,1.665),(-1.09,1.665),(-1.12,1.64),(-1.12,1.29),(-1.09,1.262)],.03),[((-.955,1.25),(-.955,1.68),.022)],.016)
    side=s.side
    if not k.lod:
        side=k.gap(side,[(-.395,1.24),(-.395,1.75)],width=.02)
        side=k.gap(side,[(.575,1.24),(.55,1.32),(.375,1.70),(-1.17,1.735)],width=.008)
    side=k.cut(side,[(.42,1.735),(.42,2.2),(-1.3,2.2),(-1.3,1.735)],'dark',color=.018)
    k.emit('body',side)
    top,g=k.split(top,rounded([(-1.265,1.285),(-1.265,1.665),(-1.945,1.665),(-1.965,1.64),(-1.985,1.31),(-1.95,1.285)],.03))
    top=k.gap(top,rounded([(-1.245,1.265),(-1.245,1.685),(-1.96,1.685),(-1.985,1.65),(-2.005,1.30),(-1.97,1.265),(-1.245,1.265)],.03),width=.008,depth=.004)
    k.emit('glass',g);k.emit('dark',top,.018)
    rf,rb=k.split(s.top,[(.27,-.1),(.27,1),(-3,1),(-3,-.1)],'top')
    k.emit('body',rf);rb=k.gap(rb,[(-.40,-.1),(-.40,1)],'top',.01);rb=k.gap(rb,[(.27,.0),(-.40,.0)],'top',.01);k.emit('dark',rb,.018)
    if not k.lod:
        for y in (.13,.30,.47):k.rbox('dark',(-1.2,y,1.862-.035*(y/.7)**2.6),(1.35,.055,.018),.007,.018,1)
    f,mid,b=shell.ends(s,1.5)
    # seven slots and round lamps that bite into the outer ones
    for y in (0,.108,.216,.318):
        z1=1.045 if y<.3 else 1.035
        a=[(y-.031,.80),(y+.031,.80),(y+.031,z1),(y-.031,z1)] if y<.3 else [(.287,.80),(.349,.80),(.349,.86),(.337,.90),(.334,.95),(.340,.99),(.349,1.015),(.349,z1),(.287,z1)]
        f=k.cut(f,rounded(a,.012),'dark','front',-.035,.005)
    f=k.cut(f,oval(.094,.094,.447,.965,n=32),'dark','front',-.012,.02)
    k.emit('body',np.concatenate([f,mid]))
    o=A([G-.004,.447,.965])
    k.lathe('trim',o,X,[(.092,-.02),(.090,.004),(.084,.006),(.081,-.002)],.55,32)
    k.lathe('lens',o,X,[(.081,-.004),(.055,.010),(.0,.016)],.40,24 if not k.lod else 14)
    k.lathe('head',o+.012*X,X,[(.046,-.004),(.03,.006),(0,.008)],.5,16)
    # flares, indicators
    fender(smooth([(2.055,.80),(2.045,.90),(1.99,1.005),(1.86,1.035),(1.5,1.045),(1.02,1.03),(.945,1.02),(.90,.92),(.83,.72),(.765,.535)],3,False),
           smooth([(1.955,.80),(1.945,.86),(1.90,.925),(1.80,.945),(1.5,.95),(1.12,.945),(1.05,.90),(1.01,.82),(.94,.66),(.885,.535)],3,False),.60)
    fender(smooth([(-.845,.535),(-.90,.68),(-1.02,.88),(-1.10,.985),(-1.20,1.02),(-1.5,1.03),(-1.74,1.02),(-1.85,.965),(-1.94,.82),(-2.00,.66)],3,False),
           smooth([(-.955,.535),(-1.01,.68),(-1.12,.85),(-1.17,.905),(-1.25,.935),(-1.5,.94),(-1.68,.93),(-1.76,.885),(-1.84,.78),(-1.905,.66)],3,False),.76)
    k.panel('dark',[[(x,y,z) for y in np.linspace(a,b,4)] for x,a,b,z in ((2.0,.68,.90,.995),(2.040,.655,.922,.965),(2.052,.635,.932,.93),(2.052,.62,.932,.80))],X,.024)
    k.rbox('lens',(2.050,.735,.90),(.02,.17,.052),.006,.5);k.rbox('amber',(2.043,.865,.90),(.03,.085,.052),.008,.5)
    k.rbox('amber',(1.985,.935,.905),(.09,.012,.045),.004,.5)
    for x,sg in ((AX,1),(-AX,-1)):   # wheel houses behind the flares
        a=np.linspace(0,pi,13);p=np.column_stack([x+.44*np.cos(a),np.full(13,.93 if sg>0 else .80),.45+.47*np.sin(a)])
        k.liner(p,[x,.5,.5],.36)
    # bonnet with bulge, latches, bump stops, wipers
    bon=s.bonnetmesh
    if not k.lod:
        def dome(p):
            q=p.copy();u=abs(p[:,:,1]);x=p[:,:,0]
            q[:,:,2]+=.02/(1+np.exp((u-.36-.08*(1.9-x))/.02))*np.clip((1.80-x)/.2,0,1)*np.clip((x-.92)/.15,0,1);return q
        bon=s.zmap(bon,dome);bon=k.gap(bon,[(.895,-.1),(.895,.80)],'top',.008)
    k.emit('body',bon);k.emit('body',s.bootmesh)
    k.rbox('dark',(1.80,.66,1.075),(.07,.045,.11),.012,.014)
    k.rbox('dark',(1.10,.22,1.285),(.15,.03,.03),.01,.014);k.rbox('dark',(.70,.36,1.29),(.09,.30,.022),.008,.016)
    k.wiper([(.70,.05,1.30),(.64,.35,1.36),(.62,.44,1.38)],.008)
    # bumpers
    # black splash shield from the bumper back to the grille; without it the wheels show through
    k.box('dark',(2.03,.31,.65),(.26,.62,.17),.012)
    slab('dark',[(2.235,0,.62),(2.235,.45,.62),(2.215,.56,.62),(2.13,.72,.625),(2.05,.84,.63)],.20,.19,.022,.03)
    slab('dark',[(2.10,0,.46),(2.10,.42,.46),(2.03,.60,.48)],.12,.10,.016,.02)
    k.panel('dark',[[(2.332,y,z) for y in (0,.27,.31)] for z in (.665,.565)],X,.012)
    o=A([2.262,.60,.62]);n=k.unit(A([1,.42,0]))
    k.lathe('trim',o+.03*n,n,[(.058,-.03),(.056,.006),(.05,.002)],.3,20);k.lathe('lens',o+.03*n,n,[(.05,.0),(0,.008)],.5,16);k.lathe('head',o+.036*n,n,[(.028,0),(0,.006)],.5,12)
    k.box('dark',(2.03,.40,.70),(.10,.06,.10),.014)
    slab('dark',[(-2.285,0,.60),(-2.285,.60,.60),(-2.265,.76,.60),(-2.18,.835,.61),(-2.05,.85,.62)],.19,.17,.022,.03)
    # tail: glass gate, lamps, spare
    b=k.gap(b,[(.60,1.24),(.60,.64),(.57,.60),(-.1,.60)],'rear',.008)
    k.emit('body',b)
    for z in (1.02,.72):k.rbox('body',(T-.012,.60,z),(.03,.17,.05),.008,.5,1)
    o=(T-.022,.72,1.035)
    k.rbox('dark',o,(.12,.195,.225),.02,.014)
    k.rbox('tail',(T-.082,.72,1.035),(.012,.165,.195),.005,.5);k.rbox('dark',(T-.087,.72,1.035),(.012,.118,.15),.004,.008,1)
    k.box('tail',(T-.094,.72,1.068),(.006,.105,.072));k.box('lens',(T-.094,.72,.996),(.006,.105,.055),.6)
    k.box('tail',(T+.0,.822,1.03),(.05,.008,.12))
    k.rbox('tail',(-2.235,.045,1.42),(.03,.10,.03),.008,.5,1);k.box('dark',(-2.215,.02,1.35),(.03,.04,.16),.014)
    k.box('dark',(T-.03,.06,.93),(.10,.16,.20),.014)
    if not k.lod:
        k.rbox('dark',(-2.075,.42,1.80),(.07,.07,.09),.01,.014)
        shell.flank_text(s,'Jeep',.755,.77,.17,.075,.05,'arialbd.ttf',lift=.004);shell.flank_text(s,'WRANGLER UNLIMITED',.745,.705,.15,.014,.05,'arialbd.ttf',lift=.004)
    for x0 in (.545,-.445):
        for z in (1.03,.73):k.rbox('body',(x0-.02,.788,z),(.14,.022,.055),.008,.5,1)
    k.rbox('dark',A([.44,1.005,1.355]),(.12,.19,.19),.03,.016);k.tube('dark',[(.50,.80,1.25),(.47,.92,1.265)],.03,.016,8,X);k.box('lens',(.378,1.005,1.355),(.004,.155,.155),.45)
    # frame rails and side steps show under a Wrangler
    k.box('dark',(-.05,.66,.44),(1.75,.10,.10),.012)
    s.under(.42)
def spare():
    n=[(a.copy(),c) for a,c in k.parts['tire']],[(a.copy(),c) for a,c in k.parts['rim']]
    old=k.both;k.both=False
    for items,name in ((n[0],'dark'),(n[1],'trim')):
        for a,c in items:
            t=a.copy()
            for o in (0,3):t[:,:,o],t[:,:,o+1]=-a[:,:,o+1],a[:,:,o].copy()
            t[:,:,0]+=-2.455+.1235;t[:,:,2]+=.945
            k.emit(name,t,.022 if name=='dark' else c)
    k.both=old
def build(low):
    k.reset(low,G,-T);shellcar()
    y=[[(.05,0,.026,.100),(.10,0,.030,.108),(.16,0,.037,.110),(.205,0,.046,.108),(.217,0,.052,.104)],]
    k.wheel(.39,.245,.2159,(5,y),.62,.05,5,cap,tread='all-terrain',chamfer=.006)
    spare()
    k.export(k.dest/('wrangler-lod.glb' if low else 'wrangler.glb'),meta,off)
if __name__=='__main__':shell.run('wrangler',build,(.115,.145,.085),off)
