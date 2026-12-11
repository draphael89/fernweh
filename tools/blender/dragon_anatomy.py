"""The dragon's measures and the surfaces built from them.

Everything here is authored at the horse's size, in "studio units", so the distance-field tools
the horse was made with (horse_sdf.py, horse_remesh.py) keep their tolerances; dragon.py grows
the finished model by SCALE at the end. Blender space: the dragon faces -Y, +Z is up, its left
is +X; the origin is the middle of the body between the wing shoulders.

Nothing is random: noise comes from integer hashes.
"""
import math

import numpy as np

import horse_sdf as sdf
from horse_sdf import v3, unit, smoothstep

SCALE = 12.0          # metres to one studio unit

# ------------------------------------------------------------------------------- joints
# The left side; the right mirrors it in x.
NECK_BASE = v3(0, -0.60, 0.07)
NECK = [NECK_BASE, v3(0, -0.75, 0.145), v3(0, -0.90, 0.225), v3(0, -1.05, 0.300), v3(0, -1.20, 0.365),
        v3(0, -1.34, 0.415), v3(0, -1.46, 0.445)]           # six neck bones; the last point is the skull's joint
SKULL = NECK[-1]
SNOUT = v3(0, -1.985, 0.330)                                # tip of the upper jaw
JAW_HINGE = v3(0, -1.535, 0.380)
JAW_TIP = v3(0, -1.960, 0.262)
MOUTH = v3(0, -1.930, 0.305)                                # where fire leaves: between the front teeth
SPINE = [v3(0, 0.62, 0.03), v3(0, 0.33, 0.03), v3(0, 0.04, 0.02), v3(0, -0.26, 0.02), NECK_BASE]   # hips .. chest
TAIL = [SPINE[0]] + [v3(0, 0.62 + 2.36 * (1 - (1 - (i + 1) / 10) ** 1.22), 0.03 - 0.10 * ((i + 1) / 10) ** 1.4) for i in range(10)]

WING = {
    "shoulder": v3(0.150, -0.235, 0.185),
    "elbow": v3(0.800, -0.060, 0.245),
    "wrist": v3(1.640, -0.430, 0.275),
    "hand": v3(1.770, -0.470, 0.275),          # a short palm the fingers spring from
    "thumb": v3(1.800, -0.740, 0.262),
}
# Fingers from the palm: three joints and a tip each, leading finger first.
FINGERS = [
    [v3(1.770, -0.470, 0.275), v3(2.320, -0.330, 0.262), v3(2.760, -0.120, 0.240), v3(3.080, 0.150, 0.215)],
    [v3(1.770, -0.455, 0.275), v3(2.230, -0.020, 0.262), v3(2.540, 0.430, 0.240), v3(2.700, 0.900, 0.215)],
    [v3(1.760, -0.440, 0.275), v3(2.020, 0.180, 0.260), v3(2.130, 0.740, 0.240), v3(2.080, 1.290, 0.218)],
    [v3(1.745, -0.430, 0.275), v3(1.740, 0.250, 0.258), v3(1.600, 0.800, 0.240), v3(1.330, 1.300, 0.220)],
]
FLANK = [v3(0.150, -0.235, 0.150), v3(0.215, 0.100, 0.100), v3(0.185, 0.480, 0.085), v3(0.115, 0.880, 0.050)]   # where the wing's skin joins the body
PROP = v3(0.085, -0.640, 0.135)                # the front web runs from the root of the neck to the wrist

HIND = {
    "hip": v3(0.175, 0.600, -0.030),
    "knee": v3(0.245, 0.330, -0.300),
    "hock": v3(0.240, 0.650, -0.510),
    "ankle": v3(0.240, 0.540, -0.685),
    "toe": v3(0.240, 0.330, -0.720),
}
FORE = {
    "shoulder": v3(0.180, -0.360, -0.110),
    "elbow": v3(0.235, -0.180, -0.370),
    "wrist": v3(0.230, -0.360, -0.630),
    "toe": v3(0.230, -0.540, -0.720),
}
SOLE = -0.735                                   # the ground under a standing dragon


def mirror(p):
    return np.array([-p[0], p[1], p[2]])


def side_of(p, side):
    return p * np.array([side, 1, 1])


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


# ------------------------------------------------------------------------------- the body's field

# Along the back from the tail's tip to the skull: (y, z, above, below, half width, upper and lower exponents).
BODY = [
    (2.980, -0.070, 0.006, 0.006, 0.006, 2.0, 2.0),
    (2.700, -0.062, 0.022, 0.020, 0.018, 1.7, 2.0),
    (2.300, -0.045, 0.040, 0.036, 0.033, 1.6, 2.0),
    (1.800, -0.022, 0.064, 0.058, 0.055, 1.6, 2.1),
    (1.300, 0.000, 0.094, 0.090, 0.086, 1.6, 2.1),
    (0.950, 0.014, 0.124, 0.130, 0.122, 1.6, 2.2),
    (0.640, 0.020, 0.160, 0.180, 0.172, 1.7, 2.2),
    (0.330, 0.018, 0.158, 0.172, 0.158, 1.7, 2.3),
    (0.040, 0.004, 0.180, 0.230, 0.196, 1.7, 2.3),
    (-0.250, -0.010, 0.206, 0.292, 0.226, 1.7, 2.2),
    (-0.460, 0.000, 0.196, 0.276, 0.206, 1.7, 2.1),
    (-0.620, 0.050, 0.150, 0.190, 0.150, 1.7, 2.1),
    (-0.760, 0.128, 0.112, 0.128, 0.108, 1.7, 2.1),
    (-0.910, 0.212, 0.094, 0.100, 0.086, 1.7, 2.1),
    (-1.060, 0.292, 0.084, 0.088, 0.076, 1.7, 2.1),
    (-1.210, 0.360, 0.078, 0.082, 0.070, 1.7, 2.1),
    (-1.350, 0.412, 0.076, 0.080, 0.068, 1.7, 2.1),
    (-1.470, 0.440, 0.078, 0.080, 0.070, 1.8, 2.1),
]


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


def build_field(h):
    F = sdf.Field(h, (-0.62, -2.10, -0.80), (0.62, 3.02, 0.62))
    F.apply(sdf.Loft(stations(BODY)), 0.0)
    for side in (1, -1):
        m = np.array([side, 1, 1])
        hip, knee, hock, ankle, toe = (HIND[k] * m for k in ("hip", "knee", "hock", "ankle", "toe"))
        F.apply(sdf.Ellipsoid(hip + v3(0.02 * side, -0.07, -0.08), (0.115, 0.185, 0.165)), 0.06)
        limb(F, [hip, knee, hock, ankle], [0.118, 0.074, 0.046, 0.040], 0.045)
        limb(F, [ankle, toe + v3(0, 0.06, 0.02)], [0.046, 0.046], 0.03)
        sh, el, wr, toe = (FORE[k] * m for k in ("shoulder", "elbow", "wrist", "toe"))
        F.apply(sdf.Ellipsoid(sh + v3(0, 0.03, -0.03), (0.105, 0.150, 0.150)), 0.06)
        limb(F, [sh, el, wr], [0.098, 0.064, 0.042], 0.045)
        limb(F, [wr, toe + v3(0, 0.07, 0.02)], [0.046, 0.044], 0.03)
        # the wing's shoulder: a mound of flight muscle on the back for the arm to spring from
        ws = WING["shoulder"] * m
        F.apply(sdf.Ellipsoid(ws + v3(-0.03 * side, 0.06, -0.06), (0.125, 0.215, 0.125)), 0.07)
    # a first head, part of the same skin
    head = [(-1.470, 0.440, 0.080, 0.082, 0.072, 1.8, 2.1), (-1.600, 0.445, 0.100, 0.100, 0.100, 1.6, 2.2),
            (-1.760, 0.400, 0.066, 0.078, 0.070, 1.6, 2.2), (-1.900, 0.345, 0.044, 0.054, 0.052, 1.7, 2.2),
            (-1.985, 0.310, 0.026, 0.034, 0.034, 1.8, 2.2)]
    F.apply(sdf.Loft(stations(head)), 0.03)
    return F


def body_colour(P, N):
    """Obsidian over the back, oxblood down the flanks, bone plates under the belly."""
    up = N[:, 2]
    back = smoothstep(-0.25, 0.55, up)
    belly = smoothstep(-0.45, -0.85, up) * smoothstep(0.34, 0.10, np.abs(P[:, 0]))
    col = np.outer(1 - back, (0.150, 0.022, 0.014)) + np.outer(back, (0.020, 0.018, 0.024))
    col = col * (1 - belly[:, None]) + np.outer(belly, (0.42, 0.30, 0.16))
    return col, 0.42 + 0.18 * belly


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
    """Triangles over a grid of points P[i][j]; rows that close to a point are welded later by weights alone."""
    ni, nj = P.shape[:2]
    idx = np.arange(ni * nj).reshape(ni, nj)
    a, b, c, d = idx[:-1, :-1].ravel(), idx[1:, :-1].ravel(), idx[1:, 1:].ravel(), idx[:-1, 1:].ravel()
    F = np.concatenate([np.stack([a, b, c], 1), np.stack([a, c, d], 1)])
    if flip:
        F = F[:, ::-1]
    return P.reshape(-1, 3), F
