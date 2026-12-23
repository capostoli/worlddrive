"""Old 41 at Riverside and Wonder Gardens. Layout coordinates are east and north."""
import json, math, random, sys
from pathlib import Path
import bpy
sys.dont_write_bytecode=True
here=Path(__file__).resolve().parent
root=here.parents[3]
sys.path.insert(0,str(here.parents[1]))
import kit as k
from math import sin,cos,pi
ref=root/'scripts/out/blender/ref34135/wonder-river'
work=root/'scripts/out/blender/work/wonder-river'
glb=str(root/'public/data/blender/bonita-springs/wonder-river.glb')
site=json.loads((here/'site.json').read_text())
survey=json.loads((ref/'survey.json').read_text())
k.begin(34135)
W='fffaf0'; D='303335'; cream='eddfb9'; red='902f28'; roof='d6d3c9'
I=k.inst
def box(x,X,y,Y,z,Z,c=W,m='paint',**kw):
    k.box(m,(x,y,z),(X,Y,Z),c,**kw)
def post(x,y,z,Z,w=.15,c=W):
    box(x-w/2,x+w/2,y-w/2,y+w/2,z,Z,c)
def pole(x,y,z,Z,r=.05,c=D,m='metal'):
    k.cylinder(m,(x,y,z),(x,y,Z),r,c,10)
def line(a,b,w,c=W,h=None):
    k.beam('paint',a,b,w,h or w,c)
def rect(x,X,y,Y,m='concrete',z=.025,c='ffffff',step=5):
    k.grid(m,(x,y,z),(X,y,z),(X,Y,z),(x,Y,z),c,step)
def text(t,x,y,z,w,h,c=W,font='arialbd',side=1):
    f=Path('C:/Windows/Fonts')/(font+'.ttf')
    k.sign_text(t,f if f.exists() else None,h,0,c,(x,y,z),(0,side,0),width=w)
def board(t,x,y,z,w,h,bg,fg=W,font='arialbd',side=1):
    box(x-.05,x+.05,y-w/2,y+w/2,z-h/2,z+h/2,bg)
    ts=t.splitlines()
    for j,s in enumerate(ts):
        text(s,x+.074*side,y,z+h*.43*(len(ts)-1-2*j)/len(ts),w*.91,h*.70/len(ts),fg,font,side)
def sign(i,x,y,z,side=1):
    a=survey['shops'][i]; l=a['look']
    board(l['text'],x,y,z,a['w'],a['h'],l['bg'],l['fg'],['arialbd','georgiab','segoescb','arialbd','arialbd',None,'impact'][i],side)
def light(x,y,z,side=1):
    box(x-.07,x+.07,y-.09,y+.09,z-.15,z+.14,D)
    pole(x+.12*side,y,z-.14,z+.05,.085,'fff1b6','light')
    pole(x+.12*side,y,z+.05,z+.12,.135)
def meter(x,y):
    pole(x+.08,y,0,2.55,.034,'868781')
    box(x,x+.17,y-.18,y+.18,1.2,1.74,'969a93','metal')
    k.cylinder('metal',(x+.17,y,1.54),(x+.24,y,1.54),.11,'e4e4d7')
# Openings are specified in northings, even when facing west.
def house(x,X,y,Y,h,c,holes=(),side=1,m='stucco',trim=W,sides=0):
    f=X if side==1 else x
    ops=[]
    for a,b,l,u,*kind in holes:
        ops.append((a-y if side==1 else Y-b,b-y if side==1 else Y-a,l,u,kind[0] if kind else 'shopglass',trim))
        if l<.35:
            for v in ((a+b)/2-.1,(a+b)/2+.1):
                post(f+.025*side,v,.91,1.34,.033,'bea572')
                for z in (.93,1.32): line((f-.11*side,v,z),(f+.025*side,v,z),.025,D)
    k.wall((f,y if side==1 else Y),(f,Y if side==1 else y),0,h,m,c,ops)
    back=x if side==1 else X
    k.wall((back,Y if side==1 else y),(back,y if side==1 else Y),0,h,m,c,[(.83,1.89,.1,2.24,'door')])
    windows=[((i+.5)*(X-x)/sides-.63,(i+.5)*(X-x)/sides+.63,.86,2.23,'shopglass',trim) for i in range(sides)]
    for a,b in [((x,y),(X,y)),((X,Y),(x,Y))]:
        k.wall(a,b,0,h,m,c,windows)
        for u in (x+.12,X-.12): post(u,a[1],0,h,.13,trim)
    for v in (y+.28,Y-.28): pole(back,v,.07,h,.055,trim)
    meter(X if side==-1 else x,y+.45)
def hip(x,X,y,Y,h,r,c=roof,over=.42):
    k.hip(x,X,y,Y,h,r,'metalroof',c,over)
def porch(x,X,y,Y,h,r,c,trim=W,side=1,count=4):
    outer=X if side==1 else x
    inner=x if side==1 else X
    a,b=y-.35,Y+.35
    def pt(u,v):return (outer+(inner-outer)*u,v,h+r*u)
    p=[pt(0,a),pt(0,b),pt(1,b),pt(1,a)]
    k.face('metalroof',p[::side],c,[(0,0),(0,(b-a)/4),(1,(b-a)/4),(1,0)][::side])
    k.face('paint',[(u,v,z-.11) for u,v,z in p][::-side],trim)
    for j in range(round((b-a)/.42)+1):
        v=a+(b-a)*j/round((b-a)/.42)
        line(pt(0,v),pt(1,v),.025,c,.047)
    for v in (a,b):line(pt(0,v),pt(1,v),.11,trim,.18)
    line((outer,a,h-.085),(outer,b,h-.085),.17,trim,.22)
    line((outer+.1*side,a,h),(outer+.1*side,b,h),.09,trim)
    u=outer-side*.48
    line((u,a,h-.18),(u,b,h-.18),.26,trim,.23)
    for i in range(count):
        v=y+.25+(Y-y-.5)*i/(count-1)
        post(u,v,.05,h,.265,trim)
        for z in (.16,h-.41):post(u,v,z,z+.13,.33,trim)
        if i in (0,count-1): pole(u+.17*side,v,.13,h,.043,trim)
    rect(x-.15,X+.15,y-.2,Y+.2,'brickpave',.09,'ecd1bf',1)
def rail(x,y,Y,z=0,c='80382c'):
    for v in (y,Y):post(x,v,z,z+1.11,.125,c)
    for h in (.14,1):line((x,y,z+h),(x,Y,z+h),.099,c)
    for i in range(1,round((Y-y)/.19)):
        post(x,y+i*.19,z+.14,z+1,.042,c)
# 715, 761 and 866
house(6.45,23.3,639.95,653,3.88,'de7b58',[(640.7,643.4,.71,2.52),(645.15,647.5,.12,2.63),(649,652.1,.71,2.52)],sides=4)
hip(6.45,23.3,639.95,653,3.9,1.63,'dad9d3',.55)
porch(22.65,26.65,639.8,653.15,3.05,.96,'f4f2ec',W,1,4)
sign(0,26.85,646.3,3.92)
for y in (644.4,648.2):light(23.3,y,2.38)
for y in (641.9,650.6):I('bench',24.15,y,pi/2,z=.09)
I('trashcan',25.6,643)
house(-17.25,1.75,652.8,668,3.7,'d2c5af',[(654,657,.8,2.35),(659,661,.12,2.45)],sides=4)
k.gable(-17.25,1.75,652.8,668,3.7,2.45)
house(-17.25,14.15,668,674,3.18,'b1b8ad',[(669,672,.15,2.7,'garage')])
k.shed(-17.25,14.15,668,674,3.2,.52)
box(1.75,14.15,665.3,668,0,3.2,'c0b5a3','stucco')
k.flat(1.75,14.15,665.3,668,3.21)
house(17.6,25.9,702.45,710.7,2.96,'b9bdb6',[(703,704.7,.8,2.3),(706,707,.1,2.3,'door'),(708.2,710,.8,2.3)],sides=2)
hip(17.6,25.9,702.45,710.7,3,1)
for a,b in [(609,639.8),(653,702.5)]:
    box(25.8,26.1,a,b,0,1.77,'df8462','stucco')
    box(25.74,26.16,a,b,1.77,1.88,cream)
    for y in range(math.ceil(a),int(b),4):post(26,y,0,2,.44,cream)
# 310 grocery and 265 office
house(61,86.65,425.65,439.25,3.44,'d9673e',[(426.1,427.6,.8,2.43),(428,430.2,.11,2.43),(431,433.6,.6,2.47),(434,436.6,.6,2.47),(437.15,438.4,.82,2.4)],-1,trim='593e34',sides=4)
k.gable(61,86.65,425.65,439.25,3.48,2.02,'metalroof','cdb592',.16)
box(60.68,61,425.62,439.28,3.4,4.58,'d9673e','stucco')
for a,b,h in [(425.55,439.35,4.58),(429,436,5.32)]:
    box(60.64,61,a,b,4.56,h,'d9673e','stucco')
    box(60.58,61.05,a,b,h,h+.095,'efcfab')
porch(57.85,61,425.6,439.3,2.83,1.15,'cdb592','efd8b0',-1)
sign(1,60.55,432.5,4.65,-1)
for y in (427.8,430.65,436.92):light(61,y,2.49,-1)
for y in (431.8,433.15,434.5):
    box(60,60.92,y-.63,y+.63,.1,1.85,'393539')
    box(59.96,60,y-.57,y+.57,.31,1.68,'798386','metal')
    for z in (.8,1.25,1.64):box(59.94,59.97,y-.6,y+.6,z,z+.045)
I('trashcan',59.8,435.9)
house(84,90.55,419.35,435,2.95,'d17a56',[(422,423,.1,2.28,'door')],-1)
k.flat(84,90.55,419.35,435,3)
house(63.85,81,394,415.9,3.64,'f0efea',[(395+i*3.35,397+i*3.35,.1 if i==3 else .85,2.56) for i in range(6)],-1,trim='675d53',sides=4)
hip(63.85,69,394,415.9,3.67,2.3)
hip(68.9,81,400.5,409.4,3.68,4.25)
for y in (394,409.35): k.flat(69,81,y,y+6.5,3.68)
for y in (396,401,406,411,414):post(63.2,y,.06,3.64,.26)
k.flat(62.8,64,394,416,3.35)

# Stepped false fronts of 269 and 221
def parapet(x,y,Y,c,h):
    for a,b,z in [(y,Y,h-.81),(y+(Y-y)*.18,Y-(Y-y)*.18,h)]:
        box(x-.28,x,a,b,2.85 if z<h else h-.82,z,c,'stucco')
        box(x-.33,x+.037,a-.04,b+.04,z,z+.076,W)
house(20.68,33.5,406.65,414.45,3.13,'5fafdc',[(407.15,409,.8,2.38),(409.4,411.45,.12,2.45),(411.87,413.76,.8,2.38)],trim='eee38a',sides=3)
house(20.68,34.65,414.45,418.94,3.05,'84b8de',[(414.93,418.04,.11,2.49,'garage')])
house(20.68,29.7,418.94,423.65,2.68,'80b5d6',[(420.2,421.4,.11,2.15,'door')])
k.shed(20.68,29.7,418.94,423.65,2.72,.4)
k.gable(20.68,33.36,406.65,418.94,3.13,1.55,'metalroof','c2c0b8',.1)
k.flat(33.4,34.58,414.48,418.86,3.12,overhang=.06)
parapet(33.55,406.62,414.45,'5fafdc',5.2)
parapet(34.7,414.45,418.94,'84b8de',4.26)
k.awning((33.62,406.56),(33.62,414.47),3.63,1.16,.82,'ede38e')
for y in (406.58,414.44):k.face('canvas',[(33.63,y,2.79),(34.78,y,2.79),(33.63,y,3.63)],'ede38e')
# Script lettering on the tilted yellow canvas
k.sign_text("Savannah's",'C:/Windows/Fonts/segoescb.ttf',.67,0,'2a2a2a',(34.236,410.51,3.22),(0,1,0),(-1.16,0,.82),width=5.85)
for y in (407.1,413.98):light(33.5,y,2.45)
for i in range(5):
    x=34.1+i*.9
    post(x,407.5,.06,.59,.55,'80bac8')
    I('croton',x,407.5,scale=.78,z=.55)
house(18.8,34.85,379,386.84,3.07,'e9ddb0',[(379.42,381.98,.49,2.51),(382.28,383.55,.07,2.56),(383.85,386.42,.49,2.51)],trim='423631',sides=3)
k.gable(18.8,34.54,379,386.84,3.1,1.69,'metalroof','c9c5bb',.14)
parapet(34.9,379,386.84,'e9ddb0',5.2)
box(34.91,34.99,382.24,383.66,4.16,4.85,'75513a')
box(34.99,35,382.32,383.58,4.23,4.78,'d9b886')
k.awning((34.99,378.96),(34.99,386.88),3.82,1.36,1.08,'d57471')
for y in (379.12,381.99,383.76,386.68):
    box(34.85,34.96,y-.11,y+.11,.54,2.54,'253b5d')
    line((34.93,y,2.24),(36.26,y,2.71),.031,D)
text('Bicycles',34.76,380.71,2.13,1.95,.3)
text("Engel's",34.76,385.14,1.55,1.57,.37,W,'segoescb')
text('27310',34.76,382.93,1.94,.59,.14)
k.sign_text('BICYCLES','C:/Windows/Fonts/impact.ttf',.56,0,D,(30,378.98,2.27),width=4.1)
# Fishing Center and Bicycle Shop. Open porches, raised lantern and dormer.
house(19.79,29.15,391.85,403.95,3.16,'c0473c',[(392.31,394.25,.87,2.38),(394.67,396.66,.87,2.38),(397.16,398.65,.83,2.34),(399.02,400.18,.12,2.42),(400.61,403.35,.8,2.39)],trim='edd5af',sides=2)
box(17.65,19.79,396,403.9,0,3,'b3483e','stucco')
hip(17.7,30.81,391.85,403.94,3.18,2.38,'cfc8b4')
box(22.6,25.97,396.24,399.59,4.72,5.9,'896f57')
hip(22.6,25.97,396.24,399.59,5.86,.56)
for z in (5.19,5.36,5.53,5.70):box(22.57,26.01,396.18,399.64,z,z+.06,cream)
house(14.25,29.53,368.35,378.77,3.2,'e9ddb0',[(368.81,371.55,.83,2.46),(372,373.6,.13,2.55),(374.06,378.25,.84,2.46)],trim='632f29',sides=4)
house(14.24,20.3,363.81,368.35,2.52,'e9ddb0',[(365,366,.12,2.25,'door')])
k.flat(14.24,20.3,363.81,368.35,2.54)
# North-south ridge
def crossroof(x,X,y,Y,z,r):
    mid=(x+X)/2
    for a,s in [(x,1),(X,-1)]:
        p=[(a,y,z),(mid,y,z+r),(mid,Y,z+r),(a,Y,z)]
        k.face('metalroof',p[::s],roof)
        for i in range(round((Y-y)/.43)+1):
            v=y+i*(Y-y)/round((Y-y)/.43)
            line((a,v,z),(mid,v,z+r),.029,roof,.048)
        line((a,y,z-.055),(a,Y,z-.055),.14,W,.19)
    for v,s in [(y,1),(Y,-1)]:
        k.face('stucco',[(x,v,z),(X,v,z),(mid,v,z+r)][::s],cream)
        for a in (x,X):line((a,v,z),(mid,v,z+r),.13,W,.17)
    k.face('paint',[(x,y,z),(x,Y,z),(X,Y,z),(X,y,z)],cream)
crossroof(16.9,31.67,367.94,378.97,3.18,2.2)
box(26.5,29.65,372.01,375.06,3.88,4.75,cream,'stucco')
k.gable(26.5,29.65,372,375.07,4.75,.68,overhang=.23)
for v in (372.28,373.76):
    box(29.66,29.73,v,v+1.02,4.12,4.65,D)
    for z in (4.28,4.47):box(29.73,29.77,v,v+1.02,z,z+.045)
for x,a,b,door,i in [(31.24,368.35,378.72,372.88,4),(30.82,391.85,403.93,399.59,3)]:
    rect(x-2,x+.17,a,b,'brickpave',.092)
    for v in (a+.1,door-.94,door+.94,b-.1):
        post(x,v,.09,3.14,.14,red)
        light(x+.08,v,2.76)
    for l,u in [(a,door-.95),(door+.95,b)]:rail(x+.04,l,u,.09)
    box(x-.08,x+.1,a,b,2.92,3.22,red)
    sign(i,x+.17,(a+b)/2,3.08)
    for v in (a+.89,b-.94):I('shrub',x+.6,v,scale=.86)
for y,t in [(369.98,'FUJI'),(373.61,'WELCOME'),(377.04,'RALEIGH')]:
    board(t,31.43,y,.89,2.76,.39,W,D,'arialbi')
    I('bicycle',31.99,y,pi/2,z=.07)
for y,t in [(393.27,"Engel's"),(395.64,'Rods & Reels'),(401.96,'Bait & Tackle')]:
    text(t,29.08,y,1.89,1.65,.24,W,'georgiab')
for y in (392.54,393,393.5,397.53,398.22):
    post(29.1,y,.93,2.34,.035,cream)
for a,b in ((368.35,371.51),(374.31,378.71),(391.91,396.65)):
    for i in range(int((b-a)/.68)): I('shrub',32,a+.35+i*.68,scale=.67)
for y in (379,386.8):
    for j in range(15):post(34.92+.19*j,y,0,1.11,.087,'863c31')
    for z in (.21,1):line((34.9,y,z),(37.7,y,z),.11,'863c31')
I('flagpole',33.3,403.78,scale=.8)
board("Engel's",36,403.5,1.4,2.2,1,'2f4a3e',W,'segoescb')
for y in (402.59,404.41):post(36,y,.05,1,.1)
# Realty and cottage
house(26.35,38.42,348.16,354.94,2.83,'efe0b0',[(348.54,349.52,.11,2.29),(350.74,352.28,.93,2.3),(352.69,354.35,.93,2.3)],trim='493c2e',sides=4)
k.flat(26.35,38.42,348.16,354.94,2.91,overhang=.52)
box(25.91,38.87,347.67,355.42,2.68,2.88,'e3dac1',skip='tb')
for i,t in enumerate(['FIDELITY','FLORIDA','REALTY']):text(t,38.45,350.12,2.26-i*.23,.96,.16,'3b332a','arial')
k.sign_text('FIDELITY FLORIDA REALTY','C:/Windows/Fonts/arial.ttf',.24,0,'3b332a',(32.4,355.44,2.78),(-1,0,0),width=4)
I('acunit',28,351,z=2.94)
house(9.63,24.3,348.26,355.26,3.01,'f6dfb1',[(349,350.44,.88,2.45),(351.26,352.48,.1,2.43,'door'),(353,354.6,.88,2.45)],sides=4)
hip(9.63,24.3,348.26,355.26,3.06,1.36,'759b96')

# Rooftop at Riverside
def umbrella(x,y,z,r):
    pole(x,y,z,z+2.39,.035,'b3b1a0')
    for i in range(8):
        def p(j,R,H):return (x+R*cos(j*pi/4),y+R*sin(j*pi/4),z+H)
        c=['f45426','ff7337'][i%2]
        k.face('canvas',[p(i,r,2.07),p(i+1,r,2.07),p(i,0,2.46)],c)
        k.face('canvas',[p(i,r,1.97),p(i+1,r,1.97),p(i+1,r,2.07),p(i,r,2.07)],c)
    pole(x,y,z,z+.75,.086)
    pole(x,y,z+.74,z+.81,.61,'b99873')
    for s in (-1,1):
        post(x,y+s*.79,z,z+.49,.37,D)
        box(x-.2,x+.2,y+s*.99-.035,y+s*.99+.035,z+.45,z+.96,'977c60')
house(64,79.4,352.35,367.19,3.89,'747d80',[(352.85,355.38,.19,3.15),(355.56,359.67,.18,3.15),(359.93,362.05,.14,3.15)],-1,sides=5)
box(59.68,80,348.46,368.22,3.79,4.32,W,step=2)
rect(59.7,80,348.5,368.2,'concrete',4.33)
for y in (348.74,352.26,355.81,359.33,362.86,366.46,367.96):
    post(60.02,y,.04,3.95,.32)
    post(60.02,y,.04,.52,.43)
    post(60.02,y,3.48,3.79,.45)
for x in (63.8,68,72,76,79.7):
    for y in (348.74,367.96):post(x,y,.05,3.85,.29)
rail(59.86,348.6,368.12,4.32,'c6c7c1')
for y in (348.63,368.08):
    for z in (4.49,5.34):line((59.86,y,z),(79.85,y,z),.093)
    for i in range(75):post(60+i*.265,y,4.47,5.35,.041)
house(65.34,79,354.5,366.73,7.95,'9aa4a3',[(355+i*2.8,357.69+i*2.8,4.43,7.56) for i in range(4)],-1)
k.flat(65.34,79,354.5,366.73,8.05)
box(65.02,65.36,354.11,367.1,7.8,10.17,W)
sign(6,64.92,360.24,9.6,-1)
for x,y in [(69,362),(74,361),(77,357)]:I('acunit',x,y,z=8.08)
for y in (350.45,353.76,357.11,360.42,363.74,366.63):
    umbrella(61.68,y,4.34,1.51)
    if y<359:umbrella(62.63,y,.06,1.28)
for x in (66,70,74,78):umbrella(x,350.48,4.34,1.59)
for x in (84,89,94,99):
    for y in (354,360,366):umbrella(x,y,.06,1.9)
# Rotated park shell, thrust stage and wing rooms
def stage(u,v,z):return (-18.25+.866*u-.5*v,327.2+.5*u+.866*v,z)
def slab(u,v,z,w,d,h,c):
    x,y,_=stage(u,v,z)
    box(x-w/2,x+w/2,y-d/2,y+d/2,z,z+h,c,'stucco',rot=pi/6)
slab(0,0,0,15.35,10,.94,'d6c9af')
slab(0,5,.9,9.7,6,4.52,'e9dbc0')
for s in (-1,1):
    slab(s*6.25,0,.93,2.91,7.55,4.36,'f0e7cf')
    slab(s*5,-5,.9,.44,.44,7.34,W)
    slab(s*6.31,0,5.25,3.33,8,.24,'d5cfcc')
# Lidar sections in stage coordinates: curved lip, rising crown, low rear roof.
slab(0,5.1,5.35,10.1,6.4,.21,'d5cfcc')
for s in (-1,1):
    slab(8.95*s,-9.6,0,.46,.46,6.3,W)
    slab(8.95*s,-9.6,0,.75,.75,1.24,cream)
    slab(6.25*s,-3.8,.94,1.34,.09,2.4,'796755')
    slab(6.25*s,-3.9,3.35,1.58,.28,.13,W)
def shell(u,t):
    v=-7.65+(1-2*t)*9.62*math.sqrt(max(0,1-u*u))
    return stage(9.94*u,v,5.33+(1-u*u)*(3.17-.126*v))
for i in range(32):
    a,b=[sin(pi*(j/32-.5)) for j in (i,i+1)]
    q=[shell(a,1),shell(b,1),shell(b,0),shell(a,0)]
    q=list(dict.fromkeys(q))
    k.face('metalroof',q,'f2eee4')
    k.face('paint',q[::-1],'f3e9da')
    for t in (0,1):line(shell(a,t),shell(b,t),.18,W,.26)
    if i:line(shell(a,1),shell(a,0),.045,W)
for i in range(5):slab(0,-6.1+i*.31,.015,9.9,1.1,.16+i*.18,'ddd1bf')
for j in range(32):
    def apron(i,r):return stage(r*cos(i*pi/16),-7.5+r*sin(i*pi/16),.035)
    k.face('concrete',[apron(j,0),apron(j,10.61),apron(j+1,10.61)],'f1e7db')
rect(-49,-44,351,440,'concrete',.021,'e6dfcb')
rect(-20,-10,361,434,'concrete',.021,'e5dcc6')
# Ground
boxes=[(a,b,-d,-c) for a,c,b,d in site['boxes']]
for x,X,y,Y in boxes:
    m='grass' if y>590 or X<6 or Y<339 else 'asphalt'
    rect(x,X,y,Y,m,0,step=8)
rect(26.26,29.35,609,716)
rect(13,26,684,702)
rect(-21,15,685,706,'concrete',.018,'f3ddbb')
rect(36.53,40.18,628,690)
rect(13,42.26,346,439,step=3)
rect(38,43.5,341.5,355.67,'brickpave',.06)
rect(53.66,63.75,401,420)
rect(53.14,61,425,439,'brickpave',.04)
rect(53.7,58,401,439,z=.052)
rect(53.87,103,346,380,step=3)
rect(53.9,60,341.6,354,'brickpave',.042)
for x,y in [(54.5,429.6),(55.4,355.65),(41.15,406.8),(41.15,382.8),(41.15,358.2),(36.99,640.85)]:
    I('royal_palm',x,y,scale=.91)
plant=random.Random(34135)
for y in (645.27,648.33):
    for i in range(24):
        for x in (36.99,37.69):
            I('hedge',x,y+i*(.64 if y>646 else -.64),plant.uniform(-.1,.1),(.88,.93,plant.uniform(.86,1.02)))
rect(39.6,40.67,646.2,662.8,'mulch',.048)
for i in range(22):I('grass_clump',40,648.86+i*.61,scale=.77)
# Street trees from survey, omitting duplicate palms in the manually set beds.
for n in (0,1):
    data=json.loads((ref/('map%d.json'%n)).read_text())
    for x,g,h in data['trees_x_z_height_negativeIsPalm']:
        y=-g
        if not any(a<x<b and c<y<d for a,b,c,d in boxes):continue
        if 35<x<42 and (y>600 or 355<y<419) or x<57 and x>53 and (y>420 or y<365):continue
        if 59<x<65 and 346<y<377:continue
        if h>0:I('oak',x,y,random.random()*6.28,min(1.65,h/9))
        else:I('royal_palm' if h<-9 else 'sabal_palm',x,y,random.random()*6.28,-h/(11 if h<-9 else 7))
for x,y in [(89,416),(82,414),(82,420),(95,404),(104,416),(16,660),(1,644),(5,635),(16,630),(4,660)]:I('oak',x,y,scale=1.38)
rect(33.6,40.1,411.7,425.8,'grass',.047)
rect(35.15,40.3,416,417.39,z=.062)
rect(33.52,40.1,408.23,411.63,'brickpave',.05)
post(39.54,416.91,.03,.94,.58,'789785')
for i in range(11):I('grass_clump',34.1+i*.53,412.49,scale=.7)
# Pavement scoring, brick inserts, diagonal stalls and stops
def stripe(x,y,X,Y,z=.055,w=.093,c='fffae9'):
    a=math.atan2(Y-y,X-x)
    u=-sin(a)*w*.5;v=cos(a)*w*.5
    k.face('paint',[(x-u,y-v,z),(X-u,Y-v,z),(X+u,Y+v,z),(x+u,y+v,z)],c,ao=0)
def bays(x,y,count,dx,dy,w=2.82,drift=0,z=.056):
    for j in range(count+1):
        u=x+(0 if dx else w*j);v=y+(w*j if dx else 0)
        stripe(u,v,u+dx+(0 if dx else drift),v+dy+(drift if dx else 0),z)
        if j<count:I('wheelstop',u+.13*dx+(0 if dx else w/2+drift*.13),v+.13*dy+(w/2+drift*.13 if dx else 0),math.atan2(dy if dy else drift,dx if dx else drift)+pi/2,z=z-.016)
bays(31.99,391.33,5,6.07,0,2.63)
bays(33.12,363.38,5,5.53,0,2.98)
bays(12.15,371,9,-5.97,0)
bays(12.15,404,9,-5.97,0)
bays(-5.51,387.6,16,5.77,0)
bays(11.18,345.84,9,0,-4.33)
bays(62.99,396.86,5,-4.65,0,3.17,-2.19)
bays(90.99,421.55,6,5.66,0)
bays(60,379.86,9,0,4.06,3.12,-1.58)
bays(67.3,345.83,12,0,-4.08,3.13,2)
for x in (40.07,42.19):
    stripe(x,356,x,439,.061,.019,'908a7f')
for i in range(34):
    y=356+2.47*i
    stripe(39.98,y,42.27,y,.064,.021,'a39784')
for y in (362.63,378.68,387.8,405.66,424.87):
    rect(31.83,42.56,y,y+.38,'brickpave',.066)
rect(34.95,38.23,379,386.91,'brickpave',.064,'b2a79c')
rect(38,43.55,342,355.71,'brickpave',.068,'ca9e8b')
for i in range(4):
    for j in range(10):
        x=38.68+i*1.35;y=342.54+j*1.32
        rect(x,x+.17,y,y+.17,'paint',.078,W)
rect(35.73,40.39,342.08,345.96,'grass',.082)
post(39.76,344.98,.08,.89,.81,'536967')
post(39.76,344.98,.89,.95,.85,'93a09c')
rect(7,37.9,355.69,362.91,'grass',.045)
rect(6.1,13,362.91,370.5,'grass',.043)
rect(12.4,19,387,405.05,'grass',.047)
rect(54.18,63.65,419.99,425.09,'asphalt',.041)
rect(81.38,105.8,401.11,419.17,'grass',.046)
rect(54.14,63.78,392.14,396.55,z=.042)
rect(58,63.65,396.55,401,'asphalt',.04)
rect(54.25,58,392.1,401,z=.046)
rect(53.93,59.66,346.2,351,'brickpave',.055)
for x,y in [(55.4,355.65),(54.5,429.6),(41.15,406.8),(41.15,382.8),(41.15,358.2),(41,428.33)]:
    rect(x-1.28,x+1.39,y-2.56,y+2.36,'mulch',.074)
    # Stagger individual plants and vary crown heights across the island.
    for row in range(4):
        for j in range(8):
            u=(row-1.5)*.56
            v=(j-3.5)*.57+.14*(row%2)
            if abs(u)>.8 and abs(v)>1.89:continue
            h=plant.uniform(.51,.83)-.11*abs(u)
            I('shrub',x+u+plant.uniform(-.09,.09),y+v+plant.uniform(-.09,.09),plant.random()*6.28,(.82,.82,h),.074)
    for j in range(6):
        I('grass_clump',x+1.04,y-2+j*.77,j,plant.uniform(.45,.74),.074)
for a,b in [(348.5,358.87),(362.3,367.9)]:
    rect(58.5,60.32,a,b,'mulch',.074)
    box(58.42,58.58,a,b,.04,.21,'f1e4c4','concrete')
    for i in range(int((b-a)*1.67)):
        I('grass_clump',58.98,a+.34+i*.6,scale=1.31)
        I('croton',59.42,a+.34+i*.6,scale=.87)
for y in (353.68,356.55,358.72,360.04,361.03):post(63.97,y,.16,3.18,.069)
for y in (352.92,355.65,359.77,362.28):light(63.98,y,3.36,-1)
for x,y in [(41,427.85),(54.7,380.95),(55,344.3),(26,609),(38,365.11)]:
    I('sabal_palm',x,y,scale=1.1)
for i in range(23):
    for x,y in [(24,654+i*1.9),(24,609+i*1.27),(17,609+i*1.05)]:
        I(random.choice(['banana','shrub','bougainvillea']),x+random.uniform(-1,1),y,random.random()*6,random.uniform(.95,1.58))
for x,y in [(41.21,411.14),(40.55,352.01),(37.48,652.48),(40.96,378.96),(55.24,367.32),(54.22,427.9)]:
    pole(x,y,.04,5.65,.087)
    pole(x,y,.04,.39,.19)
    pole(x,y,.39,.72,.131)
    pole(x,y,5.61,5.76,.29)
    pole(x,y,5.75,6.11,.218,'fff3ce','light')
    pole(x,y,6.11,6.21,.31)
    for z in (3.03,4.67):line((x,y,z),(x,y-.84,z),.038,D)
    box(x-.021,x+.021,y-.79,y-.11,3.05,4.66,'ae3442','canvas')
    for s in (-1,1):text('BONITA',x+s*.03,y-.45,4.38,.55,.14,W,'arialbd',s)
# Original roadside artwork in a 260 x 400 design space, measured from top left.
def gardens_panel():
    import numpy as np
    scale=3
    Y,X=np.mgrid[:400*scale,:260*scale].astype('f')/scale
    art=np.zeros((*X.shape,3),np.uint8)
    def fill(mask,c): art[mask]=list(bytes.fromhex(c))
    def oval(x,y,w,h,c,angle=0):
        a,b=X-x,Y-y
        fill(((a*cos(angle)+b*sin(angle))/w)**2+((b*cos(angle)-a*sin(angle))/h)**2<1,c)
    def poly(c,*points):
        mask=np.zeros(X.shape,bool)
        for i,(x,y) in enumerate(points):
            u,v=points[i-1]
            if y!=v:mask^=((Y>y)!=(Y>v))&(X<x+(Y-y)*(u-x)/(v-y))
        fill(mask,c)
    fill(Y>=0,'103c34')
    oval(126,292,126,103,'236656')
    oval(156,292,82,78,'eca457')
    oval(156,292,70,66,'ffda81')
    rng=random.Random(72)
    for i in range(26):
        oval(i*11,302,18,rng.uniform(13,32),'154638')
    fill(Y>296,'277b80')
    fill(Y>339,'185462')
    for i in range(46):
        oval(rng.uniform(0,260),rng.uniform(297,400),rng.uniform(4,23),rng.uniform(.6,1.8),rng.choice(['83ceb6','439b98','f8cd85']))
    # Fan leaves
    for x,y,s in [(0,59,1),(260,61,-1),(0,278,1),(260,283,-1),(0,402,1),(260,406,-1)]:
        for j in range(9):
            a=-1.45+j*.35
            r=rng.uniform(47,93)
            def pt(t,d):return (x+s*(r*t*cos(a)-d*sin(a)),y+r*t*sin(a)+d*cos(a))
            poly(['88a64a','36744a','549541'][j%3],pt(0,0),pt(.46,7),pt(1,0),pt(.54,-3))
    # Wading flamingo with bent leg
    pink='fc7775'
    poly(pink,(87,280),(91,280),(90,344),(86,344))
    poly(pink,(97,281),(102,281),(120,310),(90,331),(88,328),(114,309))
    oval(90,272,34,19,pink,-.12)
    poly('d84255',(78,263),(39,286),(94,279))
    oval(81,271,24,10,'ffaf92',-.18)
    for t in np.linspace(0,1,90):
        oval(111+11*sin(t*6),270-57*t,5,5,pink)
    oval(114,213,12,9,'ff9a87')
    oval(118,211,2,2,'192537')
    poly('fff0bc',(123,211),(137,216),(136,226),(122,218))
    poly('162432',(131,214),(138,217),(136,229),(130,222))
    # Alligator swimming left
    oval(201,353,45,13,'7eaa49')
    poly('9cb654',(122,352),(182,340),(205,358),(137,365),(123,360))
    for i in range(5):
        u=185+i*11
        poly('779043',(u,344),(u+6,334),(u+12,345))
    oval(171,343,10,9,'a8c754')
    oval(170,341,5,4,'fadb7b')
    oval(169,341,2,4,'102632')
    oval(130,353,3,2,'223831')
    poly('133332',(123,358),(166,356),(179,351),(168,359))
    for u in range(136,166,9):poly('fff4ba',(u,357),(u+5,357),(u+3,362))
    # Rasterize font triangles before arching and outlining the words.
    def title(word,y,w,h,bow,c,outline,font):
        previous=k.S.pop('letters',None)
        k.sign_text(word,'C:/Windows/Fonts/'+font+'.ttf',h,0,W,(130,0,y),width=w)
        glyph=k.S.pop('letters')
        if previous:k.S['letters']=previous
        mask=np.zeros(X.shape,bool)
        for i in range(0,len(glyph.p),3):
            q=np.array([(x,2*y-z) for x,_,z in glyph.p[i:i+3]])
            l,t=np.floor(q.min(0)*scale).astype(int)
            r,b=np.ceil(q.max(0)*scale).astype(int)
            sl=np.s_[t:b+1,l:r+1]
            edges=[(X[sl]-x)*(q[j-1,1]-v)-(Y[sl]-v)*(q[j-1,0]-x) for j,(x,v) in enumerate(q)]
            mask[sl]|=np.all(np.array(edges)>=-1e-4,0)|np.all(np.array(edges)<=1e-4,0)
        mask=np.take_along_axis(mask,np.clip(np.rint((Y-bow*((X-130)/115)**2)*scale).astype(int),0,len(X)-1),0)
        def expand(a,d):
            for axis in (0,1):a=np.logical_or.reduce([np.roll(a,i,axis) for i in range(-d,d+1)])
            return a
        if outline:fill(expand(mask,10),outline)
        fill(expand(mask,2),c)
    for j in range(3):
        fill((Y>=20*j)&(Y<20*j+19),['bc8957','d29c63','b7814c'][j])
    title('EVERGLADES',30,237,32,0,'382215',None,'georgiab')
    title('WONDER',95,222,43,24,'ff9077','0b203c','georgiab')
    title('GARDENS',148,239,40,22,'ff9077','0b203c','georgiab')
    mat=k.atlas('Everglades',art)
    x,y=27.32,638.05
    box(x-.1,x+.1,y-1.3,y+1.3,.71,4.71,'533823')
    k.decal(mat,[(x+.116,y+a,z) for a,z in [(-1.3,.71),(1.3,.71),(1.3,4.71),(-1.3,4.71)]])
    for v in (y-1.37,y+1.37):
        pole(x,v,0,5.03,.102,'d7ad61')
        for j in range(12):
            z=.25+j*.417
            pole(x,v,z,z+.036,.116,'956739')
    for z in (.68,4.73):line((x,y-1.44,z),(x,y+1.44,z),.11,'815127')
    rect(26.48,28.12,y-1.69,y+1.69,'mulch',.05)
    for j in range(6):I('croton',27.72,y-1.36+.54*j,2*j,.75)
gardens_panel()

# Translate all northings to the common site origin once.
dx,_,dz=site['at']
for batch in k.S.values():batch.p=[(x-dx,y+dz,z) for x,y,z in batch.p]
for o in bpy.context.scene.objects:
    o.location.x-=dx
    o.location.y+=dz
k.bake_ao(8)
# Shared-vector quantization defaults to 12 bits in Blender 5.3.
from io_scene_gltf2.io.exp import meshopt
meshopt.EXP_FILTER_BITS=20
k.export(glb)
if '--' in sys.argv:
    args=sys.argv[sys.argv.index('--')+1:]
    views=json.loads((ref/'views.json').read_text())
    cams=[(v['name'],v['gx']-dx,dz-v['gz'],v['eye']-.2,v['heading'],v['hfov']) for v in views if v['name'] in args]
    k.preview(glb,work/args[0],cams)




