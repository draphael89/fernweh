"""The Bell of Morrow. Rebuild using
blender -b --factory-startup --python-exit-code 1 --python tools/blender/bell.py
Add -- --blend /path/to/Bell.blend for the posed assembly.
"""
import sys
from math import sin, cos, pi, tau
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from porcelain import (bone, loft, orb, hoop, rings, mirror, mix_bones, finish,
                       VELVET, RUFF, BONE, GOLD, SUN, BLACK, WOOD, RED, ICE)

# The clapper is a second sun. The ten hollow sections swing clear of it
# when the bell tolls. All joints are in the same rest space as the Hart.
root = bone('body', (0, 3.68, 0), (0, 4.2, 0), None)
heart = bone('sun', (0, 2.06, -.23), (0, 3.25, -.23))
mask = bone('mask', (0, 4, 0), (0, 5.14, -.28))
wheel = bone('wheel', (0, 4.73, .68), (0, 6, .68))
loft(root, VELVET, [(0,2.9,0,.12),(0,3.04,0,.49),(0,3.56,0,.56),(0,3.92,0,.92),
                   (0,4.12,0,.47),(0,4.6,0,.16)], 3, 18, .057)
loft(root, GOLD, [(0,1.82,-.24,.06),(0,2.91,-.05,.035),(0,3.62,0,.13)], 2, 10)
for y,r,alloy in [(3.36,.67,GOLD),(3.44,.71,SUN),(3.79,.9,GOLD),(4.06,.72,GOLD)]:
    hoop(root,alloy,(0,y,0),(r,r),.041,cant=pi/2,segments=30)
orb(heart, BLACK, (0,2.06,-.23), (.62,.74,.61), 28)
hoop(heart, GOLD, (0,2.06,-.23), (.753,.86), .059)
hoop(heart, SUN, (0,2.06,-.23), (.664,.77), .024)
orb(heart, SUN, (0,2.06,-.77), (.35,.45,.122),18)
orb(heart, BLACK, (0,2.06,-.881), (.115,.355,.073),14)
orb(heart, BONE, (-.06,2.17,-.952), (.041,.041,.019),10)
for s in (-1,1):
    loft(heart, SUN, mirror(s,[(.012,2.491,-.644,.015),(.35,2.38,-.698,.031),(.64,2.06,-.4,.008),
                    (.35,1.74,-.698,.032),(.012,1.63,-.644,.015)]),3,6)

for i in range(10):
    # Shoulder, waist, sound bow, lip. The two foremost petals have been
    # chipped short, so the inner eye is visible through the slit.
    a=tau*(i+.5)/10
    angle = min(i,9-i)
    def polar(r, y, w=0):
        return (sin(a)*r+cos(a)*w,y,-cos(a)*r+sin(a)*w)
    panel=bone('leaf.'+str(i),polar(.5,3.82),polar(1,1.84))
    notch = max(0,1-angle/2.25)
    profile = [(.43,3.94,.155),(.83,3.57,.262),(.93,3.29,.291),(1.045,2.32,.34-.14*notch),
               (1.27,1.53,.40-.18*notch),(1.68,1.18,.53-.12*notch),(1.71,.91,.54),(1.53,.98,.49)]
    axis = (cos(a),0,sin(a))
    def edge(k,ratio,thick,ext=0):
        r,y,w=profile[k]
        return (*polar(r+ext,y+notch*.4*max(0,(k-2)/5),w*ratio),thick)
    loft(panel, RUFF if i%3==0 else VELVET,
         [(*polar(r,y+notch*.4*max(0,(k-2)/5)),w,.082) for k,(r,y,w) in enumerate(profile)],
         3,12,.026,lambda u,v:.47+.45*sin(v)**2+.46*cos(3*v+u),axis)
    for sign in (-1,1):
        loft(panel,GOLD,[edge(k,.94*sign,.018,.018) for k in range(7)],2,5,axis=axis)
    loft(panel,BONE,[edge(k,0,v,.088) for k,v in enumerate((.032,.097,.106,.038,.039,.138,.005))],2,7,axis=axis)
    for k,m,ext,th in [(5,GOLD,.025,.055),(6,SUN,.017,.018),(4,WOOD,.033,.036)]:
        loft(panel,m,[edge(k,t,th,ext+.081*(1.-t*t)) for t in (-1,-.5,0,.5,1)],1,6)
    for sign in (-1,1):
        loft(panel,GOLD,[edge(2,sign*.62,.018,.061),edge(3,sign*.66,.013,.067),
                        edge(4,sign*.48,.029,.098),edge(5,sign*.07,.012,.091)],2,5)
    orb(panel, ICE, polar(1.75,1.063+notch*.36),(.075,.097,.075),8)
    end=.17+.32*(i%2)+notch*.16
    loft(panel,GOLD,[(*polar(1.67,.98+notch*.3),.015),(*polar(1.69,end+.19),.019),
                     (*polar(1.7,end),.078),(*polar(1.7,end-.12),.002)],1,5)

# The face is a long, mute shell lacquered on the inside. The seams run
# from its blind eyes into the neck, like a trail left by molten gold.
orb(mask, VELVET, (0,4.76,-.08), (.59,.84,.62),20)
loft(mask, BONE, [(0,3.874,-.859,.013,.018),(0,4.16,-.80,.23,.144),
                  (0,4.54,-.63,.49,.37),(0,4.97,-.44,.59,.52),
                  (0,5.24,-.29,.54,.45),(0,5.41,-.24,.26,.26),
                  (0,5.48,-.23,.018,.033)],4,22,.014)
for s in (-1,1):
    orb(mask, BLACK, (s*.263,4.691,-.963),(.227,.073,.049),12,.29*s)
    orb(mask, SUN, (s*.244,4.682,-1.012),(.145,.018,.011),10,.29*s)
    loft(mask,GOLD,mirror(s,[(.306,4.71,-.982,.014),(.221,4.38,-.942,.018),
              (.127,4.13,-.928,.009),(.036,3.936,-.914,.022)]),3,6)
    loft(mask,GOLD,mirror(s,[(.002,4.932,-.991,.023),(.31,4.994,-.934,.06),(.58,5.052,-.541,.066),
                    (.84,5.4,-.41,.045),(.936,5.84,-.136,.003)]),3,7)
    for i in range(4):
        x,y=.5+i*.13,5.13-i*.121
        loft(mask, BONE if i%2==0 else GOLD, mirror(s,[(.4,y,-.23,.073,.124),
             (x+.14,y+.025,-.37,.083,.151),(.88+.19*i,y+.52,-.2,.052,.126),
             (1.07+.24*i,y+1.03-.11*i,.01,.006,.003)]),2,8,.063)
    # A hanging string of night stones.
    for j in range(9):
        r=.034 if j%3 else .061
        orb(mask, GOLD if j%3 else ICE,(s*.604,4.85-j*.119,-.52),(r,r,r),6)
loft(mask,GOLD,[(0,4.56,-1.035,.002),(0,4.94,-.973,.061),
                (0,5.38,-.722,.105),(0,5.93,-.48,.002)],3,8)
orb(mask,SUN,(0,5.12,-.932),(.098,.164,.089),12)

# The astronomical dial turns while the body is still.
for radius, tube, alloy in [(1.47,.048,GOLD),(1.56,.017,SUN),(1.793,.028,GOLD)]:
    hoop(wheel,alloy,(0,4.73,.68),(radius,radius),tube,segments=64)
for i in range(36):
    a = i*tau/36
    def ray(r,w):
        return (r*cos(a),4.73+r*sin(a),.68,w)
    loft(wheel, SUN if i%3==0 else GOLD,[ray(1.482,.019),ray(1.67,.056 if i%3==0 else .018),
                   ray(2.285 if i%9==0 else 1.99 if i%3==0 else 1.78,.004)],1,5)
    if i%3==0:
        orb(wheel,BONE,ray(1.691,0)[:3],(.07,.07,.07),6)

for s in (-1,1):
    side = '.L' if s<0 else '.R'
    arm = bone('arm'+side,(s*.8,3.84,0),(s*2.02,3.39,.25))
    sleeve = bone('sleeve'+side,(s*2.02,3.39,.25),(s*2.77,2.58,-.38),arm)
    hand = bone('hand'+side,(s*2.77,2.58,-.38),(s*2.82,2.026,-.64),sleeve)
    orb(arm,BLACK,(s*.939,3.813,0),(.413,.41,.425),14)
    loft(arm,BONE,mirror(s,[(.53,4.045,.02,.031),(.89,4.11,.01,.232),(1.21,3.947,.07,.229),
               (1.53,3.558,.131,.103),(1.96,3.396,.239,.185),(2.17,3.331,.271,.04)]),3,10,.14)
    orb(arm,GOLD,(s*2.016,3.384,.25),(.241,.24,.238),12)
    for i in range(8):
        # Long overlapping quills form a swept shoulder. Red lacquer within.
        t=i/7
        poles=mirror(s,[(.78,3.98-t*.46,.211,.082,.047),(1.53,4.186-t*.84,.36,.223,.098),
                      (2.013+t*.62,4.62-t*1.49,.663,.185,.051),(2.498+t*.59,5.22-t*2.53,.967,.003,.002)])
        loft(arm, VELVET if i%3 else RED,poles,3,8,.116,axis=(0,1,0))
        loft(arm,GOLD,[(x,y,z-r*.96,.014 if j<3 else .003) for j,(x,y,z,w,r) in enumerate(poles)],3,5)
    loft(sleeve,VELVET,mirror(s,[(1.93,3.425,.263,.135),(2.24,3.026,.09,.23),
               (2.568,2.743,-.23,.34),(2.8,2.551,-.407,.523),(2.715,2.602,-.374,.092)]),3,16,.085)
    loft(sleeve,GOLD,mirror(s,[(2.552,2.764,-.213,.34),(2.605,2.72,-.253,.418),
                (2.78,2.578,-.377,.515),(2.834,2.55,-.424,.536)]),2,14,.047)
    # A long-knuckled hand turned inward to shelter the heart.
    loft(hand,BONE,mirror(s,[(2.705,2.65,-.352,.14,.128),(2.746,2.412,-.578,.108,.164),
              (2.766,2.16,-.702,.141,.262),(2.758,2.00,-.757,.091,.238)]),3,10)
    for j in range(4):
        z=-.93+j*.119
        y=2.08+.11*abs(j/3-.46)
        end=1.516+.35*abs(j/3-.48)
        loft(hand,BONE,mirror(s,[(2.737,y,z,.068),(2.728,1.841,z-.054,.052),
                      (2.579,end,z-.156,.045),(2.28+j*.037,end-.22,z-.213,.002)]),2,7)
        orb(hand,GOLD,(s*2.725,1.91,z-.048),(.062,.051,.069),7)
    loft(hand,GOLD,mirror(s,[(2.74,2.351,-.781,.111),(2.536,2.202,-.961,.075),
                  (2.37,1.98,-1.087,.069),(2.193,1.928,-1.255,.006)]),2,7)
    # Wind tosses the two halves of a stole by different amounts.
    for j in range(2):
        anchor=(s*(1.08+.29*j),3.79,.375)
        mid=(s*(1.64+.51*j),2.30,1.10+j*.33)
        end=(s*(2.91+.51*j),.62+j*.43,1.94)
        first=bone('silk'+str(j)+side,anchor,mid,arm)
        last=bone('end'+str(j)+side,mid,end,first)
        def blend(t):
            return mix_bones(first,last,(t-.32)*3.3)
        for w in (-1,0,1):
            def strip(t,a):
                x=(1-t)**2*anchor[0]+2*(1-t)*t*mid[0]+t*t*end[0]
                y=(1-t)**2*anchor[1]+2*(1-t)*t*mid[1]+t*t*end[1]
                z=(1-t)**2*anchor[2]+2*(1-t)*t*mid[2]+t*t*end[2]
                shift=sin(t*9+j)*.33
                dx=(.115+.048*sin(t*8))*(w+.079*sin(a) if w else sin(a))
                return (x+s*shift+dx,y+.16*sin(t*7)+t**8*abs(dx),z+shift*.517+.014*cos(a))
            rings(blend,RED if not w else GOLD,16,6,strip)
finish('bell','The Bell of Morrow',(4,-12,3.74),(0,0,3.5))
