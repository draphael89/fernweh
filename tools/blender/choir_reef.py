"""Model the three eyes' common body, including its flexing branchial skeleton.

blender -b -t 4 --factory-startup -P tools/blender/choir_reef.py -- \
  --blend art/blender/choir-reef.blend --proof /path/to/frames

All anatomical coordinates in the generator use game metres (+Y up, +Z front).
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

REPO = Path(__file__).resolve().parents[2]
sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from choir_reef_colonies import reef_colonies

TAU = math.tau
sin, cos = math.sin, math.cos
V = np.array
STATIONS = ((0.0, 1.03, -5.15), (-35.0, 16.78, -20.90), (29.0, -6.13, -23.35))
SHALE = V((0.051, 0.087, 0.127))
INDIGO = V((0.071, 0.069, 0.127))
MUSCLE = V((0.184, 0.089, 0.116))
PEARL = V((0.397, 0.410, 0.371))
GREEN = V((0.093, 0.238, 0.227))
HONEY = V((0.538, 0.305, 0.141))
DETAIL = {"near": 0, "far": 1, "collision": 2, "studio": 3}


def lod(detail, near, far, hull, studio):
    return (near, far, hull, studio)[DETAIL[detail]]


def normalized(p):
    p = V(p, dtype=float)
    return p / max(1e-9, np.linalg.norm(p))


def mix(a, b, t):
    return (1 - t) * a + t * b


def ease(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def curve(points, t):
    points = np.asarray(points)
    f = np.clip(t, 0, 1) * (len(points) - 1)
    i = int(min(len(points) - 2, math.floor(f)))
    u = f - i
    a, b, c, d = (
        points[max(0, i - 1)],
        points[i],
        points[i + 1],
        points[min(len(points) - 1, i + 2)],
    )
    return 0.5 * (
        2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u**3
    )


def patina(p):
    x, y, z = p
    return (
        0.45 * sin(0.085 * x + 0.131 * z + 0.36 * sin(0.117 * y))
        + 0.32 * sin(0.243 * z - 0.174 * y + 0.067 * x)
        + 0.23 * cos(0.517 * x + 0.333 * y - 0.373 * z)
    )


def tissue(p, crust, edge=0):
    salt = patina(p)
    col = mix(SHALE, INDIGO, 0.45 + 0.40 * salt)
    weather = 0.5 + 0.5 * sin(p[1] * 0.68 + 0.087 * p[0] + 1.42 * sin(0.093 * p[2] + 0.17 * p[0]))
    col *= 0.62 + 0.38 * weather
    patches = ease(0.09, 0.75, salt) * (0.63 + 0.37 * cos(0.16 * p[2] + 0.23 * p[1]))
    col = mix(col, V((0.157, 0.193, 0.180)), 0.42 * patches)
    col = mix(
        col, GREEN, np.clip(0.19 + 0.19 * sin(p[0] * 0.117 - p[2] * 0.081) + 0.12 * salt, 0, 1)
    )
    col = mix(col, MUSCLE, crust * (0.33 + 0.25 * sin(0.171 * p[1] + 0.047 * p[2])))
    return mix(col, PEARL, np.clip(edge, 0, 0.80)) * (0.86 + 0.22 * salt)


class Piece:
    def __init__(self, name, material):
        self.name = name
        self.material = material
        self.p = []
        self.q = []
        self.rgb = []
        self.finish = []
        self.motion = []
        self.faces = []

    def vertex(self, p, q, color, finish=0.40, station=-1, weight=0.0):
        self.p.append(p)
        self.q.append(q)
        self.rgb.append(color)
        self.finish.append(finish)
        self.motion.append((station, weight))
        return len(self.p) - 1

    def join(self, rings):
        # Test this closed component independently. Front and back shell
        # terraces run in opposite directions around the same mantle.
        start = len(self.faces)
        for a, b in itertools.pairwise(rings):
            for j in range(len(a)):
                k = (j + 1) % len(a)
                self.faces.append((a[j], a[k], b[k], b[j]))
        self.faces.extend((tuple(reversed(rings[0])), tuple(rings[-1])))
        a, b = rings[len(rings) // 2 - 1 : len(rings) // 2 + 1]
        c = np.mean([self.p[id] for id in a + b], axis=0)
        votes = 0
        for j in range(len(a)):
            k = (j + 1) % len(a)
            p, q, r = self.p[a[j]], self.p[a[k]], self.p[b[j]]
            votes += np.dot(np.cross(q - p, r - p), p - c)
        if votes < 0:
            self.faces[start:] = [f[::-1] for f in self.faces[start:]]


def bulk_surface(s, a, inhale):
    x = -112 + 229 * s
    taper = 0.035 + 0.965 * max(0, sin(math.pi * s)) ** 0.52
    z = -18.4 - 7.4 * sin(4.8 * s + 0.17) + 8.3 * sin(8.1 * s - 0.80)
    y = -48.0 + 7.5 * sin(6.7 * s - 0.48) + 4.7 * cos(9.2 * s + 0.40)
    # Low stepped whaleback, table-like at the top and deeply keeled below.
    co, si = cos(a), sin(a)
    depth = (32.7 + 6.9 * sin(11.5 * s) + 2.5 * cos(27 * s)) * taper
    height = (17.8 + 4.6 * cos(7.3 * s + 0.43) + 1.7 * sin(18.1 * s)) * taper
    ripple = (
        0.035 * sin(5 * a + 9.8 * s) + 0.030 * cos(8 * a - 13.5 * s) + 0.018 * sin(14 * a + 28 * s)
    )
    z += (math.copysign(abs(co) ** 0.78, co) + ripple) * depth
    y += (math.copysign(abs(si) ** 0.73, si) + ripple * 0.61) * height
    # Accreted islands break the smooth outer shield. The near eye passage at
    # x+8..20 is naturally below these dissected ridges on the outer lobes.
    exposed = max(0.0, si) ** 1.5
    facets = 2.7 * sin(26 * s + 3.2 * a) + 1.8 * cos(43 * s - 4.8 * a) + 1.1 * sin(71 * s + 2 * a)
    y += taper * exposed * facets
    z += taper * cos(a) * (1.85 * sin(30 * s + 4 * a) + 1.13 * sin(57 * s - 3 * a))
    x += taper * (2.2 * cos(a * 2 + 0.41) + 1.5 * sin(4 * a + 7.4 * s))
    p = V((x, y, z))
    top = 0.12 + 0.88 * ease(-0.6, 0.7, si)
    q = p + taper * V(
        (
            1.15 * sin(s * 6 + a),
            4.9 * top + 0.55 * cos(4 * a + 5 * s),
            (2.95 * co + 0.68 * sin(2 * a)) * top,
        )
    )
    return q if inhale else p


def trunk(detail):
    nt, na = lod(detail, 87, 44, 18, 143), lod(detail, 36, 20, 10, 60)
    obj = Piece("Ventral mantle · buried stratified shield", 0)
    rings = []
    for s in np.linspace(0, 1, nt):
        ring = []
        for a in np.linspace(0, TAU, na, endpoint=False):
            p = bulk_surface(s, a, False)
            q = bulk_surface(s, a, True)
            edge = 0.12 * max(0, sin(p[1] * 0.54 + 1.8 * sin(p[0] * 0.059) + 0.082 * p[2])) ** 3
            ring.append(obj.vertex(p, q, tissue(p, 0.55, edge), 0.44))
        rings.append(ring)
    obj.join(rings)
    return obj


# Independent anatomical vaults bridge the wide inhalant clefts. The irregular
# western buttress splits into two arches. The compressed east side has one.
ARCHES = [
    [
        (-99, -45, -9, 7, 6),
        (-86, -27, -20, 9, 6.5),
        (-72, -3, -31, 9, 5.1),
        (-57, 5.3, -34, 7.6, 4.2),
        (-43, -1.5, -32, 5.4, 4.5),
        (-34, -30, -23, 9.1, 6),
        (-27, -44, -10, 10, 7),
    ],
    [
        (-70, -41, -8, 8, 6),
        (-58, -19, -17, 6.8, 5.2),
        (-48, 2.4, -24, 5.2, 4),
        (-37, 7, -26, 5.4, 3.7),
        (-27, -5, -26, 5.7, 3.9),
        (-25, -33, -19, 9, 6),
    ],
    [
        (-36, -41, -46, 10, 7),
        (-26, -22, -48, 8, 6.1),
        (-16, -1.8, -46, 8.4, 5),
        (-1, 7.6, -41, 8.6, 4.5),
        (14, 8.9, -39, 8.1, 4.2),
        (27, 5.2, -40, 6.8, 3.4),
        (37, -5.9, -44, 6.3, 3.9),
        (47, -31, -43, 9, 5.4),
        (50, -49, -32, 10, 7),
    ],
    [
        (40, -48, -19, 8, 6),
        (47, -27, -30, 7, 5),
        (51, -14, -36, 5.6, 4),
        (62, -7, -40, 6.6, 3.7),
        (73, -5, -36, 6.3, 4.3),
        (87, -27, -27, 6.7, 5.2),
        (103, -51, -12, 9, 8),
    ],
]
PEDUNCLES = [
    [
        (-12, -42, -12, 9, 7.2),
        (-9, -27, -13, 8, 7),
        (-5, -16, -11, 6.1, 5.3),
        (-2, -8, -7.9, 4.8, 4.3),
        (*STATIONS[0], 3.6, 3.1),
    ],
    [
        (-55, -28, -28, 9, 7),
        (-48, -14, -24, 7.2, 6.2),
        (-45, -1, -24, 5.4, 4.6),
        (-41, 8.4, -22.6, 3.8, 3.6),
        (*STATIONS[1], 2.7, 2.5),
    ],
    [
        (44, -35, -34, 7.1, 6.1),
        (39, -25, -31, 6.3, 5.1),
        (32, -18, -28, 4.9, 4.2),
        (29, -12, -25, 4.1, 3.8),
        (*STATIONS[2], 3.1, 2.8),
    ],
]


class Vault:
    def __init__(self, points, index, station=-1):
        self.points = np.asarray(points, float).copy()
        self.index = index
        self.station = station
        if station < 0:
            for i, row in enumerate(self.points):
                u = i / (len(self.points) - 1)
                span = sin(math.pi * u) ** 0.72
                row[2] += (9.0, 6.0, 11.0, 8.0)[index] + (22.0, 19.0, 44.0, 20.0)[index] * span
                row[0] += (-3.0, -6.0, 2.0, 5.0)[index] * span

    def frame(self, s):
        v = curve(self.points, s)
        t = normalized(
            curve(self.points, min(1, s + 0.003))[:3] - curve(self.points, max(0, s - 0.003))[:3]
        )
        across = normalized(np.cross(t, [0.0, 0.0, 1.0]))
        front = normalized(np.cross(across, t))
        return v, across, front

    def weight(self, s):
        return float(ease(0.16, 1.0, s)) if self.station >= 0 else 0.0

    def surface(self, s, a, inhale):
        v, u, w = self.frame(s)
        j = self.index
        env = max(0, sin(math.pi * s)) ** 0.80
        radius = (
            1
            + 0.11 * cos(3 * a + 0.84 * sin(4.7 * s) + j * 0.63)
            + 0.047 * sin(5 * a - 7 * s + j)
            + 0.034 * sin(9 * a + 12 * s)
        )
        p = v[:3] + (u * (v[4] * sin(a)) + w * v[3] * cos(a)) * radius
        if j == 2:
            # The arc sweeps upstream to place the heads against the high
            # mantle on return. Its middle rolls back like a scalloped shell
            # edge, leaving the oblique incoming sightline to the upper eye.
            p[2] -= 15 * math.exp(-(((p[0] + 4) / 10) ** 4))
        if self.station >= 0:
            d = V((1.6 * sin(s * 4.4 + j), 3.8, 1.9 * cos(s * 4.1 + j))) * env
        else:
            d = V((1.8 * cos(j + 2.1 * s), 6.6 - 0.6 * j, -2.5 - 0.75 * cos(j + 5 * s))) * env
            d += env * w * cos(a) * 0.95 + u * sin(a) * 0.46 * env
        return p + d if inhale else p

    def geometry(self, detail):
        j = self.index
        st = self.station
        obj = Piece(
            f"Pharyngeal arch {j + 1:02d}" if st < 0 else f"Ocular peduncle {st + 1:02d}", 0
        )
        nt, na = lod(detail, 32, 16, 10, 50), lod(detail, 19, 11, 8, 30)
        rings = []
        for s in np.linspace(0.0, 1.0, nt):
            ring = []
            for a in np.linspace(0, TAU, na, endpoint=False):
                p = self.surface(s, a, False)
                q = self.surface(s, a, True)
                ridges = (0.5 + 0.5 * cos(5 * a + 1.1 * sin(8 * s + j))) ** 5
                flake = ease(-0.35, 0.55, patina(p))
                col = tissue(p, 0.75, 0.10 + 0.34 * ridges * flake)
                ring.append(obj.vertex(p, q, col, 0.44, st, self.weight(s)))
            rings.append(ring)
        obj.join(rings)
        return obj


def spindle(obj, rest, full, radii, colors, finish, weights, sections):
    def sections_at(points):
        out = []
        for j, p in enumerate(points):
            d = normalized(points[min(j + 1, len(points) - 1)] - points[max(0, j - 1)])
            # The pair of poses uses a fixed reference vector so a strand never
            # flips its section through the middle of an inhalation.
            axis = normalized(np.cross(d, [0.13, 0.39, 1.0]))
            if np.linalg.norm(axis) < 0.1:
                axis = normalized(np.cross(d, [1, 0, 0]))
            up = normalized(np.cross(d, axis))
            out.append(
                [
                    p + (axis * cos(a) + up * sin(a)) * radii[j]
                    for a in np.linspace(0, TAU, sections, endpoint=False)
                ]
            )
        return out

    rings = []
    for j, (a, b) in enumerate(zip(sections_at(rest), sections_at(full))):
        rings.append([obj.vertex(p, q, colors[j], finish, *weights[j]) for p, q in zip(a, b)])
    obj.join(rings)


def flutes(detail, vault):
    nacre = Piece("Eroded nacre of the mantle costae", 1)
    blood = Piece("Capillaries in the branchial groove", 3)
    n = lod(detail, 22, 11, 0, 38)
    nr = lod(detail, 6, 4, 0, 8)
    for j in range(4 if vault.station < 0 else 3):
        start = (0.08, 0.40, 0.16, 0.57)[j] + 0.036 * sin(vault.index + j)
        end = min(0.97, start + (0.39, 0.48, 0.31, 0.36)[j] + 0.068 * cos(vault.index * 0.83 + j))
        svals = np.linspace(start, end, n)
        pp = [[], []]
        r = []
        c = []
        weights = []
        for s in svals:
            a = (
                math.pi
                - 0.51
                + j * 0.47
                + 0.51 * sin(4.2 * s + vault.index + j * 0.53)
                + 0.17 * sin(13 * s + j)
            )
            for k in (0, 1):
                pp[k].append(vault.surface(s, a, k))
            grain = 0.52 + 0.48 * sin(s * 9 + j) ** 2
            r.append(
                (0.18 + 0.39 * grain)
                * (0.14 + 0.86 * max(0.0, sin(math.pi * (s - start) / (end - start))) ** 0.65)
            )
            c.append(mix(tissue(pp[0][-1], 0.57, 0.12), PEARL, 0.13 + 0.24 * grain))
            weights.append((vault.station, vault.weight(s)))
        spindle(nacre, *pp, r, c, 0.37, weights, nr)
    for j in range(2):
        ss = np.linspace(0.17 + 0.07 * j, 0.71 + 0.09 * j, lod(detail, 18, 8, 0, 30))
        p = []
        q = []
        w = []
        for s in ss:
            a = math.pi - 0.58 + j * 1.66 + 0.28 * sin(5.3 * s + vault.index) + 0.06 * sin(24 * s)
            p.append(vault.surface(s, a, False))
            q.append(vault.surface(s, a, True))
            w.append((vault.station, vault.weight(s)))
        color = mix(HONEY, GREEN, 0.33 + 0.18 * j)
        spindle(
            blood,
            p,
            q,
            [0.13 + 0.13 * sin(math.pi * t) ** 1.4 for t in np.linspace(0, 1, len(p))],
            [color * (0.80 + 0.18 * sin(k * 0.34)) for k in range(len(p))],
            0.63,
            w,
            nr - 1,
        )
    return nacre, blood


def shelves(detail):
    lamina = Piece("Overlapping erosion terraces and split scutes", 1)
    n = lod(detail, 32, 15, 0, 49)
    for j, (lo, hi, a) in enumerate(
        (
            (0.03, 0.38, 2.74),
            (0.21, 0.56, 2.91),
            (0.57, 0.97, 2.62),
            (0.08, 0.31, 3.04),
            (0.44, 0.82, 3.04),
            (0.60, 0.96, 3.36),
            (0.02, 0.40, 0.73),
            (0.35, 0.74, 0.61),
            (0.64, 0.98, 0.81),
        )
    ):
        rings = []
        for t in np.linspace(0, 1, n):
            s = lo + (hi - lo) * t
            env = 0.045 + 0.955 * sin(math.pi * t) ** 0.70
            theta = a + 0.14 * sin(t * 5.9 + j) + 0.093 * sin(t * 11.4 + j * 0.76)
            ring = []
            for ang in np.linspace(0, TAU, lod(detail, 10, 6, 0, 16), endpoint=False):
                v = (1 + cos(ang)) * 0.5
                slope = env * (0.9 * sin(ang) - v * 0.72)
                pp = []
                for k in (0, 1):
                    p = bulk_surface(s, theta + 0.14 * (1 - v), k)
                    breadth = env * (3.8 + 2.2 * sin(s * 17 + j) ** 2 + 1.3 * sin(14 * t + j)) * v
                    p += V(
                        (
                            env * v * (0.85 * sin(10 * t + j) + 1.9),
                            slope + v * env * k * 0.92,
                            cos(a) * breadth * (1 + 0.20 * k),
                        )
                    )
                    pp.append(p)
                edge = 0.16 + 0.47 * (v**1.8) * (0.65 + 0.35 * sin(9 * s + j) ** 2)
                ring.append(lamina.vertex(*pp, tissue(pp[0], 0.50, edge), 0.41))
            rings.append(ring)
        lamina.join(rings)
    return lamina


def fan(detail, vault):
    leaves = Piece("Branchial baleen · pleated living lamellae", 2)
    veins = Piece("Fine afferent vessels in the gill fans", 3)
    # Keep the clear eastern half of the central arch open for a passing body.
    intervals = (
        ((0.21, 0.41, 5), (0.55, 0.73, 4)),
        ((0.28, 0.42, 4),),
        ((0.16, 0.245, 4), (0.755, 0.84, 4)),
        ((0.28, 0.43, 5), (0.60, 0.75, 4)),
    )[vault.index]
    phase = 0.73 * vault.index
    for start, end, count in intervals:
        if detail == "far":
            count = max(4, round(count * 0.60))
        for j, s in enumerate(np.linspace(start, end, count)):
            h = (
                5.9 + 5.6 * max(0, sin(math.pi * (s - 0.10))) ** 0.9 + 2.6 * sin(48 * s + phase)
            ) * (0.62 + 0.62 * (0.5 + 0.5 * sin(j * 4.29 + phase)))
            angle = math.pi + 0.43 + 0.27 * sin(s * 8.4 + phase)
            width = 0.91 + 0.88 * sin(j * 1.23 + phase) ** 2

            def sample(t, lane, inhale, s=s, angle=angle, width=width, h=h, j=j):
                base = vault.surface(s + lane * 0.012 * (1 - t), angle, inhale)
                env = sin(math.pi * t) ** 0.65 + 0.19 * (1 - t)
                edge = width * env * (1 + 0.12 * sin(t * 12 + j))
                # Pleats gather against the arch at rest. The entire bank fans
                # aft on inhale, lifting and separating its recurved tips.
                p = base + V(
                    (
                        lane * edge
                        + h * (0.21 + 0.22 * cos(j + phase)) * t * t
                        + 2.6 * sin(t * math.pi) * sin(j + 0.7),
                        -h * t + 0.8 * lane * t * t,
                        -0.65
                        - h * (0.16 * t + (0.37 + 0.17 * sin(j + phase)) * t * t)
                        + lane * env * (1.15 * sin(t * 4.2 + j))
                        + 0.73 * cos(5.2 * t + j) * env,
                    )
                )
                p += inhale * V(
                    (-0.75 * sin(j * 0.34 + 0.6) * t * t, h * 0.32 * t * t, -h * 0.42 * t**1.6)
                )
                return p

            n = lod(detail, 10, 4, 0, 18)
            fork = (j + vault.index) % 3 != 0
            spans = [(0, 0.43, 0), (0.37, 1, -1), (0.37, 0.94, 1)] if fork else [(0, 1, 0)]
            for start_t, end_t, branch in spans:
                rings = []
                for u in np.linspace(0, 1, n):
                    t = start_t + (end_t - start_t) * u
                    ring = []
                    for a in np.linspace(0, TAU, lod(detail, 8, 4, 0, 12), endpoint=False):
                        lane = cos(a) * (0.49 if branch else 1.0)
                        if branch:
                            lane += branch * (0.23 + 0.93 * sin(math.pi * u) ** 0.77 + 0.21 * u)
                        p, q = (sample(t, lane, k) for k in (0, 1))
                        thickness = 0.065 + 0.33 * sin(math.pi * t) ** 0.6
                        p[2] += sin(a) * thickness
                        q[2] += sin(a) * thickness
                        col = mix(MUSCLE, GREEN, 0.30 + 0.29 * sin(t * 4 + j * 0.38 + 2 * lane))
                        col = mix(
                            col,
                            PEARL,
                            0.043 + 0.21 * abs(cos(a)) ** 4 * (0.65 + 0.35 * sin(t * 6 + j)),
                        )
                        ring.append(leaves.vertex(p, q, col, 0.29 + 0.12 * t))
                    rings.append(ring)
                leaves.join(rings)
            if j % 3 == 0:
                tt = np.linspace(0.09, 0.89, lod(detail, 8, 4, 0, 14))
                path = [
                    [sample(t, -0.44 + 0.16 * sin(t * 4), k) - V((0, 0, 0.31)) for t in tt]
                    for k in (0, 1)
                ]
                spindle(
                    veins,
                    *path,
                    [0.10 + 0.06 * sin(math.pi * t) for t in tt],
                    [mix(HONEY, GREEN, 0.32 + t * 0.37) for t in tt],
                    0.48,
                    [(-1, 0)] * len(tt),
                    lod(detail, 4, 3, 0, 6),
                )
    return leaves, veins


def basal_anchors(detail):
    # Five bent septa split a continuous lower animal. Their broad shoulders
    # overlap inside the mantle. The narrowest sections open dark interstices
    # about halfway to the bed; below them the plates flare into the rock.
    roots = []
    for k, (x, z, dx, dz, rx, rz, bottom) in enumerate(
        (
            (-85, -16, -9, 10, 18, 14, -170),
            (-55, -23, 11, -12, 26, 19, -189),
            (-14, -21, -12, 2, 31, 23, -198),
            (33, -17, 8, 9, 28, 20, -187),
            (76, -12, 13, -11, 24, 17, -170),
        )
    ):
        obj = Piece(f"Buried basal septum {k + 1:02d}", 0)
        nt, na = lod(detail, 18, 10, 5, 32), lod(detail, 20, 12, 8, 36)
        rings = []
        for t in np.linspace(0, 1, nt):
            ring = []
            # t=1 plugs into a shield lobe instead of terminating on its surface.
            y = mix(bottom, -47.0, t)
            center = V(
                (
                    x + dx * (1 - t) + 5 * cos(k + 0.6 + 4.7 * t),
                    y,
                    z + dz * (1 - t) + 6 * sin(3.6 * t + 0.7 * k),
                )
            )
            waist = 0.60 + 0.65 * (2 * t - 1) ** 2 + 0.12 * sin(7 * t + 0.8 * k)
            for a in np.linspace(0, TAU, na, endpoint=False):
                h = waist * (
                    1 + 0.14 * cos(4 * a + 0.66 * k + 1.9 * t) + 0.067 * cos(7 * a - 2.4 * t)
                )
                p = center + V((h * rx * cos(a), 1.4 * sin(3 * a + 0.9 * k), h * rz * sin(a)))
                q = p + V((0.83 * sin(k + 1.9 * t), 2.83, 1.36 * cos(k + 1.2))) * t**3
                seam = 0.063 * (0.5 + 0.5 * cos(6 * a + 3.4 * t)) ** 3
                c = tissue(p, 0.39, seam) * (0.44 + 0.33 * t)
                ring.append(obj.vertex(p, q, c, 0.38))
            rings.append(ring)
        obj.join(rings)
        roots.append(obj)
    return roots


def hoods(detail, vault, cheek=False):
    """A thick mantle sheet surrounds true perforations, including in collision.

    Clip each small surface triangle against elliptical excurrent openings.
    The same intersections are shared by adjacent faces and connected across
    the thickness to leave a continuous wet lip on the inside of every hole.
    """
    j = vault.index
    lo, hi, depth, drop, skew = (
        (0.06, 0.79, 28, 22, 4),
        (0.22, 0.90, 17, 14, -3),
        (0.17, 0.78, 29, 2.2, -4),
        (0.25, 0.95, 27, 17, 4),
    )[j]
    if cheek:
        lo, hi = {0: (0.10, 0.61), 2: (0.057, 0.24), 3: (0.50, 0.95)}[j]
    holes = (
        ((0.28, 0.54, 0.093, 0.22), (0.61, 0.48, 0.118, 0.26), (0.83, 0.65, 0.057, 0.16)),
        ((0.40, 0.51, 0.136, 0.25), (0.75, 0.42, 0.081, 0.23)),
        ((0.20, 0.47, 0.073, 0.21), (0.47, 0.58, 0.088, 0.29), (0.78, 0.48, 0.12, 0.23)),
        ((0.24, 0.56, 0.11, 0.24), (0.56, 0.48, 0.093, 0.28), (0.84, 0.41, 0.082, 0.22)),
    )[j]
    if j == 2 and not cheek:
        # An excurrent cleft divides the great median operculum into offset
        # shoulders. Both high and low sightlines pass between its nodal bases.
        holes = (*holes, (0.55, 0.64, 0.34, 1.16))
    if cheek:
        holes = (
            (0.20, 0.65, 0.082, 0.19),
            (0.43, 0.48, 0.109, 0.31),
            (0.71, 0.54, 0.13, 0.27),
            (0.89, 0.72, 0.043, 0.12),
        )

    def field(u, v):
        return min(
            ((u - x + 0.024 * sin(TAU * (v - y) + j)) / rx) ** 2
            + ((v - y + 0.027 * sin(6.8 * u + j)) / ry) ** 2
            - 1
            for x, y, rx, ry in holes
        )

    def skin(u, v, k):
        s = lo + (hi - lo) * u
        env = 0.25 + 0.75 * sin(math.pi * u) ** 0.65
        a = math.pi - 0.45 - 0.93 * v + 0.12 * sin(4.8 * u + j)
        p = vault.surface(s, a, k)
        if cheek:
            # The outer bays are thick living cheeks, perforated through to
            # their black chambers. Their bottom lips fan down into the flank,
            # so they read as one eroded animal from a horizontal approach.
            fall = max(5.6, p[1] + 35.0 + 1.9 * sin(6 * u + j))
            scallop = 0.21 * sin(8 * u + j) + 0.13 * sin(18 * u - 0.5 * j)
            p += V(
                (
                    env * (4.2 * sin(5 * u + j) * v + 4.4 * sin(math.pi * v)),
                    -fall * v * (1 + 0.19 * scallop) + 1.2 * sin(9 * u + j) * sin(math.pi * v),
                    -env * (16 * v + 3.8 * sin(math.pi * v) + 2.7 * scallop * v),
                )
            )
            p += k * V((1.3 * v * env, 3.4 * env * sin(math.pi * v), -3.1 * sin(math.pi * v)))
            return p
        edge = 0.85 * sin(7.3 * u + j) + 0.57 * cos(19 * u - j) + 0.24 * sin(34 * u + j)
        p += V(
            (
                skew * v * env + 1.7 * sin(6 * u + j) * v * v,
                env * (5.7 * sin(math.pi * v) - drop * v**1.48 + 1.13 * edge * (1 - v) ** 2),
                env * (depth * (v - 0.19) + 3.2 * edge * (1 - v) ** 2 + 1.8 * sin(5 * u + j) * v),
            )
        )
        p += k * V((1.35 * v * env, 3.85 * env * sin(math.pi * v), -2.4 * env * (1 - v) ** 1.7))
        return p

    obj = Piece(
        ("Perforated branchial cheek " if cheek else "Fenestrated operculum ") + str(j + 1), 0
    )
    nu, nv = lod(detail, 31, 16, 12, 49), lod(detail, 16, 8, 8, 24)
    uv = [(i / nu, k / nv) for i in range(nu + 1) for k in range(nv + 1)]
    f = [field(u, v) for u, v in uv]
    edgepoints = {}
    vertices = {}
    sides = {}

    def cut(i, k):
        key = tuple(sorted((i, k)))
        if key not in edgepoints:
            z = f[i] / (f[i] - f[k])
            uv.append(tuple(mix(V(uv[i]), V(uv[k]), z)))
            f.append(0.0)
            edgepoints[key] = len(uv) - 1
        return edgepoints[key]

    def pair(i):
        if i not in vertices:
            u, v = uv[i]
            ps = []
            for k in (0, 1):
                p = skin(u, v, k)
                # The vaulted outer face and its inner lining separate at the
                # lower lip; the lining is cooler and recessed down the throat.
                n = normalized(
                    V((-0.19 * cos(5 * u + j), -0.18, -1.0))
                    if cheek
                    else V((-0.12 * cos(5 * u + j), 1.0, -0.34 + 0.61 * v))
                )
                thickness = (1.18 + 0.83 * sin(math.pi * v) + 0.48 * sin(9 * u + j) ** 2) * (
                    0.54 + 0.46 * sin(math.pi * u) ** 0.4
                )
                ps.append((p, p - n * thickness))
            lime = (
                0.16
                + 0.20 * max(0, 1.0 - abs(f[i]) / 0.43)
                + 0.13 * max(0, cos(10 * v + 3 * sin(6 * u + j))) ** 4
            )
            top = obj.vertex(ps[0][0], ps[1][0], tissue(ps[0][0], 0.77, lime), 0.41)
            under = obj.vertex(
                ps[0][1], ps[1][1], mix(tissue(ps[0][1], 0.7, 0.055), MUSCLE, 0.24), 0.30
            )
            vertices[i] = (top, under)
        return vertices[i]

    def face(ids):
        # Clipping preserves the site's UV ordering. Face upward on the back
        # side of the shell (in this patch increasing x followed by +z).
        if not cheek:
            ids = ids[::-1]
        obj.faces.append(tuple(pair(i)[0] for i in ids))
        obj.faces.append(tuple(pair(i)[1] for i in ids[::-1]))
        for i, k in zip(ids, ids[1:] + ids[:1]):
            if (k, i) in sides:
                del sides[k, i]
            else:
                sides[i, k] = True

    for i in range(nu):
        for k in range(nv):
            a = i * (nv + 1) + k
            b = a + nv + 1
            for tri in ((a, b, b + 1), (a, b + 1, a + 1)):
                ids = []
                for m, h in zip(tri, tri[1:] + tri[:1]):
                    if f[m] >= 0:
                        ids.append(m)
                    if (f[m] < 0) != (f[h] < 0):
                        ids.append(cut(m, h))
                if len(ids) >= 3:
                    face(ids)
    for i, k in sides:
        a, b = pair(i)
        c, d = pair(k)
        obj.faces.append((c, a, b, d))
    return obj


def scutes(detail):
    """Small eroded facets bridge the bare stone mass and its wet living edge."""
    obj = Piece("Imbricated valve scars at the shoulder", 1)
    for j in range(lod(detail, 23, 9, 0, 29)):
        band = j % 3
        s = 0.055 + 0.88 * (j * 0.61803399 % 1)
        a = 1.18 + 0.33 * band + 0.26 * sin(j * 5.12)
        base = bulk_surface(s, a, False)
        delta = bulk_surface(s, a, True) - base
        size = (1.3 + 0.94 * (0.5 + 0.5 * sin(3.7 * j))) * (1 + 0.8 * (j % 4 == 0))
        rings = []
        for t in np.linspace(0.01, 0.99, lod(detail, 6, 4, 0, 9)):
            row = []
            for phi in np.linspace(0, TAU, lod(detail, 10, 6, 0, 15), endpoint=False):
                r = sin(math.pi * t) ** 0.58 * (0.88 + 0.16 * cos(3 * phi + 0.3 * j))
                p = base + size * V(
                    (
                        (2 * t - 1) * 2.1,
                        0.14 + 0.58 * r * sin(phi) - 0.26 * t,
                        r * cos(phi) + 0.36 * sin(t * 2.9 + j),
                    )
                )
                row.append(
                    obj.vertex(p, p + delta, tissue(p, 0.48, 0.06 + 0.17 * max(0, sin(phi))), 0.39)
                )
            rings.append(row)
        obj.join(rings)
    return obj


def spur_surface(t, a, k):
    # The old animal disappears obliquely down-canyon. Most of its volume
    # is buried at the east edge, but this western lobe exposes successively
    # deeper growth bands and ends as a ragged tongue on the basalt slope.
    path = curve(
        [
            (-63, -49, -18, 25, 17),
            (-88, -51, -30, 30, 21),
            (-109, -61, -39, 32, 19),
            (-128, -76, -58, 27, 18),
            (-144, -84, -84, 25, 17),
            (-163, -105, -97, 21, 14),
            (-188, -119, -106, 22, 12),
            (-211, -142, -123, 11, 7),
            (-224, -160, -139, 2, 1.8),
        ],
        t,
    )
    bend = 0.65 + 0.35 * cos(5.3 * t)
    rx = path[3] * (1 + 0.10 * cos(3 * a + 9 * t) + 0.049 * sin(7 * a - 12 * t))
    ry = path[4] * (1 + 0.10 * cos(4 * a - 7 * t) + 0.064 * sin(6 * a + 18 * t))
    n = V((-0.54 * bend, 0, 0.89))
    p = (
        path[:3]
        + n * rx * math.copysign(abs(cos(a)) ** 0.72, cos(a))
        + V((0, ry * math.copysign(abs(sin(a)) ** 0.8, sin(a)), 0))
    )
    p += k * (1 - t) ** 1.7 * V((-0.61, 2.2 * (0.42 + 0.58 * max(0, sin(a))), 0.58 * cos(a)))
    return p


def extension(detail):
    solid = Piece("Canyonward lobe · exposed flank of the buried animal", 0)
    rings = []
    for t in np.linspace(0, 1, lod(detail, 58, 30, 14, 95)):
        row = []
        for a in np.linspace(0, TAU, lod(detail, 26, 16, 9, 42), endpoint=False):
            p = spur_surface(t, a, 0)
            q = spur_surface(t, a, 1)
            strata = 0.045 + 0.12 * max(0, cos(15 * a + 8.2 * t + 1.3 * sin(12 * t))) ** 3
            row.append(solid.vertex(p, q, tissue(p, 0.46, strata) * (0.94 - 0.18 * t), 0.37))
        rings.append(row)
    solid.join(rings)
    return solid


def flank_scars(detail):
    plates = Piece("Fractured growth bands of the western lobe", 1)
    for j in range(lod(detail, 14, 8, 0, 18)):
        left = 0.04 + 0.63 * ((j * 0.421) % 1)
        right = min(0.99, left + 0.13 + 0.18 * ((j * 0.32) % 1))
        theta = 0.93 + (j % 4) * 0.46 + 0.33 * sin(2.2 * j)
        rings = []
        for t in np.linspace(0, 1, lod(detail, 16, 9, 0, 26)):
            s = left + (right - left) * t
            env = 0.05 + 0.95 * sin(math.pi * t) ** 0.65
            a = theta + 0.12 * sin(t * 4.2 + j) + 0.08 * sin(t * 11 + j)
            row = []
            for v in np.linspace(0, TAU, lod(detail, 8, 4, 0, 12), endpoint=False):
                ang = a + 0.045 * sin(v) * env
                p = spur_surface(s, ang, 0)
                q = spur_surface(s, ang, 1)
                ridge = (0.55 + 0.45 * cos(v)) * (1.4 + 0.7 * sin(s * 41 + j)) * env
                displacement = ridge * V((-0.55 * cos(ang), sin(ang), 0.89 * cos(ang)))
                col = tissue(p, 0.5, 0.14 + 0.26 * (0.5 + 0.5 * cos(v)) ** 2)
                row.append(plates.vertex(p + displacement, q + displacement, col, 0.35))
            rings.append(row)
        plates.join(rings)
    return plates


def pockmarks(detail):
    pores = Piece("Encrusted sensory pits · ancestral growth patches", 1)
    count = lod(detail, 34, 8, 0, 62)
    for j in range(count):
        # Clustered, shallow nacre-lined pits, dark at their eccentric centre.
        seed = j % 5
        s = (0.13, 0.31, 0.43, 0.69, 0.82)[seed] + 0.027 * sin(j * 2.31)
        theta = (1.76, 2.32, 2.65, 1.34, 2.17)[seed] + 0.18 * cos(j * 1.86)
        p = bulk_surface(s, theta, 0)
        delta = bulk_surface(s, theta, 1) - p
        along = normalized(bulk_surface(s + 0.003, theta, 0) - bulk_surface(s - 0.003, theta, 0))
        across = normalized(bulk_surface(s, theta + 0.015, 0) - bulk_surface(s, theta - 0.015, 0))
        normal = normalized(np.cross(along, across))
        if normal[1] < 0:
            normal *= -1
        across = normalized(np.cross(normal, along))
        size = 0.61 + 1.09 * (0.5 + 0.5 * sin(j * 2.71)) ** 1.9
        rings = []
        for radius, height, level in (
            (1.25, -0.11, 0.09),
            (1, 0.17, 0.31),
            (0.73, 0.32, 0.49),
            (0.57, 0.17, 0.26),
            (0.36, 0.08, 0.045),
            (0.06, 0.06, 0),
        ):
            row = []
            for a in np.linspace(0, TAU, lod(detail, 12, 7, 0, 18), endpoint=False):
                wob = 0.98 + 0.11 * cos(3 * a + j) + 0.05 * sin(5 * a - 0.3 * j)
                pos = p + size * (
                    along * radius * wob * 1.26 * cos(a)
                    + across * radius * wob * 0.76 * sin(a)
                    + normal * (height + 0.037 * cos(5 * a + j))
                )
                col = tissue(pos, 0.57, level) * (0.37 + 0.63 * min(1, radius))
                row.append(pores.vertex(pos, pos + delta, col, 0.38))
            rings.append(row)
        pores.join(rings)
    return pores


def body(detail):
    majors = [Vault(p, i) for i, p in enumerate(ARCHES)]
    nerves = [Vault(p, 4 + i, i) for i, p in enumerate(PEDUNCLES)]
    parts = [
        trunk(detail),
        extension(detail),
        *basal_anchors(detail),
        *(v.geometry(detail) for v in majors + nerves),
    ]
    parts.extend(hoods(detail, v) for v in majors)
    parts.extend(hoods(detail, majors[j], cheek=True) for j in (0, 2, 3))
    if detail != "collision":
        parts.extend((shelves(detail), scutes(detail), flank_scars(detail), pockmarks(detail)))
        for v in majors + nerves:
            parts.extend(flutes(detail, v))
        for v in majors:
            parts.extend(fan(detail, v))
        parts.append(reef_colonies(detail, Piece, bulk_surface, majors))
    return parts


def to_blender(p):
    p = np.asarray(p, np.float32)[:, [0, 2, 1]].copy()
    p[:, 1] *= -1
    return p


def mesh(part):
    m = bpy.data.meshes.new(part.name)
    m.from_pydata(to_blender(part.p), [], part.faces)
    m.update()
    m.polygons.foreach_set("use_smooth", np.ones(len(m.polygons), bool))
    return m


def read_normal(m):
    n = np.zeros(len(m.vertices) * 3, np.float32)
    m.vertices.foreach_get("normal", n)
    n = n.reshape(-1, 3)[:, [0, 2, 1]].copy()
    n[:, 2] *= -1
    n[np.linalg.norm(n, axis=1) < 0.5] = [0, 1, 0]
    return np.rint(n * 127).astype(np.int8).view(np.uint8)


def pack(parts, level):
    collision = level == "collision"
    chunks = []
    indices = []
    counts = []
    total = 0
    for part in parts:
        m = mesh(part)
        m.calc_loop_triangles()
        p = np.asarray(part.p)
        q = np.asarray(part.q)
        vert = np.zeros((len(p), 14 if collision else 24), np.uint8)
        for j, (field, scale) in enumerate(((p, 128), (q - p, 512))):
            v = np.rint(field * scale)
            assert np.isfinite(v).all() and np.max(np.abs(v)) < 32767
            vert[:, 6 * j : 6 * j + 6] = v.astype("<i2").view(np.uint8).reshape(-1, 6)
        motion = np.asarray(part.motion)
        vert[:, 12] = motion[:, 0].astype(np.int8).view(np.uint8)
        vert[:, 13] = np.rint(motion[:, 1] * 255).astype(np.uint8)
        tri = np.array([t.vertices[:] for t in m.loop_triangles])
        points = np.rint(p * 128)[tri]
        tri = tri[
            np.linalg.norm(
                np.cross(points[:, 1] - points[:, 0], points[:, 2] - points[:, 0]), axis=1
            )
            > 0.1
        ]
        if not collision:
            vert[:, 14:17] = read_normal(m)
            m.vertices.foreach_set("co", to_blender(q).ravel())
            m.update()
            vert[:, 17:20] = read_normal(m)
            vert[:, 20:23] = np.rint(np.clip(part.rgb, 0, 1) * 255).astype(np.uint8)
            vert[:, 23] = part.material * 64 + np.rint(np.clip(part.finish, 0, 1) * 63).astype(
                np.uint8
            )
        ids, ix = np.unique(tri, return_inverse=True)
        chunks.append(vert[ids])
        indices.append(ix.reshape(-1) + total)
        total += len(ids)
        counts.append(tri.size)
        bpy.data.meshes.remove(m)
    assert total < 65536
    print(
        level,
        total,
        "vertices",
        sum(counts) // 3,
        "triangles",
        len(parts),
        "components",
        flush=True,
    )
    return (
        struct.pack("<III", total, sum(counts), len(parts))
        + np.concatenate(chunks).tobytes()
        + np.concatenate(indices).astype("<u2").tobytes()
        + np.array(counts, "<u4").tobytes()
    )


def export(asset):
    data = (
        b"CHRF"
        + struct.pack("<I", 1)
        + b"".join(pack(body(k), k) for k in ("near", "far", "collision"))
    )
    asset.parent.mkdir(parents=True, exist_ok=True)
    staged = asset.with_suffix(".tmp")
    staged.write_bytes(data)
    staged.replace(asset)
    print("Wrote", asset, len(data), "bytes", flush=True)


def args():
    parser = argparse.ArgumentParser()
    parser.add_argument("--asset", type=Path, default=REPO / "assets/choir-reef.bin")
    parser.add_argument("--blend", type=Path)
    parser.add_argument("--proof", type=Path)
    parser.add_argument("--quick", action="store_true")
    parser.add_argument("--studio-only", action="store_true")
    return parser.parse_args(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])


def materials():
    mats = []
    for k, name in enumerate(
        (
            "Living basalt · pigment and encrustation",
            "Exposed shell · iridescent growth lamina",
            "Wet branchial tissue",
            "Inlaid blood vessels",
        )
    ):
        mat = bpy.data.materials.new(name)
        if bpy.app.version < (5, 0, 0):
            mat.use_nodes = True
        tree = mat.node_tree
        nodes = tree.nodes
        link = tree.links.new
        bs = nodes["Principled BSDF"]
        col = nodes.new("ShaderNodeVertexColor")
        col.layer_name = "Pigment"
        coords = nodes.new("ShaderNodeTexCoord")
        noise = nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 0.68 if k == 0 else 1.36
        noise.inputs["Detail"].default_value = 4.2
        noise.inputs["Roughness"].default_value = 0.69
        link(coords.outputs["Object"], noise.inputs["Vector"])
        bump = nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = 0.34 if k == 0 else 0.19
        bump.inputs["Distance"].default_value = 0.34 if k == 0 else 0.14
        link(noise.outputs["Fac"], bump.inputs["Height"])
        link(bump.outputs[0], bs.inputs["Normal"])
        ramp = nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].position = 0.22
        ramp.color_ramp.elements[0].color = (0.34, 0.32, 0.40, 1)
        ramp.color_ramp.elements[1].position = 0.77
        ramp.color_ramp.elements[1].color = (0.98, 0.98, 0.94, 1)
        link(noise.outputs["Fac"], ramp.inputs[0])
        shade = nodes.new("ShaderNodeMixRGB")
        shade.blend_type = "MULTIPLY"
        shade.inputs[0].default_value = 0.55
        link(col.outputs[0], shade.inputs[1])
        link(ramp.outputs[0], shade.inputs[2])
        link(shade.outputs[0], bs.inputs["Base Color"])
        bs.inputs["Roughness"].default_value = (0.64, 0.43, 0.39, 0.32)[k]
        # Clusters of mineral cells sit over finer skin pores. Cascaded bump
        # carries their concave rim through the same colour/pigment contacts.
        if k in (0, 1, 2):
            cells = nodes.new("ShaderNodeTexVoronoi")
            cells.feature = "DISTANCE_TO_EDGE"
            cells.distance = "EUCLIDEAN"
            cells.inputs["Scale"].default_value = (0.51, 0.80, 1.25)[k]
            # Warp mineral seams before distance-to-edge: real shoulders break
            # into crooked patches of shell rather than equally spaced cells.
            warp = nodes.new("ShaderNodeTexNoise")
            warp.inputs["Scale"].default_value = 0.37
            warp.inputs["Detail"].default_value = 3.1
            link(coords.outputs["Object"], warp.inputs["Vector"])
            displace = nodes.new("ShaderNodeVectorMath")
            displace.operation = "SCALE"
            displace.inputs[3].default_value = 2.3
            link(warp.outputs["Color"], displace.inputs[0])
            scatter = nodes.new("ShaderNodeVectorMath")
            scatter.operation = "ADD"
            link(coords.outputs["Object"], scatter.inputs[0])
            link(displace.outputs[0], scatter.inputs[1])
            link(scatter.outputs[0], cells.inputs["Vector"])
            crust = nodes.new("ShaderNodeValToRGB")
            cr = crust.color_ramp
            cr.elements[0].position = 0.016
            cr.elements[0].color = (0.34, 0.39, 0.41, 1)
            cr.elements[1].position = 0.145
            cr.elements[1].color = (0.92, 0.96, 0.91, 1)
            link(cells.outputs["Distance"], crust.inputs[0])
            stone = nodes.new("ShaderNodeMixRGB")
            stone.blend_type = "MULTIPLY"
            stone.inputs[0].default_value = 0.35 if k == 0 else 0.21
            link(shade.outputs[0], stone.inputs[1])
            link(crust.outputs[0], stone.inputs[2])
            link(stone.outputs[0], bs.inputs["Base Color"])
            mineral = nodes.new("ShaderNodeBump")
            mineral.inputs["Strength"].default_value = 0.27 if k == 0 else 0.18
            mineral.inputs["Distance"].default_value = 0.28 if k == 0 else 0.16
            link(crust.outputs[0], mineral.inputs["Height"])
            link(bump.outputs[0], mineral.inputs["Normal"])
            link(mineral.outputs[0], bs.inputs["Normal"])
            rough = nodes.new("ShaderNodeMapRange")
            rough.inputs["To Min"].default_value = (0.41, 0.29, 0.27)[k]
            rough.inputs["To Max"].default_value = (0.88, 0.63, 0.62)[k]
            link(noise.outputs["Fac"], rough.inputs[0])
            link(rough.outputs[0], bs.inputs["Roughness"])
        bs.inputs["Metallic"].default_value = (0.025, 0.14, 0.034, 0.12)[k]
        bs.inputs["Coat Weight"].default_value = (0.042, 0.24, 0.22, 0.18)[k]
        bs.inputs["Coat Roughness"].default_value = (0.26, 0.20, 0.23, 0.24)[k]
        if k == 1:
            bs.inputs["Thin Film Thickness"].default_value = 398.0
            bs.inputs["Thin Film IOR"].default_value = 1.43
        if k == 2:
            bs.inputs["Subsurface Weight"].default_value = 0.11
            bs.inputs["Subsurface Scale"].default_value = 0.22
        if k == 3:
            link(col.outputs[0], bs.inputs["Emission Color"])
            bs.inputs["Emission Strength"].default_value = 0.47
        mats.append(mat)
    return mats


def choir_heads(ensemble):
    # Pull the physical eye and valves from the original editable Blender
    # study. Stage three linked meshes so the full scene travels in one file.
    source = REPO / "art/blender/unblinking-choir.blend"
    with bpy.data.libraries.load(str(source), link=False) as (_src, dst):
        dst.collections = ["Cantor"]
    source_collection = dst.collections[0]
    original = [ob for ob in source_collection.objects if ob.type == "MESH"]
    for ob in original:
        ob.animation_data_clear()
        keys = ob.data.shape_keys
        if keys:
            keys.animation_data_clear()
            for key in list(keys.key_blocks)[1:]:
                key.value = (
                    0.66
                    if key.name == "Choir hood opens"
                    else 0.31
                    if key.name == "Inhale and follow the current"
                    else 0.0
                )
        mat = ob.data.materials[0]
        if mat.node_tree:
            mat.node_tree.animation_data_clear()
            for node in mat.node_tree.nodes:
                if node.label == "Raking light reaches the iris":
                    node.inputs[0].default_value = 0.98
            bs = mat.node_tree.nodes.get("Principled BSDF")
            if bs and "iris chromatophores" in mat.name:
                bs.inputs["Emission Strength"].default_value = 0.80
    offsets = []
    for i, (name, station, scale) in enumerate(
        (
            ("Cantor", (0, 0, 0), 1.03),
            ("Upper sister", (-35, 16, -17), 0.78),
            ("Lower sister", (29, -7, -19), 0.87),
        )
    ):
        col = bpy.data.collections.new(name + " · returning gaze")
        ensemble.children.link(col)
        root = bpy.data.objects.new(name + " · eye axis", None)
        col.objects.link(root)
        root.location = (station[0], -station[2], station[1])
        root.scale = (scale,) * 3
        root.empty_display_size = 0.8
        target = V((-9.0, -5.0, -111.0)) - V(station)
        yaw = math.atan2(target[0], target[2])
        pitch = math.atan2(target[1], np.hypot(target[0], target[2]))
        root.rotation_mode = "QUATERNION"
        from mathutils import Quaternion

        root.rotation_quaternion = Quaternion((0, 0, 1), yaw) @ Quaternion((1, 0, 0), -pitch)
        for base in original:
            ob = base.copy()
            col.objects.link(ob)
            ob.parent = root
        # Stalk attachment follows the same rear mantle point the game sends.
        tip = root.rotation_quaternion @ Vector((0, 5 * scale, scale))
        tip = V((tip.x, tip.z, -tip.y)) + V(station)
        offsets.append(tip - V(STATIONS[i]))
    bpy.data.collections.remove(source_collection)
    return np.asarray(offsets)


def native(options):
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete()
    scene = bpy.context.scene
    scene.name = "The body beneath the Choir"
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.length_unit = "METERS"
    scene.frame_start = 1
    scene.frame_end = 231
    scene.render.fps = 24
    ensemble = bpy.data.collections.new("One reef · three eyes")
    scene.collection.children.link(ensemble)
    ensemble.asset_mark()
    ensemble.asset_data.author = "Fernweh"
    ensemble.asset_data.description = "A living canyon flank with branchial hoods, wet combs, three ocular peduncles and one animated inhalation."
    ensemble.asset_data.tags.new("Abyssal fauna")
    ensemble.asset_data.tags.new("Shape keys")
    study = bpy.data.collections.new("Water column and light")
    scene.collection.children.link(study)
    layers = []
    for name in (
        "Mantle, foundations and vaulted opercula",
        "Nacre, sensory pits and scars",
        "Pleated excurrent gills",
        "Capillaries",
    ):
        layer = bpy.data.collections.new(name)
        ensemble.children.link(layer)
        layers.append(layer)
    control = bpy.data.objects.new("Respiration · master control", None)
    ensemble.objects.link(control)
    control.empty_display_size = 1.8
    control["Inhale"] = 0.0
    control.id_properties_ui("Inhale").update(min=0, max=1)
    for frame, val in (
        (1, 0.0),
        (13, 0.0),
        (92, 0.97),
        (104, 1.0),
        (124, 0.95),
        (203, 0.0),
        (231, 0.0),
    ):
        control["Inhale"] = val
        control.keyframe_insert('["Inhale"]', frame=frame)
    mats = materials()
    offsets = choir_heads(ensemble)
    parts = body("studio")
    for part in parts:
        m = mesh(part)
        m.materials.append(mats[part.material])
        rgba = np.column_stack((np.clip(part.rgb, 0, 1), np.ones(len(part.p)))).astype(np.float32)
        m.color_attributes.new("Pigment", "FLOAT_COLOR", "POINT").data.foreach_set(
            "color", rgba.ravel()
        )
        mo = np.array(part.motion, np.float32)
        for axis, label in enumerate(("Ocular station", "Attachment weight")):
            m.attributes.new(label, "FLOAT", "POINT").data.foreach_set(
                "value", np.ascontiguousarray(mo[:, axis])
            )
        obj = bpy.data.objects.new(part.name, m)
        layers[part.material].objects.link(obj)
        obj.shape_key_add(name="Resting body")
        breath = obj.shape_key_add(name="One slow inhalation", from_mix=False)
        breath.data.foreach_set("co", to_blender(part.q).ravel())
        f = breath.driver_add("value")
        v = f.driver.variables.new()
        v.name = "inflation"
        v.type = "SINGLE_PROP"
        v.targets[0].id = control
        v.targets[0].data_path = '["Inhale"]'
        f.driver.expression = "inflation"
        if (mo[:, 0] >= 0).any():
            shift = np.zeros_like(np.asarray(part.p))
            for i in range(3):
                mask = mo[:, 0] == i
                shift[mask] = offsets[i] * mo[mask, 1, None]
            turn = obj.shape_key_add(name="Follow the returning eyes", from_mix=False)
            turn.data.foreach_set("co", to_blender(np.asarray(part.p) + shift).ravel())
            turn.value = 1.0

    def put(data, pos, aim):
        obj = bpy.data.objects.new(data.name, data)
        study.objects.link(obj)
        obj.location = (pos[0], -pos[2], pos[1])
        obj.rotation_euler = (
            (Vector((aim[0], -aim[2], aim[1])) - obj.location).to_track_quat("-Z", "Y").to_euler()
        )
        return obj

    def lamp(name, pos, aim, size, dy, power, color):
        light = bpy.data.lights.new(name, "AREA")
        light.shape = "RECTANGLE"
        light.size = size
        light.size_y = dy
        light.energy = power
        light.color = color
        return put(light, pos, aim)

    lamp(
        "Blue daylight in the canyon",
        (-105, 109, -71),
        (-23, -21, -10),
        75,
        37,
        205000,
        (0.38, 0.67, 1.0),
    )
    lamp(
        "Aperture in the far water", (67, 44, 59), (4, -15, -11), 47, 12, 108000, (0.34, 0.82, 0.79)
    )
    lamp(
        "Grazing light beneath the valves",
        (74, 28, -87),
        (10, -13, -7),
        21,
        48,
        105000,
        (0.65, 0.77, 1.0),
    )
    lamp(
        "Amber return in the living nacre",
        (-74, 9, -36),
        (-17, -15, -13),
        23,
        5,
        16500,
        (1.0, 0.53, 0.29),
    )
    lamp(
        "Light on the exposed abyssal flank",
        (-193, -19, -111),
        (-113, -78, -43),
        36,
        19,
        42500,
        (0.30, 0.52, 0.78),
    )
    # A narrow stripe in the three corneal films locates their scale.
    for p in STATIONS:
        p = V(p)
        lamp(
            "Water reflection at an optic",
            p + V((-6, 9, -12)),
            p,
            2.8,
            0.41,
            530,
            (0.72, 0.88, 1.0),
        )

    def camera(name, pos, at, lens):
        c = bpy.data.cameras.new(name)
        c.lens = lens
        c.clip_end = 1800
        c.clip_start = 0.25
        return put(c, pos, at)

    whole = camera("The living continental shelf", (116, 60, -260), (-30, -45, -20), 34)
    returned = camera("Looking back at the eyes", (-12, 7, -143), (-4, -9, -2), 36)
    branch = camera("Inside an opercular vault", (-68, 1, -71), (-41, -7, -1), 33)
    ground = bpy.data.meshes.new("Submarine canyon floor for the portrait")
    vertices = []
    faces = []
    # The physical basin below the home choir, sampled at 20 x 16 m in seed 42.
    # Beyond this measured area the studio continues its outer slope.
    seabed = np.array(
        [
            [-172, -178, -177, -168, -165, -177, -176, -172, -176, -119, -32],
            [-165, -176, -164, -162, -172, -175, -171, -164, -176, -141, -48],
            [-158, -165, -160, -161, -165, -162, -160, -161, -169, -143, -70],
            [-140, -159, -158, -162, -162, -159, -159, -160, -160, -143, -79],
            [-132, -152, -155, -159, -160, -157, -157, -159, -157, -139, -97],
            [-128, -144, -151, -158, -155, -146, -156, -157, -146, -139, -117],
            [-125, -134, -149, -155, -143, -143, -153, -150, -141, -141, -115],
        ]
    )
    xs = np.linspace(-100, 100, 11)
    zs = np.linspace(-64, 32, 7)
    rng = np.random.default_rng(434)
    for i, x in enumerate(np.linspace(-555, 530, 47)):
        for j, z in enumerate(np.linspace(-442, 421, 39)):
            y = (
                -173
                + 11 * sin(x * 0.018 + z * 0.024)
                + 8 * cos(z * 0.029 - x * 0.012)
                + rng.uniform(-3.0, 3.0)
            )
            y += 94 * ease(54, 270, x) * (0.90 + 0.10 * cos(z * 0.031))
            field = float(np.interp(z, zs, [np.interp(x, xs, row) for row in seabed]))
            exterior = max(0, abs(x) - 100.0, -64 - z, z - 32.0)
            y = mix(field, y, ease(0, 110, exterior))
            vertices.append((x, -z, y))
            if i and j:
                a = i * 39 + j
                faces.append((a - 40, a - 1, a, a - 39))
    ground.from_pydata(vertices, [], faces)
    ground.update()
    bed = bpy.data.objects.new("Surrounding basalt · studio ground", ground)
    study.objects.link(bed)
    mat = bpy.data.materials.new("Deep silt")
    mat.diffuse_color = (0.016, 0.028, 0.052, 1)
    rock = mat.node_tree.nodes.get("Principled BSDF")
    rock.inputs["Base Color"].default_value = (0.016, 0.028, 0.052, 1)
    rock.inputs["Roughness"].default_value = 0.87
    rock = mat.node_tree.nodes.get("Principled BSDF")
    rock.inputs["Base Color"].default_value = (0.016, 0.028, 0.052, 1)
    rock.inputs["Roughness"].default_value = 0.87
    ground.materials.append(mat)
    for f in ground.polygons:
        f.use_smooth = True
    world = scene.world
    tree = world.node_tree
    nodes = tree.nodes
    bg = nodes["Background"]
    gradient = nodes.new("ShaderNodeValToRGB")
    r = gradient.color_ramp
    r.elements[0].position = 0.0
    r.elements[0].color = (0.007, 0.017, 0.036, 1)
    r.elements[1].position = 0.53
    r.elements[1].color = (0.041, 0.101, 0.141, 1)
    tex = nodes.new("ShaderNodeTexCoord")
    ch = nodes.new("ShaderNodeSeparateXYZ")
    tree.links.new(tex.outputs["Normal"], ch.inputs[0])
    tree.links.new(ch.outputs["Z"], gradient.inputs[0])
    tree.links.new(gradient.outputs[0], bg.inputs[0])
    bg.inputs[1].default_value = 0.46
    fog = bpy.data.materials.new("Suspended blue water")
    nt = fog.node_tree
    nt.nodes.remove(nt.nodes["Principled BSDF"])
    vol = nt.nodes.new("ShaderNodeVolumeScatter")
    vol.inputs["Density"].default_value = 0.00105
    vol.inputs["Color"].default_value = (0.32, 0.48, 0.67, 1)
    vol.inputs["Anisotropy"].default_value = 0.32
    nt.links.new(vol.outputs[0], nt.nodes["Material Output"].inputs["Volume"])
    bpy.ops.mesh.primitive_cube_add(size=1, location=(-45, 13, -53))
    water = bpy.context.object
    water.name = "Water between the returner and the living flank"
    water.scale = (760, 760, 500)
    water.display_type = "WIRE"
    for col in list(water.users_collection):
        col.objects.unlink(water)
    study.objects.link(water)
    water.data.materials.append(fog)
    scene.cycles.volume_bounces = 1
    scene.render.engine = "CYCLES"
    scene.render.threads_mode = "FIXED"
    scene.render.threads = 4
    scene.cycles.samples = 18
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 5
    scene.render.resolution_x = 1340
    scene.render.resolution_y = 748
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene["Body origin"] = (
        "Cantor territory in world metres. Y-up game source converts to Z-up Blender. Three physical peduncles follow the gaze; each hard structure has a closed, deforming contact envelope."
    )
    for frame, name in (
        (1, "At rest"),
        (48, "Admitting water"),
        (104, "Full inspiration"),
        (163, "Release"),
        (231, "Quiet"),
    ):
        scene.timeline_markers.new(name, frame=frame)
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == "VIEW_3D":
                space = area.spaces.active
                space.overlay.show_overlays = False
                space.shading.color_type = "VERTEX"
                space.region_3d.view_perspective = "CAMERA"
                space.region_3d.view_camera_zoom = 12
    bpy.context.preferences.filepaths.save_version = 0
    scene.camera = whole
    scene.frame_set(1)
    if options.blend:
        options.blend.parent.mkdir(parents=True, exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=str(options.blend.resolve()), compress=True)
    if options.proof:
        options.proof.mkdir(parents=True, exist_ok=True)
        if options.quick:
            scene.cycles.samples = 5
            scene.render.resolution_percentage = 45
        for name, cam, frame in (
            ("shelf", whole, 104),
            ("rest", returned, 1),
            ("inhale", returned, 104),
            ("folds", branch, 104),
        ):
            scene.camera = cam
            scene.frame_set(frame)
            scene.render.filepath = str((options.proof / (name + ".png")).resolve())
            bpy.ops.render.render(write_still=True)
        if options.blend:
            sys.dont_write_bytecode = True
            sys.path.insert(0, str(Path(__file__).resolve().parent))
            # The original library uses its own CLI. Share just its established
            # thumbnail convention and leave both source argument sets intact.
            file_args = sys.argv[:]
            sys.argv = sys.argv[:1]
            try:
                from oculus import asset_preview
            finally:
                sys.argv = file_args
            asset_preview(ensemble, options.proof / "shelf.png")
            scene.frame_set(1)
            scene.camera = whole
            scene.render.filepath = "//"
            scene.render.resolution_percentage = 100
            scene.cycles.samples = 18
            bpy.ops.wm.save_as_mainfile(filepath=str(options.blend.resolve()), compress=True)


if __name__ == "__main__":
    options = args()
    if not options.studio_only:
        export(options.asset)
    if options.proof or options.blend:
        native(options)
