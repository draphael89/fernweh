"""Author the open branchial gallery under the eastern edge of the Choir.

blender -b -t 4 --factory-startup -P tools/blender/choir_gill.py -- \
    --blend art/blender/choir-gill.blend --study /path/to/stills

Distances are metres about the cantor. The native and game model share each
hard shell, its single opening endpoint, and the paired flutter coordinates.
"""

import argparse
import math
import struct
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

sys.dont_write_bytecode = True
DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(DIR))
import choir_ridge as ridge

reef = ridge.reef
V = np.array
PI = math.pi
sin, cos = math.sin, math.cos
ROOT = DIR.parents[1]
ORIGIN = V((-162, -201, 194))
# x, y, z of the swimming line surveyed ahead of sculpting. There is no
# modeled floor in its interior; actual basalt lies 165–230 metres below.
PATH = V(
    [
        (-135, -108, 137),
        (-140, -119, 153),
        (-147, -125, 166),
        (-152, -129, 184),
        (-157, -133, 203),
        (-157, -134, 216),
        (-149, -136, 228),
        (-137, -134, 236),
        (-129, -128, 245),
    ],
    float,
)
STONE = V((0.083, 0.103, 0.151))
GREEN = V((0.151, 0.211, 0.201))
BONE = V((0.50, 0.49, 0.38))
MOTHER = V((0.367, 0.418, 0.398))
LILAC = V((0.268, 0.199, 0.302))
UMBER = V((0.265, 0.149, 0.124))
LIGHT = V((0.561, 0.527, 0.288))
TEAL = V((0.097, 0.418, 0.377))
smooth = ridge.smooth
mix = ridge.mix


def lod(detail, studio, near, far, contact):
    return {"studio": studio, "near": near, "far": far, "collision": contact}[detail]


def line(z):
    i = min(len(PATH) - 2, max(0, int(np.searchsorted(PATH[:, 2], z) - 1)))
    t = i + (z - PATH[i, 2]) / (PATH[i + 1, 2] - PATH[i, 2])
    p = reef.curve(PATH, np.clip(t / (len(PATH) - 1), 0, 1))
    return V((p[0], p[1], z))


def axial(z):
    return 329.5 + (z - 139.0) * 1.14


def vein(z):
    return 0.43 * sin(0.117 * z) + 0.24 * cos(0.26 * z) + 0.13 * sin(0.481 * z)


# Each outer window admits real water. Only at these asymmetric folds does
# the canopy turn downward to join its three substrate-anchored buttresses.
def arches(z):
    return max(
        math.exp(-(((z - c) / w) ** 2)) * d
        for c, w, d in (
            (157.0, 5.8, 0.84),
            (184.0, 7.0, 1.0),
            (211.0, 6.2, 0.94),
            (225.0, 4.1, 0.46),
        )
    )


def vault(z, a):
    c = line(z)
    v = sin(a)
    side = -cos(a)
    width = (34.5 if side < 0 else 25.5) + 2.5 * sin(0.111 * z + 0.8 * side) + 1.9 * cos(0.069 * z)
    skew = 1.7 * sin(2 * a + 0.07 * z) + 3.3 * max(0, side) ** 1.65 * sin(0.095 * z)
    p = c + V((width * side, 0.0, skew + 3.3 * cos(a + 0.053 * z)))
    outward = side + 0.09
    amplitude = 0.82 + 0.18 * cos(0.074 * z + 1.1)
    p[1] += -27.0 + (51.5 + 4.8 * cos(0.102 * z) + 2.2 * sin(0.279 * z)) * max(0, v) ** 0.80
    p[1] += v * (1.18 * sin(4 * a + 0.11 * z) + 0.75 * cos(7 * a - 0.082 * z))
    # The eastern wing rises and fans outward on its hinge; the buried
    # western plate shares pressure with the existing distal ridge.
    local = smooth(-0.99, -0.30, side)
    d = (
        amplitude
        * V((outward * (2.0 + 3.6 * v), 1.35 + 11.2 * v**1.48, 1.75 * v + 0.9 * outward))
        * max(0.04, v) ** 0.44
    )
    return p, p + d, local


def limits(z):
    left = 0.19 + 0.14 * sin(0.13 * z + 0.7) + 0.045 * cos(0.39 * z)
    right = 2.10 + 0.77 * arches(z) + 0.08 * cos(z * 0.155)
    return left, right


def canopy_surface(z, a, side):
    p, q, w = vault(z, a)
    lo, hi = limits(z)
    origin = 0.5 * (lo + hi)
    half = (hi - lo) * 0.5
    normalized = np.clip((a - origin) / half, -1.0, 1.0)
    slope = max(0.015, (1.0 - normalized**2)) ** 0.56
    thick = (3.1 + 1.7 * (1 - sin(a)) + 0.65 * sin(0.18 * z + a)) * slope
    # Radial contact, rather than vertical extrusion, leaves a rounded turn
    # at each torn lip and keeps the roof thickness legible from underneath.
    rad = reef.normalized(V((-0.77 * cos(a), sin(a), 0.08 * sin(0.14 * z + a))))
    p += rad * side * thick
    q += rad * side * thick
    return p, q, w


def sediment(p, z, a):
    grain = reef.patina(p)
    bands = 0.5 + 0.5 * cos(0.282 * z + 1.55 * sin(0.1 * p[1] + a) + 1.1 * cos(2 * a))
    c = mix(STONE, GREEN, 0.23 + 0.33 * grain)
    return mix(c, BONE, (0.045 + 0.13 * max(0, grain)) * bands**3)


class Part(ridge.Piece):
    def join(self, rings):
        super().join(rings)
        # An explicit center fan avoids very thin triangulated ears in the
        # rounded ends of a 20-centimetre nacre lip after quantization.
        caps = self.faces[-2:]
        del self.faces[-2:]
        for cap in caps:
            ids = list(cap)
            xyz = V([self.p[i] for i in ids]).mean(axis=0)
            full = V([self.q[i] for i in ids]).mean(axis=0)
            col = V([self.rgb[i] for i in ids]).mean(axis=0)
            cn = self.place(
                xyz,
                full,
                col,
                np.mean([self.axial[i] for i in ids]),
                self.motion[ids[0]][0],
                np.mean([self.motion[i][1] for i in ids]),
                np.mean([self.finish[i] for i in ids]),
            )
            self.faces.extend((cn, i, j) for i, j in zip(ids, ids[1:] + ids[:1]))

    def place(self, p, q, c, s, kind=-1, weight=0.0, finish=0.4):
        i = self.point(p, q, c, s, finish)
        self.motion[i] = (kind, min(1.0, max(0.0, weight)))
        return i


def roof(detail):
    piece = Part("Buried operculum · continuous fenestrated outer flank", 0)
    rings = []
    for z in np.linspace(147.5, 231.5, lod(detail, 104, 69, 35, 32)):
        lo, hi = limits(z)
        row = []
        for ph in np.linspace(0, math.tau, lod(detail, 84, 50, 30, 26), endpoint=False):
            a = mix(lo, hi, 0.5 + 0.5 * cos(ph))
            # The lip is ragged in plan, so the mouth never ends in a planar cut.
            # Slope smoothly into the same station coordinates away from the two ends.
            bell = (1.0 - smooth(147.5, 156.0, z)) + smooth(221.0, 231.5, z)
            zz = z + bell * (2 * cos(2 * a + 0.4) + 1.1 * cos(4 * a + 0.75) + 0.5 * sin(7 * a))
            a = mix(*limits(zz), 0.5 + 0.5 * cos(ph))
            p, q, w = canopy_surface(zz, a, 1 if sin(ph) >= 0 else -1)
            coat = sediment(p, zz, a)
            coat = mix(coat, UMBER, 0.14 * max(0, -sin(ph)))
            row.append(piece.place(p, q, coat, axial(zz), 1, w, 0.34))
        rings.append(row)
    piece.join(rings)
    return piece


def oval_tube(piece, path, sections, sides, finish=0.4):
    """A drifting elliptical cross section on an anatomical center curve."""
    paths = [path(t) for t in np.linspace(0.0, 1.0, sections)]
    rows = []
    for i, (p, q, r1, r2, color, s, kind, weight, tilt) in enumerate(paths):
        rims = []
        for k, center in ((0, p), (1, q)):
            tangent = reef.normalized(paths[min(i + 1, sections - 1)][k] - paths[max(0, i - 1)][k])
            d = tilt - np.dot(tilt, tangent) * tangent
            if np.linalg.norm(d) < 0.02:
                d = np.cross(tangent, [0.31, 0.27, 0.83])
            across = reef.normalized(d)
            other = reef.normalized(np.cross(tangent, across))
            rims.append((center, across, other))
        row = []
        for a in np.linspace(0.0, math.tau, sides, endpoint=False):
            do = [
                center + across * r1 * cos(a) + other * r2 * sin(a)
                for center, across, other in rims
            ]
            row.append(piece.place(*do, color, s, kind, weight, finish))
        rows.append(row)
    piece.join(rows)


def foot(detail, j):
    z, side = (
        (154.0, -1),
        (174.0, -1),
        (201.0, -1),
        (222.0, -1),
        (157.0, 1),
        (184.0, 1),
        (211.0, 1),
    )[j]
    root = Part(f"Rooted septum {j + 1:02d}", 0)
    # From a deeply flared bedded root to a flexing external vault. There is
    # deliberately no span between the two feet below the swimmer's route.
    a = limits(z)[int(side > 0)]
    tip, tip_full, _ = vault(z, a)
    outward = V((side, 0, 0.0))
    ox = tip[0] + side * (9.0 + 7.0 * sin(0.93 * j))
    oz = tip[2] + 6.0 * cos(0.8 * j)
    low = min(ridge.ground(ox, oz) - 8.0, tip[1] - 26.0)

    def center(u):
        p = V(
            (
                mix(ox, tip[0], u) + side * 3.8 * sin(PI * u) ** 2,
                mix(low, tip[1] + 3.0, u) + 2.0 * sin(PI * u),
                mix(oz, tip[2], u) + (4.8 * sin(PI * u) + 1.1 * sin(3 * PI * u)) * sin(j + 1.3),
            )
        )
        # A real tapered fan runs up the moving mantle. Its last section is
        # completely enclosed inside the thick wall in both native poses.
        graft = smooth(0.69, 1.0, u)
        crown, cq, cw = vault(z + 1.8 * sin(j) * graft, a - side * 0.49 * graft)
        p += graft * (crown - tip - V((0.0, 2.5, 0.0)))
        q = p + mix(tip_full - tip, cq - crown, graft) * smooth(0.29, 1.0, u)
        width = (3.7 + 3.4 * (1 - u) ** 2 + 2.4 * smooth(0.64, 0.88, u)) * (
            0.86 + 0.2 * cos(0.95 * j)
        )
        taper = 1.0 - 0.966 * smooth(0.83, 1.0, u)
        return (
            p,
            q,
            width * taper,
            (4.7 + 4.1 * (1 - u) ** 2 + 2.0 * u**5) * taper,
            sediment(p, z, u),
            axial(z),
            1,
            cw * smooth(0.38, 1.0, u),
            outward,
        )

    oval_tube(root, center, lod(detail, 28, 17, 10, 10), lod(detail, 24, 15, 10, 10))
    return root


def knuckle(detail, j):
    z = (161.0, 185.0, 206.0, 221.0)[j]
    piece = Part(f"Fusion into the old ridge {j + 1}", 0)
    a = limits(z)[0] + 0.29
    tip, tq, w = vault(z, a)
    # Embed the heel in the original shale body, behind the open western
    # windows. A smooth socket follows the wall, never descending into the lane.
    local = line(z)
    base = V((local[0] - 50.0 - 3 * j, local[1] - 10 + 3 * j, z - 4.5))

    def join(u):
        p = mix(base, tip, u) + V((0, 4 * sin(PI * u), 3.2 * sin(PI * u)))
        q = p + mix(V((0, 4.3, 0)), tq - tip, u)
        return (
            p,
            q,
            7.0 + 3 * sin(PI * u),
            7.3 + 2 * cos(PI * u),
            sediment(p, z, u),
            axial(z),
            1,
            w * u,
            V((0, 0, 1.0)),
        )

    oval_tube(piece, join, lod(detail, 24, 13, 8, 8), lod(detail, 19, 14, 9, 9))
    return piece


# Each fan leaves a different V-shaped cutout on the inner face. Shapes
# have a fleshy root, a broad pearly base, a drooping cadmium-blue margin
# and a tapered end, like folded lamellae under an abalone shell.
LAMELLAE = (
    (153.2, 0.49, 2.55, 2.5, 1.35),
    (160.0, 0.62, 2.24, 3.8, 1.85),
    (168.1, 0.70, 2.01, 3.7, 2.05),
    (174.1, 1.05, 2.16, 2.7, 1.6),
    (181.8, 0.48, 2.57, 4.0, 1.9),
    (187.3, 0.65, 2.30, 5.1, 2.25),
    (194.2, 0.65, 2.03, 3.4, 1.7),
    (203.3, 0.68, 2.55, 5.2, 2.2),
    (208.6, 0.46, 2.70, 3.7, 1.7),
    (217.0, 0.73, 2.31, 3.9, 1.8),
    (222.8, 0.81, 2.23, 2.7, 1.5),
    (226.2, 0.95, 1.99, 2.25, 1.3),
)


def fold_spot(spec, t, v):
    z, lo, hi, fall, spread = spec
    a = mix(lo, hi, t)
    fan = max(0.075, sin(PI * t) ** 0.55)
    rake = 6.1 * (t - 0.52) + 2.5 * sin(PI * t) + 1.35 * sin(6 * t + z * 0.18)
    rib = z + rake
    zz = rib + v * fan * (spread * (1 + 0.27 * sin(7 * t + z)))
    a = min(limits(zz)[1] - 0.022, max(limits(zz)[0] + 0.022, a))
    p, q, _ = canopy_surface(zz, a, -1)
    # A thin hard rim shadows a broader fluted membrane. Pin the origin to
    # the shell and bend the unsupported trailing margin in the current.
    mobile = fan * (0.5 + 0.5 * v)
    drop = fan * (0.15 + (fall + 0.76 * cos(8 * t + z * 0.08)) * max(0.0, 0.5 + 0.5 * v) ** 1.35)
    direction = reef.normalized(V((0.42 * cos(a), -1.0, 0.13 * cos(3 * a + z))))
    p += drop * direction
    q += drop * direction + V((0.28, 2.0, 1.45)) * mobile
    return p, q, zz, mobile


def fold(detail, j):
    spec = LAMELLAE[j]
    part = Part(f"Suspended lamella {j + 1:02d}", 2)
    rows = []
    for t in np.linspace(0, 1, lod(detail, 44, 26, 14, 13)):
        row = []
        for a in np.linspace(0, math.tau, lod(detail, 22, 14, 8, 8), endpoint=False):
            u = cos(a)
            p, q, z, flex = fold_spot(spec, t, u)
            thickness = (0.14 + 0.53 * (0.5 - 0.5 * u)) * (0.25 + 0.75 * sin(PI * t) ** 0.58)
            p[1] += sin(a) * thickness
            q[1] += sin(a) * thickness
            coast = 0.38 + 0.43 * (0.5 + 0.5 * cos(22 * t + 2 * u + 0.22 * z)) ** 3
            pigment = mix(LILAC, MOTHER, coast + 0.08 * u)
            row.append(part.place(p, q, pigment, axial(z), 0, flex, 0.38 + 0.21 * flex))
        rows.append(row)
    part.join(rows)
    return part


def edging(detail):
    pearl = Part("Mother-of-pearl margins under the valves", 1)
    blood = Part("Living ribbon · one connected capillary", 3)
    for j, spec in enumerate(LAMELLAE):

        def trace(u, spec=spec, j=j):
            p, q, z, w = fold_spot(spec, u, 0.936)
            p[1] -= 0.08
            q[1] -= 0.08
            taper = 0.1 + 0.90 * max(0.0, sin(PI * u)) ** 0.53
            tint = mix(MOTHER, BONE, 0.20 + 0.3 * cos(11 * u + j) ** 2)
            return p, q, 0.24 * taper, 0.16 * taper, tint, axial(z), 0, w, V((0.0, 1.0, 0.0))

        oval_tube(pearl, trace, lod(detail, 44, 24, 12, 0), lod(detail, 8, 6, 4, 0), 0.56)

    def cord(u):
        z = mix(146.0, 232.0, u)
        a = 1.01 + 0.105 * sin(0.064 * z + 2) + 0.072 * sin(0.181 * z)
        p, q, w = canopy_surface(z, a, -1)
        p[1] -= 0.18
        q[1] -= 0.18
        taper = 0.2 + 0.8 * smooth(0, 0.06, u) * (1 - smooth(0.92, 1.0, u))
        radius = (0.21 + 0.083 * (1 + sin(0.249 * z))) * taper
        pigment = mix(TEAL, LIGHT, 0.22 + 0.30 * (0.5 + 0.5 * cos(z * 0.166)) ** 2)
        return p, q, radius * 1.2, radius, pigment, axial(z), 1, w, V((0.0, 1.0, 0.0))

    oval_tube(blood, cord, lod(detail, 137, 81, 36, 0), lod(detail, 10, 7, 5, 0), 0.68)
    for j in (1, 4, 7, 10):
        spec = LAMELLAE[j]

        # Short tributary crosses the gill rather than a second luminous hoop.
        def twig(t, spec=spec, j=j):
            u = 0.20 + 0.46 * t
            p, q, z, w = fold_spot(spec, u, 0.77)
            taper = 0.18 + 0.82 * max(0.0, sin(PI * t)) ** 0.52
            return (
                p,
                q,
                taper * 0.12,
                taper * 0.095,
                mix(TEAL, LIGHT, 0.27 + 0.13 * t),
                axial(z),
                0,
                w,
                V((0.0, 1.0, 0.0)),
            )

        oval_tube(blood, twig, lod(detail, 39, 18, 9, 0), lod(detail, 7, 5, 4, 0), 0.48)
    return pearl, blood


def banner(z, v):
    """Suspended sensory fan on the east wall, rooted in the operculum.

    Its hem crosses the swimmer's eye level, sags between pedicles and flares
    away from the open central lane. The full local stroke also unfurls it.
    """
    c = line(z)
    angle = min(limits(z)[1] - 0.20, 1.95 + 0.095 * sin(0.105 * z))
    top, open_top, _ = canopy_surface(z, angle, -1)
    # The broad fan is laced continuously to the upper gill; the eroded
    # anterior and posterior returns are shorter and double back into it.
    border = smooth(146.0, 154.0, z) * (1 - smooth(220.0, 230.0, z))
    knots = 0.5 + 0.5 * cos(0.243 * z - 0.6 * sin(0.153 * z))
    hem = c + V(
        (
            17.1 + 2.4 * sin(0.151 * z) + 1.95 * cos(0.073 * z),
            2.0 + 3.8 * knots + 0.75 * sin(0.391 * z),
            2.3 * sin(0.132 * z) + 2.1 * cos(0.091 * z),
        )
    )
    # Approach view from beneath the tongue shows the inner nacre instead of
    # a flat side wall. The double curve folds each lamina back on itself.
    depth = (0.065 + 0.935 * border) * (0.88 + 0.12 * knots)
    frond = V(
        (
            1.84 * sin(PI * v * 1.32 + 0.106 * z) * sin(PI * v),
            0.68 * cos(0.183 * z + 4 * v) * v,
            2.18 * sin(PI * v) * cos(0.193 * z + 0.61 * v),
        )
    )
    p = mix(top, hem, v * depth) + frond * border
    q = mix(open_top, hem + V((2.5 + 1.3 * knots, 3.3 + 2.8 * knots, 1.7 + 1.8 * knots)), v * depth)
    q += frond * border + V((1.55 * sin(PI * v) * border, 0, 1.15 * sin(PI * v) * knots))
    # The old operculum has steep lobes above these three foundations.
    # Seat the auricle on its inner face and give the intervening free span
    # an inward curl, keeping the roof and fan clear as the local valve opens.
    arc = max(0.0, sin(PI * v)) ** 0.72
    inward = (1.0 - v) * 1.35 + (2.85 + 2.4 * arches(z)) * arc
    tuck = V((-inward, -0.64 * inward, 0.0))
    return p + tuck, q + 1.10 * tuck, (0.10 + 0.90 * depth) * v**1.24


def veil(detail):
    sheet = Part("Fenestrated auricle · the inner eastern fan", 2)
    holes = (
        (155.3, 0.48, 2.3, 0.20),
        (163.7, 0.58, 3.4, 0.25),
        (170.3, 0.38, 1.55, 0.14),
        (177.2, 0.54, 5.2, 0.25),
        (187.8, 0.43, 2.6, 0.21),
        (198.7, 0.52, 5.1, 0.27),
        (208.6, 0.45, 2.9, 0.20),
        (216.7, 0.58, 3.1, 0.22),
        (222.8, 0.37, 1.32, 0.14),
    )
    nz = lod(detail, 138, 83, 52, 46)
    nv = lod(detail, 27, 17, 11, 10)
    sv = [
        (mix(146.8, 229.1, i / nz), 0.01 + 0.98 * j / nv)
        for i in range(nz + 1)
        for j in range(nv + 1)
    ]
    f = [
        min(
            ((z - zz + 0.69 * sin(6 * v + zz * 0.13)) / rz) ** 2
            + ((v - vv + 0.035 * sin(0.73 * z)) / rv) ** 2
            - 1.0
            for zz, vv, rz, rv in holes
        )
        for z, v in sv
    ]
    cut = {}
    out = {}
    edges = {}

    def crossing(i, j):
        key = tuple(sorted((i, j)))
        if key not in cut:
            u = np.clip(f[i] / (f[i] - f[j]), 0.025, 0.975)
            cut[key] = len(sv)
            sv.append(tuple(mix(V(sv[i]), V(sv[j]), u)))
            f.append(0.0)
        return cut[key]

    def sides(i):
        if i not in out:
            z, v = sv[i]
            p, q, w = banner(z, v)
            dz = banner(z + 0.045, v)[0] - banner(z - 0.045, v)[0]
            dv = banner(z, v + 0.002)[0] - banner(z, v - 0.002)[0]
            normal = reef.normalized(np.cross(dz, dv))
            height = (0.18 + 0.67 * (1 - v) ** 1.25) * (0.67 + 0.33 * smooth(0.0, 0.28, abs(f[i])))
            stria = 0.5 + 0.5 * sin(0.582 * z + 8.1 * v + 1.38 * sin(0.216 * z - 4.6 * v))
            color = mix(mix(LILAC, MOTHER, 0.22 + 0.34 * stria), UMBER, 0.13 * (1 - v))
            color = mix(color, BONE, 0.21 * (1 - smooth(0.0, 0.58, abs(f[i]))))
            if normal[0] > 0:
                normal *= -1
            out[i] = tuple(
                sheet.place(
                    p + k * height * normal,
                    q + k * height * normal,
                    color * (1.05 if k > 0 else 0.77),
                    axial(z),
                    0,
                    w,
                    0.56,
                )
                for k in (1, -1)
            )
        return out[i]

    def face(poly):
        sheet.faces.append(tuple(sides(i)[0] for i in poly))
        sheet.faces.append(tuple(sides(i)[1] for i in reversed(poly)))
        for a, b in zip(poly, poly[1:] + poly[:1]):
            if (b, a) in edges:
                del edges[b, a]
            else:
                edges[a, b] = 1

    for row in range(nz):
        for j in range(nv):
            a = row * (nv + 1) + j
            b = a + nv + 1
            for tri in ((a, b, b + 1), (a, b + 1, a + 1)):
                poly = []
                for i, k in zip(tri, tri[1:] + tri[:1]):
                    if f[i] >= 0:
                        poly.append(i)
                    if (f[i] < 0) != (f[k] < 0):
                        poly.append(crossing(i, k))
                if len(poly) > 2:
                    face(poly)
    for a, b in edges:
        t, u = sides(a)
        r, s = sides(b)
        sheet.faces.append((r, t, u, s))
    ridge.positive(sheet)
    return sheet


def lower_ribbons(detail):
    nerve = Part("Continuous lateral pearl line · branchial hem", 3)
    pearl = Part("Raking folds around the sensory windows", 1)

    def lower(u):
        z = mix(147.0, 229.0, u)
        p, q, w = banner(z, 0.964)
        # Offset the cord into the water along the INSIDE face; it must not
        # accidentally disappear behind the two sides of this moving fan.
        off = V((-0.51, -0.17, 0.0))
        r = (0.31 + 0.115 * (0.5 + 0.5 * cos(0.274 * z))) * (
            0.35 + 0.65 * smooth(0, 0.07, u) * (1.0 - smooth(0.93, 1, u))
        )
        t = mix(TEAL, LIGHT, 0.21 + 0.46 * (0.5 + 0.5 * cos(z * 0.112)) ** 2)
        return p + off, q + off, r, r * 0.78, t, axial(z), 0, w, V((0, 1.0, 0))

    oval_tube(nerve, lower, lod(detail, 158, 89, 45, 0), lod(detail, 11, 8, 5, 0), 0.84)

    def lead(u):
        s = mix(148.4, 147.0, u)
        a0 = 1.01 + 0.105 * sin(0.064 * 148.4 + 2) + 0.072 * sin(0.181 * 148.4)
        a1 = min(limits(s)[1] - 0.20, 1.95 + 0.095 * sin(0.105 * s))
        a = mix(a0, a1, u)
        p, q, w = canopy_surface(s, a, -1)
        end, endq, _ = banner(147.0, 0.964)
        tp, tq, _ = canopy_surface(147.0, a1, -1)
        q += (endq - tq) * u**3
        p += (end - tp) * u**3
        off = V((-0.51 * u, -0.18 - 0.17 * u - 0.49 * sin(PI * u), 0.0))
        r = 0.27 + 0.09 * sin(PI * u)
        return (
            p + off,
            q + off,
            r,
            0.72 * r,
            mix(TEAL, LIGHT, 0.45 + 0.20 * u),
            axial(s),
            1,
            w,
            V((0, 1.0, 0)),
        )

    oval_tube(nerve, lead, lod(detail, 52, 34, 15, 0), lod(detail, 9, 7, 5, 0), 0.76)
    for j, z0 in enumerate((154.1, 167.2, 182.8, 193.4, 211.1, 219.0)):

        def margin(t, z0=z0, j=j):
            z = z0 + 6.7 * t + 1.1 * sin(PI * t)
            v = 0.14 + 0.71 * t + 0.08 * sin(3.7 * t + j)
            p, q, w = banner(z, v)
            off = V((-0.53, -0.08, 0.0))
            r = (0.23 + 0.45 * (1 - t)) * (0.20 + 0.8 * max(0.0, sin(PI * t)) ** 0.6)
            return (
                p + off,
                q + off,
                r,
                r * 0.56,
                mix(MOTHER, BONE, 0.34 + 0.24 * t),
                axial(z),
                0,
                w,
                V((0.0, 1.0, 0.0)),
            )

        oval_tube(pearl, margin, lod(detail, 32, 18, 9, 0), lod(detail, 9, 6, 4, 0), 0.62)
    return nerve, pearl


def parts(detail):
    result = [roof(detail)]
    result.extend(foot(detail, j) for j in range(7))
    result.extend(knuckle(detail, j) for j in range(4))
    result.extend(fold(detail, j) for j in range(len(LAMELLAE)))
    result.append(veil(detail))
    if detail != "collision":
        result.extend(edging(detail))
        result.extend(lower_ribbons(detail))
    return result


def pack(level):
    collision = level == "collision"
    offset = 0
    blocks = []
    indices = []
    counts = []
    for part in parts(level):
        m = reef.mesh(part)
        m.calc_loop_triangles()
        p, q = np.asarray(part.p), np.asarray(part.q)
        stride = 16 if collision else 26
        block = np.zeros((len(p), stride), np.uint8)
        for j, xyz, scale in ((0, p - ORIGIN, 128), (6, q - p, 512)):
            field = np.rint(xyz * scale)
            assert np.isfinite(field).all() and abs(field).max() < 32767
            block[:, j : j + 6] = field.astype("<i2").view(np.uint8).reshape(-1, 6)
        motion = V(part.motion)
        block[:, 12] = motion[:, 0].astype(np.int8).view(np.uint8)
        block[:, 13] = np.rint(255 * motion[:, 1]).astype(np.uint8)
        ix = np.asarray([t.vertices[:] for t in m.loop_triangles])
        if not collision:
            block[:, 14:17] = reef.read_normal(m)
            m.vertices.foreach_set("co", reef.to_blender(q).ravel())
            m.update()
            block[:, 17:20] = reef.read_normal(m)
            block[:, 20:23] = np.rint(255 * np.clip(part.rgb, 0, 1)).astype(np.uint8)
            block[:, 23] = part.material * 64 + np.rint(np.asarray(part.finish) * 63).astype(
                np.uint8
            )
        block[:, -2:] = (
            np.rint(32 * np.array(part.axial)).astype("<u2").view(np.uint8).reshape(-1, 2)
        )
        v = np.rint(p[ix] * 128)
        if (np.linalg.norm(np.cross(v[:, 1] - v[:, 0], v[:, 2] - v[:, 0]), axis=1) < 0.1).any():
            raise ValueError("Collapsed triangle in " + part.name)
        blocks.append(block)
        indices.append(ix.reshape(-1) + offset)
        counts.append(ix.size)
        offset += len(p)
        bpy.data.meshes.remove(m)
    assert offset < 65536
    idx = np.concatenate(indices).astype("<u2")
    print(
        level, offset, "vertices", len(idx) // 3, "triangles", len(counts), "components", flush=True
    )
    return (
        struct.pack("<III", offset, len(idx), len(counts))
        + np.concatenate(blocks).tobytes()
        + idx.tobytes()
        + np.asarray(counts, "<u4").tobytes()
    )


def export(path):
    data = (
        b"CRDG"
        + struct.pack("<I3h", 1, *ORIGIN)
        + b"".join(pack(l) for l in ("near", "far", "collision"))
    )
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_bytes(data)
    tmp.replace(path)


def animate(control, prop, values, low, high):
    control[prop] = 0.0
    control.id_properties_ui(prop).update(min=low, max=high)
    for frame, value in values:
        control[prop] = float(value)
        control.keyframe_insert('["' + prop + '"]', frame=frame)


def local_key(obj, name, p, d, expr, ctrl, props):
    key = obj.shape_key_add(name=name, from_mix=False)
    key.value = 0.0
    key.slider_min = -2.0
    key.slider_max = 2.0
    key.data.foreach_set("co", reef.to_blender(p + d).ravel())
    if expr is None:
        return
    driver = key.driver_add("value").driver
    for var, prop in props:
        v = driver.variables.new()
        v.name = var
        v.type = "SINGLE_PROP"
        v.targets[0].id = ctrl
        v.targets[0].data_path = '["' + prop + '"]'
    driver.expression = expr


def native(opt):
    bpy.ops.wm.open_mainfile(filepath=str(ROOT / "art/blender/choir-ridge.blend"))
    scene = bpy.context.scene
    scene.name = "Inside the breathing gill"
    nearby = bpy.data.collections["03 · The rising escarpment"]
    bed = bpy.data.objects["Surveyed seed 42 canyon · metre grid"]
    water = bpy.data.objects["Water between the returner and the living flank"]
    keep = set(nearby.objects) | {bed, water}
    for o in list(scene.objects):
        if o not in keep:
            bpy.data.objects.remove(o, do_unlink=True)
    # The gill study retains the actual surrounding distal sculpt and full
    # measured terrain. Older eyes hundreds of metres away are omitted.
    for ob in nearby.objects:
        for mod in list(ob.modifiers):
            if mod.type == "NODES":
                ob.modifiers.remove(mod)
    bed.data.shape_keys.key_blocks[1].value = 0.0
    scene.collection.children.link(nearby)
    for c in list(bpy.data.collections):
        if c != nearby:
            if bed in c.objects[:]:
                c.objects.unlink(bed)
            if water in c.objects[:]:
                c.objects.unlink(water)
            bpy.data.collections.remove(c)
    nearby.name = "Original distal reef · anatomical context"
    stage = bpy.data.collections.new("Water, actual canyon and cameras")
    scene.collection.children.link(stage)
    stage.objects.link(bed)
    stage.objects.link(water)
    parts_collection = bpy.data.collections.new("Branchial gallery · authored living shell")
    parts_collection.asset_mark()
    parts_collection.asset_data.description = (
        "A two-ended gill, with open external windows, attached to the Choir's eastern escarpment."
    )
    parts_collection.asset_data.tags.new("Animated abyssal anatomy")
    scene.collection.children.link(parts_collection)
    groups = []
    for name in (
        "Continental operculum and supports",
        "Pearl margins",
        "Twelve suspended lamellae",
        "Connected capillary",
    ):
        c = bpy.data.collections.new(name)
        parts_collection.children.link(c)
        groups.append(c)
    control = bpy.data.objects.new("Respiration · current reversal", None)
    stage.objects.link(control)
    control.empty_display_type = "CIRCLE"
    control.empty_display_size = 3.0
    animate(control, "Opening", ((1, 0), (42, 0), (89, 1), (112, 1), (172, 0), (193, 0)), 0, 1)
    animate(
        control,
        "Flow",
        ((1, 0), (42, 5), (60, 3), (82, -17), (101, -21), (133, -5), (172, 0), (193, 0)),
        -21,
        17,
    )
    animate(control, "Flutter", ((1, 0), (19, 0.58), (39, 1), (125, 1), (172, 0), (193, 0)), 0, 1)
    names = (
        "Living basalt · pigment and encrustation",
        "Exposed shell · iridescent growth lamina",
        "Wet branchial tissue",
        "Inlaid blood vessels",
    )
    materials = [bpy.data.materials[n] for n in names]
    # The living inner leaf has a water-wet film and a little diffuse
    # transmission at grazing angles. Keep the enclosing shale unchanged.
    membrane = materials[2].copy()
    membrane.name = "Gill membrane · blue-violet nacre"
    materials[2] = membrane
    skin = membrane.node_tree.nodes["Principled BSDF"]
    skin.inputs["Roughness"].default_value = 0.43
    skin.inputs["Coat Weight"].default_value = 0.23
    skin.inputs["Coat Roughness"].default_value = 0.29
    skin.inputs["Subsurface Weight"].default_value = 0.12
    skin.inputs["Subsurface Scale"].default_value = 0.21
    skin.inputs["Thin Film Thickness"].default_value = 336.0
    nt = materials[3].node_tree
    bs = nt.nodes.get("Principled BSDF")
    pigment = next(n for n in nt.nodes if n.type == "VERTEX_COLOR")
    nt.links.new(pigment.outputs["Color"], bs.inputs["Emission Color"])
    bs.inputs["Emission Strength"].default_value = 0.24
    # Filaments retain the same paired waves as the movable game mask. The
    # sin(a+b) terms are split into editable native key shapes; no plugin or
    # external simulation cache is involved. At rest every offset vanishes.
    for part in parts("studio"):
        mesh = reef.mesh(part)
        mesh.materials.append(materials[part.material])
        mesh.color_attributes.new("Pigment", "FLOAT_COLOR", "POINT").data.foreach_set(
            "color", np.c_[part.rgb, np.ones(len(part.p))].astype(np.float32).ravel()
        )
        p = np.array(part.p)
        d = np.array(part.q) - p
        motion = np.array(part.motion)
        tags = motion[:, 0]
        flex = motion[:, 1]
        is_leaf = tags == 0
        for name, field in (
            ("Axial distance", part.axial),
            ("Tissue actuation", tags),
            ("Motion weight", flex),
        ):
            mesh.attributes.new(name, "FLOAT", "POINT").data.foreach_set(
                "value", np.array(field, np.float32)
            )
        ob = bpy.data.objects.new(part.name, mesh)
        groups[part.material].objects.link(ob)
        ob.shape_key_add(name="Resting gallery")
        local_key(ob, "Full pressure from the ridge · manual", p, d, None, control, ())
        opening = np.where(is_leaf, 1.0, np.where(tags == 1, flex, 0.0))
        local_key(
            ob,
            "Local valve opens",
            p,
            d * opening[:, None],
            "opening",
            control,
            (("opening", "Opening"),),
        )
        if is_leaf.any():
            phase = p @ V((0.13, 0.083, 0.051))
            direction = V(
                (0.28 * np.cos(0.51 * phase), np.full_like(phase, 0.23), np.ones_like(phase))
            ).T
            direction *= ((flex**2) * is_leaf)[:, None]
            local_key(
                ob,
                "Current bows the margin",
                p,
                direction,
                ".61*max(-1,min(1,flow/17))",
                control,
                (("flow", "Flow"),),
            )
            for i, (frequency, phasefactor, magnitude) in enumerate(
                ((2.29, 1.0, "(.085+.40*opening)*active"), (4.15, 1.8, ".10*opening*active"))
            ):
                for trig, wave, fun in (
                    ("cos", np.sin(phasefactor * phase), "cos"),
                    ("sin", np.cos(phasefactor * phase), "sin"),
                ):
                    expression = f"{magnitude}*{fun}((frame-1)*{frequency}/24)"
                    local_key(
                        ob,
                        f"Water flex {i + 1} · {trig}",
                        p,
                        direction * wave[:, None],
                        expression,
                        control,
                        (("opening", "Opening"), ("active", "Flutter")),
                    )
    scene.frame_end = 193
    scene.render.fps = 24
    for mark in list(scene.timeline_markers):
        scene.timeline_markers.remove(mark)
    for frame, label in (
        (1, "Quiet, open water through the gallery"),
        (42, "Current draws inward"),
        (89, "Counterflow lifts the valve"),
        (112, "Open branchial ranks"),
        (193, "Return to the resting shell"),
    ):
        scene.timeline_markers.new(label, frame=frame)

    def place(data, p, at):
        ob = bpy.data.objects.new(data.name, data)
        stage.objects.link(ob)
        ob.location = (p[0], -p[2], p[1])
        ob.rotation_euler = (
            (Vector((at[0], -at[2], at[1])) - ob.location).to_track_quat("-Z", "Y").to_euler()
        )
        return ob

    def camera(name, p, at, lens):
        data = bpy.data.cameras.new(name)
        data.lens = lens
        data.clip_start = 0.1
        data.clip_end = 1100.0
        return place(data, p, at)

    def lamp(name, p, at, width, height, energy, color):
        data = bpy.data.lights.new(name, "AREA")
        data.shape = "RECTANGLE"
        data.size = width
        data.size_y = height
        data.energy = energy
        data.color = color
        return place(data, p, at)

    mouth = camera("A swimmer enters the first mouth", (-131, -133, 127), (-152, -122, 195), 25.0)
    inside = camera(
        "Through the gill · returning toward the inlet",
        (-155.14, -133.75, 209.99),
        (-149.27, -117.57, 179.52),
        19.5,
    )
    outside = camera(
        "The subsidiary organ beneath the escarpment", (-72, -103, 120), (-159, -127, 191), 30.0
    )
    lamp(
        "Blue water inside the intake",
        (-128, -143, 139),
        (-151, -111, 178),
        22,
        7,
        18500,
        (0.34, 0.69, 1.0),
    )
    lamp(
        "Light through the broken eastern wall",
        (-110, -125, 184),
        (-155, -119, 187),
        21,
        35,
        30500,
        (0.21, 0.73, 0.77),
    )
    lamp(
        "A warm return on the opal face",
        (-176, -129, 189),
        (-154, -111, 181),
        11,
        4,
        6800,
        (1.0, 0.54, 0.29),
    )
    lamp(
        "Deep blue water at the outlet",
        (-133, -140, 245),
        (-157, -122, 213),
        22,
        13,
        29700,
        (0.36, 0.68, 0.96),
    )
    lamp(
        "Grazing light on the outer mantle",
        (-158, -17, 153),
        (-162, -105, 187),
        45,
        26,
        135000,
        (0.44, 0.65, 0.90),
    )
    fog = bpy.data.materials["Suspended blue water"].node_tree.nodes.get("Volume Scatter")
    if fog:
        fog.inputs["Density"].default_value = 0.0015
    scene.world.node_tree.nodes["Background"].inputs[1].default_value = 0.35
    scene.camera = inside
    scene.frame_set(1)
    scene.render.filepath = "//"
    scene.render.engine = "CYCLES"
    scene.render.threads_mode = "FIXED"
    scene.render.threads = 4
    scene.cycles.samples = 18
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 5
    scene.render.resolution_x = 1312
    scene.render.resolution_y = 748
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene["Opening the sculpt"] = (
        "Scrub the marked native timeline. The fresh gill is under Branchial gallery, the original enclosing scarp remains in its own collection. The two openings and three intervening windows are real geometry."
    )
    scene["Native deformation"] = (
        "The local reversible stroke and the flutter use editable Blender shape keys. The separate Full pressure reference represents the distant pressure wave. Metres correspond to seed 42 and the shipped CRDG gill."
    )
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == "VIEW_3D":
                space = area.spaces.active
                space.clip_end = 1200.0
                space.region_3d.view_perspective = "CAMERA"
                space.region_3d.view_camera_zoom = 12
                space.overlay.show_overlays = False
                space.shading.color_type = "VERTEX"
                space.shading.show_shadows = True
    bpy.context.preferences.filepaths.save_version = 0
    bpy.data.orphans_purge(do_recursive=True)
    if opt.blend:
        opt.blend.parent.mkdir(parents=True, exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=str(opt.blend.resolve()), compress=True)
    if opt.study:
        opt.study.mkdir(parents=True, exist_ok=True)
        if opt.quick:
            scene.cycles.samples = 4
            scene.render.resolution_percentage = 48
        for name, cam, frame in (
            ("entrance", mouth, 1),
            ("quiet", inside, 1),
            ("reverse", inside, 90),
            ("attached", outside, 98),
        ):
            scene.camera = cam
            scene.frame_set(frame)
            scene.render.filepath = str((opt.study / (name + ".png")).resolve())
            bpy.ops.render.render(write_still=True)
        if opt.blend:
            arg = sys.argv[:]
            sys.argv = sys.argv[:1]
            try:
                from oculus import asset_preview
            finally:
                sys.argv = arg
            asset_preview(parts_collection, opt.study / "reverse.png")
            scene.camera = inside
            scene.frame_set(1)
            scene.render.filepath = "//"
            scene.cycles.samples = 18
            scene.render.resolution_percentage = 100
            bpy.ops.wm.save_as_mainfile(filepath=str(opt.blend.resolve()), compress=True)


def options():
    parser = argparse.ArgumentParser()
    parser.add_argument("--asset", type=Path, default=ROOT / "assets/choir-gill.bin")
    parser.add_argument("--blend", type=Path)
    parser.add_argument("--study", type=Path)
    parser.add_argument("--quick", action="store_true")
    parser.add_argument("--studio-only", action="store_true")
    return parser.parse_args(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])


if __name__ == "__main__":
    opt = options()
    if not opt.studio_only:
        export(opt.asset)
    if opt.blend or opt.study:
        native(opt)
