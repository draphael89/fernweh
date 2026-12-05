"""Author the Choir's continuing dorsal shelf against the seed-42 canyon.

blender -b -t 4 --factory-startup -P tools/blender/choir_ridge.py -- \
    --blend art/blender/choir-ridge.blend --study /path/to/frames

Runtime +Y is up, +Z faces the original approach. The three sections share
identical cross-sections and a single axis measured from the cantor in metres.
"""

import argparse
import functools
import itertools
import json
import math
import struct
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

HERE = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(HERE))
import choir_reef as reef

V = np.array
TAU = math.tau
sin, cos = math.sin, math.cos
ROOT = HERE.parents[1]
BED = json.loads((HERE / "choir_ridge_bed.json").read_text())
GROUND = np.array(BED["heights"], float)
# Center x/roof y/z, cross-axis half-width and lift of the living shoulder.
STATIONS = np.array(
    [
        (-67, -32, -25, 4.3, 0.30),
        (-89, -28, -35, 14.8, 1.9),
        (-111, -42, -43, 18.4, 2.7),
        (-126, -67, -12, 19.8, 4.6),
        (-129, -85, 23, 17.2, 6.2),
        (-138, -109, 62, 18.8, 7.9),
        (-149, -129, 96, 22.3, 9.8),
        (-151, -142, 120, 21.0, 9.0),
        (-169, -134, 150, 26.8, 11.0),
        (-187, -113, 174, 28.7, 12.1),
        (-202, -84, 193, 32.8, 13.6),
        (-211, -72, 216, 34.0, 14.4),
        (-218, -88, 242, 27.5, 12.3),
        (-226, -106, 268, 21.7, 9.5),
        (-232, -125, 297, 6.1, 3.7),
    ],
    float,
)
AXIS = np.r_[np.hypot(STATIONS[0, 0], STATIONS[0, 2]), 0 * np.arange(1, len(STATIONS))]
AXIS[1:] = AXIS[0] + np.cumsum(np.linalg.norm(np.diff(STATIONS[:, [0, 2]], axis=0), axis=1))
ORIGINS = ((-105, -111, -10), (-149, -205, 84), (-206, -160, 223))
SECTIONS = ((0, 4), (4, 8), (8, 14))
INDIGO = V((0.054, 0.067, 0.109))
SCHIST = V((0.090, 0.124, 0.139))
LICHEN = V((0.17, 0.206, 0.167))
NACRE = V((0.48, 0.48, 0.365))
AQUA = V((0.118, 0.300, 0.282))
APRICOT = V((0.55, 0.315, 0.157))
FLESH = V((0.209, 0.092, 0.125))
DARK = V((0.024, 0.039, 0.058))


def smooth(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def mix(a, b, w):
    return a + (b - a) * w


def lod(name, close, distant, contact, studio):
    return (close, distant, contact, studio)[reef.DETAIL[name]]


def ground(x, z):
    v = np.clip((x - BED["x"]) / BED["step"], 0.0, GROUND.shape[1] - 1.00001)
    w = np.clip((z - BED["z"]) / BED["step"], 0.0, GROUND.shape[0] - 1.00001)
    i, j = int(v), int(w)
    v -= i
    w -= j
    return mix(
        mix(GROUND[j, i], GROUND[j, i + 1], v), mix(GROUND[j + 1, i], GROUND[j + 1, i + 1], v), w
    )


@functools.lru_cache(maxsize=32768)
def axis(s):
    s = float(np.clip(s, AXIS[0], AXIS[-1]))
    i = min(len(AXIS) - 2, int(np.searchsorted(AXIS, s, side="right") - 1))
    t = (i + (s - AXIS[i]) / (AXIS[i + 1] - AXIS[i])) / (len(AXIS) - 1)
    c = reef.curve(STATIONS, t)
    d = reef.curve(STATIONS, min(1.0, t + 0.00004)) - reef.curve(STATIONS, max(0.0, t - 0.00004))
    tangent = reef.normalized(V((d[0], 0.0, d[2])))
    # Positive cross-coordinate is on the open, eastern face of the gully.
    across = V((tangent[2], 0.0, -tangent[0]))
    return c, tangent, across


def relief(s, v):
    reeflet = (
        2.4 * cos(0.142 * s + 1.4 * v) + 1.55 * sin(0.246 * s - 3.4 * v) + 1.2 * cos(0.37 * s + v)
    )
    notch = 2.8 * (0.5 + 0.5 * cos(0.153 * s + 2.2 * sin(0.043 * s) + 4.7 * v)) ** 4
    return reeflet - notch


def spine(s, a):
    c, t, n = axis(s)
    u, v = cos(a), sin(a)
    crown = 0.5 + 0.5 * v
    width = c[3] * (
        0.92
        + 0.13 * sin(0.055 * s + a)
        + 0.07 * cos(0.131 * s + 2 * a)
        + 0.055 * sin(0.35 * s - 3 * a)
    )
    p = c[:3] + n * (u * width) + t * (1.6 * sin(2 * a + 0.046 * s))
    floor = ground(p[0], p[2])
    # Its lower body rests inside basalt. At the roots of the eye cluster,
    # the original mantle supports the new shell above the geological floor.
    bury = mix(30.0, 9.5, smooth(86, 158, s))
    low = (
        min(floor - bury, c[1] - 12.0)
        if s > 145
        else max(min(floor - bury, c[1] - 12.0), c[1] - 37.0)
    )
    if AXIS[-1] - s < 22:
        cend = smooth(AXIS[-1] - 22, AXIS[-1], s)
        roof = mix(c[1], floor - 2.4, cend)
    else:
        roof = c[1]
    side = 1 - 0.34 * abs(u) ** 1.68
    p[1] = mix(low, roof, crown**1.03 * side) + relief(s, u) * crown
    if s < 104:
        # A scar is visible on the existing x−67..−101 m shoulder. The new
        # foot is buried in it for almost thirty metres.
        p[1] -= (1 - smooth(AXIS[0], AXIS[0] + 12, s)) * 2.15
    swing = c[4] * crown**1.57 * (1 - 0.13 * abs(u))
    q = p + swing * (V((0, 1, 0)) + n * (0.22 * u + 0.08 * sin(s * 0.086)) + t * (-0.11))
    return p, q


def color(p, s, v):
    f = reef.patina(p)
    layer = 0.5 + 0.5 * cos(0.51 * p[1] - 0.082 * s + 1.9 * sin(0.055 * s + 0.7 * v))
    c = mix(INDIGO, SCHIST, 0.41 + 0.37 * f)
    c = mix(c, LICHEN, smooth(0.18, 0.85, f) * (0.25 + 0.28 * layer))
    return c * (0.73 + 0.26 * layer)


class Piece(reef.Piece):
    def __init__(self, name, material):
        super().__init__(name, material)
        self.axial = []
        self.ring_normals = {}

    def point(self, p, q, col, s, finish=0.40):
        i = self.vertex(p, q, col, finish)
        self.axial.append(s)
        return i


def body(section, detail):
    lo, hi = SECTIONS[section]
    left, right = AXIS[lo], AXIS[hi]
    solid = Piece(f"Buried axial shield {section + 1}", 0)
    rings = []
    nring = 24 if detail != "studio" else 48
    ts = np.linspace(
        left, right, max(7, math.ceil((right - left) / lod(detail, 3.0, 7.4, 10.5, 1.55)))
    )
    for k, s in enumerate(ts):
        row = []
        for a in np.linspace(0, TAU, nring, endpoint=False):
            p, q = spine(s, a)
            idx = solid.point(p, q, color(p, s, cos(a)), s, 0.37)
            if k in (0, len(ts) - 1) and s not in (AXIS[0], AXIS[-1]):
                # Match normals across independently streamed closed shells.
                # Both neighboring LODs sample the same angular coordinates.
                es = [spine(float(s + ds), a) for ds in (-0.12, 0.12)]
                ea = [spine(s, a + da) for da in (-0.008, 0.008)]
                normals = []
                for m in (0, 1):
                    n = reef.normalized(np.cross(es[1][m] - es[0][m], ea[1][m] - ea[0][m]))
                    _, _, cross = axis(s)
                    outside = cross * cos(a) + V((0, sin(a), 0))
                    normals.append(n if np.dot(n, outside) > 0 else -n)
                solid.ring_normals[idx] = normals
            row.append(idx)
        rings.append(row)
    solid.join(rings)
    return solid


# Axial ranges, side, width, height, resting inclination, lifted outer margin.
# These are broken, overlapping recumbent shell tables. Their steep hanging
# edges are incised like slate, distinct from the eye cluster's open archways.
TABLES = (
    (
        (92, 130, 1, 10, 5, 2.3, 3.5),
        (118, 161, -1, 14, 6, 3.0, 5.0),
        (145, 177, 1, 15, 7, 3.1, 5.8),
    ),
    (
        (193, 234, -1, 14, 9, 3.8, 8.0),
        (216, 263, 1, 19, 9, 4.8, 8.3),
        (253, 285, -1, 22, 10, 4.3, 10.4),
        (271, 315, 1, 23, 12, 6.5, 11.3),
    ),
    (
        (328, 366, 1, 22, 12, 6.1, 11.0),
        (348, 397, -1, 29, 18, 11.4, 16.5),
        (377, 422, 1, 34, 24, 15.8, 21.5),
        (399, 445, -1, 28, 18, 12.2, 18.2),
        (425, 462, 1, 25, 11, 6.7, 13.5),
        (455, 478, -1, 15, 10, 3.8, 8.0),
    ),
)


def shelf_at(spec, u, v, k):
    left, right, side, width, height, raise_y, lift = spec
    s = mix(left, right, u)
    env = 0.046 + 0.954 * max(0.0, sin(math.pi * u)) ** 0.65
    twist = 0.61 * sin(u * 5.8 + left * 0.052) + 0.39 * cos(9.4 * u + side)
    base_angle = 1.20 if side > 0 else 1.90
    a = base_angle + 0.11 * sin(5 * u + left * 0.14)
    base = spine(s, a)[k]
    _, t, n = axis(s)
    w = (v + 1.0) * 0.5
    folds = (0.74 + 0.26 * cos(9.8 * u + 0.64 * sin(19 * u) + left * 0.03)) * (
        1 + 0.095 * cos(28 * u - left)
    )
    reach = side * width * env * (w - 0.17) * (0.82 + 0.3 * folds)
    curl = env * (height * (0.32 + 0.38 * sin(math.pi * w)) + raise_y * w**1.56)
    curl += env * (1.35 * sin(2.8 * v + 5.0 * u) + 1.15 * sin(14 * u + 0.4 * v))
    p = base + n * reach + t * env * (5.7 * sin(math.pi * w) - 2.4 * w + 3.1 * twist * w * w)
    p[1] += curl - 3.2
    if k:
        p += env * w**1.36 * (V((0, lift, 0)) + n * (side * lift * 0.28) + t * (0.15 * lift))
    return p, s


def shell_table(section, index, detail):
    spec = TABLES[section][index]
    obj = Piece(f"Anticlinal shell {section + 1}.{index + 1}", 0)
    rings = []
    for u in np.linspace(0, 1, lod(detail, 21, 11, 8, 38)):
        row = []
        for a, mark, variety in fossil_face(section, index, u, detail, False):
            v = cos(a)
            p, s = shelf_at(spec, u, v, 0)
            q, _ = shelf_at(spec, u, v, 1)
            env = 0.028 + 0.972 * sin(math.pi * u) ** 0.72
            # Thick laminated leading edges, thin recurved upper surfaces.
            thickness = env * (1.25 + 2.05 * (0.5 - 0.5 * v) + 0.46 * cos(10 * u + v))
            p[1] += sin(a) * thickness
            q[1] += sin(a) * thickness
            patina = color(p, s, v)
            band = (0.5 + 0.5 * cos(a * 8 + 1.1 * sin(7 * u) + 0.49 * sin(12 * u + v))) ** 5
            col = mix(patina, NACRE, 0.04 + 0.23 * band * (0.27 + 0.73 * abs(v)))
            p[1] += sin(a) * mark * 0.13
            q[1] += sin(a) * mark * 0.13
            row.append(obj.point(p, q, mineral_tint(col, mark, variety), s, 0.34 + 0.10 * mark))
        rings.append(row)
    obj.join(rings)
    return obj


def tube(piece, stations, path, colors, radii, detail, thin=False):
    n = lod(detail, 5 if thin else 7, 4 if thin else 5, 0, 8 if thin else 10)
    pairs = [path(s) for s in stations]
    p, q = map(np.array, zip(*pairs))
    rows = []
    for i, s in enumerate(stations):
        frames = []
        for k, pts in enumerate((p, q)):
            d = reef.normalized(pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)])
            cross = reef.normalized(np.cross(d, V((0.11, 1.0, 0.06))))
            f = np.cross(d, cross)
            frames.append((cross, f))
        row = []
        r = radii(i, s)
        for a in np.linspace(0.0, TAU, n, endpoint=False):
            rests = []
            for k, pts in enumerate((p, q)):
                b, h = frames[k]
                rests.append(pts[i] + r * (b * cos(a) + h * sin(a)))
            row.append(piece.point(*rests, colors(i, s), s, 0.49))
        rows.append(row)
    piece.join(rows)


def suture(s, k):
    # The notched double thread winds toward the raised outer lip before
    # wandering back to the root of the next table.
    a = 1.31 + 0.19 * sin(0.030 * s) + 0.13 * cos(0.068 * s)
    p = spine(s, a)[k]
    p[1] += 0.75 + 0.14 * cos(0.21 * s)
    return p


def seams(section, detail):
    main = Piece(f"Nacre suture · reach {section + 1}", 1)
    blood = Piece(f"Inlaid capillaries · reach {section + 1}", 3)
    li, ri = SECTIONS[section]
    lo, hi = AXIS[li], AXIS[ri]
    # Co-locate the terminal vertices at every seam; cap width and pigment
    # use absolute s rather than repeated patterns per section.
    spans = np.linspace(lo, hi, max(22, math.ceil((hi - lo) / lod(detail, 2.3, 4.4, 0, 1.45))))
    for lane in (0, 1):

        def path(s, lane=lane):
            _, _, n = axis(s)
            x = (-1 if lane == 0 else 1) * (0.66 + 0.21 * sin(0.09 * s))
            return [suture(s, k) + n * x for k in (0, 1)]

        def tint(_, s, lane=lane):
            return mix(AQUA, NACRE, 0.35 + 0.40 * (0.5 + 0.5 * cos(0.130 * s + lane)))

        def radius(_, s, lane=lane):
            return (
                (0.27 if lane else 0.42)
                * (0.85 + 0.19 * sin(0.155 * s))
                * (
                    0.12
                    + 0.88 * smooth(lo - 8 if section else lo, lo + 5 if not section else lo - 2, s)
                )
            )

        tube(main, spans, path, tint, radius, detail)
    for spec in TABLES[section]:
        l, r, *_ = spec

        def edge(s, l=l, r=r, spec=spec):
            u = (s - l) / (r - l)
            return [shelf_at(spec, u, 0.96, k)[0] + V((0, 0.055, 0)) for k in (0, 1)]

        ss = np.linspace(l + 0.03, r - 0.03, lod(detail, 21, 11, 0, 35))
        tube(
            main,
            ss,
            edge,
            lambda _, s: mix(SCHIST, NACRE, 0.26 + 0.32 * (0.5 + 0.5 * sin(s * 0.21)) ** 2),
            lambda _, s, l=l, r=r: 0.12 + 0.49 * max(0, sin(math.pi * (s - l) / (r - l))) ** 0.74,
            detail,
        )
        for b in range(1 if detail == "far" else 3):
            a = l + (r - l) * (0.14 + 0.20 * b)
            z = np.linspace(a, a + 9.0, lod(detail, 10, 5, 0, 17))

            def branch(s, a=a, l=l, r=r, spec=spec):
                f = (s - a) / 9.0
                u = (s - l) / (r - l)
                return [
                    shelf_at(spec, u, -0.43 + 0.98 * f + 0.16 * sin(f * 3), k)[0]
                    + V((0, 1.48 * sin(math.pi * f) + 1.1, 0))
                    for k in (0, 1)
                ]

            tube(
                blood,
                z,
                branch,
                lambda _, s: mix(AQUA, APRICOT, 0.24 + 0.37 * sin(0.19 * s) ** 2),
                lambda _, s, a=a: 0.075 + 0.15 * max(0.0, sin(math.pi * (s - a) / 9.0)) ** 0.72,
                detail,
                thin=True,
            )
    return main, blood


def crest_point(s, v, k):
    u = (s - 350.0) / 86.0
    env = 0.045 + 0.955 * max(0.0, sin(math.pi * u)) ** 0.74
    # Two differentially grown laminae have fused into a single escarpment.
    # The second notch is broken down to its older, pale repair line.
    breaks = (
        1.0
        - 0.34 * math.exp(-(((u - 0.34) / 0.044) ** 2))
        - 0.59 * math.exp(-(((u - 0.68) / 0.035) ** 2))
        - 0.24 * math.exp(-(((u - 0.81) / 0.045) ** 2))
    )
    p = spine(s, 1.42 + 0.12 * sin(4.8 * u))[k]
    _, t, n = axis(s)
    rake = (17.1 + 4.3 * sin(u * 8.8)) * env
    crown = (17.8 + 4.2 * sin(6.7 * u + 0.5) + 2.1 * cos(19.3 * u)) * breaks
    p += n * env * (rake * v * (1 - 0.41 * k) + 2.6 * sin(math.pi * v + u * 8.4) * v)
    p += t * env * (10.8 * v * v - 2.3 * v + 2.15 * sin(3 * math.pi * v + u * 11.0) * v)
    p[1] += -2.5 + env * (crown * v**1.18 + 2.7 * sin(math.pi * v))
    p += k * env * v**1.18 * (V((0.0, 19.9 * breaks, 0.0)) + n * (-3.2) + t * 2.8)
    return p


def distal_crest(detail):
    main = Piece("The upturned ridge · vaulted growth margin", 0)
    # A few narrow erosional vents pierce the hinge and admit blue water on
    # the moving flank. The clipped triangles retain real hole walls at each LOD.
    holes = (
        (0.247, 0.36, 0.056, 0.143),
        (0.39, 0.41, 0.044, 0.197),
        (0.556, 0.45, 0.077, 0.190),
        (0.773, 0.42, 0.044, 0.140),
    )

    def field(u, v):
        return min(
            ((u - x + 0.012 * sin(v * 7.0 + x * 8)) / rx) ** 2
            + ((v - y + 0.025 * sin(u * 11)) / ry) ** 2
            - 1
            for x, y, rx, ry in holes
        )

    nu, nv = lod(detail, 64, 32, 28, 109), lod(detail, 15, 9, 8, 24)
    uv = [(i / nu, j / nv) for i in range(nu + 1) for j in range(nv + 1)]
    f = [field(u, v) for u, v in uv]
    cut = {}
    vertices = {}
    edges = {}

    def interp(i, j):
        key = tuple(sorted((i, j)))
        if key not in cut:
            v = f[i] / (f[i] - f[j])
            uv.append(tuple(mix(V(uv[i]), V(uv[j]), v)))
            f.append(0.0)
            cut[key] = len(uv) - 1
        return cut[key]

    def pair(i):
        if i in vertices:
            return vertices[i]
        u, v = uv[i]
        s = 350.0 + 86.0 * u
        _, _, n = axis(s)
        thickness = (0.23 + 1.86 * (1 - v) ** 1.48) * (
            0.31 + 0.69 * max(0, sin(math.pi * u)) ** 0.58
        )
        pp = [crest_point(s, v, k) for k in (0, 1)]
        rim = 0.085 + 0.23 * smooth(0.64, 1.0, v) + 0.24 * (1 - smooth(0, 0.47, abs(f[i])))
        c = mix(color(pp[0], s, v), NACRE, rim)
        inward = reef.normalized(n + V((0.0, -0.62 + 0.13 * v, 0.0)))
        a = main.point(pp[0] + inward * thickness, pp[1] + inward * thickness, c, s, 0.39)
        b = main.point(
            pp[0] - inward * thickness, pp[1] - inward * thickness, mix(c, FLESH, 0.20), s, 0.31
        )
        vertices[i] = (a, b)
        return a, b

    def add(ids):
        top = tuple(pair(i)[0] for i in ids)
        lower = tuple(pair(i)[1] for i in ids[::-1])
        main.faces.extend((top, lower))
        for i, j in zip(ids, ids[1:] + ids[:1]):
            if (j, i) in edges:
                del edges[j, i]
            else:
                edges[i, j] = 1

    for i in range(nu):
        for j in range(nv):
            a = i * (nv + 1) + j
            b = a + nv + 1
            for tri in ((a, b, b + 1), (a, b + 1, a + 1)):
                ids = []
                for l, r in zip(tri, tri[1:] + tri[:1]):
                    if f[l] >= 0:
                        ids.append(l)
                    if (f[l] < 0) != (f[r] < 0):
                        ids.append(interp(l, r))
                if len(ids) > 2:
                    add(ids)
    for i, j in edges:
        a, b = pair(i)
        c, d = pair(j)
        main.faces.append((c, a, b, d))
    return main


def crest_marks(detail):
    scars = Piece("Nacre in the broken skyline", 1)
    for a, b, v in (
        (352.0, 378.0, 0.84),
        (379.2, 409.0, 0.94),
        (411.0, 434.0, 0.86),
        (362.0, 394.0, 0.22),
        (396.0, 422.0, 0.29),
    ):
        ss = np.linspace(a, b, lod(detail, 17, 10, 0, 38))

        def lip(s, v=v):
            vv = v + 0.028 * sin(0.21 * s)
            _, _, n = axis(s)
            return [crest_point(s, vv, k) + n * (1.78 * (1 - vv) ** 1.4 + 0.30) for k in (0, 1)]

        tube(
            scars,
            ss,
            lip,
            lambda _, s: mix(AQUA, NACRE, 0.42 + 0.28 * cos(0.17 * s)),
            lambda _, s, a=a, b=b: 0.11 + 0.56 * max(0.0, sin(math.pi * (s - a) / (b - a))) ** 0.7,
            detail,
        )
    return scars


def colonies(section, detail):
    cups = Piece(f"Lantern sponges · reach {section + 1}", 1)
    stars = Piece(f"Feather stars · reach {section + 1}", 2)
    lo, hi = (AXIS[j] for j in SECTIONS[section])
    n = lod(detail, 8, 4, 0, 16)
    rng = np.random.default_rng(7920 + section * 91)
    for j in range(n):
        s = lo + 8 + (hi - lo - 17) * ((0.28 + j * 0.61803) % 1)
        a = 1.19 + 0.57 * ((j * 0.713) % 1)
        base = spine(s, a)
        _, t, across = axis(s)
        for b in range(lod(detail, 2, 1, 0, 4)):
            x = rng.uniform(-1.8, 1.8)
            z = rng.uniform(-1.1, 1.1)
            H = rng.uniform(0.68, 1.94) * (1.32 if j % 4 == 0 else 1.0)
            radius = H * rng.uniform(0.21, 0.34)
            lean = rng.uniform(-0.37, 0.37)
            rings = []
            for h, r in (
                (-0.08, 0.28),
                (0.28, 0.76),
                (0.68, 1.0),
                (0.97, 0.94),
                (1, 0.74),
                (0.70, 0.64),
                (0.41, 0.12),
            ):
                row = []
                for phi in np.linspace(0.0, TAU, lod(detail, 9, 6, 0, 15), endpoint=False):
                    w = radius * r * (1 + 0.10 * cos(3 * phi + j))
                    off = across * (x + H * lean * h + w * cos(phi)) + t * (z + w * sin(phi))
                    off[1] += 0.10 + H * (h + 0.041 * r * cos(3 * phi + j))
                    tint = (
                        mix(SCHIST, NACRE, 0.25 + 0.40 * h) if r > 0.65 else mix(DARK, LICHEN, 0.23)
                    )
                    row.append(cups.point(base[0] + off, base[1] + off, tint, s, 0.48))
                rings.append(row)
            cups.join(rings)
        if detail == "far" and j % 2:
            continue
        armcount = lod(detail, 6, 5, 0, 8)
        foot = base[0] + t * 2.45 + V((0, 1.75, 0))
        shift = base[1] - base[0]
        for k in range(armcount):
            phi = TAU * k / armcount + j * 0.42
            lateral = across * cos(phi) + t * sin(phi)
            sweep = across * -sin(phi) + t * cos(phi)
            length = 1.0 + 0.6 * (0.5 + 0.5 * sin(2.61 * k + j))

            def crown(u, foot=foot, lateral=lateral, length=length, sweep=sweep):
                return (
                    foot
                    + lateral * (length * (u + 0.19 * sin(math.pi * u)))
                    + sweep * (0.37 * u * u)
                    + V((0, length * (0.62 * u + 0.32 * sin(math.pi * u)), 0))
                )

            # The side pinnules grow in pairs from an inward-curved arm.
            parts = [(crown(0), crown(0.52), 0.105), (crown(0.5), crown(1), 0.071)]
            if detail != "far":
                for u in np.linspace(0.28, 0.87, lod(detail, 2, 0, 0, 4)):
                    for side in (-1, 1):
                        p = crown(u)
                        q = p + lateral * 0.22 + sweep * 0.23 * side + V((0, 0.16, 0))
                        parts.append((p, q, 0.047))
            for start, end, r in parts:
                d = reef.normalized(end - start)
                cross = reef.normalized(np.cross(d, [0.1, 0.9, 0.15]))
                other = np.cross(d, cross)
                rows = []
                for qpoint, taper in ((start, 1.0), (end, 0.40)):
                    row = []
                    for ph in np.linspace(0.0, TAU, lod(detail, 3, 3, 0, 5), endpoint=False):
                        p = qpoint + r * taper * (cross * cos(ph) + other * sin(ph))
                        row.append(
                            stars.point(
                                p, p + shift, mix(APRICOT, NACRE, 0.12 + 0.20 * taper), s, 0.48
                            )
                        )
                    rows.append(row)
                stars.join(rows)
    return cups, stars


def transverse(b, a, k, minor=False):
    """A compound tilted fault scarp growing out of the living shield.

    One shoulder cuts across the canyon. A shorter lobe returns beneath it.
    Cliffs follow the surveyed bed at the bottom and break into terraces above.
    """
    station = (354.0 + 42 * b if minor else 380.0 + 26 * b) + 3.5 * sin(math.pi * b)
    c, t, n = axis(station)
    span = 59.0 if minor else 88.0
    phase = 0.9 if minor else 2.2
    width = (11.0 if minor else 19.0) * (
        0.31 + 0.69 * max(0.0, sin(math.pi * (0.09 + 0.91 * b))) ** 0.62
    )
    rock = cos(a)
    top = 0.5 + 0.5 * sin(a)
    # The largest shelf is thickest at midspan. Beyond it the buttress fans
    # out slightly at its foot and then closes under a broken flint nose.
    chipped = 1.5 * sin(17 * b + phase) + 1.15 * cos(32 * b + phase) + 0.6 * sin(59 * b)
    ledges = (1.3 * sin(15 * top + 5 * b) + 0.9 * cos(31 * top - 3.6 * b)) * (
        1 - abs(2 * top - 1) ** 2
    )
    p = (
        c[:3]
        + n * (span * b - 5 + 3.2 * sin(2.2 * math.pi * b) * top)
        + t
        * (
            (11.0 if minor else 19.0) * sin(math.pi * b)
            + width * rock * (1.13 - 0.29 * top)
            + rock * ledges
        )
    )
    toe = ground(p[0], p[2]) - 11.0
    arch = 0.5 + 0.5 * sin(math.pi * b)
    if minor:
        roof = -107.0 + 15 * sin(math.pi * (b + 0.08)) - 13 * b + 4 * cos(11 * b)
    else:
        roof = (
            -74.0
            + 17 * sin(math.pi * (b + 0.02))
            + 3.5 * sin(15.5 * b)
            - 8.1 * math.exp(-(((b - 0.69) / 0.048) ** 2))
        )
    end = smooth(0.73, 1.0, b)
    roof = mix(roof, toe + 13.0, end**2)
    # Eccentric battered section: the partly buried end reads as a cliff
    # turning into its own sloping bed rather than a free-floating sail.
    p[1] = mix(toe, roof, top**0.65) + arch * top * (chipped + 2.5 * cos(3.5 * a + 12 * b))
    if k:
        lift = (21.0 if minor else 33.0) * (0.24 + 0.76 * sin(math.pi * (0.055 + 0.89 * b)) ** 0.62)
        lift *= top**1.56 * (1.0 - 0.92 * end)
        p += lift * (V((0.0, 1.0, 0.0)) + n * (0.12 + 0.09 * sin(4 * b)) + t * (0.14 * rock))
    return p, station + (span * 0.62) * b


def fossil_face(section, ring, u, detail, crest):
    """Column coordinates follow the exposed mineral beds in the parent skin."""
    if detail == "collision":
        return [(a, 0.0, 0.0) for a in np.linspace(0.0, TAU, 16, endpoint=False)]
    courses = (0.64, 1.10, 1.61, 2.14, 2.64, 3.16, 3.75, 4.45, 5.34, 5.90)
    if detail == "near":
        courses = (0.64, 1.10, 1.61, 2.14, 2.64, 3.16, 3.75)
    elif detail == "far":
        courses = (0.64, 1.61, 2.64, 3.75)
    samples = (
        ((-1, 0.0), (-0.64, 0.17), (0.06, 1.0), (0.7, 0.44), (1.0, 0.0))
        if detail != "far"
        else ((-1.0, 0.0), (0.12, 1.0), (1.0, 0.0))
    )
    # The tracks never cross. Each inlay narrows, breaks and disappears
    # within its own parent surface; no separate strip can cut the rock.
    result = []
    for i, base in enumerate(courses):
        center = (
            base
            + 0.09 * sin(7.8 * u + i * 0.61 + section)
            + 0.055 * sin(19 * u + i + ring)
            + 0.042 * sin(3 * u - 2.2 * i)
        )
        fade = 0.5 + 0.5 * sin(u * (18 + 1.37 * i) + 2 * i + section + 1.3 * sin(8 * u + i))
        strength = smooth(0.19, 0.78, fade) * (
            0.37 + 0.63 * smooth(0.03, 0.19, u) * (1.0 - smooth(0.84, 0.99, u))
        )
        half = (0.024 + 0.042 * (0.3 + 0.7 * fade)) * (1 if crest else 1.37)
        # Cluster samples at the eroded mineral/stone transition.
        row = []
        for frac, value in samples:
            row.append((center + frac * half, value * strength, (i % 3) * 0.5))
        result.append(row)
    # Each ring must have identical connectivity even where a track winds
    # across a regular sample. Subdivide the spaces between neighboring scars.
    gutter = lod(detail, 3, 2, 0, 5)
    merged = []
    for i, row in enumerate(result):
        merged.extend(row)
        last = row[-1][0]
        nxt = result[(i + 1) % len(result)][0][0] + (TAU if i == len(result) - 1 else 0)
        for j in range(1, gutter + 1):
            merged.append((mix(last, nxt, j / (gutter + 1)), 0.0, 0.0))
    return merged


def mineral_tint(ground_color, amount, variety):
    pigment = mix(LICHEN, NACRE, 0.31 + 0.43 * variety)
    return mix(ground_color, pigment, amount * (0.27 + 0.18 * variety))


def crosscanyon(detail, minor):
    name = "Lower returning lobe" if minor else "Great eastern scarp"
    shell = Piece(name + " · rooted transverse hinge", 0)
    rows = []
    for b in np.linspace(0, 1, lod(detail, 50, 26, 19, 73)):
        row = []
        for a, mark, variety in fossil_face(2, int(minor), b, detail, True):
            p, s = transverse(b, a, 0, minor)
            q, _ = transverse(b, a, 1, minor)
            vein = 0.5 + 0.5 * cos(9 * a + 4 * b + 1.9 * sin(8 * b - 0.7 * a))
            oxide = mix(color(p, s, cos(a)), LICHEN, 0.13 + 0.16 * vein**3)
            c = mineral_tint(oxide, mark, variety)
            _, t, _ = axis(min(s, AXIS[-1]))
            lip = reef.normalized(t * cos(a) + V((0.0, sin(a) * 0.7, 0))) * mark * 0.29
            row.append(shell.point(p + lip, q + lip, c, s, 0.38 + 0.11 * mark))
        rows.append(row)
    shell.join(rows)
    return shell


def parts(section, detail):
    out = [body(section, detail)]
    out.extend(shell_table(section, j, detail) for j in range(len(TABLES[section])))
    if section == 2:
        out.extend((distal_crest(detail), crosscanyon(detail, False), crosscanyon(detail, True)))
    if detail != "collision":
        out.extend(seams(section, detail))
        out.extend(colonies(section, detail))
        if section == 2:
            out.append(crest_marks(detail))
    return out


def positive(part):
    # A clipped dorsal mantle has two fronts and a continuous rim. Check the
    # closed collision envelope's signed orientation before packing its faces.
    p = np.asarray(part.p)
    a = []
    b = []
    c = []
    for f in part.faces:
        for j in range(1, len(f) - 1):
            a.append(f[0])
            b.append(f[j])
            c.append(f[j + 1])
    if np.einsum("ij,ij->", p[a], np.cross(p[b], p[c])) < 0:
        part.faces = [f[::-1] for f in part.faces]


def pack(section, detail):
    contact = detail == "collision"
    origin = V(ORIGINS[section])
    blocks = []
    tris = []
    counts = []
    first = 0
    for o in parts(section, detail):
        if "vaulted growth" in o.name:
            positive(o)
        m = reef.mesh(o)
        m.calc_loop_triangles()
        p = np.asarray(o.p)
        q = np.asarray(o.q)
        stride = 16 if contact else 26
        block = np.zeros((len(p), stride), np.uint8)
        for start, field, scale in ((0, p - origin, 128), (6, q - p, 512)):
            v = np.rint(field * scale)
            assert np.isfinite(v).all() and np.abs(v).max() < 32767
            block[:, start : start + 6] = v.astype("<i2").view(np.uint8).reshape(-1, 6)
        block[:, 12] = 255
        if not contact:
            block[:, 14:17] = reef.read_normal(m)
            m.vertices.foreach_set("co", reef.to_blender(q).ravel())
            m.update()
            block[:, 17:20] = reef.read_normal(m)
            for i, (a, b) in o.ring_normals.items():
                block[i, 14:17] = np.rint(a * 127).astype(np.int8).view(np.uint8)
                block[i, 17:20] = np.rint(b * 127).astype(np.int8).view(np.uint8)
            block[:, 20:23] = np.rint(np.clip(o.rgb, 0, 1) * 255).astype(np.uint8)
            block[:, 23] = o.material * 64 + np.rint(np.asarray(o.finish) * 63).astype(np.uint8)
        block[:, -2:] = np.rint(np.array(o.axial) * 32).astype("<u2").view(np.uint8).reshape(-1, 2)
        ix = np.asarray([tri.vertices[:] for tri in m.loop_triangles])
        points = np.rint((p - origin) * 128)[ix]
        ix = ix[
            np.linalg.norm(
                np.cross(points[:, 1] - points[:, 0], points[:, 2] - points[:, 0]), axis=1
            )
            > 0.1
        ]
        keep, remap = np.unique(ix, return_inverse=True)
        blocks.append(block[keep])
        tris.append(remap.reshape(-1) + first)
        counts.append(ix.size)
        first += len(keep)
        bpy.data.meshes.remove(m)
    assert first < 65536
    print(section, detail, first, "vertices", sum(counts) // 3, "triangles", flush=True)
    return (
        struct.pack("<III", first, sum(counts), len(counts))
        + np.concatenate(blocks).tobytes()
        + np.concatenate(tris).astype("<u2").tobytes()
        + np.asarray(counts, "<u4").tobytes()
    )


def export(path):
    path.mkdir(parents=True, exist_ok=True)
    for section in range(3):
        data = (
            b"CRDG"
            + struct.pack("<I3h", 1, *ORIGINS[section])
            + b"".join(pack(section, detail) for detail in ("near", "far", "collision"))
        )
        dest = path / f"choir-ridge-{section}.bin"
        temp = dest.with_suffix(".tmp")
        temp.write_bytes(data)
        temp.replace(dest)
        print(dest, len(data), "bytes", flush=True)


def wave_nodes():
    """Traveling pressure on the same axial field that the game decodes."""
    g = bpy.data.node_groups.new("One breath passes down the canyon", "GeometryNodeTree")
    geom = g.interface.new_socket(name="Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
    g.interface.new_socket(name="Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
    nodes, link = g.nodes, g.links.new

    def node(kind, name, x, y):
        n = nodes.new(kind)
        n.label = name
        n.location = (x, y)
        return n

    def bind(src, socket):
        if isinstance(src, (int, float)):
            socket.default_value = src
        else:
            link(src, socket)

    def math_node(op, a, b, name, x, y):
        n = node("ShaderNodeMath", name, x, y)
        n.operation = op
        bind(a, n.inputs[0])
        bind(b, n.inputs[1])
        return n.outputs[0]

    def step(field, start, end, name, x, y):
        n = node("ShaderNodeMapRange", name, x, y)
        n.interpolation_type = "SMOOTHSTEP"
        n.clamp = True
        bind(field, n.inputs["Value"])
        n.inputs["From Min"].default_value = start
        n.inputs["From Max"].default_value = end
        return n.outputs["Result"]

    incoming = node("NodeGroupInput", "Anatomical rest shape", -960, 380)
    heel = node("ShaderNodeValue", "Original mantle inflation", 80, 155).outputs[0]
    d = heel.driver_add("default_value").driver
    v = d.variables.new()
    v.name = "cantor"
    v.type = "SINGLE_PROP"
    v.targets[0].id = bpy.data.objects["Respiration · master control"]
    v.targets[0].data_path = '["Inhale"]'
    d.expression = "cantor"
    time = node("GeometryNodeInputSceneTime", "Elapsed time", -1190, -20)
    clock = math_node(
        "SUBTRACT", time.outputs["Frame"], 1.0, "Presentation starts at frame 1", -960, -35
    )
    age = math_node("DIVIDE", clock, 24.0, "Seconds at 24 fps", -760, -35)
    station = node("GeometryNodeInputNamedAttribute", "Metres along the anatomy", -1200, -260)
    station.data_type = "FLOAT"
    station.inputs["Name"].default_value = "Axial distance"
    s = station.outputs["Attribute"]
    arrival = math_node("DIVIDE", s, 62.0, "Pressure travels at 62 m/s", -945, -220)
    local = math_node("SUBTRACT", age, arrival, "Local time", -530, -45)
    up = step(local, 0.0, 2.55, "Draw in", -300, -35)
    down = step(local, 2.82, 6.0, "Release", -300, -295)
    release = math_node("SUBTRACT", 1.0, down, "Air space after the crest", -70, -260)
    w = math_node("MULTIPLY", up, release, "Pressure here", 125, -50)
    fade = step(s, 72.0, 125.0, "Continuous shoulder transition", -530, -550)
    difference = math_node("SUBTRACT", w, heel, "Difference from cantor", 340, -50)
    shift = math_node("MULTIPLY", fade, difference, "Joining tissue", 550, -80)
    blended = math_node("ADD", heel, shift, "Local inflation", 750, -80)
    displacement = node("GeometryNodeInputNamedAttribute", "Rest to full anatomical lift", 500, 150)
    displacement.data_type = "FLOAT_VECTOR"
    displacement.inputs["Name"].default_value = "Inhale delta"
    scale = node("ShaderNodeVectorMath", "Moving surface", 950, 100)
    scale.operation = "SCALE"
    link(displacement.outputs["Attribute"], scale.inputs[0])
    link(blended, scale.inputs["Scale"])
    pos = node("GeometryNodeSetPosition", "Pressurize this part", 1160, 340)
    link(incoming.outputs[geom.name], pos.inputs["Geometry"])
    link(scale.outputs["Vector"], pos.inputs["Offset"])
    out = node("NodeGroupOutput", "Shaped mantle", 1390, 340)
    link(pos.outputs["Geometry"], out.inputs["Geometry"])
    return g


def native(opt):
    # Append by opening the prior fully local scene, then save as a separate
    # standalone assembly. None of its three eye sculptures becomes a library link.
    bpy.ops.wm.open_mainfile(filepath=str(ROOT / "art/blender/choir-reef.blend"))
    scene = bpy.context.scene
    scene.name = "The Choir · a breath down the canyon"
    ensemble = bpy.data.collections["One reef · three eyes"]
    branch = bpy.data.collections.new("Down-canyon branch · three successive reaches")
    ensemble.children.link(branch)
    branch.asset_mark()
    branch.asset_data.description = "Four hundred and fifteen metres of living dorsal shelf continuous with the Choir's mantle. A single pressure front passes from the eyes to the far scarp."
    branch.asset_data.tags.new("Animated abyssal reef")
    branch.asset_data.tags.new("Metric sculpture")
    scene.frame_end = 349
    scene.render.fps = 24
    scene.render.fps_base = 1
    stage = bpy.data.collections["Water column and light"]
    mats = [
        bpy.data.materials[n]
        for n in (
            "Living basalt · pigment and encrustation",
            "Exposed shell · iridescent growth lamina",
            "Wet branchial tissue",
            "Inlaid blood vessels",
        )
    ]
    group = wave_nodes()
    for section, title in enumerate(
        ("01 · The joined shoulder", "02 · The submerged saddle", "03 · The rising escarpment")
    ):
        col = bpy.data.collections.new(title)
        branch.children.link(col)
        for part in parts(section, "studio"):
            if "vaulted growth" in part.name:
                positive(part)
            mesh = reef.mesh(part)
            mesh.materials.append(mats[part.material])
            colors = np.c_[np.clip(part.rgb, 0, 1), np.ones(len(part.p))].astype(np.float32)
            mesh.color_attributes.new("Pigment", "FLOAT_COLOR", "POINT").data.foreach_set(
                "color", colors.ravel()
            )
            mesh.attributes.new("Axial distance", "FLOAT", "POINT").data.foreach_set(
                "value", np.array(part.axial, np.float32)
            )
            dp = reef.to_blender(np.asarray(part.q) - np.asarray(part.p))
            mesh.attributes.new("Inhale delta", "FLOAT_VECTOR", "POINT").data.foreach_set(
                "vector", dp.ravel()
            )
            obj = bpy.data.objects.new(part.name, mesh)
            col.objects.link(obj)
            obj.shape_key_add(name="Resting shell")
            full = obj.shape_key_add(name="Full anatomical lift · sculpt reference", from_mix=False)
            full.data.foreach_set("co", reef.to_blender(part.q).ravel())
            full.value = 0.0
            mod = obj.modifiers.new("Traveling breath · 62 metres per second", "NODES")
            mod.node_group = group
        print("Native", title, flush=True)
    bed = bpy.data.objects["Surrounding basalt · studio ground"]
    m = bed.data
    m.clear_geometry()
    width = GROUND.shape[1]
    height = GROUND.shape[0]
    step = BED["step"]
    coords = [
        (BED["x"] + i * step, -(BED["z"] + j * step), GROUND[j, i])
        for j in range(height)
        for i in range(width)
    ]
    cells = [
        (a, a + width, a + width + 1, a + 1)
        for j in range(height - 1)
        for i in range(width - 1)
        for a in [j * width + i]
    ]
    m.from_pydata(coords, [], cells)
    m.update()
    m.polygons.foreach_set("use_smooth", np.ones(len(cells), bool))
    bed.name = "Surveyed seed 42 canyon · metre grid"
    bed["Source"] = "10 m grid sampled from native 2 m seabed; heights relative to the cantor"

    def place(data, p, focus):
        o = bpy.data.objects.new(data.name, data)
        stage.objects.link(o)
        o.location = (p[0], -p[2], p[1])
        o.rotation_euler = (
            (Vector((focus[0], -focus[2], focus[1])) - o.location)
            .to_track_quat("-Z", "Y")
            .to_euler()
        )
        return o

    def camera(title, p, focus, lens):
        data = bpy.data.cameras.new(title)
        data.lens = lens
        data.clip_end = 2200
        data.clip_start = 0.3
        return place(data, p, focus)

    def light(title, p, focus, x, y, power, color):
        data = bpy.data.lights.new(title, "AREA")
        data.shape = "RECTANGLE"
        data.size = x
        data.size_y = y
        data.energy = power
        data.color = color
        return place(data, p, focus)

    # Low-angle shafts rake the transverse profiles; a cooler broad fill
    # leaves the submerged saddle and rock behind the crown in silhouette.
    light(
        "Grazing blue on the outer reef",
        (-238, 40, 113),
        (-185, -79, 195),
        71,
        23,
        305000,
        (0.49, 0.75, 1.0),
    )
    light(
        "Pearl edge on the eastern scarp",
        (-145, 10, 248),
        (-175, -78, 193),
        45,
        14,
        112000,
        (0.76, 0.86, 0.81),
    )
    light(
        "Indigo over the submerged saddle",
        (-95, -17, 30),
        (-143, -107, 110),
        48,
        30,
        65000,
        (0.33, 0.61, 0.80),
    )
    light(
        "Warm reflected line in the slate",
        (-146, -70, 150),
        (-179, -83, 197),
        24,
        8,
        17700,
        (1.0, 0.58, 0.31),
    )
    fog = bpy.data.materials["Suspended blue water"].node_tree.nodes.get("Volume Scatter")
    if fog:
        fog.inputs["Density"].default_value = 0.00031
    scene.world.node_tree.nodes["Background"].inputs[1].default_value = 0.31
    portrait_camera = (328, 122, 82)
    wide = camera(
        "01 · Broadside elevation of the entire living shelf", portrait_camera, (-133, -74, 100), 35
    )
    wide.data.type = "ORTHO"
    wide.data.ortho_scale = 441.0
    camera("02 · Following the line down the shelf", (-83, 3, 90), (-180, -90, 203), 27)
    camera("03 · Inlaid mantle and crossover", (-115, -35, 152), (-169, -71, 207), 30)
    # Keep the complete surveyed bed as the Basis. This reversible study cut
    # lowers the far and foreground banks for an uninterrupted broadside
    # elevation. The true valley under the creature remains visible.
    bed.shape_key_add(name="Complete measured canyon")
    cut = bed.shape_key_add(name="Clear the banks for the side elevation", from_mix=False)
    profile = []
    for x, minus_z, y in coords:
        z = -minus_z
        dist = math.inf
        roof = -155.0
        for first, last in itertools.pairwise(STATIONS):
            d = last[[0, 2]] - first[[0, 2]]
            t = np.clip(np.dot(V((x, z)) - first[[0, 2]], d) / np.dot(d, d), 0.0, 1.0)
            pt = mix(first, last, t)
            gap = np.hypot(x - pt[0], z - pt[2])
            if gap < dist:
                dist = gap
                roof = pt[1]
        main = max(0.0, np.hypot(x * 0.73, z * 1.18) - 74.0)
        if main < dist:
            dist = main
            roof = -18.0
        ceiling = roof - 61.0 - 104.0 * smooth(14.0, 94.0, dist)
        profile.append((x, minus_z, min(y, ceiling)))
    cut.data.foreach_set("co", np.array(profile, np.float32).ravel())
    cut.value = 1.0
    bed["Study cut"] = (
        "Set the second shape key to zero to restore the complete, measured canyon walls."
    )
    # The same three optic heads track a passing swimmer in the runtime.
    # Seat each rear stalk back into its eye as it faces the elevation.
    from mathutils import Quaternion

    shifts = []
    for index, name in enumerate(("Cantor", "Upper sister", "Lower sister")):
        root = bpy.data.objects[name + " · eye axis"]
        socket = Vector((0, 5 * root.scale.y, root.scale.z))
        old = root.rotation_quaternion @ socket
        station = V((root.location.x, root.location.z, -root.location.y))
        toward = V(portrait_camera) - station
        yaw = math.atan2(toward[0], toward[2])
        pitch = math.atan2(toward[1], np.hypot(toward[0], toward[2]))
        root.rotation_quaternion = Quaternion((0, 0, 1), yaw) @ Quaternion((1, 0, 0), -pitch)
        shifts.append(root.rotation_quaternion @ socket - old)
        p = station + reef.normalized(toward) * 18 + V((0, 8, -4))
        light("Narrow strip reflected in " + name, p, station, 4.7, 1.0, 2200, (0.83, 0.9, 1.0))
    for o in ensemble.all_objects:
        if o.type != "MESH" or not o.data.shape_keys:
            continue
        follow = o.data.shape_keys.key_blocks.get("Follow the returning eyes")
        if not follow:
            continue
        field = o.data.attributes["Ocular station"]
        amount = o.data.attributes["Attachment weight"]
        xyz = np.zeros(3 * len(follow.data), np.float32)
        follow.data.foreach_get("co", xyz)
        xyz = xyz.reshape(-1, 3)
        stations = np.zeros(len(xyz), np.float32)
        weights = np.zeros_like(stations)
        field.data.foreach_get("value", stations)
        amount.data.foreach_get("value", weights)
        for index, d in enumerate(shifts):
            idx = np.flatnonzero(stations == index)
            xyz[idx] += weights[idx, None] * V(d)
        follow.data.foreach_set("co", xyz.ravel())
    for marker in list(scene.timeline_markers):
        scene.timeline_markers.remove(marker)
    for frame, label in (
        (1, "Quiet canyon"),
        (100, "Three eyes above the first pressure"),
        (146, "The shoulder admits water"),
        (183, "Pressure crosses the saddle"),
        (225, "The distant skyline lifts"),
        (349, "The whole body settles"),
    ):
        scene.timeline_markers.new(label, frame=frame)
    scene["Artist's notes"] = (
        "The three ordered section collections share an axial field in metres. Scrub the timeline for one traveling breath. Disable a part's Geometry Nodes modifier and raise its full-lift shape key to inspect the isolated anatomical endpoint. Both rest and full poses are kept in local mesh data."
    )
    scene["Terrain source"] = (
        "Seed 42, native 2 m terrain interpolated onto this 10 m survey for the Blender study. The canyon floor is stationary."
    )
    scene.render.resolution_x = 1312
    scene.render.resolution_y = 748
    scene.render.resolution_percentage = 100
    scene.render.threads_mode = "FIXED"
    scene.render.threads = 4
    scene.cycles.samples = 16
    scene.cycles.use_denoising = True
    bpy.context.preferences.filepaths.save_version = 0
    scene.camera = wide
    scene.frame_set(1)
    scene.render.filepath = "//"
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == "VIEW_3D":
                space = area.spaces.active
                space.region_3d.view_perspective = "CAMERA"
                space.region_3d.view_camera_zoom = 9
                space.clip_end = 2200
                space.overlay.show_overlays = False
                space.shading.color_type = "VERTEX"
                space.shading.show_shadows = True
    if opt.blend:
        opt.blend.parent.mkdir(parents=True, exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=str(opt.blend.resolve()), compress=True)
    if opt.study:
        opt.study.mkdir(parents=True, exist_ok=True)
        if opt.quick:
            scene.cycles.samples = 4
            scene.render.resolution_percentage = 48
        for name, cam, frame in (("cantor", wide, 104), ("crest", wide, 220)):
            scene.camera = cam
            scene.frame_set(frame)
            scene.render.filepath = str((opt.study / (name + ".png")).resolve())
            bpy.ops.render.render(write_still=True)
        if opt.blend:
            old_args = sys.argv[:]
            sys.argv = sys.argv[:1]
            try:
                from oculus import asset_preview
            finally:
                sys.argv = old_args
            asset_preview(branch, opt.study / "crest.png")
            scene.camera = wide
            scene.frame_set(1)
            scene.render.filepath = "//"
            scene.render.resolution_percentage = 100
            scene.cycles.samples = 16
            bpy.ops.wm.save_as_mainfile(filepath=str(opt.blend.resolve()), compress=True)


def options():
    parser = argparse.ArgumentParser()
    parser.add_argument("--assets", type=Path, default=ROOT / "assets")
    parser.add_argument("--blend", type=Path)
    parser.add_argument("--study", type=Path)
    parser.add_argument("--studio-only", action="store_true")
    parser.add_argument("--quick", action="store_true")
    return parser.parse_args(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])


if __name__ == "__main__":
    opt = options()
    if not opt.studio_only:
        export(opt.assets)
    if opt.blend or opt.study:
        native(opt)
