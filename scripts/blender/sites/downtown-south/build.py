"""Old 41 and Ragsdale. Run in Blender, optionally -- sugarshack offices ..."""
import sys, json, math, random
from pathlib import Path
here = Path(__file__).resolve().parent
root = here.parents[3]
sys.dont_write_bytecode = True
sys.path.insert(0, str(here.parents[1]))
import kit as k
site = here.name
ref = root/'scripts/out/blender/ref34135'/site
work = root/'scripts/out/blender/work'/site
out = root/'public/data/blender/bonita-springs'/(site+'.glb')
read = lambda name: json.loads((ref/(name+'.json')).read_text())
survey = read('survey')
data = read('map0')
k.begin(34135)
# Work in eastings and northings, translate to site centre before export.
white,cream,steel,dark,cedar = 'FAF8F1','E5CA93','A6ABAA','303338','BF8451'
def B(x,X,y,Y,z,Z,c=white,m='paint'):
    k.box(m,(x,y,z),(X,Y,Z),c,skip='b' if z<=0 else '')
def post(x,y,h,w=.16,c=white,m='paint',z=0):
    B(x-w/2,x+w/2,y-w/2,y+w/2,z,h,c,m)
def line(a,b,w,c=white,m='paint',h=None):
    k.beam(m,a,b,w,h or w,c)
def words(t,x,y,z,width,height,c,font='arialbd',side=-1):
    k.sign_text(t,'C:/Windows/Fonts/'+font+'.ttf',height,0,c,(x,y,z),(0,side,0),width=width)
def win(u,w=1.6,z=.85,h=1.45,m='glass',f=white):
    return (u-w/2,u+w/2,z,z+h,m,f)
def door(u,w=1.15,f=dark):
    return win(u,w,.1,2.23,'shopglass',f)
def shell(x,X,y,Y,h,c,west=(),east=(),south=(),north=(),m='stucco'):
    for a,b,ops in [((x,Y),(x,y),west),((X,y),(X,Y),east),((x,y),(X,y),south),((X,Y),(x,Y),north)]:
        # kit.wall partitions horizontally, so stacked openings need separate bands.
        if any(op[2]>=3.2 for op in ops) and any(op[2]<3.2 for op in ops):
            k.wall(a,b,0,3.2,m,c,[op for op in ops if op[2]<3.2])
            k.wall(a,b,3.2,h,m,c,[op for op in ops if op[2]>=3.2])
        else:
            k.wall(a,b,0,h,m,c,ops)
        for l,r,z,Z,kind,*_ in ops:
            if kind!='shopglass' or z>.2: continue
            _,P=k._local(a,b)
            u=(l+r)/2+.13
            line(P(u,.9,.035),P(u,1.4,.035),.032,steel)
            for v in (.9,1.4): line(P(u,v,-.09),P(u,v,.05),.03,steel)
            line(P(l,.28,-.07),P(r,.28,-.07),.055,dark)
def flat(x,X,y,Y,h,c,lip=.48):
    k.flat(x,X,y,Y,h,overhang=.04)
    for a,b in [((x,y),(X,y)),((X,y),(X,Y)),((X,Y),(x,Y)),((x,Y),(x,y))]:
        for z,w,t,col in [(h+lip/2-.04,.21,lip+.08,c),(h+lip,.31,.085,white)]:
            line((*a,z),(*b,z),w,col,'stucco',t)
def lamp(x,y,z,side=-1):
    post(x,y,z+.15,.19,dark,z=z-.16)
    post(x+.09*side,y,z+.09,.14,'FFEDBA',z=z-.1)
def meter(x,y):
    B(x-.16,x+.02,y-.2,y+.2,.87,1.55,steel,'metal')
    k.cylinder('metal',(x-.15,y,1.31),(x-.26,y,1.31),.12,dark)
    for d in [-.12,.12]: post(x-.08,y+d,.9,.04,steel,'metal')
def ridge(x,X,y,Y,h,r,c,trim=white):
    # Standing seam roof with north-south ridge
    a=(x+X)/2
    for e,s in [(x-.36,1),(X+.36,-1)]:
        l,t=(Y+.38,y-.38) if s==1 else (y-.38,Y+.38)
        k.decal('metalroof',[(e,l,h),(e,t,h),(a,t,h+r),(a,l,h+r)],(0,0,(Y-y)/4,(a-x)/4),c)
        line((e,l,h-.09),(e,t,h-.09),.17,trim)
        line((e-.1*s,l,h-.05),(e-.1*s,t,h-.05),.09,trim,'metal')
        for j in range(math.ceil((Y-y)/.48)):
            v=y+j*.48
            line((e,v,h),(a,v,h+r),.027,c,'metal')
        for v in [l,t]: line((e,v,h),(a,v,h+r),.13,trim)
    for v,sg in [(y,1),(Y,-1)]:
        k.face('paint',[(a-sg*(a-x),v,h),(a+sg*(a-x),v,h),(a,v,h+r)],trim)
    line((a,y-.4,h+r),(a,Y+.4,h+r),.18,c,'metal',.09)
    B(x-.35,X+.35,y-.37,Y+.37,h-.13,h-.06,trim)

# 64. Live music courtyard, ticket booth, timber portico and stepped white facade.
shell(67.8,83.1,191.6,200.7,3.24,'F4F2EC',[win(1.6,2,.65,1.8,'shopglass',dark),win(6.3,1.4,.5,2,'shopglass',dark),door(8,1.65)],south=[win(2.4,2.7,.85,1.55,'shopglass',dark),door(5),win(9,4,.84,1.6,'shopglass',dark)])
k.gable(68.36,83.1,191.6,200.7,3.27,1.65,'metalroof','8FA0AC')
B(67.38,68.35,191.5,196.55,0,4.33,'F4F2EC','stucco')
# Open the entry side below the raised cornice
B(67.26,67.85,192.5,195.7,4.3,4.69)
for l,t,h in [(191.4,196.65,4.33),(192.42,195.78,4.69)]:
    B(67.17,67.96,l,t,h-.07,h+.08)
for y in (192.48,):
    B(67.19,67.38,y-.95,y+.95,0,2.75,dark)
    for i in (-.44,.44):
        k.decal('shopglass',[(67.14,y+i+.41,.25),(67.14,y+i-.41,.25),(67.14,y+i-.41,2.58),(67.14,y+i+.41,2.58)])
        post(67.12,y+i*.37,1.38,.045,steel,z=.86)
words('SUGARSHACK',67.26,194.59,3.39,3.53,.55,'1c1c1c','segoescb')
words('Downtown',67.26,194.59,2.85,2.32,.4,'1c1c1c','segoescb')
for y in [187.85,191.58]:
    for x in [64.1,67,72.1]:
        post(x,y,3.46,.26,cedar,'wood')
        for s in [-1,1]: line((x,y,2.47),(x+.73*s,y,3.15),.12,cedar,'wood')
    B(63.75,72.48,y-.16,y+.16,3.05,3.43,cedar,'wood')
k.gable(63.7,72.5,187.6,191.8,3.49,.36,'metalroof','D0D3CC',.12)
for i in range(13): B(64,68,185.48,185.61,.23+i*.2,.39+i*.2,cedar,'wood')
for y in (185.5,187.6,189.7,191.3):
    post(68,y,3.12,.22,cedar,'wood')
k.gable(68,82,184,190,3.15,1.57,'metalroof','97A7AF')
for x in [69,73,77,81]:
    post(x,184.2,3.24,.22,cedar,'wood')
    post(x,189.8,3.24,.22,cedar,'wood')
for x in [66.5,71,76,81]:
    for y in [201.8,207.8]: post(x,y,3.15,.17,cedar,'wood')
k.gable(66.2,81.2,201.6,208,3.18,.97,'metalroof','83949F')
shell(64,65.8,197.42,198.96,2.63,cedar,[win(.77,1.34,1.1,1.3,'shopglass',dark)],m='wood')
k.gable(63.9,65.9,197.4,199,2.65,.58,'metalroof',dark,.19,cedar)
for i in range(22):
    y=199.5+i*.36
    post(64.12,y,1.36,.085,cedar,'wood')
for z in [.36,1.32]: line((64.12,199.5,z),(64.12,207.1,z),.092,cedar,'wood')
# 30. Twin projecting shop gables and shaded patio.
blue,pink='2F5FA0','C65A86'
shell(88.2,100.4,94,112.5,2.95,'FFFFFF',
      [op for u in [4.5,13.5] for op in (win(u-2.04,2.46,.46,1.82,'shopglass'),door(u,1.35,white),win(u+2.04,2.46,.46,1.82,'shopglass'))],
      north=[win(2),door(5),win(8),win(10.5)],m='siding')
ridge(87.25,100.5,94,112.5,2.52,2.35,'ECEAE5')
shell(100.4,103.7,94,101.8,2.52,'FFFFFF',m='siding')
k.flat(100.4,103.7,94,101.8,2.56)
def shop(i,x,y,z,w,h):
    flower=i==2
    col=blue if flower else pink
    B(x,x+.145,y-w/2,y+w/2,z-h/2,z+h/2,blue if flower else white)
    if flower: B(x-.016,x,y-w*.485,y+w*.485,z-h*.45,z+h*.45,'F6EFCF')
    for j,t in enumerate(survey['shops'][i]['look']['text'].splitlines()):
        letter_h=min(h*.376,w*(.154 if j==0 else .193))
        words(t,x-.033,y-(0 if flower else w*.076),z+(.204-.435*j)*h,w*((.91 if flower else .78) if j==0 else .72),letter_h,col,'georgiab' if flower else 'comicbd')
    if not flower:
        a=y+.39*w
        k.face('paint',[(x-.04,a+.138*h,z+.04*h),(x-.04,a,z-.37*h),(x-.04,a-.138*h,z+.04*h)],'F3C48B')
        k.cylinder('paint',(x-.03,a,z+.16*h),(x-.05,a,z+.16*h),.16*h,'F4A6C0',16)
for y,i in [(108,3),(99,2)]:
    # Narrow cross ridges over the wider porch fascia, with raised cheeks.
    B(86.71,93.3,y-1.58,y+1.58,2.55,4.07,'FFFFFF','siding')
    k.gable(86.67,93.36,y-1.58,y+1.58,4.07,.62,'metalroof','E7E6E2',.14)
    B(86.63,86.71,y-.47,y+.47,3.87,4.29,steel)
    for j in range(5):
        B(86.59,86.64,y-.49,y+.49,3.9+.08*j,3.94+.08*j)
    for s in [-1,1]:
        a=y+3.1*s
        post(86.85,a,2.84,.21)
        post(86.85,a,.78,.39,'F2F1EC')
        lamp(88.14,y+3.61*s,2.09)
    B(86.59,88.2,y-3.31,y+3.31,2.37,2.58)
    B(86.58,86.76,y-3.25,y+3.25,2.42,3.78)
    B(86.51,86.8,y-3.29,y+3.29,3.76,3.84)
    shop(i,86.42,y,3.09,5.72 if i==2 else 6,1.3)
# Just south of the corner flare so both faces clear the kerb.
for y in [109.35,111.15]: post(66,y,3.86,.15,'E9E6DC')
for i,z in [(2,3.04),(3,1.55)]: shop(i,65.85,110.25,z,1.78,1.46)
for j in range(4):
    x=89.3+j*2.55
    post(x,114.38,2.48,.055,steel)
    k.cylinder('wood',(x,114.38,.8),(x,114.38,.87),.69,cedar)
    k.tube('paint',[(x,114.38,2.08),(x,114.38,2.2),(x,114.38,2.66)],[1.18,1.18,.04],pink if j in (0,3) else 'FFCB55',10,True)

# 8. Apparatus hall and administration block
brick='B8623F'
shell(1.7,27.1,45,67,6.32,cream,
      [win(u,4.28,.14,4.63,'garage') for u in [3.2,8.35,13.5,18.65]],
      [win(u,4.42,.12,4.62,'garage' if u!=13.5 else 'open',cream) for u in [3.2,8.35,13.5,18.65]])
flat(1.7,27.1,45,67,6.32,cream,.35)
for y in (45.34,50.78,55.98,61.11,66.61):
    B(27.09,27.43,y-.26,y+.26,.1,5.17,cream,'stucco')
    lamp(27.46,y,4.49,1)
for z in [5.06,6.44]:
    B(27.09,27.45,44.93,67,z,z+.12,'EAD6B0')
words(survey['shops'][1]['look']['text'],27.19,56,5.73,13,.68,'3A3A3A','arialbd',1)
B(19,19.1,56,61,0,5,'24242A')
for y in [56.32,60.68]:
    B(19,27.08,y-.07,y+.07,0,4.81,'555355')
    line((25,y,.1),(27.08,y,.1),.105,'E6B242')
B(19,27.1,56.32,60.68,.01,.085,'464541','concrete')
for y in [50,55,60]:
    for x in [10.6,15.6,20.6]:
        B(x-.76,x+.76,y-.48,y+.48,6.33,6.55,steel,'metal')
        B(x-.72,x+.72,y-.44,y+.44,6.55,6.69,white)
shell(-5.4,36.1,67,88.9,5.07,brick,
      [win(3),door(6),win(10),win(15),win(19)],
      [win(7.2,1.45,1,1.58),win(11.5,2.3),door(14.1,2),win(17,2.4),win(20,2)],
      [win(2.4),door(5),win(35)], [win(i,2.3) for i in range(3,40,5)])
flat(-5.4,36.1,67,88.9,5.07,brick,.71)
slate='58616A'
shell(32.35,36.68,65.23,69.44,7.82,slate,east=[door(2.1,2.15),win(2.1,2.56,3.48,2.37,'glass',white)])
k.hip(32.35,36.68,65.23,69.44,7.86,1.48,'metalroof','A7B4BC',.36)
for y in [65.35,69.3]:
    post(36.74,y,7.71,.26,'717981')
for z in [3.12,7.42,7.68]:
    B(36.66,36.92,65.1,69.55,z,z+.14,'89949B')
for j in range(1,6): post(36.74,66.05+j*.425,5.86,.047,white,z=3.46)
for j in range(1,5): B(36.69,36.76,66.05,68.61,3.45+j*.48,3.5+j*.48)
for x,r,c in [(36.77,.48,'AB813E'),(36.82,.39,'FFCC71'),(36.86,.25,'A35236')]:
    k.cylinder('metal',(x-.05,67.33,6.7),(x,67.33,6.7),r,c,12)
for y in (76.8,79.5,82.2,85,87.8):
    post(38.85,y,3.34,.23,cream)
    post(38.85,y,1.03,.42,brick)
B(36,39.21,76.5,88.23,3.12,3.47,cream)
B(36,39.26,76.45,88.27,3.45,3.57,white)
for x,X,y,Y in [(39,39.42,65.4,71.7),(36.3,39.4,71.5,71.93),(40,40.41,78,88)]:
    B(x,X,y,Y,0,1.3,cream,'stucco')
    B(x-.05,X+.05,y-.06,Y+.06,1.3,1.43,dark)
k.inst('flagpole',40.9,81.7)
for x in [3,11,19,27]: k.inst('acunit',x,80,z=5.09)
# 21. Yellow office, hipped roof with clerestory
shell(70.2,84,80.7,88.9,3.34,'F0DD94',[win(1.75,1.92),door(4.05,1.34,white),win(6.5,1.9)],
      south=[win(1.6),door(4),win(6.6),win(9.36),win(12)],north=[win(2),win(5),win(8),win(11)],m='siding')
k.hip(70.2,84,80.7,88.9,3.43,2.07,'metalroof','C5CACC',.8)
shell(74.2,81,81,84.6,6.03,'F0DD94',west=[win(1.8,2.6,4.8,.87)],south=[win(i,1.64,4.8,.86) for i in [1.25,3.4,5.56]],m='siding')
k.hip(74.2,81,81,84.6,6.04,.59,'metalroof','C5CACC',.25)
shell(84,88.2,80.7,88.9,3.1,'F0DD94',south=[door(2)])
k.flat(84,88.2,80.7,88.9,3.14)
for y in [81,83.65,86.05,88.6]: post(69.68,y,3.39,.13)
meter(70.19,81.07)
# 15. Flat front office with taller cross gable behind
shell(70.8,81.3,63.5,72.55,3.34,'F4F1E4',[win(2.2,1.83,.83,1.55),win(6.9,1.83,.83,1.55)],
      north=[win(2),door(5),win(8)],south=[win(2),win(5),door(8)])
flat(70.8,81.3,63.5,72.55,3.35,'F4F1E4',.5)
shell(81.3,96.4,63.65,72.88,3.61,'F4F1E4',south=[win(2),win(5),win(8),win(12)],north=[door(2),win(6),win(9),win(13)])
ridge(81.3,96.4,63.65,72.88,3.63,2.77,'7E93A8')
# 35. Civic complex, pitched hall and two wings
sand='EBDCB2'
shell(-6.45,5.68,137.5,166.4,3.47,sand,east=[win(i,1.91,.86,1.64,'glass','6A5B48') for i in [2,5.4,8.8,19.8,23.2,26.6]]+[door(14,2.34)],south=[win(2),win(5),win(8),win(10.5)])
ridge(-6.45,5.68,137.5,166.4,3.5,3.1,'86827E','D2C5A2')
shell(-6.45,3.3,166.4,186.75,3.27,sand,east=[win(i,2) for i in [2,6,10,14,18]])
ridge(-6.45,3.3,166.4,186.75,3.32,2.29,'86827E')
shell(-24.2,-6.44,137.5,146.3,3.59,sand,south=[win(i) for i in [2,5,8,11,14,16.5]])
k.gable(-24.2,-6.44,137.5,146.3,3.61,2.58,'metalroof','86827E')
k.gable(5.3,7.82,148.8,154.63,3.25,1.22,'metalroof','898581',.15,sand)
for y in [149,154.3]: post(7.45,y,3.25,.32,sand)
for y in [139,146,156,162]: lamp(5.77,y,2.54,1)
B(.1,2.2,157,159.1,5.4,7.49,sand)
k.hip(.1,2.2,157,159.1,7.51,.77,'metalroof','716F69')
# 49. Two-storey block with wrap balcony
shell(20.9,40.79,172.6,179.96,6.18,'F2E7BE',
      east=[door(3.8,1.6),win(1.21),win(6),win(1.21,1.6,3.84),win(3.8,1.6,3.23,2.21,'shopglass'),win(6,1.6,3.84)],
      south=[win(i,2.25,z,1.45,'glass','65544A') for z in [.82,3.88] for i in [2,6,10,14,18]],
      north=[win(i,2,z) for i in [2,6,10,14,18] for z in [.83,3.83]])
flat(20.9,40.79,172.6,179.96,6.2,sand)
shell(12.4,20.9,172.6,181.72,2.96,sand,south=[win(2),door(4.2),win(6.5)])
flat(12.4,20.9,172.6,181.72,3,sand)
for z in [3.04,6.29]: B(40.75,42.32,172.23,180.25,z,z+.18)
for y in [172.53,176.2,180]: post(42,y,6.31,.18)
for i in range(40): post(42.1,172.55+.19*i,4.26,.04,z=3.2)
for z in [3.04,6.29]: B(35.32,42.32,170.72,172.23,z,z+.18)
for z in [3.04,6.29]: B(35.32,40.75,172.23,172.61,z,z+.18)
for x in [35.52,38.77,42]:
    post(x,170.94,6.31,.19)
    for z in [2.85,6.1]: post(x,170.94,z+.19,.32,z=z)
for z in [3.34,4.26]:
    for a,b in [((35.52,172.6),(35.52,170.94)),((35.52,170.94),(42.1,170.94)),((42.1,170.94),(42.1,180.08)),((42.1,180.08),(40.79,180.08))]:
        line((*a,z),(*b,z),.09)
        if z==3.34 and a[1]<180:
            n=math.ceil(math.dist(a,b)/.155)
            for j in range(1,n):
                v=a[1]+(b[1]-a[1])*j/n
                if v<172.54: post(a[0]+(b[0]-a[0])*j/n,v,4.26,.047,z=3.34)
# Other neighbours
for x,X,y,Y,h,r,c in [(78.3,92.6,171.8,178.6,3.29,2,'DBD1BD'),(73.1,87.6,-15.7,-6.8,3.5,2.62,'DADCDA'),(-13.8,-6.5,-3.6,6.1,2.43,1,'DAD3C1'),(1.9,11.2,-.8,9.87,2.32,1,'E7E5D6'),(-19.8,-10.25,201.1,205.45,2.73,1.4,'CDC7B5')]:
    dy=(Y-y)/2
    shell(x,X,y,Y,h,c,[win(1.22,1.36,.64,1.4),door(dy),win(2*dy-1.22,1.36,.64,1.4)] if dy>3 else [door(dy)],
          [win(dy,2,.63,1.4)],south=[win(1.62,1.52,.63,1.42),win(X-x-1.6,1.52,.63,1.42)],north=[win(1.6),door((X-x)/2),win(X-x-1.5)],m='siding')
    k.hip(x,X,y,Y,h+.09,r,'metalroof','A9AFB2')
    meter(x,y+.31)
    k.inst('acunit',X+.66,y+1)
for x,X,y,Y,h in [(92.6,97,172,178.5,2.5),(-14.1,-3.75,90.6,99.7,3.67),(29.8,38.3,5.8,10.4,2.93),(-1.2,2,3.6,7.3,2.19)]:
    shell(x,X,y,Y,h,'D8D5CB',east=[door((Y-y)/2)],south=[win((X-x)/2,1.75,.63,1.42)])
    k.flat(x,X,y,Y,h+.08)
shell(14.6,35,-2,4.7,5.36,'B9AF9C',south=[door(2),win(5,3,.5,2,'shopglass'),win(9,3,.5,2,'shopglass'),door(12),win(15,3,.5,2,'shopglass'),win(18.7,2.7,.5,2,'shopglass')],north=[win(2),win(6),door(10),win(14),door(18)])
flat(14.6,35,-2,4.7,5.36,'A8605A',.3)
shell(35,41,-1.1,4.7,4,'B9AF9C',east=[win(1.3,1.77,.5,2,'shopglass'),door(3),win(4.62,1.62,.5,2,'shopglass')],south=[win(3,3,.5,2,'shopglass')])
flat(35,41,-1.1,4.7,4,'A8605A',.27)
B(14.48,35.1,-2.33,-1.97,3.08,3.33,'A8605A')

# Lot limits follow the kerb in short steps. All dimensions here are north-positive.
boxes=[]
def pad(x,X,y,Y,m='concrete',z=.034,c='FFFFFF'):
    B(x,X,y,Y,-.047,z,c,m)
def lot(x,X,y,Y,m='grass'):
    boxes.append([x,-Y,X,-y])
    pad(x,X,y,Y,m,0)
lot(-24.5,5.18,169,215)
lot(-24.5,7.04,161,169)
lot(-24.5,8.7,129,161)
lot(5.18,5.88,169,175)

lot(14.3,46.4,169,187.16,'asphalt')
lot(14.56,46.68,145,169,'concrete')
lot(14.3,40.95,135,145,'concrete')
lot(40.95,44.97,140,145,'concrete')
lot(11.95,14.3,174.9,184,'concrete')
lot(17.98,45.7,193.45,215,'asphalt')
lot(56.45,107,189,215)
lot(57.44,115,159,189)
lot(58.1,115,144,159)
lot(60.8,115,138,144)
lot(70.6,115,134.65,138)
lot(-20,47.58,23.42,107)
lot(-20,44.4,107,112.8)
lot(-20,36.18,112.8,116.8)
lot(-20,17,116.8,120.5)
lot(60.06,117,79.65,105)
lot(61.4,117,105,109)
lot(64.2,117,109,113)
lot(67.6,117,113,117.4)
lot(90.8,117,117.4,120.15)
lot(60.25,107,24.25,73.53)
lot(-20,49,-25,14.86)
lot(60.65,106,-25,15.93)
# Pavement, bays and seam lines
def stripe(x,y,X,Y,z=.052,w=.095,c='FFFDF1'):
    line((x,y,z),(X,Y,z),w,c,h=.006)
def park(x,y,n,dx=0,dy=2.85,depth=5.1,z=.052):
    for i in range(n+1):
        a,b=x+i*dx,y+i*dy
        stripe(a,b,a+(depth if dy else 0),b+(0 if dy else depth),z)
        if i<n: k.inst('wheelstop',a+dx/2+(.77*math.copysign(1,depth) if dy else 0),b+dy/2+(.77*math.copysign(1,depth) if dx else 0),math.pi/2 if dy else 0,z=z-.01)
def walk(x,X,y,Y):
    pad(x,X,y,Y,z=.075)
    for j in range(math.floor((Y-y)/2)): stripe(x,y+j*2,X,y+j*2,.08,.017,'ACA797')
def brickwalk(x,X,y,Y): pad(x,X,y,Y,'brickpave',.06)
def bed(x,X,y,Y,n=6,h=.84):
    pad(x,X,y,Y,'mulch',.085)
    for i in range(n):
        k.inst(random.choice(['croton','shrub','grass_clump']),random.uniform(x+.25,X-.25),random.uniform(y+.23,Y-.23),random.random()*6,h*random.uniform(.75,1.32),.085)
pad(-24,-6.5,146.5,187,'concrete')
pad(5.7,8.68,137.6,161)
pad(-6.4,5.3,187,199,'asphalt')
pad(14.6,40.92,135,172,z=.03)
pad(14.4,43,181.8,187.16,'asphalt')
pad(14.6,42,172,181.8)
park(40.9,135.5,5,depth=-5)
pad(22,41.3,149.75,169,'grass',.049)
park(18,194,8,3,0,5)
park(18,214,8,3,0,-5)
walk(41.3,44,142,187.16)
brickwalk(44,46.4,146,187.16)
bed(17,40,169,172,25,1.65)
k.inst('shrub',35.3,168.85,.8,2.35)
k.inst('shrub',39.6,169.6,1.7,1.35)
k.inst('bench',42.35,160.4,math.pi/2)
k.inst('trashcan',42.6,159)
brickwalk(56.45,60,189,215)
brickwalk(57.45,60,159,189)
walk(60,63.2,159,215)
pad(63.2,101,184,210,'brickpave',.034)
pad(56.5,77,189,193.5,z=.07)
pad(57.45,67.8,186.1,189,z=.07)
pad(63.24,67.38,193.6,207,'grass',.067)
bed(63.2,65,194,196.9,7)
bed(62.99,64,199,209,17,1.51)
bed(56.6,59.9,193.64,202,4,.68)
pad(63.2,78.3,172.4,177.64,'brickpave')
pad(72,78.25,169.6,181)
# Firehouse apron
pad(-20,45.78,42.85,89)
pad(27.12,47.55,44.75,68,z=.048)
for y in [45,50.6,56,61.35,66.7]: stripe(27.4,y,48,y,.055,.022,'9E9689')
for x in [31,36,41,46]: stripe(x,45,x,67,.055,.022,'9E9689')
pad(-19.9,33,23.43,28.98,'asphalt')
park(-17.8,28.6,17,2.84,0,-5)
walk(42.7,45.4,68,107)
walk(43,45.45,29,44.7)
brickwalk(45.4,47.55,68,107)
bed(39.12,42.45,78.7,89.6,15,1.13)
bed(45.7,48,70.3,76,10,.6)
k.inst('hydrant',45.15,43)
# Two shops share the paved forecourt
pad(66.3,107,92.1,111.8,'asphalt')
pad(68,108,111.8,117.39,'asphalt')
pad(85,101,112.56,117.24,'brickpave',.069)
pad(85.34,88.21,93.5,112.6,z=.082)
park(67.7,92.9,6)
park(85,93,6,depth=-5)
brickwalk(60.08,63,93.3,104.99)
brickwalk(61.43,63,105,108.94)
walk(63,65.22,79.66,108.8)
walk(60,66.6,89.2,93.3)
k.inst('bench',63.87,100.89,math.pi/2)
k.inst('trashcan',63.8,102.2)
pad(65.3,110,79.66,91.78,'brickpave')
bed(67.37,69.35,80,89,11)
bed(72,97,90.08,91.83,22,1.27)
pad(65.4,85,28,61.4,'asphalt')
park(84.6,29,10,depth=-5)
pad(60.26,96,61.5,73.5,'concrete')
walk(61.88,64.38,26,73.5)
bed(65.1,70.5,63.74,72.1,25,1.08)
for y in (65.2,67.42,69.4):
    k.inst('hedge',69.55,y,0,(1.21,1.74,1.07))
for y in (64,72.24): lamp(70.72,y,2.41)
for x in (72.86,76.9,81.4): lamp(x,80.59,2.56,1)
for y in (81.2,88.24):
    k.inst('croton',68.38,y,0,1.77)
for i in range(9):
    k.inst('shrub',105.2+i*.98,103+math.sin(i)*2,i,2.5)
for x,y in [(106,106),(111,101),(108,92),(100,115)]:
    k.inst('oak',x,y,random.random()*6,.93)
bed(60.38,61.87,64.75,71.5,8)
k.inst('hedge',66.3,62.32,0,(5,1.26,1.37))
k.inst('hedge',65.65,43,0,(1,26,1.08))
pad(12.5,45,-24.83,14.6)
park(14,-2.63,10,2.92,0,-5)
park(14,-24,10,2.92,0,5)
walk(45.1,47.26,-25,14.75)
brickwalk(47.26,48.96,-25,14.75)
walk(61,64,-25,15.9)
pad(64,73,-15.5,-9.66)
pad(75,81,-6.8,15.83,'asphalt')
def inside(x,y): return any(a<=x<=b and l<=-y<=t for a,l,b,t in boxes)
for x,g,h in data['trees_x_z_height_negativeIsPalm']:
    if not inside(x,-g): continue
    if (x,g)==(63.8,-105.2): x,g,h=64.58,-112.15,-6.2
    name='royal_palm' if h<-9 else 'sabal_palm' if h<0 else 'oak' if h>4 else 'shrub'
    scale=abs(h)/dict(royal_palm=11,sabal_palm=7,oak=9,shrub=1)[name]
    k.inst(name,x,-g,random.random()*6.28,scale)
for x,y in [(58.74,194.8),(58.67,197.64),(45.1,162.22),(45.1,166.2)]:
    k.inst('sabal_palm',x,y,random.random()*6,.81)
for x,y in [(62.42,106.42),(46.44,65.65),(45.77,178),(59.6,181)]:
    post(x,y,5.42,.108,dark,'metal')
    post(x,y,.54,.23,dark,'metal')
    line((x,y,5.36),(x-.78,y,5.36),.082,dark)
    post(x-.78,y,5.36,.06,dark,z=4.9)
    k.cylinder('metal',(x-.78,y,4.84),(x-.78,y,4.96),.36,dark)
    k.cylinder('paint',(x-.78,y,4.76),(x-.78,y,4.84),.26,'FFF4D7')
    B(x-.02,x+.02,y-.85,y-.1,2.76,4.02,'AE3442')
    for z in (2.75,4.03): line((x,y,z),(x,y-.9,z),.035,dark)
    for side in (-1,1):
        words('BONITA',x+side*.031,y-.475,3.77,.63,.155,'FFFFFF',side=side)
origin=(50,.2,-95)
for s in k.S.values():
    s.p[:]=[(x-50,y-95,z) for x,y,z in s.p]
for o in k.bpy.context.scene.objects:
    o.location.x-=50
    o.location.y-=95
(here/'site.json').write_text(json.dumps(dict(id=site,at=origin,boxes=boxes),indent=2)+'\n')
assert len(k.S)<=16, list(k.S)
k.bake_ao(8)
k.export(str(out))
print('size',out.stat().st_size,flush=True)
if '--' in sys.argv:
    names=sys.argv[sys.argv.index('--')+1:]
    k.preview(str(out),str(work),[(v['name'],v['gx']-50,-v['gz']-95,v['eye']-.2,v['heading'],v['hfov']) for v in read('views') if v['name'] in names])

