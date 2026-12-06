"""Build the sun-reader, facing -Y, in metres.

    blender -b -P tools/blender/wizard.py

Export edits made directly in the saved model:

    blender -b art/blender/wizard.blend -P tools/blender/wizard.py -- --export-only

The .blend opens on a walk-to-run study. Its NLA strips use the two editable
locomotion actions. The Hymn action contains the complete cast and recovery.
The game samples the three actions and simulates the two free scarf ends in wind.
"""

import math
import sys
from pathlib import Path
import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE))
from wizard_mesh import ClothMesh, LOOM_UV
import wizard_silk
from wizard_wool import add_gore_bones, gore_skin as hem_skin
from wizard_head import build_head
from wizard_astrolabe import build_instrument, add_iris_bones, key_iris, PIVOT
from wizard_performance import add_performance_bones, author_performance, export_performance
from wizard_drape import add_drape_bones, bake_drape_actions, build_drape
from wizard_acting import key_hymn, key_recovery
from wizard_plumage import build_plumage
from wizard_limbs import build_limbs
from wizard_locomotion import (
    GAITS,
    add_foot_bones,
    author_gaits,
    export_gaits,
    pin_hymn_stance,
    preserve_pose,
    sole_contour,
)
from wizard_performance import ACTION as HYMN
import hero_io

TAU = math.tau
sin, cos, pi = math.sin, math.cos, math.pi


def mix(a, b, t):
    return a + (b - a) * t


def clamp(x):
    return max(0, min(1, x))


def steps(n):
    return [i / n for i in range(n + 1)]


def torso_skin(p):
    t = clamp((p[2] - 1.02) / 0.24)
    return {"pelvis": 1 - t, "chest": t}


def mantle_skin(p):
    x, y, z = p
    w = clamp((abs(x) - 0.18) / 0.13) * clamp((1.57 - z) / 0.19) * 0.72
    return {"chest": 1 - w, ("upper.L" if x < 0 else "upper.R"): w}


def radial(xr, yr, z, a, cy=0):
    return (xr * sin(a), cy - yr * cos(a), z)


def tailored_band(m, name, mat, skin, profile, n=72):
    rows = [[radial(x, y, z, a * TAU, cy) for a in steps(n)[:-1]] for z, x, y, cy in profile]
    m.surface(name, mat, skin, rows)


def skirt(m):
    # The inner kirtle stays visible through the two cutaway coat fronts.
    def kirtle(a, u, offset=0):
        flute = (0.007 + 0.008 * u) * cos(14 * a + 0.5 * u) + 0.003 * sin(22 * a - 1.8 * u)
        rx = 0.133 + 0.108 * u**0.79 + 0.65 * flute + offset
        ry = 0.100 + 0.081 * u**1.4 + 0.65 * flute + offset
        # The shorter riding slit clears a recovering heel under the centre-back vent.
        vent = 0.145 * math.exp(-((abs(a - pi) / 0.46) ** 1.5)) * u**3.8
        return radial(rx, ry, mix(1.095, 0.335 + 0.035 * cos(a) + 0.009 * cos(14 * a), u) + vent, a, 0.024 * u)

    m.surface(
        "Pleated underdress",
        "ink",
        hem_skin,
        [[kirtle(a * TAU, u) for a in steps(96)[:-1]] for u in reversed(steps(17))],
    )
    for u, mat, r in [(0.93, "verdigris", 0.004), (0.976, "brass", 0.003), (0.996, "lining", 0.005)]:
        m.tube(
            "Kirtle woven border", mat, hem_skin, [kirtle(a * TAU, u, 0.002) for a in steps(104)[:-1]], r, 6, True
        )

    # One continuous swept back with two overlapping edges. The cut opens below the belt.
    def coat(t, u, offset=0):
        gap = 0.13 + 0.39 * u**1.6
        a = mix(gap, TAU - gap, t) + 0.085 * (1 - u)
        wave = cos(11 * a + u * 0.85 + sin(2 * a) * 0.65)
        flute = (0.004 + 0.023 * u**0.8) * wave + 0.006 * u * sin(17 * a - u * 3)
        rx = 0.159 + 0.187 * u**0.84 + flute + offset
        ry = 0.136 + 0.137 * u**1.17 + flute + offset
        hem_z = 0.24 + 0.095 * cos(a) + 0.077 * abs(sin(a)) ** 3 + 0.018 * wave + 0.044 * sin(a)
        # Keep both embroidered tails; cut a narrow riding vent between them at the back.
        vent = 0.245 * math.exp(-((abs(a - pi) / 0.50) ** 1.5)) * u**3.8
        return radial(rx, ry, mix(1.095, hem_z, u) + vent, a, 0.046 * u * u)

    def sheet(name, mat, t0, t1, u0, u1, ease, n, v, offset):
        rows = [
            [coat(mix(t0, t1, t), mix(u0, u1, u) + ease(t, u), offset) for t in steps(n)]
            for u in reversed(steps(v))
        ]
        m.surface(name, mat, hem_skin, rows, wrap=False)

    sheet("Coat | wine broadcloth", "wine", 0, 1, 0, 1, lambda t, u: 0, 112, 24, 0)
    # The silk reverse rolls over the hem; it is exposed when a leg lifts the coat.
    reverse = [[coat(t, u, -0.004) for t in steps(112)] for u in (0.67, 0.81, 0.93, 0.975, 1)]
    m.surface("Coat | silk reverse", "lining", hem_skin, reverse, wrap=False)
    m.surface(
        "Coat | turned hem",
        "lining",
        hem_skin,
        [[coat(t, 1, d) for t in steps(112)] for d in (0, -0.002, -0.004)],
        wrap=False,
    )
    # Turn back the cut edges; the reverse is nearly plum-black.
    for edge in (0, 1):
        strip = [edge, 0.026 if edge == 0 else 0.974]
        sheet("Shot-silk facing", "garnet", *sorted(strip), 0.012, 0.998, lambda t, u: 0, 5, 26, 0.0025)
        path = [coat(edge, u, 0.0025) for u in steps(40)]
        m.tube("Bound front edge", "brass", hem_skin, path, 0.0034, 7)
    border = lambda t, u: 0.011 * cos(11 * TAU * t + 0.35) * sin(u * pi)
    sheet("Lower claret guard", "garnet", 0, 1, 0.855, 0.982, border, 112, 6, 0.0028)
    for level, mat, radius in [
        (0.847, "brass", 0.003),
        (0.87, "gold", 0.0021),
        (0.972, "brass", 0.003),
        (0.997, "lining", 0.005),
    ]:
        m.tube("Hem cord", mat, hem_skin, [coat(t, level, 0.004) for t in steps(140)], radius, 7)
    # Inlaid sun rays, cut to follow the pleats; two alternating lengths.
    for i in range(30):
        mid = (i + 0.5) / 30
        width = 0.010 if i % 2 == 0 else 0.007
        points = [(mid - width, 0.925), (mid, 0.887 if i % 2 == 0 else 0.905), (mid + width, 0.925), (mid, 0.956)]
        verts = [coat(t, u, 0.0055) for t, u in points]
        verts.append(coat(mid, 0.925, 0.0062))
        m.patch(
            "Lozenge brocade",
            "silk" if i % 2 == 0 else "bronze",
            hem_skin,
            verts,
            [(j, 4, (j + 1) % 4) for j in range(4)],
        )
    # The back's long divided gore reads even in silhouette, with double fell seams on either side.
    for t0 in (0.28, 0.41, 0.59, 0.72):
        m.tube(
            "Felled seams",
            "garnet",
            hem_skin,
            [coat(t0 + 0.012 * sin(u * pi), u, 0.002) for u in steps(30)],
            0.0028,
            6,
        )
    # The back carries a diving sunbird. Separate tapered appliqués run along the
    # curvature of the coat; their broad roots are visible at chase-camera distance.
    for side in (-1, 1):
        for plume in range(5):
            root_t = 0.496 - 0.0037 * plume
            tip_t = 0.440 - 0.018 * plume
            root_u = 0.685 - 0.030 * plume
            tip_u = 0.34 - 0.039 * plume
            rows = []
            for v in steps(24):
                # A scythe-like outer curve, pinched to a point at both ends.
                centre = mix(root_t, tip_t, v) - 0.020 * sin(pi * v)
                breadth = 0.0089 * sin(pi * v) ** 0.72 * (1 - 0.28 * v)
                rows.append(
                    [
                        coat(
                            0.5 + side * (0.5 - centre + x * breadth),
                            mix(root_u, tip_u, v) - 0.04 * sin(pi * v),
                            0.0065 + 0.0015 * (1 - x * x),
                        )
                        for x in (-1, 0, 1)
                    ]
                )
            m.surface(
                "Sunbird | cut velvet remiges",
                "silk" if plume in (0, 4) else "garnet",
                hem_skin,
                rows,
                wrap=False,
                flip=side < 0,
            )
            m.tube(
                "Sunbird | couched gold",
                "brass",
                hem_skin,
                [r[1] for r in rows],
                [0.0004 + 0.0019 * sin(pi * v) for v in steps(24)],
                6,
            )
        # Forked tail cradles an embroidered star.
        m.tube(
            "Sunbird | tail",
            "silk",
            hem_skin,
            [coat(0.5 + side * (0.003 + 0.023 * v * v), 0.686 + 0.092 * v, 0.007) for v in steps(15)],
            0.0034,
            6,
        )
    for radius, mat in ((0.027, "brass"), (0.020, "garnet")):
        m.tube(
            "Occulted sun",
            "gold" if mat == "brass" else mat,
            hem_skin,
            [
                coat(0.5 + radius * cos(TAU * t), 0.386 + radius * 2.05 * sin(TAU * t), 0.006)
                for t in steps(40)[:-1]
            ],
            0.0026,
            6,
            True,
        )

    # A separate bias-cut chart of the night sky streams past the right hip. Its offset
    # from the back gore leaves daylight between the two pointed tails when the wearer runs.
    def chart(x, u, d=0):
        t = 0.426 - 0.110 * u + (0.068 + 0.023 * sin(pi * u)) * x + 0.018 * sin(pi * u)
        taper = (1 - abs(x - 0.28) / 1.28) ** 2
        p = coat(t, 0.015 + 0.97 * u, 0.011 + 0.026 * sin(pi * u / 2) + d + 0.008 * sin(3 * pi * x + u * 2) * u)
        return (p[0] + 0.064 * u * u, p[1] + 0.044 * u**3, p[2] - 0.132 * u**4 * taper)

    def chart_skin(p):
        return hem_skin(p, chart=True)

    m.surface(
        "Sidereal train | indigo velvet",
        "ink",
        chart_skin,
        [[chart(2 * x - 1, u) for x in steps(28)] for u in reversed(steps(32))],
        wrap=False,
    )
    for x in (-0.99, 0.99):
        m.tube("Chart | twisted border", "brass", chart_skin, [chart(x, u, 0.002) for u in steps(40)], 0.0036, 7)
    for x in (-0.89, 0.89):
        m.tube(
            "Chart | silk selvedge", "verdigris", chart_skin, [chart(x, u, 0.001) for u in steps(40)], 0.0028, 6
        )
    # The constellation has a few large stars and a secondary field of quieter points.
    stars = [(-0.46, 0.18), (0.19, 0.29), (0.33, 0.40), (-0.19, 0.48), (-0.52, 0.60), (0.17, 0.71), (0.42, 0.85)]
    for j, ((x1, u1), (x2, u2)) in enumerate(zip(stars, stars[1:])):
        m.tube(
            "Chart | astronomical ruling",
            "brass",
            chart_skin,
            [chart(mix(x1, x2, v), mix(u1, u2, v), 0.005) for v in steps(10)],
            0.0018,
            6,
        )
    for j, (x, u) in enumerate(stars + [(0.28, 0.10), (-0.67, 0.35), (0.60, 0.55), (-0.40, 0.79), (0.02, 0.91)]):
        size = 0.012 if j in (1, 3, 6) else 0.006
        p = chart(x, u, 0.005)
        m.ellipsoid("Chart | star socket", "brass", chart_skin, p, (size, size * 0.8, size), 12, 8)
        p = chart(x, u, 0.011)
        m.ellipsoid(
            "Chart | star glass", "starlight", chart_skin, p, (size * 0.61, size * 0.50, size * 0.66), 12, 8
        )

    # A narrow stole beneath the broadcloth, tapering to an embroidered point.
    def stole(x, u, d=0):
        width = 0.079 + 0.006 * sin(pi * u) - 0.023 * u
        a = x * width / (0.151 + 0.132 * u) - 0.055 * sin(u * pi)
        p = kirtle(a, u * 0.95, 0.014 + d)
        return (p[0], p[1], p[2] - 0.075 * (1 - abs(x)) * u**9)

    m.surface(
        "Ochre forepart",
        "silk",
        hem_skin,
        [[stole(2 * x - 1, u) for x in steps(16)] for u in reversed(steps(32))],
        wrap=False,
    )
    for s in (-1, 1):
        m.tube("Stole selvedges", "ivory", hem_skin, [stole(s * 0.88, u, 0.0015) for u in steps(36)], 0.0026, 6)
    for u0 in (0.59, 0.66, 0.73, 0.84):
        m.tube(
            "Stole | nested chevrons",
            "lining",
            hem_skin,
            [stole(x * 2 - 1, u0 + 0.045 * (1 - abs(x * 2 - 1)), 0.003) for x in steps(18)],
            0.0042,
            6,
        )


def doublet(m):
    tailored_band(
        m,
        "Wrapped doublet",
        "garnet",
        torso_skin,
        [
            (0.92, 0.146, 0.118, 0),
            (1.00, 0.153, 0.125, 0),
            (1.09, 0.151, 0.122, 0),
            (1.17, 0.155, 0.118, 0),
            (1.29, 0.174, 0.128, -0.003),
            (1.39, 0.190, 0.134, -0.005),
            (1.47, 0.205, 0.12, 0),
            (1.51, 0.189, 0.108, 0),
            (1.54, 0.119, 0.091, 0),
            (1.56, 0.083, 0.072, 0),
        ],
    )
    for idx in range(4):

        def scarf(a, u):
            z = 1.017 + 0.021 * idx + u * 0.028 + 0.017 * sin(a + 0.48 * idx)
            fold = 0.010 * sin(u * pi)
            return radial(0.158 + fold, 0.129 + fold, z, a)

        m.surface(
            "Bias-wrapped waist sash",
            "lining" if idx % 2 == 0 else "wine",
            torso_skin,
            [[scarf(a * TAU, u) for a in steps(72)[:-1]] for u in steps(4)],
        )

    # Baldrics traverse both sides of the doublet; one passes through the buckle at the hip.
    def strap(a, u, d=0):
        z = 1.225 + 0.161 * sin(a + 0.25) + (u - 0.5) * 0.061
        rad = clamp((z - 1.17) / 0.24)
        return radial(0.163 + 0.038 * rad + d, 0.130 + 0.017 * rad + d, z, a, -0.002)

    m.surface(
        "Leather instrument baldric",
        "leather",
        torso_skin,
        [[strap(t * TAU, u, 0.006 * sin(pi * u)) for t in steps(72)[:-1]] for u in steps(5)],
    )
    for off in (0.10, 0.90):
        m.tube(
            "Baldric edge",
            "bronze",
            torso_skin,
            [strap(t * TAU, off, 0.0025) for t in steps(96)[:-1]],
            0.002,
            6,
            True,
        )
    # A compact field folio in a soft leather satchel at the right hip.
    a = 1.14

    def satchel(u, v, d):
        theta = a + (u - 0.5) * 0.79
        width = sin(pi * v) ** 0.45
        return radial(
            0.182 + d + 0.025 * width, 0.148 + d + 0.024 * width, 0.915 + 0.155 * v + 0.021 * (u - 0.35), theta
        )

    uv = steps(14)
    m.surface(
        "Map case | gusset",
        "leather",
        "pelvis",
        [[satchel(u, v, 0.015 * sin(pi * u)) for u in uv] for v in uv],
        wrap=False,
    )

    def flap(u, v):
        return satchel(u, 1 - v * (0.31 + 0.21 * (1 - abs(2 * u - 1))), 0.007 + 0.016 * sin(pi * u))

    m.surface(
        "Scalloped folio flap", "bronze", "pelvis", [[flap(u, v) for u in uv] for v in reversed(uv)], wrap=False
    )
    m.tube("Folio flap binding", "brass", "pelvis", [flap(u, 1) for u in uv], 0.0032, 6)
    m.ellipsoid("Case stud", "gold", "pelvis", satchel(0.5, 0.54, 0.025), (0.012, 0.012, 0.012), 12, 6)


def mantle(m):
    # Rain mantle: a fan of fabric over the shoulder blades, with a deeper point behind.
    def cape(a, u, d=0):
        back = (1 - cos(a)) * 0.5
        hem = 1.332 - 0.102 * back - 0.066 * abs(cos(a)) ** 7 + 0.058 * sin(a + 0.4) + 0.008 * cos(10 * a + 0.5)
        z = mix(1.567, hem, u) + 0.048 * sin(pi * u)
        spread = sin(u * pi * 0.51) ** 0.72
        fold = (0.003 + 0.011 * u) * cos(12 * a + 0.8 * u + sin(a * 2))
        return radial(
            0.100 + 0.222 * spread + fold + d, 0.087 + (0.086 + 0.031 * back) * spread + fold + d, z, a, 0.006 * u
        )

    angles = [TAU * t for t in steps(104)[:-1]]
    m.surface(
        "Storm mantle | shadow lining",
        "lining",
        mantle_skin,
        [[cape(a, u, -0.004) for a in angles] for u in steps(18)],
    )
    m.surface(
        "Storm mantle | lacquer-red wool",
        "garnet",
        mantle_skin,
        [[cape(a, u) for a in angles] for u in reversed(steps(22))],
    )

    def band(name, mat, lo, hi, offset):
        m.surface(
            name, mat, mantle_skin, [[cape(a, mix(lo, hi, v), offset) for a in angles] for v in reversed(steps(5))]
        )

    band("Mantle border", "wine", 0.818, 0.995, 0.0022)
    for u, r, mat in [(0.825, 0.0021, "brass"), (0.899, 0.0018, "gold"), (0.993, 0.0045, "bronze")]:
        m.tube("Mantle cord", mat, mantle_skin, [cape(a, u, 0.003) for a in angles], r, 7, True)
    # Scalloped shoulder pieces: an overlapping petrol-blue yoke with long kingfisher-shaped tips.
    for k in range(16):
        a0 = k * TAU / 16

        def feather(x, v):
            a = a0 + (x - 0.5) * (TAU / 16) * mix(1.25, 0.97, v)
            tip = 0.515 + 0.19 * (1 - abs(2 * x - 1) ** 1.3) + 0.045 * cos(2 * a0)
            u = mix(0.069, tip, v)
            return cape(a, u, 0.005 + 0.004 * sin(pi * x) * v + 0.002 * sin(pi * v))

        m.surface(
            "Petalled storm yoke",
            "ink",
            mantle_skin,
            [[feather(x, v) for x in steps(10)] for v in reversed(steps(12))],
            wrap=False,
        )
        m.tube("Petal gilt tip", "brass", mantle_skin, [feather(x, 1) for x in steps(14)], 0.0027, 7)
        m.tube("Yoke quill", "verdigris", mantle_skin, [feather(0.49, v) for v in steps(12)[2:-2]], 0.0032, 7)
    # A raised, chased sun-compass on the breast, echoed in larger scale across the back.
    for back in (False, True):
        angle = pi if back else 0
        size = 0.063 if back else 0.042
        zc = 0.565 if back else 0.58

        def device(x, y, d):
            a = angle + x * size / 0.245
            p = cape(a, zc - y * size / 0.28, 0.016 + d)
            return p

        def ring(r, thick, mat):
            m.tube(
                "Solar compass | bezel",
                mat,
                mantle_skin,
                [device(r * cos(TAU * t), r * sin(TAU * t), 0.002) for t in steps(48)[:-1]],
                thick,
                7,
                True,
            )

        for i in range(12):
            a = TAU * i / 12
            reach = 1.34 if i % 3 == 0 else 0.98 if i % 2 == 0 else 0.83
            verts = [
                device(0.52 * cos(a - 0.17), 0.52 * sin(a - 0.17), 0),
                device(reach * cos(a), reach * sin(a), 0),
                device(0.52 * cos(a + 0.17), 0.52 * sin(a + 0.17), 0),
                device(0.61 * cos(a), 0.61 * sin(a), 0.004),
            ]
            m.patch(
                "Sunburst chasing",
                "gold" if i % 3 == 0 else "brass",
                mantle_skin,
                verts,
                [(0, 1, 3), (1, 2, 3), (2, 0, 3)],
            )
        ring(0.53, 0.0038, "gold")
        ring(0.38, 0.002, "ivory")
        p = device(0, 0, 0.002)
        m.ellipsoid("Sunstone", "enamel", mantle_skin, p, (size * 0.40, 0.015, size * 0.38), 24, 12)
        ring(0.99, 0.0017, "brass")
    for j in range(4):

        def cowl(a, u):
            swell = sin(u * pi)
            return radial(
                0.117 + 0.004 * j + 0.007 * swell,
                0.107 + 0.004 * j + 0.008 * swell,
                1.489 + 0.018 * j + 0.021 * u + 0.014 * sin(a + j * 0.54),
                a,
                0.004,
            )

        m.surface(
            "Pleated collar",
            "lining" if j < 2 else "wine",
            "chest",
            [[cowl(a, u) for a in angles] for u in steps(5)],
        )


def armature():
    data = bpy.data.armatures.new("Sun-reader skeleton")
    rig = bpy.data.objects.new("Wizard | skeleton", data)
    bpy.context.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    rig.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")

    def bone(name, head, tail, parent=None):
        b = data.edit_bones.new(name)
        b.head, b.tail = head, tail
        if parent:
            b.parent = data.edit_bones[parent]

    bone("pelvis", (0, 0, 0.93), (0, 0, 1.13))
    bone("chest", (0, 0, 1.13), (0, -0.01, 1.55), "pelvis")
    bone("head", (0, -0.01, 1.55), (0, 0.018, 1.88), "chest")
    for s, side in ((-1, ".L"), (1, ".R")):
        for name, x, z, end, parent in [
            ("upper", 0.19, 1.51, 1.22, "chest"),
            ("fore", 0.19, 1.22, 0.95, "upper" + side),
            ("thigh", 0.095, 0.91, 0.47, "pelvis"),
            ("shin", 0.095, 0.47, 0.02, "thigh" + side),
        ]:
            bone(name + side, (x * s, 0, z), (x * s, 0, end), parent)
    for name, parent in (("orrery", "chest"), ("star", "orrery")):
        bone(name, PIVOT, (PIVOT[0], PIVOT[1], PIVOT[2] + 0.15), parent)
    for i in range(16):
        a = TAU * i / 16
        bone(f"hem.{i:02d}", radial(0.19, 0.15, 0.89, a), radial(0.31, 0.23, 0.34, a), "pelvis")
    add_performance_bones(data)
    add_iris_bones(data)
    wizard_silk.add_silk_bones(data)
    add_foot_bones(data)
    add_gore_bones(data)
    bpy.ops.object.mode_set(mode="OBJECT")
    return rig


def studio():
    scene = bpy.context.scene
    scene.world = bpy.data.worlds.new("Twilight cyclorama")
    scene.world.color = (0.115, 0.135, 0.17)
    lights = bpy.data.collections.new("Portrait studio")
    scene.collection.children.link(lights)

    def aim(obj, at):
        obj.rotation_euler = (Vector(at) - obj.location).to_track_quat("-Z", "Y").to_euler()

    camera = bpy.data.cameras.new("Portrait lens")
    obj = bpy.data.objects.new("Portrait", camera)
    lights.objects.link(obj)
    # Frame the overshoot as well as the held pose and the trailing scarf.
    obj.location = (1.544, -4.484, 1.999)
    aim(obj, (-0.016, 0.066, 1.129))
    camera.type = "ORTHO"
    camera.ortho_scale = 2.968
    scene.camera = obj
    for name, loc, power, size, col in [
        ("Warm softbox", (-3, -4, 5), 450, 3.0, (1, 0.86, 0.72)),
        ("Cool fill", (3, -2, 3), 270, 2.4, (0.66, 0.81, 1)),
        ("Gold rim", (0, 2.5, 4), 490, 2.1, (1, 0.82, 0.55)),
    ]:
        lamp = bpy.data.lights.new(name, "AREA")
        lamp.energy, lamp.shape, lamp.size, lamp.color = power, "DISK", size, col
        ob = bpy.data.objects.new(name, lamp)
        lights.objects.link(ob)
        ob.location = loc
        aim(ob, (0, 0, 1.1))
    scene.render.engine = "CYCLES"
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = 1040, 900
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    configure_viewport(obj)


def configure_viewport(camera):
    for area in bpy.context.screen.areas:
        if area.type == "VIEW_3D":
            space = area.spaces.active
            space.region_3d.view_rotation = camera.rotation_euler.to_quaternion()
            space.region_3d.view_distance = 3.45
            space.region_3d.view_location = (-0.016, 0.066, 1.129)
            space.overlay.show_overlays = False
            space.shading.type = "MATERIAL"
            space.shading.studiolight_rotate_z = math.radians(28)


def export_game_mesh(wizard, rig, path=ROOT / "assets/wizard.hero"):
    # The editable mesh retains its regular tailoring grids. Collapse flat fabric and
    # straight edges for the live skin, retaining material islands and point attributes.
    proxy = wizard.copy()
    proxy.data = wizard.data.copy()
    bpy.context.collection.objects.link(proxy)
    bpy.context.view_layer.objects.active = proxy
    for mod in list(proxy.modifiers):
        if mod.type == "ARMATURE":
            proxy.modifiers.remove(mod)
        else:
            bpy.ops.object.modifier_apply(modifier=mod.name)
    decimate = proxy.modifiers.new("Silhouette-preserving reduction", "DECIMATE")
    decimate.ratio = 0.49
    bpy.ops.object.modifier_apply(modifier=decimate.name)
    animation = rig.animation_data
    nla_enabled = animation.use_nla
    try:
        animation.use_nla = False
        with preserve_pose(rig):
            animation.action = bpy.data.actions[HYMN]
            clip = export_performance(rig)
            clip["gaits"] = export_gaits(rig)
            clip["sole"] = sole_contour()
    finally:
        animation.use_nla = nla_enabled
        bpy.context.view_layer.update()
    hero_io.export(
        str(path), proxy, rig, "wizard", coat_attrs=("Metal", "Glow"), performance=clip, loom_uv=LOOM_UV
    )
    reduced = proxy.data
    bpy.data.objects.remove(proxy, do_unlink=True)
    bpy.data.meshes.remove(reduced)
    bpy.context.view_layer.objects.active = wizard


def portrait_streamers(rig, palette):
    # The Blender portrait shows the free scarf ends in a crosswind. At runtime
    # their spines and brocade are rebuilt from the two simulated silk chains.
    silk = ClothMesh()
    for j in (0, 1):
        skin = wizard_silk.ribbon_weights(j)

        def ribbon(x, u, d=0):
            width = (0.060, 0.043)[j] * (0.79 + 0.21 * sin(pi * u)) * (1 - 0.29 * u)
            centre = wizard_silk.centre(j, u)
            twist = 0.45 + 2.75 * u + 0.5 * j
            axis = Vector((cos(twist), sin(twist), 0.05))
            normal = Vector((-sin(twist), cos(twist), 0.05))
            return (
                centre
                + width * x * axis
                + normal * (d + 0.007 * (1 - x * x) * sin(pi * u))
                + Vector((0, 0, 0.06 * (1 - abs(x)) * u**12))
            )

        silk.surface(
            "Free silk pennant",
            "silk",
            skin,
            [[ribbon(2 * t - 1, u) for t in steps(10)] for u in steps(44)],
            wrap=False,
        )
        for x in (-0.90, 0.90):
            silk.tube("Selvedge", "ivory", skin, [ribbon(x, u, 0.0012) for u in steps(50)], 0.0023, 6)
        for k in range(7 if not j else 5):
            mid = 0.14 + k * (0.112 if not j else 0.148)
            silk.tube(
                "Brocade lozenge",
                "gold",
                skin,
                [ribbon(x, mid + y, 0.002) for x, y in [(-0.48, 0), (0, 0.026), (0.48, 0), (0, -0.026)]],
                0.0022,
                6,
                True,
            )
    obj = silk.finish(palette)
    obj.name = "Scarf | crosswind portrait pose"
    obj.parent = rig
    obj.modifiers.new("Shoulder knot", "ARMATURE").object = rig


def portrait_pose(rig):
    # A relaxed contrapposto for the editable scene. Engine animation supplies its own stance.
    from mathutils import Euler

    for name, angles in {
        "pelvis": (0, -2, 0),
        "chest": (-2, 3, -3),
        "head": (3, -3, 11),
        "upper.L": (-8, 7, -3),
        "fore.L": (-14, 0, 0),
        "upper.R": (-17, -25, -8),
        "fore.R": (-66, -12, 12),
        "thigh.L": (4, 2, 0),
        "shin.L": (-8, 0, 0),
        "thigh.R": (-4, -2, 0),
    }.items():
        b = rig.pose.bones[name]
        local = b.bone.matrix_local.to_quaternion()
        b.rotation_quaternion = local.inverted() @ Euler([math.radians(a) for a in angles]).to_quaternion() @ local


def movement_study(rig):
    scene = bpy.context.scene
    animation = rig.animation_data
    from wizard_drape import bake_fabric_study
    from wizard_locomotion import study_contacts

    hymn = bpy.data.actions[HYMN]
    hymn.use_fake_user = True
    animation.action = None
    animation.use_nla = True
    # Reopen and rebake this study without touching other NLA edits.
    names = {
        "Walk",
        "Run",
        "Return to walk",
        "Catch step",
        "Standing",
        "Walk in",
        "Fabric follow-through",
        "Plant the final step",
    }
    for track in list(animation.nla_tracks):
        if track.name in names or track.name.startswith("Sole contacts | "):
            animation.nla_tracks.remove(track)

    walk, run = (bpy.data.actions[GAITS[g][0]] for g in ("walk", "run"))
    walk_period, run_period = GAITS["walk"][1], GAITS["run"][1]
    walk_stride, run_stride = GAITS["walk"][2], GAITS["run"][2]
    fps = scene.render.fps / scene.render.fps_base
    walk_speed, run_speed = walk_stride * fps / walk_period, run_stride * fps / run_period
    start, lift = 1, 1 + 4 * walk_period
    full_run, brake = lift + 8, lift + 8 + 5 * run_period
    stand, restart = brake + 16, brake + 16 + 38
    close = restart + walk_period
    beats = [
        (start, walk_speed),
        (lift, walk_speed),
        (full_run, run_speed),
        (brake, run_speed),
        (stand, 0),
        (restart, 0),
        (close, walk_speed),
    ]

    def travel(time):
        # Integral of a smooth change in velocity. Action phase and virtual floor
        # travel use the same metres, including the last two braking footfalls.
        metres = 0
        for (lo, v0), (hi, v1) in zip(beats, beats[1:]):
            u = min(1, max(0, (time - lo) / (hi - lo)))
            metres += (hi - lo) / fps * (v0 * u + (v1 - v0) * (u**3 - 0.5 * u**4))
        return metres

    def strip(name, action, lo, hi, time_at, blend=0, cyclic=True):
        track = animation.nla_tracks.new()
        track.name = name
        slot = track.strips.new(name, lo, action)
        slot.frame_end = hi
        slot.extrapolation = "NOTHING"
        slot.blend_in = blend
        slot.use_animated_time = True
        slot.use_animated_time_cyclic = cyclic
        for frame in range(lo, hi + 1):
            slot.strip_time = time_at(frame)
            slot.keyframe_insert(data_path="strip_time", frame=frame)
        for key in slot.fcurves.find("strip_time").keyframe_points:
            key.interpolation = "LINEAR"

    walk_time = lambda t: 1 + travel(t) * walk_period / walk_stride
    run_time = lambda t: 1 + (travel(t) - travel(lift)) * run_period / run_stride
    phase_at_brake = ((run_time(brake) - 1) / run_period) % 1
    catch_time = lambda t: 1 + walk_period * (phase_at_brake + (travel(t) - travel(brake)) / walk_stride)
    entry_time = lambda t: 1 + walk_period * (1 + (travel(t) - travel(close)) / walk_stride)
    strip("Walk", walk, start, full_run, walk_time)
    strip("Run", run, lift, brake + 7, run_time, blend=full_run - lift)
    strip("Catch step", walk, brake, stand, catch_time, blend=7)
    strip("Standing", hymn, stand - 8, close, lambda _: 1, blend=8, cyclic=False)
    strip("Walk in", walk, restart, close, entry_time, blend=walk_period)

    scene.frame_start, scene.frame_end = start, close - 1
    scene["Study travel (m)"] = [travel(t) for t in range(start, close + 1)]
    scene.timeline_markers.clear()
    for label, time in (
        ("Walk · meridian survey", start),
        ("Run · falcon pursuit", lift),
        ("Brake · catch the weight", brake),
        ("Stand · let the silk settle", stand),
        ("Walk again", restart),
    ):
        scene.timeline_markers.new(label, frame=time)
    study_contacts(rig, travel, lift, full_run, "transfer")
    study_contacts(rig, travel, brake, stand - 8, "transfer")
    study_contacts(rig, travel, stand - 8, stand, "catch")
    study_contacts(rig, travel, restart, close, "walk-in")
    bake_fabric_study(rig, travel)
    scene.frame_set(3)
    for obj in bpy.context.selected_objects:
        obj.select_set(False)
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    camera = scene.camera
    camera.location = (3.75, -3.05, 1.56)
    camera.rotation_euler = (Vector((0, -0.02, 1.07)) - camera.location).to_track_quat("-Z", "Y").to_euler()
    configure_viewport(camera)


def study_floor(scene):
    travel = scene["Study travel (m)"]
    pitch = travel[-1] / round(travel[-1] / 0.5)
    vertices, faces = [], []

    def rectangle(x0, x1, y0, y1, z):
        i = len(vertices)
        vertices.extend([(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)])
        faces.append((i, i + 1, i + 2, i + 3))

    rectangle(-80, 80, -100, 80, -0.001)
    for side in (-1, 1):
        for n in range(-170, 60):
            x = side * 0.69
            rectangle(x - 0.035, x + 0.035, n * pitch - 0.004, n * pitch + 0.004, -0.0008)
    mesh = bpy.data.meshes.new("Slate with half-metre inlays")
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    floor = bpy.data.objects.new("Ground | stride study", mesh)
    bpy.data.collections["Portrait studio"].objects.link(floor)
    for name, colour, metal in (
        ("Studio slate", (0.045, 0.062, 0.073, 1), 0),
        ("Measuring inlay", (0.19, 0.15, 0.092, 1), 0.32),
    ):
        material = bpy.data.materials.new(name)
        material.diffuse_color = colour
        material.use_nodes = True
        shader = material.node_tree.nodes.get("Principled BSDF")
        shader.inputs["Base Color"].default_value = colour
        shader.inputs["Roughness"].default_value = 0.81
        shader.inputs["Metallic"].default_value = metal
        mesh.materials.append(material)
    for face in list(mesh.polygons)[1:]:
        face.material_index = 1
    for i, metres in enumerate(travel):
        floor.location.y = metres
        floor.keyframe_insert(data_path="location", index=1, frame=scene.frame_start + i)
    action = floor.animation_data.action
    action.name = "Floor | measured travel"
    curve = action.layers[0].strips[0].channelbag(floor.animation_data.action_slot).fcurves[0]
    for key in curve.keyframe_points:
        key.interpolation = "LINEAR"
    scene.frame_set(scene.frame_current)


def main():
    if "--export-only" in sys.argv:
        wizard = bpy.data.objects["Wizard | the sun-reader"]
        rig = wizard.find_armature()
        export_game_mesh(wizard, rig)
        return
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0
    pattern = ClothMesh()
    skirt(pattern)
    doublet(pattern)
    mantle(pattern)
    build_limbs(pattern)
    build_head(pattern)
    build_instrument(pattern)
    build_plumage(pattern)
    build_drape(pattern)
    wizard = pattern.finish()
    rig = armature()
    wizard.parent = rig
    mod = wizard.modifiers.new("Body and cloth", "ARMATURE")
    mod.object = rig
    add_drape_bones(rig, wizard)
    rig.select_set(False)
    wizard.select_set(True)
    bpy.context.view_layer.objects.active = wizard
    studio()
    bpy.context.view_layer.update()
    author_performance(rig)
    key_iris(rig)
    key_hymn(rig)
    key_recovery(rig)
    author_gaits(rig)
    portrait_streamers(rig, list(wizard.data.materials))
    wizard_silk.key_gait_silk(rig)
    portrait_pose(rig)
    pin_hymn_stance(rig)
    bake_drape_actions(rig)
    movement_study(rig)
    study_floor(bpy.context.scene)
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "art/blender/wizard.blend"), compress=True)
    export_game_mesh(wizard, rig)


if __name__ == "__main__":
    main()
