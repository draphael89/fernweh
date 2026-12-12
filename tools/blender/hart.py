"""The Crowned Hart. Rebuild with Blender in background mode, e.g.
blender -b -t 4 --factory-startup --python-exit-code 1 --python tools/blender/hart.py
Pass -- --blend /path/to/Hart.blend for the editable rig and materials.

The same antler prongs describe a broken halo head-on and the spires of a
submerged city in profile. The black sun between them is a separate joint.
All modelling coordinates below are metres in engine space (Y up, -Z nose).
"""
import random
import sys
from math import sin, cos, pi, tau
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from porcelain import (bone, loft, orb, hoop, mirror, mix_bones, finish,
                       VELVET, RUFF, BONE, GOLD, SUN, BLACK, WOOD, RED, ICE)

rng = random.Random(71)

# Long barrel, deep brisket, a visible tuck behind the last rib. The hip
# and shoulder mass moves with the gait, with a soft join to the barrel.
body = bone('body', (0, 1.93, .05), (0, 2.03, -.78), None)
neck = bone('neck', (0, 2.07, -.82), (0, 3.08, -1.35))
head = bone('head', (0, 3.08, -1.35), (0, 2.88, -2.08), neck)
jaw = bone('jaw', (0, 2.99, -1.68), (0, 2.65, -2.25), head)
tail = bone('tail', (0, 2.19, 1.32), (0, 1.75, 1.83))
loft(body, VELVET, [
    (0, 1.96, 1.53, .08, .12), (0, 1.96, 1.34, .44, .41),
    (0, 1.96, 1., .57, .56), (0, 1.94, .54, .48, .46),
    (0, 1.9, .17, .52, .54), (0, 1.94, -.49, .68, .73),
    (0, 2.06, -.96, .63, .78), (0, 2.02, -1.29, .42, .56),
    (0, 2.07, -1.46, .1, .17)], 4, 24, .019, lambda t,a: .62+.24*cos(2*a)+.37*t)
loft(lambda t: mix_bones(body, neck, (t-.08)*1.7), VELVET, [
    (0, 1.72, -.73, .54, .45), (0, 2.1, -.95, .67, .59),
    (0, 2.44, -1.14, .5, .52), (0, 2.86, -1.31, .38, .44),
    (0, 3.21, -1.43, .31, .34), (0, 3.32, -1.54, .18, .21)], 4, 20)
loft(tail, RUFF, [(0, 2.31, 1.27, .09), (0, 2.2, 1.59, .15),
     (0, 1.93, 1.82, .18), (0, 1.46, 2.03, .009)], 4, 12, .12)
for s in (-1, 1):
    for front in (True, False):
        leg = ('fore' if front else 'hind') + ('.L' if s < 0 else '.R')
        x = (.415 if front else .398)*s
        joints = ([(x, 2.16, -.95), (x, 1.38, -.74), (x, .84, -1.01),
                   (x, .25, -.96), (x, 0, -1.12)] if front else
                  [(x, 2.09, 1.), (x, 1.39, .76), (x, .89, 1.31),
                   (x, .245, 1.19), (x, 0, 1.04)])
        names = [leg, 'bend.'+leg, 'cannon.'+leg, 'hoof.'+leg]
        for i, name in enumerate(names):
            bone(name, joints[i], joints[i+1], names[i-1] if i else body)
        def leg_weights(t):
            k = t*8
            if k < 1.4:
                return mix_bones(body, leg, .1+k*.47)
            if k < 3.7:
                return mix_bones(leg, names[1], k-2.62)
            if k < 5.7:
                return mix_bones(names[1], names[2], k-4.6)
            return mix_bones(names[2], names[3], k-6.74)
        shape = [
            (.29, 2.57, -.74, .1, .15), (.37, 2.17, -.92, .31, .44),
            (.385, 1.76, -.85, .26, .34), (.412, 1.37, -.73, .155, .22),
            (.427, 1.13, -.92, .11, .122), (.415, .84, -1.01, .095, .113),
            (.415, .56, -.967, .062, .087), (.415, .25, -.96, .094, .105),
            (.415, .128, -1.033, .079, .098)] if front else [
            (.29, 2.41, 1.09, .11, .14), (.32, 2.04, 1.02, .31, .44),
            (.333, 1.72, .921, .305, .384), (.36, 1.38, .77, .192, .234),
            (.383, 1.16, 1.106, .136, .171), (.398, .89, 1.31, .088, .121),
            (.398, .5, 1.24, .06, .086), (.398, .245, 1.19, .09, .1),
            (.398, .126, 1.091, .078, .089)]
        loft(leg_weights, VELVET, mirror(s, shape), 3, 12, .045, lambda t,a: 1.24-.96*t)
        toe = joints[-1][2]
        for f in (-1, 1):
            loft(names[-1], BLACK, [(x+f*.04,.19,toe+.095,.046,.078), (x+f*.054,.106,toe+.03,.066,.125),
                (x+f*.065,.012,toe,.066,.145)], 2, 8)
        for height, r, mat in ((.38,.078,GOLD),(.339,.08,SUN),(.32,.09,GOLD)):
            z = -.97 if front else 1.21
            loft(names[2], mat, [(x,height+.011,z,r,.105),(x,height-.011,z,r+.005,.111)], 1, 10)

# A shaggy collar in distinct layers. Each lock has a convex root and a
# hooked tip. The silhouette points back up the neck, then down the chest.
for s in (-1, 1):
    for row in range(3):
        n = 14 - row*2
        for i in range(n):
            t = (i + rng.uniform(-.33, .33))/n
            x = .145 + .42*sin(t*pi*.8) - .067*row
            y = 1.82 + .22*row + .2*t
            z = -1.39 + 1.14*t - row*.082
            drop = .69 - .15*row + rng.uniform(-.06, .2)
            material = RUFF if row == 2 or rng.random() < .42 else VELVET
            loft(lambda u: mix_bones(neck, body, .54-.22*row), material, mirror(s, [
                (x-.09,y+.28,z,.12,.13), (x+.057,y,z-.052,.176,.148),
                (x+.168,y-drop*.38,z+.026,.114,.106),
                (x+.2+.033*sin(i),y-drop*.71,z+.17,.063,.071),
                (x+.123,y-drop,z+.325,.003,.004)]), 2, 7, .13,
                lambda u, a: .52+.78*u+.25*cos(3*a))
    for i in range(10):
        y, z = 2.1 + i*.122, -.65 - i*.069
        loft(lambda u: mix_bones(body, neck, .49 + i*.052), RUFF, mirror(s, [
            (.19,y,z,.079,.074),(.32,y+.076,z+.11,.11,.135),
            (.4,y+.091,z+.31,.068,.104),(.39,y-.13,z+.63,.002,.003)]), 2, 7, .11)
    # Flank rosettes and the broken ribs of a gilded harness.
    for i in range(5):
        z = -.54 + i*.215
        loft(body, GOLD if i == 0 else RUFF, mirror(s,[
            (.412-i*.043,2.42,z+.24,.034),(.627-i*.038,2.19,z+.04,.045),
            (.69-i*.041,1.95,z,.029),(.61-i*.038,1.71,z-.069,.007)]), 3, 6)
    for i in range(24):
        z = rng.uniform(-.15,1.025)
        y = 2.02 + .29*sin(i*8.1)
        x = .528 + .032*(z-.23)**2 - (y-1.97)**2*.75
        r = rng.uniform(.017,.054)
        orb(body, ICE if i%5 == 0 else BONE, (x*s,y,z), (.019,r*.59,r), 6)

# A long, narrow, slightly convex porcelain mask. Dark brows frame the hot
# inner eye. The two side eyes remain just visible in profile.
loft(head, BONE, [
    (0, 3.15, -1.29,.213,.216), (0,3.21,-1.54,.362,.38), (0,3.164,-1.796,.312,.305),
    (0,3.02,-1.997,.212,.229), (0,2.89,-2.19,.155,.194),
    (0,2.75,-2.339,.133,.132), (0,2.706,-2.409,.081,.073)], 3, 20, .034,
    lambda t,a: .73+.24*sin(a)+.12*cos(6*a))
loft(jaw, BLACK, [(0,3.01,-1.63,.229,.18),(0,2.81,-1.91,.169,.123),
     (0,2.66,-2.184,.105,.107),(0,2.663,-2.361,.102,.062)], 3, 12)
for s in (-1, 1):
    ear = bone('ear.L' if s < 0 else 'ear.R', (.242*s,3.32,-1.526),(.934*s,3.53,-1.452), head)
    loft(ear, VELVET, mirror(s,[(.218,3.32,-1.53,.09,.064),(.53,3.37,-1.55,.145,.132),
         (.763,3.457,-1.53,.126,.088),(.996,3.628,-1.44,.006,.006)]), 4, 10, axis=(0,1,0))
    loft(ear, RED, mirror(s,[(.328,3.314,-1.604,.015,.025),(.6,3.39,-1.643,.093,.054),
         (.823,3.51,-1.612,.015,.006)]), 3, 8, axis=(0,1,0))
    orb(head, BLACK, (.253*s,3.14,-1.942), (.131,.083,.066), 14, .53*s)
    orb(head, SUN, (.285*s,3.142,-1.986), (.074,.032,.031), 12,.56*s)
    orb(head, BLACK, (.105*s,2.756,-2.382), (.036,.061,.052), 10, .16*s)
    loft(head,GOLD,mirror(s,[(.069,3.118,-2.139,.014),(.145,3.194,-2.046,.027),
       (.246,3.264,-1.937,.051),(.399,3.35,-1.767,.02),(.436,3.5,-1.689,.001)]),3,7)
    loft(head,BLACK,mirror(s,[(.146,3.068,-2.065,.016),(.21,3.04,-2.002,.04),
       (.305,3.064,-1.84,.026),(.353,3.119,-1.69,.012)]),3,6)
    for i in range(4):
        y,z = 2.603+.056*i, -2.216+.092*i
        loft(jaw,BONE,mirror(s,[(.137,y+.054,z,.036),(.165,y-.033,z,.027),(.162,y-.138,z-.061,.002)]),2,6)
    for i in range(4):
        # Scapular feathers give way to suspended gold votives.
        loft(neck,GOLD,mirror(s,[(.02,1.98-i*.078,-1.71,.018),(.33,2.133-i*.05,-1.63,.028),
             (.459,2.353-i*.024,-1.312,.015),(.492,2.589,-1.1,.006)]),4,6)
    loft(neck,BONE,mirror(s,[(.03,2.268,-1.7,.03),(.208,2.603,-1.776,.052),
          (.21,2.882,-1.721,.019),(.242,2.962,-1.626,.004)]),4,7)
# Chest reliquary with a vertical slit. It opens wider as the animal tires.
chest = (0,2.165,-1.689)
orb(neck,BLACK,chest,(.267,.339,.116),18)
hoop(neck, GOLD, (0,2.165,-1.755),(.234,.31),.036)
orb(neck,SUN,(0,2.163,-1.796),(.129,.231,.044),18)
orb(neck,BLACK,(0,2.164,-1.839),(.027,.191,.012),12)
loft(neck,SUN,[(0,1.843,-1.79,.011),(0,1.74,-1.81,.056),(0,1.58,-1.804,.005)],2,6)
orb(head,GOLD,(0,3.398,-1.952),(.111,.194,.133),14)
orb(head,SUN,(0,3.401,-2.028),(.074,.137,.093),14)
orb(head,BLACK,(0,3.409,-2.116),(.016,.089,.016),10)

# The antlers fork around the eclipse. Asymmetry comes from the fine tips,
# the high beams are a matched pair. Fresh amber shows through the yew.
for s in (-1,1):
    crown = bone('crown.L' if s < 0 else 'crown.R', (.225*s,3.418,-1.53), (.8*s,4.22,-1.151),head)
    def horn(nodes, beam=False):
        path = mirror(s,nodes)
        loft(crown, WOOD, path, 3 if beam else 2, 12 if beam else 8, .13,
             lambda t,a: .48 + 1.6*t*t + .24*cos(5*a+2*t))
        for i in range(2 if beam else 1):
            line = [(x+s*r*.21, y+.03*i, z-r*.91, max(.001,r*(.093+.045*i))) for x,y,z,r in path]
            loft(crown, GOLD if i else SUN,line,2,5)
        orb(crown,SUN,path[-1][:3],(.023,.039,.022),6)
    horn([(.205,3.39,-1.602,.128),(.35,3.665,-1.555,.164),(.546,3.789,-1.411,.151),
          (.841,3.888,-1.307,.125),(1.181,4.191,-1.206,.111),(1.289,4.624,-1.068,.099),
          (1.18,5.066,-.91,.086),(.892,5.435,-.772,.056),(.51,5.76,-.714,.005)],True)
    horn([(.303,3.666,-1.57,.092),(.29,3.851,-1.838,.073),(.44,4.08,-2.121,.045),(.461,4.383,-2.173,.003)])
    horn([(.516,3.806,-1.384,.094),(.58,4.13,-1.61,.071),(.483,4.51,-1.577,.034),(.523,4.859,-1.53,.004)])
    horn([(.844,3.87,-1.352,.131),(1.239,3.867,-1.501,.104),(1.922,4.162,-1.418,.069),
          (2.277,4.542,-1.396,.048),(2.434,4.99,-1.216,.004)],True)
    horn([(1.151,4.157,-1.17,.098),(1.626,4.653,-.84,.075),(1.817,5.036,-.597,.048),(1.751,5.671,-.536,.004)])
    horn([(1.276,4.643,-1.101,.063),(1.,4.958,-1.429,.031),(.93,5.475,-1.515,.004)])
    horn([(1.543,4.018,-1.424,.065),(1.814,4.46,-1.672,.048),(1.79,4.883,-1.707,.003)])
    horn([(1.92,4.15,-1.434,.068),(2.39,4.261,-1.607,.036),(2.786,4.607,-1.54,.004)])
    for i in range(9):
        x,y,z = 1.143+i*.109,3.896+(i/8)**1.8*.44,-1.435
        h = .23 + .44*rng.random() if i%2 == 0 else rng.uniform(.15,.31)
        loft(crown,GOLD,mirror(s,[(x,y,z,.01),(x+.02,y-h,z-.012,.009)]),1,5)
        loft(crown, SUN if i%2 == 0 else BONE,mirror(s,[(x+.02,y-h+.06,z-.012,.004),
          (x+.02,y-h,z-.012,.026), (x,y-h-.11,z,.002)]),2,5)
eclipse = bone('eclipse',(0,4.654,-1.219),(0,5.04,-1.219),head)
orb(eclipse,BLACK,(0,4.654,-1.219),(.384,.384,.384),24)
hoop(eclipse,SUN,(0,4.654,-1.24),(.401,.401),.018,segments=62)
hoop(eclipse,GOLD,(0,4.654,-1.24),(.46,.46),.022,-1.32,.57*pi,44)
hoop(eclipse,GOLD,(0,4.654,-1.24),(.493,.493),.009,pi*.75,pi*1.4,30)
for i in range(24):
    a = tau*i/24
    def ray(r,w):
        return (cos(a)*r,4.654+sin(a)*r,-1.24,w)
    loft(eclipse, GOLD if i%3 else SUN,[ray(.495,.012),ray(.544,.028),ray(.622 if i%3 else .831,.001)],1,5)

finish('hart', 'Crowned Hart')
