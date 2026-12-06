"""Tailored sleeves, travelling gloves and welted field boots, in Blender rest space."""

from math import cos, exp, pi, sin, tau


def rings(point, section, count=32):
    return [[point(tau * i / count, v) for i in range(count)] for v in section]


def interpolate(rows, z):
    for (za, *a), (zb, *b) in zip(rows, rows[1:]):
        if z <= zb:
            t = min(1, max(0, (z - za) / (zb - za)))
            return [x + (y - x) * t for x, y in zip(a, b)]
    return rows[-1][1:]


def hinge(top, base, center, span):
    def weights(pos):
        t = min(1, max(0, 0.5 + (pos[2] - center) / span))
        t = t * t * (3 - 2 * t)
        return {top: t, base: 1 - t}

    return weights


def gloves(m, sign, joint):
    x, y = sign * 0.225, -0.010
    # Four knuckles across the long axis of the hanging hand, the thumb turned in.
    m.ellipsoid("Glove | palm", "leather", joint, (x, y, 0.927), (0.029, 0.041, 0.064), 24, 18)
    for digit, (dy, length) in enumerate([(-0.029, 0.064), (-0.010, 0.073), (0.009, 0.068), (0.027, 0.056)]):
        z = 0.906 - 0.010 * (digit / 3) ** 2

        def finger(a, t):
            rad = (0.011 if digit < 3 else 0.0095) * (0.85 + 0.17 * sin(pi * t) - 0.26 * t)
            # Rounded fingertips tuck toward the palm, with the knuckle slightly raised.
            rad *= min(1, 0.21 + 7.1 * (1 - t))
            return (
                x + sign * (0.001 + 0.008 * sin(pi * t) - 0.017 * t * t + rad * sin(a)),
                y + dy + 0.004 * t - rad * cos(a),
                z - length * t,
            )

        m.surface(
            "Glove | finger", "leather", joint, rings(finger, [1 - i / 10 for i in range(11)], 12), flip=sign < 0
        )
        # The back seam follows the leather finger stall.
        m.tube("Glove | finger seams", "bronze", joint, [finger(pi * 0.52, t / 8) for t in range(7)], 0.001, 5)
    pts = [
        (x - sign * 0.009, y - 0.023, 0.946),
        (x - sign * 0.017, y - 0.041, 0.932),
        (x - sign * 0.017, y - 0.052, 0.908),
        (x - sign * 0.011, y - 0.054, 0.894),
        (x - sign * 0.006, y - 0.051, 0.888),
    ]
    m.tube("Glove | thumb", "leather", joint, pts, [0.014, 0.014, 0.012, 0.009, 0.0035], 12)
    for i in range(3):
        dy = (i - 1) * 0.013
        m.tube(
            "Glove | raised points",
            "bronze",
            joint,
            [
                (x + sign * (0.026 - 0.003 * abs(i - 1)), y + dy * v, 0.946 - 0.041 * v)
                for v in (0, 0.25, 0.5, 0.75, 1)
            ],
            [0.0008, 0.0018, 0.002, 0.0017, 0.0006],
            6,
        )


def sleeve(m, sign, side):
    upper, fore = "upper" + side, "fore" + side
    weight = hinge(upper, fore, 1.22, 0.128)
    # Radius swells below the shoulder and gathers into a fitted forearm and glove.
    profile = [
        (0.965, 0.224, 0.038, 0.039),
        (1.005, 0.226, 0.040, 0.043),
        (1.085, 0.224, 0.047, 0.047),
        (1.155, 0.218, 0.057, 0.055),
        (1.20, 0.213, 0.070, 0.064),
        (1.238, 0.210, 0.072, 0.071),
        (1.295, 0.209, 0.083, 0.077),
        (1.375, 0.205, 0.091, 0.088),
        (1.443, 0.197, 0.081, 0.080),
        (1.493, 0.189, 0.063, 0.061),
        (1.525, 0.184, 0.025, 0.029),
    ]

    def cloth(a, z, d=0):
        cx, rx, ry = interpolate(profile, z)
        ease = min(1, max(0, (z - 1.12) / 0.13))
        fold = (0.002 + 0.006 * ease) * cos(7 * a + 7 * z + 0.4 * sin(a)) + 0.003 * ease * sin(3 * a - z * 22)
        return (sign * (cx + (rx + fold + d) * sin(a)), -(ry + fold + d) * cos(a), z)

    zvals = sorted(set([v[0] for v in profile] + [0.965 + i * 0.56 / 32 for i in range(33)]))
    m.surface("Sleeve | gathered wool", "wine", weight, rings(cloth, zvals, 40), flip=sign < 0)

    # A quilted, close-fitting cuff protects the loose sleeve from travel wear.
    def cuff(a, t, d=0):
        z = 0.972 + 0.149 * t + (0.012 * t) * sin(a) + 0.004 * cos(a + 0.3)
        return cloth(a, z, 0.005 + 0.003 * sin(pi * t) + d)

    m.surface("Gauntlet | cuff", "ink", fore, rings(cuff, [i / 12 for i in range(13)], 40), flip=sign < 0)
    for t, r, mat in [
        (0, 0.003, "leather"),
        (0.09, 0.002, "brass"),
        (0.86, 0.002, "brass"),
        (1, 0.0035, "leather"),
    ]:
        m.tube("Gauntlet | turned edges", mat, fore, rings(cuff, [t], 40)[0], r, 7, True)
    for base in (0, pi / 2, pi, 3 * pi / 2):
        for direction in (-1, 1):
            m.tube(
                "Gauntlet | quilted diagonal",
                "verdigris",
                fore,
                [
                    cuff(base + direction * t * pi * 0.50, 0.14 + 0.65 * t, 0.0012)
                    for t in [i / 12 for i in range(13)]
                ],
                0.0016,
                6,
            )
    # A pair of fittings on the outer wrist. One bears a domed stone.
    x, y, z = cuff(pi / 2, 0.48, 0.0025)
    m.ellipsoid("Wrist fitting", "brass", fore, (x, y, z), (0.010, 0.023, 0.028), 20, 12)
    m.ellipsoid(
        "Wrist fitting | stone",
        "enamel" if sign > 0 else "bronze",
        fore,
        (x + sign * 0.007, y, z),
        (0.007, 0.016, 0.021),
        20,
        12,
    )
    for t in (1.187, 1.211):
        m.tube("Sleeve | gathered seam", "garnet", weight, rings(cloth, [t], 40)[0], 0.0033, 6, True)
    gloves(m, sign, fore)


ANKLE_Y, ANKLE_Z = 0.010, 0.105
LAST_AT_WELT = (0.071, 0.216, 0.074)
SOLE_LAYERS = ((0.010, -0.004), (0.013, 0.003), (0.020, 0.005), (0.027, 0.005), (0.032, 0.002))


def boot_sole(sign):
    """The bottom and welt rings, also used to place the heel and roll onto the toe."""
    width, fore, heel = LAST_AT_WELT

    def point(a, layer):
        z, d = SOLE_LAYERS[layer]
        c = cos(a)
        toe = max(0, c)
        x = (width + d) * (1 - 0.19 * toe) * sin(a) - 0.007 * toe**3
        return (
            sign * (0.095 + x),
            -(fore + d if c > 0 else heel + d) * c,
            z + 0.018 * toe**4 * exp(-(((0.032 - 0.040) / 0.070) ** 2)),
        )

    return rings(point, range(len(SOLE_LAYERS)), 40)


def boot(m, sign, side):
    thigh, shin = "thigh" + side, "shin" + side
    skin = hinge(thigh, shin, 0.47, 0.14)
    foot = "foot" + side
    ankle = hinge(shin, foot, ANKLE_Z + 0.019, 0.106)
    cx = 0.095

    def hose(a, z):
        radius = interpolate(
            [
                (0.265, 0.046, 0.049),
                (0.375, 0.061, 0.066),
                (0.46, 0.062, 0.063),
                (0.54, 0.069, 0.071),
                (0.7, 0.08, 0.085),
                (0.89, 0.091, 0.098),
                (0.955, 0.086, 0.097),
            ],
            z,
        )
        return sign * (cx + radius[0] * sin(a)), 0.009 - radius[1] * cos(a), z

    m.surface(
        "Hose | worsted wool",
        "felt",
        skin,
        rings(hose, [0.265 + i * 0.590 / 20 for i in range(21)], 28),
        flip=sign < 0,
    )
    # A boot last at successive heights; the pointed, slightly upturned toe tapers
    # in plan, and the higher arch gathers close against the front of the ankle.
    profile = [
        (0.018, 0.071, 0.214, 0.073),
        (0.032, *LAST_AT_WELT),
        (0.050, 0.071, 0.211, 0.074),
        (0.065, 0.067, 0.195, 0.073),
        (0.083, 0.065, 0.151, 0.071),
        (0.106, 0.059, 0.095, 0.067),
        (0.130, 0.053, 0.064, 0.063),
        (0.155, 0.052, 0.059, 0.062),
        (0.180, 0.051, 0.055, 0.060),
        (0.235, 0.052, 0.056, 0.062),
        (0.30, 0.061, 0.064, 0.073),
        (0.35, 0.064, 0.066, 0.072),
        (0.377, 0.062, 0.063, 0.068),
    ]

    def last(a, z, d=0):
        width, front, heel = interpolate(profile, z)
        c = cos(a)
        toe = max(0, c)
        r = front if c > 0 else heel
        x = (width + d) * (1 - 0.19 * toe) * sin(a) - 0.007 * toe**3
        height = z + 0.018 * toe**4 * exp(-(((z - 0.040) / 0.070) ** 2))
        return sign * (cx + x), -(r + d) * c, height

    m.surface("Boot | waxed calf vamp", "leather", ankle, rings(last, [v[0] for v in profile], 40), flip=sign < 0)
    # A closed, layered sole with a stitched welt and a shadow under the heel.
    rows = boot_sole(sign)
    m.surface("Boot | stacked sole", "felt", foot, rows, flip=sign < 0)
    face = tuple(range(40))[::-1] if sign > 0 else tuple(range(40))
    m.patch("Boot | tread", "felt", foot, rows[0], [face])
    m.tube("Boot | leather welt", "bronze", foot, rows[-1], 0.0028, 6, True)

    # Rolled shaft, asymmetric folded top and the two working ankle straps.
    def rim(a, t):
        return last(a, 0.314 + 0.045 * t + 0.012 * sin(a) * t, 0.003 + 0.006 * sin(pi * t))

    m.surface("Boot | turned shaft", "bronze", shin, rings(rim, [i / 8 for i in range(9)]), flip=sign < 0)
    for t in (0.02, 0.94):
        m.tube("Boot | cuff piping", "leather", shin, rings(rim, [t])[0], 0.003, 7, True)
    for z0, tilt in ((0.126, 0.015), (0.209, -0.012)):

        def strap(a, t):
            return last(a, z0 + 0.026 * t + tilt * cos(a + 0.7), 0.003 + 0.002 * sin(pi * t))

        m.surface("Boot | strapping", "lining", ankle, rings(strap, [0, 0.25, 0.75, 1]), flip=sign < 0)
        x, y, z = strap(1.34, 0.5)
        m.ellipsoid("Boot | buckle", "brass", ankle, (x, y, z), (0.008, 0.013, 0.014), 16, 10)
    for s in (-1, 1):
        pts = [last(s * (0.19 + 0.99 * t), 0.072 + 0.033 * t, 0.0016) for t in [i / 14 for i in range(15)]]
        m.tube("Boot | toe cap stitching", "bronze", foot, pts, 0.0021, 6)


def build_limbs(m):
    for sign, side in ((-1, ".L"), (1, ".R")):
        sleeve(m, sign, side)
        boot(m, sign, side)
