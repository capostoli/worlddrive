"""Old 41, north plazas. Blender -b --factory-startup -P build.py [-- view-name ...].
Construction coordinates use absolute east/north metres, translated once before export.
"""
import sys, json, math, random
from pathlib import Path
here=Path(__file__).resolve().parent
root=here.parents[3]
sys.dont_write_bytecode=True
sys.path.insert(0,str(here.parents[1]))
import kit as k
from mathutils import Vector as V
site=here.name
ref=root/'scripts/out/blender/ref34135'/site
work=root/'scripts/out/blender/work'/site
glb=root/'public/data/blender/bonita-springs'/f'{site}.glb'
read=lambda n: json.loads((ref/(n+'.json')).read_text(encoding='utf8'))
maps=[read('map0'),read('map1')]
survey=read('survey')
k.begin(34135)
W='f8f6ed'
ink='343637'
sand='dfd2b8'
steel='9fa39f'
green='008758'
red='ce2928'
U=random.uniform
# Lots divided at service drives, including the four pump islands.
lots=[
 (-22,1190,28,1212),(-18.7,1107.7,5.2,1174.6),(12.9,1107,28.5,1181),
 (-18,1093,29,1099),(-16,1056,30,1081),
 (43.4,1180,59.9,1210),(65.9,1175,115,1200.7),
 (44.3,1120,112,1174),(45,1095.6,112,1120),
 (45.6,1067.4,70,1090),(70,1066.6,78,1087.9),(78,1067.1,97,1084.7),
 (-25,989,31.6,1023.45),(-25,987,0,989),
 (-23,922.5,28.1,978),(-23,917,25.3,922.5),(-23,908,20,917),(20,911.8,22.5,917),(22.5,915,24.5,917),
 (47.3,991,60.4,1025),(66.3,996,111,1015.15),
 (47.9,925,59,984),(51,917,59,925),
 (65.5,968,85,976.6),(65.9,954.6,85.7,962.5),(66.1,944.2,86.1,948.8),(68.5,928.5,86.8,938.5),
 (92.8,928.1,124.8,989),(60.5,909.6,125,922.5),
 (-26,841,27,877.7), (27,841,31.3,867),(31.3,841,34.1,854),
 (48.7,841,69,866),(51.6,866,70.3,878),(55.7,878,71,881),
 (77.8,835.2,112,883.5)]
def inside(x,y):
    return any(a<x<c and b<y<d for a,b,c,d in lots)
at=[40,.2,-1020]
(here/'site.json').write_text(json.dumps(dict(id=site,at=at,boxes=[[a,-d,c,-b] for a,b,c,d in lots]),indent=1)+'\n')
def block(x,y,X,Y,z,h,c,m='paint',skip=''):
    k.box(m,(x,y,z),(X,Y,h),c,step=60,skip=skip)
def patch(x,y,X,Y,h,c,m='paint'):
    k.face(m,[(x,y,h),(X,y,h),(X,Y,h),(x,Y,h)],c)
def plant(n,x,y,s=1,r=0,z=.04):
    k.inst(n,x,y,r,s,z)
def curb(x,y,X,Y,h=.102,c='e1ded3',m='concrete'):
    block(x,y,X,Y,-.025,h,c,m,'b')
def hedge(x,y,X,Y,h=.85):
    n=math.ceil(max(X-x,Y-y)/2)
    for j in range(n):
        t=(j+.5)/n
        if X-x>Y-y: plant('hedge',x+t*(X-x),(y+Y)/2,((X-x)/n+.37,Y-y,h*U(.94,1.06)))
        else: plant('hedge',(x+X)/2,y+t*(Y-y),(X-x,(Y-y)/n+.37,h*U(.94,1.06)))
def garden(x,y,X,Y,h=0):
    curb(x,y,X,Y,.06,'b9927c','mulch')
    if h: hedge(x,y,X,Y,h)
    else:
        n=int(max(X-x,Y-y)*1.15)
        for i in range(n):
            plant(random.choice(['shrub','croton','grass_clump']),U(x+.32,X-.32),U(y+.32,Y-.32),U(.65,1.25),U(0,6))
def bays(x,y,n,d=1,vertical=True,w=2.85,ada=-1):
    # First stripe at the kerb, d points towards aisle
    def p(a,b,z=.024): return (x+d*b,y+a,z) if vertical else (x+a,y+d*b,z)
    for i in range(n+1):
        a=w*i
        k.beam('paint',p(a,0),p(a,5.25),.102,.006,'468ec7' if i in (ada,ada+1) and ada>=0 else 'f4f0df')
        if i<n: plant('wheelstop',*p(a+w/2,.65)[:2],1,math.pi/2 if vertical else 0,.016)
        if i==ada:
            for j in range(7):
                k.beam('paint',p(a+.15,j*.63),p(a+w-.15,j*.63+1.25),.085,.005,'5094ce')
for a,b,c,d in lots:
    patch(a,b,c,d,0,'dddcd7','asphalt')
# Pedestrian ribbons and landscaped verges
for a,b,c,d in [(26,1107,28,1181),(26,1056,28,1081),(44,1180,46,1210),(45,1120,47,1174),(45.2,1096,47,1120),(46,1068,48,1090),(28.6,989,30.6,1024),(25,923,27,978),(50,925,52,984),(51,841,53,866),(29,841,31,867),(76,910,122,912)]:
    if not inside((a+c)/2,(b+d)/2):continue
    curb(a,b,c,d,.068)
    if c-a<3:
        for j in range(b+2,d,2): patch(a,j,c,j+.025,.072,'928d80')
for a,b,c,d in [(20,1107,26,1181),(21,1063,26,1076),(47,1130,53,1157),(47,1096,57,1119),(46,1181,54,1210),(8,1005,28,1007),(21,1007,28,1023),(22,990,28,1005),(21,926,25,976),(48,927,50,980),(52,929,58,977),(48.7,841,51,866),(53,841,58,866),(24,856,29,866),(61,910,124,921),(97,863,111,881)]:
    patch(a,b,c,d,.013,'ededcf','grass')
for args in [(13,1109,7),(13,1130,9),(13,1159,7),(-14,1110,21,-1),(58,1134.8,10,-1,False,2.85,0),(72,1163,6,1,False),(59,1071,6,-1,True,2.9,1),(58,1097,7,-1),(70,1002,11,-1,False,3,6),(69,1015,12,-1,False),(98,945,4,-1),(81,838,6,-1),(9,990,5),(16.5,845,7),(12,949,8), (3,949,8,-1),(-6,913,8,-1),(20.8,1062,4),(70,1200.6,12,-1,False)]:
    bays(*args)
for a,b,c,d in [(52.4,1135,87,1136.8),(51.7,1140,53.7,1161),(67,1177,69.4,1195),(57.7,1071,60,1090),(58.5,1096,60.7,1119),(66.5,1002,105,1004),(7.4,989,9,1004),(14.3,845,16.4,866),(97.1,942,100,961),(80.6,836,83,858),(11,909,13,939),(4.4,1124,6,1158)]:
    curb(a,b,c,d)
for args in [(47,1181,49,1190,1),(47,1191,49,1209,1),(48,1168,55,1169,.8),(48,1158,51,1159,.65),(51,1150,52.6,1159,.62),(49,1130,54,1134),(88,1131,92,1136),(50,1096,52,1117,.74),(22,1110,23.4,1179,.9),(23,999,24.6,1005,.98),(22,1003,27,1005,.85),(8,989,9,990),(52,933,53.5,976,.9),(48,940,49.7,963),(48.75,841,49.73,865,.46),(55,842,56.6,865,.8),(24,843,26,848),(60.6,913,63,921),(47.6,994,49,1016,.76),(21,928,22,950,.7)]:
    garden(*args)
for data in maps:
    for x,g,h in data['trees_x_z_height_negativeIsPalm']:
        y=-g
        if not inside(x,y) or abs(h)>17 or (51<x<53 and y==1147.2): continue
        if 28<x<32 and 843<y<866:
            x=28
            h=-8.6
        if 49<x<51 and 841<y<865:
            x+=.32
            h*=1.06
        if x==57.2 and y==1194.8:y+=1.65
        if h<0:
            plant('royal_palm' if h<-9 else 'sabal_palm',x,y,-h/(11 if h<-9 else 7),U(0,6))
        else: plant('oak',x,y,h/9,U(0,6))
for x,y,h in [(25,850,6),(20,861,5),(24,918,6),(21,930,6),(19,916,4.9),(51.7,1148.5,3.7),(26,1008,7)]:
    plant('queen_palm',x,y,h/8,U(0,6))
plant('oak',49.3,952.8,(.345,.345,.61),1)
for y in [949.6,950.6,951.4,953.8,955]:
    plant('shrub',49.1,y,U(.66,.91),U(0,6))
for y in range(842,865):
    plant('grass_clump',50.5,y,U(.59,1.02),U(0,6))
    plant('croton',54.1,y,U(.36,.66),U(0,6))
for y in [839,850,860,867]:plant('oak',108,y,U(.91,1.25),U(0,6))
plant('powerpole',22,920)
garden(19.2,916.4,22,919)
garden(14,908.6,19.8,910.6,.72)
patch(14,910.7,19.9,912.5,.016,'d3b0a1','brick')
plant('powerpole',24,1150)
plant('hydrant',47.8,1132)

# Map polygons run anticlockwise in east/north space.
foot={}
for data in maps:
    for b in data['buildings']:
        p=b['p']
        foot[b['i']]=list(zip(p[::2],[-v for v in p[1::2]]))
for points in foot.values():
    if sum(x*points[(j+1)%len(points)][1]-y*points[(j+1)%len(points)][0] for j,(x,y) in enumerate(points))<0:
        points[1:]=points[:0:-1]
class Front:
    def __init__(self,a,b):
        self.a=V((*a,0))
        d=V((*b,0))-self.a
        self.L=d.length
        self.u=d.normalized()
        self.v=V((self.u.y,-self.u.x,0))
        self.a2,self.b2=a,b
    def p(self,x,z,t=0):
        return self.a+self.u*x+self.v*t+V((0,0,z))
    def band(self,a,b,z,Z,c,t=.04,d=.08,m='paint'):
        k.beam(m,self.p(a,(z+Z)/2,t-d/2),self.p(b,(z+Z)/2,t-d/2),d,Z-z,c)
    def text(self,s,x,z,w,h,c,font='arialbd',t=.15,depth=.048):
        k.sign_text(s,'C:/Windows/Fonts/'+font+'.ttf',h,depth,c,self.p(x,z,t),self.u,width=w)
    def sign(self,j,z,t=.14,scale=1):
        a=survey['shops'][j]
        x=(V((a['game'][0],-a['game'][1],0))-self.a).dot(self.u)
        w,h=a['w']*scale,a['h']*scale
        look=a.get('look',dict(text='7-ELEVEN',fg=green,bg=W,font='black'))
        if 'bg' in look:
            self.band(x-w/2,x+w/2,z-h/2,z+h/2,look['bg'],t,.14)
            h*=.73
            w*=.92
        lines=look['text'].splitlines()
        for i,line in enumerate(lines):
            self.text(line,x,z+(.5*(len(lines)-1)-i)*h*.58,w*(.64 if i else 1),h/(1 if len(lines)==1 else 2.25),look['fg'],dict(black='ariblk',serif='georgiab',round='arialbd',slab='georgiab').get(look['font'],'arialbd'),t+.04)
        if j==1:
            for r,c,o in [(.56,'e8582c',0),(.29,'f6e3c8',.04)]:
                k.cylinder('paint',self.p(x-w/2-.7,z,t+o),self.p(x-w/2-.7,z,t+o+.04),r,c,24)
    def light(self,x,z):
        self.band(x-.15,x+.15,z-.16,z+.13,ink,.22,.22)
        self.band(x-.125,x+.125,z-.12,z+.02,'fff3ce',.23,.025,'light')
    def canopy(self,z,d,c,n):
        self.band(-.12,self.L+.12,z,z+.23,W,d,d+.15)
        self.band(-.14,self.L+.14,z-.12,z+.42,c,d+.06,.2)
        for i in range(n):
            x=.28+(self.L-.56)*i/(n-1)
            self.band(x-.105,x+.105,.06,z,W,d-.1,.23)
            self.band(x-.18,x+.18,.06,.51,c,d-.04,.36)
    def slope(self,z,h,d,c,m='metalroof'):
        a,b=-.14,self.L+.14
        k.face(m,[self.p(a,z,d),self.p(b,z,d),self.p(b,z+h),self.p(a,z+h)],c)
        for x in (a,b):
            k.face(m,[self.p(x,z),self.p(x,z+h),self.p(x,z,d)][::1 if x==a else -1],c)
        for i in range(math.ceil(b/.46)):
            x=i*.46
            k.beam(m,self.p(x,z,d),self.p(x,z+h),.028,.038,c)
        self.band(a,b,z-.15,z,c,d+.04,.15)
        self.band(a,b,z-.07,z-.02,sand,d,d)
    def shop(self,openings,h,c,trim):
        cuts=[]
        for a,b,lo,hi,*kind in openings:
            typ=kind[0] if kind else 'shopglass'
            cuts.append((a,b,lo,hi,typ,trim))
            if typ=='garage':
                for j in range(4):
                    x=a+.24+(b-a-.48)*j/4
                    self.band(x,x+(b-a-.48)/4-.07,1.76,2.15,ink,-.095,.024)
            elif lo<.15 and typ=='shopglass':
                for x in [(a+b)/2-.12,(a+b)/2+.12]:
                    k.cylinder('metal',self.p(x,.89,.025),self.p(x,1.33,.025),.022,'ded9c7',7)
                    for z in [.9,1.32]: k.beam('metal',self.p(x,z,-.1),self.p(x,z,.025),.028,.028,trim)
                self.band(a,b,.12,.26,trim,-.074,.032)
                self.band(a,b,2.16,2.23,trim,-.054,.035)
            elif typ=='shopglass':
                for j in range(1,int((b-a)/1.32)):
                    x=a+(b-a)*j/int((b-a)/1.32)
                    self.band(x-.023,x+.023,lo,hi,trim,-.06,.06)
        k.wall(self.a2,self.b2,0,h,'stucco',c,cuts)
def edge(i,j):
    p=foot[i]
    return Front(p[j],p[(j+1)%len(p)])
def shell(i,h,c,trim,windows,frame=ink,roof=True,rise=0):
    p=foot[i]
    for j in range(len(p)):
        f=edge(i,j)
        f.shop(windows.get(j,[]),h,c,frame)
        if roof:
            f.band(-.07,f.L+.07,h-.11,h+.03,trim,.105,.27,'metal')
            f.band(0,f.L,h-.42,h-.1,c,-.01,.14,'stucco')
        if f.L>9 and j not in windows:
            f.band(.62,.73,0,h-.09,trim,.14,.14,'metal')
            f.light(f.L*.68,2.9)
            f.band(1.1,1.45,1.23,1.75,steel,.17,.17,'metal')
            f.band(1.25,1.3,.05,1.24,steel,.08,.06,'metal')
            if f.L>13:
                f.band(2,3.1,.06,2.3,trim,.06,.065)
                f.band(2.08,3.02,.09,2.22,steel,.1,.06)
                f.band(2.82,3,1,1.06,ink,.18,.1)
    if roof:
        x0=min(x for x,y in p)
        k.face('flatroof',[(x,y,h-.25+rise*(x-x0)) for x,y in p],'dedad2')
    return edge(i,next(iter(windows)))
def units(x,y,n,h,dx=0,dy=4):
    for i in range(n):
        a,b=x+i*dx,y+i*dy
        block(a-.8,b-.6,a+.8,b+.6,h-.22,h+.09,steel,'metal')
        plant('acunit',a,b,1.15,0,h+.09)
def win(a,b,z=.6,t=2.65):return (a,b,z,t)
def door(a,w=1.85,t=2.65):return (a,a+w,.105,t)
# Dollar Tree: chamfered entrance, two blind louvres, stepped parapet and tiled eyebrow.
f=shell(2004,6.65,'f6ce8f','efe9da',{2:[win(8.1,15.35,.22,3.36),door(15.46,2.3,3.36),win(17.88,20.9,.22,3.36)],3:[win(.05,4.7,.22,3.36)],4:[win(.12,5.7,.22,3.36),door(5.8,2.2,3.36),win(8.2,11,.22,3.36)]},W,True,-.047)
for j in [2,3,4]:
    g=edge(2004,j)
    x=6.4 if j==2 else 0
    X=12.4 if j==4 else g.L
    g.band(x,X,6.3,7.23,'f6ce8f',.032,.28,'stucco')
    g.band(x-.04,X+.04,6.85,7.36,W,.123,.41)
    g.band(x-.08,X+.08,7.35,7.44,'a1937f',.17,.5)
    g.band(x,X,3.38,3.54,'a18c6d',.14,.23)
    if j==2:Front(g.p(15.4,0).xy,g.b2).slope(3.52,.68,1.02,'d7aa75','tileroof')
    if j!=2:g.slope(3.52,.68,1.02,'d7aa75','tileroof') if j==3 else Front(g.a2,g.p(11.6,0).xy).slope(3.52,.68,1.02,'d7aa75','tileroof')
f.sign(0,5.48,.16,.64)
f.band(0,8,.04,1.91,'8a7862',.06,.13,'stucco')
f.band(0,8,1.9,2.04,'eadac1',.1,.17)
for x in [2.15,5.7]:
    f.band(x-.87,x+.87,1.46,4.14,'765c48',.12,.14)
    for j in range(12):f.band(x-.8+j*.14,x-.766+j*.14,1.5,4.1,'947961',.158,.06)
f.light(3.9,4.99)
for a,b in [(8.2,11.62),(11.8,15.25)]:
    f.band(a,b,.39,3.23,'137649',-.045,.041)
    x=(a+b)/2
    k.cylinder('paint',f.p(x,1.97,-.042),f.p(x,1.97,-.034),.38,'cfe39d',28)
    f.text('1',x,1.98,.28,.59,'17744a','ariblk',-.022,0)
    for j in range(4):
        f.band(a+.19+j*.69,a+.24+j*.69,.43,3.21,'438f53',-.039,.004)
garden(50.75,1145.2,51.65,1153.1)
for y in (1146.2,1149.3,1151.2):
    plant('banana',51.05,y,U(.53,.87),U(0,6))
k.prism('concrete',[(51.7,1139.99),(56.8,1135.07),(57.6,1136.79),(53.58,1140.51)],.005,.105,'e1ded3')
for j in [0,1,4]:
    g=edge(2004,j)
    k.face('stucco',[g.p(0,4.74,-.1),g.p(g.L,4.74,-.1),g.p(g.L,6.53,-.1),g.p(0,6.53,-.1)][::-1],'e2be84')
for j in [3,4]:
    g=edge(2004,j)
    for z in [.45,1.04]:
        g.band(0,min(10,g.L),z,z+.05,W,1.39,.05,'metal')
    for n in range(1,math.ceil(min(10,g.L))):g.band(n-.024,n+.024,.08,1.08,W,1.39,.05,'metal')
# Little Caesars and Susy Fashion
f=shell(2108,4.95,'f4f2ec','8fa693',{2:[door(.5),win(2.6,8.5,.28),win(9.5,14.4,.32),door(14.6),win(16.6,17.72,.32)]})
f.band(0,f.L,2.76,2.94,'8fa693',.21,.24)
f.sign(1,3.88,.14,.84)
f.sign(2,3.82,.12,.91)
for x in [3.6,6.8,10.7,13.2]:
    f.band(x-.73,x+.73,.58,1.66,'eab867' if x<9 else 'bdc876',-.07,.04)
    f.band(x-.68,x+.68,.66,.8,W,-.04,.04)
units(77,1184,2,4.63,0,5)
# Church and next-door strip
f=shell(1819,3.51,'f0deb4','7e9a5a',{4:[win(.9,4.4),door(7),win(10,13),door(14.1),win(16.2,18.5)]},'816950')
f.canopy(2.93,1.67,'869c57',5)
f.band(0,f.L,3.16,4.4,'b5c88b',1.73,.28,'stucco')
f.band(-.1,f.L+.1,4.35,4.48,W,1.81,.44)
f.sign(3,3.78,1.79,.89)
for x in [2.5,11.6,17.3]:
    f.band(x-1.12,x+1.12,.71,2.5,'91b9cb',-.103,.012)
f.band(7.12,8.78,.38,2.19,'954c49',-.103,.012)
garden(59,1067.6,65,1069.3)
plant('oak',62,1068.5,.72,.42)
f=shell(1884,4.8,'ddd3ba','c9af8e',{2:[win(.6,5),door(5.2),win(7.4,11.9),win(12.7,17),door(17.3),win(19.4,23.7)]})
f.slope(3.17,1.81,1.28,'c9af8e','tileroof')
for x in [.3,6.95,12.35,19.3,24.1]:f.band(x-.12,x+.12,.1,3.14,sand,1.26,.25)
shell(1810,2.98,'e3dcc6',W,{2:[win(2,5),door(8),win(12,15)]},roof=False)
# North-south ridge
for x,X,z,Z in [(84,90,2.92,4.56),(90,96,4.56,2.92)]:
    k.face('metalroof',[(x,1064.8,z),(X,1064.8,Z),(X,1085.5,Z),(x,1085.5,z)],'cfbf99')
for y in [1064.8,1085.5]:
    k.face('stucco',[(84,y,2.91),(96,y,2.91),(90,y,4.56)][::1 if y<1070 else -1],sand)


# Curved black pedestrian lamp at the south end of Dollar Tree
def lamp(x,y,h):
    k.cylinder('metal',(x,y,.08),(x,y,h),.068,ink,10)
    k.cylinder('metal',(x,y,.08),(x,y,.67),.145,ink,10)
    path=[(x,y+.44-.44*math.cos(i*math.pi/10),h+.48*math.sin(i*math.pi/10)) for i in range(11)]
    k.tube('metal',path,.036,ink,7)
    k.tube('metal',[(x,y+.88,h+.02),(x,y+.88,h-.13),(x,y+.88,h-.19)],[.06,.24,.25],ink,12,True)
    k.cylinder('paint',(x,y+.88,h-.28),(x,y+.88,h-.18),.16,'fff2ce')
for x,y in [(48.1,1137.6),(48.8,1190),(53.4,855),(52.8,961),(27.6,863)]:
    lamp(x,y,4.41)
# West office, small plaza and north end buildings
def repeat(n,w):
    return [o for i in range(n) for o in (win(i*w+.42,i*w+w-2.56,.73,2.83),door(i*w+w-2.31,1.68,2.83))]
shell(1971,5.68,'d9c39b','2f6b62',{1:repeat(2,8.4),3:repeat(4,8.65),5:repeat(2,8.35)},'25504d')
for j in [1,3,5]:
    g=edge(1971,j)
    g.slope(3.47,1.66,1.59,'5f8278')
    g.band(0,g.L,5.4,5.61,'2f6b62',.13,.24)
    for i in range(2 if j!=3 else 4):g.light(.26+i*8.4,3.1)
units(-4,1112,8,5.43,0,8)
f=shell(1780,4.13,'f0ede4','3e6aa8',{0:[win(.62,4.22),door(4.55),win(7,10.9),door(11.4)],1:repeat(3,7.9)},'38516d')
f.band(0,f.L,3.35,4.26,'3e6aa8',.12,.25)
units(7,1065,2,3.92)
shell(2157,4.52,'e5ddc9',W,{1:repeat(1,11.35),0:repeat(2,7.5)})
for i in [2142,2151]:
    shell(i,2.82,'d8c5a6',W,{0:[win(1,3),door(4,1.1)]},roof=False)
    x,y=zip(*foot[i])
    k.hip(min(x),max(x),min(y),max(y),2.91,.83,'tileroof','ac9481',.2)
# Jordan and neighbouring lots
f=shell(1584,4.42,'e9bc5c','b5493a',{1:[win(1.15,5.45,.79,2.87),door(5.73,1.4,2.87),door(8.7,1.34,2.87),win(10.3,14.3,.79,2.87)]})
f.slope(3.86,1.38,.98,'b0483a')
f.band(.4,15.5,2.92,3.89,'edd59e',.21,.3)
f.sign(4,3.33,.25,.79)
for x in [.6,7.9,15.2]:
    f.band(x-.19,x+.19,.09,2.91,'d19758',.68,.65,'stucco')
    f.light(x,2.92)
for a,X in [(0,5.5),(10.2,15.85)]:
    f.band(a,X,.08,.73,'9b5747',.11,.25,'brick')
    f.band(a,X,.72,.81,W,.19,.29)
edge(1584,0).slope(3.8,1.25,.84,'af4739')
f=shell(1632,5.83,'d9906a','a8432f',{1:[win(.68,3.1),door(4.3),win(7.4,10.8)],0:repeat(3,7.82)})
f.slope(3.24,1.64,1.27,'a8432f','tileroof')
edge(1632,0).slope(3.24,1.64,1.27,'a8432f','tileroof')
f=shell(1628,4.38,'e6cfa6','c8454a',{0:repeat(5,5.8),2:repeat(1,8.9),7:[win(.68,3),door(3.6)]},roof=False)
k.hip(66.15,100,1003.9,1010.9,4.46,1.42,'tileroof','d9a77c',.46)
k.hip(95.5,104.7,1001.65,1012.3,4.48,1.84,'tileroof','d9a77c',.48)
for j,n in [(0,5),(2,1),(7,1)]:
    g=edge(1628,j)
    for i in range(n):
        k.awning(g.p(i*g.L/n+.27,0).xy,g.p((i+1)*g.L/n-.27,0).xy,3.58,1.12,.55,'c8454a')
# Auto centre: lidar steps down to the south office at northing 922
p=foot[1379]
foot[1379]=[p[0],p[1],(11.08,922),(-4.62,922),p[4],p[5]]
foot['shop']=[(-4.62,922),(11.08,922),p[2],p[3]]
f=shell(1379,4.19,'f1f2f2','3a56a0',{1:[win(.84,3.42),door(4.67),win(8,11.9)],0:[win(2,5.8)]})
f.canopy(3.22,1.41,'436293',4)
g=shell('shop',6.25,'f1f2f2','3a56a0',{1:[(.91,6.6,.05,4.11,'garage'),(8.38,13.88,.05,4.11,'garage'),(14.67,15.98,.07,2.5,'door')]},'485366')
g.band(0,17,4.49,4.67,'3a56a0',.15,.22)
g.text('BONITA AUTO CENTER',8.55,5.37,14.46,.92,'27408f','ariblk',.22)
g.band(.98,16,4.78,5.98,'8e9dc4',.16,.24)
for x in [.35,7.49,14.28]:
    g.light(x,4.28)
    k.cylinder('metal',g.p(x,0,.74),g.p(x,.96,.74),.091,'e1ab40',8)
shell(1459,2.7,'e2d6c6',steel,{1:[(1,6.6,.1,2.43,'garage')]})
# La CabaÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â±a and stepped neighbour
f=shell(1212,4.69,'cfcba2','8a6f58',{1:[win(.82,3.94),win(5.44,8.27),door(9.34,2.01),win(12.3,14.41)],3:[win(.83,4.6,.81,2.48)]},'53483d')
f.band(.02,14.78,.11,.57,'8a6f58',.09,.12,'brick')
f.band(4.6,13.6,4.39,5.22,'cfcba2',.12,.4,'stucco')
f.band(4.55,13.65,5.16,5.3,'8a6f58',.21,.53)
f.sign(8,3.72,.14,.91)
garden(24.7,857,26.5,863,.71)
plant('sabal_palm',18.2,857.6,.68,1.6)
plant('oak',12,843,.85,.6)
for x in [.48,4.71,11.92,14.65]:f.light(x,2.99)
edge(1212,3).slope(3,1.06,1.14,'90775d','tileroof')
f=shell(1245,4.94,'a8483c','3fa7a5',{0:repeat(3,6.75),1:repeat(3,7.8)})
f.slope(3.14,2.62,2.53,'3fa7a5')
edge(1245,1).slope(3.14,2.62,2.53,'3fa7a5')
# Fuel shops
f=shell(1473,5.02,'ede6d6','d9622b',{4:[win(.14,3.84,.33,3.21),door(4.03,2.36,3.21),win(6.6,10.38,.33,3.21)],2:[win(.42,3.52)],6:[win(.26,3.1)]})
def stripes(g,z,d=.16):
    for j,c in enumerate(['e2231a','008e5a','f58220']):
        g.band(0,g.L,z+.206*j,z+.196+.206*j,c,d,.05)
for j in [2,4,6]:stripes(edge(1473,j),3.51)
f.band(0,f.L,4.72,6.86,sand,.22,.62,'stucco')
f.sign(6,5.99,.31)
units(108,945,3,4.79)
f=shell(1200,3.98,'ece7dc',W,{2:[win(.9,5.54,.56),win(5.81,9.74,.56),door(10.1,2.18),win(12.6,17.45,.56),win(17.7,21.3,.56)]},roof=False)
k.hip(82.47,98.91,835.8,858,4.04,2.72,'tileroof','b08a6a',.67)
f.canopy(2.96,1.82,W,4)
f.band(6.72,16,3.11,4.51,W,1.9,.51)
f.sign(7,3.84,1.96)
for x in [.4,21.8]:f.band(x-.28,x+.28,0,3.91,'a14b39',.34,.53,'brick')
def pump(x,y,seven):
    accent=green if seven else red
    curb(x-1.01,y-2.06,x+1.01,y+2.06,.116)
    block(x-.32,y-.32,x+.32,y+.32,.1,5.73 if seven else 4.68,W)
    block(x-.36,y-.36,x+.36,y+.36,.1,.77,steel)
    for s in [-1,1]:
        a=y+s*1.18
        block(x-.41,a-.55,x+.41,a+.55,.12,1.04,accent)
        block(x-.4,a-.53,x+.4,a+.53,1.04,1.95,ink)
        block(x-.44,a-.59,x+.44,a+.59,1.95,2.18,W)
        block(x-.42,a-.55,x+.42,a+.55,2.18,2.29,accent)
        for t in [-1,1]:
            X=x+t*.41
            block(X-.02,a-.29,X+.02,a+.29,1.37,1.79,'9ab4bc')
            for i,c in enumerate(['e9ae38',green,red]):
                b=a-.27+i*.19
                block(X-.026,b,X+.026,b+.14,1.13,1.25,c)
            k.tube('metal',[(x,a+s*.51,2.03),(x+t*.34,a+s*.78,1.68),(X,a+s*.72,.56),(X,a+s*.57,.43),(X,a+s*.45,.64),(X,a+s*.44,1.53)],.029,ink,6)
            k.cylinder('metal',(x+t*.73,a+s*.6,.11),(x+t*.73,a+s*.6,.91),.072,'e7b13c',8)
def station(x,y,w,d,h,rows,seven):
    a,b=x-d/2,y-w/2
    X,Y=x+d/2,y+w/2
    block(a,b,X,Y,h-.76,h,W)
    block(a+.19,b+.19,X-.19,Y-.19,h,h+.06,'bcbdb6','flatroof')
    for A,B in [((a,Y),(a,b)),((a,b),(X,b)),((X,Y),(a,Y))]:
        g=Front(A,B)
        if seven:stripes(g,h-.69,.035)
        else:g.band(0,g.L,h-.21,h-.09,red,.034,.04)
        g.band(0,g.L,h-.04,h+.08,steel,.045,.17)
    for yy in rows:
        pump(x,yy,seven)
        for t in [-1,1]:
            xx=x+t*d*.29
            block(xx-.37,yy-.34,xx+.37,yy+.34,h-.85,h-.75,'fffce3','light')
            block(xx-.42,yy-.4,xx+.42,yy+.4,h-.82,h-.75,steel)
        plant('trashcan',x+1.36,yy)
station(76.5,954,37.3,11.8,6.36,[936.65,946.4,958.2,970.2],True)
block(82.3,948.3,99,955.2,5.6,6.35,W)
stripes(Front((82.3,948.3),(99,948.3)),5.64)
stripes(Front((99,955.2),(82.3,955.2)),5.64)
station(65.8,853.2,24.6,8.03,5.23,[845.2,853.2,861.2],False)
# Pale scored concrete around the dispensers, with service lanes left open.
for a,b,c,d in lots:
    if (65<a<93 and 928<=b<979) or (a==48.7 and b==841):
        a=max(a,57)
        patch(a,b,c,d,.012,'d9d5ce','concrete')
        for i in range(math.floor(a+4),int(c),4):patch(i,b,i+.021,d,.016,'968e81')
        for j in range(math.floor(b+4),int(d),4):patch(a,j,c,j+.021,.016,'968e81')
for data in k.S.values():
    data.p[:]=[(x-at[0],y+at[2],z) for x,y,z in data.p]
for o in k.bpy.context.scene.objects:
    o.location+=V((-at[0],at[2],0))
k.bake_ao(8)
# Blender's default exponential filter collapses glyphs this far from origin.
# Keep kit batches, use the project's Meshoptimizer with finer positions.
import subprocess
work.mkdir(parents=True,exist_ok=True)
glb.parent.mkdir(parents=True,exist_ok=True)
k._flush()
raw=work/'raw.glb'
k.bpy.ops.export_scene.gltf(filepath=str(raw),export_format='GLB',export_yup=True,export_vertex_color='ACTIVE')
packer=r"""
import fs from 'node:fs'
import {MeshoptEncoder as E} from 'meshoptimizer'
await E.ready
const [src,dst]=process.argv.slice(1), input=fs.readFileSync(src)
const end=20+input.readUInt32LE(12), g=JSON.parse(input.subarray(20,end))
const ext='EXT_meshopt_compression', parts=[]
let size=0,offset=0
const align=n=>Math.ceil(n/4)*4
const usage={}
for(const m of g.meshes) for(const p of m.primitives)
  for(const [name,id] of Object.entries({...p.attributes,indices:p.indices}))usage[g.accessors[id].bufferView]=name
for(const [i,v] of g.bufferViews.entries()){
  const a=g.accessors.find(x=>x.bufferView===i),name=usage[i], count=a.count
  let data=new Uint8Array(input.buffer,input.byteOffset+end+8+(v.byteOffset||0),v.byteLength)
  let stride=data.length/count,mode=name==='indices'?'TRIANGLES':'ATTRIBUTES',filter=undefined
  if(name==='COLOR_0' && a.componentType===5123){
    data=Uint8Array.from(new Uint16Array(data.buffer,data.byteOffset,count*4),v=>Math.round(v/257))
    stride=4
    a.componentType=5121
  }else if(a.componentType===5126){
    const bits=name==='POSITION'?20:name==='NORMAL'?12:18
    data=E.encodeFilterExp(new Float32Array(data.buffer,data.byteOffset,data.length/4),count,stride,bits,'SharedComponent')
    filter='EXPONENTIAL'
  }
  const packed=E.encodeGltfBuffer(data,count,stride,mode)
  v.buffer=1
  v.byteOffset=offset
  v.byteLength=data.length
  v.extensions={[ext]:{buffer:0,byteOffset:size,byteLength:packed.length,byteStride:stride,count,mode,filter}}
  offset+=align(data.length)
  size+=align(packed.length)
  parts.push(packed,Buffer.alloc(align(packed.length)-packed.length))
}
g.buffers=[{byteLength:size},{byteLength:offset,extensions:{[ext]:{fallback:true}}}]
g.extensionsUsed=[ext]
g.extensionsRequired=[ext]
const json=Buffer.from(JSON.stringify(g)), n=align(json.length)
fs.writeFileSync(dst,Buffer.concat([Buffer.from(new Uint32Array([0x46546c67,2,28+n+size,n,0x4e4f534a]).buffer),json,Buffer.alloc(n-json.length,32),Buffer.from(new Uint32Array([size,0x004e4942]).buffer),...parts]))
"""
subprocess.run(['node','--input-type=module','-e',packer,str(raw),str(glb)],cwd=root,check=True)
if '--' in sys.argv:
    names=sys.argv[sys.argv.index('--')+1:]
    k.preview(str(glb),work,[(c['name'],c['gx']-at[0],at[2]-c['gz'],c['eye']-.2,c['heading'],c['hfov']) for c in read('views') if c['name'] in names])


