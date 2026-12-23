"""Old 41, Bonita Springs. Blender --python build.py [-- view-name ...]."""
import sys,json,math,random
from pathlib import Path
sys.dont_write_bytecode=True
here=Path(__file__).resolve().parent
root=here.parents[3]
sys.path.insert(0,str(here.parents[1]))
import kit as k
import bpy
ref=root/'scripts/out/blender/ref34135/old41-mid'
work=root/'scripts/out/blender/work/old41-mid'
glb=root/'public/data/blender/bonita-springs/old41-mid.glb'
read=lambda name:json.loads((ref/(name+'.json')).read_text())
shops=read('survey')['shops']
k.begin(4135)
# Draft in east/north metres. Rebase once, before AO.
boxes=[(0,832,37.55,842),(0,813,38.85,832),(-7,786,38.8,813),(-7,743.5,39.3,786),
       (10,698,29,716),(49.6,768,81,793),(50,733,98,768),(50.6,699.5,96,733)]
site=dict(id='old41-mid',at=[44,.2,-770],boxes=[[x,-Y,X,-y] for x,y,X,Y in boxes])
(here/'site.json').write_text(json.dumps(site,indent=2)+'\n')
white='faf7eb'; ink='25272a'; steel='919598'; cream='ffdf98'; gold='f6b837'; red='aa2333'
def B(x,y,z,X,Y,Z,c,m='paint',step=50):
    k.box(m,(x,y,z),(X,Y,Z),c,step)
def strip(x,y,X,Y,z,c,m='paint',step=50):
    k.grid(m,(x,y,z),(X,y,z),(X,Y,z),(x,Y,z),c,step)
def post(x,y,z,h,r,c=ink):
    k.cylinder('metal',(x,y,z),(x,y,h),r,c,8)
def line(a,b,w,c,m='metal'):
    k.beam(m,a,b,w,w,c)
def plant(n,x,y,s=1):
    k.inst(n,x,y,random.random()*6.28,s,.058)
def slab(x,y,X,Y,z,c='dad9d4'):
    B(x,y,-.025,X,Y,z,c,'concrete',3)
def shell(x,y,X,Y,h,c,side=1,ops=(),roof='c8c8bf',wall='stucco'):
    # ops in northing, including for west-facing shops
    f=X if side==1 else x
    back=x if side==1 else X
    a,b=(y,Y) if side==1 else (Y,y)
    openings=[]
    for u,v,l,t,*opts in ops:
        openings.append((min(abs(u-a),abs(v-a)),max(abs(u-a),abs(v-a)),l,t,*opts))
    k.wall((f,a),(f,b),0,h,wall,c,openings)
    for p,q in [((f,b),(back,b)),((back,b),(back,a)),((back,a),(f,a))]:
        k.wall(p,q,0,h,wall,c)
    strip(x,y,X,Y,h,roof,'flatroof',5)
    B(x-.07,y-.065,h-.09,X+.07,Y+.065,h+.035,roof,'metal')
def glass(a,b,l=.76,t=2.37,c=ink):
    return (a,b,l,t,'shopglass',c)
def entry(x,y,d=1,w=1,c=white,z=.16):
    for s in (-1,1):
        u=y+s*w*.5
        B(x-.055,u-.035,z,x+.055,u+.035,2.39,c)
        v=y+s*.115
        post(x+.105*d,v,.89,1.27,.018,steel)
        for h in (.92,1.24): line((x,v,h),(x+.11*d,v,h),.022,steel)
    B(x-.04,y-w/2,z,x+.04,y+w/2,z+.145,c)
    B(x-.03,y-w/2,2.24,x+.03,y+w/2,2.35,c)
    return glass(y-w/2,y+w/2,z,2.36,c)
def text(s,x,y,z,w,h,c=white,d=1,font='arialbd'):
    k.sign_text(s,'C:/Windows/Fonts/'+font+'.ttf',h,0,c,(x,y,z),(0,d,0),width=w)
def board(i,x,y,z,d=1,w=None,h=None):
    shop=shops[i]; look=shop['look']; w=w or shop['w']; h=h or shop['h']
    if 'bg' in look:
        B(x-.055,y-w/2,z-h/2,x+.055,y+w/2,z+h/2,look.get('edge',look['bg']))
        B(x-.065,y-w/2+.05,z-h/2+.05,x+.065,y+w/2-.05,z+h/2-.05,look['bg'])
    lines=look['text'].splitlines()
    for j,s in enumerate(lines):
        font=dict(script='segoescb',slab='cambriab',serif='georgiab',sans='arialbd')[look['font']]
        offset,ht,wt=(0,.61,.89)
        if i==3:
            offset,ht,wt=(.105,.59,.75) if not j else (-.32,.109,.86)
            if j: font='arialbd'
        elif i==5: offset,ht,wt=(.22,.41,.61) if not j else (-.24,.32,.83)
        text(s,x+d*.105,y,z+h*offset,w*wt,h*ht,look['edge'] if i==3 and j else look['fg'],d,font)
def lamp(x,y,z,d=1):
    B(x-.055,y-.08,z-.12,x+.055,y+.08,z+.12,ink)
    line((x,y,z),(x+.37*d,y,z+.19),.04,ink)
    post(x+.37*d,y,z+.04,z+.17,.135,ink)
    post(x+.37*d,y,z+.015,z+.04,.11,'ffedb6')
def meter(x,y,d=1):
    post(x+.09*d,y,0,2.7,.032,steel)
    B(x-.1,y-.15,1.15,x+.1,y+.15,1.65,'868579','metal')
    k.cylinder('metal',(x,y,1.49),(x+.19*d,y,1.49),.109,'d6dbd6',10)
def slope(x,y,X,Y,z,Z,c,spacing=.38):
    pts=[(x,y,z),(X,y,Z),(X,Y,Z),(x,Y,z)]
    k.face('metalroof',pts,c,[(0,0),(0,math.hypot(X-x,Z-z)/4),((Y-y)/4,math.hypot(X-x,Z-z)/4),((Y-y)/4,0)])
    for j in range(1,math.ceil((Y-y)/spacing)):
        u=y+j*spacing
        line((x,u,z),(X,u,Z),.037,c)
    for a,b in zip(pts,pts[1:]+pts[:1]):line(a,b,.095,c)
    for u in (y,Y):
        q=[(x,u,min(z,Z)),(X,u,min(z,Z)),(X,u,Z),(x,u,z)]
        q=list(dict.fromkeys(q))
        if Z<z: q=[(x,u,Z),(X,u,Z),(x,u,z)]
        k.face('paint',q if u==y else q[::-1],c)

# 1144, two connected storefront ranges with angled parking
tan='cdc79e'
for a,b,f,r in [(815.7,827.4,23.25,7.3),(827.4,841.25,22.96,10.1)]:
    ops=[]
    for j in range(2):
        l=a+j*(b-a)/2
        ops.extend([glass(l+.32,l+3.83,.43,2.52),entry(f,l+4.55,1,1.06,ink)])
        lamp(f,l+.22,2.55)
    shell(r,a,f,b,3.22,tan,1,ops,'d4cfc9')
    B(f-.29,a,2.65,f+.08,b,3.88,tan,'stucco')
    B(f-.33,a-.04,3.84,f+.14,b+.04,3.97,'666455')
    B(f,a,2.63,f+1.44,b,2.81,'a09b86')
    slope(f,a,f+1.45,b,3.19,2.81,'dad7c9')
    for j in range(3):
        u=a+.11+j*(b-a-.22)/2
        B(f+1.14,u-.105,0,f+1.37,u+.105,2.7,tan)
        B(f+1.09,u-.15,0,f+1.42,u+.15,.43,'918974')
    slab(f,a,f+1.67,b,.12)
    meter(r,b-1,-1)
board(0,23.32,818.08,1.88,w=3.35,h=.68)
B(10.3,827,0,14.6,829,3.25,tan,'stucco')
# 1093, pale folded metal hood, shop posters and accessible porch
stone='c9b7a8'
shell(7.25,801.8,24.95,811,3.58,stone,1,[entry(24.95,802.65),glass(803.55,806.3),glass(806.72,809.18),entry(24.95,810.1)],'898c94')
slope(7.22,801.77,24.9,811.03,3.65,4.35,'898c94',1.3)
B(24.5,801.8,3.32,24.95,811,5.36,stone,'stucco')
slope(24.94,801.7,25.62,811.1,5.38,3.99,'dad9cf',.24)
slope(25.62,801.58,26.66,811.22,3.99,3.46,'edece3',.24)
B(24.94,801.62,3.35,26.67,811.18,3.47,'e4ded1')
board(1,25.03,806.1,2.93,h=.72)
slab(24.96,801.81,27.7,811,.21)
slab(27.7,808.57,28.12,810.94,.11)
for u,v in [(803.6,806.25),(806.77,809.13)]:
    for j,c in enumerate(['24764d','f5dfab','c54835','f4e2b0']):
        B(24.98,u,1.94-j*.37,25.005,v,2.27-j*.37,c)
        for t in range(2):
            stripz=2.13-j*.37-t*.102
            B(25.01,u+.27,stripz,25.017,v-.3-t*.37,stripz+.027,white if j%2==0 else '935543')
for x in (27.62,):
    for y in (802,804,806,808.55,810.96):post(x,y,.24,1.24,.026)
    for u,v in [(802,808.55),(810.95,811)]:
        for z in (.68,1.23):line((x,u,z),(x,v,z),.042,ink)
for y in (802,810.96):line((25.3,y,1.23),(27.63,y,1.23),.04,ink)
for y in (802.65,810.1):lamp(25,y,2.64)
meter(25,801.98)
# 1058, shallow gabled workshop and raised blue storefront
blue='6fa3cc'
shell(-3.46,789,20.96,797.1,3.04,blue)
k.gable(-3.46,20.96,789,797.1,3.11,.53,'metalroof','c6c3be',.14,'c9cbc6',False)
shell(20.9,787.8,27.66,795.25,3.32,blue,1,[glass(788.35,792.22,.84,2.34),entry(27.66,794.05,1,1.13,ink)])
for y,Y in [(787.8,788.03),(795.02,795.25)]:B(20.9,y,3.24,27.7,Y,4.42,blue,'siding')
B(27.39,787.8,2.72,27.71,795.25,4.46,blue,'siding')
B(27.31,787.72,4.42,27.8,795.33,4.56,'c9cbc6')
B(27.6,787.65,2.59,28.78,795.4,2.88,'ece8d9')
board(2,27.79,791.55,3.73,w=6.53)
text('UPHOLSTERY',27.73,790.32,1.6,2.97,.22)
slab(27.66,787.8,28.53,795.25,.108)
meter(27.66,795)
for u in (788.25,793.15):lamp(27.71,u,2.28)

# 995. Main shed, back kitchen, two raised entry bays and open patio
ops=[]
for a,b in [(747.2,749.1),(752.95,755.1),(755.6,757.8),(758.4,760.6),(761.2,763.4),(770.65,773.35),(774,776.5),(777.1,779.12),(779.65,781.85)]:
    ops.append(glass(a,b,1.14,2.29,'702c21'))
shell(13.55,746.5,24.57,782.35,3.67,gold,1,ops)
slope(13.53,746.5,24.65,782.35,3.74,4.68,'bbbcb9',.85)
for x,y,X,Y,h in [(6.7,748.8,13.6,780.5,2.8),(3.65,759,6.71,774.2,3.28),(11.4,780.5,13.6,782.3,3.19)]:
    shell(x,y,X,Y,h,gold)
for u,v in [(746.4,749),(752.43,765.74),(770,782.4)]:
    B(24.53,u,.05,24.64,v,.45,'9b392b')
    slope(24.63,u,26.23,v,4.69,2.98,red,.24)
    B(24.61,u,2.75,26.26,v,2.99,'9b202a')
    for j in range(math.ceil((v-u)/3.9)+1):
        y=u+.065+(v-u-.13)*j/math.ceil((v-u)/3.9)
        B(25.9,y-.075,0,26.05,y+.075,2.8,'882129')
        B(25.82,y-.15,0,26.13,y+.15,.57,'ba4833')
slab(24.5,746.45,26.84,782.35,.118)
for y,w in [(750.74,3.55),(767.88,4.25)]:
    shell(24.55,y-w/2,26.67,y+w/2,5.32,gold,1,[entry(26.67,y-.49,1,.97,'622c24'),entry(26.67,y+.49,1,.97,'622c24')])
    B(24.53,y-w/2-.07,5.23,26.79,y+w/2+.07,5.41,'b67630')
    B(26.67,y-w/2-.08,2.61,27.38,y+w/2+.08,2.84,red)
    board(3,26.76,y,4.07,w=w-1.18,h=1.71)
    for t in (-1,1):
        lamp(26.7,y+t*1.4,2.08)
        post(27.15,y+t*1.54,.02,.53,.32,'b74a32')
        plant('croton',27.15,y+t*1.54,1.24)
for x,y in [(17,754),(18.6,757),(16,759),(19,777)]:
    z=3.75+(x-13.53)*.085
    B(x-.69,y-.55,z-.18,x+.69,y+.55,z+.59,steel,'metal')
    post(x,y,z+.59,z+.62,.4,ink)
for y in (746.66,749.05,752.6,765.5,770.1,782.16):post(24.79,y,0,3.79,.066,red)
for y in (754.76,761.74,773.76,780):
    post(26.57,y,0,3.16,.044,'5c3330')
    for s in (-1,1):
        line((26.57,y,2.91),(26.57,y+.23*s,3.16),.046,'57302b')
        post(26.57,y+.23*s,3.13,3.38,.097,'ffe8b4')
for y in (755.8,756.55,763.4,764.3,765,771,772.1,775.8,777.1,780.7):
    plant('croton',26.49,y,1.14)
for x,y in [(28.4,747.4),(29.6,750.3),(28.7,753.3),(1,778),(4.3,779)]:
    post(x,y,0,2.87,.038,'77614b')
    post(x,y,.79,.87,.69,'905941')
    for i in range(10):
        p=[(x+1.56*math.cos(t*math.pi/5),y+1.56*math.sin(t*math.pi/5),2.39) for t in (i,i+1)]
        k.face('canvas',p+[(x,y,2.87)],'ffedbf' if x>20 else red)
        k.face('canvas',[(x,y,2.87)]+p[::-1],'e3c89f' if x>20 else red)

# 1029. Aqua facade, shallow yellow bands and recessed paired doors
aqua='b7eeee'
shell(53.93,768.24,62.66,784.23,3.51,aqua,-1,[glass(771.6,773.78,1.06,2.28,white),entry(53.93,775.62,-1,.91),entry(53.93,776.55,-1,.91),glass(778.34,780.6,1.06,2.28,white)])
shell(62.65,773.28,66.61,784.23,2.92,aqua)
B(53.78,768.21,2.58,54.31,784.25,4.17,aqua,'stucco')
for z in (2.55,4.13):B(53.72,768.1,z,54.38,784.37,z+.109,'d9c654')
for y in (768.44,774.92,777.26,784):
    B(53.74,y-.12,0,53.95,y+.12,2.56,'d4efdd')
board(4,53.7,776.1,3.35,-1)
for y in (774.53,777.65):lamp(53.86,y,2.03,-1)
slab(52.82,768.25,53.93,784.21,.113)
meter(53.91,783.2,-1)
# 993 and 954. Two facing rows of rooms
fascia='ffebbf'
def porch_roof(x,y,X,Y,h):
    # Continuous folded edge with drip lip and a shaded soffit.
    strip(x,y,X,Y,h,'dedbd0','flatroof')
    k.box('paint',(x,y,h-.21),(X,Y,h),fascia,skip='t')
    k.box('metal',(x-.035,y-.035,h-.035),(X+.035,Y+.035,h+.024),white,skip='b')

def sconce(x,v,d):
    q=v-.14*d
    B(x-.095,v-.07,1.84,x+.095,v+.07,2.14,'59483a')
    B(x-.076,q-.08,1.88,x+.076,q+.08,2.1,'fff6cf')
    for z in (1.85,2.1):
        B(x-.11,q-.106,z,x+.11,q+.106,z+.04,'574637')

for y,Y,d in [(757.7,764.25,1),(740.5,746.55,-1)]:
    x=57.08 if d==1 else 67.31
    X=93.23
    a,b=(x,X) if d==1 else (X,x)
    v=y if d==1 else Y
    count=7 if d==1 else 5
    pitch=(X-x)/count
    openings=[]
    for j in range(count):
        u=pitch*j+.51
        openings.extend([(u,u+.95,.13,2.25,'door','fff3ce'),(u+1.48,u+3.39,.89,2.16,'glass',white)])
        sconce(a+d*(u+1.22),v,d)
        t=a+d*(u+3.98)
        B(t-.39,v-.21,.32,t+.39,v+.21,.84,steel,'metal')
        for i in range(6):B(t-.34,v-.23,.36+i*.075,t+.34,v+.23,.39+i*.075,'646564')
    h=3.16 if d==1 else 3.23
    k.wall((a,v),(b,v),0,h-.2,'paint',cream,openings)
    rear=Y if d==1 else y
    k.wall((b,rear),(a,rear),0,h-.2,'paint',cream)
    k.wall((X,y),(X,Y),0,h-.2,'paint',cream)
    k.grid('paint',(x,Y,0),(x,y,0),(x,y,h-.2),(x,Y,h-.2),cream,1.1)
    porch_roof(x-(.91 if d==1 else .03),y-(1.49 if d==1 else .45),
               X+.47,Y+(.45 if d==1 else 1.49),h)
    slab(x-.18,v-1.41,X+.18,v+1.41,.119)
    q=v-1.22*d
    for j in range(count+1):
        t=x+.15+j*(X-x-.3)/count
        B(t-.074,q-.074,.11,t+.074,q+.074,h-.21,fascia)
        B(t-.095,q-.095,.12,t+.095,q+.095,.26,'ddcfae')
shell(57.32,737.56,73.55,740.5,3.16,cream,-1,wall='paint')
shell(57.32,740.5,67.34,747.46,3.16,cream,-1,[glass(743.32,746.75,1.01,2.43,white)],wall='paint')
porch_roof(56.29,737,67.56,748.49,3.4)
porch_roof(67.56,737,74,740.5,3.4)
for y in (744.15,745.91):B(57.25,y-.029,1,57.35,y+.029,2.46,white)
meter(57.32,741.1,-1)
# 890. White box with entrance under the brown shed on its south end
shell(64.68,702.91,80.12,718.71,3.39,'fffef8',-1,[entry(64.68,705.26,-1,1.2),glass(703.35,704.5,.65,2.4),glass(706.24,707.85,.62,2.38)])
shell(80.1,709.51,87.97,717.26,3.21,'efede7')
B(64.53,702.9,.02,64.88,718.71,4.07,'f5f4f1','stucco')
B(64.44,702.85,4.04,64.98,718.78,4.13,'dbd6ce')
slope(62.08,702.88,64.54,708.74,2.65,3.83,'8a6a50',.27)
for y in (703.08,708.54):post(62.26,y,.12,2.73,.082,white)
slab(61.94,702.81,64.68,708.83,.12)
board(5,64.41,713.32,3,-1)
meter(64.65,718.23,-1)
# 866 cottage under oaks
shell(17.59,702.45,25.83,710.73,2.65,'b9bdb6',1,[glass(703.25,705.08),entry(25.83,706.53),glass(708,709.88)],wall='siding')
k.hip(17.59,25.83,702.45,710.73,2.78,1.14,'metalroof','b2b7b8',.38,white,False)
k.awning((25.86,705.6),(25.86,707.66),2.61,.97,.29,'667969')
slab(25.84,705.45,27.1,707.7,.12)

# Aprons and pavement
for i,(x,y,X,Y) in enumerate(boxes):
    strip(x,y,X,Y,0,'efe9dd' if i in (2,6) else 'd7d3ca','concrete' if i in (1,3,5) else 'asphalt',3.4)
    if i==4:continue
    a,b=(33.13,X) if i<4 else (x,53.7 if i==5 else 55.3)
    slab(a,y,b,Y,.063,'f6eedf')
    for u in range(math.ceil(y),int(Y),2):strip(a,u,b,u+.025,.068,'999484')
    v=a+1.94
    strip(v,y,v+.024,Y,.068,'938c81')
for x,y,X,Y in [(10,698,25,716),(25,711,29,716),(68,769,73.5,785),(94,759,97.9,767),(71,723,96,732.9),(55.4,708.9,64.5,718.45),(-7,804,4,813),(-7,749,2,771),(0,828,8,841.8)]:
    strip(x,y,X,Y,.019,white,'grass',3)
def spaces(x,y,n,p,depth,skew=0):
    for i in range(n+1):
        v=y+i*p
        k.face('paint',[(x,v-.047,.012),(x+depth,v+skew-.047,.012),(x+depth,v+skew+.047,.012),(x,v+.047,.012)][::1 if depth>0 else -1],'e1ddcd')
        if i<n:k.inst('wheelstop',x+math.copysign(.6,depth),v+p*.5,math.pi/2+math.atan(skew/depth))
spaces(25.18,816,8,2.91,5.94,2.6)
k.inst('wheelstop',29.7,801.75)
strip(31.9,800.58,33.12,804.34,.035,white,'grass')
for y in (803.88,804.95):post(32.76,y,0,.85,.089,'c7ceb9')
for x,y,c in [(32.28,803.05,'216ab7'),(29.44,816.64,'252629'),(62,706.7,'24489e')]:
    post(x,y,0,3.43,.023)
    k.face('canvas',[(x,y,.48),(x,y+.54,.66),(x,y+.76,3.07),(x,y,3.48)],c)
    k.face('canvas',[(x,y,3.48),(x,y+.76,3.07),(x,y+.54,.66),(x,y,.48)],c)
    if 800<y<805:
        for j,ch in enumerate("HAIR"):text(ch,x+.04,y+.33,2.92-j*.49,.34,.4,'ff855f')
    if y>805:
        for j,ch in enumerate('TATTOO'):text(ch,x+.03,y+.33,2.93-j*.39,.32,.34,'e64b46')
post(26.86,805.08,.2,.59,.237,'894233')
plant('banana',26.86,805.08,.83)
for y in (802.5,806,809.93):
    B(24.98,y-.26,1.3,25.02,y+.26,1.61,'eae5d8')
    B(25.03,y-.22,1.39,25.04,y+.22,1.53,'974234')
spaces(28.77,787.8,3,2.85,4.13)
strip(24.63,746.45,33.11,785.99,.005,'cdc7bb','concrete',2.9)
spaces(27.29,754.3,4,2.84,5.64)
spaces(27.29,770.18,4,2.94,5.64)
for i in range(8):
    x=27.36+i*.68
    Y=min(770.1,765.71+(32.88-x)*1.62)
    X=x+(Y-765.71)/1.62
    k.face('paint',[(x,765.71,.013),(x+.098,765.71,.013),(X+.098,Y,.013),(X,Y,.013)],white)
# Low courtyard wall and continuous sheltered walk on the north range
B(55.78,758.46,.03,56.03,763.71,.96,cream,'stucco')
B(55.7,758.4,.95,56.12,763.76,1.04,'fff1ce')
B(55.78,758.46,.01,57.1,758.66,.97,cream)
for y in (759.3,760.5,761.7,762.9):plant('shrub',56.55,y,1.12)
for y in (740,741,742,743):plant('croton',56.68,y,1.24)
for x in range(59,94,2):k.inst('hedge',x,735.83,0,(2.07,1.06,1.65))
for x,y in [(70,735),(80,735),(95,758.5)]:plant('oak',x,y,.81)
spaces(61.48,703,2,2.88,-5)
spaces(79.74,769,5,3.17,-5.6)
for i in range(6):
    x=61+5.66*i
    for y,d in [(756.38,-1),(747.86,1)]:
        strip(x,y-2.2,x+.075,y+2.2,.016,'e4dfce')
        k.inst('wheelstop',x+2.7,y+.61*d)
for x,y,X,Y in [(35.52,766.2,39.3,770.24),(35.5,802.1,38.8,805.25),(49.87,769.39,52.74,781.56),(50.15,733.3,53.74,748.32),(50.81,707.85,54.3,722.36),(49.77,790.3,52.6,793),(24.94,815.8,28.4,816.8),(26.62,757,27.87,762)]:
    strip(x,y,X,Y,.076,'c08369','brickpave')
    strip(x+.23,y+.23,X-.23,Y-.23,.085,white,'mulch')
    if y==769.39:
        # Interlock low mounds around the palms, tapering at the brick ends.
        rng=random.Random(1029)
        for j in range(16):
            t=y+.69+j*.72
            crown=.55+.19*math.sin(j*1.37)+rng.uniform(-.07,.07)
            for a in (50.79,51.88):
                k.inst('shrub',a+rng.uniform(-.2,.2),t+rng.uniform(-.24,.24),
                       rng.uniform(0,math.tau),(rng.uniform(.94,1.39),rng.uniform(.93,1.28),
                       crown+rng.uniform(-.07,.11)),.085)
            if j in (1,4,5,9,13):
                k.inst('grass_clump',50.37,t,rng.random()*6,.7,.085)
        continue
    for i in range(int((Y-y)/.68)):
        t=y+.52+.68*i
        for a in (x+.61,X-.61):
            plant('shrub' if y!=707.85 else 'grass_clump',a,t,random.uniform(.52,.72) if y!=707.85 else random.uniform(.83,1.18))
for x,y,Y in [(54.87,714,718),(54.77,738,747),(5,802,810)]:

    for i in range(Y-y):k.inst('hedge',x,y+.5+i,0,(.61,1.04,.59),.04)
for x,y,h in read('map0')['trees_x_z_height_negativeIsPalm']:
    y=-y
    if not any(a<x<b and l<y<t for a,l,b,t in boxes):continue
    if h>0:plant('oak',x,y,h/9)
    elif y<725:plant('sabal_palm',x,y,-h/7)
    else:plant('queen_palm',x,y,-h/7.15)
for x,y in [(12,703),(4,784),(-3,775),(93,735),(85,733.8),(95,764),(75,780),(72,774),(6,829)]:plant('oak',x,y,1.04)
for x,y in [(61,722),(91,727),(95,718),(82,731),(95,742),(77,788)]:
    plant('sabal_palm',x,y,1)
for y in (710,711,712,713,714,715,716):plant('shrub',63.86,y,(1.24,1.47,.75))
plant('banana',25.61,816.04,1.26)
plant('queen_palm',28.65,786.55,.58)
plant('hydrant',32.55,802.59)
# Historic corridor lights with fluted bases, glass lanterns and curved arms
def streetlight(x,y,side):
    post(x,y,0,4.47,.064)
    for h,H,r in [(0,.17,.2),(.17,.56,.139),(.56,.69,.105),(4.21,4.34,.108),(4.45,4.6,.077)]:
        post(x,y,h,H,r)
    u=x+side*.72
    line((x,y,4.19),(u,y,4.19),.065,ink)
    line((x,y,3.66),(u,y,4.19),.043,ink)
    post(u,y,3.48,4.17,.15,'e9debd')
    for h in (3.43,4.05):post(u,y,h,h+.09,.206)
    for j in (-1,1):
        for t in (-1,1):post(u+.11*j,y+.11*t,3.5,4.1,.016)
for x,y,d in [(37.79,784.2,1),(38.39,753.4,1),(50.86,759.85,-1),(51.41,706.5,-1)]:
    streetlight(x,y,d)
    strip(x-.62,y-.65,x+.61,y+.65,.074,white,'mulch')
    for j in (-1,1):plant('shrub',x,y+.43*j,.67)
strip(27.85,786.14,30.42,787.61,.038,white,'mulch')
for x in (28.16,29.2,29.9):plant('grass_clump',x,786.77,.92)
for y in (795.55,801.51,815.48,827.65,841.24):
    x=27.31 if y<800 else 24.42 if y<810 else 22.92
    post(x,y,0,3.14,.058,'ccc6b4')
for x in (22.1,25.18):
    B(x,795.22,1.31,x+1.12,795.4,2.05,steel)
    for j in range(8):
        z=1.35+j*.085
        B(x+.04,795.38,z,x+1.08,795.45,z+.038,'d5d8d6')
for y in (788.12,794.72):
    B(27.91,y-.28,.1,28.4,y+.28,.54,'6b645d')
    plant('croton',28.13,y,1.19)
for y in (822.2,829.2,836.75):
    for j in range(3):
        B(23.33 if y<827 else 23.04,y-.28,1.47+j*.106,23.35 if y<827 else 23.06,y+.28,1.51+j*.106,'c9b995')
# Sandwich boards near the sidewalk
for x,y in [(31.48,786.48),(32.56,766.91)]:
    for d in (-1,1):
        for j in (-1,1):line((x+.32*d,y+j*.32,0),(x,y+j*.32,1.03),.046,white)
        line((x+.28*d,y-.32,.13),(x+.28*d,y+.32,.13),.05,white)
        line((x,y-.32,1.01),(x,y+.32,1.01),.052,white)
        k.face('paint',[(x+.26*d,y-.31,.16),(x+.26*d,y+.31,.16),(x,y+.31,1),(x,y-.31,1)][::d],'34444a')
    for j in range(5):
        z=.75-j*.1
        line((x+.32*(1-z)+.01,y-.19,z),(x+.32*(1-z)+.01,y+.19,z),.022,'efdaad')
for s in k.S.values():
    s.p=[(x-44,y-770,z) for x,y,z in s.p]
for o in bpy.context.scene.objects:
    o.location.x-=44
    o.location.y-=770
assert len(k.S)<=16,list(k.S)
k.bake_ao(9)
k.export(str(glb))
if '--' in sys.argv:
    names=sys.argv[sys.argv.index('--')+1:]
    k.preview(str(glb),work,[(v['name'],v['gx']-44,-v['gz']-770,2.3,v['heading'],v['hfov']) for v in read('views') if v['name'] in names])





