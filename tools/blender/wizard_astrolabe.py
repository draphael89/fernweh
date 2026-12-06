"""The sun-reader's suspended instrument. Dimensions are in metres in Blender space."""

from math import sin, cos, pi, tau, radians

PIVOT = (0.315, 0.16, 1.68)
FRAME = "orrery"
AXLE = "star"


LEAVES = 7


def dial_point(a, r, depth):
    return (PIVOT[0] + r * cos(a), PIVOT[1] + depth, PIVOT[2] + r * sin(a))


def iris_joint(j):
    return f"iris.{j:02d}"


def add_iris_bones(data):
    for j in range(LEAVES):
        a = tau * j / LEAVES
        blade = data.edit_bones.new(iris_joint(j))
        blade.head = dial_point(a, 0.091, 0)
        blade.tail = dial_point(a, 0.056, 0)
        blade.parent = data.edit_bones[AXLE]


def key_iris(rig):
    from mathutils import Quaternion

    # A mechanical dwell while the fan loads, then the iris trips, overshoots and seats.
    # Both faces share the axle to keep the aperture open from front and chase cameras.
    for j in range(LEAVES):
        b = rig.pose.bones[iris_joint(j)]
        orient = b.bone.matrix_local.to_quaternion()
        for frame, angle in ((1, 0), (6, 0), (10, -3), (16, 19), (23, 58), (28, 54), (34, 56), (37, 56)):
            b.rotation_quaternion = orient.inverted() @ Quaternion((0, 1, 0), radians(angle)) @ orient
            b.keyframe_insert(data_path="rotation_quaternion", frame=frame, group="Eclipse aperture")


def build_occluder(m):
    # A double-faced seven-leaf shutter in an open barrel. At rest the overlapping
    # blued-steel blades nearly meet. Their individual pivots uncover the lamp when keyed.
    m.ellipsoid("Heart of the eclipse", "corona", AXLE, PIVOT, (0.071, 0.026, 0.071), 32, 18)
    for side in (-1, 1):

        def rim(r, depth):
            return [dial_point(tau * k / 70, r, side * depth) for k in range(70)]

        m.surface(
            "Aperture barrel",
            "bronze",
            AXLE,
            [
                rim(r, y)
                for r, y in ((0.077, 0.043), (0.078, 0.050), (0.096, 0.050), (0.105, 0.040), (0.105, 0.006))
            ],
            flip=side > 0,
        )
        m.tube("Aperture | hairline bezel", "gold", AXLE, rim(0.077, 0.05), 0.0017, 6, True)
        for j in range(LEAVES):
            a = tau * j / LEAVES
            bone = iris_joint(j)

            # Each leaf sweeps a logarithmic-looking arc. The slight progressive
            # rise across the leaf puts its cutting edge over its clockwise neighbour.
            def blade(t, v):
                radius = 0.005 + 0.091 * t
                theta = a - 0.61 * (1 - t) ** 1.3 + v * (tau / LEAVES + 0.081)
                height = 0.031 + 0.005 * (1 - t) ** 2 + 0.004 * v + 0.0018 * sin(pi * v)
                return dial_point(theta, radius, side * height)

            rows = [[blade(k / 16, l / 6) for l in range(7)] for k in range(17)]
            m.surface("Shutter | carbon-blued steel", "umbra", bone, rows, wrap=False, flip=side < 0)
            path = [blade(k / 18, 0.015) for k in range(2, 18)]
            m.tube("Shutter | honed arris", "bronze", bone, path, 0.00115, 6)
            p = dial_point(a, 0.091, side * 0.052)
            m.ellipsoid("Aperture | cam bearing", "brass", AXLE, p, (0.006, 0.003, 0.006), 12, 8)
        # A small dark transit crosses the luminous disc just off axis.
        # Seen through the open iris it leaves a crescent around its upper edge.
        m.ellipsoid(
            "Lamp | transit", "enamel", AXLE, dial_point(0.74, 0.027, side * 0.024), (0.017, 0.007, 0.017), 20, 12
        )
        # The inner lamp has a fixed meridian cage which appears through the moving opening.
        for a in (0.64, 2.44, 4.42):
            path = [
                dial_point(a + 0.37 * sin(pi * k / 12), 0.012 + 0.057 * k / 12, side * (0.027 - 0.012 * k / 12))
                for k in range(13)
            ]
            m.tube("Lamp | coronal filigree", "gold", AXLE, path, 0.0021, 6)


def build_instrument(m):
    # An open cast crescent with a deep, patinated web and a polished cutting edge.
    # Its plane leans out over the shoulder. The gap faces the wearer's head.
    def point(a, r, relief=0):
        return (
            PIVOT[0] + r * cos(a),
            PIVOT[1] - relief + 0.22 * r * cos(a) + 0.075 * r * sin(a),
            PIVOT[2] + r * sin(a),
        )

    def arc(name, material, bone, lo, hi, radius, thickness, relief=0, n=48):
        angles = [radians(lo + (hi - lo) * i / n) for i in range(n + 1)]
        m.tube(name, material, bone, [point(a, radius, relief) for a in angles], thickness, 7)

    def sickle(lo, hi, radii, width, name, material):
        strips = [[] for _ in range(6)]
        rings = 70
        for i in range(rings + 1):
            t = i / rings
            a = radians(lo + (hi - lo) * t)
            radius = radii(t)
            taper = 0.035 + 0.965 * sin(pi * t) ** 0.67
            inner = radius - width * taper
            outer = radius + 0.002 * taper
            crown = (inner + outer) * 0.5
            for strip, (r, depth) in zip(
                strips,
                [
                    (inner, 0.002),
                    (inner, 0.009 * taper + 0.002),
                    (crown, 0.016 * taper + 0.002),
                    (outer, 0.006 * taper),
                    (outer, -0.006 * taper),
                    (inner, -0.005 * taper),
                ],
            ):
                strip.append(point(a, r, depth))
        for i, mat in enumerate(("brass", material, "gold", "brass", "bronze", "bronze")):
            m.surface(name, mat, FRAME, [strips[i], strips[(i + 1) % 6]], wrap=False)
        for index, mat in ((1, "gold"), (2, "brass")):
            m.tube(name + " | raised arris", mat, FRAME, strips[index], 0.002, 6)

    sickle(-123, 113, lambda t: 0.34 + 0.018 * sin(pi * t), 0.064, "Meridian | cast sickle", "brass")
    sickle(119, 154, lambda t: 0.341 + 0.006 * sin(pi * t), 0.026, "Meridian | detached horn", "verdigris")
    # Repeated divisions are engraved into the web, grouped in fifths like a real instrument.
    for j in range(39):
        a = radians(-106 + j * 5.3)
        t = (a - radians(-123)) / radians(236)
        outer = 0.34 + 0.018 * sin(pi * t)
        width = 0.064 * (0.035 + 0.965 * sin(pi * t) ** 0.67)
        end = outer - 0.009
        start = end - width * (0.68 if j % 5 == 0 else 0.35 if j % 2 == 0 else 0.18)
        m.tube(
            "Gnomonic scale",
            "ivory" if j % 5 == 0 else "bronze",
            FRAME,
            [point(a, start, 0.015), point(a, end, 0.010)],
            0.0025 if j % 5 == 0 else 0.0017,
            6,
        )
    # Off-centre rings, overshot beyond their pivots, divide the open space into distinct arcs.
    arc("Hour ring", "verdigris", FRAME, -137, 157, 0.256, 0.0075, 0.016, 74)
    arc("Inner gilt lip", "gold", FRAME, -129, 145, 0.246, 0.0021, 0.016, 66)
    for deg in (-103, -40, 30, 88, 145):
        a = radians(deg)
        m.tube(
            "Hour ring | stepped brass bridge",
            "brass",
            FRAME,
            [point(a, 0.245, 0.018), point(a + 0.017, 0.258, 0.023), point(a + 0.035, 0.298, 0.003)],
            [0.007, 0.0055, 0.002],
            8,
        )
        m.ellipsoid("Azimuth stud", "starlight", FRAME, point(a, 0.252, 0.025), (0.006, 0.004, 0.006), 12, 8)

    # A deliberately opaque occulting disk is outlined by an irregular luminous corona.
    # It reads as a little eclipse from either side of the travelling figure.
    build_occluder(m)
    for y in (-0.028, 0.028):
        ring = [point(tau * i / 64, 0.095 + 0.002 * sin(3 * tau * i / 64 + 0.8), y) for i in range(64)]
        m.tube("Diamond ring", "corona", AXLE, ring, 0.0055, 8, True)
    # Solar prominences: a handful of fine arcs, leaving most of the black limb clean.
    for j, (bearing, span, reach) in enumerate(
        ((8, 31, 0.017), (64, 26, 0.012), (137, 44, 0.024), (208, 28, 0.017), (253, 17, 0.014), (306, 32, 0.018))
    ):
        points = []
        for i in range(24):
            u = i / 23
            a = radians(bearing + span * u)
            flare = reach * sin(pi * u) ** 1.7
            points.append(point(a, 0.094 + flare, 0.019 + 0.011 * sin(pi * u)))
        m.tube(
            "Limb of the eclipsed sun",
            "corona",
            AXLE,
            points,
            [0.0008 + 0.0018 * sin(pi * i / 23) ** 0.6 for i in range(24)],
            6,
        )
    m.ellipsoid("Baily's bead", "eye", AXLE, point(radians(144), 0.096, 0.021), (0.012, 0.009, 0.009), 16, 8)
    # The gimbal crosses both in front of and behind the stone.
    hoop = []
    for j in range(80):
        a = tau * j / 80
        x = 0.173 * cos(a)
        z = 0.057 * sin(a)
        skew = 0.55
        hoop.append(
            (
                PIVOT[0] + x * cos(skew) - z * sin(skew),
                PIVOT[1] + 0.119 * sin(a),
                PIVOT[2] + x * sin(skew) + z * cos(skew),
            )
        )
    m.tube("Oblique ecliptic", "gold", AXLE, hoop, 0.0048, 8, True)
    for j in (3, 31, 54):
        p = hoop[j]
        m.ellipsoid("Captive moon", "ivory" if j == 3 else "verdigris", AXLE, p, (0.016, 0.016, 0.016), 16, 10)
    for a in (radians(68), radians(248)):
        points = [point(a, r, d) for r, d in ((0.099, 0.015), (0.117, 0.02), (0.148, 0.015), (0.194, 0.003))]
        m.tube("Eclipse alidade", "gold", AXLE, points, [0.009, 0.012, 0.006, 0.0006], 9)
    # A real hook from the shoulder to the arc makes the hovering parts legible as one object.
    track = [
        (0.148, 0.13, 1.26),
        (0.194, 0.171, 1.37),
        (0.231, 0.201, 1.424),
        (0.271, 0.209, 1.443),
        (0.299, 0.21, 1.416),
        (0.30, 0.209, 1.384),
    ]
    m.tube(
        "Meridian hanger | wrapped handle",
        "leather",
        "chest",
        track,
        [0.020, 0.018, 0.015, 0.012, 0.009, 0.007],
        12,
    )
    for j in (2, 3):
        m.ellipsoid("Meridian hanger | knuckle", "brass", "chest", track[j], (0.020, 0.023, 0.021), 16, 10)
