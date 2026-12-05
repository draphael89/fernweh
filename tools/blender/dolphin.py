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
CAPE = np.array([.031, .058, .108])
CROWN = np.array([.070, .145, .216])
BLUE = np.array([.335, .505, .559])
GOLD = np.array([.77, .464, .168])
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
    saddle = .48 - .93*bump(z, .01, .48) + .10*bump(z,-.89,.44) + .075*math.sin(3*z+.06*side)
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
    col = mix(col, cap, smooth(saddle-.069,saddle+.063,e))
    # A second, narrow grey flame between belly and tail, characteristic of Delphinus.
    tail = smooth(.12,.52,z)*smooth(1.77,1.26,z)
    col = mix(col,[.145,.245,.296], .46 * tail * bump(e, -.33+.16*(z-.5), .065))
    # An amber orbital crescent, dark mask and a tapered bridle stripe.
    mask = bump(z,-1.38,.24)*bump(e,.10,.19)
    col = mix(col, [.107,.114,.112], .88*mask)
    # Carbon-grey shadow of the orbital arch, warm cheek below the eye.
    col = mix(col,[.155,.191,.20], .46*bump(z,-1.39,.21)*bump(e,.29,.096))
    col = mix(col,[.66,.56,.40], .19*bump(z,-1.49,.29)*bump(e,-.25,.18))
    rostral = smooth(-1.92,-1.74,z)*smooth(-1.29,-1.41,z)
    col = mix(col, [.143,.166,.173], .74*rostral*bump(e,.06+(z+1.45)*.68,.092))
    run = (z + 1.37)/.57
    bridle = smooth(-.39,.08,run)*smooth(1.20,.82,run)
    col = mix(col, [.061,.084,.101], .87*bridle*bump(e,.10-.72*run+.07*math.sin(run*3),.066+.040*max(0,1-run)))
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
    (-.73,0,0), (-.55,.027,.005), (-.35,.113,.023), (-.19,.268,.077),
    (-.05,.46,.17), (.078,.596,.287), (.115,.617,.325), (.138,.603,.333),
    (.178,.526,.286), (.229,.409,.218), (.258,.365,.189), (.279,.328,.168),
    (.316,.265,.140), (.39,.176,.094), (.49,.087,.040), (.65,.026,.01), (.84,0,0),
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
    stations = np.r_[np.arange(-2.385,-.66,.031),np.arange(-.66,.73,.016),
                     np.arange(.73,2.23,.032),BODY[:,0],DORSAL[:,0]]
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
        # More rings at the crown to resolve both sides of the narrow falcate fin.
        lower = np.linspace(-math.pi/2, angle-line*1.65, 16, endpoint=False)
        upper = np.linspace(0,1,48)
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
            ring.append(vertex((x,y,zz), col, body_weights(z)))
        rings.append(ring)
    shell(rings)


def foil(profile, style, side=1):
    # Airfoil cross-sections: rounded leading edge, thin trailing edge and a swept tip.
    rings = []
    table = np.asarray(profile)
    for span in np.linspace(table[0, 0], table[-1, 0], 34):
        base, leading, trailing, thick = curve(table, span)
        ring = []
        for a in np.arange(48) * math.tau / 48:
            chord = (1 - math.cos(a))/2
            z = leading + (trailing - leading)*chord
            cross = thick * math.sin(a) * (1.35 - .75*chord)
            if style == "flukes":
                spread = abs(span)
                tag = "R" if span > 0 else "L"
                # The two outer blades take a slight opposite set. Their thin trailing
                # edges cup and show a narrow pearl rim along the indigo upper plane.
                camber = (.020*math.sin(math.pi*chord) - .024*chord**2) * smooth(.12,.72,spread)
                p = (span, base + cross + camber + .014*span**3, z)
                wet = smooth(-.38,.35,math.sin(a))
                top = mix(CROWN,CAPE,.48*bump(chord,.33,.33)+.35*smooth(.5,.92,spread))
                col = mix([.49,.55,.55],top,wet)
                col = mix(col,[.48,.57,.553], .55*smooth(.83, .99, chord))
                flex = smooth(.04,.40,spread)
                tip = smooth(.47,.86,spread)
                w = {"flukes":1-flex,"fluke."+tag:flex*(1-tip),"tip."+tag:tip}
            else:
                # A curved leading edge and twisted tips let the pectorals trim into a turn.
                tag = "R" if side == 1 else "L"
                distal = smooth(.49,1.13,span)
                camber = (.035*math.sin(math.pi*chord) - .055*(chord-.3)) * distal
                y = base + cross + camber
                z += side*.026*distal**2
                # A broad concave fillet folds the chest surface into the pectoral.
                # In the socket the ring follows the thorax longitudinal curvature.
                # Outboard the ordinary span stations supply the narrower blade.
                socket = smooth(.69,.24,span)
                pad = skin_x(z,y,side)
                x = span + socket*(pad-.38)
                y += socket*.003 + (.032 - .059*chord)*bump(span,.42,.123)*math.sin(a)
                p = (side*x,y,z)
                wet = smooth(-.28,.40,math.sin(a))
                col = mix([.59,.596,.53], mix(CROWN,CAPE,.68*chord),wet)
                col = mix(col,[.62,.67,.621], .32*smooth(.81,.99,chord)*distal)
                _,top,bottom = curve(BODY,z)
                e = (2*y-top-bottom)/(top-bottom)
                col = mix(col,skin(z,e,side),.87*smooth(.59,.34,span))
                root = smooth(.30,.56,span)
                hand = smooth(.64,.91,span)
                w = {"body":1-root,"flipper."+tag:root*(1-hand),"hand."+tag:hand}
            ring.append(vertex(p, col, w))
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
    angles = np.arange(80)*math.tau/80
    def surface(u,v,lift):
        z = z0 + u*.069
        y = y0 + .037*v*(1-.20*u*u) + .006*u -.004*u*u
        return side*(skin_x(z,y,side)+lift),y,z
    rings = []
    for r in np.r_[.0001,np.linspace(.04,1,27)]:
        ring = []
        for a in angles:
            u,v = r*math.cos(a), r*math.sin(a)
            # The iris is offset toward the rostrum. A narrowed dolphin pupil curves
            # upward at either end, leaving the amber iris visible below.
            ix,iy = (u+.13)*1.65, (v+.025)*1.13
            ir = math.hypot(ix,iy)
            phi = math.atan2(iy,ix)
            ray = .5+.5*math.sin(33*phi+2.7*math.sin(19*phi)+ir*7)
            amber = mix([.061,.032,.019],[.37,.188,.067],.12+.57*ray+.19*bump(ir,.56,.17))
            # The iris partly disappears under the upper lid; the pupil has broad
            # curved shoulders so it remains readable in a three-quarter view.
            pupil = math.hypot(ix/.62,(iy-.31*ix*ix+.03)/.51)
            iris = mix([.005,.010,.017],amber,smooth(.88,1.10,pupil))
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
            lift = .002 + .012*(1-r*r)
            ring.append(vertex(surface(u,v,lift),col,{"body":1.}))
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
            lift = .004*(1-t) + (.003+.009*top)*math.sin(math.pi*t) - .011*t
            spread = 1 + t*(.33+.23*top)
            p = surface(u*spread,v*spread,lift)
            _, crown, belly = curve(BODY,p[2])
            e = (2*p[1]-crown-belly)/(crown-belly)
            col = mix([.105,.091,.074],skin(p[2],e,side),smooth(-.09,.80,t))
            col = mix(col,[.38,.32,.21],.19*bump(t,.23,.16)*(1-top))
            col *= 1 - .26*bump(t,.65,.095)*top
            ring.append(vertex(p,col,{"body":1.}))
        rings.append(ring)
    n = len(faces)
    sheet(rings,side)
    material_ids.extend([0]*(len(faces)-n))


hull()
fluke = [(0,-.065,1.76,2.17,.053), (.065,-.063,1.77,2.276,.059),
         (.19,-.057,1.786,2.373,.066), (.38,-.041,1.82,2.397,.060),
         (.57,-.025,1.89,2.387,.052), (.76,-.026,2.024,2.423,.040),
         (.94,-.051,2.213,2.486,.022), (1.058,-.045,2.401,2.532,.010),
         (1.13,-.025,2.525,2.541,.0025)]
foil([(-s,*row) for s,*row in reversed(fluke[1:])] + fluke, "flukes")
for side in (-1, 1):
    foil([(.205,-.175,-1.23,-.355,.121), (.358,-.186,-1.10,-.417,.094),
          (.454,-.213,-.985,-.445,.074), (.62,-.274,-.855,-.411,.061),
          (.79,-.372,-.665,-.303,.045), (.956,-.458,-.467,-.187,.027),
          (1.076,-.492,-.289,-.121,.012), (1.13,-.478,-.145,-.115,.003)], "flipper",side)
    eye(side)


# The blowhole sits on the crown above the eyes, with a slightly raised crescent lip.
blow, radii = [], []
for t in np.linspace(-1, 1, 22):
    x, z = t*.063, -1.12 + .026*(1-t*t)
    width, top, bottom = curve(BODY, z)
    y = (top+bottom + (top-bottom)*math.sqrt(1-(x/width)**2))/2
    blow.append((x, y+.001, z))
    radii.append(.003 + .004*math.sqrt(1-t*t))
# The path runs across X here, so use sections in the YZ plane.
shell([[vertex((x, y + r*.65*math.cos(a), z+r*math.sin(a)), INK, {"body": 1.})
        for a in np.arange(12)*math.tau/12] for (x, y, z), r in zip(blow, radii)])

bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)
mesh = bpy.data.meshes.new("Dolphin")
mesh.from_pydata([(-x, z, y) for x, y, z in vertices], [], faces)
mesh.update()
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
hero_io.export(args.out, obj, arm, "dolphin")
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
    arm.animation_data.action.name = "Swimming · cruise"
    scene.frame_set(11)

    # The viewport opens on the editable skinned mesh. Two named cameras and broad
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
    scene.camera = camera("Portrait · face and flank",(-6.9,-3.1,1.6),47)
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
