"""The falcon mantle: a pinned fan of overlapping, crowned flight feathers."""

from math import cos, pi, sin, tau

from mathutils import Vector

# Head to trailing edge of each transverse batten, in the folded mantle.
# The leading edge doubles back at the elbow; the wrist nestles near the pin.
BATTENS = (
    ("quill.yoke", (-0.166, -0.078, 1.53), (-0.145, 0.102, 1.462)),
    ("quill.elbow", (-0.378, -0.055, 1.343), (-0.335, 0.145, 1.237)),
    ("quill.wrist", (-0.192, -0.079, 1.547), (-0.193, 0.120, 1.473)),
)


def plate_label(row, i):
    return f"quill.{row.lower()}.{i + 1:02}"


def feather(m, row, i, root, tip, normal, width):
    root, tip, normal = map(Vector, (root, tip, normal))
    normal.normalize()
    # The vane bends over the shoulder, then drops and sweeps back over the elbow.
    span = (root - tip).length
    ctrl1 = root + normal * (0.27 * span) + Vector((-0.09 * span, 0.045 * span, 0.025 * span))
    ctrl2 = tip + Vector((-0.028 * span, -0.045 * span, 0.34 * span))

    def point(t):
        u = 1 - t
        return u**3 * root + 3 * u * u * t * ctrl1 + 3 * u * t * t * ctrl2 + t**3 * tip

    def section(t):
        u = 1 - t
        tangent = (u * u * (ctrl1 - root) + 2 * t * u * (ctrl2 - ctrl1) + t * t * (tip - ctrl2)).normalized()
        across = tangent.cross(normal).normalized()
        return across, across.cross(tangent).normalized()

    def edge(t, side):
        # Flight vanes have two closely spaced cuts on one edge. The coverts
        # have a single smaller nick. Each cut physically interrupts the outline.
        cuts = (0.64 + 0.017 * cos(i * 7.1 + side), 0.82 + 0.021 * sin(i * 3.1 - side))
        bite = 0
        for j, cut in enumerate(cuts if row == "Flight" else cuts[1:]):
            if side * (-1 if (i + j) % 2 else 1) > 0:
                bite += 0.40 * max(0, 1 - abs(t - cut) / 0.029)
        return width * (0.022 + sin(pi * t) ** 0.63) * (0.87 if side < 0 else 1.14) * (1 - bite)

    def pos(t, v, h=0):
        across, out = section(t)
        lateral = v * edge(t, 1 if v > 0 else -1)
        crown = width * (0.10 + 0.20 * sin(pi * t)) * (1 - abs(v) ** 1.3) * sin(pi * t) ** 0.5
        curl = width * 0.06 * v * v * sin(pi * t * 1.8 + 0.4 * i)
        return point(t) + across * lateral + out * (crown + curl + h)

    cols = (-1, -0.65, -0.18, 0, 0.18, 0.65, 1)
    ts = sorted(
        set(
            [j / 24 for j in range(25)]
            + [
                max(0, min(1, cut + d))
                for side in (-1, 1)
                for cut in (0.64 + 0.017 * cos(i * 7.1 + side), 0.82 + 0.021 * sin(i * 3.1 - side))
                for d in (-0.029, 0, 0.029)
            ]
        )
    )
    name = f"Falcon mantle | {row} {i + 1:02}"
    front = [[pos(t, v) for v in cols] for t in ts]
    mat = "ink" if row == "Flight" else "lining"
    # A continuous almond section closes across the two edges, allowing a lit
    # crown on one side and a shadowed, nearly flat reverse on the other.
    inner = (-0.65, 0, 0.65)
    closed = [
        face + [pos(t, v, -0.006 * sin(pi * t) ** 0.5) for v in reversed(inner)] for face, t in zip(front, ts)
    ]
    m.surface(name, mat, plate_label(row, i), closed)
    # One lip of the quill carries an enamel sheen, with a narrow broken brass shaft.
    ts2 = [0.025 + j * 0.90 / 22 for j in range(23)]
    m.surface(
        name + " | leading vane",
        "enamel" if row == "Flight" else "wine",
        plate_label(row, i),
        [[pos(t, v, 0.0006) for v in (-0.92, -0.65, -0.35)] for t in ts2],
        wrap=False,
    )
    shaft = [pos(t, 0, 0.0011) for t in ts2]
    m.tube(
        name + " | quill",
        "bronze" if row == "Flight" else "brass",
        plate_label(row, i),
        shaft,
        [(0.0006 + 0.0028 * (1 - t) ** 1.5) * (1 if row == "Flight" else 0.74) for t in ts2],
        7,
    )

    # The concave side is seen throughout the chase view during a hymn.
    # Raised hyporachises and underwing flashes catch light on the reverse.
    def underside(t, v, d=0):
        base = pos(t, v)
        out = section(t)[1]
        return base - out * (0.008 * sin(pi * t) ** 0.5 + d)

    rev_ts = [0.065 + j * 0.85 / 20 for j in range(21)]
    m.surface(
        name + " | reverse vane",
        "verdigris" if row == "Flight" else "bronze",
        plate_label(row, i),
        [[underside(t, v, 0.0010) for v in (0.45, 0.60, 0.75)] for t in rev_ts],
        wrap=False,
        flip=True,
    )
    m.tube(
        name + " | reverse quill",
        "brass",
        plate_label(row, i),
        [underside(t, 0, 0.0014) for t in rev_ts],
        [0.0006 + 0.0022 * (1 - t) for t in rev_ts],
        7,
    )
    for side in (-1, 1):
        for t in (0.37, 0.57, 0.74):
            vcoords = [j / 8 for j in range(9)]
            m.surface(
                name + " | lower chevron",
                "bronze" if t != 0.57 or i % 2 else "silk",
                plate_label(row, i),
                [
                    [underside(t + v * 0.11 + h * (1 - v), side * (0.06 + v * 0.79), 0.0019) for v in vcoords]
                    for h in (0, 0.011)
                ],
                wrap=False,
                flip=side > 0,
            )
    # Small, irregular herringbone markings follow the outer vane's camber.
    for k in range(3):
        base = 0.36 + k * 0.127 + 0.017 * sin(i * 2.3)
        for sign in (-1, 1):

            def barb(v, d, base=base, sign=sign):
                return pos(base + v * 0.13 + d * (1 - v), sign * (0.11 + 0.72 * v), 0.0012)

            color = ("brass" if k == 0 and i % 3 == 0 else "verdigris") if row == "Flight" else "bronze"
            if row == "Flight" and k == 2 and i in (1, 5, 8) and sign == 1:
                color = "ivory"
            m.surface(
                name + " | vane marking",
                color,
                plate_label(row, i),
                [[barb(v / 6, d) for v in range(7)] for d in (0, 0.010)],
                wrap=False,
                flip=sign < 0,
            )


def feather_specs():
    # The tips have distinct lengths, even in projection from the chase camera.
    # Numbered from breast round to back. A pencil of daylight shows between them.
    tips = [
        (-0.291, -0.216, 1.300),
        (-0.345, -0.185, 1.244),
        (-0.393, -0.140, 1.183),
        (-0.441, -0.074, 1.132),
        (-0.482, 0.010, 1.087),
        (-0.505, 0.099, 1.051),
        (-0.503, 0.205, 1.042),
        (-0.456, 0.270, 1.085),
        (-0.380, 0.292, 1.144),
    ]
    for i, t in enumerate(tips):
        q = i / (len(tips) - 1)
        a = -0.79 - 1.67 * q
        n = (sin(a), -cos(a), 0.28)
        root = (0.204 * sin(a), -0.125 * cos(a), 1.548 - 0.009 * cos(q * pi))
        yield ("Flight", i, root, t, n, 0.039 + 0.008 * sin(q * pi))
    # A second, shorter rank conceals the leather sockets and gives a scalloped
    # shoulder mass above the much more isolated primary tips.
    for i in range(7):
        q = i / 6
        a = -0.86 - 1.61 * q
        root = (0.160 * sin(a), -0.110 * cos(a), 1.568 - 0.005 * cos(q * pi))
        t = tips[i + 1]
        dest = (
            0.68 * t[0] + 0.32 * root[0] + 0.026 * sin(a),
            0.68 * t[1] + 0.32 * root[1] - 0.028 * cos(a),
            0.68 * t[2] + 0.32 * root[2] + 0.031,
        )
        yield ("Covert", i, root, dest, (sin(a), -cos(a), 0.39), 0.041)


def underwing(m):
    # A continuous, folded sail between the two ranks. The rolled edge, biased
    # seams and fabric all share the rib weights, including at the fold.
    ribs = [(Vector(head), Vector(tail)) for _, head, tail in BATTENS]

    def section(i, v):
        head, tail = ribs[i]
        return head.lerp(tail, v) + Vector((-0.007 * sin(pi * v), 0, 0.009 * sin(pi * v)))

    def spine_skin(points, weights):
        def at(pos):
            nearest = min(points, key=lambda p: (Vector(p) - Vector(pos)).length_squared)
            return weights(nearest)

        return at

    def patch_points(uv, depth):
        positions = []
        weights = {}
        for u, v in uv:
            leg = min(int(u), 1)
            t = u - leg
            p = section(leg, v).lerp(section(leg + 1, v), t) + Vector((0, depth * 0.74, depth * 0.70))
            p.x -= 0.012 * sin(pi * t) * sin(pi * v)
            pos = tuple(p)
            positions.append(pos)
            weights[pos] = {BATTENS[leg][0]: 1 - t, BATTENS[leg + 1][0]: t}
        return positions, weights.__getitem__

    us = [j / 12 for j in range(25)]
    vs = [j / 10 for j in range(11)]
    for reverse, depth, material in ((False, -0.0025, "ink"), (True, 0.0025, "ink")):
        positions, weights = patch_points([(u, v) for u in us for v in vs], depth)
        rows = [positions[i : i + len(vs)] for i in range(0, len(positions), len(vs))]
        m.surface("Flight mantle | bellows silk", material, weights, rows, wrap=False, flip=reverse)
    # The shorter secondaries sheet the underwing like flexible brigandine.
    # Their top edges share the leading spar and the points break up the trailing
    # edge. Feathers and stays use the same two adjacent batten weights.
    for j in range(12):
        u0 = 0.055 + j * 0.158
        w = 0.18 if j < 8 else 0.156
        rows = 17
        col = (-1, -0.5, 0, 0.5, 1)
        uv = []
        depths = []
        for k in range(rows):
            t = k / (rows - 1)
            width = w * (0.015 + sin(pi * t) ** 0.65)
            for x in col:
                u = min(2, max(0, u0 + 0.19 * t + width * x * 0.56))
                v = 0.075 + (0.90 + 0.24 * sin(j * pi / 13)) * t
                uv.append((u, v))
                depths.append(0.012 + 0.006 * (1 - abs(x)) + 0.004 * sin(pi * t) + 0.00037 * (11 - j))
        verts = []
        assigns = {}
        for sample, d in zip(uv, depths):
            pts, weights = patch_points([sample], d)
            verts.extend(pts)
            assigns[pts[0]] = weights(pts[0])
        m.surface(
            "Fanned underwing | secondary plates",
            "enamel" if j % 3 == 1 else "ink",
            assigns.__getitem__,
            [verts[k : k + len(col)] for k in range(0, len(verts), len(col))],
            wrap=False,
        )
        shaft = verts[2::5]

        m.tube(
            "Fanned underwing | chased midrib",
            "brass" if j % 3 == 0 else "verdigris",
            spine_skin(shaft, assigns.__getitem__),
            shaft,
            [0.0005 + 0.0024 * (1 - k / (rows - 1)) for k in range(rows)],
            7,
        )
    for v, mat, width in (
        (0, "bronze", 0.011),
        (0.07, "brass", 0.003),
        (0.71, "verdigris", 0.002),
        (1, "leather", 0.007),
    ):
        pts, weights = patch_points([(u, v) for u in us], -0.002)

        # The ring of vertices of each rib strand inherits the weights at its spine.
        m.tube("Folded wing | bound spar", mat, spine_skin(pts, weights), pts, width, 8)
    for i, (_, head, tail) in enumerate(BATTENS):
        bone = BATTENS[i][0]
        pts = [section(i, v) for v in vs]
        m.tube("Flight mantle | transverse stay", "bronze", bone, pts, 0.005, 7)
        m.ellipsoid("Flight mantle | knuckle", "brass", bone, head, (0.018, 0.014, 0.016), 16, 10)


def build_plumage(m):
    underwing(m)
    for args in feather_specs():
        feather(m, *args)
    # The stud is mounted on an oblique shield, visible across the front quarter.
    center = Vector((-0.232, -0.084, 1.529))
    normal = Vector((-0.65, -0.42, 0.63)).normalized()
    ex = Vector((normal.y, -normal.x, 0)).normalized()
    ey = normal.cross(ex).normalized()

    def face(a, r, h):
        return center + 0.037 * r * cos(a) * ex + 0.044 * r * sin(a) * ey + h * normal

    n = 36
    rows = [
        [face(tau * j / n, r, h) for j in range(n)]
        for r, h in ((0.04, 0.009), (0.56, 0.010), (0.91, 0.007), (1, 0))
    ]
    m.surface("Falcon pin | granulated shield", "bronze", "chest", rows, flip=True)
    for r, h, w, mat in ((0.93, 0.002, 0.0026, "gold"), (0.56, 0.011, 0.0027, "brass")):
        m.tube("Falcon pin | bezel", mat, "chest", [face(tau * j / n, r, h) for j in range(n)], w, 7, True)
    for j in range(8):
        a = tau * j / 8
        m.tube(
            "Falcon pin | star",
            "gold",
            "chest",
            [face(a, r, 0.011) for r in (0.27, 0.56, 0.74)],
            [0.0030, 0.0021, 0.0006],
            6,
        )
