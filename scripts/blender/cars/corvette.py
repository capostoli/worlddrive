"""2023 Chevrolet Corvette Stingray coupe (C8)."""
import sys
from pathlib import Path
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).parent))
import carkit as k, shell
from shell import Skin,smooth,rounded,oval,np,A,X,Y,Z,pi
L,F,R=4.63,2.345,-2.285
off=-(F+R)/2;AX=1.3615
meta=dict(length=L,width=1.933,height=1.235,wheel=dict(xf=AX+off,xr=-AX+off,z=.80,zr=.795,r=.345,w=.28),
    plates=[dict(x=R+off,y=.66,z=0,ry=pi)],roof=dict(x0=-.5,x1=.3,z=.42,y=[1.2,1.23,1.2]),wing=dict(x=-2.12,y=.99,z=.72))
def bulge(x,z):
    side=np.clip((z-.18)/.2,0,1)*np.clip((.98-z)/.2,0,1)
    scoop=np.exp(-((x+.70)/.24)**2)*np.exp(-((z-.60)/.17)**2)
    door=np.exp(-((z-.42-.05*x)/.13)**2)*np.exp(-((x-.1)/.62)**4)
    return side*(.018*np.exp(-((x-AX)/.40)**2)+.012*np.exp(-((x+AX)/.42)**2))-.052*scoop-.040*door
car=dict(
 front=[(.12,2.23),(.155,2.325),(.20,2.335),(.30,2.30),(.42,2.335),(.47,2.345),(.53,2.33),(.59,2.275),(.63,2.20)],
 rear=[(.21,-2.10),(.30,-2.22),(.44,-2.282),(.51,-2.275),(.56,-2.238),(.72,-2.228),(.84,-2.24),(.93,-2.268),(.985,-2.282),(1.0,-2.27)],
 fcorner=(.86,2.2),rcorner=(.42,2.6),sharp=.008,
 width=[(-2.28,.91),(-1.8,.945),(-1.36,.955),(-.8,.948),(-.2,.925),(.5,.915),(1.0,.92),(1.36,.915),(1.8,.88),(2.3,.76)],
 section=[(0,.05),(.05,.018),(.14,.004),(.4,.0),(.62,.0),(.76,.012),(.88,.045),(.95,.085),(1,.135)],
 bottom=[(-2.2,.25),(-1.8,.20),(-1.0,.17),(1.0,.165),(1.8,.15),(2.3,.12)],
 belt=[(-2.28,.945),(-1.9,.965),(-1.4,.975),(-.9,.975),(-.5,.965),(0,.935),(.5,.90),(.9,.868),(1.36,.838),(1.6,.812),(1.8,.792),(1.95,.757),(2.08,.708),(2.25,.615)],
 crown=[(-2.28,1.0),(-2.0,1.015),(-1.6,1.055),(-1.0,1.10),(.8,.95),(1.2,.900),(1.5,.855),(1.9,.765),(2.1,.70),(2.22,.635)],
 crownpower=2.6,screen=(1.27,.90),back=(-1.60,-1.52),
 roof=[(-1.0,1.165),(-.65,1.205),(-.3,1.232),(0,1.236),(.25,1.218),(.45,1.175),(.65,1.11)],
 rooffront=(.46,.30),roofrear=(-.66,-.78),roofwidth=[(-1.0,.42),(-.6,.485),(-.2,.525),(.2,.525),(.5,.51)],roofdrop=.045,bow=.03,
 frontglass=(.955,0,1,'body'),rearglass=(.74,.08,.97,'body'),bulge=bulge)
def flags(o,axis,s):
    for sg in (-1,1):
        shell.emblem(o,axis,[([(0,-.8*s),(sg*.18*s,-.35*s),(sg*1.2*s,.35*s),(sg*1.3*s,.62*s),(sg*.3*s,.12*s),(0,-.3*s)],'trim',.45)])
        shell.emblem(o+.002*axis,axis,[([(0,-.62*s),(sg*.2*s,-.22*s),(sg*1.05*s,.36*s),(sg*1.1*s,.46*s),(sg*.3*s,.0*s),(0,-.36*s)],'trim',(.5,.01,.015) if sg<0 else .02)])
def cap(o,axis,r,name):k.lathe(name,o,axis,[(r*1.2,-.012),(r*1.15,.004),(0,.006)],.03,24)
def shellcar():
    s=Skin(**car);t=s.t
    t=s.arch(t,AX,.372,.345,2.1,.016,'body',proud=.004);t=s.arch(t,-AX,.382,.352,2.1,.016,'body',proud=.004)
    t=k.cut(t,[(1.9,0),(1.9,.17),(1.0,.185),(-1.0,.19),(-1.8,.20),(-1.8,0)],'dark',color=.012)
    # the signature intake: a boomerang blade behind the door
    blade=smooth([(.03,.825),(-.18,.805),(-.42,.755),(-.58,.68),(-.72,.60),(-.815,.548),(-.815,.525),(-.68,.445),(-.60,.44),(-.585,.455),(-.645,.535),(-.60,.615),(-.46,.695),(-.22,.765),(.0,.805)],4)
    door=[(.86,.885),(.93,.80),(.945,.55),(.90,.21)]
    t=k.gap(t,smooth(door,closed=False));t=k.gap(t,smooth([(-.40,.98),(-.46,.86),(-.44,.74)],closed=False))
    t=k.gap(t,smooth([(-.45,.70),(-.40,.52),(-.28,.36),(.05,.27),(.88,.235)],closed=False),depth=.005)
    t,bl=k.split(t,blade)
    k.emit('trim',k.step(bl,-.035),.007)
    t=k.gap(t,rounded([(-.70,.80),(-.82,.80),(-.83,.92),(-.71,.92),(-.70,.80)],.03),depth=.004)
    t=k.gap(t,[(1.70,.66),(1.58,.74),(1.52,.80)])
    s.t=t
    win=[(.74,.905),(.60,1.005),(.42,1.095),(.22,1.155),(.0,1.170),(-.25,1.158),(-.45,1.125),(-.60,1.075),(-.605,1.06),(-.52,1.005),(-.38,.965),(0,.93),(.50,.875),(.68,.858)]
    s.windows(rounded(win,.02),[((-.17,.9),(-.20,1.24),.035)],.012,low=True)
    f,mid,b=shell.ends(s,1.42);w=lambda p,fr=True:s.wrap(p,fr)
    # lamps: long swept wedges
    # headlamp outline as (distance round the nose, height)
    lamp=[(.54,.578),(.74,.632),(.95,.682),(1.12,.722),(1.25,.762),(1.49,.793),(1.58,.80),(1.51,.765),(1.41,.712),(1.31,.668),(1.18,.638),(1.0,.614),(.85,.600),(.68,.586)]
    f,h=k.split(f,lamp,'nose')
    if len(h):
        h=k.cut(h,[(1.36,.768),(1.54,.789),(1.49,.762),(1.39,.716)],'amber','nose')
        h=k.cut(h,[(.60,.590),(.76,.627),(.95,.672),(1.12,.711),(1.22,.742),(1.225,.728),(1.12,.697),(.95,.657),(.76,.614)],'head','nose')
        h=k.cut(h,[(1.27,.750),(1.315,.757),(1.29,.692),(1.255,.686)],'head','nose')
        h=k.cut(h,oval(.062,.022,1.07,.655,n=20),'lens','nose',.003,.12)
        for d in (-.025,.025):h=k.cut(h,oval(.014,.012,1.07+d,.655,n=10),'head','nose')
        k.emit('trim',h,.016)
    # mouth and corner intakes
    f,g=k.split(f,[(-.1,.432),(.40,.445),(.495,.285),(.375,.232),(-.1,.222)],'front')
    g=k.step(g,-.045);k.emit('dark',g,.005)
    shell.bars(g,'front',[[(0,z),(.40,z)] for z in (.255,.28,.305,.33,.355,.38,.405)],.005,.03,offset=.02)
    f,c=k.split(f,w([(.505,.452),(.66,.478),(2.13,.525),(2.02,.515),(1.955,.40),(1.92,.268),(.70,.262),(.60,.32),(.53,.392)]),'nose')
    c=k.step(c,-.045);k.emit('dark',c,.005)
    if not k.lod and len(c):
        for z in (.30,.335,.37,.44,.47):
            k.molding(c,w([(.62 if z>.36 else .72,z),(.78,z+.006),(2.02,z+.012),(1.98,z+.016)]),'nose','trim',.005,.03,.014,5)
        k.panel('dark',[[(float(np.interp(y,[.50,.62,.74,.83],[2.255,2.195,2.09,2.0]))+d,y,.398+.03*(y-.5)+dz) for y in np.linspace(.505,.79,8)] for d,dz in ((-.004,.0),(-.06,.012))],Z,.002)
    f=k.cut(f,w([(-.1,.205),(.40,.215),(.36,.17),(-.1,.17)]),'dark','front',.012,.012)
    k.panel('dark',[[(2.352-.45*y*y*(1+.55*y*y),y,z) for y in np.linspace(0,.72,12)] for z in (.158,.140)],Z,.012)
    # tail lamps: two angular elements each side
    lamp=w([(.365,.722),(.41,.79),(.385,.838),(.62,.855),(.80,.880),(2.02,.905),(1.95,.895),(1.85,.845),(1.93,.80),(2.0,.755),(.78,.735),(.55,.722)],False)
    b,h=k.split(b,lamp,'back')
    if len(h):
        for a0,a1 in ((.40,.60),(.62,.80)):
            m=lambda u:a0+(a1-a0)*u
            h=k.cut(h,w([(m(.0),.742),(m(.22),.785),(m(.10),.828),(m(.26),.832),(m(.40),.790),(m(1.0),.775),(m(1.03),.748)],False),'tail','back')
            h=k.cut(h,w([(m(.38),.845),(m(1.0),.862),(m(1.12),.835),(m(.48),.80)],False),'lens','back',0,.30)
        h=k.cut(h,w([(1.99,.80),(1.90,.842),(1.96,.865),(2.03,.825)],False),'tail','back')
        k.emit('trim',h,.012)
    b,v=k.split(b,w(rounded([(.55,.605),(.61,.69),(.78,.70),(2.05,.70),(2.02,.55),(.78,.555),(.57,.575)],.012),False),'back')
    v=k.step(v,-.04);k.emit('dark',v,.005)
    if not k.lod and len(v):
        for z in (.585,.62,.655):
            k.molding(v,w([(.60,z),(.70,z),(.79,z)],False),'back','trim',.005,.03,.012,5)
    b,d=k.split(b,w([(-.1,.525),(.28,.525),(.40,.50),(.80,.495),(2.02,.49),(1.83,.27),(1.7,.10),(-.1,.10)],False),'back')
    d=k.cut(d,rounded([(-.1,.40),(.48,.40),(.40,.29),(-.1,.28)],.01),'dark','rear',-.05,.004)
    d=k.gap(d,[(-.1,.425),(.50,.425),(.55,.40),(.85,.415)],'rear',.006)
    k.emit('dark',d,.016)
    if not k.lod:
        for y in (.09,.22,.34):k.box('dark',(-2.175,y,.30),(.09,.012,.10),.03)
    for y in (.60,.725):
        o=A([-2.215+.10*(y-.6),y,.345])
        q=[(a,c) for a,c in rounded([(-.052,-.042),(.052,-.042),(.052,.042),(-.052,.042)],.022,3)] if not k.lod else [(-.05,-.04),(.05,-.04),(.05,.04),(-.05,.04)]
        ring=A([o+Y*a+Z*c for a,c in [*q,q[0]]])
        k.panel('trim',[ring+.09*X,ring,o+(ring-o)*.84],-X,.6);k.panel('dark',[o+(ring-o)*.84,o+(ring-o)*.8+.09*X,np.tile(o+.09*X,(len(ring),1))],-X,.004)
    rec=rounded([(-.1,.735),(.155,.735),(.175,.71),(.16,.585),(-.1,.575)],.015)
    b=k.cut(b,rec,'body','rear',-.012)
    b=k.gap(b,smooth([(-.1,.775),(.22,.775),(.31,.72),(.29,.58),(.27,.53)],closed=False),'rear',.004,.004)
    k.emit('body',np.concatenate([f,mid,b]));k.emit('body',s.side)
    bon=k.gap(s.bonnetmesh,smooth([(1.06,.80),(1.35,.76),(1.70,.58),(1.95,.42),(2.10,.22),(2.13,-.1)],closed=False),'top')
    if not k.lod:
        def crease(p):
            q=p.copy();u=abs(p[:,:,1]);x=p[:,:,0];c=.13+.24*np.clip((2.25-x)/1.1,0,1)
            q[:,:,2]+=.016/(1+np.exp((u-c)/.013))*np.clip((2.24-x)/.25,0,1)*np.clip((x-1.2)/.2,0,1);return q
        bon=s.zmap(bon,crease)
    k.emit('body',bon);k.emit('body',s.bootmesh);
    top=s.top if k.lod else k.gap(k.gap(s.top,[(.36,-.1),(.36,.35),(.30,.46)],'top'),[(-.30,-.1),(-.30,.38),(-.26,.52)],'top')
    k.emit('roof',top)
    # tail spoiler lip over the full width
    ys=np.linspace(0,.80,14);xx=lambda y:-2.262+.33*(y/.86)**4
    zz=lambda y:float(s.edge(-2.2,min(1,y/.82),False))
    k.panel('body',[[(xx(y)+.13,y,zz(y)+.004) for y in ys],[(xx(y)-.03,y,zz(y)+.024) for y in ys],[(xx(y)-.032,y,zz(y)+.010) for y in ys],[(xx(y)-.004,y,zz(y)-.03) for y in ys]],Z)
    k.box('tail',(-2.262,.13,.925),(.02,.27,.012))
    if not k.lod:
        flags(A([2.287,0,.60]),k.unit(A([.75,0,.66])),.05);flags(A([-2.262,0,.955]),-X,.032)
        shell.tail_text(s,'CORVETTE',0,.855,.56,.022,.03,'ariblk.ttf',lift=.012)
        k.wiper([(1.25,.02,.905),(1.17,.42,.90),(1.0,.74,.875)])
    k.mirror(A([.56,.985,.985]),width=.235,depth=.16,height=.115)
    s.under(.13);s.plate(.655,meta,off)
def build(low):
    k.reset(low,F,-R);shellcar()
    y=[[(.05,o*.010,.018,.108),(.095,o*.013,.016,.122),(.16,o*.026,.013,.126),(.25,o*.036,.017,.122)] for o in (-1,1)]
    k.wheel(.345,.28,.2545,(5,y),.62,.03,5,cap,chamfer=.004)
    k.export(k.dest/('corvette-lod.glb' if low else 'corvette.glb'),meta,off)
if __name__=='__main__':shell.run('corvette',build,(.55,.008,.018),off)
