"""Builds the great pale seabird from nothing and writes assets/bird.hero (docs/overhaul.md).

    blender -b --factory-startup --python-exit-code 1 --python tools/blender/bird.py [-- --out PATH --blend PATH]

Every part is placed from the numbers below: a lofted body, neck and head; a two-mandible
bill, eyes and orbital rings; wings made of separate shaped feathers (ten primaries with
emarginated fingers, secondaries, tertials, primary, greater, median, lesser and marginal
coverts, an alula, under-coverts and a fleshy leading edge); scapulars and contour feathers
on the back; a fan of fourteen tail feathers with coverts; two long streamers; and webbed
feet tucked under the tail. Occlusion is ray traced per vertex into the colour alpha. Each
vertex also carries, in the two free bytes of `extra`, where it sits on its feather (along
the shaft, across the vanes) for the shader to draw shafts and barbs; on flight feathers the
roughness byte holds the feather's length / 2.5, for bending under load.

Everything is laid out in engine space (metres, +X the bird's right, +Y up, facing -Z, the
middle of the body on the origin) and turned into Blender space (facing -Y, Z up) at the
end. A fixed hash stands in for chance, so the same script always writes the same file.
"""
import json
import math
import os
import struct
import sys
import time

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, HERE)
import hero_io  # noqa: E402

ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def arg(name, default):
    return type(default)(ARGS[ARGS.index(name) + 1]) if name in ARGS else default


OUT = arg("--out", os.path.join(ROOT, "assets", "bird.hero"))
BLEND = arg("--blend", "")
t0 = time.time()


def log(*a):
    print(f"[bird {time.time() - t0:5.1f}s]", *a, flush=True)


def v3(*a):
    return np.array(a, float)


def unit(v):
    v = np.asarray(v, float)
    n = np.linalg.norm(v)
    return v / n if n > 1e-12 else np.array([0.0, 1.0, 0.0])


def lerp(a, b, t):
    return a + (b - a) * t


def clamp(x, a=0.0, b=1.0):
    return a if x < a else b if x > b else x


def smooth(a, b, x):
    t = clamp((x - a) / (b - a))
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    return np.asarray(a, float) * (1 - t) + np.asarray(b, float) * t


def noise1(i, salt=0):
    """A fixed hash in [0, 1)."""
    s = math.sin(i * 127.1 + salt * 311.7 + 0.5) * 43758.5453
    return s - math.floor(s)


def curve(table, x):
    """Catmull-Rom through (x, y...) rows."""
    n = len(table)
    if x <= table[0][0]:
        return np.array(table[0][1:], float)
    if x >= table[-1][0]:
        return np.array(table[-1][1:], float)
    i = 0
    while x > table[i + 1][0]:
        i += 1
    x1, x2 = table[i][0], table[i + 1][0]
    t = (x - x1) / (x2 - x1)
    p1, p2 = np.array(table[i][1:], float), np.array(table[i + 1][1:], float)

    def slope(k):
        a, b = max(k - 1, 0), min(k + 1, n - 1)
        return (np.array(table[b][1:], float) - np.array(table[a][1:], float)) / (table[b][0] - table[a][0])

    h = x2 - x1
    m1, m2 = slope(i) * h, slope(i + 1) * h
    t2, t3 = t * t, t * t * t
    return (2 * t3 - 3 * t2 + 1) * p1 + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * p2 + (t3 - t2) * m2


# ------------------------------------------------------------------ colours (linear)
IVORY = v3(0.80, 0.765, 0.69)
SNOW = v3(0.87, 0.86, 0.83)
CREAM = v3(0.84, 0.70, 0.50)
PEARL = v3(0.43, 0.475, 0.565)
PEARL_L = v3(0.61, 0.63, 0.665)
GREY = v3(0.185, 0.215, 0.285)
SLATE = v3(0.030, 0.038, 0.062)
SLATE_D = v3(0.012, 0.015, 0.027)
GOLD = v3(0.86, 0.47, 0.070)
GOLD_L = v3(0.90, 0.64, 0.22)
AMBER = v3(0.58, 0.24, 0.030)
BILL = v3(0.33, 0.40, 0.47)
BILL_T = v3(0.52, 0.50, 0.40)
BILL_D = v3(0.028, 0.034, 0.050)
SKIN = v3(0.030, 0.040, 0.062)
RING = v3(0.085, 0.20, 0.42)
IRIS = v3(0.60, 0.66, 0.58)
PUPIL = v3(0.004, 0.004, 0.006)
FOOT = v3(0.055, 0.062, 0.078)
TOE_LINE = v3(0.16, 0.33, 0.28)
CLAW = v3(0.30, 0.29, 0.26)

# ------------------------------------------------------------------ materials (ids in order)
BODY, PRIMARY, COVERT, BILLM, EYE, SKINM, FOOTM, STREAMER, SECONDARY, RECTRIX, CONTOUR = range(11)
MATERIALS = ["plumage", "primary", "covert", "bill", "eye", "skin", "foot", "streamer", "secondary", "rectrix", "contour"]
FLIGHT = {PRIMARY, SECONDARY, RECTRIX}


class Builder:
    def __init__(self):
        self.p, self.c, self.r, self.uv, self.w = [], [], [], [], []
        self.faces, self.mat = [], []
        self.cast = []          # per face: does it block light for the occlusion bake
        self.wing = []          # per face: part of a wing, which does not stay where it rests
        self.in_wing = False

    def vert(self, p, c, rough=0.6, uv=(0.0, 0.5), w=None):
        self.p.append(np.array(p, float))
        self.c.append(np.clip(np.array(c, float), 0, 1))
        self.r.append(rough)
        self.uv.append(uv)
        self.w.append(w or {"root": 1.0})
        return len(self.p) - 1

    def face(self, ids, mat, cast=True):
        self.faces.append(tuple(ids))
        self.mat.append(mat)
        self.cast.append(cast)
        self.wing.append(self.in_wing)

    def grid(self, idx, mat, flip=False, wrap=False, cast=True):
        """idx[i][j] vertex ids; the front face is (di x dj)."""
        ni, nj = len(idx), len(idx[0])
        for i in range(ni - 1):
            for j in range(nj if wrap else nj - 1):
                k = (j + 1) % nj
                q = [idx[i][j], idx[i + 1][j], idx[i + 1][k], idx[i][k]]
                if flip:
                    q.reverse()
                self.face(q, mat, cast)


B = Builder()

# ------------------------------------------------------------------ the rig, in engine space
SHOULDER = v3(0.30, 0.130, -0.500)
ELBOW = v3(1.15, 0.185, -0.230)
WRIST = v3(2.10, 0.215, -0.680)
HANDTIP = v3(2.76, 0.200, -0.560)
STREAM_BONES = 7
STREAM_Z0, STREAM_LEN = 1.52, 4.55
SEC_GROUPS = 4


def streamer_point(side, u):
    return v3(side * (0.050 + 0.30 * u ** 1.25), 0.088 - 0.03 * u, STREAM_Z0 + STREAM_LEN * u)


# Primaries, right wing: root, control, tip in (x, z); vane widths inner, outer; bone; finger.
PRIMARIES = [
    ((2.13, -0.585), (2.32, -0.16), (2.52, 0.32), 0.132, 0.070, 0, False),
    ((2.19, -0.590), (2.45, -0.19), (2.77, 0.34), 0.134, 0.070, 0, False),
    ((2.26, -0.595), (2.61, -0.23), (3.04, 0.35), 0.134, 0.068, 0, False),
    ((2.33, -0.595), (2.79, -0.29), (3.32, 0.37), 0.132, 0.066, 1, False),
    ((2.40, -0.595), (2.98, -0.37), (3.65, 0.35), 0.128, 0.064, 1, False),
    ((2.48, -0.595), (3.19, -0.47), (3.99, 0.28), 0.130, 0.068, 2, True),
    ((2.55, -0.592), (3.37, -0.58), (4.29, 0.12), 0.126, 0.066, 3, True),
    ((2.62, -0.588), (3.50, -0.69), (4.49, -0.11), 0.120, 0.062, 4, True),
    ((2.68, -0.578), (3.53, -0.78), (4.47, -0.37), 0.112, 0.056, 5, True),
    ((2.73, -0.566), (3.46, -0.82), (4.20, -0.60), 0.096, 0.046, 6, True),
]
SEC_N = 19


def sec_root_z(x):
    """The line of the arm bones: where secondaries and tertials are set."""
    if x < ELBOW[0]:
        return lerp(SHOULDER[2], ELBOW[2], clamp((x - SHOULDER[0]) / (ELBOW[0] - SHOULDER[0])))
    return lerp(ELBOW[2], WRIST[2], clamp((x - ELBOW[0]) / (WRIST[0] - ELBOW[0])))


LE = [(0.15, -0.80), (0.30, -0.805), (0.75, -0.765), (1.25, -0.745), (1.75, -0.805), (2.12, -0.865), (2.45, -0.780),
      (2.80, -0.665), (3.20, -0.665), (3.70, -0.665), (4.10, -0.580), (4.50, -0.320)]
TE = [(0.15, 0.62), (0.30, 0.66), (0.75, 0.62), (1.25, 0.45), (1.80, 0.37), (2.30, 0.31), (2.80, 0.34), (3.20, 0.36),
      (3.70, 0.35), (4.10, 0.24), (4.50, -0.08)]
HEIGHT = [(0.15, 0.115), (0.30, 0.135), (0.80, 0.180), (1.20, 0.200), (2.10, 0.222), (2.75, 0.205), (4.60, 0.200)]
# Leading-edge arm: half thickness and half depth along the span.
ARM_RY = [(0.15, 0.090), (0.35, 0.082), (0.90, 0.056), (1.60, 0.042), (2.12, 0.042), (2.45, 0.028), (2.86, 0.013)]
ARM_RZ = [(0.15, 0.150), (0.35, 0.140), (0.90, 0.105), (1.60, 0.088), (2.12, 0.092), (2.45, 0.062), (2.86, 0.020)]


def le_z(x):
    return float(curve(LE, x)[0])


def wing_y(x, z):
    """The cambered surface the wing's feathers are laid on."""
    lz, tz = le_z(x), float(curve(TE, x)[0])
    c = clamp((z - lz) / max(tz - lz, 0.15))
    amp = float(np.interp(x, [0.3, 1.2, 2.2, 3.2, 4.5], [0.095, 0.080, 0.050, 0.020, 0.010]))
    camber = 2.6 * math.sqrt(c) * (1 - c)
    return float(curve(HEIGHT, x)[0]) + amp * (camber - 0.35)


def arm_centre(x):
    rz = float(curve(ARM_RZ, x)[0])
    z = le_z(x) + rz * 0.92
    return v3(x, wing_y(x, z) - 0.004, z)


def arm_top(x, z):
    """Height of the top of the leading-edge arm over (x, z), or None beside it."""
    if x < 0.15 or x > 2.86:
        return None
    c = arm_centre(x)
    rz, ry = float(curve(ARM_RZ, x)[0]), float(curve(ARM_RY, x)[0])
    d = (z - c[2]) / rz
    if abs(d) >= 1.0:
        return None
    return c[1] + ry * math.sqrt(1 - d * d)


def arm_bottom(x, z):
    """Height of the underside of the leading-edge arm under (x, z), or None beside it."""
    top = arm_top(x, z)
    if top is None:
        return None
    return arm_centre(x)[1] - (top - arm_centre(x)[1]) * 0.72


def pata_weights(x):
    """Skin along the front of the arm: the stretched web from shoulder to wrist, then the hand."""
    if x < 0.52:
        k = smooth(0.22, 0.52, x)
        return {"root": 1 - k, "pata": k}
    if x < 1.96:
        return {"pata": 1.0}
    if x < 2.30:
        k = smooth(1.96, 2.30, x)
        return {"pata": 1 - k, "hand": k}
    return {"hand": 1.0}


def sided(w, side):
    s = "R" if side > 0 else "L"
    return {(k if k in ("root", "hips", "neck1", "neck2", "head", "tail") or k.startswith("tail.") else f"{k}.{s}"): v
            for k, v in w.items() if v > 0.001}


def blend(a, b, t):
    out = {}
    for k, v in a.items():
        out[k] = out.get(k, 0) + v * (1 - t)
    for k, v in b.items():
        out[k] = out.get(k, 0) + v * t
    return out


# ------------------------------------------------------------------ feathers
def vane_profile(u, tip=0.62, power=2.2, base=0.16, finger=False):
    """Relative width of a vane at u along the shaft."""
    w = base + (1 - base) * smooth(0.0, 0.24, u)
    if finger:
        w *= 1 - 0.42 * smooth(0.40, 0.58, u)
        tip = 0.84
    if u > tip:
        k = (u - tip) / (1 - tip)
        w *= max(0.0, 1 - k ** power) ** 0.62
    return w


def feather(root, ctrl, tip, wi, wo, mat, colour, weights, side=1, nu=10, layer=0.0, roll=0.07,
            surface=None, shaft_lift=0.0065, tip_shape=0.62, power=2.2, finger=False, down=False,
            cross=(-1.0, -0.5, 0.0, 0.5, 1.0), camber=0.10, sweep_up=0.0, over_arm=False, base=0.16,
            under_arm=False):
    """One shaped feather. root/ctrl/tip: (x, z) of the shaft on the right side, or 3D points
    if surface is None. colour(u, v) -> rgb; weights(u) -> bones; v is -1 inner .. +1 outer."""
    flat = surface is not None

    def lift3(q):
        return v3(q[0], 0.0, q[1]) if flat else np.array(q, float)

    r, c, t = lift3(root), lift3(ctrl), lift3(tip)
    length = np.linalg.norm(c - r) * 0.5 + np.linalg.norm(t - c) * 0.5 + np.linalg.norm(t - r) * 0.5
    rows = []
    for i in range(nu + 1):
        # Rows crowd toward the tip, where the outline turns.
        k = i / nu
        u = 1 - (1 - k) ** 1.35
        u = min(u, 0.996)
        s = r * (1 - u) ** 2 + c * 2 * u * (1 - u) + t * u * u
        d = unit((c - r) * 2 * (1 - u) + (t - c) * 2 * u)
        across = unit(np.cross(v3(0, 1, 0), d))
        up = unit(np.cross(d, across))
        w_in = wi * vane_profile(u, tip_shape, power, base, finger)
        w_out = wo * vane_profile(u, tip_shape - 0.04, power, base, finger)
        row = []
        for v in cross:
            half = w_out if v > 0 else w_in
            q = s + across * (v * max(half, 0.0022))
            h = roll * v * half + (shaft_lift * (1 - 0.7 * u) if v == 0 else 0.0) - camber * half * v * v
            h += sweep_up * u * u
            if flat:
                y = surface(q[0], q[2]) + layer + h
                if over_arm:
                    top = arm_top(q[0], q[2])
                    if top is not None:
                        y = max(y, top + 0.006 + layer * 0.35 + h)
                if under_arm:
                    bottom = arm_bottom(q[0], q[2])
                    if bottom is not None:
                        y = min(y, bottom - 0.006 + h * 0.5)
                p = v3(q[0], y, q[2])
            else:
                p = q + up * (h + layer)
            pm = p * v3(side, 1, 1)
            rough = length / 2.5 if mat in FLIGHT else 0.55
            row.append(B.vert(pm, colour(u, v), rough, (u, (v + 1) / 2), sided(weights(u), side)))
        rows.append(row)
    # Front face: along the shaft x across, which points up for a right-side feather.
    flip = (side < 0) != down
    B.grid(rows, mat, flip=flip)


def jitter(c, i, salt, amount=0.035):
    return c * (1 + (noise1(i, salt) - 0.5) * 2 * amount)


# ------------------------------------------------------------------ wings
def build_wing(side):
    # Primaries: slate, the inner ones pale at the base; outer ones emarginated into fingers.
    dark_from = [0.80, 0.72, 0.62, 0.50, 0.36, 0.22, 0.14, 0.08, 0.06, 0.05]
    for n, (root, ctrl, tip, wi, wo, bone, finger) in enumerate(PRIMARIES):
        start = dark_from[n]

        def colour(u, v, start=start, n=n):
            base = mix(IVORY, PEARL, smooth(0.0, start, u) * 0.55)
            c = mix(base, SLATE, smooth(start - 0.12, start + 0.10, u + 0.05 * v))
            c = mix(c, SLATE_D, smooth(0.62, 0.95, u))
            if n < 3:
                c = mix(c, SNOW, smooth(0.965, 0.996, u) * 0.5)
            return jitter(c, n, 3, 0.05)

        def weights(u, bone=bone):
            return {f"prim{bone}": 1.0}

        feather(root, ctrl, tip, wi, wo, PRIMARY, colour, weights, side, nu=18, surface=wing_y,
                layer=-0.030 + (9 - n) * 0.0034, roll=-0.085, finger=finger, power=2.0,
                tip_shape=0.66, camber=0.10, shaft_lift=0.008)

    # Secondaries along the forearm: the outermost lie lowest, each inner one over its neighbour.
    for n in range(SEC_N):
        k = n / (SEC_N - 1)                # 0 beside the wrist, 1 by the elbow
        xr = lerp(2.075, 1.12, k)
        zr = sec_root_z(xr) + 0.015
        xt = lerp(2.34, 1.08, k ** 0.92)
        zt = float(curve(TE, xt)[0]) + (noise1(n, 11) - 0.5) * 0.022
        group = min(SEC_GROUPS - 1, int((1 - k) * SEC_GROUPS * 0.999))     # sec0 by the elbow

        def colour(u, v, n=n):
            c = mix(IVORY, SNOW, smooth(0.2, 0.7, u) * 0.4)
            c = mix(c, PEARL, smooth(0.58, 0.90, u) * (0.80 - 0.25 * abs(v)))
            c = mix(c, GREY, smooth(0.76, 0.98, u) * 0.75)
            c = mix(c, SNOW, smooth(0.0, 0.5, -v) * smooth(0.95, 0.996, u) * 0.6)
            return jitter(c, n, 7, 0.03)

        feather((xr, zr), (lerp(xr, xt, 0.42), lerp(zr, zt, 0.55)), (xt, zt), 0.098, 0.066, SECONDARY, colour,
                lambda u, g=group: {f"sec{g}": 1.0}, side, nu=11, surface=wing_y,
                layer=-0.006 + 0.0045 * k, roll=0.085, tip_shape=0.78, power=2.0, camber=0.09)

    # Tertials: long pearl feathers closing the wing against the body.
    terts = [(1.045, 1.04, 0.46), (0.93, 0.93, 0.53), (0.80, 0.78, 0.60), (0.66, 0.63, 0.66), (0.54, 0.47, 0.70), (0.42, 0.33, 0.64)]
    for n, (xr, xt, zt) in enumerate(terts):
        zr = sec_root_z(xr) + 0.0

        def colour(u, v, n=n):
            c = mix(IVORY, PEARL_L, smooth(0.15, 0.6, u))
            c = mix(c, PEARL, smooth(0.55, 0.95, u) * (0.75 if n % 2 == 0 else 0.5))
            return jitter(c, n, 13, 0.035)

        feather((xr, zr), (lerp(xr, xt, 0.4), lerp(zr, zt, 0.55)), (xt, zt), 0.112, 0.082, SECONDARY, colour,
                lambda u: {"tert": 1.0}, side, nu=11, surface=wing_y, layer=0.006 + 0.0055 * n, roll=0.07,
                tip_shape=0.66, power=1.7, camber=0.12)

    # Primary coverts and their shorter row: slate, lying along the roots of the primaries.
    def along(n, u):
        root, ctrl, tip = (np.array(q, float) for q in PRIMARIES[n][:3])
        return root * (1 - u) ** 2 + ctrl * 2 * u * (1 - u) + tip * u * u

    for row, (reach, back, width, layer) in enumerate(((0.40, 0.045, 0.062, 0.017), (0.22, 0.105, 0.050, 0.030))):
        for n in range(10):
            tip = along(n, reach * (1.0 if n < 8 else 0.86))
            root = np.array(PRIMARIES[n][0], float) - np.array((0.035 + 0.008 * n * 0.2, back))

            def colour(u, v, n=n, row=row):
                c = mix(PEARL, SLATE, smooth(0.0, 0.55, u + 0.05 * n - 0.1 * row))
                if n < 2:
                    c = mix(IVORY, c, smooth(0.3, 0.9, u) * (0.35 + 0.3 * n))
                return jitter(c, n + 20 * row, 17, 0.06)

            def weights(u, n=n, row=row):
                b = PRIMARIES[n][5]
                k = (0.35 + 0.55 * u) * (1.0 if row == 0 else 0.5)
                return {"hand": 1 - k, f"prim{b}": k}

            feather(tuple(root), tuple((root + tip) / 2 + np.array((0.0, -0.025))), tuple(tip), width, width * 0.72,
                    COVERT, colour, weights, side, nu=7, surface=wing_y, layer=layer - 0.0012 * n,
                    roll=-0.08, tip_shape=0.6, power=1.8, over_arm=True)

    def sec_group(x):
        k = clamp((x - 1.12) / (2.075 - 1.12))
        return min(SEC_GROUPS - 1, int(k * SEC_GROUPS * 0.999))

    def cover_weights(x, follow):
        """A covert follows the feathers beneath by `follow`, the arm's skin by the rest."""
        under = {"tert": 1.0} if x < 1.10 else {f"sec{sec_group(x)}": 1.0}
        if x < 0.46:
            under = blend({"root": 1.0}, under, smooth(0.28, 0.46, x))
        return blend(pata_weights(x), under, follow)

    # The coverts, row on row: x range, count, where each row starts and ends between the
    # leading edge (0) and the arm bones (1) or beyond them, width, layer.
    def span_row(name, x0, x1, count, z_root, z_tip, width, layer, follow, tone, salt, nu=6, power=1.7):
        for n in range(count):
            k = (n + 0.5) / count
            x = lerp(x1, x0, k) + (noise1(n, salt) - 0.5) * 0.018
            zr, zt = z_root(x), z_tip(x) + (noise1(n, salt + 1) - 0.5) * 0.03
            lean = 0.035 + 0.11 * smooth(1.3, 2.2, x) - 0.075 * smooth(0.95, 0.35, x)

            def colour(u, v, n=n, x=x):
                c = tone(u, v, x)
                return jitter(c, n, salt + 2, 0.035)

            feather((x, zr), (x + lean * 0.35, lerp(zr, zt, 0.55)), (x + lean, zt), width, width * 0.76, COVERT, colour,
                    lambda u, x=x: cover_weights(x, follow(u)), side, nu=nu, surface=wing_y,
                    layer=layer + 0.0036 * k, roll=0.09, tip_shape=0.55, power=power, camber=0.14, over_arm=True)

    def tone_greater(u, v, x):
        c = mix(IVORY, SNOW, smooth(0.35, 0.85, u))
        c = mix(c, PEARL_L, smooth(0.86, 0.996, u) * 0.55)
        return mix(c, SLATE, smooth(1.98, 2.20, x) * 0.55)

    def tone_median(u, v, x):
        c = mix(mix(IVORY, SNOW, 0.35), SNOW, smooth(0.4, 0.9, u))
        c = mix(c, PEARL, smooth(0.9, 0.9 + 0.096, u) * 0.30)
        return mix(c, SLATE, smooth(1.95, 2.18, x) * 0.7)

    def tone_lesser(u, v, x):
        c = mix(mix(IVORY, PEARL_L, 0.45), IVORY, smooth(0.2, 0.9, u))
        c = mix(c, CREAM, smooth(0.9, 0.35, x) * 0.20)
        return mix(c, SLATE, smooth(1.90, 2.16, x) * 0.82)

    span_row("greater", 0.46, 2.12, 24, lambda x: sec_root_z(x) - 0.105, lambda x: lerp(sec_root_z(x), float(curve(TE, x)[0]), 0.47),
             0.062, 0.022, lambda u: 0.45 + 0.55 * u, tone_greater, 23, nu=8)
    span_row("median", 0.40, 2.12, 26, lambda x: lerp(le_z(x), sec_root_z(x), 0.50) - 0.05, lambda x: lerp(sec_root_z(x), float(curve(TE, x)[0]), 0.17),
             0.054, 0.037, lambda u: 0.12 + 0.55 * u, tone_median, 31, nu=7)
    span_row("lesser-a", 0.36, 2.13, 30, lambda x: le_z(x) + 0.135, lambda x: lerp(le_z(x), sec_root_z(x), 0.5) + 0.19,
             0.044, 0.048, lambda u: 0.22 * u, tone_lesser, 41, nu=6, power=1.5)
    span_row("lesser-b", 0.33, 2.17, 32, lambda x: le_z(x) + 0.065, lambda x: le_z(x) + 0.265,
             0.040, 0.058, lambda u: 0.0, tone_lesser, 47, nu=6, power=1.5)
    span_row("marginal", 0.32, 2.22, 38, lambda x: le_z(x) + 0.008, lambda x: le_z(x) + 0.150,
             0.032, 0.064, lambda u: 0.0, tone_lesser, 53, nu=5, power=1.4)

    # Small feathers on the leading edge of the hand.
    for n in range(14):
        k = n / 13
        x = lerp(2.17, 2.80, k)
        zr = le_z(x) + 0.006

        def colour(u, v, n=n, k=k):
            return jitter(mix(mix(GREY, SLATE, 0.5), SLATE, smooth(0.0, 0.7, u + k * 0.4)), n, 59, 0.08)

        feather((x, zr), (x + 0.08, zr + 0.065), (x + 0.19, zr + 0.125), 0.032, 0.024, COVERT, colour,
                lambda u: {"hand": 1.0}, side, nu=5, surface=wing_y, layer=0.044 + 0.002 * k, roll=0.09,
                tip_shape=0.5, power=1.5, over_arm=True)

    # The alula: three stiff feathers at the wrist, which lift when the flight is slow.
    for n, (tx, length) in enumerate(((2.56, 0.46), (2.45, 0.34), (2.34, 0.24))):
        root = (2.13, le_z(2.13) + 0.025 + 0.012 * n)
        tip = (tx, le_z(tx) + 0.012 + 0.035 * n)

        def colour(u, v, n=n):
            return jitter(mix(GREY, SLATE_D, smooth(0.0, 0.5, u)), n, 61, 0.05)

        feather(root, ((root[0] + tip[0]) / 2, (root[1] + tip[1]) / 2 - 0.02), tip, 0.040, 0.022, PRIMARY, colour,
                lambda u: {"alula": 1.0}, side, nu=8, surface=wing_y, layer=0.082 - 0.006 * n, roll=-0.06,
                tip_shape=0.6, power=1.6, over_arm=False)

    # Beneath: under-coverts in two rows and a row under the hand.
    def under_row(x0, x1, count, z_root, z_tip, width, layer, follow, tone, salt, under_arm=False):
        for n in range(count):
            k = (n + 0.5) / count
            x = lerp(x1, x0, k) + (noise1(n, salt) - 0.5) * 0.02
            zr, zt = z_root(x), z_tip(x) + (noise1(n, salt + 1) - 0.5) * 0.03
            feather((x, zr), (x + 0.02, lerp(zr, zt, 0.55)), (x + 0.06, zt), width, width * 0.8, COVERT,
                    lambda u, v, x=x, n=n: jitter(tone(u, v, x), n, salt + 2, 0.03),
                    lambda u, x=x: cover_weights(x, follow(u)), side, nu=5, surface=wing_y, layer=layer - 0.003 * k,
                    roll=-0.08, tip_shape=0.55, power=1.6, camber=-0.1, down=True, under_arm=under_arm)

    def tone_under(u, v, x):
        return mix(mix(mix(IVORY, CREAM, 0.08), SNOW, u), GREY, smooth(1.9, 2.3, x))

    under_row(0.46, 2.12, 18, lambda x: sec_root_z(x) - 0.13, lambda x: lerp(sec_root_z(x), float(curve(TE, x)[0]), 0.42),
              0.078, -0.042, lambda u: 0.45 + 0.55 * u, tone_under, 67)
    under_row(0.34, 2.18, 24, lambda x: le_z(x) + 0.06, lambda x: lerp(le_z(x), sec_root_z(x), 0.5) + 0.20,
              0.058, -0.062, lambda u: 0.2 * u, tone_under, 71, under_arm=True)
    under_row(0.34, 2.24, 34, lambda x: le_z(x) + 0.016, lambda x: le_z(x) + 0.19,
              0.034, -0.040, lambda u: 0.0, tone_under, 79, under_arm=True)
    for n in range(9):
        tip = along(n, 0.34)
        root = np.array(PRIMARIES[n][0], float) - np.array((0.04, 0.09))
        feather(tuple(root), tuple((root + tip) / 2), tuple(tip), 0.06, 0.045, COVERT,
                lambda u, v, n=n: jitter(mix(mix(IVORY, PEARL, 0.6), SLATE, smooth(0.25, 1.0, u * 0.5 + n / 9)), n, 73, 0.04),
                lambda u, n=n: {"hand": 1 - 0.7 * u, f"prim{PRIMARIES[n][5]}": 0.7 * u}, side, nu=5, surface=wing_y,
                layer=-0.052, roll=0.08, tip_shape=0.6, power=1.8, down=True)

    build_arm(side)


def build_arm(side):
    """The fleshy front of the wing, from inside the shoulder to the end of the hand."""
    xs = np.concatenate([np.linspace(0.16, 2.0, 28), np.linspace(2.06, 2.86, 16)])
    n = 18
    rows = []
    for x in xs:
        c = arm_centre(x)
        rz, ry = float(curve(ARM_RZ, x)[0]), float(curve(ARM_RY, x)[0])
        if x > 2.84:
            rz, ry = rz * 0.35, ry * 0.35
        row = []
        for j in range(n):
            a = j / n * math.tau
            ca, sa = math.cos(a), math.sin(a)
            under = 0.72 if sa < 0 else 1.0
            p = v3(x, c[1] + sa * ry * under, c[2] + ca * rz)
            front = smooth(0.2, -1.0, ca)
            col = mix(mix(IVORY, PEARL_L, 0.35), IVORY, front)
            col = mix(col, CREAM, smooth(0.9, 0.3, x) * 0.15)
            col = mix(col, SLATE, smooth(2.12, 2.42, x + 0.06 * ca))
            u = (x - 0.15) / 2.75
            row.append(B.vert(p * v3(side, 1, 1), col, 0.6, (u, j / n), sided(pata_weights(x), side)))
        rows.append(row)
    # Outward: along the span (+x) x around (toward -sin... ) faces out for the right side.
    B.grid(rows, BODY, flip=side > 0, wrap=True)
    for row, end in ((rows[0], False), (rows[-1], True)):
        centre = sum(B.p[i] for i in row) / len(row)
        m = B.vert(centre, B.c[row[0]], 0.6, (1.0 if end else 0.0, 0.5), B.w[row[0]])
        for j in range(n):
            tri = [row[j], row[(j + 1) % n], m]
            if end != (side > 0):
                tri.reverse()
            B.face(tri, BODY)


# ------------------------------------------------------------------ body, neck and head
#      z      half width   top      bottom
SPINE = [(-1.935, 0.082, 0.270, 0.128), (-1.870, 0.116, 0.322, 0.100), (-1.790, 0.142, 0.362, 0.084),
         (-1.700, 0.150, 0.376, 0.078), (-1.600, 0.143, 0.367, 0.078), (-1.500, 0.128, 0.338, 0.076),
         (-1.390, 0.112, 0.306, 0.062), (-1.240, 0.106, 0.272, 0.028), (-1.090, 0.120, 0.258, -0.030),
         (-0.940, 0.160, 0.258, -0.125), (-0.780, 0.232, 0.270, -0.232), (-0.580, 0.322, 0.288, -0.342),
         (-0.340, 0.385, 0.300, -0.405), (-0.060, 0.398, 0.296, -0.402), (0.220, 0.366, 0.275, -0.350),
         (0.500, 0.298, 0.236, -0.274), (0.780, 0.222, 0.190, -0.184), (1.040, 0.150, 0.145, -0.098),
         (1.260, 0.102, 0.112, -0.040), (1.440, 0.062, 0.092, -0.004), (1.560, 0.022, 0.074, 0.040)]


def section(z):
    hw, top, bot = curve(SPINE, z)
    return float(hw), float(top), float(bot)


def body_point(z, a, swell=0.0):
    """A point on the skin at length z and angle a (0 right side, pi/2 top)."""
    hw, top, bot = section(z)
    mid = (top + bot) / 2 + (top - bot) * 0.06
    ca, sa = math.cos(a), math.sin(a)
    e = 2.35 if sa > 0 else 2.0
    x = math.copysign(abs(ca) ** (2 / e), ca) * hw
    y = mid + math.copysign(abs(sa) ** (2 / e), sa) * ((top - mid) if sa > 0 else (mid - bot))
    # The brow over each eye and the hollow the eye sits in.
    if -1.9 < z < -1.58:
        near = math.exp(-((z + 1.745) / 0.07) ** 2)
        for centre in (0.50, math.pi - 0.50):
            x += math.copysign(0.009, ca) * near * math.exp(-((a - centre) / 0.16) ** 2)
        for centre in (0.18, math.pi - 0.18):
            x -= math.copysign(0.008, ca) * near * math.exp(-((a - centre) / 0.2) ** 2)
    if swell:
        n = v3(ca, sa, 0)
        x += n[0] * swell
        y += n[1] * swell
    return v3(x, y, z)


def body_weights(z):
    chain = [(-2.2, "head"), (-1.52, "head"), (-1.30, "neck2"), (-1.16, "neck2"), (-0.96, "neck1"), (-0.86, "neck1"),
             (-0.58, "root"), (0.42, "root"), (0.72, "hips"), (1.12, "hips"), (1.40, "tail"), (1.7, "tail")]
    for (z0, a), (z1, b) in zip(chain, chain[1:]):
        if z0 <= z <= z1:
            k = smooth(z0, z1, z)
            return {a: 1.0} if a == b else {a: 1 - k, b: k}
    return {"head": 1.0}


EYE_Z, EYE_Y = -1.748, 0.252


def head_marks(p):
    """The dark bare skin from the bill back round the eye, as a seabird wears it."""
    x, y, z = abs(p[0]), p[1], p[2]
    d = 1e9
    for a, b, r in (((-1.935, 0.200), (EYE_Z, EYE_Y), 0.020), ((EYE_Z, EYE_Y), (-1.690, 0.262), 0.016),
                    ((-1.935, 0.178), (-1.760, 0.176), 0.010)):
        pa = np.array((z - a[0], y - a[1]))
        ba = np.array((b[0] - a[0], b[1] - a[1]))
        h = clamp(float(pa @ ba / (ba @ ba)))
        d = min(d, float(np.linalg.norm(pa - ba * h)) - r * (1 - 0.45 * h if a[0] < -1.9 else 1.0))
    d = min(d, math.hypot(z - EYE_Z, y - EYE_Y) - 0.047)
    return 1 - smooth(-0.004, 0.012, d) if x > 0.03 else 0.0


def body_colour(p, a):
    x, y, z = p
    sa = math.sin(a)
    c = mix(mix(IVORY, CREAM, 0.12), SNOW, smooth(-0.2, -0.95, sa) * 0.8)
    c = mix(c, IVORY, smooth(-0.2, 0.6, sa))
    # A soft pearl mantle between the wings, fading to ivory at the rump.
    mantle = smooth(0.35, 0.95, sa) * smooth(-0.88, -0.45, z) * (1 - smooth(0.35, 1.0, z))
    c = mix(c, PEARL_L, mantle)
    c = mix(c, CREAM, smooth(1.1, 1.5, z) * 0.35)
    # The golden head, strongest on the crown and hind neck, melting into ivory.
    gold = smooth(-1.02, -1.52, z - 0.22 * max(sa, 0.0) + 0.06 * max(-sa, 0.0))
    if gold > 0:
        tone = mix(GOLD_L, GOLD, smooth(-0.3, 0.7, sa))
        tone = mix(tone, AMBER, smooth(0.55, 0.98, sa) * smooth(-1.9, -1.7, z) * 0.55)
        tone = mix(tone, mix(CREAM, GOLD_L, 0.5), smooth(-0.35, -0.9, sa) * 0.75)
        c = mix(c, tone, gold)
    m = head_marks(p)
    if m > 0:
        c = mix(c, SKIN, m)
    return c


def build_body():
    zs = [SPINE[0][0]]
    while zs[-1] < SPINE[-1][0] - 1e-6:
        z = zs[-1]
        step = 0.0115 if z < -1.60 else 0.025 if z < -1.45 else 0.045
        zs.append(min(z + step, SPINE[-1][0]))
    n = 64
    rows = []
    for z in zs:
        row = []
        for j in range(n):
            a = j / n * math.tau - math.pi / 2          # seam under the belly
            p = body_point(z, a)
            col = body_colour(p, a)
            marked = head_marks(p)
            uv = ((z - SPINE[0][0]) / (SPINE[-1][0] - SPINE[0][0]), j / n)
            row.append(B.vert(p, col, 0.62 - 0.2 * marked, uv, body_weights(z)))
        rows.append(row)
    # Along z (back) x around (counter-clockwise seen from behind) points inward, so turn it.
    B.grid(rows, BODY, flip=True, wrap=True)
    for row, front in ((rows[0], True), (rows[-1], False)):
        centre = sum(B.p[i] for i in row) / len(row)
        m = B.vert(centre, B.c[row[n // 2]], 0.6, (0.0 if front else 1.0, 0.5), B.w[row[0]])
        for j in range(n):
            tri = [row[j], row[(j + 1) % n], m]
            if not front:
                tri.reverse()
            B.face(tri, BODY)


def skin_normal(z, a):
    e = 0.02
    p = body_point(z, a)
    du = body_point(z + e, a) - body_point(z - e, a)
    dv = body_point(z, a + e) - body_point(z, a - e)
    n = unit(np.cross(dv, du))
    axis = p - v3(0, (section(z)[1] + section(z)[2]) / 2, z)
    return n if n @ axis > 0 else -n


def contour_feather(z0, a0, length, width, lift0, lift1, a_drift=0.0, salt=0, tone=None, nu=6):
    """A small overlapping feather lying on the skin, tip toward the tail and a little raised."""
    rows = []
    for i in range(nu + 1):
        u = min(1 - (1 - i / nu) ** 1.35, 0.996)
        z = min(z0 + length * u, 1.52)
        a = a0 + a_drift * u
        hw, top, bot = section(z)
        radius = max(hw, 0.05)
        w = width * vane_profile(u, 0.5, 1.5, 0.45)
        row = []
        for v in (-1.0, -0.5, 0.0, 0.5, 1.0):
            da = v * max(w, 0.002) / radius
            n = skin_normal(z, a - da)
            lift = lerp(lift0, lift1, u) - 0.0025 * abs(v) + (0.0025 if v == 0 else 0) - 0.0022 * v
            p = body_point(z, a - da) + n * lift
            base = body_colour(body_point(z0 + length * 0.3, a0), a0)
            c = tone(u, v, base) if tone else mix(base, SNOW, smooth(0.7, 0.996, u) * 0.22)
            row.append(B.vert(p, jitter(c, salt, 83, 0.04), 0.6, (u, (v + 1) / 2), body_weights(min(z, z0 + length * 0.35))))
        rows.append(row)
    # Along the tail x across (decreasing angle) faces out over the back.
    B.grid(rows, CONTOUR)


def build_contours():
    k = 0
    # The back, nape to rump: rows set half a feather out of step.
    z = -1.06
    row = 0
    while z < 1.02:
        count = 5 + int(4 * smooth(-1.1, -0.3, z) - 2.5 * smooth(0.4, 1.05, z))
        for j in range(count):
            f = (j + 0.5 + (0.5 if row % 2 else 0.0)) / (count + 0.5)
            a = lerp(math.radians(22), math.radians(158), f)
            length = lerp(0.17, 0.32, smooth(-1.0, 0.2, z)) * (0.92 + 0.18 * noise1(k, 5))
            contour_feather(z + (noise1(k, 6) - 0.5) * 0.04, a, length, 0.052 + 0.016 * smooth(-0.9, 0.0, z),
                            0.003, 0.015 + 0.006 * noise1(k, 8), (a - math.pi / 2) * -0.06, k)
            k += 1
        z += 0.105 + 0.025 * smooth(-0.8, 0.2, z)
        row += 1
    # Breast and belly tufts, which soften the underside's outline.
    z = -0.86
    while z < 0.85:
        for j in range(7):
            a = lerp(math.radians(212), math.radians(328), (j + 0.5) / 7)
            contour_feather(z + (noise1(k, 6) - 0.5) * 0.05, a, 0.24, 0.058, 0.0015, 0.0075, 0.0, k, nu=5,
                            tone=lambda u, v, base: mix(base, SNOW, smooth(0.8, 0.996, u) * 0.08))
            k += 1
        z += 0.19


def build_scapulars(side):
    """Long pearl feathers from the shoulder that cover the join of wing and back."""
    def top(x, z):
        hw, t, b = section(z)
        mid = (t + b) / 2 + (t - b) * 0.06
        f = (1 - min(abs(x) / hw, 0.93) ** 2.35) ** (1 / 2.35)
        body = mid + f * (t - mid)
        wing = wing_y(max(x, 0.2), z) + 0.052
        arm = arm_top(x, z)
        if arm is not None:
            wing = max(wing, arm + 0.012)
        w = smooth(0.20, 0.36, x)
        return max(body + 0.006, wing * w + (body + 0.006) * (1 - w))

    rows = [  # root x, root z, tip x, tip z, width, layer
        (0.30, -0.66, 0.50, -0.28, 0.062, 0.014), (0.22, -0.64, 0.38, -0.20, 0.066, 0.020), (0.13, -0.60, 0.22, -0.16, 0.062, 0.016),
        (0.38, -0.53, 0.66, -0.08, 0.066, 0.015), (0.30, -0.47, 0.52, 0.04, 0.072, 0.024), (0.20, -0.42, 0.33, 0.10, 0.072, 0.019),
        (0.48, -0.40, 0.84, 0.06, 0.064, 0.016), (0.40, -0.31, 0.66, 0.22, 0.074, 0.027), (0.29, -0.22, 0.45, 0.34, 0.076, 0.022),
        (0.17, -0.18, 0.23, 0.36, 0.070, 0.026), (0.52, -0.23, 0.80, 0.32, 0.066, 0.019), (0.38, -0.06, 0.56, 0.48, 0.070, 0.031),
        (0.25, 0.02, 0.33, 0.58, 0.068, 0.028), (0.47, 0.00, 0.62, 0.47, 0.060, 0.023),
    ]
    for n, (xr, zr, xt, zt, width, layer) in enumerate(rows):
        def colour(u, v, n=n, xr=xr, zr=zr):
            tone = mix(PEARL_L, PEARL, smooth(0.1, 0.75, u) * (0.55 + 0.45 * smooth(-0.5, 0.0, zr)))
            tone = mix(IVORY, tone, smooth(-0.72, -0.35, zr + u * 0.4))
            tone = mix(tone, SNOW, smooth(0.93, 0.996, u) * 0.55)
            return jitter(tone, n, 89, 0.04)

        def weights(u, xr=xr, xt=xt):
            # Each follows the arm as far out as it reaches, so it never lifts clear of the wing.
            k = smooth(0.24, 0.72, lerp(xr, xt, u))
            return {"root": 1 - k, "tert": k}

        feather((xr, zr), (lerp(xr, xt, 0.35), lerp(zr, zt, 0.55)), (xt, zt), width, width * 0.84, CONTOUR, colour,
                weights, side, nu=9, surface=top, layer=layer, roll=0.10, tip_shape=0.55, power=1.6, camber=0.16)


# ------------------------------------------------------------------ bill, eyes
def build_bill():
    #        z       half width  centre y   height above  depth below
    upper = [(-1.915, 0.077, 0.198, 0.080, 0.006), (-2.000, 0.062, 0.196, 0.060, 0.006), (-2.120, 0.047, 0.193, 0.043, 0.005),
             (-2.250, 0.032, 0.190, 0.031, 0.005), (-2.370, 0.019, 0.185, 0.024, 0.005), (-2.430, 0.012, 0.179, 0.019, 0.005),
             (-2.468, 0.006, 0.169, 0.012, 0.008), (-2.486, 0.001, 0.158, 0.002, 0.002)]
    lower = [(-1.915, 0.070, 0.184, 0.004, 0.086), (-2.000, 0.054, 0.184, 0.004, 0.056), (-2.120, 0.040, 0.181, 0.004, 0.036),
             (-2.250, 0.027, 0.178, 0.004, 0.024), (-2.360, 0.016, 0.173, 0.003, 0.015), (-2.430, 0.008, 0.167, 0.002, 0.008),
             (-2.452, 0.001, 0.164, 0.001, 0.001)]
    for part, table in enumerate((upper, lower)):
        z0, z1 = table[0][0], table[-1][0]
        flipped = [(-r[0], *r[1:]) for r in table]
        rows = []
        for i in range(30):
            k = i / 29
            z = lerp(z0, z1, k)
            hw, cy, hi, lo = curve(flipped, -z)
            row = []
            n = 24
            for j in range(n):
                a = j / n * math.tau
                ca, sa = math.cos(a), math.sin(a)
                ex = 2 / (1.75 if sa > 0 else 2.4)
                x = math.copysign(abs(ca) ** ex, ca) * max(hw, 0.0012)
                y = cy + math.copysign(abs(sa) ** ex, sa) * max(hi if sa > 0 else lo, 0.0012)
                c = mix(BILL, mix(BILL, SNOW, 0.35), smooth(0.2, 0.8, k) * 0.45)
                if part == 0:
                    c = mix(c, BILL_D, smooth(0.93, 0.995, sa) * 0.85)                    # culmen
                    c = mix(c, BILL_D, smooth(0.05, 0.0, abs(sa - 0.50)) * smooth(0.62, 0.5, k) * 0.8)  # nostril groove
                    c = mix(c, BILL_D, smooth(0.22, -0.05, sa))                            # cutting edge
                else:
                    c = mix(c, BILL_D, smooth(-0.30, 0.0, sa))
                    c = mix(c, BILL_D, smooth(-0.93, -1.0, sa) * 0.7)
                c = mix(c, BILL_T, smooth(0.80, 0.95, k) * 0.8)
                c = mix(c, SKIN, smooth(0.10, 0.0, k) * 0.75)
                row.append(B.vert(v3(x, y, z), c, 0.34, (k, j / n), {"head": 1.0}))
            rows.append(row)
        # Along -z x around turns outward.
        B.grid(rows, BILLM, flip=False, wrap=True)
        tip = rows[-1]
        centre = sum(B.p[i] for i in tip) / len(tip)
        m = B.vert(centre, B.c[tip[0]], 0.34, (1.0, 0.5), {"head": 1.0})
        for j in range(len(tip)):
            B.face([tip[j], m, tip[(j + 1) % len(tip)]], BILLM)


def build_eyes():
    for side in (1, -1):
        hw = abs(body_point(EYE_Z, 0.30 if side > 0 else math.pi - 0.30)[0])
        centre = v3(side * (hw - 0.017), EYE_Y, EYE_Z)
        look = unit(v3(side * 1.0, 0.10, -0.34))
        up = unit(v3(0, 1, 0) - look * look[1])
        right = np.cross(up, look)
        radius = 0.031
        rows = []
        nlat, nlon = 16, 24
        for i in range(nlat + 1):
            th = i / nlat * math.pi * 0.62
            row = []
            for j in range(nlon):
                ph = j / nlon * math.tau
                d = look * math.cos(th) + (right * math.cos(ph) + up * math.sin(ph)) * math.sin(th)
                c = PUPIL if th < 0.42 else IRIS if th < 0.74 else mix(SKIN, PUPIL, 0.5)
                if 0.38 <= th < 0.46:
                    c = mix(PUPIL, IRIS, 0.35)
                row.append(B.vert(centre + d * radius, c, 0.05, (0, 0.5), {"head": 1.0}))
            rows.append(row)
        B.grid(rows, EYE, flip=False, wrap=True, cast=False)
        # The bare blue ring round the eye.
        ring = []
        for i in range(25):
            ph = i / 24 * math.tau
            out = right * math.cos(ph) + up * math.sin(ph)
            row = []
            for j in range(8):
                a = j / 8 * math.tau
                p = centre + look * 0.0215 + out * (0.0290 + 0.0075 * math.cos(a)) + look * 0.0070 * math.sin(a)
                row.append(B.vert(p, mix(RING, SKIN, smooth(0.2, 1.0, math.cos(a))), 0.4, (0, 0.5), {"head": 1.0}))
            ring.append(row)
        B.grid(ring, SKINM, flip=False, wrap=True, cast=False)


# ------------------------------------------------------------------ tail
TAIL_BASE_Z = 1.17


def tail_surface(x, z):
    return 0.090 - 0.050 * (abs(x) / 0.5) ** 1.6 - 0.030 * smooth(1.4, 2.4, z)


def tail_group(k):
    """Share a tail feather at k (-1 left .. 1 right) between the two nearest fan bones, so it opens evenly."""
    f = clamp((k + 0.75) / 0.5, 0.0, 3.0)
    i = int(min(f, 2))
    t = f - i
    return {f"tail.{i}": 1 - t, f"tail.{i + 1}": t}


def build_tail():
    count = 14
    for n in range(count):
        k = (n + 0.5) / count * 2 - 1                  # -1 left .. 1 right
        side = 1 if k > 0 else -1
        m = abs(k)
        root = (m * 0.105, TAIL_BASE_Z - 0.04 * m)
        angle = m * 0.34
        length = 1.20 - 0.30 * m ** 1.4
        tip = (root[0] + math.sin(angle) * length, root[1] + math.cos(angle) * length)

        def colour(u, v, m=m, n=n):
            c = mix(IVORY, SNOW, smooth(0.2, 0.6, u))
            c = mix(c, PEARL, smooth(0.62, 0.90, u) * (0.22 + 0.5 * m))
            c = mix(c, SLATE, smooth(0.80, 0.97, u) * smooth(0.55, 0.95, m) * 0.65)
            c = mix(c, SLATE, smooth(0.35, 1.0, v) * smooth(0.85, 1.0, m) * 0.35)
            return jitter(c, n, 97, 0.035)

        feather(root, ((root[0] + tip[0]) / 2, (root[1] + tip[1]) / 2), tip, 0.092, 0.074, RECTRIX, colour,
                lambda u, k=k: tail_group(k), side, nu=11, surface=tail_surface,
                layer=0.020 * (1 - m), roll=-0.10, tip_shape=0.76, power=2.0, camber=0.12, shaft_lift=0.006)
    # Coverts above and below, in two lengths.
    for row, (cnt, z0, length, width, layer, down) in enumerate((
            (9, 0.98, 0.52, 0.060, 0.040, False), (8, 0.80, 0.38, 0.060, 0.055, False), (8, 0.92, 0.56, 0.065, -0.050, True),
            (7, 0.70, 0.42, 0.066, -0.068, True))):
        for n in range(cnt):
            k = (n + 0.5) / cnt * 2 - 1
            side = 1 if k > 0 else -1
            m = abs(k)
            root = (m * 0.115, z0 + 0.02 * m)
            tip = (m * 0.19 + math.sin(m * 0.2) * 0.1, z0 + length * (1 - 0.18 * m))

            def surf(x, z, down=down):
                hw, t, b = section(min(z, 1.5))
                f = (1 - min(abs(x) / max(hw, 0.04), 0.96) ** 2.2) ** 0.45
                mid = (t + b) / 2
                skin = mid + ((b - mid) if down else (t - mid)) * f
                k = smooth(1.22, 1.52, z)
                return lerp(skin, tail_surface(x, z) + (-0.02 if down else -0.03), k)

            def colour(u, v, n=n, row=row):
                base = mix(IVORY, CREAM, 0.10 if row >= 2 else 0.0)
                return jitter(mix(base, SNOW, smooth(0.5, 0.99, u) * 0.8), n + row * 11, 101, 0.03)

            feather(root, ((root[0] + tip[0]) / 2, (root[1] + tip[1]) / 2), tip, width, width * 0.84, COVERT, colour,
                    lambda u, k=k: blend({"hips": 1.0}, blend({"tail": 1.0}, tail_group(k), 0.55), smooth(0.1, 0.9, u)),
                    side, nu=7, surface=surf, layer=(layer if not down else layer * 0.45) * (1 - 0.45 * m),
                    roll=-0.09 if not down else 0.09, tip_shape=0.5, power=1.5, camber=0.15 if not down else -0.15, down=down)


def stream_weights(side, u):
    s = "R" if side > 0 else "L"
    f = clamp(u * STREAM_BONES - 0.5, 0.0, STREAM_BONES - 1.0)
    i = int(min(f, STREAM_BONES - 2))
    k = f - i
    w = {f"str{i}.{s}": 1 - k, f"str{i + 1}.{s}": k}
    if u < 0.04:
        w = blend({"tail": 1.0}, w, u / 0.04)
    return w


def build_streamers():
    n = 96
    for side in (1, -1):
        rows = []
        for i in range(n + 1):
            u = min(i / n, 0.997)
            p = streamer_point(side, u)
            d = unit(streamer_point(side, min(u + 0.01, 1)) - streamer_point(side, max(u - 0.01, 0)))
            across = unit(np.cross(v3(0, 1, 0), d))
            w = 0.052 * (0.45 + 0.55 * smooth(0.0, 0.06, u)) * (1 - 0.40 * smooth(0.08, 0.55, u))
            w += 0.016 * math.exp(-((u - 0.86) / 0.07) ** 2)          # a slight blade near the end
            w *= max(0.0, 1 - smooth(0.88, 1.0, u)) ** 0.7
            row = []
            for v in (-1.0, -0.45, 0.0, 0.45, 1.0):
                half = max(w, 0.0018)
                q = p + across * (v * half) + v3(0, (0.006 * (1 - 0.6 * u) if v == 0 else -0.004 * v * v), 0)
                c = mix(IVORY, SNOW, smooth(0.0, 0.4, u))
                c = mix(c, mix(SNOW, CREAM, 0.55), smooth(0.7, 1.0, u) * 0.6)
                row.append(B.vert(q, c, 0.45, (u, (v + 1) / 2), stream_weights(side, u)))
            rows.append(row)
        # across = up x along points to +x for both sides, so both face up unflipped.
        B.grid(rows, STREAMER)


# ------------------------------------------------------------------ feet
HIP = v3(0.120, -0.165, 0.430)
ANKLE = v3(0.086, -0.108, 0.930)
TOE = v3(0.086, -0.040, 1.290)


def tube(points, radii, colour, weights, side, mat, n=10, cap=True):
    rows = []
    for i, (p, r) in enumerate(zip(points, radii)):
        d = unit(points[min(i + 1, len(points) - 1)] - points[max(i - 1, 0)])
        a = unit(np.cross(d, v3(0, 1, 0) if abs(d[1]) < 0.9 else v3(1, 0, 0)))
        b = np.cross(d, a)
        row = []
        for j in range(n):
            th = j / n * math.tau
            q = p + (a * math.cos(th) + b * math.sin(th)) * r
            row.append(B.vert(q * v3(side, 1, 1), colour(i / (len(points) - 1), th), 0.5, (i / (len(points) - 1), j / n),
                              sided(weights(i / (len(points) - 1)), side)))
        rows.append(row)
    B.grid(rows, mat, flip=side < 0, wrap=True)
    if cap:
        for row, end in ((rows[0], False), (rows[-1], True)):
            centre = sum(B.p[i] for i in row) / len(row)
            m = B.vert(centre, B.c[row[0]], 0.5, (0, 0.5), B.w[row[0]])
            for j in range(n):
                tri = [row[j], row[(j + 1) % n], m]
                if end == (side < 0):
                    tri.reverse()
                B.face(tri, mat)


def build_feet(side):
    leg = [HIP, mix(HIP, ANKLE, 0.35) + v3(0, 0.008, 0), mix(HIP, ANKLE, 0.7), ANKLE]
    tube(leg, [0.062, 0.050, 0.027, 0.024], lambda u, th: mix(mix(IVORY, CREAM, 0.2), FOOT, smooth(0.45, 0.7, u)),
         lambda u: {"leg": 1.0}, side, FOOTM)
    # Four toes fanned flat, soles up as they trail, with webbing between all of them.
    toes = [(-0.46, 0.215, -0.030), (-0.14, 0.335, 0.0), (0.16, 0.345, 0.006), (0.46, 0.285, 0.0)]
    lines = []
    for t, (angle, length, drop) in enumerate(toes):
        pts = []
        for i in range(6):
            u = i / 5
            pts.append(ANKLE + v3(math.sin(angle) * length * u, 0.058 * u * (length / 0.35) + drop * u - 0.012 * math.sin(u * math.pi),
                                  math.cos(angle) * length * u))
        lines.append(pts)
        tube(pts, [0.022, 0.018, 0.016, 0.013, 0.011, 0.004], lambda u, th: mix(mix(FOOT, TOE_LINE, max(0.0, -math.sin(th)) ** 6), CLAW, smooth(0.86, 1.0, u)),
             lambda u: {"foot": 1.0}, side, FOOTM, n=7)
    for a, b in zip(lines, lines[1:]):
        rows = []
        for i in range(5):
            row = []
            for j in range(5):
                k = j / 4
                reach = i / 4 * (0.88 - 0.20 * math.sin(k * math.pi))
                f = reach * 5
                i0 = min(int(f), 4)
                pa = mix(a[i0], a[i0 + 1], f - i0)
                pb = mix(b[i0], b[i0 + 1], f - i0)
                p = mix(pa, pb, k) + v3(0, 0.004, 0) * math.sin(k * math.pi)
                row.append(B.vert(p * v3(side, 1, 1), mix(FOOT, SKIN, 0.4), 0.55, (i / 4, k), sided({"foot": 1.0}, side)))
            rows.append(row)
        B.grid(rows, FOOTM, flip=side < 0, cast=False)


# ------------------------------------------------------------------ the rig
def bone_table():
    bones = [("root", None, v3(0, 0, 0), v3(0, 0, -0.5)),
             ("hips", "root", v3(0, 0.02, 0.55), v3(0, 0.04, 1.17)),
             ("tail", "hips", v3(0, 0.06, 1.17), v3(0, 0.06, 1.55))]
    for i, k in enumerate((-0.75, -0.25, 0.25, 0.75)):
        a = v3(k * 0.12, 0.07, 1.16)
        bones.append((f"tail.{i}", "tail", a, a + v3(math.sin(k * 0.34) * 0.9, 0, math.cos(k * 0.34) * 0.9)))
    bones += [("neck1", "root", v3(0, 0.08, -0.72), v3(0, 0.13, -1.06)),
              ("neck2", "neck1", v3(0, 0.13, -1.06), v3(0, 0.19, -1.45)),
              ("head", "neck2", v3(0, 0.19, -1.45), v3(0, 0.20, -1.95))]
    for s, side in (("R", 1), ("L", -1)):
        m = v3(side, 1, 1)
        bones += [(f"pata.{s}", "root", SHOULDER * m, WRIST * m),
                  (f"humerus.{s}", "root", SHOULDER * m, ELBOW * m),
                  (f"forearm.{s}", f"humerus.{s}", ELBOW * m, WRIST * m),
                  (f"hand.{s}", f"forearm.{s}", WRIST * m, HANDTIP * m),
                  (f"alula.{s}", f"hand.{s}", v3(2.13, 0.27, -0.84) * m, v3(2.55, 0.27, -0.78) * m),
                  (f"tert.{s}", f"humerus.{s}", v3(0.80, wing_y(0.8, -0.35), -0.36) * m, v3(0.80, 0.19, 0.55) * m)]
        for g in range(SEC_GROUPS):
            x = lerp(1.12, 2.075, (g + 0.5) / SEC_GROUPS)
            z = sec_root_z(x)
            bones.append((f"sec{g}.{s}", f"forearm.{s}", v3(x, wing_y(x, z), z) * m, v3(x + 0.1, 0.2, float(curve(TE, x + 0.1)[0])) * m))
        for p in range(7):
            mine = [q for q in PRIMARIES if q[5] == p]
            rx = sum(q[0][0] for q in mine) / len(mine)
            rz = sum(q[0][1] for q in mine) / len(mine)
            tx = sum(q[2][0] for q in mine) / len(mine)
            tz = sum(q[2][1] for q in mine) / len(mine)
            bones.append((f"prim{p}.{s}", f"hand.{s}", v3(rx, wing_y(rx, rz) - 0.02, rz) * m, v3(tx, 0.19, tz) * m))
        parent = "tail"
        for i in range(STREAM_BONES):
            bones.append((f"str{i}.{s}", parent, streamer_point(side, i / STREAM_BONES), streamer_point(side, (i + 1) / STREAM_BONES)))
            parent = f"str{i}.{s}"
        bones += [(f"leg.{s}", "hips", HIP * m, ANKLE * m), (f"foot.{s}", f"leg.{s}", ANKLE * m, TOE * m)]
    return bones


def to_blender(p):
    return Vector((-p[0], p[2], p[1]))


def occlusion(P, N, wings, verts):
    tris = []
    for f, cast, wing in zip(B.faces, B.cast, B.wing):
        if not cast or (wing and not wings):
            continue
        for k in range(1, len(f) - 1):
            tris.append((f[0], f[k], f[k + 1]))
    bvh = BVHTree.FromPolygons([Vector(p) for p in P], tris)
    nd = 40
    gold = math.pi * (3 - math.sqrt(5))
    dirs = []
    for i in range(nd):
        r = math.sqrt((i + 0.5) / nd)
        phi = i * gold
        dirs.append((r * math.cos(phi), r * math.sin(phi), math.sqrt(max(0.0, 1 - r * r))))
    reach = 0.26
    ao = np.ones(len(P))
    for vi in verts:
        n = N[vi]
        t1 = unit(np.cross(n, (1, 0, 0) if abs(n[0]) < 0.9 else (0, 1, 0)))
        t2 = np.cross(n, t1)
        o = Vector(P[vi] + n * 0.0045)
        occ = 0.0
        for d in dirs:
            w = t1 * d[0] + t2 * d[1] + n * d[2]
            hit = bvh.ray_cast(o, Vector(w), reach)
            if hit[0] is not None:
                occ += 1.0 - (hit[3] / reach) ** 0.8
        ao[vi] = 1.0 - occ / nd
    return ao


def patch_extra(path, uv):
    """The exporter leaves the last two bytes of `extra` empty; put each vertex's place on its feather there."""
    data = bytearray(open(path, "rb").read())
    length = struct.unpack_from("<I", data, 8)[0]
    header = json.loads(data[12:12 + length].decode())
    at = 12 + length + header["attributes"]["extra"]["offset"]
    assert header["vertices"] == len(uv)
    q = np.clip(np.array(uv) * 255 + 0.5, 0, 255).astype(np.uint8)
    for i in range(len(uv)):
        data[at + 4 * i + 2] = q[i, 0]
        data[at + 4 * i + 3] = q[i, 1]
    open(path, "wb").write(data)


def main():
    build_body()
    build_contours()
    build_bill()
    build_eyes()
    for side in (1, -1):
        B.in_wing = True
        build_wing(side)
        B.in_wing = False
        build_scapulars(side)
        build_feet(side)
    build_tail()
    build_streamers()
    log(f"{len(B.p)} vertices, {len(B.faces)} faces")

    # Topmost faces first: the eye is mostly above, so what lies underneath is rejected early.
    order = sorted(range(len(B.faces)), key=lambda i: (-sum(B.p[v][1] for v in B.faces[i]) / len(B.faces[i]), i))
    B.faces, B.mat, B.cast, B.wing = ([a[i] for i in order] for a in (B.faces, B.mat, B.cast, B.wing))

    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    mesh = bpy.data.meshes.new("bird")
    mesh.from_pydata([to_blender(p) for p in B.p], [], [list(f) for f in B.faces])
    for name in MATERIALS:
        mesh.materials.append(bpy.data.materials.new(name))
    mesh.polygons.foreach_set("material_index", np.array(B.mat, np.int32))
    mesh.update()
    assert len(mesh.vertices) == len(B.p) and len(mesh.polygons) == len(B.faces)
    obj = bpy.data.objects.new("bird", mesh)
    bpy.context.scene.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj

    nv = len(mesh.vertices)
    P = np.zeros(nv * 3)
    mesh.vertices.foreach_get("co", P)
    P = P.reshape(-1, 3)
    N = np.zeros(nv * 3)
    mesh.vertices.foreach_get("normal", N)
    N = N.reshape(-1, 3)
    bad = np.linalg.norm(N, axis=1) < 0.5
    N[bad] = (0, 0, 1)
    log(f"tracing occlusion ({bad.sum()} degenerate normals)")
    ao = occlusion(P, N, True, range(nv))
    # The wings lift off the flanks and back, so what they shade at rest is mostly forgiven.
    winged = np.zeros(nv, bool)
    for f, wing in zip(B.faces, B.wing):
        for i in f:
            winged[i] |= wing
    body = np.nonzero(~winged)[0]
    ao[body] = 0.25 * ao[body] + 0.75 * occlusion(P, N, False, body)[body]
    mats = np.zeros(nv, int)
    for f, m in zip(B.faces, B.mat):
        for i in f:
            mats[i] = m
    # Feather sheets are lit from both sides, so their roots are not left black.
    floor = np.where(np.isin(mats, [PRIMARY, SECONDARY, RECTRIX, COVERT, CONTOUR]), 0.48, 0.40)
    floor[np.isin(mats, [EYE, SKINM])] = 0.75
    floor[mats == STREAMER] = 0.85
    ao = np.clip(ao * 1.04, floor, 1.0)
    log(f"occlusion mean {ao.mean():.3f}")

    attr = mesh.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
    rgba = np.concatenate([np.array(B.c), ao[:, None]], 1).astype(np.float32)
    attr.data.foreach_set("color", rgba.ravel())
    ra = mesh.attributes.new("Rough", "FLOAT", "POINT")
    ra.data.foreach_set("value", np.array(B.r, np.float32))

    arm_data = bpy.data.armatures.new("bird_rig")
    arm = bpy.data.objects.new("bird_rig", arm_data)
    bpy.context.scene.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    eb = {}
    for name, parent, a, b in bone_table():
        e = arm_data.edit_bones.new(name)
        e.head, e.tail = to_blender(a), to_blender(b)
        if parent:
            e.parent = eb[parent]
        eb[name] = e
    bpy.ops.object.mode_set(mode="OBJECT")
    names = [b[0] for b in bone_table()]
    log(f"{len(names)} bones (limit {hero_io.MAX_BONES})")

    groups = {}
    for i, w in enumerate(B.w):
        for name, value in w.items():
            if name not in names:
                raise ValueError(f"vertex {i} weighted to unknown bone {name!r}")
            if name not in groups:
                groups[name] = obj.vertex_groups.new(name=name)
            groups[name].add([i], float(value), "REPLACE")

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    hero_io.export(OUT, obj, arm, "bird")
    patch_extra(OUT, B.uv)
    lo, hi = np.min(B.p, axis=0), np.max(B.p, axis=0)
    log(f"span {hi[0] - lo[0]:.2f} m, bill tip to streamer tips {hi[2] - lo[2]:.2f} m, lowest {lo[1]:.2f}, highest {hi[1]:.2f}")
    log(f"{os.path.getsize(OUT) / 1024:.0f} KB")
    if BLEND:
        bpy.ops.wm.save_as_mainfile(filepath=BLEND)
    log("done")


main()
