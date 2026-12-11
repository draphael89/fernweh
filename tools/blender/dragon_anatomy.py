"""The dragon's measures and the surfaces built from them.

Everything here is authored at the horse's size, in "studio units", so the distance-field tools
the horse was made with (horse_sdf.py, horse_remesh.py) keep their tolerances; dragon.py grows
the finished model by SCALE at the end. Blender space: the dragon faces -Y, +Z is up, its left
is +X; the origin is the middle of the body between the wing shoulders.

The trunk, neck, tail and legs are one skin from one distance field. The skull and the lower jaw
are fields of their own, finer, and stay rigid on their bones, so the mouth opens cleanly. Horns,
spines, teeth, claws, eyes, tongue and the tail's blade are surfaces of their own.

Nothing is random: noise comes from integer hashes.
"""
import math

import numpy as np

import horse_sdf as sdf
from horse_sdf import v3, unit, smoothstep

SCALE = 12.0          # metres to one studio unit
X = v3(1, 0, 0)

# ------------------------------------------------------------------------------- joints
# The left side; the right mirrors it in x.
NECK_BASE = v3(0, -0.60, 0.060)
NECK = [NECK_BASE, v3(0, -0.745, 0.130), v3(0, -0.895, 0.212), v3(0, -1.045, 0.290), v3(0, -1.195, 0.356),
        v3(0, -1.335, 0.408), v3(0, -1.460, 0.445)]         # six neck bones; the last point is the skull's joint
SKULL = NECK[-1]
SNOUT = v3(0, -2.005, 0.328)                                # tip of the upper jaw
HU = unit(SNOUT - SKULL)                                    # along the head
HN = v3(0, HU[2], -HU[1])                                   # up from it
HEAD_LEN = float(np.linalg.norm(SNOUT - SKULL))


def H(u, n, x=0.0):
    """A point of the head: u along it from the skull's joint, n above its axis, x to the left."""
    return SKULL + HU * u + HN * n + X * x


JAW_HINGE = H(0.075, -0.052)
JAW_TIP = H(0.530, -0.090)
MOUTH = H(0.520, -0.058)                                    # where fire leaves: between the front teeth
SPINE = [v3(0, 0.60, 0.022), v3(0, 0.32, 0.020), v3(0, 0.02, 0.010), v3(0, -0.28, 0.002), NECK_BASE]   # hips .. chest
TAIL_LEN = 2.36
TAIL = [SPINE[0]] + [v3(0, 0.60 + TAIL_LEN * (1 - (1 - (i + 1) / 10) ** 1.22), 0.022 - 0.10 * ((i + 1) / 10) ** 1.4) for i in range(10)]

WING = {
    "shoulder": v3(0.165, -0.250, 0.170),
    "elbow": v3(0.800, -0.070, 0.240),
    "wrist": v3(1.640, -0.440, 0.272),
    "hand": v3(1.770, -0.480, 0.272),          # a short palm the fingers spring from
    "thumb": v3(1.830, -0.780, 0.250),
}
# Fingers from the palm: three joints and a tip each, leading finger first.
FINGERS = [
    [v3(1.770, -0.480, 0.272), v3(2.330, -0.350, 0.262), v3(2.780, -0.130, 0.242), v3(3.100, 0.170, 0.218)],
    [v3(1.770, -0.465, 0.272), v3(2.240, -0.030, 0.262), v3(2.560, 0.440, 0.242), v3(2.720, 0.930, 0.218)],
    [v3(1.760, -0.450, 0.272), v3(2.030, 0.180, 0.260), v3(2.150, 0.760, 0.242), v3(2.100, 1.320, 0.220)],
    [v3(1.745, -0.440, 0.272), v3(1.750, 0.250, 0.258), v3(1.610, 0.810, 0.242), v3(1.340, 1.330, 0.222)],
]
FLANK = [v3(0.165, -0.250, 0.130), v3(0.218, 0.080, 0.085), v3(0.186, 0.470, 0.080), v3(0.118, 0.900, 0.052)]   # where the wing's skin joins the body
PROP = v3(0.150, -0.400, 0.150)                # the front web runs from before the shoulder to the wrist

SOLE = -0.765                                   # the ground under a standing dragon
HIND = {
    "hip": v3(0.180, 0.585, -0.030),
    "knee": v3(0.262, 0.300, -0.300),
    "hock": v3(0.252, 0.640, -0.520),
    "ankle": v3(0.252, 0.520, -0.705),
    "toe": v3(0.252, 0.330, -0.742),
}
FORE = {
    "shoulder": v3(0.190, -0.370, -0.120),
    "elbow": v3(0.250, -0.190, -0.390),
    "wrist": v3(0.244, -0.380, -0.660),
    "toe": v3(0.244, -0.540, -0.742),
}
# Toes: where each springs from the foot, and where its claw begins (left side).
HIND_TOES = [(v3(0.200, 0.470, -0.722), v3(0.150, 0.290, -0.738)), (v3(0.252, 0.455, -0.720), v3(0.252, 0.245, -0.738)),
             (v3(0.304, 0.470, -0.722), v3(0.356, 0.290, -0.738)), (v3(0.250, 0.585, -0.712), v3(0.240, 0.700, -0.738))]
FORE_TOES = [(v3(0.196, -0.450, -0.722), v3(0.146, -0.600, -0.738)), (v3(0.230, -0.468, -0.720), v3(0.212, -0.650, -0.738)),
             (v3(0.268, -0.468, -0.720), v3(0.290, -0.650, -0.738)), (v3(0.300, -0.445, -0.722), v3(0.352, -0.585, -0.738))]


def mirror(p):
    return np.array([-p[0], p[1], p[2]])


def bezier(pts, n):
    """A smooth run through a polyline: Catmull-Rom, n points a span, ends kept."""
    pts = np.asarray(pts, float)
    out = []
    for i in range(len(pts) - 1):
        p0, p1, p2, p3 = pts[max(i - 1, 0)], pts[i], pts[i + 1], pts[min(i + 2, len(pts) - 1)]
        for k in range(n):
            t = k / n
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t
                              + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    out.append(pts[-1])
    return np.array(out)


def polyline_at(pts, u):
    """Points at fractions u of a polyline's length."""
    pts = np.asarray(pts, float)
    seg = np.linalg.norm(np.diff(pts, axis=0), axis=1)
    s = np.concatenate([[0], np.cumsum(seg)])
    q = np.clip(np.asarray(u, float), 0, 1) * s[-1]
    i = np.clip(np.searchsorted(s, q) - 1, 0, len(seg) - 1)
    t = (q - s[i]) / np.maximum(seg[i], 1e-9)
    return pts[i] + (pts[i + 1] - pts[i]) * t[..., None]


def table(rows, x):
    """Straight-line reading of rows (x, values...) at x."""
    rows = np.asarray(rows, float)
    return np.stack([np.interp(x, rows[:, 0], rows[:, k]) for k in range(1, rows.shape[1])], -1)


# ------------------------------------------------------------------------------- the body's field

# Along the back from the tail's tip to the skull: (y, z, above, below, half width, upper and lower exponents).
BODY = [
    (2.840, -0.072, 0.010, 0.009, 0.009, 1.9, 2.0),
    (2.640, -0.064, 0.022, 0.020, 0.018, 1.7, 2.0),
    (2.380, -0.052, 0.040, 0.035, 0.032, 1.6, 2.0),
    (2.050, -0.037, 0.060, 0.053, 0.050, 1.55, 2.1),
    (1.700, -0.021, 0.086, 0.076, 0.072, 1.55, 2.1),
    (1.350, -0.006, 0.116, 0.106, 0.102, 1.55, 2.2),
    (1.040, 0.008, 0.146, 0.142, 0.134, 1.55, 2.2),
    (0.800, 0.016, 0.168, 0.176, 0.166, 1.6, 2.3),
    (0.600, 0.022, 0.180, 0.200, 0.188, 1.6, 2.3),
    (0.400, 0.022, 0.166, 0.180, 0.162, 1.6, 2.4),
    (0.200, 0.016, 0.166, 0.190, 0.164, 1.6, 2.4),
    (0.000, 0.008, 0.184, 0.240, 0.200, 1.6, 2.4),
    (-0.200, 0.000, 0.212, 0.318, 0.248, 1.6, 2.3),
    (-0.360, 0.000, 0.224, 0.350, 0.264, 1.6, 2.2),
    (-0.500, 0.010, 0.218, 0.322, 0.246, 1.6, 2.2),
    (-0.620, 0.048, 0.194, 0.262, 0.208, 1.65, 2.2),
    (-0.740, 0.114, 0.162, 0.204, 0.168, 1.65, 2.2),
    (-0.880, 0.192, 0.134, 0.156, 0.132, 1.65, 2.2),
    (-1.030, 0.272, 0.113, 0.124, 0.106, 1.65, 2.2),
    (-1.180, 0.342, 0.098, 0.106, 0.091, 1.65, 2.2),
    (-1.320, 0.398, 0.090, 0.097, 0.085, 1.7, 2.2),
    (-1.440, 0.436, 0.086, 0.092, 0.081, 1.8, 2.2),
    (-1.520, 0.452, 0.078, 0.082, 0.074, 1.9, 2.2),
]


def _bulked(rows):
    """The trunk made heavier between the hips and the root of the neck, where the flight muscle is."""
    out = []
    for y, z, above, below, width, na, nb in rows:
        f = 1 + 0.13 * float(smoothstep(1.3, 0.5, y) * smoothstep(-1.0, -0.45, y))
        out.append((y, z, above * f, below * f, width * (1 + 1.25 * (f - 1)), na, nb))
    return out


BODY = _bulked(BODY)


def stations(rows, cx=None):
    """Loft stations from a centre line: the section stands square to the line."""
    rows = np.asarray(rows, float)
    c = rows[:, 0:2]
    t = np.zeros_like(c)
    t[1:-1] = c[2:] - c[:-2]
    t[0], t[-1] = c[1] - c[0], c[-1] - c[-2]
    t /= np.linalg.norm(t, axis=1, keepdims=True)
    n = np.stack([t[:, 1], -t[:, 0]], 1)
    a = c + n * rows[:, 2:3]
    b = c - n * rows[:, 3:4]
    um = rows[:, 2] / (rows[:, 2] + rows[:, 3])
    cx = np.zeros(len(rows)) if cx is None else np.asarray(cx, float)
    return np.column_stack([a, b, rows[:, 4], um, rows[:, 5], rows[:, 6], cx])


def limb(F, pts, radii, k):
    for a, b, ra, rb in zip(pts[:-1], pts[1:], radii[:-1], radii[1:]):
        F.apply(sdf.RoundCone(a, b, ra, rb), k)


def ball(F, c, r, k, mode="union"):
    F.apply(sdf.Ellipsoid(c, np.broadcast_to(np.asarray(r, float), (3,))), k, mode)


def lump(F, c, r, k, long_axis=None, mode="union"):
    """An ellipsoid whose first radius lies along long_axis."""
    R = np.eye(3) if long_axis is None else sdf.frame(long_axis, (1, 0, 0) if abs(unit(long_axis)[0]) < 0.9 else (0, 1, 0))
    F.apply(sdf.Ellipsoid(c, r, R), k, mode)


def build_field(h):
    F = sdf.Field(h, (-0.66, -1.60, -0.80), (0.66, 2.90, 0.50))
    F.apply(sdf.Loft(stations(BODY)), 0.0)
    for side in (1, -1):
        m = np.array([side, 1, 1])
        # hind leg: a deep thigh, a lean second thigh, a long hock, a broad foot
        hip, knee, hock, ankle = (HIND[k] * m for k in ("hip", "knee", "hock", "ankle"))
        lump(F, hip + v3(0.030 * side, -0.090, -0.100), (0.250, 0.165, 0.125), 0.070, long_axis=knee - hip + v3(0, 0.10, 0))
        lump(F, (hip + knee) / 2 + v3(0.012 * side, 0.060, 0.010), (0.195, 0.128, 0.098), 0.050, long_axis=knee - hip)
        limb(F, [hip, knee], [0.132, 0.096], 0.050)
        lump(F, knee + (hock - knee) * 0.30 + v3(0, 0.018, 0.012), (0.168, 0.088, 0.072), 0.040, long_axis=hock - knee)
        limb(F, [knee, hock, ankle], [0.088, 0.056, 0.052], 0.040)
        ball(F, hock + v3(0, 0.022, 0.012), 0.058, 0.030)                       # the point of the hock
        lump(F, ankle + v3(0, -0.035, -0.012), (0.102, 0.088, 0.048), 0.035, long_axis=(0, 1, 0))
        for root, tip in HIND_TOES:
            root, tip = root * m, tip * m
            mid = (root + tip) / 2 + v3(0, 0, 0.022)
            limb(F, [root, mid, tip], [0.037, 0.033, 0.025], 0.016)
        # foreleg: a heavy shoulder and arm, a long forearm, a hand that grips
        sh, el, wr = (FORE[k] * m for k in ("shoulder", "elbow", "wrist"))
        lump(F, sh + v3(0.010 * side, 0.040, 0.020), (0.212, 0.152, 0.116), 0.070, long_axis=el - sh + v3(0, 0.05, 0.10))
        lump(F, (sh + el) / 2 + v3(0.012 * side, 0.040, 0.0), (0.172, 0.112, 0.090), 0.050, long_axis=el - sh)
        limb(F, [sh, el], [0.116, 0.084], 0.050)
        lump(F, el + (wr - el) * 0.28 + v3(0, -0.014, 0.0), (0.156, 0.078, 0.066), 0.040, long_axis=wr - el)
        limb(F, [el, wr], [0.076, 0.052], 0.040)
        ball(F, el + v3(0, 0.030, 0.010), 0.054, 0.030)                         # the point of the elbow
        lump(F, wr + v3(0, -0.060, -0.040), (0.096, 0.084, 0.046), 0.035, long_axis=(0, 1, 0))
        for root, tip in FORE_TOES:
            root, tip = root * m, tip * m
            mid = (root + tip) / 2 + v3(0, 0, 0.024)
            limb(F, [root, mid, tip], [0.034, 0.030, 0.023], 0.016)
        # the wing's shoulder: a mound of flight muscle on the back for the arm to spring from
        ws = WING["shoulder"] * m
        lump(F, ws + v3(-0.035 * side, 0.070, -0.050), (0.275, 0.150, 0.150), 0.080, long_axis=(0.25 * side, 1, 0.1))
        limb(F, [ws + v3(-0.02 * side, 0, -0.02), ws + (WING["elbow"] * m - ws) * 0.30], [0.118, 0.092], 0.050)
        # the breast: two slabs of flight muscle either side of the keel
        lump(F, v3(0.090 * side, -0.330, -0.215), (0.270, 0.125, 0.120), 0.060, long_axis=(0, 1, 0.25))
    return F


# The trunk's axis for laying scales along it: the middle of each section, tail first, then the head.
def trunk_axis():
    rows = np.asarray(BODY, float)
    pts = [v3(0, r[0], r[1]) for r in rows]
    radius = [(r[2] + r[3] + 2 * r[4]) / 4 for r in rows]
    for u, r in ((0.12, 0.085), (0.30, 0.062), (HEAD_LEN, 0.03)):
        pts.append(H(u, 0.02))
        radius.append(r)
    return np.array(pts), np.array(radius)


def nearest_on(P, pts):
    """For each point: arc length along the polyline at its nearest point, the distance, and that point."""
    pts = np.asarray(pts, float)
    seg = np.diff(pts, axis=0)
    L = np.linalg.norm(seg, axis=1)
    start = np.concatenate([[0], np.cumsum(L)])
    best = np.full(len(P), 1e9)
    s = np.zeros(len(P))
    at = np.zeros((len(P), 3))
    for i in range(len(seg)):
        t = np.clip(((P - pts[i]) @ seg[i]) / L[i] ** 2, 0, 1)
        q = pts[i] + t[:, None] * seg[i]
        d = np.linalg.norm(P - q, axis=1)
        m = d < best
        best[m], s[m], at[m] = d[m], start[i] + t[m] * L[i], q[m]
    return s, best, at


def throat_span():
    """How far along the body (from the tail's tip) the root of the neck and the skull's joint lie."""
    pts, _ = trunk_axis()
    s, _, _ = nearest_on(np.array([NECK_BASE, SKULL]) * np.array([0, 1, 1]), pts)
    return float(s[0]), float(s[1])


S_MAX = 5.6           # the longest run along the body the first free byte can hold, studio units
G_MAX = 1.0           # and the widest half girth the second can


def trunk_param(P):
    """(s, g): how far along the body from the tail's tip, and how far round from the back's
    midline (0) to the belly's (about pi x the body's radius there). Both in studio units."""
    pts, radius = trunk_axis()
    s, _, at = nearest_on(P * np.array([0, 1, 1]), pts)
    seg = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))])
    r = np.interp(s, seg, radius)
    i = np.clip(np.searchsorted(seg, s) - 1, 0, len(pts) - 2)
    along = pts[i + 1] - pts[i]
    along /= np.linalg.norm(along, axis=1, keepdims=True)
    up = np.stack([np.zeros(len(P)), along[:, 2], -along[:, 1]], 1)
    up *= np.where(up[:, 2] < 0, -1, 1)[:, None]
    d = P - at
    angle = np.arctan2(np.abs(P[:, 0]), np.sum(d * up, 1))
    return s, angle * r


def limb_param(P, pts, radii):
    """The same for a leg: along it from the body, and round it from its front."""
    s, _, at = nearest_on(P, pts)
    seg = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))])
    r = np.interp(s, seg, radii)
    d = P - at
    angle = np.arctan2(np.abs(d[:, 0]) + 1e-9, -d[:, 1])
    return s, angle * r


# ------------------------------------------------------------------------------- the head

# Along the head: (u, top, mouth line, half width, upper exponent, lower exponent).
SKULL_ROWS = [
    (-0.050, 0.074, -0.066, 0.082, 2.0, 2.2),
    (0.000, 0.096, -0.068, 0.106, 2.0, 2.3),
    (0.060, 0.116, -0.066, 0.130, 2.0, 2.4),          # widest: the jaw's muscles
    (0.125, 0.128, -0.058, 0.132, 2.0, 2.4),          # the brow
    (0.190, 0.108, -0.050, 0.110, 2.0, 2.3),
    (0.250, 0.076, -0.046, 0.084, 1.9, 2.3),          # the dip before the snout
    (0.320, 0.058, -0.044, 0.066, 1.9, 2.3),
    (0.400, 0.055, -0.044, 0.059, 1.9, 2.3),
    (0.460, 0.064, -0.044, 0.060, 2.0, 2.3),          # the nose stands up again
    (0.505, 0.060, -0.046, 0.055, 2.0, 2.3),
    (0.535, 0.037, -0.052, 0.039, 2.0, 2.2),
    (0.553, 0.006, -0.050, 0.016, 2.0, 2.2),
]
# The lower jaw: (u, its upper edge, its lower edge, half width, exponents). At rest the mouth stands a little open.
JAW_ROWS = [
    (0.030, -0.040, -0.118, 0.076, 2.2, 2.0),
    (0.080, -0.062, -0.142, 0.108, 2.4, 2.1),         # the jaw's angle, deep
    (0.150, -0.068, -0.132, 0.106, 2.6, 2.2),
    (0.230, -0.066, -0.112, 0.084, 2.6, 2.2),
    (0.320, -0.066, -0.098, 0.066, 2.6, 2.2),
    (0.410, -0.068, -0.094, 0.057, 2.6, 2.2),
    (0.480, -0.072, -0.098, 0.052, 2.4, 2.1),         # the chin
    (0.520, -0.078, -0.098, 0.040, 2.2, 2.0),
    (0.538, -0.084, -0.092, 0.016, 2.0, 2.0),
]
EYE = (0.176, 0.046, 0.089)           # u, n, x of the eye's middle
EYE_R = 0.0225


def head_stations(rows):
    out = []
    for u, top, low, w, na, nb in rows:
        a, b = H(u, top), H(u, low)
        out.append((a[1], a[2], b[1], b[2], w, 0.46, na, nb, 0.0))
    return np.array(out)


def head_box():
    lo = np.min([H(-0.12, -0.20, -0.20), H(0.60, -0.20, -0.20), H(-0.12, 0.22, -0.20), H(0.60, 0.22, 0.20)], 0)
    hi = np.max([H(-0.12, -0.20, 0.20), H(0.60, -0.20, 0.20), H(-0.12, 0.22, 0.20), H(0.60, 0.22, 0.20)], 0)
    return lo, hi


def build_skull(h):
    lo, hi = head_box()
    F = sdf.Field(h, lo, hi)
    F.apply(sdf.Loft(head_stations(SKULL_ROWS), per=12), 0.0)
    for side in (1, -1):
        # the brow: a heavy ridge over the eye, running back into the horn's root
        limb(F, [H(0.268, 0.074, 0.050 * side), H(0.196, 0.104, 0.104 * side), H(0.090, 0.132, 0.106 * side), H(0.010, 0.122, 0.090 * side)],
             [0.016, 0.036, 0.042, 0.040], 0.022)
        # the cheek: the muscle that shuts the jaw
        lump(F, H(0.066, -0.006, 0.108 * side), (0.086, 0.058, 0.042), 0.030, long_axis=HU)
        # the ridge under the eye, running forward along the upper lip
        limb(F, [H(0.110, 0.012, 0.112 * side), H(0.240, -0.004, 0.090 * side), H(0.400, -0.010, 0.066 * side)], [0.018, 0.014, 0.010], 0.018)
        # the nostril's mound
        lump(F, H(0.486, 0.048, 0.034 * side), (0.034, 0.018, 0.016), 0.014, long_axis=HU)
    # the ridge down the middle of the snout
    limb(F, [H(0.150, 0.118), H(0.270, 0.086), H(0.420, 0.064), H(0.500, 0.058)], [0.022, 0.016, 0.012, 0.010], 0.020)
    for side in (1, -1):
        ball(F, H(EYE[0], EYE[1], EYE[2] * side), EYE_R * 1.30, 0.012, "subtract")
        lump(F, H(0.500, 0.050, 0.046 * side), (0.016, 0.008, 0.007), 0.006, long_axis=HU + HN * 0.3, mode="subtract")
    return F


def build_jaw(h):
    lo, hi = head_box()
    F = sdf.Field(h, lo, hi)
    F.apply(sdf.Loft(head_stations(JAW_ROWS), per=12), 0.0)
    for side in (1, -1):
        lump(F, H(0.085, -0.100, 0.094 * side), (0.066, 0.046, 0.030), 0.024, long_axis=HU)       # the jaw's angle
    # the tongue's bed: the floor of the mouth is hollowed between the tooth rows
    lump(F, H(0.300, -0.058), (0.215, 0.016, 0.050), 0.012, long_axis=HU, mode="subtract")
    return F


def head_param(P):
    """Scales on the head follow it the same way: along from the skull's joint, round from its top."""
    u = (P - SKULL) @ HU
    n = (P - SKULL) @ HN
    r = np.interp(u, [0, 0.13, 0.30, 0.55], [0.090, 0.110, 0.070, 0.045])
    angle = np.arctan2(np.abs(P[:, 0]), n + 0.02)
    return u, angle * r


# ------------------------------------------------------------------------------- meshes made directly

def tube(path, radii, n=10, cap=True, squash=1.0, up=(0, 0, 1)):
    """A round skin along a path. Returns V, F (triangles) and each vertex's place along it."""
    path = np.asarray(path, float)
    radii = np.broadcast_to(np.asarray(radii, float), (len(path),))
    t = np.zeros_like(path)
    t[1:-1] = path[2:] - path[:-2]
    t[0], t[-1] = path[1] - path[0], path[-1] - path[-2]
    t /= np.linalg.norm(t, axis=1, keepdims=True)
    V, U = [], []
    side = unit(np.cross(t[0], up))
    seg = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
    for i in range(len(path)):
        side = unit(side - (side @ t[i]) * t[i])
        top = np.cross(side, t[i])
        for k in range(n):
            a = 2 * math.pi * k / n
            V.append(path[i] + radii[i] * (math.cos(a) * side + math.sin(a) * squash * top))
            U.append(seg[i] / seg[-1])
    F = []
    for i in range(len(path) - 1):
        for k in range(n):
            a, b = i * n + k, i * n + (k + 1) % n
            c, d = a + n, b + n
            F += [(a, b, d), (a, d, c)]
    if cap:
        for i, flip in ((0, True), (len(path) - 1, False)):
            V.append(path[i])
            U.append(seg[i] / seg[-1])
            c = len(V) - 1
            for k in range(n):
                a, b = i * n + k, i * n + (k + 1) % n
                F.append((c, b, a) if not flip else (c, a, b))
    return np.array(V), np.array(F, np.int64), np.array(U)


def sheet(P, flip=False):
    """Triangles over a grid of points P[i][j]."""
    ni, nj = P.shape[:2]
    idx = np.arange(ni * nj).reshape(ni, nj)
    a, b, c, d = idx[:-1, :-1].ravel(), idx[1:, :-1].ravel(), idx[1:, 1:].ravel(), idx[:-1, 1:].ravel()
    F = np.concatenate([np.stack([a, b, c], 1), np.stack([a, c, d], 1)])
    if flip:
        F = F[:, ::-1]
    return P.reshape(-1, 3), F


def sphere(c, r, u=14, v=9):
    V, F = [], []
    for j in range(v + 1):
        b = math.pi * j / v
        for i in range(u):
            a = 2 * math.pi * i / u
            V.append(c + r * np.array([math.sin(b) * math.cos(a), math.sin(b) * math.sin(a), math.cos(b)]))
    for j in range(v):
        for i in range(u):
            a, b = j * u + i, j * u + (i + 1) % u
            F += [(a, a + u, b + u), (a, b + u, b)]
    return np.array(V), np.array(F, np.int64)


def spike(base, tip, r, n=6, bend=None, rows=4, squash=1.0, up=(0, 0, 1)):
    """A horn, tooth, claw or spine: a tapering skin from base to tip, bowed toward bend."""
    base, tip = np.asarray(base, float), np.asarray(tip, float)
    mid = (base + tip) / 2 + (np.zeros(3) if bend is None else np.asarray(bend, float))
    t = np.linspace(0, 1, rows + 1)[:, None]
    path = base * (1 - t) ** 2 + mid * 2 * t * (1 - t) + tip * t * t
    radii = r * (1 - np.linspace(0, 1, rows + 1) ** 1.35) + r * 0.03
    return tube(path, radii, n=n, squash=squash, up=up)


# The great horns: paths in the head's own measures (u, n, x), root to tip, and their root's radius.
HORNS = [
    ([(0.050, 0.110, 0.080), (-0.100, 0.190, 0.116), (-0.310, 0.250, 0.152), (-0.530, 0.262, 0.166), (-0.700, 0.214, 0.160)], 0.046),
    ([(0.020, 0.046, 0.112), (-0.100, 0.052, 0.166), (-0.240, 0.034, 0.206), (-0.360, -0.004, 0.224)], 0.030),
]


def horn_meshes():
    """(V, F, along, radius at root) for each horn of the left side: ringed where it grows, smooth at the point."""
    out = []
    for path, r in HORNS:
        pts = bezier([H(*p) for p in path], 11)
        t = np.linspace(0, 1, len(pts))
        rings = 0.5 + 0.5 * np.cos(t * len(pts) * 2.6)
        radii = r * (1 - t ** 1.3) * (1 + 0.16 * rings * (1 - t) ** 0.7) + 0.0012
        V, F, u = tube(pts, radii, n=10, squash=0.84, up=HN)
        out.append((V, F, u, r))
    return out


def small_spikes():
    """Lesser spikes of the left side of the head and jaw: (base, tip, radius, bone). A crest of
    four running back from the brow, each shorter than the last; a frill of three at the jaw's
    angle, swept back; a barb under the chin; and the horn on the nose."""
    out = []
    for k in range(4):
        u = 0.130 - 0.044 * k
        reach = 0.105 - 0.020 * k
        out.append((H(u, 0.132 + 0.003 * k, 0.104 - 0.005 * k), H(u - reach, 0.180 + 0.004 * k, 0.128 - 0.002 * k), 0.0150 - 0.0018 * k, "head"))
    for k in range(3):
        u = 0.060 + 0.046 * k
        reach = 0.150 - 0.036 * k
        out.append((H(u, -0.112 + 0.004 * k, 0.108 - 0.008 * k), H(u - reach, -0.150 + 0.008 * k, 0.168 - 0.022 * k), 0.0185 - 0.0030 * k, "jaw"))
    out.append((H(0.492, -0.096, 0.022), H(0.446, -0.150, 0.030), 0.0125, "jaw"))     # under the chin
    out.append((H(0.462, 0.062, 0.0), H(0.400, 0.128, 0.0), 0.0185, "head"))          # on the nose (the midline, made once)
    return out


def teeth():
    """(base, tip, radius, bone) for the left side's teeth. Not a row of pickets: a great fang
    near the front of each jaw, lesser ones between with gaps, and nothing at the back where the
    lips close over."""
    out = []
    upper = [(0.526, 0.026), (0.494, 0.078), (0.452, 0.030), (0.416, 0.052), (0.376, 0.024), (0.340, 0.038),
             (0.300, 0.020), (0.262, 0.026)]
    for u, length in upper:
        w, low = table([(r[0], r[3], r[2]) for r in SKULL_ROWS], u)
        x = w * 0.82
        out.append((H(u, low + 0.012, x), H(u - 0.012 - 0.22 * length, low - length, x * 1.06), 0.0100 + length * 0.135, "head"))
    lower = [(0.512, 0.022), (0.470, 0.062), (0.432, 0.022), (0.396, 0.038), (0.356, 0.018), (0.318, 0.026), (0.280, 0.016)]
    for u, length in lower:
        w, top = table([(r[0], r[3], r[1]) for r in JAW_ROWS], u)
        x = w * 0.78
        out.append((H(u, top - 0.010, x), H(u - 0.008 - 0.18 * length, top + length, x * 1.04), 0.0092 + length * 0.135, "jaw"))
    return out


def tongue():
    """The tongue: a flat forked run along the floor of the mouth. Returns V, F, along."""
    path = bezier([H(0.110, -0.070), H(0.260, -0.062), H(0.400, -0.062), H(0.490, -0.066)], 6)
    t = np.linspace(0, 1, len(path))
    w = 0.040 * (1 - 0.55 * t ** 1.5)
    V, F, u = tube(path, w, n=8, squash=0.30, up=HN)
    return V, F, u


def spine_rows():
    """Spines down the back, skull to tail: (base middle, direction, height, length, bones' place y)."""
    rows = np.asarray(BODY, float)
    c = np.stack([np.zeros(len(rows)), rows[:, 0], rows[:, 1]], 1)[::-1]           # skull first
    up = rows[::-1, 2]
    seg = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(c, axis=0), axis=1))])
    out = []
    s = 0.075
    while s < seg[-1] - 0.34:
        i = int(np.clip(np.searchsorted(seg, s) - 1, 0, len(c) - 2))
        f = (s - seg[i]) / (seg[i + 1] - seg[i])
        p = c[i] + (c[i + 1] - c[i]) * f
        along = unit(c[i + 1] - c[i])                       # toward the tail
        normal = v3(0, -along[2], along[1])
        normal *= 1 if normal[2] > 0 else -1
        r = up[i] + (up[i + 1] - up[i]) * f
        k = s / seg[-1]
        # tall over the neck's root and the shoulders, falling away down the tail
        height = 0.030 + 0.070 * math.exp(-((k - 0.27) / 0.16) ** 2) + 0.030 * math.exp(-((k - 0.05) / 0.07) ** 2) + 0.026 * (1 - k)
        height *= 1 - 0.55 * smoothstep(0.62, 1.0, k)
        length = height * 0.62
        out.append((p + normal * (r - 0.012), along, normal, height, length))
        s += length * 1.28
    return out


def blade(base, along, normal, height, length, lean=0.55):
    """One spine: a flat blade raked toward the tail. Returns V, F, how far up each vertex is."""
    half = length * 0.5
    thick = length * 0.24
    V, U = [], []
    rows = 4
    for j in range(rows + 1):
        t = j / rows
        w = (1 - t) ** 0.9
        centre = base + normal * (height * t) + along * (lean * height * t * t)
        for a, b in ((-half * w, 0.0), (0.0, thick * w), (half * 1.25 * w, 0.0), (0.0, -thick * w)):
            V.append(centre + along * a + X * b)
            U.append(t)
    F = []
    for j in range(rows):
        for k in range(4):
            a, b = j * 4 + k, j * 4 + (k + 1) % 4
            F += [(a, b, b + 4), (a, b + 4, a + 4)]
    return np.array(V), np.array(F, np.int64)[:, ::-1], np.array(U)


def tail_blade():
    """The tail's end: a fluke the tail itself grows into, not a thing stuck on it. Its midrib is
    the tail going on: it starts inside the tail, stands proud of it as the tail thins, and runs
    to the point. Its vanes swell out of the tail's sides from nothing into a broad leaf and draw
    in again; a low crest runs down the rib above and below. Returns V, F, and for every vertex how far along it is (0 root .. 1 point), how far
    out from the rib (0 .. 1 the edge), and whether it is of the upper side."""
    y0, y1 = 2.300, 3.200
    n = 30
    steps = [k / 10 for k in range(10, -11, -1)]
    V, U, E, TOP = [], [], [], []
    for i in range(n + 1):
        t = i / n
        y = y0 + (y1 - y0) * t
        zc = float(np.interp(y, [2.05, 2.38, 2.64, 2.84, 3.20], [-0.037, -0.052, -0.064, -0.072, -0.082]))
        rib = 0.034 * (1 - t) ** 0.8 + 0.004
        w = 0.235 * smoothstep(0.0, 0.42, t) * (1 - smoothstep(0.38, 1.0, t)) ** 0.75 + rib * 0.9

        keel = 0.046 * math.sin(math.pi * smoothstep(0.08, 0.92, t)) ** 0.8      # a low crest down the rib: from the side it is still a blade

        def half(x):
            # the rib's swell under its crest, and a vane that thins to its edge
            return (rib * math.exp(-(x / (1.25 * rib)) ** 2) + keel * math.exp(-(x / (0.5 * rib)) ** 2)
                    + 0.008 * math.sqrt(max(1 - (x / w) ** 2, 0.0)) + 0.0012)

        # round the section: over the top from the left edge to the right, and back underneath;
        # the points crowd toward the rib, where the shape is
        ring = [(f, 1.0) for f in steps] + [(-f, -0.8) for f in steps[1:-1]]
        for f, side in ring:
            x = w * math.copysign(abs(f) ** 1.8, f)
            V.append(v3(x, y, zc + (side * half(x) if abs(f) < 1 else 0.0)))
            U.append(t)
            E.append(abs(f) ** 1.8)
            TOP.append(side > 0)
    m = len(steps) * 2 - 2
    F = []
    for i in range(n):
        for k in range(m):
            a, b = i * m + k, i * m + (k + 1) % m
            F += [(a, b, b + m), (a, b + m, a + m)]
    # the point, closed
    tip = len(V)
    V.append(v3(0, y1 + 0.012, -0.082))
    U.append(1.0)
    E.append(0.0)
    TOP.append(True)
    for k in range(m):
        F.append((n * m + k, n * m + (k + 1) % m, tip))
    return np.array(V), np.array(F, np.int64)[:, ::-1], np.array(U), np.array(E), np.array(TOP)


def claws():
    """(base, tip, bend, radius, bone base name, side) for every claw of the left side."""
    out = []
    for root, tip in HIND_TOES:
        d = unit(tip - root)
        out.append((tip - d * 0.016 + v3(0, 0, 0.006), tip + d * 0.118 + v3(0, 0, -0.022), v3(0, 0, 0.040), 0.0265, "foot"))
    for root, tip in FORE_TOES:
        d = unit(tip - root)
        out.append((tip - d * 0.016 + v3(0, 0, 0.006), tip + d * 0.108 + v3(0, 0, -0.020), v3(0, 0, 0.038), 0.0240, "paw"))
    return out
