"""Build the swimming hero. Dimensions are in metres, with +Y up and -Z forward in engine space.

    blender -b --factory-startup --python-exit-code 1 --python tools/blender/dolphin.py
    # Optionally append -- --blend dolphin.blend --out dolphin.hero
"""
import argparse
import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Quaternion, Vector
from mathutils.bvhtree import BVHTree

HERE = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(HERE))
import hero_io
import dolphin_iris

parser = argparse.ArgumentParser()
parser.add_argument("--out", default=str(HERE.parents[1] / "assets" / "dolphin.hero"))
parser.add_argument("--blend")
args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])


def smooth(a, b, x):
    t = min(1., max(0., (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    return np.asarray(a) * (1 - t) + np.asarray(b) * t


def curve(table, x):
    """Local cubic interpolation, clamped to the profile at either end of this segment."""
    i = min(len(table) - 2, max(0, np.searchsorted(table[:, 0], x, side="right") - 1))
    w = table[i + 1, 0] - table[i, 0]
    t = np.clip((x - table[i, 0]) / w, 0., 1.)
    a, b = table[i, 1:], table[i + 1, 1:]
    before, after = table[max(0, i - 1)], table[min(len(table) - 1, i + 2)]
    da = (b - before[1:]) * w / (table[i + 1, 0] - before[0])
    db = (after[1:] - a) * w / (after[0] - table[i, 0])
    p = mix(a, b, t*t*(3-2*t)) + da*t*(1-t)**2 - db*t*t*(1-t)
    return np.clip(p, np.minimum(a, b), np.maximum(a, b))


# Each station gives half breadth, crown and belly height. The melon rises sharply behind
# the slim beak, the chest stays full under the flippers, and the peduncle narrows laterally.
BODY = np.array([
    (-2.392, .006, -.100, -.110), (-2.372, .040, -.090, -.127),
    (-2.337, .069, -.071, -.142), (-2.28, .087, -.048, -.146),
    (-2.13, .110, -.016, -.154), (-1.94, .131, .011, -.175),
    (-1.87, .151, .033, -.185), (-1.81, .182, .104, -.193), (-1.74, .224, .214, -.205),
    (-1.63, .274, .319, -.220), (-1.43, .322, .371, -.265),
    (-1.16, .372, .413, -.340), (-.79, .438, .462, -.428),
    (-.40, .470, .494, -.465), (.10, .427, .463, -.427),
    (.60, .325, .376, -.326), (1.02, .210, .254, -.263),
    (1.40, .125, .151, -.221), (1.69, .083, .081, -.166), (1.79, .095, .042, -.141),
    (1.93, .147, .018, -.122), (2.04, .201, -.007, -.103),
    (2.14, .169, -.039, -.090), (2.23, .015, -.062, -.071),
])

# Common-dolphin pelage in linear light. The thoracic patch and tail blaze interlock
# under the saddle. Delphinus' pectoral stripe leads the eye from the mouth to the hand.
CAPE = np.array([.021, .041, .080])
CROWN = np.array([.055, .111, .170])
BLUE = np.array([.280, .440, .501])
GOLD = np.array([.79, .436, .135])
IVORY = np.array([.89, .821, .680])
INK = np.array([.012, .019, .031])
# Authored neutral-medium parameters, shared with the portable OpenPBR graph.
# The real-time pass adjusts the interface reflection for immersion.
WET_COAT = .075
CORNEA_COAT = .30
TISSUE = .135
TISSUE_DEPTH = .005


def bump(x, center, scale):
    return math.exp(-((x-center) / scale)**2)


def breadth(z, e, side, width):
    flank = max(0., 1-e*e)**.48
    # Buccal pads, the eye socket, the paired melt of the melon and jaw muscle,
    # and the smooth sweep over the shoulder blade toward the lumbar groove.
    cheek = .038*bump(z, -1.55, .26)*bump(e, -.11, .33)
    orbit = -.021*bump(z,-1.38,.132)*bump(e,.117,.19)
    eyebrow = .016*bump(z,-1.38,.171)*bump(e,.303-.16*(z+1.38),.155)
    jowl = .025*bump(z,-1.71,.40)*bump(e,-.52,.22)
    melon = .012*bump(z, -1.62, .24)*bump(e, .54, .32)
    shoulder = .054*bump(z, -.78, .34)*bump(e, -.25, .49)
    loin = .024*bump(z, .47, .64)*bump(e, .21, .32)
    groove = -.020*bump(z, .46, .79)*bump(e, -.18 + .12*z, .19)
    return flank*(width + cheek + eyebrow + jowl + orbit + melon + shoulder + loin + groove) * (1 + side*.010*bump(z, -.53, .82))


def saddle_edge(z,side):
    saddle = .46 - .97*bump(z, .04, .45) + .14*bump(z,-.88,.49) + .075*math.sin(3*z+.06*side)
    return saddle + side*.014*math.sin(4.6*z)


def rakes_at(z,side):
    z0,e0,span,climb,count = (-1.08,.605,.43,-.32,3) if side > 0 else (.48,.40,.38,-.19,2)
    marks = []
    for i in range(count):
        t = min(1.,max(0.,(z-z0-i*.021)/span))
        e = e0 + climb*t + .040*math.sin(3.2*t+i*.18) - i*.045
        marks.append((e,math.sin(t*math.pi)**.68))
    return marks


def skin(z,e,side):
    saddle = saddle_edge(z,side)
    belly = -.53 - .16*bump(z,-.45,.75) + .21*bump(z,.57,.72)
    front = smooth(.19,-.17,z + (e+.08)*.24)
    warm = mix(GOLD, [.92,.725,.431], .70*smooth(.30,-.48,e))
    cool = mix(BLUE, [.60,.69,.65], .48*smooth(.3,-.45,e))
    flank = mix(cool, warm, front)
    # The shoulder flare stops at the face. Pearlescent smoke-grey runs from the
    # rostrum into a dark eye-mask, and the white throat turns up beneath it.
    cheek = mix([.61,.58,.50],[.235,.284,.298],smooth(-.62,.22,e))
    flank = mix(cheek,flank,smooth(-1.66,-.97,z+.09*e))
    pearl = mix([.73,.755,.705], IVORY, .80*bump(z,-.54,1.3))
    col = mix(pearl, flank, smooth(belly-.065,belly+.11,e))
    # Narrow silver welt through the big shoulder patch; it disappears at the waist.
    welt = bump(e, saddle-.097, .085) * (.20 + .35*bump(z,-.9,.40))
    col = mix(col, [.68,.74,.714], welt)
    cap = mix(CAPE, CROWN, .72*smooth(.29,.91,e))
    cap *= .87 + .15 * math.sin(2.3*z + e*.61)**2
    col = mix(col, cap, smooth(saddle-.067,saddle+.047,e))
    # A smoke-coloured band follows the cape. Its mottling increases toward
    # the rear of the gold patch and fades into the silver tail.
    tide = bump(e,saddle+.098,.105)*bump(z,-.02,1.15)
    col = mix(col,[.112,.204,.257],.30*tide)
    dapple = math.sin(31*z+7*e+2*math.sin(9*e)) * math.cos(44*e-6*z+side)
    patina = smooth(.28,.92,dapple)*bump(e,saddle-.20,.19)*bump(z,-.23,1.0)
    col *= 1-.12*patina
    # A second, narrow grey flame between belly and tail, characteristic of Delphinus.
    tail = smooth(.12,.52,z)*smooth(1.77,1.26,z)
    col = mix(col,[.145,.245,.296], .46 * tail * bump(e, -.33+.16*(z-.5), .065))
    plume = -.25+.29*bump(z,.84,.45)-.05*math.sin(4*z)
    col = mix(col,[.66,.72,.70], .29*tail*bump(e,plume,.107))
    # Fine, broken silver along the ventral boundary, strongest at the waist.
    col = mix(col,[.59,.62,.563], .29*bump(z,.075,.63)*bump(e,belly+.078,.052))
    # An amber orbital crescent, dark mask and a tapered bridle stripe.
    mask = bump(z,-1.38,.24)*bump(e,.10,.19)
    col = mix(col, [.055,.074,.083], .94*mask)
    stripe = bump(e,.106-.29*(z+1.38),.085)*bump(z,-1.59,.29)
    col = mix(col,[.075,.111,.126],.61*stripe)
    # Carbon-grey shadow of the orbital arch, warm cheek below the eye.
    col = mix(col,[.155,.191,.20], .46*bump(z,-1.39,.21)*bump(e,.29,.096))
    col = mix(col,[.66,.56,.40], .19*bump(z,-1.49,.29)*bump(e,-.25,.18))
    rostral = smooth(-1.92,-1.74,z)*smooth(-1.29,-1.41,z)
    col = mix(col, [.143,.166,.173], .74*rostral*bump(e,.06+(z+1.45)*.68,.092))
    run = (z + 1.37)/.57
    bridle = smooth(-.39,.08,run)*smooth(1.20,.82,run)
    bridle_edge = .10-.72*run+.07*math.sin(run*3)
    col = mix(col, [.38,.37,.314], .43*bridle*bump(e,bridle_edge-.07,.16))
    col = mix(col, [.045,.069,.088], .88*bridle*bump(e,bridle_edge,.071+.047*max(0,1-run)))
    # Soft dappling within the silvercape. A fixed pattern avoids swimming texture noise.
    glint = .5+.5*math.sin(16*z + 3*math.sin(e*9+side)) * math.sin(12*e-2.8*z+.5*side)
    col *= 1 + .115*(glint-.5)*smooth(-.4,.7,e)
    if z < -1.79:
        beak = mix([.69,.624,.473], [.121,.175,.201], smooth(-.29,.32,e))
        beak = mix(beak, [.24,.196,.168], .40*bump(z,-2.31,.13))
        col = mix(col, beak, smooth(-1.79,-1.94,z))
    for mark,strength in rakes_at(z,side):
        col = mix(col,[.52,.55,.53],.48*strength*bump(e,mark,.008))
    return col


# Height of the seamless dorsal keel above the crown and its aft sweep at the crest.
# Because its vertices grow out of the back itself, highlights turn into the fin's base.
DORSAL = np.array([
    (-.76,0,0), (-.56,.025,.005), (-.35,.117,.023), (-.19,.274,.081),
    (-.05,.472,.190), (.078,.619,.332), (.115,.637,.386), (.138,.624,.389),
    (.174,.532,.300), (.216,.411,.223), (.245,.377,.197), (.275,.329,.167),
    (.316,.257,.137), (.39,.163,.085), (.49,.077,.039), (.65,.022,.01), (.84,0,0),
])

# A longitudinal cutting plane through the shoulder and a second one through
# the tail. Their heights are lateral excursions from the existing skin. The
# lobes share all their vertices with the hull, including the mobile root.
PECTORAL = np.array([
    (-1.29,0),(-1.18,.026),(-1.065,.122),(-.94,.34),(-.832,.58),
    (-.750,.746),(-.717,.789),(-.693,.796),(-.661,.752),(-.600,.57),
    (-.52,.337),(-.437,.153),(-.351,.048),(-.245,0),
])
FLUKES = np.array([
    (1.59,0),(1.69,.019),(1.755,.085),(1.826,.285),(1.898,.533),
    (1.960,.774),(2.006,.921),(2.033,.975),(2.051,.974),(2.079,.885),
    (2.115,.635),(2.158,.377),(2.19,.181),(2.215,.048),(2.23,0),
])


bones = [
    ("body", None, (0, 0, -.85), (0, 0, .42)),
    ("loin", "body", (0, 0, .42), (0, -.04, 1.18)),
    ("peduncle", "loin", (0, -.04, 1.18), (0, -.07, 1.89)),
    ("flukes", "peduncle", (0, -.07, 1.89), (0, -.07, 2.22)),
]
for side, tag in [(1, "R"), (-1, "L")]:
    bones.extend([
        ("flipper."+tag, "body", (.33*side,-.16,-.83), (.76*side,-.34,-.42)),
        ("hand."+tag, "flipper."+tag, (.76*side,-.34,-.42), (1.12*side,-.47,-.12)),
        ("fluke."+tag, "flukes", (.19*side,-.059,1.97), (.67*side,-.05,2.23)),
        ("tip."+tag, "fluke."+tag, (.67*side,-.05,2.23), (1.12*side,-.054,2.53)),
    ])


def body_weights(z):
    for a, b, start, end in [("body", "loin", .10, .80),
                             ("loin", "peduncle", .88, 1.48),
                             ("peduncle", "flukes", 1.66, 2.07)]:
        if z <= end:
            t = smooth(start, end, z)
            return {a: 1-t, b: t}
    return {"flukes": 1.}


iris_fields = {}
vertices, colors, weights, faces, material_ids = [], [], [], [], []


def vertex(point, color, weight):
    vertices.append(np.asarray(point))
    colors.append([*color, 1.])
    weights.append(weight)
    return len(vertices)-1


def shell(stations, mat=0):
    """Closed loft with consistently outward winding, including mirrored fins."""
    centers = [np.mean([vertices[i] for i in row], axis=0) for row in stations]
    ring = stations[0]
    # A tapered tip may be oblique to its first section. Measure winding on a
    # complete interior ring, using the local axis, before emitting the shell.
    mid = len(stations)//2
    section = np.array([vertices[i] for i in stations[mid]]) - centers[mid]
    area = np.cross(section, np.roll(section, -1, axis=0)).sum(axis=0)
    reverse = np.dot(area, centers[mid+1]-centers[mid-1]) < 0
    quads = []
    for a, b in zip(stations, stations[1:]):
        for j in range(len(a)):
            k = (j+1) % len(a)
            quads.append((a[j], a[k], b[k], b[j]))
    quads += [ring[::-1], stations[-1]]
    faces.extend([q[::-1] if reverse else q for q in quads])
    material_ids.extend([mat] * len(quads))


def hull():
    rings = []
    stations = np.r_[np.arange(-2.385,-1.25,.035),np.arange(-1.248,-1.069,.009),
                     np.arange(-1.066,-.62,.026),np.arange(-.62,.69,.020),
                     np.arange(.69,1.61,.039),np.arange(1.61,2.23,.017),
                     BODY[:,0],DORSAL[:,0],PECTORAL[:,0],FLUKES[:,0]]
    # The regularly sampled patch and a profile station can describe precisely the
    # same ring a few floating-point ulps apart. Unite them before calculating normals.
    for z in np.unique(np.round(stations, 6)):
        width, crown, belly = curve(BODY, z)
        t = np.clip((z + 2.347) / 1.04, 0., 1.)
        mouth_y = -.086 - .032*math.sin(t*math.pi) + .042*t**3
        mouth_e = np.clip((2*mouth_y-crown-belly)/(crown-belly), -.8, .8)
        angle = math.asin(mouth_e)
        mouth_width = .0024 + .0035*math.sin(t*math.pi) + .0029*bump(t,.88,.13)
        line = min(.14, mouth_width / ((crown-belly)*.5*math.cos(angle)))
        # Follow the lip with five entire longitudinal edges, on both sides of the face.
        # This paints a clean crease directly into the skin from beak to cheek.
        dorsal = curve(DORSAL, z)
        arm_span = curve(PECTORAL,z)[0]
        tail_span = curve(FLUKES,z)[0]
        arm_y = -.171 - .034*(z+.76) + .013*bump(z,-.99,.16)
        arm_e = min(.45,max(-.46,(2*arm_y-crown-belly)/(crown-belly)))
        arm_depth = .211 + .048*bump(z,-.89,.24)
        tail_e = -.040 + .045*bump(z,1.90,.13)
        # More rings at the crown to resolve both sides of the narrow falcate fin.
        lower = np.linspace(-math.pi/2, angle-line*1.65, 14, endpoint=False)
        upper = np.linspace(0,1,41)
        upper = angle+line*1.65 + (math.pi/2-angle-line*1.65)*(1-(1-upper)**1.36)
        def side_rings(side):
            # Edge loops follow the two-color hourglass and old rakes exactly.
            # Without these loops a longitudinal gradient shows its triangle edges.
            edge = saddle_edge(z,side)
            pigment = [edge+d for d in (-.15,-.097,-.069,-.038,-.008,.023,.045,.065,.101)]
            run = min(1.2,max(-.39,(z+1.37)/.57))
            bridle = .10-.72*run+.07*math.sin(run*3)
            pigment.extend(bridle+d for d in (-.14,-.075,0.,.075,.14))
            for mark,strength in rakes_at(z,side):
                pigment.extend([mark-.014,mark-.006,mark,mark+.006,mark+.014])
            center = tail_e if z > 1.05 else arm_e
            width_e = .59 if z > 1.05 else arm_depth
            pigment.extend(center + d*width_e for d in (-1.35,-.98,-.70,-.46,-.28,-.14,0.,.14,.28,.46,.70,.98,1.35))
            guides = [math.asin(max(-.998,min(.998,e))) for e in pigment]
            return np.sort(np.r_[lower, angle + line*np.array([-1.65,-.8,0.,.8]), upper, guides])
        right,left = side_rings(1),side_rings(-1)
        ring = []
        for a in np.r_[right, math.pi-left[-2:0:-1]]:
            e = math.sin(a)
            side = 1 if math.cos(a) >= 0 else -1
            x = side*breadth(z, e, side, width)
            y = (crown + belly + e*(crown - belly)) / 2
            # The lower mandible slightly projects past the tip of the upper one.
            projection = smooth(-2.05,-2.32,z)*smooth(.075,-.41,e)
            zz = z - .010*projection
            # Physically roll the blade out of the upper back. Its base is broad ahead
            # of the shoulders; a small weathered nick breaks the blade's trailing edge.
            ridge = math.exp(-(abs(x)/(.052+.026*bump(z,-.22,.45)))**1.09) * max(0.,e)**6
            height = dorsal[0] * ridge
            y += height
            zz += dorsal[1] * ridge**1.20
            x += .017*math.sin(z*4+.75)*height**2
            col = skin(z,e,side)
            col = mix(col, mix(CAPE, [.125,.196,.248], .62*smooth(.12,.52,z)),
                      smooth(.025,.17,height))
            crease = smooth(1.75,.57,abs(math.asin(e)-angle)/line)*smooth(1.,.91,t)
            crease *= smooth(-2.377,-2.332,z)
            lifted = bump(math.asin(e),angle+line*2.6,max(line*1.7,.018))*smooth(1.,.82,t)
            # Sculpt a small groove and a pale raised lip on the rostrum.
            x += side*(lifted*.0038 - crease*.0081)*smooth(-2.38,-2.26,z)
            y += .0022*lifted
            y -= .0016*crease
            lip = bump(math.asin(e),angle-line*3,max(line,.015)*1.75)*smooth(1.,.81,t)
            col = mix(mix(col,[.70,.583,.449],.32*lip), [.052,.042,.044], crease*.93)
            w = body_weights(z)
            if arm_span > 0:
                # A thicker rounded leading margin narrows into the flexible trailing edge.
                across = (e-arm_e)/arm_depth
                station = min(1.,max(0.,(z+1.29)/1.045))
                r = arm_span*math.exp(-abs(across)**1.76)*(1-smooth(.83,1.,abs(e)))
                fraction = r/.796
                x += side*r
                zz += r*(.17+.60*fraction) - (z+.695)*fraction*.13
                y -= r*(.43-.055*fraction)
                y += .022*fraction*math.sin(station*math.pi) + side*.014*fraction**2
                top = smooth(-.27,.29,across)
                lower = mix([.55,.612,.617],[.33,.423,.452],smooth(.1,.92,fraction)*.69)
                upper = mix([.095,.170,.208],CAPE,.30+.52*station)
                foil = mix(lower,upper,top)
                foil = mix(foil,[.69,.70,.63],.36*smooth(.68,.97,station)*fraction)
                col = mix(col,foil,smooth(.016,.240,r))
                root = smooth(.022,.247,r)
                hand = smooth(.24,.55,r)
                tag = 'R' if side == 1 else 'L'
                w = {'body':1-root,'flipper.'+tag:root*(1-hand),'hand.'+tag:root*hand}
            if z > FLUKES[0,0]:
                # The compressed peduncle opens into a pair of hydrofoils. The aft
                # midline stays short; the scalloped inner edges describe the notch.
                across = (e-tail_e)/.66
                r = tail_span*math.exp(-abs(across)**2.15)*(1-smooth(.77,1.,abs(e)))
                frac = r/.975
                x += side*r
                zz += r*(.095+.44*frac) + .030*frac*math.sin((z-1.70)*6.)
                # The trailing lip rounds back on each side, leaving a real median
                # notch. The forward shoulders of the flukes carry more chord.
                span = abs(x)
                zz += .195*bump(span,.405,.29)*smooth(2.025,2.157,z)
                zz -= .085*bump(span,0.,.107)*smooth(2.115,2.231,z)
                zz -= .091*bump(span,.62,.33)*smooth(1.994,1.840,z)
                y += .049*math.sin(frac*math.pi) - .031*frac**2 + side*.012*frac**3
                y += .014*math.tanh(2.4*across)*bump(frac,.53,.31)*smooth(0.,.12,frac)
                station = min(1.,max(0.,(z-1.68)/.55))
                upper = mix(CROWN,CAPE,.28+.60*bump(station,.55,.40))
                lower = mix([.49,.57,.60],[.70,.73,.71],.47*bump(station,.56,.35))
                foil = mix(lower,upper,smooth(-.25,.25,across))
                foil = mix(foil,[.48,.55,.53],.55*smooth(.66,.98,station)*smooth(.22,.58,frac))
                col = mix(col,foil,smooth(.034,.238,r))
                root = smooth(.028,.30,r)
                tip = smooth(.38,.76,r)
                tag = 'R' if side == 1 else 'L'
                if root > 0:
                    for k in w: w[k] *= 1-root
                    w['fluke.'+tag] = root*(1-tip)
                    w['tip.'+tag] = root*tip
            if -1.42 < z < -.96 and e > .65:
                # A closed crescent valve recessed between unequal soft nasal pads.
                # Its groove is in the crown surface and never detaches in the sunlight.
                span = x/.086
                seal = (1 - smooth(.66,1.04,abs(span)))
                seam = -1.161+.026*(1-span*span)+.006*span
                valley = seal*bump(z,seam,.0095)
                lip = seal*bump(z,seam+.024,.017)
                cushion = (bump(x,.072,.065)+bump(x,-.072,.065))*bump(z,-1.16,.11)
                y += .009*cushion + .009*lip - .0135*valley
                col = mix(col,[.018,.036,.053],valley*.92)
                col = mix(col,[.095,.145,.163],lip*.32)
            ring.append(vertex((x,y,zz),col,w))
        rings.append(ring)
    shell(rings)


def skin_x(z, y, side=1):
    width, crown, belly = curve(BODY, z)
    return breadth(z,min(.999,max(-.999,(2*y-crown-belly)/(crown-belly))),side,width)


def sheet(rows, side):
    # A sheet in (radius, angle) on the side of the face, its normal toward the sea.
    for inner, outer in zip(rows,rows[1:]):
        for j in range(len(inner)):
            k = (j+1) % len(inner)
            q = (inner[j],outer[j],outer[k],inner[k])
            faces.append(q[::-1] if side > 0 else q)


def eye(side):
    # A single domed cornea over a painted, radially striated iris. The upper lid hangs
    # over its top edge and a fleshy ridge closes to a point at either corner.
    z0,y0 = -1.383, .074 + side*.003
    angles = np.arange(112)*math.tau/112
    def surface(u,v,lift):
        z = z0 + u*.069
        y = y0 + .037*v*(1-.35*min(1.,abs(u))**1.7) + .005*u -.003*u*u
        return side*(skin_x(z,y,side)+lift),y,z
    rings = []
    for r in np.r_[.0001,np.linspace(.025,1,38)]:
        ring = []
        for a in angles:
            u,v = r*math.cos(a), r*math.sin(a)
            # The iris is offset toward the rostrum. A narrowed dolphin pupil curves
            # upward at either end, leaving the amber iris visible below.
            ix,iy = (u+.12)*1.51, (v+.03)*1.03
            ir = math.hypot(ix,iy)
            phi = math.atan2(iy,ix)
            ray = .5+.5*math.sin(33*phi+2.7*math.sin(19*phi)+ir*7)
            fibre = .21+.46*ray+.29*bump(ir,.60,.21)
            threshold = dolphin_iris.opening(ix, iy)
            clear = smooth(-.032,.032,threshold-dolphin_iris.MID)
            pupil = np.asarray([.005,.010,.017])
            iris = pupil + np.asarray(dolphin_iris.PIGMENT)*fibre*clear
            col = mix(iris,[.015,.024,.031],smooth(.74,.92,ir))
            rim = bump(r,.94,.052)
            col = mix(col,[.050,.047,.046],.27*rim)
            col *= .74 + .26*smooth(.84,.22,v)
            # Small bright tear meniscus at the inner iris/upper lid contact.
            # The domed cornea can carry a stronger moving reflection over it.
            meniscus = bump(u,-.32,.093)*bump(v,.47,.057)
            col = mix(col,[.49,.58,.59],.72*meniscus)
            # The tiny warm inner corner and cool waterline survive a side view.
            col = mix(col,[.205,.113,.087],.74*bump(u,-.94,.13)*bump(v,0,.38))
            lift = .0014 + .011*(1-r*r)
            index = vertex(surface(u,v,lift),col,{"body":1.})
            ring.append(index)
            # Only the pigment behind the cornea moves. Preserve the lid shadow,
            # orbital rim, and the tear reflection in both material states.
            fibre *= (1-smooth(.74,.92,ir)) * (1-.27*rim) * (.74+.26*smooth(.84,.22,v))
            fibre *= (1-.72*meniscus) * (1-.74*bump(u,-.94,.13)*bump(v,0,.38))
            iris_fields[index] = (threshold, .60+.35*fibre, clear*fibre)
        rings.append(ring)
    n = len(faces)
    sheet(rings,side)
    material_ids.extend([1]*(len(faces)-n))
    cap = rings[0][::-1] if side < 0 else rings[0]
    faces.append(cap); material_ids.append(1)
    rings = []
    for t in np.linspace(0,1,13):
        ring = []
        for a in angles:
            u,v = math.cos(a), math.sin(a)
            top = smooth(-.3,.7,v)
            lift = .002*(1-t) + (.002+.005*top)*math.sin(math.pi*t) - .005*t
            spread = 1 + t*(.28+.36*top)*(.49+.51*abs(v))
            p = surface(u*spread,v*spread,lift)
            _, crown, belly = curve(BODY,p[2])
            e = (2*p[1]-crown-belly)/(crown-belly)
            col = mix([.075,.088,.092],skin(p[2],e,side),smooth(-.14,.69,t))
            col = mix(col,[.38,.32,.21],.19*bump(t,.23,.16)*(1-top))
            col *= 1 - .26*bump(t,.65,.095)*top
            ring.append(vertex(p,col,{"body":1.}))
        rings.append(ring)
    n = len(faces)
    sheet(rings,side)
    material_ids.extend([0]*(len(faces)-n))


hull()
for side in (-1, 1):
    eye(side)


bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)
mesh = bpy.data.meshes.new("Dolphin")
mesh.from_pydata([(-x, z, y) for x, y, z in vertices], [], faces)
mesh.update()
# Sample Adobe's paired wet-film masks once in rest space. The two small
# fields follow the skin through a roll in both Blender and the game.
film_fields = (("CoatCoverage", "Coat Weight"), ("CoatRoughness", "Coat Roughness"))
atlas = bpy.data.images.load(str(HERE / "dolphin-film.png"))
atlas.colorspace_settings.name = "Non-Color"
width, height = atlas.size
pixels = np.empty(width * height * 4, np.float32)
atlas.pixels.foreach_get(pixels)
pixels = pixels.reshape(height, width, 4)
x, up, length = np.asarray(vertices).T
u = np.clip((length + 2.45) / 5.1 * width - .5, 0, width - 1)
v = np.clip((.5 + np.arctan2(up, np.abs(x) + 1e-8) / np.pi) * height - .5, 0, height - 1)
i, j = u.astype(int), v.astype(int)
right, above = np.minimum(i + 1, width - 1), np.minimum(j + 1, height - 1)
du, dv = u - i, v - j
for channel, (field, _) in enumerate(film_fields):
    row = pixels[j, i, channel] * (1 - du) + pixels[j, right, channel] * du
    other = pixels[above, i, channel] * (1 - du) + pixels[above, right, channel] * du
    values = row * (1 - dv) + other * dv
    # Eye vertices share the skin's two byte slots. Their material ID selects
    # aperture and pigment in place of wet-film coverage and roughness.
    for index, ocular_fields in iris_fields.items():
        values[index] = ocular_fields[channel]
    mesh.attributes.new(field, "FLOAT", "POINT").data.foreach_set("value", values.astype(np.float32))
bpy.data.images.remove(atlas)
backing = np.zeros(len(vertices),np.float32)
for index, (_,_,painted) in iris_fields.items():
    backing[index] = painted
mesh.attributes.new("PaintedIris", "FLOAT", "POINT").data.foreach_set("value",backing)
for name, rough in [("Countershaded skin", .32), ("Eye", .13)]:
    mat = bpy.data.materials.new(name)
    if bpy.app.version < (5, 0, 0):
        mat.use_nodes = True
    nodes = mat.node_tree.nodes
    col = nodes.new("ShaderNodeVertexColor")
    col.layer_name = "Col"
    mat.node_tree.links.new(col.outputs["Color"], nodes["Principled BSDF"].inputs["Base Color"])
    bsdf = nodes["Principled BSDF"]
    roughness = nodes.new("ShaderNodeAttribute")
    roughness.attribute_name = "Rough"
    mat.node_tree.links.new(roughness.outputs["Fac"], bsdf.inputs["Roughness"])
    bsdf.inputs["IOR"].default_value = 1.37
    bsdf.inputs["Coat Weight"].default_value = CORNEA_COAT if name == "Eye" else WET_COAT
    if name != "Eye":
        bsdf.inputs["Subsurface Weight"].default_value = TISSUE
        bsdf.inputs["Subsurface Scale"].default_value = TISSUE_DEPTH
        bsdf.inputs["Subsurface Radius"].default_value = (1.,.56,.33)
        for field, socket in film_fields:
            attribute = nodes.new("ShaderNodeAttribute")
            attribute.attribute_name = field
            mat.node_tree.links.new(attribute.outputs["Fac"], bsdf.inputs[socket])
    else:
        dolphin_iris.material(mat, col.outputs["Color"], bsdf)
    bsdf.inputs["Coat Roughness"].default_value = rough*.6
    mesh.materials.append(mat)
mesh.polygons.foreach_set("material_index", np.array(material_ids, np.int32))
mesh.polygons.foreach_set("use_smooth", np.ones(len(faces), dtype=bool))
# Bake local contact occlusion and surface roughness into the interchange mesh.
# The sampled hemisphere resolves the orbital lip, fin roots and the underside of the flukes.
tree = BVHTree.FromPolygons([v.co for v in mesh.vertices],faces,all_triangles=False)
rgba = np.asarray(colors,np.float32)
rough = np.full(len(vertices),.4,dtype=np.float32)
ocular = {v for f,mat in zip(faces,material_ids) if mat == 1 for v in f}
for i,v in enumerate(mesh.vertices):
    x,y,z = vertices[i]
    n = v.normal.normalized()
    t = n.orthogonal().normalized()
    b = n.cross(t)
    contact = 0.
    for j in range(8):
        phi = j*2.39996323 + .27
        c = .14 + .74*(j+.5)/8
        d = n*c + (t*math.cos(phi)+b*math.sin(phi))*math.sqrt(1-c*c)
        hit,_,_,dist = tree.ray_cast(v.co+n*.002,d,.23)
        if hit is not None:
            contact += (1-min(dist/.23,1.))*.12
    rgba[i,3] = max(.53, 1.-contact)
    dorsal = smooth(.22,.72,y)
    grain = math.sin(13*z+3*x)*math.sin(16*y+2*z)
    rough[i] = .095 if i in ocular else .425-.051*dorsal+.033*grain+.047*smooth(.32,.85,abs(x))
mesh.color_attributes.new("Col","FLOAT_COLOR","POINT").data.foreach_set("color",rgba.ravel())
mesh.attributes.new("Rough","FLOAT","POINT").data.foreach_set("value",rough)
obj = bpy.data.objects.new("Dolphin", mesh)
bpy.context.collection.objects.link(obj)
arm = bpy.data.objects.new("Swimming rig", bpy.data.armatures.new("Swimming rig"))
bpy.context.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode="EDIT")
for name, parent, (x, y, z), (ex, ey, ez) in bones:
    b = arm.data.edit_bones.new(name)
    b.head, b.tail = (-x, z, y), (-ex, ez, ey)
    if parent:
        b.parent = arm.data.edit_bones[parent]
bpy.ops.object.mode_set(mode="OBJECT")
groups = {name: obj.vertex_groups.new(name=name) for name, *_ in bones}
for i, ws in enumerate(weights):
    for group, w in ws.items():
        if w > 0:
            groups[group].add([i], w, "REPLACE")
obj.parent = arm
obj.modifiers.new("Swimming rig", "ARMATURE").object = arm
hero_io.export(args.out, obj, arm, "dolphin", coat_attrs=[field for field, _ in film_fields])
if args.blend:
    # One repeating stroke in the native asset. Translate engine axes into each bone's
    # rest frame, so the same arc remains editable with Blender's normal pose tools.
    scene = bpy.context.scene
    scene.render.fps = 30
    scene.frame_start, scene.frame_end = 1, 144
    for frame in range(1,146,3):
        phase = (frame-1)/144*math.tau*4
        coast = smooth(.28,.94,math.sin(phase*.25))
        drive = .80*(1-.63*coast)
        def beat(lag):
            return math.sin(phase-lag)+.09*math.sin(2*(phase-lag)-.5)
        arcs = {
            "body":(-.026*drive*beat(-.8),(-1,0,0)),
            "loin":(.205*drive*beat(-.12),(-1,0,0)),
            "peduncle":(.329*drive*beat(.62),(-1,0,0)),
            "flukes":(-.39*drive*math.cos(phase-.43),(-1,0,0)),
        }
        for side,tag in [(1,"R"),(-1,"L")]:
            load = drive*math.cos(phase-.89)
            arcs["flipper."+tag]=(side*(.060*beat(.68)*drive+.09*coast),(0,1,0))
            arcs["hand."+tag]=(side*.080*coast,(0,1,0))
            arcs["fluke."+tag]=(side*(.12*load-.021),(0,1,0))
            arcs["tip."+tag]=(side*(.20*load-.024),(0,1,0))
        for name, (angle, axis) in arcs.items():
            bone = arm.pose.bones[name]
            local_axis = bone.bone.matrix_local.to_quaternion().inverted() @ Vector(axis)
            bone.rotation_quaternion = Quaternion(local_axis, angle)
            bone.keyframe_insert(data_path="rotation_quaternion", frame=frame, group=name)
    cruise = arm.animation_data.action
    cruise.name = "Swimming · cruise"

    # An in-place breach study. The spine unloads from the last downstroke
    # before the pectorals fan out. Keep the whole leap in the portrait frame.
    breach = bpy.data.actions.new("Surface · last stroke and breach")
    breach.use_fake_user = True
    arm.animation_data.action = breach
    for frame in range(1, 36):
        t = (frame - 1) / scene.render.fps
        emerged = smooth(.73, .96, t)
        effort = 1.0 - .96 * smooth(.65, 1.1, t)
        phase = 6.2*t + .7
        back = (-1, 0, 0)
        def stroke(lag):
            return effort * (math.sin(phase-lag) + .09*math.sin(2*(phase-lag)-.5))
        angles = {
            "body": [(back, -.042*stroke(-.8) + .42*smooth(.1, .78, t) - .055*emerged)],
            "loin": [(back, .205*stroke(-.12) + .12*emerged)],
            "peduncle": [(back, .345*stroke(.62) + .24*emerged)],
            "flukes": [(back, -.39*effort*math.cos(phase-.43) - .19*emerged)],
        }
        for side, tag in [(1, "R"), (-1, "L")]:
            angles["flipper."+tag] = [((0,1,0), side*(.06*stroke(.68) - .10 + .34*emerged)),
                                      ((0,0,1), -side*(.32 - .32*emerged))]
            angles["hand."+tag] = [(back, .12), ((0,1,0), side*(.08*(1.-effort) - .09))]
            load = effort*math.cos(phase-.89)
            angles["fluke."+tag] = [((0,1,0), side*(.12*load-.021))]
            angles["tip."+tag] = [((0,1,0), side*(.20*load-.024))]
        for name, rotations in angles.items():
            bone = arm.pose.bones[name]
            inverse = bone.bone.matrix_local.to_quaternion().inverted()
            pose = Quaternion()
            for axis, angle in rotations:
                pose @= Quaternion(inverse @ Vector(axis), angle)
            bone.rotation_quaternion = pose
            bone.keyframe_insert(data_path="rotation_quaternion", frame=frame, group=name)
    for name, frame in [("Last downstroke", 10), ("Melon clears the surface", 23), ("Flukes clear", 30)]:
        breach.pose_markers.new(name).frame = frame
    arm.animation_data.action = cruise
    scene.frame_set(11)

    # The viewport opens on the editable skinned mesh. Named cameras and broad
    # area lights provide renderable portraits of the same rig with no external files.
    studio = bpy.data.collections.new("Portrait lighting")
    scene.collection.children.link(studio)
    focus = Vector((0,0,.08))
    def place(data,position):
        obj = bpy.data.objects.new(data.name,data)
        studio.objects.link(obj)
        obj.location = position
        obj.rotation_euler = (focus-Vector(position)).to_track_quat("-Z","Y").to_euler()
        return obj
    def light(name,position,color,power,size,width):
        lamp = bpy.data.lights.new(name,type="AREA")
        lamp.color, lamp.energy, lamp.shape = color,power,"RECTANGLE"
        lamp.size, lamp.size_y = size,width
        place(lamp,position)
    light("Waterlight · surf",(-2.9,-2.4,4.1),(1.,.89,.70),540,4.8,1.9)
    light("Waterlight · blue fill",(1.2,-3.6,.1),(.48,.74,1.),220,3.4,2.0)
    light("Waterlight · edge",(1.3,2.7,3.2),(.62,.88,1.),610,5.3,.85)
    light("Waterlight · sand",(-2.6,.21,-1.8),(.90,.67,.43),70,3.6,2.1)
    def camera(name,position,lens):
        eye = bpy.data.cameras.new(name)
        eye.lens = lens
        return place(eye,position)
    camera("Portrait · tail quarter",(4.9,4.8,2.25),50)
    breach_camera = camera("Surface · whole breach",(-8.3,2.5,4.2),43)
    breach_camera.rotation_euler = (Vector((0.,0.,-.48)) - breach_camera.location).to_track_quat("-Z","Y").to_euler()
    scene.camera = camera("Portrait · face and flank",(-6.9,-3.1,1.6),47)
    dolphin_iris.detail_camera(scene)
    world = scene.world
    if bpy.app.version < (5,0,0):
        world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (.048,.17,.228,1)
    bg.inputs["Strength"].default_value = .48
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 40
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = 1500,900
    scene.render.resolution_percentage = 100
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == "VIEW_3D":
                space = area.spaces.active
                space.region_3d.view_distance = 6.8
                space.region_3d.view_location = (0., 0., .11)
                space.region_3d.view_rotation = Vector((-5.6, -2.1, 2.45)).to_track_quat("Z", "Y")
                space.shading.color_type = "VERTEX"
                space.overlay.show_overlays = False
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(Path(args.blend).resolve()))
