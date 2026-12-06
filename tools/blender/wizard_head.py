"""The traveller's folded hood and chased bronze wayfarer's mask, in rest metres."""

from math import cos, exp, pi, sin, sqrt

TAU = 2 * pi
BONE = "head"


def spline(knots, t, loop=False):
    """A Catmull–Rom section through a set of measured cloth or metal profiles."""
    length = len(knots) if loop else len(knots) - 1
    s = (t % 1 if loop else min(max(t, 0), 1)) * length
    i = min(int(s), length - 1)
    f = s - i

    def at(j):
        return knots[j % len(knots)] if loop else knots[min(max(j, 0), length)]

    return tuple(
        b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * b - a - 3 * c + d)))
        for a, b, c, d in zip(at(i - 1), at(i), at(i + 1), at(i + 2))
    )


def grid(m, name, mat, rows, *, reverse=False, wrap=True):
    m.surface(name, mat, BONE, rows, wrap=wrap, flip=reverse)


# Seen from the front, the lip has a central arris, a shadow above each eye and
# slack cloth at the jaw. The rear of the hood is cut as two folding gores.
_RIGHT_LIP = [
    (0, -0.179, 1.896),
    (0.041, -0.165, 1.856),
    (0.080, -0.155, 1.819),
    (0.105, -0.145, 1.773),
    (0.108, -0.122, 1.712),
    (0.090, -0.121, 1.651),
    (0.050, -0.140, 1.601),
    (0, -0.151, 1.562),
]
_LIP = _RIGHT_LIP + [(-x, y, z) for x, y, z in _RIGHT_LIP[-2:0:-1]]
# Y behind opening, transverse and vertical scale, Z of centre, offset to the side.
_CUT = [
    (0, 1, 1, 1.73, 0),
    (0.008, 1.095, 1.055, 1.73, 0),
    (0.028, 1.23, 1.105, 1.728, -0.001),
    (0.065, 1.34, 1.16, 1.731, -0.004),
    (0.108, 1.42, 1.19, 1.735, -0.005),
    (0.154, 1.43, 1.16, 1.741, -0.005),
    (0.201, 1.32, 1.07, 1.750, -0.002),
    (0.248, 1.11, 0.865, 1.764, 0.005),
    (0.294, 0.84, 0.65, 1.774, 0.015),
    (0.337, 0.53, 0.42, 1.777, 0.029),
    (0.366, 0.24, 0.20, 1.766, 0.041),
    (0.391, 0.010, 0.010, 1.740, 0.047),
]


def hood_at(a, t):
    x, y, z = spline(_LIP, a, True)
    dy, w, h, cz, drift = spline(_CUT, t)
    angle = TAU * a
    # Long bias-cut folds gather into the rear peak. The hem carries a little
    # more cloth over the wearer's right shoulder.
    slack = sin(pi * t) ** 0.8
    fold = slack * (
        0.040 * cos(7 * angle + 1.5 * t) + 0.031 * cos(11 * angle - 1.7 * t) + 0.018 * sin(4 * angle - 0.4)
    )
    return (
        drift + x * w * (1 + fold),
        -0.148 + (y + 0.148) * (1 - t) + dy,
        cz + (z - 1.73) * h * (1 + fold) - slack * 0.007 * (sin(angle) + 0.5),
    )


def hood(m):
    n = 70

    def strip(name, mat, ts):
        grid(m, name, mat, [[hood_at(i / n, t) for i in range(n)] for t in ts])

    strip("Hood | rolled oxblood facing", "garnet", [i * 0.115 / 5 for i in range(6)])
    strip("Hood | woven selvedge", "brass", [0.115, 0.124])
    strip("Hood | folded crown and trailing liripipe", "wine", [0.124 + (1 - 0.124) * j / 28 for j in range(29)])
    # A continuous inner facing goes well behind the face so the opening has
    # real depth viewed from the side or with the head bowed.
    lining = []
    for depth, scale in [
        (0, 1),
        (0.004, 0.996),
        (0.012, 0.986),
        (0.035, 0.975),
        (0.065, 0.955),
        (0.094, 0.83),
        (0.113, 0.55),
        (0.126, 0.015),
    ]:
        row = []
        for i in range(n):
            x, y, z = hood_at(i / n, 0)
            row.append((x * scale, y + depth, 1.73 + (z - 1.73) * scale))
        lining.append(row)
    grid(m, "Hood | shadowed silk lining", "lining", lining, reverse=True)

    def cord(name, mat, points, radius, closed=False, taper=False):
        radii = [
            radius * (0.22 + 0.78 * sin(pi * i / (len(points) - 1)) ** 0.5) if taper else radius
            for i in range(len(points))
        ]
        m.tube(name, mat, BONE, points, radii, sides=6, closed=closed)

    cord("Hood | antique gold lip", "brass", [hood_at(i / n, 0.013) for i in range(n)], 0.0028, True)
    cord("Hood | fine couched thread", "gold", [hood_at(i / n, 0.091) for i in range(n)], 0.00125, True)

    # Herringbone embroidery along the broad front binding, with small breaks
    # between stitches that keep the rolled edge from reading as a metal ring.
    for i in range(56):
        a = i / 56
        ap = (i + 0.37) / 56
        bp = (i + 0.74) / 56
        pts = [hood_at(a, 0.028), hood_at(ap, 0.067), hood_at(bp, 0.028)]
        cord("Hood | gold herringbone", "brass", pts, 0.0011)

    def seam(name, mat, anchors, radius):
        count = 7 * (len(anchors) - 1)
        pts = [hood_at(*spline(anchors, i / count)) for i in range(count + 1)]
        cord(name, mat, pts, radius, taper=True)

    for side in [-1, 1]:
        seam(
            "Hood | back gore binding",
            "garnet",
            [
                (side * 0.055, 0.11),
                (side * 0.073, 0.38),
                (side * 0.087, 0.60),
                (side * 0.133, 0.81),
                (side * 0.224, 0.96),
            ],
            0.0036,
        )
        seam(
            "Hood | back gore pickstitch",
            "brass",
            [
                (side * 0.052, 0.13),
                (side * 0.070, 0.38),
                (side * 0.084, 0.60),
                (side * 0.130, 0.81),
                (side * 0.214, 0.95),
            ],
            0.00125,
        )
        # A single embroidered scroll in each rear quarter. At distance the
        # opposed vanes guide the eye toward the weighted tip of the hood.
        seam(
            "Hood | embroidered quill",
            "brass",
            [
                (side * 0.38, 0.40),
                (side * 0.296, 0.50),
                (side * 0.24, 0.63),
                (side * 0.232, 0.77),
                (side * 0.259, 0.89),
            ],
            0.0024,
        )
        for k in range(3):
            seam(
                "Hood | quill barbs",
                "garnet",
                [
                    (side * (0.34 - 0.020 * k), 0.46 + 0.084 * k),
                    (side * (0.325 - 0.023 * k), 0.51 + 0.074 * k),
                    (side * (0.28 - 0.021 * k), 0.54 + 0.079 * k),
                ],
                0.0036,
            )
    for a in [0, 0.5]:
        seam("Hood | crown seam", "garnet", [(a, 0.02), (a, 0.33), (a, 0.65), (a, 0.99)], 0.003)
    x, y, z = hood_at(0, 1)
    m.ellipsoid(
        "Hood | weighted bronze point",
        "brass",
        BONE,
        (x, y + 0.0005, z - 0.004),
        (0.008, 0.009, 0.013),
        segments=14,
        rings=8,
    )


# Measured mask section (z, width, fore-aft radius, centre y). The lower face
# tapers to a compact chin. Angular cheek planes are modelled into this shell.
_MASK = [
    (1.594, 0.021, 0.026, -0.092),
    (1.606, 0.040, 0.046, -0.089),
    (1.626, 0.060, 0.058, -0.081),
    (1.650, 0.078, 0.068, -0.073),
    (1.680, 0.088, 0.076, -0.068),
    (1.706, 0.093, 0.080, -0.067),
    (1.733, 0.096, 0.080, -0.065),
    (1.760, 0.095, 0.082, -0.064),
    (1.789, 0.092, 0.080, -0.064),
    (1.817, 0.082, 0.075, -0.061),
    (1.840, 0.062, 0.060, -0.058),
    (1.854, 0.032, 0.044, -0.056),
    (1.86, 0.004, 0.018, -0.054),
]


def section(z):
    if z <= _MASK[0][0]:
        return _MASK[0][1:]
    for low, high in zip(_MASK, _MASK[1:]):
        if z <= high[0]:
            t = (z - low[0]) / (high[0] - low[0])
            return tuple(a + (b - a) * t for a, b in zip(low[1:], high[1:]))
    return _MASK[-1][1:]


def modelling(x, z):
    def pad(cx, cz, sx, sz):
        return exp(-(((abs(x) - cx) / sx) ** 2) - ((z - cz) / sz) ** 2)

    # Relief measured forward from the shell; eyes are in actual recesses.
    return (
        0.011 * pad(0.059, 1.702, 0.029, 0.022)
        - 0.009 * pad(0.047, 1.751, 0.030, 0.014)
        + 0.009 * pad(0.038, 1.773, 0.034, 0.012)
        + 0.006 * pad(0.010, 1.652, 0.029, 0.014)
        + 0.006 * pad(0.008, 1.622, 0.028, 0.014)
    )


def face_y(x, z):
    width, depth, cy = section(z)
    front = sqrt(max(0, 1 - (x / width) ** 2))
    return cy - depth * front - modelling(x, z) * front**2


def face_mask(m):
    rows = []
    for k in range(44):
        z = _MASK[0][0] + (_MASK[-1][0] - _MASK[0][0]) * k / 43
        r, d, cy = section(z)
        row = []
        for j in range(52):
            a = TAU * j / 52
            x = r * sin(a)
            y = cy - d * cos(a) - modelling(x, z) * max(cos(a), 0) ** 2
            row.append((x, y, z))
        rows.append(row)
    grid(m, "Mask | hammered funerary bronze", "bronze", rows)

    def inlay(name, mat, xz, depth=0.002, radius=0.00125, taper=True):
        count = 4 * (len(xz) - 1)
        pts = [spline(xz, i / count) for i in range(count + 1)]
        pts = [(x, face_y(x, z) - depth, z) for x, z in pts]
        rs = [radius * (0.18 + 0.82 * sin(pi * i / count) ** 0.5) if taper else radius for i in range(count + 1)]
        m.tube(name, mat, BONE, pts, rs, sides=6)

    # A visor bent from a single sheet: its ivory central arris stands forward
    # of the hood. Below the bridge the metal curves back under itself to a point.
    # Successive transverse sections run from the ridge toward either cheek.
    keel = [
        (1.647, 0.0015, -0.188),
        (1.661, 0.006, -0.208),
        (1.682, 0.013, -0.223),
        (1.702, 0.021, -0.228),
        (1.722, 0.028, -0.220),
        (1.744, 0.028, -0.203),
        (1.760, 0.022, -0.185),
        (1.777, 0.016, -0.164),
        (1.792, 0.008, -0.151),
    ]

    def visor_point(side, row, u):
        z, width, ridge = row
        x = side * width * u
        # The tip of the visor comes clear of the mask, leaving a deep notch
        # below its overhang. At its root the flanks meet the underlying shell.
        cut = min(1, max(0, (z - 1.647) / 0.054))
        edge = face_y(x, z) - 0.0025
        edge = ridge + (edge - ridge) * (0.03 + 0.97 * cut)
        return (x, ridge + (edge - ridge) * u**1.17, z + u * 0.005 * cut)

    for side in [-1, 1]:
        for a, b, mat, title in [
            (0, 0.27, "ivory", "keel of carved bone"),
            (0.27, 0.34, "gold", "keel binding"),
            (0.34, 1, "brass", "cast visor flank"),
        ]:
            rows = [[visor_point(side, row, u) for u in [a, (a + b) * 0.5, b]] for row in keel]
            grid(m, "Mask | " + title, mat, rows, wrap=False, reverse=side < 0)
        # The short underside closes the projecting tip, silhouetting its hook.
    underside = [[visor_point(-1, row, 1), visor_point(1, row, 1)] for row in keel[:4]]
    grid(m, "Mask | underside of visor", "bronze", underside, reverse=True, wrap=False)

    def almond(name, mat, side, bounds, center, height, depth, camber):
        lo, hi = bounds
        bands = []
        for v in [-1, -0.55, 0, 0.55, 1]:
            row = []
            for i in range(25):
                u = i / 24
                x = side * (lo + (hi - lo) * u)
                shape = max(0.015, sin(pi * u)) ** 0.79
                z = center + 0.011 * u + 0.0018 * sin(pi * u) + v * height * shape
                y = face_y(x, z) - depth - camber * shape * (1 - v * v)
                row.append((x, y, z))
            bands.append(row)
        grid(m, name, mat, bands, reverse=side < 0, wrap=False)

    def chased_plate(name, mat, side, sections):
        # Each transverse section has an off-centre arris. The inner and outer
        # planes are built separately, so their hammered ridge catches a clean line.
        for u0, u1 in [(0, 0.59), (0.59, 1)]:
            rows = []
            for z, lo, hi, relief in sections:
                pts = []
                for j in range(5):
                    u = u0 + (u1 - u0) * j / 4
                    x = side * (lo + (hi - lo) * u)
                    h = relief * (u / 0.59 if u < 0.59 else (1 - u) / 0.41)
                    pts.append((x, face_y(x, z) - 0.0025 - h, z))
                rows.append(pts)
            grid(m, name, mat, rows, reverse=side < 0, wrap=False)

    for side in [-1, 1]:

        def marks(points):
            return [(side * x, z) for x, z in points]

        # The deep blue lacquer tapers to a mandible on each side. Bronze and
        # ivory exposed between the plates form a continuous birdlike T shape.
        chased_plate(
            "Mask | lapis malar plates",
            "enamel",
            side,
            [
                (1.621, 0.026, 0.028, 0.001),
                (1.638, 0.028, 0.049, 0.003),
                (1.657, 0.032, 0.063, 0.006),
                (1.677, 0.036, 0.074, 0.009),
                (1.696, 0.039, 0.082, 0.010),
                (1.705, 0.041, 0.087, 0.009),
                (1.720, 0.029, 0.090, 0.007),
                (1.732, 0.024, 0.091, 0.004),
                (1.739, 0.031, 0.088, 0.003),
            ],
        )
        inlay(
            "Mask | gold tear beneath the sun",
            "gold",
            marks([(0.026, 1.736), (0.033, 1.72), (0.043, 1.706), (0.037, 1.677), (0.027, 1.634)]),
            0.004,
            0.0024,
        )
        for k in range(3):
            inlay(
                "Mask | chased cheek scales",
                "brass",
                marks(
                    [
                        (0.077 - 0.004 * k, 1.718 - 0.014 * k),
                        (0.069 - 0.004 * k, 1.708 - 0.014 * k),
                        (0.055 - 0.004 * k, 1.701 - 0.014 * k),
                    ]
                ),
                0.012,
                0.0012,
            )
        almond("Mask | charcoal eye well", "ink", side, (0.016, 0.090), 1.733, 0.016, 0.008, 0.002)
        almond("Mask | sunlit eye aperture", "eye", side, (0.026, 0.081), 1.735, 0.0072, 0.012, 0.002)
        inlay(
            "Mask | cast brow",
            "brass",
            marks([(0.012, 1.746), (0.028, 1.761), (0.051, 1.767), (0.074, 1.762), (0.091, 1.754)]),
            0.014,
            0.0056,
        )
        inlay(
            "Mask | lower socket rim",
            "gold",
            marks([(0.023, 1.732), (0.040, 1.727), (0.061, 1.730), (0.082, 1.742)]),
            0.008,
            0.0017,
        )
        chased_plate(
            "Mask | crown of blue enamel",
            "enamel",
            side,
            [
                (1.765, 0.023, 0.027, 0.001),
                (1.775, 0.018, 0.058, 0.004),
                (1.785, 0.012, 0.076, 0.006),
                (1.798, 0.011, 0.078, 0.007),
                (1.809, 0.008, 0.069, 0.006),
                (1.821, 0.004, 0.055, 0.004),
                (1.834, 0.002, 0.041, 0.003),
                (1.845, 0.002, 0.020, 0.0015),
            ],
        )
        inlay(
            "Mask | rising solar ray",
            "gold",
            marks([(0.004, 1.783), (0.023, 1.796), (0.046, 1.803), (0.068, 1.811)]),
            0.009,
            0.0023,
        )
        inlay(
            "Mask | crest undercut",
            "brass",
            marks([(0.007, 1.774), (0.028, 1.782), (0.052, 1.784), (0.074, 1.788)]),
            0.008,
            0.0016,
        )
    # Five shadowed louvres in place of a mouth; each slit shows dark felt
    # below a raised metal lip. They narrow toward the sealed base of the mask.
    for k in range(5):
        z = 1.614 + 0.0095 * k
        width = 0.013 + 0.0035 * k
        for side in [-1, 1]:
            p = [(side * 0.002, z + 0.003), (side * width * 0.55, z), (side * width, z + 0.005)]
            inlay("Mask | shadowed breathing slot", "ink", p, 0.0032, 0.0027)
            inlay("Mask | fluted gilt chin", "brass", [(x, h - 0.0027) for x, h in p], 0.0035, 0.0013)

    def disk(name, material, z, rw, rh, off, relief):
        rings = []
        for r, h in [(1, 0), (0.87, 0.6), (0.63, 0.83), (0.001, 1)]:
            ring = []
            for i in range(40):
                a = TAU * i / 40
                x = rw * r * cos(a)
                zz = z + rh * r * sin(a)
                ring.append((x, face_y(x, zz) - off - relief * h, zz))
            rings.append(ring)
        grid(m, name, material, rings)

    disk("Mask | bezel of the eclipsed sun", "gold", 1.808, 0.015, 0.018, 0.008, 0.004)
    disk("Mask | dark solar disc", "bronze", 1.808, 0.0115, 0.014, 0.012, 0.004)
    disk("Mask | pinpoint of ivory", "ivory", 1.811, 0.0030, 0.0050, 0.016, 0.001)


def crown_feather(m):
    # A single rigid pennon on a hinged temple socket. The entire vane sweeps
    # backward in side view; its outer edge alone leaves the silhouette head-on.
    centerline = [
        (0.111, -0.119, 1.798),
        (0.135, -0.088, 1.840),
        (0.151, -0.039, 1.880),
        (0.165, 0.022, 1.921),
        (0.181, 0.087, 1.956),
        (0.197, 0.157, 1.977),
    ]

    def point(t, u):
        x, y, z = spline(centerline, t)
        width = 0.024 * (max(0, sin(pi * t)) ** 0.85) + 0.0003
        # Asymmetric vanes with a shallow fold running along the shaft. Their
        # saw-cut inner margin lets light through instead of painting stripes.
        if u < 0:
            width *= 1.28
            notch = max(0, cos(2 * pi * (t * 8.8 - 0.1))) ** 9
            width *= 1 - 0.32 * notch
        return (x + width * (-u * 0.62 + 0.30 * (1 - abs(u))), y - width * u * 0.58, z + width * u * 0.76)

    def reverse_point(t, u):
        x, y, z = point(t, u)
        # Carved ivory is convex on the outside and bronze-backed under the shaft.
        # Both faces share a knife edge at the margins.
        thickness = 0.0045 * (1 - abs(u)) * max(0, sin(pi * t)) ** 0.68
        return (x - thickness * 0.76, y + thickness * 0.45, z - thickness * 0.42)

    grid(
        m,
        "Crown | bronze reverse of flight blade",
        "brass",
        [[reverse_point(i / 56, u) for u in [-1, -0.55, 0, 0.55, 1]] for i in range(57)],
        wrap=False,
    )
    for a, b in [(-1, -0.09), (0.09, 1)]:
        grid(
            m,
            "Crown | carved ivory flight blade",
            "ivory",
            [[point(i / 80, u) for u in [a, (a + b) * 0.5, b]] for i in range(81)],
            reverse=True,
            wrap=False,
        )
    grid(
        m,
        "Crown | bronze feather spine",
        "brass",
        [[point(i / 80, u) for u in [-0.09, 0, 0.09]] for i in range(81)],
        reverse=True,
        wrap=False,
    )
    for u in [-1, 1]:
        pts = [point(i / 80, u) for i in range(81)]
        m.tube(
            "Crown | feather rim",
            "gold",
            BONE,
            pts,
            [0.0004 + 0.0011 * sin(pi * i / 80) ** 0.7 for i in range(81)],
            sides=6,
        )
    for i in range(1, 11):
        u = i / 12
        for side in [-1, 1]:
            path = [point(u + 0.052 * t, side * (0.13 + 0.69 * t)) for t in [0, 0.25, 0.5, 0.75, 1]]
            m.tube(
                "Crown | chased vane flutes",
                "brass",
                BONE,
                path,
                [0.00065, 0.00085, 0.00078, 0.00054, 0.0002],
                sides=5,
            )
    m.ellipsoid(
        "Crown | hinged temple rosette", "brass", BONE, centerline[0], (0.014, 0.017, 0.021), segments=20, rings=12
    )
    x, y, z = centerline[0]
    m.ellipsoid(
        "Crown | enamel rivet",
        "enamel",
        BONE,
        (x + 0.009, y - 0.008, z + 0.001),
        (0.008, 0.010, 0.011),
        segments=18,
        rings=10,
    )


def build_head(m):
    hood(m)
    face_mask(m)
    crown_feather(m)
