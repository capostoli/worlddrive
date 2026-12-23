"""Old 41 south. Plan coordinates in game metres, elevations above the lot.
Run headless with -- --views ceremony liberty-ranch for optional previews.
"""
import sys, json, math, random
from pathlib import Path
sys.dont_write_bytecode=True
HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[3]
sys.path.insert(0,str(HERE.parents[1]))
import kit as k
from mathutils import Vector as V
SITE=HERE.name
REF=ROOT/'scripts/out/blender/ref34135'/SITE
WORK=ROOT/'scripts/out/blender/work'/SITE
OUT=ROOT/'public/data/blender/bonita-springs'/(SITE+'.glb')
def read(p): return json.loads(p.read_text(encoding='utf-8-sig'))
lots=read(HERE/'site.json')['boxes']
survey=read(REF/'survey.json')
shops=survey['shops']
data=read(REF/'map0.json')
k.begin(4135)
white='F6F3E9'
dark='333537'
red='C8202F'
gold='EBCB74'
tin='D9DAD4'
sand='D5D0C2'
def P(x,y,h=0): return V((x,600-y,h))
def B(x,y,X,Y,h,H,c,m='paint',skip='b'):
    k.box(m,P(x,Y,h),P(X,y,H),c,step=20,skip=skip)
def line(a,b,w,h,c,m='paint'): k.beam(m,a,b,w,h,c)
def rod(a,b,r,c,n=8): k.cylinder('metal',a,b,r,c,n)
def plant(n,x,y,s=1,a=0,h=.045): k.inst(n,x,600-y,a,s,h)
def floor(x,y,X,Y,h=.06,m='concrete',c='ffffff'):
    B(x,y,X,Y,-.045,h,c,m)
def bed(x,y,X,Y):
    floor(x,y,X,Y,.067,'mulch')
def hedge(x,y,X,Y,h=.85):
    bed(x-.09,y-.09,X+.09,Y+.09)
    n=math.ceil(max(X-x,Y-y)/1.55)
    a,b=(n,1) if X-x>Y-y else (1,n)
    u,v=(X-x)/a,(Y-y)/b
    for i in range(a):
        for j in range(b):
            plant('hedge',x+(i+.5)*u,y+(j+.5)*v,(u*1.17,v*1.17,h*random.uniform(.94,1.05)))
def row(x,y,n,dx,dy,ex,ey):
    for i in range(n+1):
        p=P(x+i*dx,y+i*dy,.031)
        q=p+V((ex,-ey,0))
        line(p,q,.105,.008,white)
        if i<n:
            u=p+V((dx,-dy,0))*.5+(q-p)*.14
            plant('wheelstop',u.x,600-u.y,1,math.atan2(ex,ey),.024)
def tree(x,y,h):
    plant(('royal_palm' if h<-9 else 'queen_palm') if h<0 else 'oak',x,y,abs(h)/(11 if h<-9 else 8 if h<0 else 9),random.random()*6.28)
def label(t,p,r,w,h,c,font='arialbd',depth=0):
    k.sign_text(t,'C:/Windows/Fonts/'+font+'.ttf',h,depth,c,p,r,width=w)
def front(a,b):
    start=P(*a)
    r=P(*b)-start
    L=r.length
    r.normalize()
    n=r.cross(V((0,0,1)))
    def pt(u,h,d=0): return start+r*u+n*d+V((0,0,h))
    def strip(u,v,z,H,c,d=.04,t=.08,m='paint'):
        line(pt(u,(z+H)/2,d),pt(v,(z+H)/2,d),t,H-z,c,m)
    return L,r,pt,strip
def shop(a,b,H,c,bays=(),sign=None,frame=dark,awning=True,upper=False):
    L,r,p,s=front(a,b)
    ops=[]
    for u,v,door in bays:
        ops.append((u,v,.1 if door else .53,2.63,'shopglass',frame))
        if door:
            for x in ((u+v)/2-.12,(u+v)/2+.12):
                rod(p(x,.89,-.04),p(x,1.44,-.04),.021,'cfbd94')
                for z in (.89,1.44): rod(p(x,z,-.11),p(x,z,-.03),.02,'cfbd94')
            s(u,v,.13,.29,frame,0,.04)
            s(u+.18,v-.18,1.62,1.66,white,-.062,.016)
            s((u+v)/2-.16,(u+v)/2+.16,1.29,1.48,'ede6cf',-.077,.022)
        else:
            for j in range(1,math.ceil((v-u)/2.6)):
                x=u+j*(v-u)/math.ceil((v-u)/2.6)
                if abs(x-(u+v)/2)>.1:s(x-.022,x+.022,.55,2.61,frame,-.044,.06)
            s(u-.07,v+.07,.43,.51,white,.05,.22)
    if upper:
        for j in range(int(L//4)):
            x=(j+.5)*L/int(L//4)
            ops.append((x-1,x+1,5.23,7.38,'glass',dark))
            s(x-1.12,x+1.12,7.43,7.55,white,.07,.22)
    # Stack storey openings on separate spans
    k.wall(P(*a)[:2],P(*b)[:2],0,4.4 if upper else H,'stucco',c,[o for o in ops if o[2]<4])
    if upper:
        k.wall(P(*a)[:2],P(*b)[:2],4.4,H,'stucco',c,[o for o in ops if o[2]>4])
        s(0,L,4.28,4.48,white,.09,.24)
    s(0,L,.07,.26,c,.032,.08)
    if awning:
        s(-.08,L+.08,2.98,3.10,'b9b7a4',.78,1.6)
        s(-.12,L+.12,2.87,3.18,frame,1.57,.14)
        s(-.13,L+.13,3.16,3.21,white,1.59,.18)
        for j in range(math.ceil(L/3)):
            x=(j+.5)*L/math.ceil(L/3)
            line(p(x,3.01,1.3),p(x,3.72,.02),.035,.035,dark)
    for x in (.28,L-.28):
        s(x-.1,x+.1,2.25,2.68,frame,.09,.19)
        s(x-.082,x+.082,2.31,2.59,'ffe9b6',.19,.04,'light')
    if sign!=None:
        sh=shops[sign]
        look=sh['look']
        w=min(sh['w'],L-.4)
        h=sh['h']
        z=3.88 if sign!=8 else 3.79
        if 'bg' in look:
            s((L-w)/2-.14,(L+w)/2+.14,z-h*.58,z+h*.58,look['bg'],.11,.2)
        label(look['text'],p(L/2,z,.312 if 'bg' in look else .087),r,w*.96,h*.73,look['fg'],{3:'georgiab',4:'georgiab',8:'arial'}.get(sign,'arialbd'),.032 if sign==8 else 0)
def block(x,y,X,Y,H,c,faces=None,roof=True,units=1):
    q=[(x,Y),(X,Y),(X,y),(x,y)]
    for i,a in enumerate(q):
        b=q[(i+1)%4]
        if faces and i in faces:
            if faces[i] is not None: shop(a,b,H,c,*faces[i])
        else:k.wall(P(*a)[:2],P(*b)[:2],0,H,'stucco',c)
        if roof:
            L,r,p,s=front(a,b)
            s(-.05,L+.05,H-.27,H-.05,c,-.09,.25)
            s(-.11,L+.11,H-.08,H+.045,white,0,.32,'metal')
            s(0,L,H-.49,H-.41,white,.05,.1)
    if roof:
        B(x,y,X,Y,H-.32,H-.24,'faf9f6','flatroof')
        for j in range(units):
            plant('acunit',x+(X-x)*(j+1)/(units+1),y+(Y-y)*(.32+.33*(j%2)),1.35,h=H-.23)
    for u in (x+.19,X-.19):
        B(u-.057,y-.12,u+.057,y+.012,.11,H-.14,'b7b6ac','metal')
    B(x-.23,y+1,x,y+1.47,1.05,1.72,'94958f','metal')
    rod(P(x-.24,y+1.24,1.42),P(x-.32,y+1.24,1.42),.126,dark)
    rod(P(x-.11,y+1.25,0),P(x-.11,y+1.25,1.06),.04,'999991')
def hip(x,y,X,Y,z,rise,c=tin):
    k.hip(x,X,600-Y,600-y,z,rise,'metalroof',c,.36,white)
def bays(L,n,door=1):
    return [(i*L/n+.44,(i+1)*L/n-.44,i==door) for i in range(n)]
# Paving clipped at the mapped lane edges
for i,(x,y,X,Y) in enumerate(lots):
    m='grass' if i in [23,26,27,28,29,30,31,48] else 'concrete' if 32<=i<=34 else 'asphalt'
    floor(x,y,X,Y,.018,m,'faf9f5')
for x,y,h in data['trees_x_z_height_negativeIsPalm']:
    if not any(a<x<b and t<y<e for a,t,b,e in lots):continue
    if 525<y<552 and 50<x<58 or 450<y<481 and x>52 and x<60:continue
    if 610<y<650 and 30<x<52:continue
    if 600<y<650 and 66<x<78: h*=.91
    tree(x,y,h)
# North retail courts
floor(-6,436,15.8,477)
floor(11.55,457,15.9,475,.07,'asphalt')
block(2.8,437,15,456,4.54,'dad8cf',{1:(bays(19,5,2),5,dark),0:(bays(12,3),None,dark,False)})
block(-4,457.5,11.5,474.5,3.52,'dedbd0',{1:(bays(17,4),None,white,False),0:(bays(15,4),None,dark,False)})
row(-4,477.2,6,2.65,0,0,4.6)
floor(22,454,45.75,478.1)
floor(23,478.1,40,479.05)
shop((39.55,463.5),(39.55,454.9),4.5,sand,[(.6,2.45,1),(3.05,7.95,0)],4,'44433e')
block(23.25,454.9,39.55,477.55,4.5,sand,{1:None,0:(bays(16,4),None,'989786')})
block(39.55,463.5,43.95,477.54,4.51,sand,{1:(bays(14,4,2),3,'584a3c'),3:None},units=0)
row(24,479.1,7,2.8,0,0,3.25)
row(41.35,455,3,0,2.73,4.8,-2.15)
row(25,443,5,2.65,2,2.7,-3.6)
for y in (464.2,470.4,476.8):
    B(45.22,y-.14,45.56,y+.14,.05,3.03,'b9b7a4','stucco')
    B(45.15,y-.21,45.63,y+.21,.07,.49,'a4a396','stucco')
for x in (24,28,32,36,39):B(x-.16,478.65,x+.16,478.96,.05,3.05,'b9b7a4','stucco')
floor(49,451.1,58.88,482.4,.042,'grass')
floor(51,451.1,52.7,482.4,.069)
plant('oak',54.8,465, (.74,.74,.94),1.1)
tree(56,478,8)
bed(53.2,459.6,57.8,469.6)
for i in range(5):
    for j in range(11):
        if i in (0,4) and j in (0,10):continue
        plant('shrub',53.67+i*.91,460+j*.9,(1.27,1.27,random.uniform(.54,.72)),random.random()*6)
B(53.7,458.4,54,458.7,.06,2.3,'555755','metal')
B(53.67,458.37,54.03,458.73,2.22,2.43,white)
plant('trashcan',53.3,458)
plant('powerpole',53.7,475)
# Inland workshops and connecting yard
floor(5,493,47,523,.041)
block(12.5,499.4,28.7,514.5,5.76,'dad9ce',{3:None})
k.wall((12.5,100.6),(12.5,85.5),0,5.76,'stucco','dad9ce',[(1,5,0,4,'garage'),(6,10,0,4,'garage'),(11,12.2,0,2.3,'door')])
block(33.5,516.9,45,522.2,4.35,'d8cec0',roof=False)
hip(33.5,516.9,45,522.2,4.35,1.6)
floor(46,491,62,524,.048,'grass')
floor(51.8,491,53.6,524,.072)
row(11.7,500,5,0,2.75,-5,0)
# Liberty: long west wing, taller intersecting hips and paired entrance gables
floor(22,525,48,552.5,.082)
floor(48,524,62,557,.046,'grass')
floor(55.3,524,57,557,.082)
floor(46,537.6,55.3,539.5,.093)
B(61.64,524,62,557,0,.116,'d7d1c0','concrete')
block(-5,527,24,536.7,4.15,gold,{0:(bays(29,7),None,red,False),1:None},False)
hip(-5,527,31,536.7,4.22,1.73)
block(23.9,526,46,551.3,4.18,gold,{0:(bays(22,5,2),None,'653d30',False),1:([(1.3,4.05,0),(6,8.65,0),(10.36,11.42,0),(11.51,13.78,1),(13.87,14.9,0),(16.55,19.25,0),(20.95,23.65,0)],None,'743729',False)},False)
hip(23.9,526,46,551.3,4.25,3.55)
def dormer(a,b):
    L,r,p,s=front(a,b)
    k.face('stucco',[p(0,4.15),p(L,4.15),p(L,6.12),p(L/2,7.22),p(0,6.12)],gold)
    for x in (0,L):
        edge=p(x,6.12)
        ridge=p(L/2,7.22)
        q=[edge,ridge,p(L/2,7.22,-8),p(x,6.12,-8)]
        k.face('metalroof',q if x==0 else q[::-1],tin)
        line(edge,ridge,.2,.18,white)
        for j in range(1,14):
            v=edge.lerp(ridge,j/14)
            line(v,v+(p(x,0,-8)-p(x,0)),.034,.045,tin)
    s(0,L,4.16,4.35,white,.04,.14)
    label('liberty',p(L/2,5.74,.09),r,4.94,1.09,'c6282e','arialbd',.052)
    label('youth ranch',p(L/2,4.83,.08),r,5.25,.51,'c6282e')
dormer((45.75,541.7),(45.75,535.6))
dormer((32,551.05),(38.1,551.05))
for a,b in [((46,551.3),(46,526)),((23.9,551.3),(46,551.3))]:
    L,r,p,s=front(a,b)
    s(0,L,3.09,3.3,'e4ddc5',.87,1.8)
    s(0,L,2.96,3.36,'c6b794',1.73,.17)
    s(0,L,3.31,3.39,white,1.77,.22)
    for x in [.33,L/2-3,L/2+3,L-.33]:
        s(x-.18,x+.18,0,3.15,gold,1.42,.38)
        for z in (.16,.78,2.86):s(x-.24,x+.24,z,z+.13,white,1.42,.5)
    for u,j in [(L*.188,1),(L*.812,2)]:
        label(shops[j]['look']['text'],p(u,3.79,.075),r,7,.435,'c6282e')
for y in (527.45,532.2,544.8,549.4):
    hedge(47.95,y-1.85,49.15,y+1.85,.95)
for y,Y in [(525,536.9),(540,551.5)]:
    hedge(52.6,y,54.2,Y,.64)
    for j in range(int(Y-y)):plant('shrub',49.65,y+j,.79)
for y,h in [(527,7.4),(533.7,7.85),(540.65,8.72),(545.5,7.6),(550,7.1)]:plant('queen_palm',54.65,y,(.81,.81,h/8),y)
plant('powerpole',57.7,552)
path_lib=[P(57.7,552,8.5),P(56,536,7.88),P(54,518,8.5)]
plant('powerpole',54,518)
for i in (-.58,.58):
    k.tube('metal',[p+V((i,0,0)) for p in path_lib],.016,'363531',5)
for y in range(525,556,2):
    line(P(55.3,y,.085),P(57,y,.085),.017,.004,'978f80')
for y in (527,532,536,541,545,550):
    plant('croton',50.6,y,.83)
    plant('grass_clump',50.8,y+.55,.76)
plant('hydrant',54.8,531)
plant('bench',50,536,a=math.pi/2)
row(24.2,552.8,8,2.81,0,0,4.1)
row(22,568.7,10,2.78,0,0,-5.35)
block(-28.6,542,5.1,578,4.44,'e1dbc7',{1:None},units=3)
k.wall((5.1,22),(5.1,58),0,4.44,'stucco','e1dbc7',[(i,i+3.7,0,3.5,'garage') for i in (2,9,16,23,30)])
floor(18,569,49,586,.047)
block(28.55,570.3,42.85,578.8,3.68,'e7dfc5',{0:(bays(14,4),None,'576661'),1:(bays(8.5,2),None,dark,False)})
hedge(49.5,569,51,582)
floor(51.45,563,53,585,.076)
# East side offices
def office(x,y,X,Y,H):
    faces={}
    for i,L in enumerate([X-x,Y-y,X-x,Y-y]):
        faces[i]=(bays(L,max(1,int(L/4)),1 if i==3 else -1),None,white,False,H>6)
    block(x,y,X,Y,H,'e0d8bc',faces,False)
    k.hip(x,X,600-Y,600-y,H,1.65,'metalroof','b9c6c7',.36,white,ribs=False)
office(121.9,483.5,130.5,503,6.85)
office(118.6,502.9,133.8,524,6.92)
office(115.8,506.6,118.6,519.7,6.3)
floor(113,501,115.7,526)
row(112.5,500,8,0,3,-5.2,0)
row(114,526,8,2.92,0,0,5)
hedge(115.9,524.5,134,525.6)
# Small oblique corner building
a,b,c,d=[P(*q) for q in [(100.5,456.1),(106.1,451),(95.8,439.8),(95.3,450.5)]]
for u,v in ((a,b),(b,c),(c,d),(d,a)):
    k.wall(u[:2],v[:2],0,4.8,'stucco',sand,[(1,(u-v).length-1,.57,3,'shopglass',dark)])
    peak=P(99.4,449,7.27)
    top=u+V((0,0,4.86))
    end=v+V((0,0,4.86))
    k.face('metalroof',[top,end,peak],tin)
    line(top,peak,.11,.085,white)
    line(top,end,.22,.25,white)
row(105.8,454.4,3,1.94,-1.84,3.35,3.6)
# Bohemian, low connector and one-storey back hall
floor(69.1,614,94.7,629.99,.04,'grass')
floor(73,595.5,91,614,.04,'grass')
floor(65,630,94.7,646,.04,'grass')
floor(66,646,94.7,680.9,.04,'grass')
floor(76,681,130,686.9,.04,'grass')
floor(89,602,94.95,681,.062)
floor(90,635,105,644,.078,'concrete','dfc4ad')
floor(92,599.7,128,603.95,.068)
block(94.9,604,118.9,635,8.75,'f3f3f0',{3:None,2:(bays(24,6),None,dark,False,True),1:(bays(31,8),None,dark,False,True),0:(bays(24,6),None,dark,False,True)},units=3)
for y,Y in [(604,618),(618,631),(631,635)]:
    shop((94.9,y),(94.9,Y),8.75,'f3f3f0',bays(Y-y,3 if Y-y>5 else 1),8 if y==618 else None,'4a4d50',True,True)
    for j in (y+.18,Y-.18):
        B(94.62,j-.15,95,j+.15,0,8.71,white,'stucco')
        B(92.93,j-.075,93.08,j+.075,0,3.1,dark,'metal')
block(103.75,635,119,644.31,4.31,white,{3:(bays(9.3,3),None,dark)})
block(95,644.3,125.8,676.8,4.46,'f3f3f0',{3:(bays(32.5,8,2),None,dark),0:(bays(30.8,7),None,dark,False),1:(bays(32.5,8),None,dark,False)},units=7)
for y,Y in [(605,614),(617,632),(646,674)]:
    hedge(87.25,y,88.8,Y,.94)
    for j in range(y,Y,4):
        if j not in (621,625): plant('queen_palm',88,j,.99,j)
        plant('croton',86.6,j,.94)
for y in (636,641):
    for x in (93,97,101):
        plant('bench',x,y)
        plant('bougainvillea',x+1.35,y,.85)
row(126.7,646,10,0,2.95,5.3,0)
row(120,605,9,0,3,5.15,0)
plant('powerpole',74,611)
floor(74,607,89,609.3,.081)
floor(76,609.3,78,665,.07)
hedge(78.8,610,80.2,631,.78)
hedge(80,610,87,611.2,.72)
for j in range(610,643,3):
    plant('shrub',75.5,j,1.01,j)
    plant('grass_clump',75,j+.81,.87)
for j in range(648,674,3):
    plant('shrub',90,j,1.2,j)
for x,y in [(72.5,622.2),(71,628.5),(78,634),(80,613),(83,629)]:
    plant('oak',x,y,(.68,.68,.99),y)
plant('banana',81,617)
plant('banana',81.5,618,1.12)
plant('bougainvillea',82,611.6,1.44)
# Circle K forecourt. The mapped wash tunnel (649) is on a through lane.
floor(-15,626,17.2,644,.078)
block(-13,628,16,642.45,4.79,'edeae2',{0:(bays(29,8,4),None,dark,False),1:([(1,5,0),(6,8,1),(9,11,0)],None,dark,False)},units=4)
def circle(a,b,x,z,w,h):
    L,r,p,s=front(a,b)
    s(x-w/2,x+w/2,z-h/2,z+h/2,'da251d',.18,.33)
    label('CIRCLE',p(x-.77,z,.38),r,w-1.94,h*.48,white)
    u=p(x+w/2-.79,z,.36)
    n=r.cross(V((0,0,1)))
    rod(u,u+n*.045,h*.42,white,32)
    label('K',u+n*.062,r,h*.56,h*.61,'d22023')
for a,b in [((-13,642.45),(16,642.45)),((16,642.45),(16,628))]:
    L,r,p,s=front(a,b)
    s(0,L,3.03,4.56,red,.09,.17)
    s(0,L,3.03,3.19,'f99d24',.18,.04)
    circle(a,b,L*.5,3.91,4.65,1.72)
row(-12,644.2,8,3,0,-1.26,2.6)
row(17.4,627,6,0,2.95,5.35,0)
B(-7.45,654.8,20.7,669.7,4.07,4.97,'f2f2ee','paint','')
B(-7.52,654.73,20.77,669.77,4.24,4.71,'da251d')
B(-7.54,654.71,20.79,669.79,4.16,4.24,'ffa933')
B(-7.56,654.69,20.81,669.81,4.95,5.05,white)
circle((-7.52,669.78),(20.78,669.78),14,4.65,4.2,1.39)
circle((20.78,669.78),(20.78,654.72),7.5,4.65,4.2,1.39)
for x in (-5,5.45,16.85):
    for y in (658,666):
        B(x-.29,y-.29,x+.29,y+.29,0,4.11,'e5e1d6','stucco')
        floor(x-.85,y-2.62,x+.85,y+2.62,.118)
        for j in (-1,1):
            v=y+j*1.39
            B(x-.36,v-.63,x+.36,v+.63,.12,2.24,'dddcd4')
            B(x-.4,v-.69,x+.4,v+.69,.15,.8,red)
            B(x-.42,v-.73,x+.42,v+.73,2,2.28,red,'paint','')
            B(x-1.35,v-.2,x+1.35,v+.2,4.018,4.075,white,'light','')
            for l in (-1,1):
                u=x+l*.372
                B(u-.035,v-.54,u+.035,v+.54,.88,1.77,dark)
                B(u-.055,v-.29,u+.055,v+.29,1.23,1.62,'87a4a3')
                for f in range(3):
                    rod(P(u,v-.24+f*.24,1.01),P(u+l*.066,v-.24+f*.24,1.01),.073,'f9c84a')
                k.tube('metal',[P(u,v+.55,2),P(u+l*.29,v+.67,1.69),P(u+l*.31,v+.69,.45),P(u+l*.12,v+.59,.35),P(u,v+.53,1.08)],.027,'1e2020',6)
                rod(P(x+l*.55,y+j*2.38,.1),P(x+l*.55,y+j*2.38,.94),.079,'f6b323')
floor(-5.9,686,25,693.96,.036,'grass')
floor(-5.9,692,25,693.63,.071)
B(2.25,690.78,3.75,691.22,.2,2.2,red)
for j,t in enumerate(['Car','Wash']):label(t,P(3,691.25,1.56-j*.72),(1,0,0),1.29,.53,white)
# Walk follows the verge continuously around the bend
def path(a,b,w,h,c='ffffff',mat='concrete'):
    v=P(*b)-P(*a)
    n=v.normalized().cross(V((0,0,1)))*w/2
    u=P(*a,h)
    k.grid(mat,u+n,u+v+n,u+v-n,u-n,c,2)
    for j in range(1,int(v.length/1.75)):
        q=u+v*(1.75*j/v.length)
        line(q-n,q+n,.019,.006,'938c80')
path((46,597),(41,630),1.8,.068)
path((41,630),(30.5,674),1.8,.068)
path((30.5,674),(25,686),1.8,.068)
path((31,597),(31,650),2.4,.06,'bb7363')
floor(29,621,52.8,622.3,.075)
for y,Y in [(598,611),(613,620),(627,640),(643,654),(657,670)]:
    u=44-(y-611)*.24
    if y>611 and y<650: plant('croton',u-4.8,y,.88)
    if y>611:hedge(u-6.5,y,u-5.2,Y,.87)
for x,y,h in [(39.35,625,7.8),(37.15,637,6.5),(33.5,648,6)]:plant('oak',x,y,(.54,.54,h/9),y)
plant('royal_palm',43.5,621.2,.72)
plant('trashcan',36.9,635)
plant('hydrant',44.85,623.2)
plant('powerpole',45,619)
for x,y in [(44.2,638.6),(47.7,630),(51,617)]:plant('grass_clump',x,y,.86)
# Trackside on the angled island
r=V((.86,-.51,0)).normalized()
n=r.cross(V((0,0,1)))
def T(u,v,h=0):return P(51.8,747.6,h)+r*u+n*v
def xy(p):return p.x,600-p.y
corners=[T(-6,7),T(6,7),T(6,-7),T(-6,-7)]
for j,a in enumerate(corners):
    b=corners[(j+1)%4]
    shop(xy(a),xy(b),4.13,'f0dfc8',bays((a-b).length,4),7 if j==3 else None,'923d36',False)
    line(a+V((0,0,4.1)),b+V((0,0,4.1)),.24,.21,'ad493d')
    k.awning(a[:2],b[:2],3.04,.87,.43,'a74438')
k.face('flatroof',[a+V((0,0,3.82)) for a in corners],white)
# Narrow vertical blade rising from the red entry gable
line(T(-2,-.1,5.6),T(-2,-.1,9.35),.26,.28,'80534a')
for j in (-1,1):
    a=T(-4.88,j*.23,8.15)
    b=T(.82,j*.23,8.15)
    line(a,b,.39,2.45,'7f3029')
    line(a+V((0,0,1.22)),b+V((0,0,1.22)),.48,.15,'dbaf83')
    label('TRACKSIDE',T(-2,j*.46,8.58),r*j,4.86,.57,white)
    label('DONUTS',T(-2,j*.46,7.69),r*j,4.45,.76,'ffe3aa')
for j in range(2):
    a=T(-5,(-1)**j*3.1,4.16)
    b=T(.6,(-1)**j*3.1,4.16)
    c=T(.6,0,5.71)
    d=T(-5,0,5.71)
    k.face('metalroof',[a,b,c,d] if j==0 else [b,a,d,c],'b85949')
    line(a,b,.18,.22,white)
    line(a,d,.15,.15,white)
    for i in range(13):line(a.lerp(b,i/13),d.lerp(c,i/13),.037,.046,'cf6754')
k.face('stucco',[T(-5,-3.1,4.16),T(-5,3.1,4.16),T(-5,0,5.71)],sand)
plant('acunit',56,745,h=3.84)
for i in range(5):
    line(T(-5.5+i*2.75,7.3,.03),T(-5.5+i*2.75,11.6,.03),.1,.009,white)
    if i<4:
        plant('wheelstop',*xy(T(-4.125+i*2.75,8)),1,-.535,.024)
for j in range(6):plant('shrub',62,745+j*1.8,1.25,j)
plant('sabal_palm',63,750,.81)
plant('trashcan',42.25,749)
k.bake_ao(8)
# Blender 5.3's 12-bit shared exponent filter can snap 15 cm letters
# to two pixels of geometry at the far end of this 330 m strip.
from io_scene_gltf2.io.exp import meshopt
old_bits=meshopt.EXP_FILTER_BITS
try:
    meshopt.EXP_FILTER_BITS=17
    k.export(str(OUT))
finally:
    meshopt.EXP_FILTER_BITS=old_bits
if '--views' in sys.argv:
    names=sys.argv[sys.argv.index('--views')+1:]
    cameras=[(v['name'],v['gx'],600-v['gz'],v['eye']-.2,v['heading'],v['hfov']) for v in read(REF/'views.json') if v['name'] in names]
    k.preview(str(OUT),WORK,cameras)

