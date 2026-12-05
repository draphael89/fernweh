"""Author and bake the two water-crossing sculptures and their absolute shape keys.

blender -b --factory-startup --python-exit-code 1 -P tools/blender/crossing_sheet.py -- \
    --blend art/blender/crossing-sheet.blend --proof /path/study-frames

Mesh units are metres, local +Z follows horizontal travel and +Y is up. The
plunge's buckling sheet and thin windows are informed by high-speed water-entry
observations ("Crown sealing and buckling instability during water entry of
spheres", Journal of Fluid Mechanics). This is an authored animation.
"""

import argparse
import math
import struct
import sys
from dataclasses import dataclass
from itertools import pairwise
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt

ROOT = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser()
parser.add_argument("--asset", type=Path, default=ROOT / "assets" / "crossing-sheet.bin")
parser.add_argument("--blend", type=Path)
parser.add_argument("--proof", type=Path)
options = parser.parse_args(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])
PHASES = np.array([0.0, 0.12, 0.30, 0.53, 0.76, 1.0])
TAU = math.tau
FRAMES = [1, 13, 31, 54, 77, 101]


def unit(p):
    return p / max(np.linalg.norm(p), 1.0e-12)


def smooth(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def trend(t, knots):
    return float(np.interp(t, PHASES, knots))


def contour(u, controls):
    i = min(len(controls) - 2, max(0, np.searchsorted(controls[:, 0], u) - 1))
    a, first = controls[i]
    b, last = controls[i + 1]
    return first + (last - first) * smooth(a, b, u)


@dataclass
class Curtain:
    # Angle around the contact footprint, sculpted crest heights, and real tears in UV.
    angle: tuple
    offset: tuple
    height: float
    knots: list
    holes: tuple
    columns: int
    seed: float


CURTAINS = [
    Curtain(
        (-2.21, 1.96),
        (0.0, 0.06),
        1.0,
        [
            (0, 0.03),
            (0.07, 0.36),
            (0.15, 1.06),
            (0.20, 0.61),
            (0.25, 0.90),
            (0.31, 0.74),
            (0.39, 1.17),
            (0.44, 0.78),
            (0.52, 1.06),
            (0.58, 0.83),
            (0.655, 1.29),
            (0.69, 0.76),
            (0.77, 0.97),
            (0.83, 0.41),
            (0.88, 0.66),
            (0.95, 0.34),
            (1, 0.04),
        ],
        (
            (0.19, 0.685, 0.050, 0.117, -0.19),
            (0.408, 0.775, 0.038, 0.106, 0.15),
            (0.592, 0.654, 0.065, 0.118, -0.11),
            (0.793, 0.761, 0.043, 0.145, 0.17),
        ),
        35,
        0.83,
    ),
    Curtain(
        (1.17, 3.22),
        (0.17, -0.12),
        0.78,
        [
            (0, 0.02),
            (0.13, 0.53),
            (0.24, 1.16),
            (0.31, 0.68),
            (0.43, 0.77),
            (0.58, 1.25),
            (0.66, 0.64),
            (0.74, 0.92),
            (0.88, 0.47),
            (1, 0.025),
        ],
        ((0.46, 0.75, 0.077, 0.142, 0.25), (0.72, 0.57, 0.050, 0.13, -0.22)),
        20,
        2.13,
    ),
    Curtain(
        (-3.12, -1.62),
        (-0.18, -0.27),
        0.61,
        [
            (0, 0.015),
            (0.15, 0.49),
            (0.37, 1.04),
            (0.48, 0.62),
            (0.63, 1.27),
            (0.76, 0.84),
            (0.88, 0.47),
            (1, 0.015),
        ],
        ((0.43, 0.73, 0.075, 0.126, -0.14),),
        14,
        4.52,
    ),
]
for c in CURTAINS:
    c.knots = np.array(c.knots)


def relative_to_hole(u, v, hole):
    a, b, rx, ry, tilt = hole
    # A tilted slit has a rounded, asymmetric rim as its opposing sides stretch.
    y = (v - b) / ry
    return (u - a - (v - b) * tilt) / rx, y


def moving_uv(u, v, curtain, time):
    uu, vv = u, v
    # The opening starts almost pinched shut and widens as the crown thins.
    opened = trend(time, (0.14, 0.30, 0.83, 1.10, 1.30, 1.36))
    for hole in curtain.holes:
        x, y = relative_to_hole(u, v, hole)
        r = math.hypot(x, y)
        influence = 1 - smooth(0.92, 1.72, r)
        uu += (u - hole[0]) * (opened - 1) * influence
        vv += (v - hole[1]) * (opened - 1) * influence
    return uu, vv


def surface(c, u, v, time, mode):
    u, v = moving_uv(u, v, c, time)
    seed = c.seed
    angle = c.angle[0] + (c.angle[1] - c.angle[0]) * u
    side = math.sin(angle)
    fore = math.cos(angle)
    # Portions under the far wing rise later. Contact and settling stay synchronous.
    local = np.clip(
        time - 0.054 * math.sin(math.pi * time) * math.sin(angle * 1.23 + seed), 0.0, 1.0
    )
    lobe = contour(u, c.knots)
    if mode == "plunge":
        spread = trend(local, (0.18, 0.53, 1.13, 1.59, 1.93, 2.30))
        lift = trend(local, (0.022, 0.90, 1.78, 1.34, 0.43, 0.002))
        curl = trend(local, (0.0, 0.14, 0.40, 0.30, 0.14, 0.0))
        push = trend(local, (0.0, 0.10, 0.32, 0.48, 0.57, 0.63))
        heading = angle + 0.04 * math.sin(angle * 2 + local * 2.0)
        anisotropy = 1.14 + 0.26 * max(0.0, fore)
        strength = (0.70 + 0.30 * max(0.0, fore)) * c.height
    else:
        # The rising body draws two high side veils upward. The wake stretches aft
        # while the front remains open; its rolled shoulders peel over more slowly.
        spread = trend(local, (0.21, 0.48, 0.81, 1.28, 1.71, 2.15))
        lift = trend(local, (0.027, 0.77, 1.80, 1.75, 0.67, 0.002))
        curl = trend(local, (0.0, -0.03, -0.16, 0.25, 0.22, 0.0))
        push = trend(local, (0.0, -0.04, -0.19, -0.42, -0.59, -0.70))
        heading = angle + math.pi + 0.12 * math.sin(angle - 0.2)
        anisotropy = 1.11 + 0.44 * abs(fore)
        strength = (0.75 + 0.48 * abs(side)) * c.height
    active = math.sin(math.pi * time) ** 0.66
    # Radial ribs carry liquid toward the beaded edge and sustain the thin
    # veil between them. A phase-shifted ripple destabilizes the top first.
    wrinkle = 0.079 * math.sin(8.4 * angle + v * 3.8 + seed) + 0.045 * math.sin(
        15.1 * angle - v * 2 + seed * 2
    )
    folded = lift * wrinkle * (0.2 + 0.8 * v) * math.sin(math.pi * 0.83 * v)
    arch = curl * math.sin(math.pi * 0.91 * v) * (1.0 + 0.22 * math.sin(angle * 5.3 + seed))
    flare = trend(local, (0.042, 0.22, 0.49, 0.64, 0.55, 0.32))
    overhang = flare * (v**1.73) * (0.40 + 0.60 * min(1.0, lobe)) + arch
    if mode == "breach":
        overhang -= active * 0.31 * (v**1.2) * (0.35 + 0.65 * abs(side))
    r = spread + overhang + folded
    heading += active * (
        0.075 * math.sin(4.5 * angle + seed) * v + 0.065 * v * v * (1 if side > 0 else -1)
    )
    x = (r * math.sin(heading) + c.offset[0] * spread) * (0.96 + 0.062 * math.sin(seed + angle * 3))
    z = r * math.cos(heading) * anisotropy + push + c.offset[1] * spread
    if mode == "plunge":
        z += active * (0.32 + 0.34 * max(0.0, fore)) * v
    else:
        z += lift * 0.37 * v * v
    foot = -0.060 + 0.015 * math.cos(angle * 4.0 + seed)
    span = (v**0.86) * (1 + 0.070 * math.sin(math.pi * (v + 0.05)))
    top_fold = (0.04 if mode == "plunge" else 0.09) * smooth(0.74, 1, v) * active
    y = foot + (lift * strength * lobe) * span - top_fold
    if time == 1:
        y = foot - 0.012 * v
    return np.array([x, y, z])


def outline(hole, n):
    a, b, rx, ry, tilt = hole
    out = []
    for j in range(n):
        phi = TAU * j / n
        wave = 1.0 + 0.080 * math.cos(3 * phi + 4 * a) + 0.032 * math.sin(5 * phi)
        v = b + ry * math.sin(phi) * wave
        u = a + rx * math.cos(phi) * wave + (v - b) * tilt
        out.append((u, v))
    return out


def triangulate(c):
    # Constrain each perimeter. The resulting holes have smooth authored edges
    # across all poses; no shader cutout or flickering topology is required.
    cols = np.unique(np.round(np.r_[np.linspace(0, 1, c.columns), c.knots[:, 0]], 5))
    inputs = []
    edges = []

    def loop(points):
        start = len(inputs)
        n = len(points)
        inputs.extend(tuple(v) for v in points)
        edges.extend((start + i, start + (i + 1) % n) for i in range(n))

    boundary = (
        [(u, 0.0) for u in cols]
        + [(1.0, v) for v in (0.29, 0.62)]
        + [(u, 1.0) for u in cols[::-1]]
        + [(0.0, v) for v in (0.62, 0.29)]
    )
    loop(boundary)
    for hole in c.holes:
        loop(outline(hole, 10))
    for j, v in enumerate((0.16, 0.36, 0.55, 0.74, 0.88)):
        for k in range(1, c.columns - 1):
            u = (k + 0.22 * math.sin(j * 4 + k * 1.9 + c.seed)) / (c.columns - 1)
            vj = v + 0.020 * math.cos(k * 1.77 + j + c.seed)
            if all(math.hypot(*relative_to_hole(u, vj, h)) > 1.24 for h in c.holes):
                inputs.append((u, vj))
    verts, _, tri, *_ = delaunay_2d_cdt([Vector(p) for p in inputs], edges, [], 0, 1.0e-7)
    uv = np.array(verts)
    faces = []
    for f in tri:
        p = uv[np.asarray(f)].mean(axis=0)
        if any(math.hypot(*relative_to_hole(*p, h)) < 1.00 for h in c.holes):
            continue
        faces.append(tuple(f))
    return uv, faces


class Mesh:
    def __init__(self):
        self.points = []
        self.paint = []
        self.faces = []

    def vert(self, record, paint):
        self.points.append(record)
        self.paint.append(paint)
        return len(self.points) - 1

    def strip(self, rows, closed=False):
        for a, b in pairwise(rows):
            for j in range(len(a) if closed else len(a) - 1):
                k = (j + 1) % len(a)
                self.faces.extend(((a[j], a[k], b[k]), (a[j], b[k], b[j])))


def make_mesh():
    m = Mesh()
    for patch, c in enumerate(CURTAINS):
        uv, faces = triangulate(c)
        start = len(m.points)
        for u, v in uv:
            streak = 0.5 + 0.5 * math.sin(
                u * 41 + c.seed + 2.4 * math.sin(u * 17 + c.seed) + 1.2 * v
            )
            m.vert(
                ("film", patch, u, v), [v, streak, 0.14 + 0.42 * (1 - v) ** 2 + 0.19 * streak**4, 0]
            )
        m.faces.extend(tuple(i + start for i in f) for f in faces)
        # The rolled meniscus is discontinuous. Its heaviest pearls collect at
        # the bases of jets and its diameter vanishes at each broken end.
        for left, right in ((0.035, 0.446), (0.486, 0.782), (0.811, 0.968)):
            count = max(4, round((right - left) * c.columns * 1.08))
            rows = []
            for k, u in enumerate(np.linspace(left, right, count)):
                taper = 0.16 + 0.84 * math.sin(math.pi * k / (count - 1)) ** 0.48
                row = []
                for n in range(4):
                    row.append(
                        m.vert(
                            ("rim", patch, u, n * TAU / 4, taper),
                            [1.0, 0.5 + 0.5 * math.sin(u * 37 + c.seed), 0.69 + 0.25 * taper, 1],
                        )
                    )
                rows.append(row)
            m.strip(rows, True)
    # Fine jets and weighted droplets belong to these very pieces of membrane.
    # Choose lobe positions, not an even ring of free beads.
    rng = np.random.default_rng(4193)
    droplets = []
    for patch, c, sites in (
        (0, CURTAINS[0], (0.15, 0.39, 0.52, 0.655, 0.765, 0.88)),
        (1, CURTAINS[1], (0.25, 0.58, 0.755)),
        (2, CURTAINS[2], (0.36, 0.64)),
    ):
        for it, u in enumerate(sites):
            tilt = rng.uniform(-0.22, 0.22)
            if (it + patch) % 3 != 2:
                rows = []
                for v in (0.0, 0.49, 0.86, 1.0):
                    row = [
                        m.vert(
                            ("jet", patch, u, v, n * TAU / 3, tilt),
                            [1.0, u, 0.56 + 0.30 * (1 - v), 1],
                        )
                        for n in range(3)
                    ]
                    rows.append(row)
                m.strip(rows, True)
            for j in range(2 if (it + patch) % 2 == 0 else 1):
                droplets.append(
                    (
                        patch,
                        u + rng.uniform(-0.017, 0.017),
                        rng.uniform(0.18, 0.46),
                        rng.uniform(0.79, 1.0),
                        rng.uniform(0.029, 0.063) * (1 - 0.22 * j),
                        rng.uniform(0.21, 0.76),
                        rng.uniform(0.33, 1.01),
                        rng.uniform(-0.39, 0.39),
                    )
                )
    for no, drop in enumerate(droplets):
        paint = [1.0, (no * 0.618) % 1, 0.92, 2]
        bottom = m.vert(("drop", drop, -1.0, 0.0, 0.0), paint)
        top = m.vert(("drop", drop, 1.0, 0.0, 0.0), paint)
        rings = [
            [m.vert(("drop", drop, h, 0.94, TAU * n / 5), paint) for n in range(5)]
            for h in (-0.4, 0.4)
        ]
        m.strip(rings, True)
        for j in range(5):
            k = (j + 1) % 5
            m.faces.extend(((bottom, rings[0][k], rings[0][j]), (rings[1][j], rings[1][k], top)))
    return m


def crest_frame(c, u, t, mode):
    point = surface(c, u, 1.0, t, mode)
    tangent = unit(
        surface(c, min(1, u + 0.003), 1.0, t, mode) - surface(c, max(0, u - 0.003), 1.0, t, mode)
    )
    edge = unit(point - surface(c, u, 0.975, t, mode))
    n = unit(np.cross(tangent, edge))
    across = unit(np.cross(n, tangent))
    return point, tangent, n, across


def droplet(drop, h, rad, phi, t, mode):
    patch, u, release, landing, radius, loft, throw, skew = drop
    c = CURTAINS[patch]
    origin = surface(c, u, 1.0, min(t, release), mode)
    horiz = unit(np.array([origin[0], 0.0, origin[2] - 0.10]))
    lateral = unit(np.cross([0.0, 1.0, 0.0], horiz))
    if t <= release:
        born = smooth(0.04, release, t)
        center = origin + np.array([0.0, 0.05 * born, 0.0])
        travel = unit(0.4 * horiz + np.array([0.0, 1.0, 0.0]))
        size = radius * (0.11 + 0.72 * born)
        stretch = 1.07 + 0.94 * born
    else:
        q = max(0.0, min(1.0, (t - release) / (landing - release)))
        # A ballistic arc rejoins the surface at the individual drop's landing
        # time. The bead lengthens along the instantaneous velocity as it falls.
        path = (
            horiz * throw
            + lateral * skew
            + np.array([0.0, 0.0, 0.48 if mode == "plunge" else 0.17])
        )
        center = origin + path * q
        center[1] = (1 - q) * origin[1] - 0.10 * q + 4 * loft * q * (1 - q)
        travel = unit(path + np.array([0.0, -origin[1] - 0.1 + 4 * loft * (1 - 2 * q), 0.0]))
        size = radius * (0.83 + 0.17 * math.sin(q * math.pi)) * (1.0 - 0.96 * smooth(0.92, 1.0, q))
        stretch = 1.16 + 0.67 * abs(1 - 2 * q)
    perpendicular = unit(np.cross(travel, lateral))
    return center + size * (
        h * stretch * travel + rad * (math.cos(phi) * lateral + math.sin(phi) * perpendicular)
    )


def evaluate(records, t, mode):
    # These caches are shared by neighbouring lip/jet vertices within a key.
    rim_frames = {}

    def rim(c, u):
        key = (c.seed, u)
        if key not in rim_frames:
            rim_frames[key] = crest_frame(c, u, t, mode)
        return rim_frames[key]

    points = []
    water = math.sin(math.pi * t) ** 0.68
    for kind, *fields in records:
        if kind == "film":
            patch, u, v = fields
            p = surface(CURTAINS[patch], u, v, t, mode)
        elif kind == "rim":
            patch, u, phi, taper = fields
            c = CURTAINS[patch]
            at, _, n, across = rim(c, u)
            size = (0.010 + 0.033 * water) * (0.69 + 0.31 * math.sin(7.1 * u + c.seed) ** 2) * taper
            p = at + size * (math.cos(phi) * n - 0.86 * math.sin(phi) * across)
        elif kind == "jet":
            patch, u, v, phi, tilt = fields
            c = CURTAINS[patch]
            at, tangent, n, _ = rim(c, u)
            height = water * (0.23 + 0.30 * math.sin(5 * u + c.seed) ** 2)
            hvec = unit(np.array([at[0], 0.0, at[2]]))
            tip = (
                hvec * (0.26 + 0.14 * math.sin(t * math.pi))
                + tangent * tilt
                + np.array([0.0, 0.53 - 0.64 * t, 0.0])
            )
            direction = unit(tip)
            a = unit(np.cross(direction, hvec))
            b = unit(np.cross(direction, a))
            root = (0.009 + 0.034 * water) * (1 - v * 0.87)
            p = at + height * (tip * v + np.array([0.0, 0.26 * math.sin(math.pi * v), 0.0]))
            p += root * (math.cos(phi) * a + math.sin(phi) * b)
        else:
            p = droplet(*fields, t, mode)
        points.append(p)
    return np.array(points, dtype=np.float32)


def vertex_normals(position, faces):
    a, b, c = position[faces[:, 0]], position[faces[:, 1]], position[faces[:, 2]]
    triangle = np.cross(b - a, c - a)
    n = np.zeros_like(position)
    for j in range(3):
        np.add.at(n, faces[:, j], triangle)
    length = np.linalg.norm(n, axis=1)
    n[length < 1.0e-10] = [0, 1, 0]
    return n / np.maximum(1.0e-10, np.linalg.norm(n, axis=1))[:, None]


def write_asset(mesh, frames):
    tri = np.asarray(mesh.faces, dtype="<u2")
    count = len(mesh.points)
    assert count < 65536 and tri.min() == 0 and tri.max() == count - 1
    payload = bytearray(b"SPRY" + struct.pack("<IIII", 1, count, tri.size, len(PHASES)))
    payload.extend(PHASES.astype("<f4").tobytes())
    prop = np.asarray(mesh.paint)
    payload.extend(np.rint(prop * np.array([255, 255, 255, 1])).astype(np.uint8).tobytes())
    payload.extend(tri.tobytes())
    for mode in ("plunge", "breach"):
        for p in frames[mode]:
            assert np.isfinite(p).all() and np.max(np.abs(p)) < 7.99
            n = vertex_normals(p, tri)
            octa = n / np.sum(np.abs(n), axis=1)[:, None]
            xy = octa[:, :2].copy()
            lower = octa[:, 2] < 0
            xy[lower] = (1.0 - np.abs(xy[lower, ::-1])) * np.where(xy[lower] < 0.0, -1.0, 1.0)
            block = np.empty((count, 8), np.uint8)
            block[:, :6] = np.rint(p * 4096).astype("<i2").view(np.uint8).reshape(-1, 6)
            block[:, 6:] = np.rint(xy * 127).astype(np.int8).view(np.uint8)
            payload.extend(block.tobytes())
    options.asset.write_bytes(payload)
    print(f"{count} vertices, {len(tri)} triangles, {len(payload)} bytes", flush=True)


def native(p):
    return np.column_stack((p[:, 0], -p[:, 2], p[:, 1]))


def water(name, role):
    mat = bpy.data.materials.new(name)
    if bpy.app.version < (5, 0, 0):
        mat.use_nodes = True
    shader = mat.node_tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value = (
        (0.957, 0.991, 0.993, 1),
        (0.76, 0.95, 0.96, 1),
        (0.85, 0.97, 0.98, 1),
    )[role]
    shader.inputs["IOR"].default_value = 1.333
    shader.inputs["Transmission Weight"].default_value = 1.0
    shader.inputs["Roughness"].default_value = (0.047, 0.067, 0.045)[role]
    if role == 0:
        nodes = mat.node_tree.nodes
        link = mat.node_tree.links.new
        ripples = nodes.new("ShaderNodeTexNoise")
        ripples.label = "Fine capillary wrinkles"
        ripples.inputs["Scale"].default_value = 11.0
        ripples.inputs["Detail"].default_value = 1.0
        coord = nodes.new("ShaderNodeTexCoord")
        link(coord.outputs["Generated"], ripples.inputs["Vector"])
        bump = nodes.new("ShaderNodeBump")
        bump.inputs["Distance"].default_value = 0.012
        bump.inputs["Strength"].default_value = 0.19
        link(ripples.outputs["Fac"], bump.inputs["Height"])
        link(bump.outputs[0], shader.inputs["Normal"])
        # Through a nearly parallel thin film most background rays continue on
        # their original course. Preserve stronger refraction in the ribs and
        # allow sunlight through without a costly refractive-caustics solve.
        thickness = nodes.new("ShaderNodeAttribute")
        thickness.attribute_name = "Optical thickness"
        thin = nodes.new("ShaderNodeMapRange")
        thin.inputs["From Min"].default_value = 0.14
        thin.inputs["From Max"].default_value = 0.75
        thin.inputs["To Min"].default_value = 0.47
        thin.inputs["To Max"].default_value = 0.14
        link(thickness.outputs["Fac"], thin.inputs["Value"])
        rays = nodes.new("ShaderNodeLightPath")
        passthrough = nodes.new("ShaderNodeMath")
        passthrough.operation = "MAXIMUM"
        link(rays.outputs["Is Shadow Ray"], passthrough.inputs[0])
        link(thin.outputs[0], passthrough.inputs[1])
        clear = nodes.new("ShaderNodeBsdfTransparent")
        film = nodes.new("ShaderNodeMixShader")
        link(passthrough.outputs[0], film.inputs[0])
        link(shader.outputs[0], film.inputs[1])
        link(clear.outputs[0], film.inputs[2])
        link(film.outputs[0], nodes["Material Output"].inputs["Surface"])
    return mat


def make_native(scene, mode, mesh, frames, materials):
    props = np.asarray(mesh.paint)
    tri = np.asarray(mesh.faces)
    frames3d = [native(p) for p in frames]
    for role, label in enumerate(
        ("Perforated water veils", "Rolled lips and jets", "Spray droplets")
    ):
        ids = np.flatnonzero(props[:, 3] == role)
        remap = np.full(len(props), -1, int)
        remap[ids] = np.arange(len(ids))
        faces = remap[tri[props[tri[:, 0], 3] == role]]
        m = bpy.data.meshes.new(f"{mode.title()} · {label}")
        m.from_pydata(frames3d[0][ids].tolist(), [], faces.tolist())
        m.update()
        m.polygons.foreach_set("use_smooth", np.ones(len(faces), bool))
        m.materials.append(materials[role])
        for k, name in enumerate(("Film height", "Flow variation", "Optical thickness")):
            m.attributes.new(name, "FLOAT", "POINT").data.foreach_set(
                "value", props[ids, k].astype(np.float32)
            )
        obj = bpy.data.objects.new(m.name, m)
        scene.collection.objects.link(obj)
        obj.shape_key_add(name="Contact · 0%")
        for j in range(1, len(FRAMES)):
            key = obj.shape_key_add(
                name=f"{int(PHASES[j] * 100)}% · "
                + ("Lift", "Inflate", "Furl", "Separate", "Settle")[j - 1]
            )
            key.data.foreach_set("co", np.ascontiguousarray(frames3d[j][ids], np.float32).ravel())
            for f, value in [(FRAMES[j - 1], 0.0), (FRAMES[j], 1.0)] + (
                [] if j == len(FRAMES) - 1 else [(FRAMES[j + 1], 0.0)]
            ):
                key.value = value
                key.keyframe_insert("value", frame=f)
        action = obj.data.shape_keys.animation_data.action
        action.name = f"{mode.title()} · {label} · crossing"
        for bag in action.layers[0].strips[0].channelbags:
            for curve in bag.fcurves:
                for keyframe in curve.keyframe_points:
                    keyframe.interpolation = "LINEAR"
        if role == 0:
            shell = obj.modifiers.new("Optical path through the thin sheet", "SOLIDIFY")
            shell.thickness = 0.010
            shell.offset = 0.0
        obj["Contact origin"] = "The water surface at (0,0,0); travel follows Blender -Y"
        obj["Interpolation"] = "Six authored shapes, linear interpolation as in the runtime mesh"


def setup_studio():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete()
    plunge = bpy.context.scene
    plunge.name = "Plunge"
    breach = bpy.data.scenes.new("Breach")
    stage = bpy.data.collections.new("Open-water lighting")
    for scene in (plunge, breach):
        scene.collection.children.link(stage)

    def place(data, loc, at):
        o = bpy.data.objects.new(data.name, data)
        stage.objects.link(o)
        o.location = loc
        o.rotation_euler = (Vector(at) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        return o

    # Only the wave surface enters the open-water renders. It is an independent
    # studio collection and is never included in the game mesh.
    base = bpy.data.meshes.new("Open water")
    base.from_pydata(
        [(-120, -120, 0), (120, -120, 0), (120, 120, 0), (-120, 120, 0)], [], [(0, 1, 2, 3)]
    )
    sea = bpy.data.objects.new("Sea surface", base)
    stage.objects.link(sea)
    sea_mat = bpy.data.materials.new("Sea surface · reflected sky")
    if bpy.app.version < (5, 0, 0):
        sea_mat.use_nodes = True
    nodes = sea_mat.node_tree.nodes
    link = sea_mat.node_tree.links.new
    bs = nodes["Principled BSDF"]
    bs.inputs["Base Color"].default_value = (0.021, 0.102, 0.144, 1)
    bs.inputs["Metallic"].default_value = 0.04
    bs.inputs["Roughness"].default_value = 0.32
    bs.inputs["Coat Weight"].default_value = 0.19
    bs.inputs["Coat Roughness"].default_value = 0.22
    tex = nodes.new("ShaderNodeTexNoise")
    tex.inputs["Scale"].default_value = 2.3
    tex.inputs["Detail"].default_value = 3.0
    coord = nodes.new("ShaderNodeNewGeometry")
    wave_direction = nodes.new("ShaderNodeVectorMath")
    wave_direction.operation = "MULTIPLY"
    wave_direction.inputs[1].default_value = (0.54, 1.81, 1.0)
    link(coord.outputs["Position"], wave_direction.inputs[0])
    link(wave_direction.outputs[0], tex.inputs["Vector"])
    bump = nodes.new("ShaderNodeBump")
    bump.inputs["Distance"].default_value = 0.080
    bump.inputs["Strength"].default_value = 0.27
    link(tex.outputs["Fac"], bump.inputs["Height"])
    link(bump.outputs["Normal"], bs.inputs["Normal"])
    tint = nodes.new("ShaderNodeValToRGB")
    tint.color_ramp.elements[0].color = (0.012, 0.045, 0.072, 1)
    tint.color_ramp.elements[0].position = 0.14
    tint.color_ramp.elements[1].color = (0.050, 0.175, 0.166, 1)
    tint.color_ramp.elements[1].position = 0.85
    link(tex.outputs["Fac"], tint.inputs[0])
    link(tint.outputs[0], bs.inputs["Base Color"])
    base.materials.append(sea_mat)
    world = bpy.data.worlds.new("Coastal sky")
    if bpy.app.version < (5, 0, 0):
        world.use_nodes = True
    nodes = world.node_tree.nodes
    link = world.node_tree.links.new
    sky = nodes.new("ShaderNodeTexSky")
    # Native daylight gives the rolled crests bright, moving reflected contours.
    if hasattr(sky, "sun_elevation"):
        sky.sun_elevation = math.radians(27)
    if hasattr(sky, "sun_rotation"):
        sky.sun_rotation = math.radians(54)
    bg = nodes["Background"]
    bg.inputs["Strength"].default_value = 0.092
    link(sky.outputs["Color"], bg.inputs["Color"])

    def panel(name, loc, at, width, height, watts, color):
        light = bpy.data.lights.new(name, "AREA")
        light.shape = "RECTANGLE"
        light.size = width
        light.size_y = height
        light.energy = watts
        light.color = color
        return place(light, loc, at)

    panel("Broad sky reflection", (-5.5, 4.0, 8.0), (0, 0, 0.6), 8, 4.1, 110, (0.74, 0.87, 1.0))
    panel("Sunlit horizon", (2.3, -6.0, 4.1), (0, 0, 0.9), 7.4, 1.0, 120, (1.0, 0.83, 0.65))
    panel("Soft scatter", (-2.6, -2.5, 2.8), (0, 0, 0.7), 4.7, 3.0, 25, (0.46, 0.76, 0.90))
    camera = bpy.data.cameras.new("Three-quarter crossing")
    camera.lens = 48
    portrait = place(camera, (-6.9, 7.1, 3.73), (0, -0.18, 0.68))
    high = bpy.data.cameras.new("Plan of the torn sheet")
    high.lens = 45
    place(high, (-2.4, 4.4, 8.8), (0, 0, 0.1))
    for scene in (plunge, breach):
        scene.camera = portrait
        scene.world = world
        scene.frame_start = 1
        scene.frame_end = FRAMES[-1]
        scene.render.fps = 100
        scene.render.engine = "CYCLES"
        scene.cycles.samples = 28
        scene.cycles.use_denoising = True
        scene.render.resolution_x = 880
        scene.render.resolution_y = 510
        scene.render.resolution_percentage = 100
        scene.render.image_settings.file_format = "PNG"
    return plunge, breach


def build():
    model = make_mesh()
    by_mode = {
        mode: [evaluate(model.points, t, mode) for t in PHASES] for mode in ("plunge", "breach")
    }
    write_asset(model, by_mode)
    if not options.blend and not options.proof:
        return
    scenes = setup_studio()
    materials = [
        water(label, index)
        for index, label in enumerate(("Water · thin film", "Water · edge", "Water · droplets"))
    ]
    for scene in scenes:
        bpy.context.window.scene = scene
        mode = scene.name.lower()
        make_native(scene, mode, model, by_mode[mode], materials)
        scene.frame_set(FRAMES[2])
    bpy.context.window.scene = scenes[0]
    bpy.context.preferences.filepaths.save_version = 0
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == "VIEW_3D":
                view = area.spaces.active
                view.overlay.show_overlays = False
                view.region_3d.view_distance = 8.6
                view.region_3d.view_location = (0.0, 0.0, 0.9)
                view.region_3d.view_rotation = scenes[0].camera.rotation_euler.to_quaternion()
    if options.blend:
        options.blend.parent.mkdir(parents=True, exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=str(options.blend.resolve()), compress=True)
    if options.proof:
        options.proof.mkdir(parents=True, exist_ok=True)
        for scene in scenes:
            bpy.context.window.scene = scene
            for frame in FRAMES[1:-1]:
                scene.frame_set(frame)
                scene.render.filepath = str(
                    (options.proof / f"{scene.name.lower()}-{frame:02d}.png").resolve()
                )
                bpy.ops.render.render(write_still=True, scene=scene.name)


if __name__ == "__main__":
    build()
