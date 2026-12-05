"""Sculpt a giant oarfish and pack the mesh for the game's instanced shoal pass.

blender -b --factory-startup --python-exit-code 1 --python tools/blender/oarfish.py
Append -- --blend '/path/to/Silver Oar.blend' to keep the editable sculpture.
Game space points along +Z with +Y up. The native scene uses Blender's Z up.
"""

import argparse
import base64
import sys
from itertools import pairwise
from math import cos, exp, pi, sin, tau
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

root = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser()
parser.add_argument("--out", type=Path, default=root / "assets" / "oarfish.js")
parser.add_argument("--blend", type=Path)
args = parser.parse_args(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])


def clamp(x):
    return max(0.0, min(1.0, x))


def smooth(a, b, x):
    t = clamp((x - a) / (b - a))
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    return tuple(i * (1 - t) + j * t for i, j in zip(a, b))


def bell(x):
    return exp(-x * x)


def path(points, t):
    """Cardinal spline through the sculpted landmarks."""
    j = min(len(points) - 2, max(0, int(t * (len(points) - 1))))
    f = t * (len(points) - 1) - j
    a, b = points[j], points[j + 1]
    prev, after = points[max(0, j - 1)], points[min(len(points) - 1, j + 2)]
    return tuple(
        x * (1 - f * f * (3 - 2 * f))
        + y * f * f * (3 - 2 * f)
        + (y - p) * 0.5 * f * (1 - f) ** 2
        + (x - n) * 0.5 * f * f * (1 - f)
        for x, y, p, n in zip(a, b, prev, after)
    )


# Longitudinal silhouette, half-width, back and belly. The steep forehead ends
# in a small, nearly vertical, protrusible mouth. A plate of bone covers each gill.
stations = np.array(
    [
        (-5.60, 0.007, 0.008, -0.01),
        (-5.40, 0.028, 0.048, -0.044),
        (-4.92, 0.046, 0.111, -0.071),
        (-4.15, 0.067, 0.185, -0.114),
        (-3.20, 0.092, 0.284, -0.181),
        (-2.05, 0.13, 0.397, -0.277),
        (-0.9, 0.165, 0.495, -0.365),
        (0.14, 0.202, 0.56, -0.445),
        (1.15, 0.234, 0.613, -0.49),
        (1.92, 0.25, 0.632, -0.495),
        (2.33, 0.249, 0.596, -0.479),
        (2.60, 0.212, 0.531, -0.448),
        (2.78, 0.181, 0.419, -0.406),
        (2.90, 0.147, 0.262, -0.333),
        (3.04, 0.104, 0.151, -0.206),
        (3.117, 0.071, 0.109, -0.123),
        (3.15, 0.025, 0.075, -0.049),
        (3.157, 0.006, 0.033, -0.016),
    ]
)


def section(z):
    i = min(len(stations) - 2, max(0, np.searchsorted(stations[:, 0], z) - 1))
    a, b = stations[i], stations[i + 1]
    prev, end = stations[max(i - 1, 0)], stations[min(i + 2, len(stations) - 1)]
    w = b[0] - a[0]
    f = clamp((z - a[0]) / w)
    p = a[1:] * (1 - f * f * (3 - 2 * f)) + b[1:] * f * f * (3 - 2 * f)
    p += (b[1:] - prev[1:]) * w / (b[0] - prev[0]) * f * (1 - f) ** 2
    p += (a[1:] - end[1:]) * w / (end[0] - a[0]) * f * f * (1 - f)
    return p


def operculum(v):
    return 1.96 + 0.42 * (v + 0.08) ** 2 + 0.022 * v


def gill_span(v):
    return smooth(-0.91, -0.40, v) * (1 - smooth(0.31, 0.85, v))


def surface(z, y):
    w, top, bot = section(z)
    h = top - bot
    v = max(-1, min(1, (2 * y - top - bot) / h))
    # Branchial swelling and lateral myotomes catch a long, travelling highlight.
    plate = 0.074 * bell((z - 2.05) / 0.36) * bell((v + 0.1) / 0.77)
    seam = z - operculum(v)
    plate += gill_span(v) * (0.035 * bell((seam - 0.034) / 0.066) - 0.017 * bell((seam + 0.012) / 0.029))
    brow = 0.034 * bell((z - 2.63) / 0.24) * bell((v - 0.59) / 0.21)
    flank = (0.017 * bell((v + 0.31) / 0.15) + 0.013 * bell((v - 0.23) / 0.2)) * smooth(-5.4, -2, z)
    return (w + plate + brow + flank) * max(0, 1 - v * v) ** 0.47


def skin(z, v, s):
    cold = (0.135, 0.251, 0.335)
    pearl = (0.73, 0.825, 0.795)
    belly = (0.71, 0.65, 0.675)
    col = mix(pearl, cold, 0.87 * smooth(0.18, 0.98, v))
    col = mix(col, belly, smooth(-0.08, -0.94, v) * 0.53)
    col = mix(col, (0.55, 0.65, 0.74), 0.40 * bell((v + 0.02) / 0.16))
    # Broken diagonal ink markings on the silver, with quieter jaws and belly.
    h = z * 0.98 + 0.35 * v + 0.073 * sin(3.1 * z + s + v * 2) + 0.13 * sin(z * 2.25 + s * 0.4)
    bars = max(0, cos(tau * h)) ** 5
    ink = bars * (0.21 + 0.70 * bell((v - 0.34 - 0.20 * sin(z * 3.7)) / 0.39))
    ink += 0.42 * max(0, cos(11.4 * z - 0.65 * s + 2.5 * v)) ** 8 * bell((v + 0.33 - 0.12 * sin(3 * z)) / 0.21)
    ink *= smooth(-5.45, -3.9, z) * (1 - smooth(1.58, 2.25, z))
    col = mix(col, (0.046, 0.075, 0.12), min(0.91, ink))
    # The gill cover takes on a smoky violet and gold cast below the skull.
    col = mix(col, (0.26, 0.305, 0.37), 0.58 * bell((z - 2.21) / 0.8) * smooth(0.24, 0.93, v))
    seam = z - operculum(v)
    col = mix(col, (0.41, 0.38, 0.395), gill_span(v) * 0.22 * bell((seam - 0.18) / 0.215))
    col = mix(col, (0.078, 0.13, 0.16), gill_span(v) * 0.73 * bell((seam + 0.010) / 0.030))
    col = mix(col, (0.83, 0.80, 0.66), gill_span(v) * 0.32 * bell((seam - 0.041) / 0.031))
    return col


bpy.ops.wm.read_factory_settings(use_empty=True)
parts = []


class Part:
    def __init__(self, name, family=0):
        self.name, self.family = name, family
        self.flip = False
        self.pos, self.faces, self.color, self.parameter = [], [], [], []
        parts.append(self)

    def point(self, p, color, parameter=0.29):
        self.pos.append(p)
        self.color.append(color)
        self.parameter.append(parameter)
        return len(self.pos) - 1

    def grid(self, rows, closed=False):
        for a, b in pairwise(rows):
            for i in range(len(a) if closed else len(a) - 1):
                j = (i + 1) % len(a)
                self.faces.append((a[i], a[j], b[j], b[i]))

    def object(self):
        mesh = bpy.data.meshes.new(self.name)
        faces = [tuple(reversed(f)) for f in self.faces] if self.flip else self.faces
        mesh.from_pydata([(x, -z, y) for x, y, z in self.pos], [], faces)
        mesh.update()
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.collection.objects.link(obj)
        mesh.materials.append(materials[self.family])
        attr = mesh.color_attributes.new(name="Pigment", type="FLOAT_COLOR", domain="POINT")
        attr.data.foreach_set("color", np.column_stack((self.color, np.ones(len(self.color)))).astype("f").ravel())
        attr = mesh.attributes.new("Roughness or fin travel", "FLOAT", "POINT")
        attr.data.foreach_set("value", self.parameter)
        if self.family == 0:
            uv = mesh.uv_layers.new(name="Flank pigment")
            texcoords = [
                ((self.pos[l.vertex_index][2] + 5.6) / 8.76, (self.pos[l.vertex_index][1] + 0.55) / 1.24)
                for l in mesh.loops
            ]
            uv.data.foreach_set("uv", np.asarray(texcoords, dtype="f").ravel())
        for f in mesh.polygons:
            f.use_smooth = True
        return obj


def make_skin():
    body = Part("01 | Guanine mantle • flanks, belly and skull")
    rows = []
    # Bend the loops through the opercular crease so its folded edge remains
    # part of the body under close inspection.
    samples = sorted(
        set(np.linspace(-5.60, 3.157, 83).round(4))
        | set(stations[:, 0])
        | {1.90, 1.929, 1.950, 1.970, 2.001, 2.039, 2.085, 2.14}
    )
    samples = [z for i, z in enumerate(samples) if not i or samples[i] - samples[i - 1] > 0.005]
    for station in samples:
        row = []
        for j in range(20):
            a = j * tau / 20
            v = sin(a)
            z = station + (operculum(v) - 1.96) * smooth(1.15, 1.84, station) * (1 - smooth(2.12, 2.96, station))
            _, top, bot = section(z)
            side = 1 if cos(a) >= 0 else -1
            y = (top + bot + (top - bot) * v) * 0.5
            x = side * surface(z, y)
            row.append(
                body.point((x, y, z), skin(z, v, side), 0.24 + 0.12 * (1 - v) / 2 + 0.04 * sin(z * 3.7) ** 2)
            )
        rows.append(row)
    body.grid(rows, closed=True)
    body.faces.extend((tuple(reversed(rows[0])), tuple(rows[-1])))


def bead(name, centre, radius, color, family=0, parameter=0.3, rings=8, sectors=16):
    p = Part(name, family)
    p.flip = True
    rows = []
    for j in range(1, rings):
        v = -pi / 2 + pi * j / rings
        row = []
        for k in range(sectors):
            a = tau * k / sectors
            unit = (cos(v) * cos(a), sin(v), cos(v) * sin(a))
            pos = tuple(c + r * i for c, r, i in zip(centre, radius, unit))
            row.append(p.point(pos, color(unit), parameter))
        rows.append(row)
    p.grid(rows, True)
    lo = p.point((centre[0], centre[1] - radius[1], centre[2]), color((0, -1, 0)), parameter)
    hi = p.point((centre[0], centre[1] + radius[1], centre[2]), color((0, 1, 0)), parameter)
    for k in range(sectors):
        j = (k + 1) % sectors
        p.faces.extend(((lo, rows[0][k], rows[0][j]), (hi, rows[-1][j], rows[-1][k])))
    return p


def strand(name, nodes, widths, color, family=0, segments=15, radius=0.65, travel=lambda t: t):
    """Tapered filaments or facial sutures; width is measured in the silhouette plane."""
    part = Part(name, family)
    rows = []
    for j in range(segments + 1):
        t = j / segments
        p = Vector(path(nodes, t))
        tangent = (
            Vector(path(nodes, min(1.0, t + 0.001))) - Vector(path(nodes, max(0.0, t - 0.001)))
        ).normalized()
        e = tangent.cross(Vector((1, 0, 0))).normalized()
        f = tangent.cross(e)
        r = max(0.0006, path([(w,) for w in widths], t)[0])
        row = []
        for k in range(5):
            a = k * tau / 5
            pos = p + e * (r * cos(a)) + f * (r * radius * sin(a))
            row.append(part.point(tuple(pos), color(t, cos(a)), min(0.99, travel(t))))
        rows.append(row)
    # The selected e,f,t frame has outward faces in ring order.
    part.grid(rows, True)
    part.faces.extend((tuple(reversed(rows[0])), tuple(rows[-1])))


def face(side):
    label = "L" if side > 0 else "R"
    ez, ey = 2.655, 0.17
    # A lenticular dark orbit with copper-green iris fibres and a shallow corneal dome.
    eye = Part("03 | " + label + " • iris, limbus and corneal dome", 3)
    eye.flip = side < 0
    rows = []
    for r in [0.004, 0.39, 0.56, 0.62, 0.68, 0.82, 0.90, 0.96, 1.04, 1.16, 1.25]:
        row = []
        for j in range(26):
            a = j * tau / 26
            y = ey + 0.112 * r * sin(a)
            z = ez + 0.130 * r * cos(a)
            # The top of the iris tucks under the brow. The eye blends back into the cheek.
            x = surface(z, y) + 0.002 + 0.047 * max(0, 1 - (r / 1.25) ** 2)
            ray = 0.5 + 0.5 * sin(9 * a + 2.6 * sin(a * 4.1) + r * 7)
            if r < 0.62:
                col = mix((0.003, 0.006, 0.010), (0.009, 0.021, 0.029), 0.3 + 0.3 * sin(a))
            elif r < 0.90:
                col = mix((0.20, 0.193, 0.116), (0.75, 0.55, 0.226), ray * 0.36 + 0.22 + 0.15 * cos(a))
            elif r < 0.95:
                col = (0.24, 0.25, 0.17)
            elif r < 1.05:
                col = (0.021, 0.033, 0.042)
            else:
                col = mix((0.38, 0.43, 0.41), (0.25, 0.38, 0.43), 0.5 + 0.5 * sin(a))
            row.append(eye.point((side * x, y, z), col, 0.10 if r < 0.96 else 0.31))
        rows.append(row)
    eye.grid(rows, True)
    for j, (oy, oz, rad) in enumerate([(0.037, 0.037, 0.017), (0.010, 0.059, 0.007)]):
        z = ez + oz
        y = ey + oy
        bead(
            "04 | " + label + " • corneal reflection " + str(j + 1),
            (side * (surface(z, y) + 0.051), y, z),
            (0.004, rad * 0.72, rad),
            lambda n: (0.79, 0.91, 0.89),
            3,
            0.09,
            5,
            9,
        )

    def trace(name, yz, widths, col, under=0.004):
        nodes = [(side * (surface(z, y) + under), y, z) for y, z in yz]
        strand(name, nodes, widths, lambda t, k: col(t, k), segments=13, radius=0.65, travel=lambda t: 0.31)

    trace(
        "05 | " + label + " • supraorbital ridge",
        [(0.234, 2.80), (0.280, 2.74), (0.301, 2.65), (0.282, 2.56), (0.226, 2.50)],
        [0.003, 0.012, 0.019, 0.015, 0.002],
        lambda t, k: mix((0.29, 0.37, 0.39), (0.60, 0.63, 0.52), 0.45 + 0.4 * k),
    )
    trace(
        "06 | " + label + " • preopercular arc",
        [(-0.32, 2.18), (-0.29, 2.31), (-0.24, 2.42), (-0.18, 2.46)],
        [0.002, 0.008, 0.008, 0.002],
        lambda t, k: mix((0.07, 0.13, 0.15), (0.53, 0.57, 0.45), max(0, k) * 0.8),
    )
    trace(
        "07 | " + label + " • oral fissure",
        [(-0.112, 2.83), (-0.112, 2.925), (-0.069, 3.025), (-0.014, 3.106), (0.025, 3.151)],
        [0.002, 0.012, 0.014, 0.011, 0.004],
        lambda t, k: (0.082, 0.071, 0.082),
        0.005,
    )
    trace(
        "08 | " + label + " • folded maxilla",
        [(-0.139, 2.862), (-0.146, 2.94), (-0.099, 3.027), (-0.038, 3.105), (0.006, 3.148)],
        [0.002, 0.013, 0.024, 0.015, 0.005],
        lambda t, k: mix((0.42, 0.35, 0.33), (0.82, 0.71, 0.66), 0.48 + 0.45 * k),
        0.008,
    )
    y, z = 0.19, 2.894
    bead(
        "09 | " + label + " • nostril",
        (side * (surface(z, y) + 0.002), y, z),
        (0.006, 0.014, 0.023),
        lambda n: (0.04, 0.072, 0.074),
        0,
        0.4,
        5,
        10,
    )


def fins():
    wine = (0.32, 0.014, 0.054)
    red = (0.86, 0.066, 0.105)
    coral = (1.0, 0.29, 0.173)
    # Four spanwise loops span the pleated membrane. The distal rays are free to
    # beat through the water; the membrane and individual veins share that phase.
    fin = Part("10 | Dorsal sail • pleated membrane and free rays", 1)
    rows = []
    for i in range(129):
        f = i / 128
        z = -5.52 + 7.02 * f
        top = section(z)[1]
        amp = (0.038 + 0.235 * f**0.67) * smooth(0, 0.085, f)
        ray = 0.5 + 0.5 * cos(tau * f * 64)
        height = amp * (0.85 + 0.15 * ray + 0.13 * sin(z * 3.1))
        row = []
        for t in [0, 0.22, 0.71, 1.0]:
            x = 0.006 + 0.032 * t * sin(z * 5.8)
            y = top - 0.018 + t * height
            zz = z - t * (0.064 + 0.105 * f)
            tint = mix(wine, red, 0.25 + 0.60 * ray)
            tint = mix(tint, coral, t * (0.18 + 0.38 * ray))
            row.append(fin.point((x, y, zz), tint, 0.06 + 0.92 * t))
        rows.append(row)
    fin.grid(rows)

    # The first crest's short basal web opens into seven long, leaf-tipped rays.
    # The second, smaller crest stands free, with separated short quills.
    for bank, count in enumerate([7, 5]):
        web = Part("11 | First crest • crimson web") if bank == 0 else None
        if web:
            web.family = 2
        webrows = []
        for i in range(count):
            f = i / (count - 1)
            z = (2.715 - 0.575 * f) if bank == 0 else (2.00 - 0.46 * f)
            base = section(z)[1] - 0.023
            height = (
                (0.75 + 0.44 * (1 - f) + 0.10 * sin(i * 2.21))
                if bank == 0
                else (0.42 + 0.42 * (1 - f) + 0.09 * sin(i * 2.53))
            )
            back = (
                (0.31 + 1.41 * f + 0.17 * sin(i * 2.43)) if bank == 0 else (0.73 + 0.92 * f + 0.14 * sin(i * 1.43))
            )
            sway = 0.14 * sin(i * 2.3) + (f - 0.5) * (0.31 if bank == 0 else 0.24)
            nodes = [
                (0, base, z),
                (0.018, base + height * 0.27, z - 0.03),
                (sway * 0.42, base + height * 0.68, z - 0.28 * back),
                (sway * 0.85, base + height * 0.97, z - 0.67 * back),
                (sway, base + height * (0.84 + 0.13 * sin(i * 1.7)), z - back),
            ]
            widths = [0.026, 0.021, 0.014, 0.012, 0.014, 0.042 if bank == 0 else 0.028, 0.003]
            strand(
                "12 | Crown " + str(bank + 1) + " • ray " + str(i + 1),
                nodes,
                widths,
                lambda t, k: mix(
                    mix(wine, red, 0.52 + 0.27 * k), coral, 0.48 * smooth(0.71, 0.94, t) + 0.18 * max(0, k)
                ),
                2,
                14,
                0.55,
            )
            if web:
                row = []
                for t in [0, 0.12, 0.26, 0.38 - 0.12 * f + 0.045 * sin(i * 1.77)]:
                    row.append(web.point(path(nodes, t), mix(wine, red, 0.24 + 0.49 * t), t))
                webrows.append(row)
        if web:
            web.grid(webrows)

    for s in [-1, 1]:
        label = "L" if s > 0 else "R"
        # A single long pelvic ray on each side ends in an actual oar-shaped tab.
        # Slight differences in curvature keep the paired rays readable in profile.
        points = [
            (0.145 * s, -0.32, 2.05),
            (0.27 * s, -0.64, 1.96),
            (0.47 * s, -1.11, 1.67),
            (0.70 * s, -1.47, 1.28 - 0.11 * s),
            (0.83 * s, -1.64, 0.89 - 0.19 * s),
            (0.88 * s, -1.78, 0.58 - 0.22 * s),
        ]
        strand(
            "13 | " + label + " • pelvic filament and paddle",
            points,
            [0.031, 0.025, 0.018, 0.017, 0.019, 0.069, 0.008],
            lambda t, k: mix(mix(wine, red, 0.38 + 0.46 * max(0, k)), coral, 0.50 * bell((t - 0.82) / 0.10)),
            4,
            20,
            0.61,
        )
        # A small, articulated fan behind the gill cover has individual pale rays.
        fin = Part("14 | " + label + " • pectoral fan", 5)
        rows = []
        fin.flip = s < 0
        for j in range(19):
            v = j / 18
            row = []
            for t in [0, 0.2, 0.62, 1.0]:
                z = 1.98 - 0.09 * v - t * (0.19 + 0.40 * sin(pi * v) ** 0.79 + 0.12 * v)
                y = -0.13 + 0.15 * v + t * (-0.17 + 0.18 * v)
                x = surface(z, y) + 0.009 + t * (0.15 + 0.12 * sin(pi * v))
                fiber = 0.5 + 0.5 * cos(tau * j / 3)
                c = mix((0.30, 0.37, 0.37), (0.62, 0.56, 0.47), 0.17 + 0.32 * fiber)
                row.append(fin.point((s * x, y, z), c, t * 0.42))
            rows.append(row)
        fin.grid(rows)


def pigment_texture():
    """Bake the same rest-space clusters as oarPigment in the WebGL pass."""
    width, height = 768, 160
    z, y = np.meshgrid(
        (np.arange(width) + 0.5) * 8.76 / width - 5.6, (np.arange(height) + 0.5) * 1.24 / height - 0.55
    )

    def eased(a, b, x):
        t = np.clip((x - a) / (b - a), 0, 1)
        return t * t * (3 - 2 * t)

    def pcg(v):
        state = v * np.uint32(747796405) + np.uint32(2891336453)
        word = ((state >> ((state >> np.uint32(28)) + np.uint32(4))) ^ state) * np.uint32(277803737)
        return (word >> np.uint32(22)) ^ word

    v = (y - 0.036) / np.maximum(0.07, 0.53 * eased(-5.95, 0.4, z))
    u = 2.55 * z + 0.50 * v + 0.15 * np.sin(2.85 * z)
    w = 2.20 * v + 0.28 * np.sin(2.9 * z)
    ix, iy = np.floor(u), np.floor(w)
    h = pcg(
        ix.astype(np.int32).view(np.uint32) * np.uint32(0x8DA6B343)
        ^ pcg(iy.astype(np.int32).view(np.uint32) * np.uint32(0xD8163841))
        ^ np.uint32(8091)
    )
    r, s, t = [v.astype(np.float64) / 4294967295 for v in (h, pcg(h), pcg(pcg(h)))]
    dy = (w - iy - 0.50) - 0.47 * (s - 0.50)
    dx = (u - ix - 0.50) - 0.47 * (r - 0.50) + dy * (0.23 + 0.77 * t)
    dx += 0.039 * np.sin(9.4 * dy + 5.1 * t)
    dy += 0.024 * np.sin(11.3 * dx + 4.2 * s)
    radius = np.hypot(dx / (0.074 + 0.22 * t), dy / (0.070 + 0.25 * s))
    mask = (1 - eased(0.55, 1.05, radius)) * eased(-5.4, -3.65, z) * (1 - eased(1.53, 2.07, z))
    mask *= (0.12 + 0.74 * eased(0.12, 0.82, r)) * (0.45 + 0.55 * eased(-0.51, 0.35, v))
    img = bpy.data.images.new("Ink dashes • nacre", width, height, alpha=False)
    img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(np.stack([mask, mask, mask, np.ones_like(mask)], axis=2).astype("f").ravel())
    img.pack()
    return img


def material(name, metal, rough, coat):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (0.52, 0.55, 0.51, 1)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    p = nodes.get("Principled BSDF")
    attr = nodes.new("ShaderNodeVertexColor")
    attr.layer_name = "Pigment"
    attr.location = (-430, 250)
    links.new(attr.outputs["Color"], p.inputs["Base Color"])
    p.inputs["Metallic"].default_value = metal
    p.inputs["Roughness"].default_value = rough
    p.inputs["Coat Weight"].default_value = coat
    if name.startswith("Guanine"):
        a = nodes.new("ShaderNodeAttribute")
        a.attribute_name = "Roughness or fin travel"
        a.location = (-430, -80)
        links.new(a.outputs["Fac"], p.inputs["Roughness"])
        p.inputs["Thin Film Thickness"].default_value = 230
        uv = nodes.new("ShaderNodeUVMap")
        uv.uv_map = "Flank pigment"
        uv.location = (-910, 450)
        tex = nodes.new("ShaderNodeTexImage")
        tex.image = pigment_texture()
        tex.location = (-680, 460)
        tint = nodes.new("ShaderNodeMixRGB")
        tint.location = (-200, 260)
        tint.inputs[2].default_value = (0.026, 0.064, 0.099, 1)
        links.new(uv.outputs["UV"], tex.inputs["Vector"])
        links.new(tex.outputs["Color"], tint.inputs[0])
        links.new(attr.outputs["Color"], tint.inputs[1])
        links.new(tint.outputs["Color"], p.inputs["Base Color"])
    return mat


def swim_study(obj, part, pos):
    """Editable waves for scrubbing the Blender timeline; same amplitudes as SHOAL_VS."""
    obj.shape_key_add(name="Anatomical rest")
    x, y, z = pos.T
    basis = np.column_stack((x, -z, y))
    phase = 1.6

    def wave(name, freq, angle, lateral, vertical):
        # Quadrature keys give a continuous travelling wave at any frame.
        for trig, dx, dy in [
            ("sin", lateral * np.cos(angle), -vertical * np.sin(angle)),
            ("cos", lateral * np.sin(angle), vertical * np.cos(angle)),
        ]:
            xyz = basis.copy()
            xyz[:, 0] += dx
            xyz[:, 2] += dy
            key = obj.shape_key_add(name=name + " • " + trig, from_mix=False)
            key.data.foreach_set("co", xyz.astype("f").ravel())
            key.slider_min = -1
            key.driver_add("value").driver.expression = f"{trig}((frame-1)*{freq / 24:.9f})"

    w = np.clip((2.4 - z) / 8.0, 0, 1)
    travel = np.rint(np.clip(part.parameter, 0, 0.99) * 31) / 32
    wave("Mantle sway", 1.37, phase + 1.08 * z, 0.032 + 0.88 * w * w, 0)
    if np.max(w) > 0.01:
        wave("Caudal lift", 0.81 * 1.37, 0.81 * (phase + 1.08 * z), 0, 0.16 * w * w)
    if part.family == 1:
        wave("Dorsal pulse", 4.2, phase + 6.1 * z, 0.122 * travel, 0.026 * travel)
    elif part.family in (2, 4):
        drift = travel * travel * (0.20 if part.family == 2 else 0.26)
        wave("Streamer drift", 1.75, phase + 1.84 * z + 1.12 * y + 0.38 * np.sign(x), drift, 0.30 * drift)
    elif part.family == 5:
        wave("Pectoral trim", 1.91, phase, np.sign(x) * 0.10 * travel, 0)


materials = [
    material("Guanine • platinum, indigo and nacre", 0.46, 0.29, 0.14),
    material("Sail web • vermilion and garnet", 0.06, 0.36, 0.10),
    material("Cranial rays • coral and amber", 0.10, 0.29, 0.14),
    material("Cornea and iris • black glass and bronze", 0.06, 0.16, 0.52),
    material("Pelvic streamers • garnet", 0.10, 0.32, 0.12),
    material("Pectoral fans • smoke and champagne", 0.19, 0.37, 0.12),
]

make_skin()
face(1)
face(-1)
fins()
packed = []
indices = []
count = 0
for part in parts:
    obj = part.object()
    mesh = obj.data
    mesh.calc_loop_triangles()
    pos = np.asarray(part.pos)
    normals = np.array([(v.normal.x, v.normal.z, -v.normal.y) for v in mesh.vertices])
    raw = np.zeros((len(pos), 13), dtype="u1")
    fixed = np.rint(pos * 4096).astype("<i2")
    raw[:, :6] = fixed.view("u1").reshape((-1, 6))
    raw[:, 6:9] = np.rint(np.clip(normals, -1, 1) * 127).astype("i1").view("u1")
    raw[:, 9:12] = np.rint(np.clip(part.color, 0, 1) * 255).astype("u1")
    raw[:, 12] = part.family * 32 + np.rint(np.clip(part.parameter, 0, 0.99) * 31).astype("u1")
    packed.append(raw.tobytes())
    triangles = np.array([tuple(t.vertices) for t in mesh.loop_triangles])
    corners = fixed.astype("i8")[triangles]
    area = np.cross(corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0])
    indices.extend(triangles[np.any(area != 0, axis=1)] + count)
    count += len(pos)
    if args.blend:
        swim_study(obj, part, pos)

assert count < 65535
# Triangles and vertices share a fetch as an ES module, so the existing synchronous
# reef constructor and its lazily allocated VBOs work in both browsers and Node.
encoded = base64.b64encode(b"".join(packed) + np.array(indices, dtype="<u2").tobytes()).decode("ascii")
args.out.write_text(
    "// Generated by tools/blender/oarfish.py.\n"
    + f"export const vertexCount = {count};\nexport const oarfishMesh =\n"
    + "\n".join(
        "  '" + encoded[i : i + 200] + "'" + (" +" if i + 200 < len(encoded) else ";")
        for i in range(0, len(encoded), 200)
    )
    + "\n"
)

if args.blend:
    bpy.context.scene.render.fps = 24
    bpy.context.scene.frame_end = 240
    bpy.context.scene.frame_set(1)
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == "VIEW_3D":
                space = area.spaces.active
                space.region_3d.view_perspective = "ORTHO"
                space.region_3d.view_rotation = Vector((-0.93, 0.24, -0.08)).to_track_quat("-Z", "Y")
                space.region_3d.view_distance = 10.7
                space.region_3d.view_location = (0, 1, 0)
                space.shading.type = "MATERIAL"
                space.overlay.show_overlays = False
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(args.blend), compress=True)
print(f"{count:,} vertices • {len(indices):,} triangles • {args.out}")
