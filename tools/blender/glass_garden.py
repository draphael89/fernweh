"""Author three giant abyssal glass sponges and their open, instanced game meshes.

blender -b -t 4 --factory-startup --python-exit-code 1 -P tools/blender/glass_garden.py -- \
    --blend art/blender/glass-garden.blend --proof /path/to/native-frames

Anatomical references for silica spicule bundles, diagonal braces, the oscular
cuff, basal spicules and resident shrimp:
https://pubmed.ncbi.nlm.nih.gov/17175169/
https://pmc.ncbi.nlm.nih.gov/articles/PMC8424341/
https://oceanexplorer.noaa.gov/ocean-fact/glass-sponges/
Scale, palette, growth forms and the residents' faint eyes are imagined.
"""

import argparse
import base64
import json
import math
import re
import struct
import sys
from dataclasses import dataclass
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
import itertools

import bpy
import numpy as np
from mathutils import Vector
from mesh_lod import simplifier

ROOT = Path(__file__).resolve().parents[2]
TAU = math.tau
SIN, COS = math.sin, math.cos
V = np.array
STRUT, FRILL, TENANT, BASALT, LACE = range(5)
NAMES = ("Moon cup", "Shattered bell", "Listening crozier")
PALETTE = (
    ((0.21, 0.36, 0.39), (0.58, 0.76, 0.693), (0.78, 0.605, 0.38)),
    ((0.16, 0.32, 0.36), (0.553, 0.65, 0.577), (0.605, 0.471, 0.344)),
    ((0.22, 0.30, 0.40), (0.62, 0.739, 0.745), (0.659, 0.486, 0.64)),
)


@dataclass(frozen=True)
class Resolution:
    rods: int
    rings: int
    sides: int
    samples: int
    flutes: int
    roots: int


NEAR = Resolution(14, 11, 5, 20, 6, 22)
FAR = Resolution(7, 5, 3, 8, 3, 7)
STUDIO = Resolution(24, 17, 7, 45, 9, 46)


def unit(x):
    return x / max(1.0e-10, np.linalg.norm(x))


def lerp(a, b, t):
    return np.asarray(a) * (1 - t) + np.asarray(b) * t


def shoulder(a, b, x):
    u = min(1, max(0, (x - a) / (b - a)))
    return u * u * (3 - 2 * u)


def dotring(a, b):
    return (a - b + math.pi) % TAU - math.pi


def field(i, t, a):
    """Embodied axes and oblique growing lip, in metres above the basal pivot."""
    heights = (9.70, 8.25, 9.55)
    # Shape the vessel in profile, making each a separate growth form.
    control = (
        (0.20, 0.49, 1.09, 1.44, 1.20, 1.31, 1.95, 2.12),
        (0.22, 0.75, 1.31, 1.68, 1.87, 1.50, 1.45, 1.73),
        (0.22, 0.52, 0.78, 1.20, 1.11, 1.04, 1.40, 1.81),
    )[i]
    w = min(0.999999, max(0, t)) * (len(control) - 1)
    j = int(w)
    f = w - j
    rr = control[j] * (1 - f) + control[j + 1] * f
    twist = (0.39, -0.42, 0.91)[i] * t * t + 0.044 * SIN(7 * t + i)
    theta = a + twist
    lobes = (
        0.048 * SIN(3 * a + 4 * t + i) + 0.038 * COS(5 * a - 2.7 * t) + 0.022 * SIN(7 * a + 6 * t)
    ) * shoulder(0.12, 0.80, t)
    rr *= 1.0 + lobes
    cx = (0.17 + 0.38 * t) * SIN(4.1 * t + i * 0.65) * t + (0.31, -0.71, 2.28)[i] * t**1.78
    cz = (-0.27, 0.72, -0.53)[i] * t * t + 0.18 * SIN(4 * t + i) * t
    y = 0.22 + heights[i] * t
    y += (0.58, 0.33, 1.11)[i] * COS(a - (0.15, -0.72, 2.02)[i]) * t**2.6
    y += (0.095 * SIN(5 * a + 1.41 * i) + 0.046 * SIN(9 * a + t)) * t**4.6
    return V([cx + rr * SIN(theta), y, cz + (0.90, 0.89, 0.82)[i] * rr * COS(theta)])


def center(i, t):
    return (
        field(i, t, 0)
        + field(i, t, math.pi)
        + field(i, t, 0.5 * math.pi)
        + field(i, t, 1.5 * math.pi)
    ) / 4


def radial(i, t, a):
    p = field(i, t, a) - center(i, t)
    p[1] = 0
    return unit(p)


def cut(i, a):
    if i != 1:
        return 1.0
    # The unroofed anterior chamber exposes a retreating helix of broken struts.
    x = abs(dotring(a, 0.22))
    neckline = (
        0.39 + 0.57 * shoulder(0.30, 1.93, x) + 0.035 * SIN(6 * a + 0.8) + 0.030 * COS(13 * a)
    )
    return max(0.32, min(1.0, neckline))


def mineral(i, t, a, kind=STRUT):
    cold, milk, amber = PALETTE[i]
    streak = 0.5 + 0.5 * SIN(a * 4.7 + t * 9 + 0.82 * SIN(a * 3 - t * 16 + i))
    c = lerp(cold, milk, 0.23 + 0.60 * streak + 0.09 * COS(2 * a - 4 * t))
    shell = (0.5 + 0.5 * COS(8 * a + 6 * t + i)) ** 3
    c = lerp(c, amber, (0.14 + 0.23 * t) * shell)
    c = lerp((0.107, 0.14, 0.155), c, 0.31 + 0.69 * shoulder(0.05, 0.43, t))
    if kind == FRILL:
        c = lerp(c, (0.79, 0.705, 0.55), 0.17 + 0.19 * streak)
    if kind == LACE:
        c = lerp(c, (0.349, 0.438, 0.58), 0.37)
    return c


class Section:
    def __init__(self, name, kind):
        self.name = name
        self.kind = kind
        self.p = []
        self.n = []
        self.rgb = []
        self.r = []
        self.face = []
        self.guides = []

    def pt(self, p, n, rgb, response):
        self.p.append(p)
        self.n.append(n)
        self.rgb.append(rgb)
        self.r.append(response)
        return len(self.p) - 1

    def tube(self, points, radii, colors, response, sides=5, ellipse=1.0, guide=False):
        if len(points) < 2:
            return
        p = np.asarray(points)
        r = np.broadcast_to(radii, len(p))
        colors = np.broadcast_to(colors, (len(p), 3))
        distance = np.linalg.norm(p[1:] - p[:-1], axis=1)
        mask = np.r_[True, distance > 1e-5]
        p = p[mask]
        colors = colors[mask]
        r = r[mask]
        if len(p) < 2:
            return
        if guide:
            self.guides.append((p.copy(), r.copy()))
        tang = np.gradient(p, axis=0)
        tang /= np.maximum(np.linalg.norm(tang, axis=1)[:, None], 1.0e-12)
        e = unit(np.cross(tang[0], (0, 1, 0) if abs(tang[0, 1]) < 0.9 else (0, 0, 1)))
        first = len(self.p)
        angles = np.arange(sides) * TAU / sides
        ct = np.cos(angles)
        st = np.sin(angles)
        for j, (q, d, rad, col) in enumerate(zip(p, tang, r, colors, strict=True)):
            e = unit(e - d * np.dot(e, d))
            f = np.cross(d, e)
            for k in range(sides):
                n = unit(e * ct[k] + f * st[k] / ellipse)
                self.pt(
                    q + rad * (e * ct[k] + f * st[k] * ellipse),
                    n,
                    col * (0.98 + 0.024 * ct[k]),
                    response,
                )
            if j:
                for k in range(sides):
                    h = (k + 1) % sides
                    v = first + (j - 1) * sides
                    self.face.extend(
                        ((v + k, v + h, v + sides + h), (v + k, v + sides + h, v + sides + k))
                    )
        # Close fracture cross-sections and the narrow free ends of anchoring spicules.
        for end in (0, len(p) - 1):
            at = first + end * sides
            for k in range(1, sides - 1):
                self.face.append((at, at + k + 1, at + k) if end == 0 else (at, at + k, at + k + 1))


def clipped(i, samples):
    """Clip each rail exactly to the broken lip, preserving read-through hollows."""
    chunks = []
    current = []
    prior = False
    for j, (t, a) in enumerate(samples):
        allowed = t <= cut(i, a) + 1e-7
        if j:
            t0, a0 = samples[j - 1]
            if allowed != prior:
                lo, hi = 0.0, 1.0
                for _ in range(10):
                    u = (lo + hi) / 2
                    v = t0 + (t - t0) * u
                    w = a0 + (a - a0) * u
                    if (v <= cut(i, w)) == prior:
                        lo = u
                    else:
                        hi = u
                point = (t0 + (t - t0) * (lo + hi) * 0.5, a0 + (a - a0) * (lo + hi) * 0.5)
                current.append(point)
                if prior:
                    chunks.append(current)
                    current = []
        if allowed:
            current.append((t, a))
        prior = allowed
    if len(current) > 1:
        chunks.append(current)
    return [c for c in chunks if len(c) > 1]


def rail(part, i, samples, radius, offset, sides, kind=STRUT, guide=False):
    for params in clipped(i, samples):
        pts = []
        rr = []
        cols = []
        for t, a in params:
            pts.append(field(i, t, a) + offset * radial(i, t, a))
            knuckle = 1.0
            if guide and kind == STRUT and part.name.startswith("Longitudinal"):
                knuckle = (
                    0.99
                    + 0.62
                    * (0.5 + 0.5 * COS(2 * math.pi * (10.6 * t - 0.18 * SIN(a)) + a * 0.6)) ** 5
                    + 0.13 * SIN(13.4 * t + a)
                )
            rr.append(
                radius * knuckle * (0.86 + 0.19 * COS(5 * t + 2 * a) + 0.16 * shoulder(0.70, 1, t))
            )
            cols.append(mineral(i, t, a, kind))
        part.tube(pts, rr, cols, 0.24 if kind != LACE else 0.33, sides, guide=guide)


def cage(i, res):
    rods = Section("Longitudinal silica bundles", STRUT)
    rings = Section("Transverse growth rings", STRUT)
    braces = Section("Crossed diagonal spicules", LACE)
    scale = 1.32 if res == FAR else 1.0
    h = np.linspace(0.08, 1, res.samples)
    for j in range(res.rods):
        a = TAU * j / res.rods
        axis = [
            (t, a + 0.055 * SIN(6 * t + 1.8 * a + i) + 0.035 * SIN(11 * t + 1.1 * a - i)) for t in h
        ]
        rail(
            rods,
            i,
            axis,
            (0.079 + 0.020 * (j % 3 == 1)) * scale,
            0.0,
            res.sides + (1 if res != FAR else 0),
            guide=True,
        )
        if res != FAR and j % 3 == 0:
            for params in clipped(i, axis):
                pts = [
                    field(i, t, w + 0.050 * COS(24 * t + j))
                    + radial(i, t, w) * (0.042 + 0.044 * SIN(24 * t + j))
                    for t, w in params
                ]
                rods.tube(
                    pts,
                    [0.026 + 0.017 * (0.5 + 0.5 * COS(22 * t + j)) for t, w in params],
                    [lerp(mineral(i, t, w), (0.75, 0.57, 0.36), 0.22) for t, w in params],
                    0.23,
                    4,
                )
        if res == STUDIO and j % 2 == 0:
            rail(
                rods,
                i,
                [(t, w + 0.035 + 0.015 * SIN(27 * t + a)) for t, w in axis],
                0.024,
                0.011,
                4,
            )
    for j, t in enumerate(np.linspace(0.12, 0.965, res.rings)):
        angles = np.linspace(0, TAU, (res.rods * 2 if res != FAR else 11) + 1)
        hoop = [(t + 0.013 * SIN(2 * a + j * 0.57) + 0.009 * COS(5 * a + 6 * t), a) for a in angles]
        rail(
            rings,
            i,
            hoop,
            0.043 * scale,
            0.008,
            3 if res == FAR else 5 if res == NEAR else 6,
            guide=j in (2, 5, 8),
        )
    count = res.rods if res != FAR else 3
    for direction in (-1, 1):
        for j in range(count):
            # Families of braces alternately pair and separate between the stouter verticals.
            a = TAU * (j + 0.209 * (j % 2)) / count
            step = direction * (0.61 if i != 2 else 0.71) * TAU
            path = [(t, a + step * t + 0.038 * SIN(8 * t + a)) for t in h]
            rail(braces, i, path, 0.035 * scale, 0.044, res.sides if res == STUDIO else 3, LACE)
            if res == STUDIO and j % 2 == 0:
                rail(braces, i, [(t, w + 0.041) for t, w in path], 0.017, 0.054, 4, LACE)
    return [rods, rings, braces]


def rib_flutes(i, res):
    sheet = Section("Fenestrated helical buttresses", FRILL)
    edge = Section("Rounded lips of the climbing fins", STRUT)
    for j in range(res.flutes):
        begin = 0.13 + 0.10 * (0.5 + 0.5 * SIN(j * 2.3 + i))
        end = min(1.0, 0.82 + 0.17 * COS(j * 2.1 + 0.5 * i))
        path = [
            (
                t,
                TAU * j / res.flutes
                + (0.81 if i == 2 else 0.53) * TAU * t
                + 0.105 * SIN(6.5 * t + j),
            )
            for t in np.linspace(begin, end, res.samples)
        ]
        for params in clipped(i, path):
            if len(params) < 2:
                continue
            rows = []
            rim = []
            for n, (t, a) in enumerate(params):
                u = n / (len(params) - 1)
                dr = radial(i, t, a)
                q = field(i, t, a)
                h = (0.17 + 0.37 * (0.5 + 0.5 * COS(8 * t + 2.4 * a + i)) + 0.12 * t) * (
                    0.19 + 0.81 * SIN(math.pi * u) ** 0.55
                )
                tip = q + dr * h + V([0, 0.26 * h, 0])
                rim.append(tip)
                row = []
                npole = unit(np.cross(dr, V([COS(a), 0.68, -SIN(a)])))
                for v in (0.0, 0.48, 1.0):
                    c = lerp(mineral(i, t, a, FRILL), (0.74, 0.736, 0.59), 0.32 * v)
                    row.append(
                        sheet.pt(
                            lerp(q, tip, v) + V([0, 0.043 * SIN(math.pi * v), 0]), npole, c, 0.31
                        )
                    )
                rows.append(row)
            for k in range(len(rows) - 1):
                for l in range(2):
                    if l == 0 and (k + 2 * j) % 8 in (3, 4):
                        continue
                    aa, bb = rows[k][l : l + 2]
                    cc, dd = rows[k + 1][l : l + 2]
                    sheet.face.extend(((aa, bb, dd), (aa, dd, cc)))
            edge.tube(
                rim,
                0.044 if res != FAR else 0.06,
                mineral(i, 0.65, 0.69 * j, FRILL),
                0.20,
                4 if res != STUDIO else 6,
                guide=True,
            )
    return [sheet, edge]


def crown(i, res):
    lip = Section("Oscular cuff and involute ruffle", FRILL)
    plate = Section("Partial oscular sieve", LACE)
    sides = res.sides
    na = res.rods * (3 if res != STUDIO else 5)

    # The osculum is a fan of overlapping lips. Its scooped, upturned edge
    # climbs from genuine fused wall into apricot tissue, with gaps for water.
    count = (7, 6, 6)[i]
    for j in range(count):
        mid = TAU * (j + 0.12 * SIN(4 * j + i)) / count
        angular = (0.53 + 0.14 * COS(2.41 * j + i)) * (TAU / count)
        nu = 17 if res == STUDIO else 10 if res == NEAR else 6
        nv = 8 if res == STUDIO else 5 if res == NEAR else 3
        angles = np.linspace(mid - angular, mid + angular, nu)
        if i == 1:
            # The break cuts the front of the cuff clean away.
            angles = [a for a in angles if cut(i, a) > 0.86]
        if len(angles) < 3:
            continue
        rows = []
        tips = []
        radii = []
        for a in angles:
            u = (a - mid) / angular
            lobe = max(0.0, 1 - u * u) ** 0.73
            t = cut(i, a)
            seat = field(i, t - 0.059 - 0.037 * lobe, a)
            edge = field(i, t, a)
            direction = radial(i, t, a)
            width = (0.28 + 0.37 * (0.5 + 0.5 * COS(j * 1.8 + i)) + 0.24 * (i == 2)) * lobe
            edge += direction * (0.08 + width) + V(
                [
                    0,
                    0.10
                    + (0.16 + 0.44 * (0.5 + 0.5 * SIN(2.31 * j + 0.7 * i))) * lobe
                    + 0.10 * SIN(3.7 * u + j) * lobe,
                    0,
                ]
            )
            color = mineral(i, t, a, FRILL)
            row = []
            for v in np.linspace(0, 1, nv):
                q = lerp(seat, edge, v)
                q += direction * (0.12 - 0.16 * COS(math.pi * u)) * SIN(math.pi * v) * lobe
                q[1] += 0.17 * SIN(v * math.pi) * lobe - 0.082 * v * v * lobe * COS(6 * u + j)
                n = unit(direction * (0.99 - 1.78 * v) + V([0, 0.24 + 1.15 * v, 0]))
                c = lerp(
                    color,
                    (0.741, 0.350, 0.207),
                    (0.11 + 0.52 * lobe)
                    * (0.5 + 0.5 * SIN(j * 2.1 + 4 * u + 0.8 * i))
                    * (1 - 0.5 * v),
                )
                c = lerp(c, (0.867, 0.769, 0.584), shoulder(0.57, 1.0, v) * (0.35 + 0.34 * lobe))
                row.append(lip.pt(q, n, c, 0.22 + 0.062 * (1 - v)))
            rows.append(row)
            tips.append(edge)
            radii.append(0.025 + (0.035 + 0.034 * COS(2 * u + j) ** 2) * lobe)
        for k in range(len(rows) - 1):
            for l in range(nv - 1):
                # A few tiny fenestrae break the membrane near its basal attachment.
                if nv >= 5 and l == 1 and j % 2 == 0 and k in (len(rows) // 2 - 1,):
                    continue
                x, y = rows[k][l : l + 2]
                q, w = rows[k + 1][l : l + 2]
                lip.face.extend(((x, q, w), (x, w, y)))
        lip.tube(
            tips,
            radii,
            lerp(mineral(i, 1, mid, FRILL), (0.776, 0.590, 0.402), 0.37),
            0.18,
            sides,
            guide=True,
        )
    # Recurved inward spokes support a partial sieve with a genuinely open osculum.
    coverage = (0.80, 0.38, 0.64)[i]
    end = TAU * coverage
    angles = np.linspace(0.25, 0.25 + end, max(6, int(na * coverage * (0.57 if res == FAR else 1))))

    def inward(a, v):
        q = field(i, 1.0, a)
        d = radial(i, 1, a)
        span = (0.41 + 0.22 * COS(3 * a - 0.4 * i)) * (1 + 0.43 * (i == 2))
        return q - d * v * span + V([0, -0.30 * v + 0.135 * SIN(math.pi * v), 0])

    for v in (0.90,) if res == FAR else (0.44, 0.90):
        for part in clipped_cuff(i, angles):
            plate.tube(
                [inward(a, v) for a in part],
                0.034 if res != FAR else 0.048,
                mineral(i, 0.95, 0.21, LACE),
                0.31,
                4,
            )
    for a in np.linspace(
        0.25, 0.25 + end, int(res.rods * coverage * (0.5 if res == FAR else 1)) + 1
    ):
        if cut(i, a) < 0.94:
            continue
        pts = [inward(a + 0.065 * u, u) for u in np.linspace(0, 1, 5)]
        plate.tube(pts, [0.037, 0.034, 0.030, 0.030, 0.022], mineral(i, 0.92, a, LACE), 0.30, 4)
    return [lip, plate]


def clipped_cuff(i, angles):
    out = []
    current = []
    for a in angles:
        if cut(i, a) > 0.94:
            current.append(a)
        elif current:
            if len(current) > 1:
                out.append(current)
            current = []
    if len(current) > 1:
        out.append(current)
    return out


def ellipsoid(part, at, axes, base, response, rows=7, sides=12):
    # Matrix columns are principal radii, also permitting a slightly yawed resident.
    poles = []
    norm = np.linalg.inv(axes).T
    for j in range(rows + 1):
        v = (0.003 + (0.994 * j / rows)) * math.pi
        ring = []
        for k in range(sides):
            a = k / sides * TAU
            n = V([SIN(v) * COS(a), COS(v), SIN(v) * SIN(a)])
            c = np.array(base) * (0.88 + 0.12 * (0.5 + 0.5 * COS(a * 2 + 0.7)))
            ring.append(part.pt(at + axes @ n, unit(norm @ n), c, response))
        poles.append(ring)
    for ring, nxt in itertools.pairwise(poles):
        for k in range(sides):
            l = (k + 1) % sides
            part.face.extend(((ring[k], ring[l], nxt[l]), (ring[k], nxt[l], nxt[k])))
    for ring, reverse in [(poles[0], True), (poles[-1], False)]:
        for k in range(1, sides - 1):
            part.face.append(
                (ring[0], ring[k + 1], ring[k]) if reverse else (ring[0], ring[k], ring[k + 1])
            )


def foot(i, res):
    roots = Section("Radial anchoring spicules and bifurcated holdfast", STRUT)
    reef = Section("Fractured pillows of basalt", BASALT)
    rng = np.random.default_rng(37051 + i)
    for j in range(res.roots):
        a = TAU * (j + 0.21 * SIN(j + i)) / res.roots
        t = 0.24 + 0.12 * (0.5 + 0.5 * COS(2.57 * j + i))
        start = field(i, t, a)
        side = radial(i, t, a)
        end = side * (1.09 + 0.64 * (0.5 + 0.5 * SIN(4.31 * j + 1 + i))) + V(
            [0, 0.035 + 0.12 * (0.5 + 0.5 * COS(j * 1.66)), 0]
        )
        across = V([side[2], 0, -side[0]])
        ts = np.linspace(0, 1, 9 if res != FAR else 5)
        pts = [
            lerp(start, end, u)
            + side * (0.31 * SIN(math.pi * u))
            + across * (0.26 * SIN(math.pi * u) * SIN(j + i + u * 3))
            + V([0, -0.46 * SIN(math.pi * u), 0])
            for u in ts
        ]
        rad = [(0.078 + 0.035 * (j % 3 == 0)) * (1 - 0.73 * u) + 0.016 for u in ts]
        color = [lerp(mineral(i, t, a), (0.175, 0.127, 0.101), 0.67 * u) for u in ts]
        roots.tube(pts, rad, color, 0.32, res.sides, guide=True)
        if res != FAR and j % 2 == 0:
            q = pts[len(pts) // 2]
            tip = end + across * (0.15 + 0.20 * COS(a * 3))
            roots.tube(
                [q, lerp(q, tip, 0.56) - V([0, 0.17, 0]), tip],
                [0.041, 0.028, 0.008],
                color[-1],
                0.39,
                4,
            )
    rocks = [
        (0.0, 0.0, 1.18, 1.02, 0.78),
        (-0.85, 0.40, 0.71, 0.65, 0.57),
        (0.71, -0.30, 0.84, 0.66, 0.42),
        (0.24, 0.79, 0.65, 0.57, 0.37),
    ]
    if i == 1:
        rocks.append((-0.37, -0.91, 0.84, 0.37, 0.62))
    for cx, cz, rx, rz, h in rocks:
        count = 10 if res != FAR else 7
        steps = np.linspace(0, TAU, count, endpoint=False)
        points = [
            V(
                [
                    cx + rx * (0.90 + 0.22 * rng.random()) * SIN(a),
                    0,
                    cz + rz * (0.88 + 0.25 * rng.random()) * COS(a),
                ]
            )
            for a in steps
        ]
        # Flat split facets expose contrasting weathered faces rather than a sphere.
        rows = []
        for f, wide in ((0, 1), (0.64, 0.99), (1, 0.63)):
            row = []
            for q in points:
                row.append(
                    V(
                        [
                            cx + (q[0] - cx) * wide + 0.11 * f,
                            h * f - 0.16 + 0.115 * f * SIN(2.78 * q[0] + q[2]),
                            cz + (q[2] - cz) * wide - 0.13 * f,
                        ]
                    )
                )
            rows.append(row)

        def facet(poly, cx=cx, cz=cz):
            n = unit(np.cross(poly[1] - poly[0], poly[-1] - poly[0]))
            mid = np.mean(poly, axis=0)
            radial = mid - V([cx, 0.05, cz])
            if np.dot(n, radial) < 0:
                poly = poly[::-1]
                n = -n
            oxide = 0.5 + 0.5 * SIN(2.69 * mid[0] + 1.9 * mid[2] + 0.6 * i)
            col = lerp(
                (0.016, 0.026, 0.040), (0.118, 0.065, 0.052), oxide * (0.21 + 0.38 * rng.random())
            )
            if n[1] > 0.55:
                col = lerp(col, (0.064, 0.097, 0.110), 0.46)
            ids = [reef.pt(q, n, col, 0.72) for q in poly]
            for k in range(1, len(ids) - 1):
                reef.face.append((ids[0], ids[k], ids[k + 1]))

        for r1, r2 in itertools.pairwise(rows):
            for k in range(count):
                l = (k + 1) % count
                facet([r1[k], r1[l], r2[l], r2[k]])
        facet(rows[-1])
    return [reef, roots]


def fracture(i, res):
    ends = Section("Fractured cane splinters", FRILL)
    if i != 1:
        return []
    for j in range(res.rods):
        a = TAU * j / res.rods
        h = cut(i, a)
        if h > 0.91:
            continue
        q = field(i, h, a)
        d = unit(field(i, h, a) - field(i, h - 0.025, a))
        r = radial(i, h, a)
        sign = 0.5 + 0.5 * SIN(7 * a + 0.41)
        length = 0.17 + 0.47 * sign
        for k in range(3 if res == STUDIO else 2 if res == NEAR else 1):
            side = unit(np.cross(d, r))
            tip = (
                q + d * (length - 0.071 * k) + r * (0.05 + 0.17 * sign) + side * (0.088 * k - 0.055)
            )
            c = lerp(mineral(i, h, a), (0.86, 0.754, 0.581), 0.38)
            ends.tube(
                [q, lerp(q, tip, 0.63) - r * 0.036, tip], [0.055, 0.036, 0.006], c, 0.15, res.sides
            )
    return [ends]


def tenants(i, res):
    residents = Section("Sheltered alpheid residents, feelers and eyes", TENANT)
    nest = Section("Internal filtering chamber", LACE)
    # Bodies are set inside the water-filled chamber, attached to an interior gallery.
    seats = (((0.46, 1.22, 0.76),), ((0.45, 0.45, 1.0),), ((0.64, -0.55, 1.13), (0.43, 1.3, 0.77)))[
        i
    ]
    for t, a, size in seats:
        size *= 1.60 if i == 1 else 1.48
        q = field(i, t, a) - radial(i, t, a) * 0.35
        theta = a + (0.39, -0.42, 0.91)[i] * t * t
        side = V([COS(theta), 0.0, -SIN(theta)])
        up = V([0.0, 1.0, 0])
        front = V([SIN(theta), 0.0, COS(theta)])
        scale = V([[*side], [*up], [*front]]).T

        def local(x, y, z, q=q, size=size, side=side, up=up, front=front):
            return q + size * (side * x + up * y + front * z)

        low = res == FAR
        shell = (0.057, 0.043, 0.054)
        # A continuous chitin carapace descends into overlapping abdominal
        # plates. The telson and paired uropods spread away from the tucked tail.
        stations = [
            (-0.52, 0.082, 0.008, 0.007),
            (-0.37, 0.087, 0.037, 0.035),
            (-0.30, 0.086, 0.109, 0.093),
            (-0.22, 0.095, 0.143, 0.121),
            (-0.10, 0.085, 0.155, 0.129),
            (0.019, 0.072, 0.146, 0.117),
            (0.105, 0.044, 0.126, 0.113),
            (0.21, 0.023, 0.116, 0.097),
            (0.32, -0.022, 0.102, 0.084),
            (0.41, -0.095, 0.081, 0.069),
            (0.465, -0.174, 0.066, 0.057),
            (0.48, -0.246, 0.044, 0.041),
        ]
        if low:
            stations = stations[::2] + [stations[-1]]
        rows = []
        ns = 7 if low else 14 if res == STUDIO else 10
        for k, (x, y, ry, rz) in enumerate(stations):
            ring = []
            for w in np.linspace(0, TAU, ns, endpoint=False):
                h = ry * COS(w)
                z = rz * SIN(w)
                # Pigment breaks into ochre stipples near the dorsal joints.
                stripe = 0.5 + 0.5 * COS(73 * x + 0.72 * COS(3 * w))
                dorsal = 0.5 + 0.5 * COS(w)
                copper = (
                    shoulder(-0.19, 0.43, x) * (0.10 + 0.46 * stripe**3) * (0.34 + 0.66 * dorsal)
                )
                col = lerp((0.032, 0.039, 0.052), (0.34, 0.136, 0.063), copper)
                col = lerp(col, (0.105, 0.150, 0.150), (0.20 + 0.18 * COS(7 * x)) * dorsal**2)
                n = unit(scale @ V([0.11 * SIN(2 * x), COS(w), SIN(w)]))
                ring.append(residents.pt(local(x, y + h, z), n, col, 0.10 + 0.06 * stripe))
            rows.append(ring)
        for row, nxt in itertools.pairwise(rows):
            for k in range(ns):
                l = (k + 1) % ns
                residents.face.extend(((row[k], row[l], nxt[l]), (row[k], nxt[l], nxt[k])))
        residents.face.extend(
            [(rows[-1][0], rows[-1][k], rows[-1][k + 1]) for k in range(1, ns - 1)]
        )
        if not low:
            for x, y, ry, rz in stations[6:10]:
                arc = np.linspace(-2.12, 2.12, 15)
                pts = [
                    local(x + 0.027 * COS(w), y + ry * COS(w) * 1.045, rz * SIN(w) * 1.045)
                    for w in arc
                ]
                residents.tube(pts, 0.011 * size, lerp(shell, (0.36, 0.157, 0.075), 0.54), 0.17, 4)
        for sign in (-1, 1):
            start = local(0.47, -0.216, 0.015 * sign)
            wing = local(0.59, -0.305, 0.102 * sign)
            end = local(0.68, -0.310, 0.144 * sign)
            ellipsoid(
                residents,
                lerp(wing, end, 0.08),
                scale @ np.diag([0.11, 0.021, 0.044]) * size,
                (0.139, 0.088, 0.073),
                0.13,
                3,
                7,
            )
            residents.tube(
                [start, wing, end],
                [0.026 * size, 0.018 * size, 0.002 * size],
                (0.197, 0.123, 0.080),
                0.14,
                4,
            )
            stalk = local(-0.29, 0.129, 0.080 * sign)
            eye = local(-0.304, 0.159, 0.12 * sign)
            residents.tube([stalk, eye], [0.032 * size, 0.023 * size], shell, 0.085, 4)
            ellipsoid(
                residents,
                eye,
                scale @ np.diag([0.038, 0.033, 0.037]) * size,
                (0.009, 0.019, 0.025),
                0.075,
                3 if low else 5,
                5 if low else 9,
            )
            glint = eye + (side * (-0.015) + front * (0.020 * sign) + up * 0.018) * size
            ellipsoid(
                residents,
                glint,
                scale @ np.diag([0.015, 0.013, 0.012]) * size,
                (0.493, 0.362, 0.163),
                0.83,
                3,
                6,
            )
            if not low:
                claw = local(-0.46, -0.02, sign * 0.16)
                residents.tube(
                    [local(-0.15, -0.045, sign * 0.080), local(-0.31, -0.125, sign * 0.162), claw],
                    [0.053, 0.044, 0.032],
                    (0.149, 0.068, 0.046),
                    0.12,
                    5,
                )
                ellipsoid(
                    residents,
                    claw,
                    scale @ np.diag([0.119, 0.041, 0.054]) * size,
                    (0.219, 0.089, 0.044),
                    0.16,
                    4,
                    7,
                )
                for offset in (-1, 1):
                    residents.tube(
                        [
                            claw + size * side * (-0.060),
                            local(-0.59, 0.01 + offset * 0.032, sign * 0.18),
                            local(-0.64, 0.009 + offset * 0.014, sign * 0.17),
                        ],
                        [0.024, 0.016, 0.005],
                        (0.351, 0.189, 0.081),
                        0.19,
                        4,
                    )
                residents.tube(
                    [
                        local(-0.29, 0.07, 0.049 * sign),
                        local(-0.50, 0.12, 0.14 * sign),
                        local(-0.73, 0.10, 0.24 * sign),
                        local(-0.97, -0.04, 0.31 * sign),
                    ],
                    [0.016, 0.013, 0.009, 0.004],
                    (0.083, 0.126, 0.131),
                    0.11,
                    4,
                )
                for k in range(4):
                    x = -0.18 + 0.083 * k
                    residents.tube(
                        [
                            local(x, -0.064, sign * 0.074),
                            local(x - 0.074, -0.163, sign * 0.137),
                            local(x - 0.12, -0.197, sign * 0.188),
                        ],
                        [0.015, 0.009, 0.004],
                        shell,
                        0.075,
                        3,
                    )
        # A curved, partial internal shelf supports the tenant, leaving the hollow axis visible.
        alphas = np.linspace(a - 0.72, a + 0.86, 17 if res != FAR else 7)
        for d in (0.41,) if res == FAR else (0.22, 0.49):
            pts = [
                field(i, t - 0.032, v) - radial(i, t, v) * d + V([0, -0.12 * COS(2 * (v - a)), 0])
                for v in alphas
            ]
            nest.tube(pts, 0.036 if res != FAR else 0.052, mineral(i, t, a, LACE) * 0.76, 0.37, 4)
        for v in alphas[:: 4 if res == FAR else 3]:
            p = field(i, t - 0.04, v)
            r = radial(i, t, v)
            nest.tube(
                [p, p - r * 0.30 - V([0, 0.04, 0]), p - r * 0.52 - V([0, 0.09, 0])],
                [0.04, 0.031, 0.024],
                mineral(i, t, v, LACE) * 0.7,
                0.33,
                4,
            )
    return [residents, nest]


def dermal_windows(i, res):
    """Isolated patches of living tissue knit around real open canal mouths."""
    veil = Section("Living dermal rosettes and open canals", FRILL)
    # The largest pale mantle patches are clustered on the lee side. An
    # incomplete fan of smaller holes breaks up their free margins.
    clusters = (
        ((0.49, 0.49), (0.75, -1.59), (0.82, 2.51), (0.37, -2.52)),
        ((0.34, -0.22), (0.68, 2.11), (0.56, -1.56)),
        ((0.53, -0.83), (0.73, 1.68), (0.82, -2.49), (0.37, 0.71)),
    )[i]
    offsets = (
        (0.0, 0.0, 1.0),
        (0.29, 0.025, 0.75),
        (-0.17, 0.035, 0.70),
        (0.10, -0.045, 0.61),
        (-0.25, -0.022, 0.70),
    )
    for j, (t0, a0) in enumerate(clusters):
        for k, (da, dt, scale) in enumerate(offsets if res != FAR else offsets[:2]):
            a = a0 + da
            t = t0 + dt
            if t + 0.055 > cut(i, a):
                continue
            rings = []
            ns = 19 if res == STUDIO else 12 if res == NEAR else 7
            for band in (0.0, 0.57, 1.0):
                row = []
                for h in range(ns):
                    w = TAU * h / ns
                    stretch = (
                        1.0 + (0.22 * SIN(w * 3 + j + 0.6 * k) + 0.12 * COS(4 * w + 2.1 * k)) * band
                    )
                    aa = (
                        a
                        + (0.080 + 0.094 * band) * scale * COS(w) * stretch
                        + 0.036 * scale * SIN(w)
                    )
                    tt = t + (0.012 + 0.022 * band) * scale * SIN(w) * stretch
                    radial_n = radial(i, tt, aa)
                    q = field(i, tt, aa)
                    q += radial_n * (
                        0.074
                        + 0.037 * k / len(offsets)
                        + 0.060 * SIN(band * math.pi)
                        + 0.032 * (1 - band)
                    )
                    n = unit(
                        radial_n + V([0.19 * SIN(w), 0.24 * SIN(w), 0.14 * COS(w)]) * (1 - band)
                    )
                    c = lerp(
                        mineral(i, t, a, FRILL),
                        (0.65, 0.392, 0.263),
                        (0.14 + 0.37 * COS(j * 3.2 + 0.7 * k) ** 2) * (1 - 0.56 * band),
                    )
                    row.append(veil.pt(q, n, c, 0.31 - 0.08 * band))
                rings.append(row)
            for low, high in itertools.pairwise(rings):
                for h in range(ns):
                    h2 = (h + 1) % ns
                    veil.face.extend(((low[h], high[h], high[h2]), (low[h], high[h2], low[h2])))
    return veil


def specimen(i, detail):
    return [
        *foot(i, detail),
        *cage(i, detail),
        *rib_flutes(i, detail),
        *crown(i, detail),
        dermal_windows(i, detail),
        *fracture(i, detail),
        *tenants(i, detail),
    ]


def encode(parts, detail, reduce_mesh):
    blocks = []
    triangles = []
    start = 0
    for part in parts:
        p = np.array(part.p)
        n = np.array(part.n)
        f = np.array(part.face, dtype=np.int32)
        if not f.size:
            continue
        assert np.isfinite(p).all() and np.isfinite(n).all() and np.abs(p).max() < 31.0
        # Reduce each tissue independently, keeping its true pigment, circular
        # normals and response separate from a neighboring membrane.
        ratio = 0.60 if detail == NEAR else 0.49
        if part.kind == BASALT:
            ratio = 0.82
        if part.kind == TENANT:
            ratio = 0.76 if detail == NEAR else 0.49
        if part.kind == FRILL:
            ratio = 0.74 if detail == NEAR else 0.61
        source = np.ascontiguousarray(f, dtype=np.uint32).ravel()
        dest = np.empty_like(source)
        pos = np.ascontiguousarray(p, dtype=np.float32)
        attributes = np.ascontiguousarray(np.column_stack((n, part.rgb, part.r)), dtype=np.float32)
        weights = np.array([0.045, 0.045, 0.045, 0.11, 0.15, 0.13, 0.15], dtype=np.float32)
        budget = max(12, round(len(f) * ratio)) * 3
        count = reduce_mesh(
            dest.ctypes.data,
            source.ctypes.data,
            len(source),
            pos.ctypes.data,
            len(pos),
            pos.strides[0],
            attributes.ctypes.data,
            attributes.strides[0],
            weights.ctypes.data,
            len(weights),
            None,
            budget,
            1.0,
            0,
            None,
        )
        f = dest[:count].reshape(-1, 3)
        xyz = np.rint(p * 1024).astype("<i2")
        a, b, c = xyz.astype(np.int32)[f].transpose(1, 0, 2)
        kept = f[(np.cross(b - a, c - a) != 0).any(axis=1)]
        idx, new = np.unique(kept, return_inverse=True)
        count = len(idx)
        data = np.empty((count, 13), np.uint8)
        data[:, :6] = xyz[idx].view(np.uint8).reshape(-1, 6)
        data[:, 6:9] = np.rint(n[idx] * 127).astype(np.int8).view(np.uint8)
        data[:, 9:12] = np.rint(np.clip(np.asarray(part.rgb)[idx], 0, 1) * 255).astype(np.uint8)
        data[:, 12] = 32 * part.kind + np.rint(np.array(part.r)[idx] * 31).astype(np.uint8)
        triangles.append(new.flatten() + start)
        blocks.append(data)
        start += count
    verts = np.concatenate(blocks)
    indices = np.concatenate(triangles)
    assert len(verts) < 65536 and indices.max() < len(verts)
    print(len(verts), "vertices,", len(indices) // 3, "triangles", flush=True)
    return (
        struct.pack("<II", len(verts), len(indices))
        + verts.tobytes()
        + indices.astype("<u2").tobytes()
    )


def collision(parts):
    spines = []
    selected = {
        "Longitudinal silica bundles": 2,
        "Transverse growth rings": 1,
        "Oscular cuff and involute ruffle": 1,
        "Radial anchoring spicules and bifurcated holdfast": 5,
    }
    for part in parts:
        if part.name not in selected:
            continue
        for pts, rad in part.guides[:: selected[part.name]]:
            # Ramer–Douglas–Peucker in true physical metres. A curved path may
            # leave its chord by at most half a thin brace's diameter.
            take = {0, len(pts) - 1}
            todo = [(0, len(pts) - 1)]
            while todo:
                lo, hi = todo.pop()
                if hi <= lo + 1:
                    continue
                ab = pts[hi] - pts[lo]
                delta = pts[lo + 1 : hi] - pts[lo]
                u = np.clip((delta @ ab) / max(1.0e-12, np.dot(ab, ab)), 0.0, 1.0)
                dist = np.linalg.norm(delta - u[:, None] * ab, axis=1)
                k = int(np.argmax(dist))
                if dist[k] > 0.048:
                    at = lo + k + 1
                    take.add(at)
                    todo.extend(((lo, at), (at, hi)))
            spines.append([[round(float(x), 3) for x in (*pts[k], rad[k])] for k in sorted(take)])
    return spines


def write_collision(target, data):
    lines = [
        "// Selected physical rails from tools/blender/glass_garden.py, in local Y-up metres.",
        "// Intact, fractured and leaning specimens; each path contains [x,y,z,radius].",
        "export const GLASS_GARDEN_RIBS = [",
    ]
    for spines in data:
        lines.append("  [")
        for spine in spines:
            lines.append("    " + json.dumps(spine, separators=(",", ":")) + ",")
        lines.append("  ],")
    lines.append("];")
    target.write_text("\n".join(lines) + "\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=ROOT / "assets/glass-garden.bin")
    parser.add_argument("--ribs", type=Path, default=ROOT / "src/world/glass-garden-ribs.js")
    parser.add_argument("--blend", type=Path)
    parser.add_argument("--proof", type=Path)
    parser.add_argument("--quick", action="store_true")
    options = parser.parse_args(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])
    payload = b"GLSS" + struct.pack("<I", 1)
    contact = []
    reduce_mesh = simplifier()
    for i, name in enumerate(NAMES):
        for detail in (NEAR, FAR):
            parts = specimen(i, detail)
            print(name, ("near" if detail == NEAR else "far"), flush=True)
            payload += encode(parts, detail, reduce_mesh)
            if detail == NEAR:
                xyz = np.concatenate([s.p for s in parts if s.p])
                print(
                    "bounds", np.round(xyz.min(axis=0), 3), np.round(xyz.max(axis=0), 3), flush=True
                )
                contact.append(collision(parts))
    options.out.write_bytes(payload)
    write_collision(options.ribs, contact)
    print(len(payload), "bytes, collision paths", list(map(len, contact)), flush=True)
    if options.blend or options.proof:
        native(options)


def materials():
    result = []
    for k, label in enumerate(
        (
            "Fibrous opaline silica",
            "Iridescent cuff",
            "Resident carapace and eyes",
            "Manganese basalt",
            "Ferrous inner lace",
        )
    ):
        mat = bpy.data.materials.new(label)
        if bpy.app.version < (5, 0, 0):
            mat.use_nodes = True
        nodes = mat.node_tree.nodes
        link = mat.node_tree.links.new
        bs = nodes["Principled BSDF"]
        pigment = nodes.new("ShaderNodeVertexColor")
        pigment.layer_name = "Mineral pigment"
        response = nodes.new("ShaderNodeAttribute")
        response.attribute_name = "Surface response"
        base = pigment.outputs["Color"]
        tex = nodes.new("ShaderNodeTexCoord")
        noise = nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 4.5 if k == BASALT else 6.8
        noise.inputs["Detail"].default_value = 3.4
        noise.inputs["Roughness"].default_value = 0.64
        link(tex.outputs["Object"], noise.inputs["Vector"])
        rough = nodes.new("ShaderNodeBump")
        rough.inputs["Strength"].default_value = 0.26 if k == BASALT else 0.11
        rough.inputs["Distance"].default_value = 0.071 if k == BASALT else 0.012
        link(noise.outputs["Fac"], rough.inputs["Height"])
        link(rough.outputs["Normal"], bs.inputs["Normal"])
        link(base, bs.inputs["Base Color"])
        if k in (STRUT, FRILL, LACE):
            bs.inputs["IOR"].default_value = 1.32
            bs.inputs["Transmission Weight"].default_value = 0.21 if k != FRILL else 0.32
            bs.inputs["Coat Weight"].default_value = 0.37
            bs.inputs["Coat Roughness"].default_value = 0.105
            bs.inputs["Metallic"].default_value = 0.13 if k != FRILL else 0.27
            link(response.outputs["Fac"], bs.inputs["Roughness"])
            if "Thin Film Thickness" in bs.inputs:
                wave = nodes.new("ShaderNodeMapRange")
                wave.inputs["From Min"].default_value = 0.17
                wave.inputs["From Max"].default_value = 0.85
                wave.inputs["To Min"].default_value = 245
                wave.inputs["To Max"].default_value = 610
                link(noise.outputs["Fac"], wave.inputs["Value"])
                link(wave.outputs[0], bs.inputs["Thin Film Thickness"])
                bs.inputs["Thin Film IOR"].default_value = 1.53
        elif k == TENANT:
            bs.inputs["Roughness"].default_value = 0.34
            bs.inputs["Coat Weight"].default_value = 0.22
            emission = nodes.new("ShaderNodeMapRange")
            emission.inputs["From Min"].default_value = 0.32
            emission.inputs["From Max"].default_value = 1.0
            emission.inputs["To Max"].default_value = 1.62
            link(response.outputs["Fac"], emission.inputs[0])
            link(emission.outputs[0], bs.inputs["Emission Strength"])
            link(base, bs.inputs["Emission Color"])
        else:
            bs.inputs["Roughness"].default_value = 0.75
            bs.inputs["Metallic"].default_value = 0.16
        result.append(mat)
    return result


def blender_xyz(points):
    q = np.array(points, dtype=np.float32)[..., [0, 2, 1]].copy()
    q[..., 1] *= -1
    return q


def mesh_object(part, col, mat):
    m = bpy.data.meshes.new(part.name)
    m.from_pydata(blender_xyz(part.p), [], part.face)
    m.update()
    m.polygons.foreach_set("use_smooth", np.full(len(m.polygons), True, bool))
    m.normals_split_custom_set_from_vertices(blender_xyz(part.n))
    n = len(part.p)
    rgba = np.column_stack([np.clip(part.rgb, 0, 1), np.ones(n)]).astype(np.float32)
    m.color_attributes.new("Mineral pigment", "FLOAT_COLOR", "POINT").data.foreach_set(
        "color", rgba.ravel()
    )
    m.attributes.new("Surface response", "FLOAT", "POINT").data.foreach_set(
        "value", np.array(part.r, dtype=np.float32)
    )
    obj = bpy.data.objects.new(part.name, m)
    col.objects.link(obj)
    m.materials.append(mat)
    return obj


def studio_pod(col):
    model = ROOT / "assets/dolphin-pod.js"
    vtx, idx = re.search(r"vertices: '([^']+)',\s*indices: '([^']+)'", model.read_text()).groups()
    data = np.frombuffer(base64.b64decode(vtx), np.uint8).reshape(-1, 13)
    p = np.ascontiguousarray(data[:, :6]).view("<i2").reshape(-1, 3) / 16384.0
    normals = np.ascontiguousarray(data[:, 6:9]).view(np.int8) / 127.0
    shell = Section("Passing common dolphin · 2.7 m", TENANT)
    shell.p = p
    shell.n = normals
    shell.rgb = data[:, 9:12] / 255.0
    shell.r = data[:, 12] / 255.0
    shell.face = np.frombuffer(base64.b64decode(idx), "<u2").reshape(-1, 3)
    mat = bpy.data.materials.new("Dolphin · natural countershading")
    if bpy.app.version < (5, 0, 0):
        mat.use_nodes = True
    nodes = mat.node_tree.nodes
    link = mat.node_tree.links.new
    bs = nodes["Principled BSDF"]
    color = nodes.new("ShaderNodeVertexColor")
    color.layer_name = "Mineral pigment"
    link(color.outputs["Color"], bs.inputs["Base Color"])
    bs.inputs["Roughness"].default_value = 0.29
    bs.inputs["Coat Weight"].default_value = 0.27
    obj = mesh_object(shell, col, mat)
    obj.location = blender_xyz((-2.45, 3.2, 2.7))
    obj.rotation_euler = (0.06, -0.12, 1.46)
    return obj


def floor():
    m = Section("Deep sediment and fractured bedrock", BASALT)
    n = 37
    used = []
    for z in np.linspace(-61, 45, n):
        row = []
        for x in np.linspace(-61, 61, n):
            distance = shoulder(-11.0, -48.0, z)
            h = -0.25 + 0.067 * SIN(0.33 * x + 0.28 * z) + 0.063 * SIN(0.44 * x - 0.39 * z)
            h += distance * (1.35 + 1.94 * SIN(0.094 * x + 0.72) + 0.79 * COS(0.29 * x + z * 0.11))
            color = lerp(
                (0.008, 0.013, 0.025), (0.029, 0.037, 0.040), 0.47 + 0.32 * SIN(0.93 * x + 0.52 * z)
            )
            row.append(m.pt(V([x, h, z]), V([0.0, 1.0, 0]), color, 0.79))
        used.append(row)
    for j in range(n - 1):
        for k in range(n - 1):
            a, b = used[j][k : k + 2]
            c, d = used[j + 1][k : k + 2]
            m.face.extend(((a, d, b), (a, c, d)))
    return m


def store_previews(file, instances, scene, camera):
    """Give all three collection assets a native, embedded drag/drop thumbnail."""
    from bpy_extras.object_utils import world_to_camera_view

    photo = bpy.data.images.load(str(file.resolve()), check_existing=False)
    width, height = photo.size[:]
    pixels = np.empty(width * height * 4, np.float32)
    photo.pixels.foreach_get(pixels)
    pixels = pixels.reshape(height, width, 4)
    for instance in instances:
        col = instance.instance_collection
        target = instance.matrix_world @ Vector((0, 0, 4.7))
        projected = world_to_camera_view(scene, camera, target)
        cx = int(projected.x * width)
        cy = int(projected.y * height)
        side = round(height * 0.87)
        lo_x = cx - side // 2
        lo_y = cy - side // 2
        # Fixed square thumbnails centred on the real basal pivot and growth axis.
        xx = np.clip((lo_x + (np.arange(160) + 0.5) * side / 160).astype(int), 0, width - 1)
        yy = np.clip((lo_y + (np.arange(160) + 0.5) * side / 160).astype(int), 0, height - 1)
        sample = pixels[yy[:, None], xx[None, :]].copy()
        preview = col.preview_ensure()
        preview.image_size = (160, 160)
        preview.image_pixels_float = sample.ravel()
    bpy.data.images.remove(photo)


def native(options):
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete()
    scene = bpy.context.scene
    scene.name = "Glass Garden · specimen study"
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0
    scene.unit_settings.length_unit = "METERS"
    materials_ = materials()

    def coll(name, parent):
        c = bpy.data.collections.new(name)
        parent.children.link(c)
        return c

    library = coll("Glass Garden specimens", scene.collection)
    stage = coll("Abyssal field study", scene.collection)
    descriptions = (
        "A broad oblique osculum with scalloped opaline tissue, paired spicule bundles and a sheltered resident.",
        "A sheared glass bell. Its anterior fracture exposes the shrimp, basal holdfast and interior filtering chamber.",
        "A leaning, twisted glass sponge with a lopsided collar, two sheltered residents and a split anchor tuft.",
    )
    transforms = [((-6.4, 0, -1.5), -0.54), ((0.25, 0, 1.26), 0.29), ((5.7, 0, -2.7), 0.40)]
    specimen_roots = []
    for i, name in enumerate(NAMES):
        col = coll(name, library)
        pos, yaw = transforms[i]
        root = bpy.data.objects.new(name + " · basal pivot", None)
        col.objects.link(root)
        root.empty_display_size = 0.30
        root["Predominant growth form"] = name
        col.instance_offset = (0, 0, 0)
        col.asset_mark()
        col.asset_data.description = descriptions[i]
        col.asset_data.author = "Fernweh"
        col.asset_data.tags.new("Glass Garden")
        col.asset_data.tags.new("Abyssal benthos")
        instance = bpy.data.objects.new(name + " · field placement", None)
        instance.instance_type = "COLLECTION"
        instance.instance_collection = col
        instance.location = blender_xyz(pos)
        instance.rotation_euler.z = yaw
        stage.objects.link(instance)
        specimen_roots.append(instance)
        guides = coll(name + " · editable growth paths", col)
        guides.hide_render = True
        guides.hide_viewport = True
        parts = specimen(i, STUDIO)
        for part in parts:
            if not part.face:
                continue
            obj = mesh_object(part, col, materials_[part.kind])
            obj.parent = root
            if not part.guides:
                continue
            cu = bpy.data.curves.new(name + " · " + part.name, "CURVE")
            cu.dimensions = "3D"
            for points, radii in part.guides:
                spline = cu.splines.new("POLY")
                spline.points.add(len(points) - 1)
                coords = np.column_stack((blender_xyz(points), np.ones(len(points)))).astype(
                    np.float32
                )
                spline.points.foreach_set("co", coords.ravel())
                spline.points.foreach_set("radius", np.asarray(radii, np.float32))
            artist = bpy.data.objects.new(cu.name, cu)
            guides.objects.link(artist)
            artist.parent = root
    # Excluding the library's layer hides the three overlapping source
    # positions. Its collection instances remain correctly rendered on stage.
    bpy.context.view_layer.layer_collection.children[library.name].exclude = True
    mesh_object(floor(), stage, materials_[BASALT])
    swimmer = studio_pod(stage)

    def place(data, pos, at):
        obj = bpy.data.objects.new(data.name, data)
        stage.objects.link(obj)
        obj.location = blender_xyz(pos)
        obj.rotation_euler = (
            (Vector(blender_xyz(at)) - obj.location).to_track_quat("-Z", "Y").to_euler()
        )
        return obj

    def area(label, pos, at, width, height, energy, rgb):
        light = bpy.data.lights.new(label, "AREA")
        light.shape = "RECTANGLE"
        light.size = width
        light.size_y = height
        light.energy = energy
        light.color = rgb
        return place(light, pos, at)

    area("Raking blue from the rim", (-13, 15, 1), (-2, 6, 0), 3.0, 11.8, 3500, (0.39, 0.62, 1.0))
    area("Sea-glass edge light", (7, 13, -11), (0, 5, 0), 10.2, 1.28, 5300, (0.23, 0.77, 0.87))
    area("Amber on the fracture", (9, 6, 8), (0.8, 4.1, 1), 3.1, 1.4, 630, (1.0, 0.53, 0.30))
    area(
        "Amber reflection in the resident carapace",
        (2.6, 5.3, 5.4),
        (0.82, 4.05, 2.7),
        0.82,
        0.29,
        24,
        (1.0, 0.52, 0.20),
    )
    area("Violet in the shade", (-12, 5, 6), (-3, 3, 0), 3, 6.0, 730, (0.48, 0.33, 0.82))

    def cam(label, pos, target, lens):
        c = bpy.data.cameras.new(label)
        c.lens = lens
        return place(c, pos, target)

    # A finite body of blue water gives the distant floor a soft extinction
    # instead of a studio horizon. The sculpt itself remains unlit glass.
    fog = bpy.data.materials.new("Abyssal particulate water")
    if bpy.app.version < (5, 0, 0):
        fog.use_nodes = True
    nt = fog.node_tree
    nt.nodes.remove(nt.nodes["Principled BSDF"])
    volume = nt.nodes.new("ShaderNodeVolumeScatter")
    volume.inputs["Color"].default_value = (0.26, 0.38, 0.62, 1)
    volume.inputs["Density"].default_value = 0.00047
    volume.inputs["Anisotropy"].default_value = 0.26
    nt.links.new(volume.outputs["Volume"], nt.nodes["Material Output"].inputs["Volume"])
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 12))
    tank = bpy.context.object
    tank.name = "Finite water column"
    tank.scale = (116, 115, 53)
    tank.display_type = "WIRE"
    for holder in list(tank.users_collection):
        holder.objects.unlink(tank)
    stage.objects.link(tank)
    tank.data.materials.append(fog)
    several = cam("Through the glass thicket", (-3.9, 4.2, 30.1), (-0.25, 5.0, -0.5), 44)
    cutaway = cam("The broken chamber", (4.8, 5.65, 21.1), (0.06, 4.36, 1.13), 43)
    intimate = cam("Shrimp among the broken spicules", (0.16, 4.89, 6.12), (0.74, 4.02, 2.63), 46)
    scene.camera = several
    world = scene.world
    if bpy.app.version < (5, 0, 0):
        world.use_nodes = True
    nt = world.node_tree
    bg = nt.nodes["Background"]
    co = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(co.outputs["Normal"], sep.inputs[0])
    r = nt.nodes.new("ShaderNodeValToRGB")
    r.color_ramp.elements[0].position = 0.0
    r.color_ramp.elements[0].color = (0.009, 0.014, 0.045, 1)
    r.color_ramp.elements[1].position = 0.40
    r.color_ramp.elements[1].color = (0.025, 0.046, 0.091, 1)
    nt.links.new(sep.outputs["Z"], r.inputs["Fac"])
    nt.links.new(r.outputs[0], bg.inputs["Color"])
    bg.inputs["Strength"].default_value = 0.27
    scene.render.engine = "CYCLES"
    scene.render.threads_mode = "FIXED"
    scene.render.threads = 4
    scene.cycles.samples = 20
    scene.cycles.max_bounces = 5
    scene.cycles.volume_bounces = 1
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 1260
    scene.render.resolution_y = 780
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.film_transparent = False
    scene["Native geometry"] = (
        "Three independent, editable specimen collections. Physical windows and branch fractures. Five shared tissue materials."
    )
    scene["Scale"] = "The common dolphin in the primary view is 2.7 metres long."
    for scr in bpy.data.screens:
        for ar in scr.areas:
            if ar.type == "VIEW_3D":
                sp = ar.spaces.active
                sp.overlay.show_overlays = False
                sp.shading.color_type = "VERTEX"
                sp.region_3d.view_rotation = several.rotation_euler.to_quaternion()
                sp.region_3d.view_location = blender_xyz((0, 4.1, 0))
                sp.region_3d.view_distance = 23
    bpy.context.preferences.filepaths.save_version = 0
    if options.blend:
        options.blend.parent.mkdir(parents=True, exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=str(options.blend.resolve()), compress=True)
    if options.proof:
        options.proof.mkdir(parents=True, exist_ok=True)
        if options.quick:
            scene.render.resolution_percentage = 54
            scene.cycles.samples = 6
        for label, camera in (("thicket", several), ("chamber", cutaway), ("resident", intimate)):
            scene.camera = camera
            swimmer.hide_render = camera != several
            if camera == cutaway:
                for instance in (specimen_roots[0], specimen_roots[2]):
                    instance.hide_render = True
            scene.render.filepath = str((options.proof / (label + ".png")).resolve())
            bpy.ops.render.render(write_still=True, scene=scene.name)
            if label == "thicket" and options.blend:
                store_previews(options.proof / "thicket.png", specimen_roots, scene, several)
        if options.blend:
            for instance in specimen_roots:
                instance.hide_render = False
            swimmer.hide_render = False
            scene.camera = several
            scene.render.resolution_percentage = 100
            scene.render.filepath = "//"
            bpy.ops.wm.save_as_mainfile(filepath=str(options.blend.resolve()), compress=True)


if __name__ == "__main__":
    main()
