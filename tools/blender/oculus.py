"""Author The Oculus Below and its two articulated game meshes.

blender -b --factory-startup --python-exit-code 1 -P tools/blender/oculus.py -- \
    --blend art/blender/oculus.blend --proof /path/to/native-frames

This imagined animal borrows the muscular mantle, retractile texture and
W-shaped aperture of cuttlefish. Its single central eye and branched arms
are original fantasy anatomy. See https://pubmed.ncbi.nlm.nih.gov/23474299/.
Game and source are in metres. +Z is the face; +Y is up.
"""

import argparse
import itertools
import math
import struct
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser()
parser.add_argument("--out", type=Path, default=ROOT / "assets/oculus.bin")
parser.add_argument("--blend", type=Path)
parser.add_argument("--proof", type=Path)
parser.add_argument("--quick", action="store_true")
options = parser.parse_args(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])
TAU = math.tau
EYE = np.array((0.0, 1.0, 5.0))
RADIUS = 2.78
SKIN, WEB, IRIS, PUPIL, LIGHT, SHELL, CORNEA = range(7)
INK = (0.015, 0.021, 0.034)
WINE = (0.128, 0.053, 0.070)
TEAL = (0.097, 0.24, 0.228)
NACRE = (0.45, 0.36, 0.25)
PEARL = (0.65, 0.57, 0.402)
MANTLE_MOTION = (0, 0.0, 0.0, 0.31)
MATS = (
    "Chromatophore skin",
    "Thin mantle web",
    "Ridged iridophores",
    "Corneal window",
    "Photocytes",
    "Horn and suction rims",
    "Corneal film",
)


def mix(a, b, t):
    return np.asarray(a) * (1 - t) + np.asarray(b) * t


def unit(v):
    return np.asarray(v) / max(1e-15, np.linalg.norm(v))


def ramp(a, b, x):
    v = max(0.0, min(1.0, (x - a) / (b - a)))
    return v * v * (3 - 2 * v)


def bump(v):
    return math.exp(-v * v)


def curve(points, t):
    points = np.asarray(points)
    v = min(1.0, max(0.0, t)) * (len(points) - 1)
    i = min(len(points) - 2, int(v))
    u = v - i
    a, b = points[i : i + 2]
    p = points[max(0, i - 1)]
    q = points[min(i + 2, len(points) - 1)]
    return mix(a, b, u * u * (3 - 2 * u)) + 0.5 * u * (1 - u) * ((1 - u) * (b - p) - u * (q - a))


def derivative(fn, t):
    return unit(fn(min(1.0, t + 0.001)) - fn(max(0.0, t - 0.001)))


def grid(t, near, far, studio):
    return {"near": near, "far": far, "studio": studio}[t]


class Part:
    def __init__(self, name, tissue):
        self.name = name
        self.tissue = tissue
        self.p = []
        self.color = []
        self.response = []
        self.motion = []
        self.faces = []

    def vert(self, p, color, r, motion=MANTLE_MOTION):
        self.p.append(np.asarray(p))
        self.color.append(color)
        self.response.append(r)
        self.motion.append(motion)
        return len(self.p) - 1

    def face(self, ids, n):
        a, b, c = (self.p[k] for k in (ids[0], ids[1], ids[-1]))
        self.faces.append(
            tuple(reversed(ids)) if np.dot(np.cross(b - a, c - a), n) < 0 else tuple(ids)
        )

    def strips(self, rows, normal, closed=False):
        for i, (a, b) in enumerate(itertools.pairwise(rows)):
            for j in range(len(a) if closed else len(a) - 1):
                k = (j + 1) % len(a)
                self.face((a[j], a[k], b[k], b[j]), normal(i, j))

    def mesh(self, materials):
        p = np.asarray(self.p, dtype=np.float32)[:, [0, 2, 1]].copy()
        p[:, 1] *= -1
        m = bpy.data.meshes.new(self.name)
        m.from_pydata(p, [], self.faces)
        m.update()
        m.polygons.foreach_set("use_smooth", np.ones(len(m.polygons), bool))
        rgba = np.column_stack((np.clip(self.color, 0, 1), np.ones(len(p)))).astype(np.float32)
        m.color_attributes.new("Pigment", "FLOAT_COLOR", "POINT").data.foreach_set(
            "color", rgba.ravel()
        )
        m.attributes.new("Response", "FLOAT", "POINT").data.foreach_set(
            "value", np.asarray(self.response, np.float32)
        )
        motion = np.asarray(self.motion, np.float32)
        for k, label in enumerate(("Branch", "Arm flex", "Hood opening", "Phase")):
            m.attributes.new(label, "FLOAT", "POINT").data.foreach_set(
                "value", np.ascontiguousarray(motion[:, k])
            )
        m.materials.append(materials[self.tissue])
        return m


# Mantle outline, from the narrow posterior blade to the wide cranial collar.
BODY = np.array(
    [
        [-18.9, 0.10, 0.17, 1.05],
        [-17.9, 1.8, 1.23, 1.22],
        [-15.8, 3.9, 2.77, 1.53],
        [-12.4, 5.7, 3.91, 1.75],
        [-7.7, 7.05, 4.68, 1.90],
        [-3.8, 7.52, 4.94, 1.69],
        [-0.55, 6.84, 4.78, 1.11],
        [1.58, 5.76, 4.30, 0.70],
        [2.70, 5.43, 4.06, 0.72],
    ]
)


def mantle(t, a):
    z, width, h, mid = curve(BODY, t)
    cs = math.cos(a)
    sn = math.sin(a)
    ridge = 0.5 + 0.5 * math.cos(41 * t + 2.9 * abs(cs) + 0.41 * math.sin(4 * a))
    relief = (0.17 * ridge**5 + 0.13 * math.sin(11 * a + t * 13) ** 3) * math.sin(
        math.pi * t
    ) ** 0.7
    xx = (width + relief) * cs
    yy = mid + h * sn + 0.56 * max(0.0, sn) ** 7 * math.sin(math.pi * t) + relief * sn
    zz = z + 0.14 * math.cos(2 * a + 0.41) * math.sin(math.pi * t)
    return np.array((xx, yy, zz))


def pigment(t, a):
    v = math.sin(a)
    crest = (0.5 + 0.5 * math.cos(41 * t + 2.9 * abs(math.cos(a)) + 0.41 * math.sin(4 * a))) ** 5
    vein = 0.5 + 0.5 * math.sin(17 * a - 26 * t + 1.05 * math.sin(a * 7 + t * 13))
    wash = 0.22 + 0.38 * (0.5 + 0.5 * math.cos(2 * a + t * 6)) + 0.17 * vein
    c = mix((0.041, 0.043, 0.077), (0.21, 0.094, 0.104), wash)
    c = mix(c, (0.063, 0.190, 0.199), 0.42 * crest + 0.31 * bump((v - 0.04) / 0.62) * vein)
    c = mix(c, (0.305, 0.239, 0.231), 0.22 * (1 - v) * (0.36 + 0.64 * vein))
    c = mix(c, (0.37, 0.297, 0.199), crest * 0.28)
    return c


def main_body(detail):
    m = Part("Vaulted mantle and chromatophore fields", SKIN)
    nr = grid(detail, 32, 12, 89)
    ns = grid(detail, 30, 13, 78)
    rows = []
    for t in np.linspace(0, 1, nr):
        row = []
        for j in range(ns):
            a = TAU * j / ns
            row.append(
                m.vert(
                    mantle(t, a),
                    pigment(t, a),
                    0.39 + 0.11 * math.sin(a) ** 2,
                    (0, 0.045 + 0.08 * (1 - t), 0, 0.31),
                )
            )
        rows.append(row)
    m.strips(rows, lambda i, j: (math.cos(TAU * j / ns), math.sin(TAU * j / ns), -0.16), True)
    m.face(rows[0], (0, 0, -1))
    return m


def aperture(a):
    # A pinched horizontal aperture under heavy asymmetric lids.
    cs, sn = math.cos(a), math.sin(a)
    x = 2.43 * cs
    y = 1.0 + 1.88 * sn * (0.89 + 0.11 * abs(sn)) + 0.085 * cs
    return np.array((x, y, 5.0 + math.sqrt(max(0.03, RADIUS**2 - x * x - (y - 1.0) ** 2))))


def facial(t, a):
    outer = mantle(1.0, a)
    inner = aperture(a)
    p = mix(outer, inner, t)
    cs, sn = math.cos(a), math.sin(a)
    # Raised supraorbital arches overhang a recessed furrow near the limbus.
    z = (1.05 + 0.97 * max(0, sn) + 0.24 * cs) * math.sin(math.pi * t) ** 0.77
    z += 0.15 * math.sin(23 * a + 3.1 * t) * math.sin(math.pi * t) ** 2
    p[2] += z
    p[1] += 0.41 * max(0, sn) * math.sin(math.pi * t) - 0.20 * max(0, -sn) * t * (1 - t)
    return p


def facial_color(t, a):
    sn = math.sin(a)
    furrows = (0.5 + 0.5 * math.sin(23 * a + t * 4.4 + 0.62 * math.sin(a * 9))) ** 3
    base = mix(pigment(1.0, a), (0.19, 0.133, 0.138), 0.44 * math.sin(math.pi * t))
    base = mix(base, TEAL, (0.18 + 0.30 * furrows) * math.sin(math.pi * t))
    base = mix(
        base,
        (0.31, 0.244, 0.18),
        0.24 * furrows * (0.34 + 0.66 * max(0, sn)) * math.sin(math.pi * t),
    )
    return mix(base, (0.020, 0.020, 0.030), ramp(0.77, 0.97, t) * 0.88)


def head(detail):
    m = Part("Orbit and folded facial hood", SKIN)
    rows = []
    nr = grid(detail, 10, 5, 23)
    ns = grid(detail, 64, 20, 144)
    for t in np.linspace(0, 1, nr):
        row = []
        for j in range(ns):
            a = TAU * j / ns
            row.append(m.vert(facial(t, a), facial_color(t, a), 0.36 + 0.11 * math.sin(a * 5) ** 2))
        rows.append(row)
    m.strips(rows, lambda *_: (0, 0, 1), True)
    return m


def pupil_xy(a):
    x = 1.57 * math.cos(a)
    u = x / 1.57
    # Paired shallow notches in an uneven, partially dilated cuttlefish slit.
    middle = 0.245 * math.cos(2 * math.pi * u + 0.18) - 0.097 * math.cos(math.pi * u) + 0.055 * u
    return np.array([x, 1.0 + middle + 0.56 * math.sin(a) * (0.93 + 0.10 * u)])


def globe(x, y):
    return EYE[2] + math.sqrt(max(0.01, RADIUS**2 - x * x - (y - 1.0) ** 2))


def optical(t, a):
    # Stromal strands twist and bifurcate between the pigment frill and limbus.
    skew = (
        0.038 * math.sin(t * math.pi) * (math.sin(a * 7 + 0.93) + 0.47 * math.sin(t * 4 - a * 11))
    )
    w = a + skew
    xy = mix(aperture(w)[:2], pupil_xy(w), t)
    fiber = 0.5 + 0.5 * math.cos(
        39 * a + 1.9 * math.sin(8 * a) + 4.2 * t + 0.65 * math.sin(t * 8 + 13 * a)
    )
    depth = (
        -0.21
        - 0.05 * math.sin(t * math.pi)
        + (0.079 * fiber**3 + 0.048 * math.sin(13 * a + 5 * t)) * math.sin(math.pi * t)
    )
    return np.r_[xy, globe(*xy) + depth]


def iris_color(t, a):
    brush = 1.9 * math.sin(7 * a + 1.3 * t) + 0.98 * math.sin(a * 11.0 + 4.3 * t)
    fibres = 0.5 + 0.5 * math.cos(53 * a + brush + 5.8 * t + 1.2 * math.sin(t * 8 - a * 8))
    split = 0.5 + 0.5 * math.cos(28 * a - 4.2 * t + 1.81 * math.sin(7 * a + t * 6))
    banks = 0.5 + 0.5 * math.sin(4 * a + 0.5 + 1.6 * t)
    amber = mix(
        (0.075, 0.037, 0.033), (0.66, 0.254, 0.044), 0.22 + 0.56 * fibres**0.73 + 0.21 * split
    )
    mica = (0.5 + 0.5 * math.sin(17 * a + t * 12.3 + 2 * math.sin(6 * a))) ** 7
    amber = mix(amber, (0.90, 0.69, 0.258), (0.24 + 0.65 * fibres) * mica * bump((t - 0.52) / 0.39))
    crypt = (0.5 + 0.5 * math.cos(31 * a + 3 * t + 2.3 * math.sin(7 * a))) ** 8
    amber = mix(
        amber, (0.034, 0.093, 0.092), (0.49 * crypt + 0.18 * (1 - fibres)) * bump((t - 0.50) / 0.38)
    )
    green = (0.37 + 0.60 * banks) * ramp(0.68, 0.12, t)
    amber = mix(amber, (0.061, 0.306, 0.247), green)
    amber = mix(amber, (0.006, 0.026, 0.032), ramp(0.20 + 0.045 * math.sin(a * 5), 0.045, t) * 0.98)
    return mix(amber, (0.040, 0.023, 0.028), 0.78 * ramp(0.82, 1.0, t))


def lens_xy(a, r):
    return mix(EYE[:2], aperture(a)[:2], r)


def lens_z(x, y):
    r = min(1.0, math.sqrt((x / 2.43) ** 2 + ((y - 1) / 1.88) ** 2))
    return globe(x, y) + 0.038 + 0.28 * (1 - r * r) ** 1.7


def lens(detail):
    p = Part("Convex corneal tear film", CORNEA)
    rows = []
    ns = grid(detail, 72, 24, 146)
    radii = np.linspace(0.02, 1.0, grid(detail, 10, 5, 19))
    for r in radii:
        row = []
        for j in range(ns):
            a = TAU * j / ns
            x, y = lens_xy(a, r)
            row.append(
                p.vert((x, y, lens_z(x, y)), (0.095, 0.184, 0.194), 0.092, (0, 0.0, 1 - r, j / ns))
            )
        rows.append(row)
    p.strips(rows, lambda *_: (0, 0, 1), True)
    p.face(rows[0], (0, 0, 1))
    return p


def lid_surface(a, v):
    taper = math.sin(a) ** 0.62
    cs = math.cos(a)
    u = 0.45 + 0.09 * cs + 0.034 * math.sin(4 * a)
    root = facial(u, a)
    tip = aperture(a)
    tip[0] *= 1 - 0.051 * taper
    tip[1] -= (0.31 + 0.14 * cs + 0.18 * bump((a - 2.37) / 0.49)) * taper
    tip[2] = lens_z(*tip[:2]) + 0.08
    q = mix(root, tip, v)
    q[2] += (0.53 + 0.30 * taper) * math.sin(math.pi * v) ** 0.8
    q[1] += (0.22 + 0.21 * cs) * math.sin(v * math.pi) * taper
    return q


def lower_lid_surface(a, v):
    taper = math.sin(a) ** 0.70
    cs = math.cos(a)
    angle = -a
    root = facial(0.51 + 0.09 * cs + 0.056 * math.sin(3 * a), angle)
    tip = aperture(angle)
    tip[0] *= 1 - 0.026 * taper
    tip[1] += (0.12 + 0.09 * cs + 0.07 * math.sin(a * 3)) * taper
    tip[2] = lens_z(*tip[:2]) + 0.085
    q = mix(root, tip, v)
    q[2] += (0.27 + 0.16 * taper) * math.sin(math.pi * v) ** 0.86
    q[1] -= 0.13 * math.sin(math.pi * v) * taper
    return q


def heavy_lid(detail, upper=True):
    fold = Part(
        "Overhanging irregular palpebral hood" if upper else "Retractile lower lid and wet margin",
        SKIN,
    )
    nr = grid(detail, 41, 14, 95)
    nv = grid(detail, 7, 4, 17)
    rows = []
    for v in np.linspace(0, 1, nv):
        row = []
        for i, a in enumerate(np.linspace(0.0015, math.pi - 0.0015, nr)):
            p = lid_surface(a, v) if upper else lower_lid_surface(a, v)
            wrinkle = (0.5 + 0.5 * math.sin(13 * a + v * 6 + 2.2 * math.sin(4 * a - v))) ** 2
            c = mix((0.054, 0.041, 0.066), (0.212, 0.105, 0.105), 0.31 + 0.42 * wrinkle)
            c = mix(c, (0.173, 0.295, 0.260), 0.28 * wrinkle * bump((v - 0.6) / 0.32))
            c = mix(c, (0.041, 0.071, 0.071), 0.73 * ramp(0.73, 0.97, v))
            c = mix(c, (0.077, 0.109, 0.109), (0.24 + 0.14 * wrinkle) * ramp(0.72, 1.0, v))
            row.append(
                fold.vert(
                    p,
                    c,
                    0.38 + 0.09 * wrinkle - 0.10 * ramp(0.80, 1.0, v),
                    (11 if upper else 12, 0.0, v, a / math.pi),
                )
            )
        rows.append(row)
    fold.strips(rows, lambda *_: (0, 0.31, 1.0))
    return fold


def eye(detail):
    iris = Part("Iridophore crypts and verdigris limbus", IRIS)
    black = Part("W-shaped aperture and polished cornea", PUPIL)
    ns = grid(detail, 112, 36, 256)
    nr = grid(detail, 10, 4, 24)
    rows = []
    for t in np.linspace(0, 1, nr):
        row = []
        for j in range(ns):
            a = TAU * j / ns
            row.append(
                iris.vert(
                    optical(t, a), iris_color(t, a), 0.235 + 0.12 * (1 - t), (0, 0.0, t, j / ns)
                )
            )
        rows.append(row)
    iris.strips(rows, lambda *_: (0, 0, 1), True)
    rows = []
    for r in np.linspace(0.025, 1.0, grid(detail, 5, 3, 13)):
        row = []
        for j in range(ns):
            a = TAU * j / ns
            xy = mix(EYE[:2] + [0, 0.04], pupil_xy(a), r)
            delta = xy - EYE[:2]
            p = np.r_[xy, 5 + math.sqrt(RADIUS**2 - np.dot(delta, delta)) - 0.232 - 0.035 * (1 - r)]
            c = mix((0.004, 0.008, 0.016), (0.031, 0.026, 0.043), r**6 * 0.6)
            row.append(black.vert(p, c, 0.114, (0, 0.0, 1.0, j / ns)))
        rows.append(row)
    black.strips(rows, lambda *_: (0, 0, 1), True)
    black.face(rows[0], (0, 0, 1))
    return [iris, black, lens(detail), heavy_lid(detail), heavy_lid(detail, False)]


# Ten different silhouettes, from muscular crown attachment to club or curled tip.
ARM_PATHS = [
    [
        (-3.9, 1.8, 2.1),
        (-7.6, 2.4, 3.9),
        (-10.8, 4.0, 6.8),
        (-13.6, 6.8, 9.8),
        (-17.5, 7.9, 12.7),
        (-19.0, 6.8, 15),
        (-17.5, 5.3, 16.8),
    ],
    [
        (4.0, 1.6, 2.0),
        (7.9, 2.1, 3.5),
        (11.0, 3.2, 7.0),
        (14.0, 5.4, 9.2),
        (14.7, 7.3, 11.9),
        (12.9, 8.3, 12.4),
        (11.9, 7.7, 11.5),
    ],
    [
        (-4.6, -0.2, 1.6),
        (-8.2, -1.9, 3.2),
        (-12.8, -2.4, 5.4),
        (-18.8, -0.5, 5.0),
        (-23.5, 0.8, 8.5),
        (-24.0, 1.5, 11.6),
    ],
    [
        (4.8, -0.4, 1.4),
        (8.4, -1.2, 3.6),
        (12.5, -2.5, 5.1),
        (16.0, -1.4, 7.0),
        (20.3, 1.2, 6.8),
        (23.0, 0.9, 5.4),
    ],
    [
        (-3.9, -1.7, 2.0),
        (-5.7, -3.6, 4.8),
        (-7.2, -5.4, 8.7),
        (-10.0, -4.5, 12.8),
        (-13.7, -3.6, 14.1),
        (-16.8, -4.8, 17.6),
    ],
    [
        (4.0, -1.7, 2.1),
        (6.0, -3.8, 5.0),
        (8.1, -5.4, 8.3),
        (11.6, -5.8, 11.9),
        (15.0, -3.4, 14.1),
        (17.1, -3.1, 13.2),
    ],
    [
        (-2.5, -2.3, 3.0),
        (-3.8, -4.4, 6.0),
        (-3.9, -6.0, 9.6),
        (-2.7, -6.8, 13.2),
        (-3.6, -6.1, 15.6),
        (-6.1, -5.7, 15.5),
        (-6.8, -5.8, 14.0),
    ],
    [
        (2.7, -2.4, 2.8),
        (3.9, -4.8, 5.3),
        (4.1, -6.2, 9.4),
        (3.2, -7.3, 13.4),
        (4.9, -7.5, 16.2),
        (6.9, -6.2, 17.8),
    ],
    [
        (-1.7, -2.9, 2.0),
        (-2.8, -5.7, 4.6),
        (-4.8, -7.9, 8.1),
        (-6.2, -8.4, 13.5),
        (-6.8, -7.4, 19.1),
        (-8.5, -5.9, 23.3),
        (-9.1, -6.1, 25.0),
    ],
    [
        (1.75, -2.6, 2.0),
        (3.2, -5.9, 4.4),
        (5.9, -7.8, 7.8),
        (7.1, -8.7, 12.5),
        (8.8, -7.9, 17.7),
        (10.2, -5.9, 21.1),
        (11.0, -4.5, 24.3),
    ],
]
RADII = (1.48, 1.55, 1.45, 1.52, 1.41, 1.55, 1.24, 1.3, 0.91, 0.90)
SPLITS = {
    1: (0.58, 0.82),
    2: (0.63,),
    3: (0.52, 0.76),
    4: (0.60, 0.82),
    5: (0.56, 0.80),
    6: (0.65,),
    7: (0.53,),
    8: (0.56, 0.76),
}
A = np.array


def arm_curve(b, t):
    return curve(ARM_PATHS[b - 1], t)


def arm_frame(b, t):
    d = derivative(lambda q: arm_curve(b, q), t)
    # Suction rows face forwards/upwards and rotate around the club as it twists.
    seed = A([-0.17 * (1 if b % 2 else -1), 0.55, 1.0])
    n = unit(seed - d * np.dot(seed, d))
    e = unit(np.cross(d, n))
    twist = 0.27 * math.sin(t * 6 + b * 0.8) + (0.26 if b % 2 else -0.26) * t
    return math.cos(twist) * n + math.sin(twist) * e, math.cos(twist) * e - math.sin(twist) * n, d


def arm_r(b, t):
    base = RADII[b - 1] * (max(0, 1 - t) ** (0.80 if b <= 8 else 1.13)) + 0.045
    if b > 8:
        base += 0.64 * bump((t - 0.842) / 0.096) + 0.21 * bump((t - 0.75) / 0.19)
    return base * (1 + 0.044 * math.sin(34 * t + b) * math.sin(math.pi * t))


def arm_motion(b, t, flex=0):
    return (b, t, flex, (b * 0.61803399) % 1)


def arm_skin(b, t, a):
    top = math.cos(a)
    stripe = (
        0.5 + 0.5 * math.sin(t * 55.0 + 2.65 * math.cos(a) + 0.56 * math.sin(t * 19 + b))
    ) ** 3
    c = mix(
        (0.057, 0.054, 0.090),
        (0.249, 0.117, 0.121),
        0.24 + 0.55 * (0.5 + 0.5 * math.sin(a * 1.76 + t * 7 + b * 0.63)),
    )
    c = mix(c, (0.123, 0.258, 0.247), 0.39 * stripe * (0.5 + 0.5 * math.sin(a + 0.4)))
    c = mix(c, (0.309, 0.231, 0.189), 0.47 * ramp(0.26, 0.97, top))
    return mix(c, (0.059, 0.077, 0.113), 0.29 * t)


def disc(part, center, n, rz, rx, ns, style, motion):
    n = unit(n)
    axis = A([0.0, 1.0, 0.0]) if abs(n[1]) < 0.90 else A([1.0, 0.0, 0.0])
    ex = unit(np.cross(axis, n))
    ey = np.cross(n, ex)
    rows = []
    for radius, lift, col, r in style:
        row = []
        for j in range(ns):
            ang = TAU * j / ns
            p = center + radius * (rz * math.cos(ang) * ex + rx * math.sin(ang) * ey) + n * lift
            row.append(part.vert(p, col, r, motion))
        rows.append(row)
    part.strips(rows, lambda *_: n, True)
    part.face(rows[-1], n)


def tube(part, path, radius, nr, ns, color, motion):
    rows = []
    frames = []
    centers = []
    for i, t in enumerate(np.linspace(0, 1, nr)):
        p = path(t)
        centers.append(p)
        axis = derivative(path, t)
        if not frames:
            a = np.cross(axis, [0, 1, 0] if abs(axis[1]) < 0.91 else [1, 0, 0])
        else:
            last = frames[-1][0]
            a = last - axis * np.dot(last, axis)
        e = unit(a)
        f = unit(np.cross(axis, e))
        frames.append((e, f))
        row = []
        r = radius(t)
        for j in range(ns):
            ang = TAU * j / ns
            row.append(
                part.vert(
                    p + r * (e * math.cos(ang) + f * math.sin(ang)), color(t, ang), 0.39, motion(t)
                )
            )
        rows.append(row)
    part.strips(rows, lambda i, j: part.p[rows[i][j]] - centers[i], True)
    part.face(rows[-1], derivative(path, 1.0))


def arms(detail):
    skin = Part("Eight brachial crowns and two feeding clubs", SKIN)
    tips = Part("Bifurcating distal arms", SKIN)
    suckers = Part("Raised acetabular rims and muscular cups", SHELL)
    nr = grid(detail, 24, 10, 51)
    ns = grid(detail, 9, 5, 17)
    for b in range(1, 11):
        rows = []
        centers = []
        for t in np.linspace(0, 1, nr):
            p = arm_curve(b, t)
            n, e, _ = arm_frame(b, t)
            r = arm_r(b, t)
            row = []
            centers.append(p)
            for j in range(ns):
                a = TAU * j / ns
                flat = math.cos(a)
                q = p + r * (
                    e * math.sin(a) * (1.13 if b > 8 and t > 0.73 else 1.0)
                    + n * flat * (0.77 + 0.06 * math.sin(a) ** 2)
                )
                row.append(skin.vert(q, arm_skin(b, t, a), 0.43 - 0.098 * t, arm_motion(b, t)))
            rows.append(row)
        skin.strips(
            rows, lambda i, j, centers=centers, rows=rows: skin.p[rows[i][j]] - centers[i], True
        )
        skin.face(rows[-1], arm_frame(b, 1.0)[2])
        if b in SPLITS:
            for k, start in enumerate(SPLITS[b]):
                sign = 1 if b % 2 == 0 else -1
                origin = arm_curve(b, start)
                n, e, d = arm_frame(b, start)
                spread = 4.0 + 2.3 * math.sin(b * 7.0 + k) ** 2
                path = np.array(
                    [
                        origin,
                        origin + 1.8 * d + 0.78 * e * sign,
                        origin + 3.5 * d + spread * 0.67 * e * sign + 1.45 * n,
                        origin
                        + (3.6 + k * 0.4) * d
                        + spread * e * sign
                        + (3.1 if b < 5 else 1.6) * n,
                        origin + 3.25 * d + (spread + 0.5) * e * sign + (4.6 if b < 5 else 2.4) * n,
                    ]
                )
                tube(
                    tips,
                    lambda s, path=path: curve(path, s),
                    lambda s, b=b, start=start: arm_r(b, start) * 0.58 * (1 - s) ** 0.82 + 0.027,
                    grid(detail, 12, 6, 26),
                    grid(detail, 7, 4, 12),
                    lambda t, a, b=b, start=start: arm_skin(b, start + t * (1 - start), a),
                    lambda t, b=b, start=start: arm_motion(b, start + t * (1 - start)),
                )
        # Muscular infundibulum encircles a dark, concave alveolus. Alternate the
        # rows instead of stamping identical rings across the entire inner arm.
        count = grid(detail, 9, 3, 21) if b <= 8 else grid(detail, 8, 3, 18)
        for j in range(count):
            for side in (-1, 1) if detail != "far" else (1,):
                t = (
                    (0.185 + 0.68 * (j + 0.20 * (side + 1)) / count)
                    if b <= 8
                    else (0.684 + 0.253 * (j + 0.20 * (side + 1)) / count)
                )
                n, e, d = arm_frame(b, t)
                r = arm_r(b, t)
                p = arm_curve(b, t)
                theta = side * (0.48 + 0.14 * math.sin(t * 6 + b))
                face = unit(n * math.cos(theta) + e * math.sin(theta))
                center = p + r * (n * 0.77 * math.cos(theta) + e * math.sin(theta))
                size = r * (0.287 + 0.055 * math.sin(b + j * 0.92) ** 2)
                style = [
                    (1.0, -0.033 * r, (0.155, 0.125, 0.129), 0.43),
                    (0.76, 0.088 * r, (0.37, 0.284, 0.216), 0.32),
                    (0.50, 0.041 * r, (0.076, 0.102, 0.113), 0.41),
                    (0.36, -0.009 * r, (0.030, 0.042, 0.050), 0.43),
                ]
                if detail == "far":
                    style = [
                        (1.0, 0.025 * r, (0.28, 0.212, 0.168), 0.38),
                        (0.41, 0.043 * r, (0.08, 0.084, 0.095), 0.42),
                    ]
                elif detail == "near":
                    style = style[:3]
                disc(
                    suckers,
                    center,
                    face,
                    size,
                    size * 0.87,
                    grid(detail, 6, 4, 13),
                    style,
                    arm_motion(b, t),
                )
    return [skin, tips, suckers]


def sail_point(side, t, v):
    a = (0.15 + 0.19 * math.sin(t * 4.0)) + (0.08 * math.sin(7 * t + side))
    if side < 0:
        a = math.pi - a
    root = mantle(0.045 + 0.88 * t, a)
    envelope = math.sin(math.pi * t) ** 0.49
    scallop = 0.5 + 0.5 * math.cos(8.6 * math.pi * t + side * 0.56)
    spread = (2.0 + 1.95 * scallop + 0.66 * math.sin(3.5 * t + side)) * envelope
    q = root + A([side * spread * v, 0.0, -0.69 * v * envelope])
    q[1] += (
        v * envelope * (-1.55 + 1.48 * math.sin(20 * t + side * 0.61) + 0.64 * v * math.cos(34 * t))
    )
    q[1] += 0.44 * math.sin(v * math.pi) * envelope
    return q


def wing_hood(side, t, v):
    # A pair of crown vanes can fan open during the choir variant's call.
    z = -6.8 + 8.7 * t
    at = np.interp(z, BODY[:, 0], np.linspace(0, 1, len(BODY)))
    angle = 1.21 if side > 0 else math.pi - 1.21
    root = mantle(at, angle)
    env = math.sin(math.pi * t) ** 0.54
    tips = (0.5 + 0.5 * math.cos(5.95 * math.pi * t + 0.36 * side)) ** 1.2
    h = (1.60 + 2.68 * tips) * env
    return root + A(
        [
            side * (1.10 + 0.83 * math.sin(3.9 * t)) * v * env,
            h * v + 0.29 * math.sin(math.pi * v) * env,
            -(0.77 + 1.35 * tips) * v * env,
        ]
    )


def webs(detail):
    web = Part("Pleated mantle veils and choir vanes", WEB)
    ribs = Part("Supporting mantle rays", SHELL)
    for side in [-1, 1]:
        for hood in [False, True]:
            fn = wing_hood if hood else sail_point
            nr = grid(detail, 30, 12, 73) if not hood else grid(detail, 23, 10, 59)
            nv = grid(detail, 5, 3, 11)
            rr = []
            for t in np.linspace(0.007, 0.993, nr):
                row = []
                for v in np.linspace(0, 1, nv):
                    fold = 0.5 + 0.5 * math.sin(26 * t + 3 * v + 0.7 * math.sin(12 * t))
                    c = mix((0.116, 0.065, 0.12), (0.141, 0.292, 0.286), 0.18 + 0.48 * fold)
                    c = mix(
                        c, (0.425, 0.291, 0.191), 0.44 * ramp(0.69, 1.0, v) * (0.3 + 0.7 * fold)
                    )
                    r = 0.54 + 0.30 * (1 - v) + 0.065 * fold
                    motion = (
                        0,
                        0.10 * (1 - t),
                        v * (0.83 if hood else 0.39),
                        0.92 if hood else 0.52,
                    )
                    row.append(web.vert(fn(side, t, v), c, r, motion))
                rr.append(row)
            web.strips(rr, lambda *_, hood=hood, side=side: (side, 0.53 if hood else 1.0, 0.11))
            ts = np.linspace(0.13, 0.87, 4 if hood else 6) if detail != "far" else [0.27, 0.72]
            for t in ts:
                path = lambda v, fn=fn, side=side, t=t: fn(side, t, v)
                tube(
                    ribs,
                    path,
                    lambda v, hood=hood: (0.12 if hood else 0.094) * (0.96 - 0.82 * v),
                    grid(detail, 6, 3, 12),
                    grid(detail, 4, 3, 7),
                    lambda v, a: mix((0.141, 0.108, 0.139), (0.38, 0.295, 0.207), 0.29 + 0.45 * v),
                    lambda v, hood=hood, t=t: (
                        0,
                        0.10 * (1 - t),
                        v * (0.83 if hood else 0.39),
                        0.92 if hood else 0.52,
                    ),
                )
    return [web, ribs]


def brachial_veils(detail):
    """Articulated membranes that sag between the proximal arm pairs."""
    web = Part("Torn interbrachial curtains", WEB)
    ribs = Part("Interbrachial hem and tendons", SKIN)
    sectors = (
        (1, 3, 0.64, 0.59),
        (3, 5, 0.55, 0.69),
        (5, 7, 0.46, 0.49),
        (2, 4, 0.48, 0.52),
        (4, 6, 0.66, 0.59),
        (6, 8, 0.39, 0.45),
        (7, 8, 0.41, 0.35),
    )
    for j, (a, b, ea, eb) in enumerate(sectors):

        def sample(u, v, a=a, b=b, ea=ea, eb=eb, j=j):
            sag = max(0.0, math.sin(math.pi * u))
            cut = (0.12 + 0.044 * math.cos(9 * u + j) + 0.027 * math.sin(17 * u + j)) * sag**0.73
            stop = (1 - u) * ea + u * eb - cut
            if j in (2, 4):
                stop -= 0.12 * bump((u - (0.35 if j == 2 else 0.68)) / 0.09)
            t = 0.035 + (stop - 0.035) * v
            q = mix(arm_curve(a, t), arm_curve(b, t), u)
            slack = sag * math.sin(0.64 * math.pi * v)
            fold = math.sin(10.7 * u - 0.78 * v + j) + 0.39 * math.sin(24.5 * u + v * 0.8)
            q[2] += (-1.28 + 0.56 * fold) * slack
            q[1] -= (0.55 + 0.43 * v + 0.15 * math.cos(8 * u + j)) * slack
            # Phase interpolation wraps over the nearest end on the unit circle.
            pa, pb = arm_motion(a, 0)[3], arm_motion(b, 0)[3]
            phase = (pa + u * ((pb - pa + 0.5) % 1.0 - 0.5)) % 1.0
            return q, (a if u < 0.5 else b, t, 0.13 * slack, phase)

        nu = grid(detail, 19, 7, 41)
        nv = grid(detail, 7, 3, 14)
        rows = []
        for v in np.linspace(0.0, 1.0, nv):
            row = []
            for u in np.linspace(0.0, 1.0, nu):
                q, mo = sample(u, v)
                fiber = 0.5 + 0.5 * math.sin(15 * u + v * 1.7 + j + 0.88 * math.sin(10 * u + j))
                c = mix((0.052, 0.032, 0.062), (0.135, 0.185, 0.171), 0.13 + 0.62 * fiber)
                edge = ramp(0.64, 1.0, v) * (0.22 + 0.48 * fiber)
                c = mix(c, (0.285, 0.156, 0.123), edge)
                row.append(web.vert(q, c, 0.56 + 0.27 * (1 - v) + 0.075 * fiber, mo))
            rows.append(row)
        for m in range(nv - 1):
            for i in range(nu - 1):
                u = (i + 0.5) / (nu - 1)
                v = (m + 0.5) / (nv - 1)
                # Two weathered slits. Only the larger geometry resolves the holes.
                if (
                    detail != "far"
                    and j in (0, 4)
                    and ((u - 0.62 - 0.10 * (v - 0.73)) / 0.078) ** 2 + ((v - 0.72) / 0.19) ** 2
                    < 1.0
                ):
                    continue
                web.face(
                    (rows[m][i], rows[m][i + 1], rows[m + 1][i + 1], rows[m + 1][i]),
                    (0.0, -0.17, 1.0),
                )

        def rim(s):
            return sample(s, 1.0)[0]

        tube(
            ribs,
            rim,
            lambda s: 0.034 + 0.053 * math.sin(math.pi * s) ** 0.8,
            grid(detail, 16, 6, 30),
            grid(detail, 4, 3, 6),
            lambda t, angle: mix(
                (0.093, 0.059, 0.088), (0.253, 0.185, 0.155), 0.31 + 0.30 * math.cos(angle)
            ),
            lambda s: sample(s, 1.0)[1],
        )
        if detail != "far":
            for h in (0.29, 0.76):

                def ligament(v, h=h, j=j):
                    return sample(h + 0.074 * (1 - v) * math.sin(j + 0.6), v)[0] + np.array(
                        [0, 0, 0.036]
                    )

                tube(
                    ribs,
                    ligament,
                    lambda v: 0.018 + 0.068 * (1 - v) ** 0.68,
                    grid(detail, 7, 3, 17),
                    4,
                    lambda v, angle: mix((0.093, 0.074, 0.093), (0.175, 0.172, 0.154), v),
                    lambda v, h=h, j=j: sample(h + 0.074 * (1 - v) * math.sin(j + 0.6), v)[1],
                )
    return [web, ribs]


def face_normal(t, a):
    d1 = facial(t, a + 0.003) - facial(t, a - 0.003)
    d2 = facial(min(0.998, t + 0.002), a) - facial(max(0.002, t - 0.002), a)
    n = unit(np.cross(d1, d2))
    return n if n[2] > 0 else -n


def relief(detail):
    ridges = Part("Nacre seams and orbital folds", SHELL)
    # Curved incomplete costae, raised directly from the fleshy mantle.
    for side in (-1, 1):
        for k, tbase in enumerate((0.19, 0.29, 0.397, 0.513, 0.638, 0.766, 0.874)):

            def seam(q, k=k, side=side, tbase=tbase):
                a = 0.015 + 1.18 * q + 0.04 * math.sin(k + q * 4)
                if side < 0:
                    a = math.pi - a
                t = tbase - 0.086 * math.sin(q * math.pi * 0.83) + 0.016 * q
                p = mantle(t, a)
                return p + 0.018 * A([math.cos(a), math.sin(a), -0.15])

            tube(
                ridges,
                seam,
                lambda q, k=k: (
                    0.024 + (0.11 + 0.041 * math.sin(k) ** 2) * math.sin(math.pi * q) ** 0.66
                ),
                grid(detail, 10, 5, 28),
                grid(detail, 5, 3, 8),
                lambda q, a: mix(
                    (0.095, 0.091, 0.122),
                    (0.36, 0.325, 0.253),
                    (0.27 + 0.50 * q) * (0.75 + 0.25 * math.sin(2 * a)),
                ),
                lambda q, tbase=tbase: (0, 0.045 + 0.08 * (1 - tbase), 0, 0.31),
            )
        for k, (a0, a1, level, width) in enumerate(
            (
                ((0.03 if side < 0 else 0.27), (0.38 if side < 0 else 0.83), 0.48, 0.19),
                ((0.70 if side < 0 else 0.88), (1.09 if side < 0 else 1.52), 0.55, 0.125),
                ((-1.32 if side < 0 else -0.79), (-0.54 if side < 0 else -0.21), 0.45, 0.153),
                (-0.44, -0.08, 0.69 if side < 0 else 0.38, 0.085),
            )
        ):

            def crest(q, a0=a0, a1=a1, k=k, level=level, side=side):
                a = a0 + (a1 - a0) * q
                if side < 0:
                    a = math.pi - a
                t = level + 0.055 * math.cos(q * math.pi * 2 + k + side)
                return facial(t, a) + face_normal(t, a) * 0.028

            tube(
                ridges,
                crest,
                lambda q, width=width: 0.025 + width * math.sin(math.pi * q) ** 0.64,
                grid(detail, 16, 7, 39),
                grid(detail, 6, 3, 10),
                lambda q, a: mix(
                    (0.10, 0.078, 0.097), (0.425, 0.316, 0.22), 0.24 + 0.52 * max(0.0, math.sin(a))
                ),
                lambda q: MANTLE_MOTION,
            )
    return ridges


def ocelli(detail):
    base = Part("Ancillary ocellar sockets", SHELL)
    lanterns = Part("Ocelli and mantle photocytes", LIGHT)
    ns = grid(detail, 12, 6, 28)
    for side in [-1, 1]:
        # The socketed lower eye sits apart from a staggered constellation
        # along each temple. Sizes and angles vary between left and right.
        places = [
            (0.32, 0.10, 0.43),
            (0.38, 0.39, 0.31),
            (0.42, 0.64, 0.19),
            (0.23, -0.40, 0.28),
            (0.34, -0.65, 0.125),
        ]
        for i, (u, angle, r) in enumerate(places):
            a = angle + (0.025 * math.sin(i + 2) if side < 0 else 0)
            if side < 0:
                a = math.pi - a
            n = face_normal(u, a)
            p = facial(u, a)
            r *= 1 + 0.08 * math.sin(i + side)
            disc(
                base,
                p,
                n,
                r * 1.25,
                r,
                ns,
                [
                    (1.20, -0.055, (0.09, 0.081, 0.089), 0.38),
                    (0.98, 0.095, (0.34, 0.269, 0.18), 0.31),
                    (0.77, 0.085, (0.034, 0.067, 0.080), 0.34),
                ],
                MANTLE_MOTION,
            )
            disc(
                lanterns,
                p + n * 0.073,
                n,
                r * 0.85,
                r * 0.67,
                ns,
                [
                    (1.0, 0.003, (0.031, 0.11, 0.119), 0.086),
                    (0.77, 0.075, (0.149, 0.47, 0.393), 0.56),
                    (0.32, 0.108, (0.47, 0.74, 0.505), 0.81),
                ],
                MANTLE_MOTION,
            )
        for i in range(grid(detail, 10, 4, 21)):
            t = 0.16 + 0.67 * i / (grid(detail, 10, 4, 21) - 1)
            a = 0.35 + 0.12 * math.sin(8 * t + side)
            if side < 0:
                a = math.pi - a
            p = mantle(t, a)
            n = unit((math.cos(a), math.sin(a), 0.06))
            size = 0.073 + 0.055 * (0.5 + 0.5 * math.sin(37 * t + side))
            disc(
                lanterns,
                p + n * 0.024,
                n,
                size,
                size * 0.60,
                grid(detail, 5, 3, 9),
                [
                    (1.0, 0.01, (0.11, 0.252, 0.243), 0.19),
                    (0.44, 0.026, (0.46, 0.598, 0.398), 0.48),
                ],
                (0, 0.045 + 0.08 * (1 - t), 0, 0.31),
            )
    return [base, lanterns]


def funnel(detail):
    shell = Part("Muscular siphon and recessed opening", SKIN)
    points = np.array(
        [
            [1.0, -1.9, 1.0],
            [1.4, -2.5, 2.8],
            [1.99, -3.24, 4.3],
            [2.65, -3.9, 5.15],
            [3.1, -4.15, 5.78],
        ]
    )
    rows = []
    centers = []
    ns = grid(detail, 20, 8, 45)
    for t, scalar in (
        (0, 1.31),
        (0.23, 1.35),
        (0.48, 1.10),
        (0.81, 0.93),
        (0.94, 1.02),
        (1, 1.1),
        (1, 0.84),
        (0.93, 0.72),
        (0.83, 0.63),
    ):
        center = curve(points, t)
        d = derivative(lambda s: curve(points, s), t)
        ex = unit(np.cross([0, 1, 0], d))
        ey = unit(np.cross(d, ex))
        row = []
        dark = len(rows) >= 6
        for j in range(ns):
            a = TAU * j / ns
            rad = scalar * (1 + 0.055 * math.sin(6 * a + 0.8 * t))
            pos = center + rad * (ex * math.cos(a) + 0.72 * ey * math.sin(a))
            c = mix(
                (0.019, 0.029, 0.044),
                (0.313, 0.172, 0.135),
                (0.16 if dark else 0.59) + (0.08 if dark else 0.21) * math.cos(a),
            )
            row.append(shell.vert(pos, c, 0.46))
        rows.append(row)
        centers.append(center)
    shell.strips(rows, lambda i, j: (1 if i < 6 else -1) * (shell.p[rows[i][j]] - centers[i]))
    shell.face(rows[-1], derivative(lambda s: curve(points, s), 0.84))
    return shell


def build_parts(detail):
    return [
        main_body(detail),
        head(detail),
        *eye(detail),
        *arms(detail),
        *webs(detail),
        *brachial_veils(detail),
        relief(detail),
        *ocelli(detail),
        funnel(detail),
    ]


def materials():
    result = []
    for k, name in enumerate(MATS):
        mat = bpy.data.materials.new(name)
        if bpy.app.version < (5, 0, 0):
            mat.use_nodes = True
        nodes = mat.node_tree.nodes
        link = mat.node_tree.links.new
        bs = nodes["Principled BSDF"]
        pigment = nodes.new("ShaderNodeVertexColor")
        pigment.layer_name = "Pigment"
        response = nodes.new("ShaderNodeAttribute")
        response.attribute_name = "Response"
        color = pigment.outputs["Color"]
        if k in (SKIN, SHELL, WEB):
            coords = nodes.new("ShaderNodeTexCoord")
            micro = nodes.new("ShaderNodeTexNoise")
            micro.inputs["Scale"].default_value = 3.1 if k == SKIN else 5.3
            micro.inputs["Detail"].default_value = 3.1
            rough = nodes.new("ShaderNodeBump")
            rough.inputs["Distance"].default_value = 0.068 if k == SKIN else 0.035
            rough.inputs["Strength"].default_value = 0.32 if k == SKIN else 0.16
            link(coords.outputs["Object"], micro.inputs["Vector"])
            link(micro.outputs["Fac"], rough.inputs["Height"])
            link(rough.outputs["Normal"], bs.inputs["Normal"])
            stain = nodes.new("ShaderNodeValToRGB")
            stain.color_ramp.elements[0].position = 0.22
            stain.color_ramp.elements[0].color = (0.23, 0.23, 0.28, 1)
            stain.color_ramp.elements[1].position = 0.71
            stain.color_ramp.elements[1].color = (0.96, 1, 0.99, 1)
            link(micro.outputs["Fac"], stain.inputs[0])
            mixing = nodes.new("ShaderNodeMixRGB")
            mixing.blend_type = "MULTIPLY"
            mixing.inputs[0].default_value = 0.67
            link(color, mixing.inputs[1])
            link(stain.outputs[0], mixing.inputs[2])
            color = mixing.outputs[0]
        if k != CORNEA:
            link(color, bs.inputs["Base Color"])
        bs.inputs["IOR"].default_value = 1.38 if k != SHELL else 1.48
        if k == CORNEA:
            bs.inputs["Base Color"].default_value = (0.967, 0.993, 1.0, 1.0)
            bs.inputs["Transmission Weight"].default_value = 1.0
            bs.inputs["IOR"].default_value = 1.10
            bs.inputs["Roughness"].default_value = 0.043
            bs.inputs["Coat Weight"].default_value = 0.48
            bs.inputs["Coat IOR"].default_value = 1.333
            bs.inputs["Coat Roughness"].default_value = 0.055
            rays = nodes.new("ShaderNodeLightPath")
            clear = nodes.new("ShaderNodeBsdfTransparent")
            passlight = nodes.new("ShaderNodeMixShader")
            link(rays.outputs["Is Shadow Ray"], passlight.inputs[0])
            link(bs.outputs[0], passlight.inputs[1])
            link(clear.outputs[0], passlight.inputs[2])
            link(passlight.outputs[0], nodes["Material Output"].inputs[0])
        elif k == WEB:
            trans = nodes.new("ShaderNodeBsdfTransparent")
            mixing = nodes.new("ShaderNodeMixShader")
            link(response.outputs["Fac"], mixing.inputs[0])
            link(trans.outputs[0], mixing.inputs[1])
            link(bs.outputs[0], mixing.inputs[2])
            link(mixing.outputs[0], nodes["Material Output"].inputs[0])
            bs.inputs["Roughness"].default_value = 0.34
        elif k == LIGHT:
            link(color, bs.inputs["Emission Color"])
            emission = nodes.new("ShaderNodeMath")
            emission.operation = "MULTIPLY"
            emission.inputs[1].default_value = 1.48
            link(response.outputs["Fac"], emission.inputs[0])
            link(emission.outputs[0], bs.inputs["Emission Strength"])
            bs.inputs["Roughness"].default_value = 0.26
        else:
            link(response.outputs["Fac"], bs.inputs["Roughness"])
            bs.inputs["Metallic"].default_value = (
                0.31 if k == IRIS else 0.20 if k == SHELL else 0.065
            )
            bs.inputs["Coat Weight"].default_value = (
                0.63 if k == PUPIL else 0.27 if k == IRIS else 0.18
            )
            bs.inputs["Coat Roughness"].default_value = 0.07 if k == PUPIL else 0.21
            if k == IRIS:
                link(color, bs.inputs["Emission Color"])
                bs.inputs["Emission Strength"].default_value = 0.19
            if k == SKIN:
                bs.inputs["Subsurface Weight"].default_value = 0.018
                bs.inputs["Subsurface Scale"].default_value = 0.16
        result.append(mat)
    return result


def packed(parts, mats, name):
    vertices = []
    indices = []
    total = 0
    opaque = 0
    for part in sorted(parts, key=lambda p: (p.tissue in (WEB, CORNEA), p.tissue == CORNEA)):
        m = part.mesh(mats)
        m.calc_loop_triangles()
        n = len(m.vertices)
        data = np.empty((n, 17), np.uint8)
        p = np.array(part.p)
        assert np.isfinite(p).all() and np.abs(p).max() < 63.0
        data[:, :6] = np.rint(p * 512).astype("<i2").view(np.uint8).reshape(-1, 6)
        nor = np.empty(3 * n, np.float32)
        m.vertices.foreach_get("normal", nor)
        nor = nor.reshape(-1, 3)[:, [0, 2, 1]].copy()
        nor[:, 2] *= -1
        length = np.linalg.norm(nor, axis=1)
        nor[length < 0.5] = [0, 1, 0]
        data[:, 6:9] = np.rint(nor * 127).astype(np.int8).view(np.uint8)
        data[:, 9:12] = np.rint(np.clip(part.color, 0, 1) * 255).astype(np.uint8)
        data[:, 12] = part.tissue * 32 + np.rint(np.clip(part.response, 0, 1) * 31).astype(np.uint8)
        motion = np.asarray(part.motion)
        data[:, 13:] = np.rint(motion * np.array((1, 255, 255, 255))).astype(np.uint8)
        faces = np.array([tri.vertices[:] for tri in m.loop_triangles]).reshape(-1, 3)
        q = np.rint(p * 512)
        a, b, c = q[faces[:, 0]], q[faces[:, 1]], q[faces[:, 2]]
        faces = faces[np.linalg.norm(np.cross(b - a, c - a), axis=1) > 0.3]
        keep, remap = np.unique(faces, return_inverse=True)
        vertices.append(data[keep])
        indices.append(remap.flatten() + total)
        total += len(keep)
        if part.tissue not in (WEB, CORNEA):
            opaque += faces.size
        bpy.data.meshes.remove(m)
    block = np.concatenate(vertices)
    index = np.concatenate(indices)
    assert total < 65536 and index.max() < total
    print(
        f"{name}: {total} vertices, {len(index) // 3} triangles, {opaque} opaque indices",
        flush=True,
    )
    return (
        struct.pack("<III", total, len(index), opaque)
        + block.tobytes()
        + index.astype("<u2").tobytes()
    )


def animate(obj, part):
    p = np.array(part.p, dtype=np.float32)
    motion = np.array(part.motion)
    branch, t, hood, phase = motion.T
    obj.shape_key_add(name="Rest")

    def shape(name, xyz, keys):
        coords = xyz[:, [0, 2, 1]].copy()
        coords[:, 1] *= -1
        key = obj.shape_key_add(name=name, from_mix=False)
        key.data.foreach_set("co", coords.astype(np.float32).ravel())
        for frame, value in keys:
            key.value = value
            key.keyframe_insert("value", frame=frame)

    if np.all((branch == 11) | (branch == 12)):
        # The lid edge traverses the spherical cornea; both margins meet on
        # one lightly oblique seam. The rest of the fold stretches from its
        # muscular attachment and keeps the cornea inside at peak closure.
        a = phase * math.pi
        cs = np.cos(a)
        sn = np.sin(a)
        seam = np.stack(
            (
                2.43 * cs,
                1
                + 0.085 * cs
                - 0.20 * sn
                + 0.095 * np.sin(3 * a) * sn
                + np.where(branch == 11, -0.08, 0.08) * sn,
            ),
            axis=1,
        )
        q = p.copy()
        q[:, :2] = (1 - hood[:, None]) * p[:, :2] + hood[:, None] * seam
        rel = q[:, :2] - EYE[:2]
        r = np.minimum(1.0, np.linalg.norm(rel / np.array([2.43, 1.88]), axis=1))
        front = (
            5.0
            + np.sqrt(np.maximum(0.01, RADIUS**2 - np.sum(rel**2, axis=1)))
            + 0.038
            + 0.28 * (1 - r * r) ** 1.7
            + 0.20
            + 0.085 * sn
        )
        w = np.minimum(1.0, np.sqrt(hood) / 0.72)
        w = w * w * (3.0 - 2 * w)
        q[:, 2] += w * np.maximum(0.0, front - p[:, 2])
        shape(
            "Close against the pulse",
            q,
            [(1, 0.0), (94, 0.0), (104, 1.0), (114, 1.0), (129, 0.07), (137, 0.0), (145, 0.0)],
        )
        return
    if part.tissue in (IRIS, PUPIL, CORNEA):
        relative = p - EYE
        # The limbus stays seated while the inner fibres and pupil follow a
        # passing swimmer. Both lids continue to occlude the tilted cornea.
        q = relative.copy()
        q[:, :2] *= 1.0 + 0.10 * hood[:, None]
        q[:, 2] += np.sqrt(np.maximum(0.001, RADIUS**2 - np.sum(q[:, :2] ** 2, axis=1))) - np.sqrt(
            np.maximum(0.001, RADIUS**2 - np.sum(relative[:, :2] ** 2, axis=1))
        )
        angle = 0.19 * hood * hood * (3 - 2 * hood)
        x = q[:, 0].copy()
        q[:, 0] = x * np.cos(angle) + q[:, 2] * np.sin(angle)
        q[:, 2] = -x * np.sin(angle) + q[:, 2] * np.cos(angle)
        shape(
            "Follow the swimmer",
            q + EYE,
            [(1, 0.0), (35, 0.12), (81, 1.0), (126, 0.34), (145, 0.0)],
        )
        return
    d = np.zeros_like(p)
    arms = branch > 0
    breath = np.clip((2.0 - p[:, 2]) / 10.0, 0.0, 1.0) * 0.022
    d[:, 0] = np.where(arms, 1.25 * t * t * np.sin(phase * TAU + 2.3 * t), p[:, 0] * breath)
    d[:, 1] = np.where(arms, 1.83 * t * t * np.cos(phase * TAU + 1.9 * t), p[:, 1] * breath)
    d[:, 2] = np.where(arms, -0.88 * t * t, 0.18 * breath / 0.022)
    if np.any(np.abs(d) > 0.0001):
        shape("Inhale and follow the current", p + d, [(1, 0.0), (73, 1.0), (145, 0.0)])
    select = (branch == 0) & (hood > 0) & (phase > 0.88)
    if np.any(select):
        d[:] = 0
        d[:, 0] = np.sign(p[:, 0]) * 2.22 * hood * select
        d[:, 1] = 1.87 * hood * select
        d[:, 2] = -0.55 * hood * select
        shape("Choir hood opens", p + d, [(1, 0.0), (46, 0.1), (93, 1.0), (145, 0.0)])


def native(models, mats):
    scene = bpy.context.scene
    scene.name = "The Oculus Below"
    collections = {}
    for detail, parts in models.items():
        col = bpy.data.collections.new(
            {
                "studio": "The Oculus Below · living sculpt",
                "near": "Game · near",
                "far": "Game · far",
            }[detail]
        )
        scene.collection.children.link(col)
        collections[detail] = col
        for p in parts:
            m = p.mesh(mats)
            obj = bpy.data.objects.new(p.name, m)
            col.objects.link(obj)
            if p.tissue == CORNEA:
                coating = obj.modifiers.new("Thin optical path through the wet cornea", "SOLIDIFY")
                coating.thickness = 0.045
                coating.offset = -1
            if detail == "studio":
                animate(obj, p)
        col.hide_render = detail != "studio"
        col.hide_viewport = detail != "studio"
    scene.frame_start = 1
    scene.frame_end = 145
    scene.render.fps = 24
    scene.frame_set(1)
    stage = bpy.data.collections.new("Abyssal portrait lighting")
    scene.collection.children.link(stage)

    def xyz(p):
        return (p[0], -p[2], p[1])

    def put(data, pos, aim):
        o = bpy.data.objects.new(data.name, data)
        stage.objects.link(o)
        o.location = xyz(pos)
        o.rotation_euler = (Vector(xyz(aim)) - o.location).to_track_quat("-Z", "Y").to_euler()
        return o

    def panel(name, pos, aim, w, h, power, tint):
        l = bpy.data.lights.new(name, "AREA")
        l.shape = "RECTANGLE"
        l.size = w
        l.size_y = h
        l.energy = power
        l.color = tint
        return put(l, pos, aim)

    panel("A cold opening above", (-15, 27, 17), (0, 2, 2), 16, 6, 6700, (0.55, 0.79, 1.0))
    panel("Copper in the lower lids", (13, 4, 20), (0, 1, 4), 7, 12, 2400, (1.0, 0.58, 0.30))
    panel("Far mantle rim", (5, 16, -19), (0, 1, -4), 12, 3.5, 11000, (0.31, 0.91, 0.88))
    panel("Soft blue silt", (-12, -3, 19), (0, -2, 3), 14, 5, 1300, (0.34, 0.52, 0.77))
    panel(
        "Broken reflection on cornea", (-4, 6.6, 15), (0, 1, 6), 4.3, 0.36, 820, (0.87, 0.95, 1.0)
    )
    panel("Corneal pin", (-1.3, 7.7, 16), (0, 1, 6), 0.58, 0.32, 340, (1.0, 0.91, 0.69))

    def camera(name, pos, at, lens):
        c = bpy.data.cameras.new(name)
        c.lens = lens
        c.clip_end = 650
        return put(c, pos, at)

    full = camera("Entire animal", (-35, 16, 83), (-0.9, 0.0, 3.3), 51)
    portrait = camera("The watching eye", (-6.2, 3.6, 25.3), (0.14, 0.74, 5.1), 40)
    camera("Mantle and arm plan", (-20, 51, 60), (0, 0, 3), 46)
    scene.camera = portrait
    world = scene.world
    if bpy.app.version < (5, 0, 0):
        world.use_nodes = True
    nodes = world.node_tree.nodes
    link = world.node_tree.links.new
    bg = nodes["Background"]
    tex = nodes.new("ShaderNodeTexCoord")
    separate = nodes.new("ShaderNodeSeparateXYZ")
    link(tex.outputs["Normal"], separate.inputs[0])
    gradient = nodes.new("ShaderNodeValToRGB")
    gradient.color_ramp.elements[0].position = 0.0
    gradient.color_ramp.elements[0].color = (0.011, 0.029, 0.040, 1)
    gradient.color_ramp.elements[1].position = 0.55
    gradient.color_ramp.elements[1].color = (0.045, 0.113, 0.135, 1)
    link(separate.outputs["Z"], gradient.inputs[0])
    link(gradient.outputs[0], bg.inputs["Color"])
    bg.inputs["Strength"].default_value = 0.38
    scene.render.engine = "CYCLES"
    scene.render.threads_mode = "FIXED"
    scene.render.threads = 4
    scene.cycles.samples = 18
    scene.cycles.max_bounces = 6
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 1240
    scene.render.resolution_y = 740
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene["Eye pivot in game metres"] = (0.0, 1.0, 5.0)
    scene["Globe radius in metres"] = RADIUS
    scene["Motion"] = (
        "Six second preview. Both dorsal vanes rise on the choir call. The paired lids shut on frames 104–114."
    )
    for scr in bpy.data.screens:
        for area in scr.areas:
            if area.type == "VIEW_3D":
                s = area.spaces.active
                s.overlay.show_overlays = False
                s.shading.color_type = "VERTEX"
                s.region_3d.view_distance = 51
                s.region_3d.view_rotation = full.rotation_euler.to_quaternion()
    bpy.context.preferences.filepaths.save_version = 0
    if options.blend:
        options.blend.parent.mkdir(parents=True, exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=str(options.blend.resolve()), compress=True)
    if options.proof:
        options.proof.mkdir(parents=True, exist_ok=True)
        pictures = [
            ("portrait", portrait, "studio", 1),
            ("whole", full, "studio", 1),
            ("retreat", portrait, "studio", 109),
        ]
        if options.quick:
            scene.render.resolution_percentage = 40
            scene.cycles.samples = 10

        for name, cam, level, frame in pictures:
            for detail, co in collections.items():
                co.hide_render = detail != level
            scene.frame_set(frame)
            scene.camera = cam
            scene.render.filepath = str((options.proof / f"{name}.png").resolve())
            bpy.ops.render.render(write_still=True, scene=scene.name)


def build():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete()
    mats = materials()
    models = {k: build_parts(k) for k in ("near", "far")}
    payload = (
        b"OCUL"
        + struct.pack("<I", 1)
        + b"".join(packed(parts, mats, k) for k, parts in models.items())
    )
    options.out.write_bytes(payload)
    print(f"{len(payload)} bytes", flush=True)
    if options.blend or options.proof:
        native({"studio": build_parts("studio"), **models}, mats)


if __name__ == "__main__":
    build()
