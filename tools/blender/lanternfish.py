"""Build the firebrow lanternfish and its two instanced meshes with Blender.

blender -b --factory-startup --python-exit-code 1 -P tools/blender/lanternfish.py -- \
    --blend art/blender/lanternfish.blend --proof /path/to/portrait-frames

The supraorbital and ventronasal organs, orbital jaw length, adipose fin and
fin rays follow Diaphus adenomus. The larger metre scale is the game's.
https://fishesofaustralia.net.au/home/species/4854
https://fishesofaustralia.net.au/Home/family/332
https://www.fao.org/4/x2401e/x2401e43.pdf
"""

import argparse
import math
import struct
import sys
from functools import lru_cache
from itertools import pairwise
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[2]
TAU = math.tau
SKIN, FIN, IRIS, PUPIL, LIGHT, PLATE = range(6)
NAMES = (
    "Cycloid scales",
    "Fin web",
    "Irides",
    "Corneas",
    "Photophore lenses",
    "Guanine and fin rays",
)
parser = argparse.ArgumentParser()
parser.add_argument("--out", type=Path, default=ROOT / "assets/lanternfish.bin")
parser.add_argument("--blend", type=Path)
parser.add_argument("--proof", type=Path)
parser.add_argument(
    "--quick", action="store_true", help="Render a small lateral study for look development."
)
args = parser.parse_args(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])
# Longitudinal stations at the caudal muscle, soft abdomen, cranium and the opposed jaws.
SECTIONS = np.array(
    [
        [-0.563, 0.029, -0.029, 0.017],
        [-0.511, 0.041, -0.031, 0.023],
        [-0.422, 0.053, -0.044, 0.031],
        [-0.345, 0.077, -0.065, 0.042],
        [-0.260, 0.108, -0.086, 0.055],
        [-0.140, 0.145, -0.116, 0.079],
        [-0.032, 0.169, -0.144, 0.092],
        [0.075, 0.185, -0.165, 0.108],
        [0.164, 0.187, -0.166, 0.122],
        [0.222, 0.183, -0.158, 0.126],
        [0.296, 0.164, -0.133, 0.113],
        [0.368, 0.128, -0.095, 0.091],
        [0.425, 0.080, -0.058, 0.062],
        [0.460, 0.037, -0.030, 0.031],
        [0.480, 0.011, -0.009, 0.007],
    ]
)
INK = (0.008, 0.014, 0.024)
COPPER = (0.39, 0.222, 0.126)
PEWTER = (0.42, 0.47, 0.458)
BLUE = (0.066, 0.13, 0.175)


def mix(a, b, t):
    return np.asarray(a) * (1 - t) + np.asarray(b) * t


def smooth(a, b, v):
    t = max(0.0, min(1.0, (v - a) / (b - a)))
    return t * t * (3 - 2 * t)


def bell(v):
    return math.exp(-v * v)


def normalize(v):
    return np.asarray(v) / max(np.linalg.norm(v), 1e-10)


@lru_cache(maxsize=8192)
def section(z):
    i = max(0, min(len(SECTIONS) - 2, np.searchsorted(SECTIONS[:, 0], z) - 1))
    a, b = SECTIONS[i : i + 2]
    p = SECTIONS[max(0, i - 1)]
    n = SECTIONS[min(i + 2, len(SECTIONS) - 1)]
    span = b[0] - a[0]
    t = np.clip((z - a[0]) / span, 0.0, 1.0)
    out = mix(a[1:], b[1:], t * t * (3 - 2 * t))
    out += (b[1:] - p[1:]) * span / (b[0] - p[0]) * t * (1 - t) ** 2
    out -= (n[1:] - a[1:]) * span / (n[0] - a[0]) * t * t * (1 - t)
    return np.clip(out, np.minimum(a[1:], b[1:]), np.maximum(a[1:], b[1:]))


def lateral(z, e):
    top, bottom, width = section(z)
    cheek = 0.009 * bell((z - 0.196) / 0.052) * bell((e + 0.04) / 0.85)
    operculum = 0.155 - 0.038 * e + 0.014 * e * e
    fold = -0.008 * bell((z - operculum) / 0.017) * bell(e / 0.80)
    base = max(0.0, 1 - e * e) ** 0.51
    return (width + cheek + fold) * base, (top + bottom + e * (top - bottom)) * 0.5


def shell(z, y):
    t, b, _ = section(z)
    return lateral(z, np.clip((2 * y - t - b) / (t - b), -1.0, 1.0))[0]


def outer(side, z, y, lift=0):
    return np.array([side * (shell(z, y) + lift), y, z])


def tone(z, e, side):
    ventral = smooth(-0.13, -0.84, e)
    back = smooth(0.20, 0.92, e)
    gill = 0.155 - 0.038 * e + 0.014 * e * e
    tint = 0.5 + 0.5 * math.sin(22 * z + 3.5 * e + 0.27 * side + 1.1 * math.sin(z * 13 + e))
    col = mix([0.055, 0.099, 0.147], [0.150, 0.166, 0.193], 0.42 + 0.32 * tint)
    band = 0.38 * bell((e - 0.11 - 0.09 * math.sin(z * 11.0)) / 0.28)
    col = mix(col, [0.055, 0.191, 0.228], band)
    col = mix(col, [0.012, 0.023, 0.051], 0.91 * back)
    col = mix(col, [0.221, 0.249, 0.260], 0.61 * ventral)
    warm = bell((z - 0.125) / 0.27) * bell((e + 0.23) / 0.44)
    col = mix(col, [0.292, 0.144, 0.142], warm * (0.41 + 0.30 * tint))
    col = mix(col, [0.021, 0.035, 0.045], bell((z - gill) / 0.011) * 0.63 * bell(e / 0.74))
    col = mix(col, [0.056, 0.068, 0.088], smooth(0.25, 0.42, z) * (0.4 + 0.29 * back))
    col = mix(col, [0.06, 0.098, 0.102], bell((e + 0.75) / 0.19) * smooth(-0.51, -0.32, z) * 0.53)
    # Overlapping myomeres catch cool/warm glints along the caudal flanks.
    scale = 0.5 + 0.5 * math.cos(122 * z + 2.1 * abs(e) - 2.7 * e + 0.59 * math.sin(e * 8.0))
    col = mix(
        col, [0.51, 0.46, 0.354], 0.13 * scale**5 * bell((e - 0.05) / 0.69) * smooth(0.20, 0.03, z)
    )
    return col


class Part:
    def __init__(self, label, tissue):
        self.label = label
        self.tissue = tissue
        self.p = []
        self.rgb = []
        self.r = []
        self.f = []
        self.optical_normals = []

    def vert(self, p, color, response):
        self.p.append(p)
        self.rgb.append(color)
        self.r.append(response)
        return len(self.p) - 1

    def face(self, ids, facing):
        v = [np.asarray(self.p[i]) for i in ids]
        backwards = np.dot(np.cross(v[1] - v[0], v[-1] - v[0]), facing) < 0
        self.f.append(tuple(ids[::-1] if backwards else ids))

    def rows(self, rows, normal, closed=False):
        for i, (a, b) in enumerate(pairwise(rows)):
            for j in range(len(a) if closed else len(a) - 1):
                k = (j + 1) % len(a)
                self.face((a[j], a[k], b[k], b[j]), normal(i, j))

    def native(self, materials):
        pt = np.array(self.p, dtype=np.float32)
        xyz = pt[:, [0, 2, 1]].copy()
        xyz[:, 1] *= -1
        m = bpy.data.meshes.new(self.label)
        m.from_pydata(xyz, [], self.f)
        m.update()
        m.polygons.foreach_set("use_smooth", np.ones(len(m.polygons), bool))
        if self.optical_normals:
            normal = np.asarray(self.optical_normals)[:, [0, 2, 1]].copy()
            normal[:, 1] *= -1
            m.normals_split_custom_set_from_vertices(normal.tolist())
        rgba = np.column_stack((self.rgb, np.ones(len(pt)))).astype(np.float32)
        m.color_attributes.new("Pigment", "FLOAT_COLOR", "POINT").data.foreach_set(
            "color", rgba.ravel()
        )
        m.attributes.new("Response", "FLOAT", "POINT").data.foreach_set(
            "value", np.asarray(self.r, np.float32)
        )
        ix = np.empty(len(m.loops), np.int32)
        m.loops.foreach_get("vertex_index", ix)
        uv = np.clip((pt[:, [2, 1]] + np.array([0.56, 0.17])) / np.array([1.04, 0.36]), 0, 1)
        m.uv_layers.new(name="Flank").data.foreach_set("uv", uv[ix].astype(np.float32).ravel())
        m.materials.append(materials[self.tissue])
        return m


def body(detail):
    part = Part("Cranium, soft abdomen and caudal muscle", SKIN)
    if detail == "studio":
        zs = np.unique(np.round(np.r_[SECTIONS[:, 0], np.linspace(-0.559, 0.478, 92)], 6))
        sides = 56
    elif detail == "near":
        zs = [
            -0.563,
            -0.44,
            -0.30,
            -0.16,
            -0.03,
            0.082,
            0.164,
            0.247,
            0.308,
            0.373,
            0.433,
            0.465,
            0.48,
        ]
        sides = 10
    else:
        zs = [-0.559, -0.34, -0.07, 0.147, 0.337, 0.48]
        sides = 4
    rows = []
    for z in zs:
        row = []
        for j in range(sides):
            a = TAU * j / sides
            e = math.sin(a)
            sgn = 1 if math.cos(a) >= 0 else -1
            x, y = lateral(z, e)
            col = tone(z, e, sgn)
            row.append(part.vert((sgn * x, y, z), col, 0.34 + 0.14 * smooth(0.14, 0.82, e)))
        rows.append(row)
    part.rows(rows, lambda i, j: (part.p[rows[i][j]][0], math.sin(TAU * j / sides) * 0.1, 0), True)
    part.face(rows[0], (0, 0, -1))
    part.face(rows[-1], (0, 0, 1))
    return part


def ribbon(part, side, path, width, color, response=0.32, bulge=0.003):
    rows = []
    for i, (z, y) in enumerate(path):
        d = np.asarray(path[min(i + 1, len(path) - 1)]) - path[max(0, i - 1)]
        cross = normalize(np.array([-d[1], d[0]]))
        taper = 0.18 + 0.82 * math.sin(math.pi * i / (len(path) - 1)) ** 0.55
        row = []
        for t in (-1, 1):
            zz, yy = np.array([z, y]) + t * width * taper * cross
            row.append(part.vert(outer(side, zz, yy, bulge), color, response))
        rows.append(row)
    part.rows(rows, lambda *_: (side, 0, 0))


def facial(detail):
    p = Part("Maxilla, dentary and opercular rims", PLATE)
    for s in [-1, 1]:
        mouth = [
            (0.476, -0.000),
            (0.444, -0.012),
            (0.40, -0.028),
            (0.347, -0.045),
            (0.293, -0.059),
            (0.24, -0.064),
            (0.201, -0.062),
        ]
        ribbon(p, s, mouth, 0.0044, (0.016, 0.021, 0.029), 0.39, 0.0045)
        ribbon(p, s, [(z, y - 0.006) for z, y in mouth], 0.0030, (0.26, 0.242, 0.213), 0.36, 0.0050)
        ribbon(
            p,
            s,
            [(0.214, -0.064), (0.204, -0.037), (0.206, -0.006), (0.215, 0.008)],
            0.004,
            (0.405, 0.39, 0.34),
            0.27,
            0.005,
        )
        ribbon(
            p,
            s,
            [
                (0.175, 0.131),
                (0.156, 0.094),
                (0.140, 0.037),
                (0.134, -0.022),
                (0.143, -0.074),
                (0.167, -0.111),
                (0.20, -0.124),
            ],
            0.0048,
            (0.31, 0.355, 0.347),
            0.29,
            0.006,
        )
        if detail == "studio":
            ribbon(
                p,
                s,
                [(0.184, 0.105), (0.171, 0.073), (0.164, 0.039), (0.169, -0.005), (0.181, -0.035)],
                0.0023,
                (0.235, 0.265, 0.247),
                0.33,
                0.003,
            )
            ribbon(
                p,
                s,
                [
                    (0.252, -0.102),
                    (0.266, -0.115),
                    (0.292, -0.112),
                    (0.332, -0.097),
                    (0.373, -0.068),
                ],
                0.0034,
                (0.299, 0.294, 0.257),
                0.32,
                0.004,
            )
    return p


EYE_Z = 0.321
EYE_Y = 0.055


def eye_point(s, r, a):
    z = EYE_Z + 0.075 * r * math.cos(a)
    y = EYE_Y + 0.0675 * r * math.sin(a)
    # The scleral cup is buried along the outside contour. The lens stands
    # a little proud of the orbital rim, especially on its anterior half.
    sphere = (
        0.101
        + 0.041 * max(0.0, 1.0 - (r * 0.91) ** 2) ** 0.58
        - 0.16 * (z - EYE_Z)
        - 0.16 * (y - EYE_Y)
    )
    xx = mix(shell(z, y) - 0.001, sphere, smooth(1.31, 0.91, r))
    return (xx * s, y, z)


def eyes(detail):
    # The two luminous orbital arcs are stitched into the lid. Their shared
    # inner/outer curves cannot clip through the eyelid when the LOD changes.
    studio = detail == "studio"
    far = detail == "far"
    lid = Part("Orbital cups", SKIN)
    iris = Part("Striated irides", IRIS)
    pupil = Part("Convex pupils", PUPIL)
    arc = Part("Supraorbital and ventronasal organs", LIGHT)
    ns = 64 if studio else 24 if not far else 5
    cache = {}

    def eye_vertex(part, side, r, a, col, rough):
        a = a % TAU
        key = (part, side, round(r, 5), round(a, 5))
        if key in cache:
            return cache[key]
        ptr = part.vert(eye_point(side, r, a), col, rough)
        cache[key] = ptr
        dr = np.array(eye_point(side, max(0.001, r) + 0.0005, a)) - eye_point(
            side, max(0.001, r) - 0.0005, a
        )
        da = np.array(eye_point(side, max(0.001, r), a + 0.002)) - eye_point(
            side, max(0.001, r), a - 0.002
        )
        n = normalize(np.cross(dr, da))
        n *= 1 if n[0] * side > 0 else -1
        part.optical_normals.append(n)
        return ptr

    def gland(a):
        a = (a + math.pi) % TAU - math.pi
        for lo, hi in ((0.16, 2.42), (-1.61, -0.15)):
            if lo <= a <= hi:
                return math.sin(math.pi * (a - lo) / (hi - lo)) ** 0.55
        return 0.0

    def pigment(r, a):
        fiber = 0.5 + 0.5 * math.cos(38 * a + 1.5 * math.sin(11 * a))
        bright = 0.26 + 0.34 * (0.5 - 0.5 * math.sin(a)) + 0.28 * fiber
        c = mix([0.048, 0.071, 0.074], [0.354, 0.292, 0.17], bright)
        c = mix(c, [0.134, 0.268, 0.281], 0.49 * bell((math.cos(a) + 0.56) / 0.43))
        return mix(c, INK, 0.38 if r > 0.947 or r < 0.78 else 0.03)

    for side in [-1, 1]:
        for j in range(ns):
            angles = (j * TAU / ns, (j + 1) * TAU / ns)
            face_normal = (side, 0.14, 0.12)
            if not far:
                bands = [
                    (lid, lambda a: 1.33, lambda a: 0.986 + 0.086 * gland(a)),
                    (
                        arc if gland(sum(angles) * 0.5) > 0.01 else lid,
                        lambda a: 0.986 + 0.086 * gland(a),
                        lambda a: 0.968,
                    ),
                ]
                iris_bands = (0.968, 0.926, 0.843, 0.753) if studio else (0.968, 0.753)
                bands.extend(
                    (iris, lambda a, r=h: r, lambda a, r=l: r) for h, l in pairwise(iris_bands)
                )
                if studio:
                    bands.extend(
                        (pupil, lambda a, r=h: r, lambda a, r=l: r)
                        for h, l in pairwise((0.753, 0.49, 0.22))
                    )
                for part, outer_r, inner_r in bands:
                    ring = []
                    for resolve, a in [
                        (outer_r, angles[0]),
                        (outer_r, angles[1]),
                        (inner_r, angles[1]),
                        (inner_r, angles[0]),
                    ]:
                        r = resolve(a)
                        if part is lid:
                            col = mix(
                                tone(EYE_Z, 0.4, side),
                                [0.026, 0.038, 0.042],
                                smooth(1.33, 0.98, r) * 0.70,
                            )
                            rough = 0.36
                        elif part is iris:
                            col = pigment(r, a)
                            rough = 0.23
                        elif part is arc:
                            col = mix([0.15, 0.29, 0.28], [0.42, 0.63, 0.51], gland(a) * 0.68)
                            rough = 0.08 + 0.25 * gland(a)
                        else:
                            col = (0.002, 0.007, 0.013)
                            rough = 0.088
                        ring.append(eye_vertex(part, side, r, a, col, rough))
                    part.face(ring, face_normal)
            pupil_r = 0.22 if studio else 0.753
            ring = [
                eye_vertex(pupil, side, pupil_r, a, (0.002, 0.007, 0.013), 0.087) for a in angles
            ]
            center = eye_vertex(pupil, side, 0, 0, (0.002, 0.006, 0.011), 0.084)
            pupil.face((*ring, center), face_normal)
    return [part for part in (lid, iris, pupil, arc) if part.p]


def flank_organs():
    # Paired discrete lenses: pectoral/ventral arrays, ascending lateral series,
    # two separated anal groups, and the elevated precaudal pair.
    return (
        [
            (0.244, -0.48),
            (0.214, -0.70),
            (0.173, -0.78),
            (0.135, -0.76),
            (0.108, -0.53),
            (0.083, -0.77),
            (0.047, -0.78),
            (0.012, -0.71),
            (-0.042, -0.72),
            (-0.081, -0.59),
            (-0.115, -0.70),
            (-0.147, -0.67),
            (-0.175, -0.43),
            (-0.189, -0.08),
            (-0.210, 0.18),
            (0.138, -0.21),
        ]
        + [(z, -0.66 + 0.08 * i / 6) for i, z in enumerate(np.linspace(-0.184, -0.33, 6))]
        + [(z, -0.52 + 0.08 * i / 5) for i, z in enumerate(np.linspace(-0.375, -0.461, 5))]
        + [(-0.503, -0.29), (-0.522, 0.24)]
    )


def lamps(detail):
    p = Part("Paired lenses and orbital light glands", LIGHT)
    rear = Part("Melanophore cups and orbital reflectors", PLATE)
    ns = 22 if detail == "studio" else 5
    spots = flank_organs()
    if detail == "far":
        spots = [spots[i] for i in [1, 4, 8, 12, 17, 21, 24, 28]]
        ns = 3
    elif detail == "near":
        spots = [
            spots[i]
            for i in [
                0,
                1,
                3,
                4,
                5,
                7,
                9,
                10,
                11,
                12,
                13,
                14,
                15,
                16,
                18,
                20,
                21,
                22,
                24,
                26,
                27,
                28,
            ]
        ]
    for s in [-1, 1]:
        for k, (z, e) in enumerate(spots):
            _, y = lateral(z, e)
            radius = (0.0067 + 0.0024 * bell((z - 0.1) / 0.28)) * (
                1.73 if detail == "far" else 1.16 if detail == "near" else 1.0
            )
            if detail == "studio":
                row = []
                for r in (1.42, 1.16, 0.95):
                    ids = []
                    for j in range(ns):
                        a = TAU * j / ns
                        yy = y + radius * 0.85 * r * math.sin(a)
                        zz = z + radius * r * math.cos(a)
                        col = mix(
                            [0.014, 0.023, 0.035],
                            [0.232, 0.254, 0.209],
                            bell((r - 1.15) / 0.12) * (0.38 + 0.5 * math.cos(a) ** 2),
                        )
                        ids.append(
                            rear.vert(outer(s, zz, yy, 0.0016 + 0.002 * (1.42 - r)), col, 0.31)
                        )
                    row.append(ids)
                rear.rows(row, lambda *_, side=s: (side, 0, 0), True)
            row = []
            count = 4 if detail == "near" and k % 3 != 0 else ns
            for j in range(count):
                a = TAU * j / count
                zz = z + radius * math.cos(a)
                yy = y + 0.80 * radius * math.sin(a)
                row.append(p.vert(outer(s, zz, yy, 0.003), (0.105, 0.309, 0.312), 0.18))
            if detail == "far":
                # One broad pearl survives at roughly a pixel. Keep alternating
                # elevations and the gap between the anal and caudal groups.
                for i in row:
                    p.rgb[i] = (0.47, 0.83, 0.73)
                    p.r[i] = 0.79
                p.face(row, (s, 0, 0))
            else:
                peak = p.vert(
                    outer(s, z, y, 0.0053), (0.36, 0.87, 0.81), 0.94 if k % 4 != 2 else 0.84
                )
                for j in range(count):
                    p.face((row[j], row[(j + 1) % count], peak), (s, 0, 0))
    return [q for q in (rear, p) if q.p]


def fins(detail):
    film = Part("Rayed caudal, dorsal, anal and paired membranes", FIN)
    shafts = Part("Segmented fin rays", PLATE)
    count = lambda hero, near, far: (
        hero if detail == "studio" else near if detail == "near" else far
    )

    def sail(root, edge, rays, normal, tint, role="median"):
        if not rays:
            return
        rows = []
        nk = count(5, 2, 1)
        lamellae = rays * 2 if detail == "studio" else rays
        for i, t in enumerate(np.linspace(0.0, 1.0, lamellae + 1)):
            a = np.asarray(root(t))
            b = np.asarray(edge(t))
            row = []
            n = np.array(normal)
            along = 0.5 + 0.5 * math.cos(t * rays * TAU) if detail == "studio" else 0.6
            for j, h in enumerate(np.linspace(0.0, 1.0, nk + 1)):
                q = mix(a, b, h) + n * 0.008 * math.sin(math.pi * h) * (0.35 + 0.65 * along)
                if role == "caudal":
                    q[0] += 0.017 * h * h * math.sin(t * 2.9 + 0.63)
                ridging = (0.63 + 0.37 * math.sin(math.pi * h)) * (0.36 + 0.64 * along)
                col = mix([0.154, 0.163, 0.166], tint, 0.24 + 0.52 * ridging)
                col = mix(col, [0.48, 0.417, 0.311], 0.29 * along * math.sin(math.pi * h))
                edge_ink = smooth(0.72, 1.0, h) * (0.38 + 0.32 * t)
                col = mix(col, [0.052, 0.080, 0.113], edge_ink)
                alpha = 0.19 + 0.30 * along + 0.14 * (1 - h)
                row.append(film.vert(q, col, alpha))
            rows.append(row)
        film.rows(rows, lambda *_: normal)
        # Ridged lepidotrichia continue past the soft interradial web.
        if detail == "far":
            return
        n = np.asarray(normal)
        ray_count = rays if detail == "studio" else 2
        for i, t in enumerate(np.linspace(0.06, 0.94, ray_count)):
            a = np.asarray(root(t))
            b = np.asarray(edge(t))
            d = normalize(b - a)
            across = normalize(np.cross(n, d))
            rs = []
            for h in np.linspace(0.02, 1.0, 7 if detail == "studio" else 2):
                mid = mix(a, b, h) + n * (0.0014 + 0.009 * math.sin(math.pi * h))
                if role == "caudal":
                    mid[0] += 0.017 * h * h * math.sin(t * 2.9 + 0.63)
                w = (
                    (0.0014 if role == "median" else 0.0011)
                    * (1.16 - 0.87 * h)
                    * (1 + 0.36 * (i == 0))
                )
                color = mix(
                    tint, [0.48, 0.432, 0.322], 0.19 + 0.26 * h + 0.1 * math.sin(h * 24 + t)
                )
                rs.append([shafts.vert(mid + side * across * w, color, 0.36) for side in [-1, 1]])
            shafts.rows(rs, lambda *_: normal)

    # Caudal rays radiate to two shallowly asymmetrical, deeply forked lobes.
    for side in (-1, 1):

        def root(t, s=side):
            return (0.0, s * (0.002 + 0.030 * t), -0.526 + 0.030 * t)

        def edge(t, s=side):
            return (
                0.0,
                s
                * (0.007 + 0.161 * t - 0.002 * math.sin(math.pi * t))
                * (1.00 if s == 1 else 0.91),
                -0.709 - 0.164 * t - 0.021 * math.sin(math.pi * t),
            )

        sail(root, edge, count(9, 4, 2), (1, 0, 0.06), (0.19, 0.233, 0.255), "caudal")

    def dorsal(t):
        z = 0.080 - 0.222 * t
        return (0.0, section(z)[0] - 0.003, z)

    def dorsal_edge(t):
        z = 0.066 - 0.265 * t
        lift = 0.009 + 0.113 * math.sin(math.pi * t**0.59) ** 0.68 * (1 - 0.57 * t)
        return (0.009 * math.sin(t * 2.5), section(dorsal(t)[2])[0] + lift, z)

    sail(dorsal, dorsal_edge, count(15, 7, 2), (1, 0, 0), (0.181, 0.220, 0.238))

    def anal(t):
        z = -0.035 - 0.294 * t
        return (0.0, section(z)[1] + 0.005, z)

    def anal_edge(t):
        return (
            0.0,
            anal(t)[1] - 0.016 - 0.067 * math.sin(math.pi * t**0.52) ** 0.81 * (1 - 0.59 * t),
            -0.047 - 0.318 * t,
        )

    sail(anal, anal_edge, count(16, 6, 2), (1, 0, 0), (0.273, 0.229, 0.207))
    if detail != "far":
        for side in (-1, 1):

            def pectoral(t, s=side):
                return outer(s, 0.093 + 0.055 * t, -0.038 + 0.028 * t, -0.002)

            def pectoral_edge(t, s=side):
                return (
                    s * (0.140 + 0.092 * math.sin(t * 2.5 + 0.12)),
                    -0.091 + 0.098 * t,
                    -0.095 + 0.077 * t + 0.019 * math.cos(t * math.pi),
                )

            sail(
                pectoral,
                pectoral_edge,
                count(12, 4, 0),
                (side, 0, 0.22),
                (0.290, 0.256, 0.217),
                "pectoral",
            )

            def pelvic(t, s=side):
                return outer(s, 0.046 + 0.043 * t, -0.114 - 0.014 * t, -0.003)

            def pelvic_edge(t, s=side):
                return (
                    0.095 * s,
                    -0.201 + 0.026 * t,
                    -0.061 + 0.019 * t + 0.025 * math.cos(t * math.pi),
                )

            sail(
                pelvic,
                pelvic_edge,
                count(8, 3, 0),
                (side, 0.17, 0.2),
                (0.241, 0.212, 0.195),
                "pelvic",
            )
    # Fleshy second dorsal, unrayed. Its profile is particularly clear in silhouette.
    adipose = Part("Fleshy adipose fin", SKIN)
    zs = np.linspace(-0.377, -0.274, count(19, 5, 4))
    rows = []
    for i, z in enumerate(zs):
        t = i / (len(zs) - 1)
        dot = math.sin(math.pi * t)
        y = section(z)[0]
        h = 0.038 * dot**0.85 * (0.68 + 0.64 * t)
        row = []
        for side, v in (
            [(-1, 0), (-1, 0.57), (0, 1), (1, 0.57), (1, 0)]
            if detail != "far"
            else [(-1, 0), (0, 1), (1, 0)]
        ):
            color = mix([0.028, 0.040, 0.063], [0.142, 0.150, 0.164], v * 0.5)
            row.append(
                adipose.vert(
                    (side * 0.013 * (1 - v), y + h * v - 0.008 * (1 - v), z - 0.047 * v * dot),
                    color,
                    0.4,
                )
            )
        rows.append(row)
    adipose.rows(rows, lambda i, j: (-1 if j < len(rows[0]) // 2 else 1, 0.55, 0))
    return [p for p in (shafts, adipose, film) if p.p]


def scales():
    p = Part("Overlapping cycloid flank scales", SKIN)
    for side in (-1, 1):
        for j, e0 in enumerate(np.linspace(-0.64, 0.76, 12)):
            for i in range(29):
                z = (
                    -0.450
                    + i * 0.0215
                    + 0.0107 * (j % 2)
                    + 0.0012 * math.sin(i * 17.5 + j * 11.5 + side)
                )
                e = e0 + 0.027 * math.sin(7 * z + e0 * 3 + 0.2 * side)
                if z > 0.122 - 0.028 * e or (z < -0.33 and abs(e) > 0.62):
                    continue
                _, y = lateral(z, e)
                ry = (section(z)[0] - section(z)[1]) * 0.046
                width = 0.0124 + 0.0011 * math.sin(i * 19 + j * 33)
                rows = []
                for u in (0.0, 0.48, 0.83, 1.0):
                    row = []
                    for v in np.linspace(-1.0, 1.0, 7):
                        zz = z + width * (1.0 - 2 * u) - 0.004 * abs(v)
                        yy = y + ry * v * (0.28 + 0.72 * math.sin(math.pi * u * 0.87) ** 0.48)
                        lift = -0.00045 + 0.00110 * u * (1 - 0.61 * v * v)
                        k = (2 * yy - section(zz)[0] - section(zz)[1]) / (
                            section(zz)[0] - section(zz)[1]
                        )
                        col = tone(zz, k, side)
                        color = mix(
                            col,
                            [0.47, 0.462, 0.347],
                            (0.026 + 0.053 * u * u)
                            * (0.7 + 0.3 * math.sin(i * 4 + j * 7))
                            * (0.5 + 0.5 * (1 - v * v)),
                        )
                        row.append(p.vert(outer(side, zz, yy, lift), color, 0.32 + 0.059 * (1 - u)))
                    rows.append(row)
                p.rows(rows, lambda *_, side=side: (side, 0, 0))
    return p


def specimen(detail):
    parts = [body(detail), *eyes(detail), *lamps(detail), *fins(detail)]
    if detail != "far":
        parts.append(facial(detail))
    if detail == "studio":
        parts.append(scales())
    return parts


def material_set():
    image = None
    mask = ROOT / "assets/lanternfish-scales.png"
    if (args.blend or args.proof) and not mask.is_file():
        raise FileNotFoundError(f"Native skin requires the flank map: {mask}")
    if mask.is_file():
        image = bpy.data.images.load(str(mask), check_existing=True)
        image.colorspace_settings.name = "Non-Color"
        image.pack()
    result = []
    for k, name in enumerate(NAMES):
        mat = bpy.data.materials.new(name)
        if bpy.app.version < (5, 0, 0):
            mat.use_nodes = True
        nodes = mat.node_tree.nodes
        link = mat.node_tree.links.new
        bs = nodes.get("Principled BSDF")
        pigment = nodes.new("ShaderNodeVertexColor")
        pigment.layer_name = "Pigment"
        response = nodes.new("ShaderNodeAttribute")
        response.attribute_name = "Response"
        bs.inputs["IOR"].default_value = 1.38 if k in (FIN, LIGHT) else 1.46
        link(pigment.outputs["Color"], bs.inputs["Base Color"])
        if k == FIN:
            bs.inputs["Roughness"].default_value = 0.33
            trans = nodes.new("ShaderNodeBsdfTransparent")
            veil = nodes.new("ShaderNodeMixShader")
            link(response.outputs["Fac"], veil.inputs[0])
            link(trans.outputs[0], veil.inputs[1])
            link(bs.outputs[0], veil.inputs[2])
            link(veil.outputs[0], nodes["Material Output"].inputs["Surface"])
        elif k == LIGHT:
            bs.inputs["Roughness"].default_value = 0.23
            link(pigment.outputs["Color"], bs.inputs["Emission Color"])
            strength = nodes.new("ShaderNodeMath")
            strength.operation = "MULTIPLY"
            strength.inputs[1].default_value = 1.85
            link(response.outputs["Fac"], strength.inputs[0])
            link(strength.outputs[0], bs.inputs["Emission Strength"])
        else:
            link(response.outputs["Fac"], bs.inputs["Roughness"])
            bs.inputs["Metallic"].default_value = (
                0.38 if k == SKIN else 0.54 if k == PLATE else 0.46 if k == IRIS else 0.14
            )
            bs.inputs["Coat Weight"].default_value = 0.28 if k in (IRIS, PUPIL) else 0.14
            bs.inputs["Coat Roughness"].default_value = 0.12 if k in (PUPIL, IRIS) else 0.32
        if image and k == SKIN:
            uv = nodes.new("ShaderNodeUVMap")
            uv.uv_map = "Flank"
            stock = nodes.new("ShaderNodeTexImage")
            stock.image = image
            stock.label = "Authored flank response"
            link(uv.outputs[0], stock.inputs["Vector"])
            split = nodes.new("ShaderNodeSeparateColor")
            link(stock.outputs["Color"], split.inputs[0])
            link(split.outputs["Red"], bs.inputs["Coat Weight"])
            link(split.outputs["Green"], bs.inputs["Coat Roughness"])
        result.append(mat)
    return result


def bake(parts, materials, detail):
    verts = []
    indices = []
    start = 0
    opaque = 0
    for p in sorted(parts, key=lambda p: p.tissue == FIN):
        m = p.native(materials)
        m.calc_loop_triangles()
        n = len(m.vertices)
        block = np.empty((n, 13), np.uint8)
        coords = np.array(p.p)
        assert np.abs(coords).max() < 1.02
        block[:, :6] = np.rint(coords * 32000).astype("<i2").view(np.uint8).reshape(n, 6)
        norm = np.empty(n * 3, np.float32)
        m.vertices.foreach_get("normal", norm)
        norm = norm.reshape(-1, 3)[:, [0, 2, 1]].copy()
        norm[:, 2] *= -1
        if p.optical_normals:
            # The polar tangent shrinks at the corneal pole. Blender normalizes
            # custom corner normals; do the same before the signed-byte bake.
            norm = np.asarray(p.optical_normals)
            norm = norm / np.linalg.norm(norm, axis=1)[:, None]
        block[:, 6:9] = np.rint(norm * 127).astype(np.int8).view(np.uint8)
        block[:, 9:12] = np.rint(np.clip(p.rgb, 0.0, 1.0) * 255).astype(np.uint8)
        block[:, 12] = p.tissue * 32 + np.rint(np.clip(p.r, 0.0, 1.0) * 31).astype(np.uint8)
        triangles = np.array([t.vertices[:] for t in m.loop_triangles], np.uint16).reshape(-1, 3)
        # Open fins meet at a common root. Drop microscopic or coincident tip faces.
        quantized = np.rint(coords * 32000)
        a, b, c = quantized[triangles[:, 0]], quantized[triangles[:, 1]], quantized[triangles[:, 2]]
        triangles = triangles[np.linalg.norm(np.cross(b - a, c - a), axis=1) > 0.1]
        keep, remap = np.unique(triangles, return_inverse=True)
        verts.append(block[keep])
        indices.append(remap.flatten() + start)
        start += len(keep)
        if p.tissue != FIN:
            opaque += triangles.size
        bpy.data.meshes.remove(m)
    block = np.concatenate(verts)
    idx = np.concatenate(indices).astype("<u2")
    assert len(block) < 65535 and idx.max() < len(block)
    assert len(idx) // 3 <= (1100 if detail == "near" else 120)
    print(
        f"{detail}: {len(block)} vertices, {len(idx) // 3} triangles, {opaque} opaque indices",
        flush=True,
    )
    return struct.pack("<III", len(block), len(idx), opaque) + block.tobytes() + idx.tobytes()


def make_scene(models, materials):
    scene = bpy.context.scene
    scene.name = "Firebrow lanternfish"
    sources = {}
    for level, parts in models.items():
        coll = bpy.data.collections.new(
            {"studio": "Specimen", "near": "Game · close", "far": "Game · school"}[level]
        )
        scene.collection.children.link(coll)
        sources[level] = coll
        for part in parts:
            m = part.native(materials)
            obj = bpy.data.objects.new(part.label, m)
            coll.objects.link(obj)
        if level != "studio":
            coll.hide_render = True
            coll.hide_viewport = True
    main = next(iter(sources["studio"].objects))
    main["Species reference"] = "Diaphus adenomus · Fishes of Australia"
    main["Scale"] = "Existing lanternfish school coordinates. +Y Blender points toward tail."
    lights = bpy.data.collections.new("Specimen tank")
    scene.collection.children.link(lights)

    def place(data, loc, target):
        o = bpy.data.objects.new(data.name, data)
        lights.objects.link(o)
        o.location = loc
        o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        return o

    def panel(name, loc, size, height, power, colour):
        l = bpy.data.lights.new(name, "AREA")
        l.shape = "RECTANGLE"
        l.size = size
        l.size_y = height
        l.energy = power
        l.color = colour
        return place(l, loc, (0, 0.07, 0))

    panel("Cool surface", (-1.2, -0.4, 2.3), 1.8, 0.35, 30, (0.74, 0.91, 1.0))
    panel("Broken dawn", (-1.8, 1.1, 0.57), 0.84, 0.26, 18, (1.0, 0.79, 0.62))
    panel("Cobalt rim", (0.63, 0.51, 1.02), 0.55, 1.55, 56, (0.38, 0.67, 1.0))
    panel("Lower bounce", (-1.3, 0.45, -0.95), 0.58, 0.24, 7, (0.63, 0.89, 0.83))
    panel("Orbital reflection", (-1.0, -0.98, 0.57), 0.09, 0.025, 2.2, (1.0, 0.93, 0.76))

    def camera(name, pos, point, width):
        d = bpy.data.cameras.new(name)
        d.type = "ORTHO"
        d.ortho_scale = width
        return place(d, pos, point)

    camera1 = camera("Full specimen", (-2.7, -0.83, 0.42), (0, 0.19, -0.008), 1.53)
    camera2 = camera(
        "Orbital and maxillary detail", (-1.9, -0.87, 0.27), (0, -0.206, -0.011), 0.625
    )
    scene.camera = camera1
    world = scene.world
    if bpy.app.version < (5, 0, 0):
        world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (0.042, 0.104, 0.137, 1)
    bg.inputs["Strength"].default_value = 0.31
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 720
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    for scr in bpy.data.screens:
        for area in scr.areas:
            if area.type == "VIEW_3D":
                sp = area.spaces.active
                sp.shading.color_type = "VERTEX"
                sp.overlay.show_overlays = False
                sp.region_3d.view_rotation = camera1.rotation_euler.to_quaternion()
                sp.region_3d.view_location = (0, 0.18, 0)
                sp.region_3d.view_distance = 1.78
    bpy.context.view_layer.objects.active = main
    main.select_set(True)
    if args.blend:
        args.blend.parent.mkdir(parents=True, exist_ok=True)
        bpy.context.preferences.filepaths.save_version = 0
        bpy.ops.wm.save_as_mainfile(filepath=str(args.blend.resolve()), compress=True)
    if args.proof:
        args.proof.mkdir(parents=True, exist_ok=True)
        frames = (
            [("specimen", "studio", camera1)]
            if args.quick
            else [
                ("specimen", "studio", camera1),
                ("eye", "studio", camera2),
                ("near", "near", camera1),
                ("far", "far", camera1),
                ("dark-organs", "studio", camera2),
                ("uniform-coat", "studio", camera2),
            ]
        )
        if args.quick:
            scene.render.resolution_percentage = 52
            scene.cycles.samples = 12
        for name, level, cam in frames:
            for k, coll in sources.items():
                coll.hide_render = k != level
            if name == "dark-organs":
                emission = materials[LIGHT].node_tree.nodes.get("Math")
                emission.inputs[1].default_value = 0.0
            if name == "uniform-coat":
                materials[LIGHT].node_tree.nodes.get("Math").inputs[1].default_value = 1.85
                skin = materials[SKIN].node_tree
                shader = skin.nodes["Principled BSDF"]
                for port, value in (("Coat Weight", 0.38), ("Coat Roughness", 0.35)):
                    inlet = shader.inputs[port]
                    for link in list(inlet.links):
                        skin.links.remove(link)
                    inlet.default_value = value
            scene.camera = cam
            scene.render.filepath = str((args.proof / f"{name}.png").resolve())
            bpy.ops.render.render(write_still=True, scene=scene.name)


def build():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete()
    mats = material_set()
    models = {k: specimen(k) for k in ("near", "far")}
    args.out.write_bytes(
        b"LANT"
        + struct.pack("<I", 1)
        + bake(models["near"], mats, "near")
        + bake(models["far"], mats, "far")
    )
    if args.blend or args.proof:
        models = {"studio": specimen("studio"), **models}
        make_scene(models, mats)


if __name__ == "__main__":
    build()
