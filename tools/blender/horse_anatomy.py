"""The horse itself: joint centres, silhouettes authored from conformation proportions
(withers 1.6 m, head 0.375 of that, body as long as the withers are high), muscle relief, and
the parts that are better built as explicit surfaces than carved from the field (hooves, ears,
eyes and lids).

Blender space: metres, facing -Y, +Z up, the horse's left on +X, hooves on z = 0.
"""
import math

import numpy as np

import horse_sdf as sdf
from horse_sdf import v3, unit, smoothstep, frame, mirror

X = v3(1, 0, 0)

# ----------------------------------------------------------------------------------- joints
# Left side (x > 0). Pasterns and hooves lie on a line 55 degrees from the ground.
FORE = dict(
    scap_top=v3(0.095, -0.35, 1.49), shoulder=v3(0.155, -0.655, 1.105), elbow=v3(0.150, -0.470, 0.900),
    knee=v3(0.135, -0.505, 0.490), fetlock=v3(0.135, -0.508, 0.195), coronet=v3(0.135, -0.5752, 0.099),
    sole=v3(0.135, -0.645, 0.0),
)
HIND = dict(
    hip=v3(0.165, 0.600, 1.235), stifle=v3(0.188, 0.450, 0.915), hock=v3(0.130, 0.812, 0.555),
    fetlock=v3(0.128, 0.812, 0.195), coronet=v3(0.128, 0.7453, 0.099), sole=v3(0.128, 0.6755, 0.0),
)

POLL = v3(0, -1.055, 1.955)
HEAD_ANGLE = math.radians(53)          # the face below horizontal, standing at ease
U = v3(0, -math.cos(HEAD_ANGLE), -math.sin(HEAD_ANGLE))     # poll toward muzzle
N = v3(0, -math.sin(HEAD_ANGLE), math.cos(HEAD_ANGLE))      # toward the face
HEAD_R = np.array([U, X, N])


def H(s, h, x=0.0):
    """A point in the head's frame: s along the face from the poll, h toward the face, x out."""
    return POLL + s * U + h * N + x * X


EYE_S, EYE_H = 0.198, 0.000
MOUTH = -0.060                          # h of the line between the lips
EAR_BASE = (0.034, 0.028, 0.056)       # s, h, x
EAR_LEN = 0.160

TAIL_DOCK = [(v3(0, 0.735, 1.462), 0.074), (v3(0, 0.866, 1.492), 0.058),
             (v3(0, 0.968, 1.452), 0.042), (v3(0, 1.030, 1.362), 0.027)]
DOCK_JOINTS = (v3(0, 0.882, 1.486), v3(0, 0.996, 1.402))      # where tail.1 and tail.2 end

# ----------------------------------------------------------------------------------- silhouettes

# y, bottom z, top z, half width, widest fraction from below, exponent below, exponent above
TRUNK = [
    (-0.772, 1.045, 1.120, 0.020, 0.50, 2.0, 2.0),
    (-0.757, 1.015, 1.200, 0.082, 0.46, 2.0, 2.0),
    (-0.722, 0.962, 1.292, 0.138, 0.45, 2.2, 2.0),
    (-0.662, 0.912, 1.392, 0.178, 0.45, 2.3, 1.9),
    (-0.580, 0.892, 1.480, 0.198, 0.45, 2.4, 1.8),
    (-0.500, 0.874, 1.556, 0.208, 0.45, 2.4, 1.55),
    (-0.405, 0.860, 1.603, 0.216, 0.43, 2.4, 1.42),
    (-0.325, 0.852, 1.598, 0.228, 0.42, 2.4, 1.48),
    (-0.220, 0.846, 1.560, 0.250, 0.42, 2.35, 1.75),
    (-0.100, 0.852, 1.521, 0.264, 0.44, 2.3, 2.0),
    (0.020, 0.874, 1.506, 0.266, 0.46, 2.25, 2.1),
    (0.130, 0.918, 1.512, 0.252, 0.48, 2.2, 2.1),
    (0.240, 0.978, 1.531, 0.234, 0.52, 2.2, 2.1),
    (0.340, 1.012, 1.562, 0.260, 0.54, 2.1, 2.05),
    (0.450, 1.026, 1.590, 0.288, 0.54, 2.1, 2.05),
    (0.560, 1.022, 1.586, 0.298, 0.52, 2.1, 2.05),
    (0.680, 1.012, 1.540, 0.280, 0.50, 2.2, 2.0),
    (0.778, 1.028, 1.468, 0.232, 0.50, 2.2, 1.95),
    (0.848, 1.064, 1.392, 0.172, 0.50, 2.0, 2.0),
    (0.890, 1.122, 1.312, 0.096, 0.50, 2.0, 2.0),
    (0.906, 1.182, 1.252, 0.030, 0.50, 2.0, 2.0),
]

# throat y, z, crest y, z, half width, widest fraction from the throat, exponents
NECK = [
    (-0.470, 0.990, -0.275, 1.480, 0.142, 0.40, 2.2, 1.80),
    (-0.628, 1.042, -0.358, 1.582, 0.178, 0.39, 2.2, 1.88),
    (-0.738, 1.150, -0.458, 1.662, 0.180, 0.37, 2.2, 1.84),
    (-0.792, 1.290, -0.562, 1.758, 0.160, 0.38, 2.2, 1.84),
    (-0.826, 1.428, -0.672, 1.862, 0.133, 0.40, 2.2, 1.88),
    (-0.864, 1.552, -0.790, 1.952, 0.108, 0.43, 2.1, 1.90),
    (-0.912, 1.658, -0.900, 2.004, 0.089, 0.45, 2.1, 1.90),
    (-0.952, 1.730, -0.992, 2.014, 0.076, 0.46, 2.1, 1.76),
    (-0.975, 1.795, -1.066, 1.988, 0.060, 0.48, 2.0, 1.90),
]

# s along the face, jaw h, face h, half width, widest fraction from the jaw, exponents
HEAD = [
    (-0.018, -0.064, -0.016, 0.040, 0.55, 2.0, 2.0),
    (0.020, -0.122, 0.027, 0.066, 0.60, 1.8, 2.2),
    (0.068, -0.176, 0.052, 0.085, 0.68, 1.8, 2.4),
    (0.118, -0.220, 0.063, 0.093, 0.73, 1.8, 2.6),
    (0.170, -0.236, 0.064, 0.100, 0.77, 1.8, 2.6),
    (0.222, -0.222, 0.054, 0.093, 0.77, 1.75, 2.5),
    (0.282, -0.182, 0.040, 0.072, 0.72, 1.8, 2.4),
    (0.342, -0.143, 0.033, 0.057, 0.66, 1.95, 2.4),
    (0.404, -0.121, 0.033, 0.050, 0.60, 2.1, 2.4),
    (0.462, -0.115, 0.038, 0.052, 0.56, 2.3, 2.4),
    (0.512, -0.111, 0.044, 0.053, 0.55, 2.4, 2.3),
    (0.550, -0.105, 0.041, 0.054, 0.52, 2.3, 2.3),
    (0.578, -0.090, 0.029, 0.046, 0.50, 2.1, 2.2),
    (0.595, -0.066, 0.010, 0.028, 0.50, 2.0, 2.0),
]

# Legs: back contour y, z, front contour y, z, half width, widest fraction from the back,
# exponents, centre x
FORE_LEG = [
    (-0.395, 1.115, -0.668, 1.130, 0.046, 0.45, 2.0, 2.0, 0.128),
    (-0.390, 1.025, -0.690, 1.040, 0.066, 0.45, 2.0, 2.0, 0.138),
    (-0.397, 0.950, -0.652, 0.958, 0.067, 0.45, 2.0, 2.0, 0.143),
    (-0.430, 0.888, -0.614, 0.888, 0.059, 0.45, 2.1, 2.0, 0.142),
    (-0.455, 0.826, -0.603, 0.822, 0.058, 0.45, 2.1, 2.0, 0.141),
    (-0.463, 0.750, -0.590, 0.748, 0.054, 0.47, 2.1, 2.0, 0.139),
    (-0.470, 0.662, -0.567, 0.662, 0.045, 0.50, 2.1, 2.2, 0.137),
    (-0.473, 0.586, -0.551, 0.586, 0.037, 0.50, 2.2, 2.6, 0.135),
    (-0.455, 0.532, -0.557, 0.534, 0.041, 0.55, 2.1, 3.3, 0.135),
    (-0.462, 0.492, -0.563, 0.492, 0.044, 0.55, 2.4, 3.6, 0.135),
    (-0.473, 0.455, -0.555, 0.455, 0.037, 0.52, 2.4, 3.2, 0.135),
    (-0.486, 0.420, -0.540, 0.420, 0.029, 0.50, 2.3, 2.4, 0.135),
    (-0.488, 0.350, -0.538, 0.350, 0.0275, 0.50, 2.3, 2.4, 0.135),
    (-0.488, 0.286, -0.538, 0.286, 0.028, 0.50, 2.3, 2.4, 0.135),
    (-0.472, 0.238, -0.549, 0.240, 0.034, 0.50, 2.0, 2.0, 0.135),
    (-0.455, 0.196, -0.562, 0.196, 0.042, 0.50, 2.0, 2.0, 0.135),
    (-0.476, 0.162, -0.569, 0.174, 0.0375, 0.50, 2.0, 2.0, 0.135),
    (-0.509, 0.130, -0.578, 0.164, 0.0365, 0.50, 2.0, 2.0, 0.135),
    (-0.540, 0.084, -0.612, 0.128, 0.0415, 0.50, 2.0, 2.0, 0.135),
    (-0.575, 0.034, -0.643, 0.078, 0.0400, 0.50, 2.0, 2.0, 0.135),
]
HIND_LEG = [
    (0.770, 1.385, 0.385, 1.370, 0.052, 0.50, 2.0, 2.0, 0.122),
    (0.852, 1.285, 0.322, 1.292, 0.090, 0.50, 2.0, 2.0, 0.152),
    (0.890, 1.180, 0.305, 1.186, 0.109, 0.50, 2.0, 2.0, 0.162),
    (0.886, 1.072, 0.315, 1.080, 0.112, 0.48, 2.0, 2.0, 0.167),
    (0.858, 0.976, 0.342, 0.976, 0.102, 0.46, 2.0, 2.0, 0.170),
    (0.832, 0.886, 0.404, 0.884, 0.085, 0.45, 2.0, 2.0, 0.165),
    (0.800, 0.800, 0.498, 0.790, 0.068, 0.45, 2.0, 2.0, 0.155),
    (0.798, 0.721, 0.586, 0.710, 0.052, 0.45, 2.0, 2.0, 0.145),
    (0.826, 0.656, 0.668, 0.643, 0.040, 0.50, 2.0, 2.0, 0.137),
    (0.858, 0.607, 0.720, 0.592, 0.041, 0.55, 2.4, 2.4, 0.132),
    (0.866, 0.561, 0.737, 0.552, 0.046, 0.55, 2.6, 2.6, 0.130),
    (0.848, 0.510, 0.741, 0.510, 0.043, 0.52, 2.6, 2.5, 0.129),
    (0.828, 0.455, 0.763, 0.455, 0.032, 0.50, 2.3, 2.3, 0.128),
    (0.826, 0.360, 0.766, 0.360, 0.031, 0.50, 2.3, 2.3, 0.128),
    (0.827, 0.277, 0.766, 0.277, 0.031, 0.50, 2.3, 2.3, 0.128),
    (0.848, 0.228, 0.761, 0.231, 0.036, 0.50, 2.0, 2.0, 0.128),
    (0.860, 0.194, 0.754, 0.196, 0.042, 0.50, 2.0, 2.0, 0.128),
    (0.842, 0.162, 0.746, 0.174, 0.0375, 0.50, 2.0, 2.0, 0.128),
    (0.812, 0.130, 0.742, 0.164, 0.0365, 0.50, 2.0, 2.0, 0.128),
    (0.780, 0.084, 0.708, 0.128, 0.0408, 0.50, 2.0, 2.0, 0.128),
    (0.745, 0.034, 0.677, 0.078, 0.0394, 0.50, 2.0, 2.0, 0.128),
]


def ear_axis(side):
    return unit(v3(0.23 * side, -0.14, 1.0))


def trunk_stations():
    return [(y, zb, y, zt, w, um, na, nb, 0.0) for y, zb, zt, w, um, na, nb in TRUNK]


def neck_stations():
    return [(ay, az, by, bz, w, um, na, nb, 0.0) for ay, az, by, bz, w, um, na, nb in NECK]


def head_stations():
    out = []
    for s, hb, hf, w, um, na, nb in HEAD:
        a, b = H(s, hb), H(s, hf)
        out.append((a[1], a[2], b[1], b[2], w, um, na, nb, 0.0))
    return out


# ----------------------------------------------------------------------------------- the field

def build_field(h):
    F = sdf.Field(h, lo=(-0.40, -1.56, -0.01), hi=(0.40, 1.11, 2.08))

    def E(c, r, R=None, k=0.05, mode="union", sym=False):
        c = np.asarray(c, float)
        F.apply(sdf.Ellipsoid(c, r, R), k, mode)
        if sym:
            Rm = None if R is None else np.asarray(R) * np.array([-1, 1, 1])[None, :]
            F.apply(sdf.Ellipsoid(mirror(c), r, Rm), k, mode)

    def C(a, b, ra, rb, k=0.04, mode="union", sym=False):
        a, b = np.asarray(a, float), np.asarray(b, float)
        F.apply(sdf.RoundCone(a, b, ra, rb), k, mode)
        if sym:
            F.apply(sdf.RoundCone(mirror(a), mirror(b), ra, rb), k, mode)

    # trunk and neck
    F.apply(sdf.Loft(trunk_stations()), 0.0)
    F.apply(sdf.Loft(neck_stations()), 0.075)

    # muscle masses that carry width: shoulder, arm, quarters
    sh, st = FORE["shoulder"], FORE["scap_top"]
    d = sh - st
    E((st + sh) / 2 + v3(0.026, -0.004, -0.012), (0.255, 0.068, 0.112), frame(d), k=0.085, sym=True)
    E((0.142, -0.505, 1.075), (0.135, 0.070, 0.105), frame(v3(0, -0.75, 0.55)), k=0.08, sym=True)     # triceps
    E((0.072, -0.662, 1.058), (0.068, 0.080, 0.100), k=0.075, sym=True)                               # pectorals
    E((0.0, -0.545, 0.925), (0.088, 0.145, 0.062), k=0.075)                                           # brisket
    E((0.0, -0.668, 0.992), (0.062, 0.058, 0.062), k=0.060)                                           # the breast closes
    E((0.146, 0.548, 1.378), (0.138, 0.222, 0.160), frame(v3(0, 1, -0.25))[[1, 0, 2]], k=0.078, sym=True)  # croup
    E((0.134, 0.742, 1.150), (0.110, 0.130, 0.215), k=0.070, sym=True)                                # hamstrings
    E((0.188, 0.545, 1.118), (0.078, 0.120, 0.150), frame(v3(0, 0.35, 1.0))[[1, 2, 0]], k=0.060, sym=True)  # thigh
    E((0.222, 0.318, 1.405), (0.032, 0.060, 0.034), k=0.075, sym=True)                                # point of hip
    E((0.058, 0.842, 1.372), (0.028, 0.050, 0.032), k=0.060, sym=True)                                # pin bones
    C((0.128, 0.770, 0.935), (0.126, 0.822, 0.720), 0.050, 0.025, k=0.045, sym=True)                  # gaskin
    # the shoulder: blade with its spine, the point of the shoulder, triceps, the arm
    C((0.150, -0.372, 1.475), (0.205, -0.628, 1.148), 0.016, 0.017, k=0.045, sym=True)                 # spine of the blade
    E((0.188, -0.652, 1.108), (0.042, 0.048, 0.056), k=0.040, sym=True)                               # point of shoulder
    E((0.160, -0.472, 1.078), (0.126, 0.056, 0.098), frame(v3(0, -0.75, 0.55)), k=0.048, sym=True)     # triceps
    C((0.162, -0.442, 1.130), (0.154, -0.444, 0.934), 0.044, 0.028, k=0.036, sym=True)                 # its long head to the elbow
    E((0.142, -0.418, 0.945), (0.036, 0.044, 0.044), k=0.036, sym=True)                               # point of elbow
    # the forearm: extensors swelling forward and out, flexors behind
    E((0.160, -0.545, 0.792), (0.034, 0.036, 0.118), frame(v3(0.06, -0.08, 1.0))[[1, 2, 0]], k=0.028, sym=True)
    E((0.146, -0.474, 0.790), (0.034, 0.030, 0.122), frame(v3(0.0, 0.06, 1.0))[[1, 2, 0]], k=0.026, sym=True)
    # the withers: a fine ridge with the blades rising either side of it
    C((0.0, -0.432, 1.585), (0.0, -0.270, 1.568), 0.028, 0.022, k=0.040)

    # legs
    for side in (1, -1):
        F.apply(sdf.Loft(FORE_LEG, side), 0.052)
        F.apply(sdf.Loft(HIND_LEG, side), 0.060)
    E(FORE["knee"] + v3(0, 0.040, 0.026), (0.014, 0.016, 0.027), k=0.016, sym=True)                   # accessory carpal
    # tendons stand off the backs of the cannons, a groove between them and the bone
    C((0.135, -0.476, 0.430), (0.135, -0.478, 0.226), 0.0102, 0.0105, k=0.007, sym=True)
    C((0.128, 0.840, 0.480), (0.128, 0.838, 0.224), 0.0112, 0.0115, k=0.007, sym=True)
    # the point of the hock and the great tendon drawn down to it from the gaskin
    C((0.132, 0.800, 0.775), (0.131, 0.868, 0.608), 0.0125, 0.0130, k=0.016, sym=True)
    E((0.130, 0.862, 0.598), (0.016, 0.020, 0.030), k=0.014, sym=True)
    # the joint of the fetlock, and its ergot tuft's boss
    for leg, tail_y in ((FORE, 0.030), (HIND, 0.032)):
        E(leg["fetlock"] + v3(0, tail_y, -0.006), (0.020, 0.017, 0.022), k=0.016, sym=True)

    # buttocks part beneath the tail
    E((0.0, 0.928, 1.048), (0.021, 0.100, 0.255), k=0.052, mode="subtract")

    # tail dock
    for (a, ra), (b, rb) in zip(TAIL_DOCK, TAIL_DOCK[1:]):
        C(a, b, ra, rb, k=0.045)

    head_field(F, E, C)
    return F


def head_field(F, E, C):
    R = HEAD_R
    F.apply(sdf.Loft(head_stations()), 0.034)
    E(H(0.138, -0.143, 0.054), (0.113, 0.034, 0.108), R, k=0.034, sym=True)                # jaw plate
    C(H(0.188, -0.218, 0.040), H(0.458, -0.106, 0.022), 0.016, 0.012, k=0.032, sym=True)   # mandible
    E(H(0.176, 0.034, 0.077), (0.048, 0.022, 0.020), R, k=0.026, sym=True)                 # brow
    C(H(0.222, -0.035, 0.080), H(0.332, -0.048, 0.049), 0.0115, 0.0075, k=0.022, sym=True)  # facial crest
    E(H(0.549, 0.010, 0.040), (0.034, 0.021, 0.039), R, k=0.018, sym=True)                 # nostril wing
    E(H(0.575, -0.031, 0.0), (0.027, 0.031, 0.028), R, k=0.020)                            # upper lip
    E(H(0.528, -0.096, 0.0), (0.033, 0.028, 0.019), R, k=0.022)                            # chin
    for side in (1, -1):                                                                    # ear roots
        base = H(EAR_BASE[0] + 0.004, EAR_BASE[1] - 0.012, EAR_BASE[2] * side * 0.94)
        C(base - ear_axis(side) * 0.016, base + ear_axis(side) * 0.016, 0.034, 0.024, k=0.026)
    a = unit(U + 0.95 * N)                                                                  # nostrils
    for side in (1, -1):
        c = H(0.574, 0.016, 0.052 * side)
        long = unit(a + v3(0.34 * side, 0, 0))
        F.apply(sdf.Ellipsoid(c, (0.028, 0.0175, 0.0108), frame(long, v3(side, -0.75, 0.25))), 0.0060, "subtract")


def eye_frame(F, side):
    """Where one eye sits: centre, the way it looks, the axis along the almond, and its up."""
    # march in from the side until we meet the skin, before the socket is cut
    xs = np.linspace(0.16, 0.0, 400)
    pts = np.stack([H(EYE_S, EYE_H, x) for x in xs])
    inside = np.nonzero(F.sample(pts) < 0)[0]
    skin = xs[inside[0]] if len(inside) else 0.095
    look = unit(v3(side * 1.0, -0.36, 0.07))
    along = U * 1.0
    along = unit(along - (along @ look) * look)
    up = unit(np.cross(look, along) * (-side))
    if up[2] < 0:
        up = -up
    centre = H(EYE_S, EYE_H, side * skin) - look * 0.0160
    return centre, look, along, up


EYE_R = (0.0215, 0.0290, 0.0245)       # radii along look, along, up


def cut_sockets(F):
    frames = {side: eye_frame(F, side) for side in (1, -1)}
    for side, (c, look, along, up) in frames.items():
        R = np.array([look, along, up])
        F.apply(sdf.Ellipsoid(c + look * 0.0235, (0.0200, 0.0285, 0.0195), R), 0.012, "subtract")
    return frames


# ----------------------------------------------------------------------------------- relief

BODY_RELIEF = 1.62


def _side(pts, s, a, **kw):
    return dict(view="side", pts=pts, s=s, a=a, **kw)


def _blob(c, r, a, view="side", angle=0.0, **kw):
    return dict(view=view, blob=c, r=r, a=a, angle=angle, **kw)


def _h(*sh):
    return [tuple(H(s, h)[1:]) for s, h in sh]


RELIEF = [
    # neck
    _side([(-0.950, 1.712), (-0.900, 1.615), (-0.846, 1.495), (-0.792, 1.365), (-0.752, 1.245)], 0.0155, -0.0078, nx=0.55),
    _side([(-0.940, 1.790), (-0.855, 1.630), (-0.778, 1.462), (-0.725, 1.312), (-0.692, 1.175)], 0.023, 0.0056, nx=0.55),
    _side([(-0.918, 1.905), (-0.800, 1.800), (-0.652, 1.682), (-0.500, 1.565)], 0.050, 0.0064, nx=0.62),
    _side([(-0.866, 1.735), (-0.758, 1.575), (-0.672, 1.430)], 0.034, -0.0036, nx=0.5),
    # shoulder and arm
    _side([(-0.440, 1.585), (-0.555, 1.478), (-0.645, 1.350), (-0.712, 1.228), (-0.735, 1.150)], 0.028, -0.0058),
    _side([(-0.405, 1.515), (-0.500, 1.385), (-0.590, 1.245), (-0.655, 1.130)], 0.019, 0.0032),
    _side([(-0.292, 1.500), (-0.330, 1.375), (-0.388, 1.240), (-0.430, 1.130), (-0.405, 1.020)], 0.030, -0.0070),
    _blob((-0.500, 1.108), (0.100, 0.075), 0.0085, angle=0.62),
    _side([(-0.615, 1.050), (-0.560, 1.018), (-0.500, 0.984), (-0.425, 0.958)], 0.0200, -0.0070, nx=0.5),
    _side([(-0.505, 1.300), (-0.550, 1.215), (-0.605, 1.140)], 0.0160, -0.0034),
    _side([(-0.398, 1.010), (-0.382, 0.935), (-0.410, 0.872)], 0.012, -0.0042),
    # forearm
    _blob((-0.560, 0.795), (0.027, 0.090), 0.0062),
    _side([(-0.520, 0.878), (-0.510, 0.765), (-0.502, 0.650), (-0.500, 0.565)], 0.0085, -0.0038),
    _blob((-0.470, 0.775), (0.020, 0.075), 0.0040),
    _side([(-0.545, 0.700), (-0.535, 0.610), (-0.532, 0.570)], 0.006, -0.0020),
    # cannons: bone in front, tendons behind, a groove between
    _side([(-0.4865, 0.428), (-0.4875, 0.340), (-0.4875, 0.270), (-0.4860, 0.232)], 0.0048, -0.0040, nx=0.25),
    _side([(0.8275, 0.472), (0.8270, 0.360), (0.8270, 0.280), (0.8290, 0.234)], 0.0048, -0.0040, nx=0.25),
    # barrel
    _side([(-0.170, 1.250), (-0.100, 1.100), (-0.010, 0.960)], 0.020, -0.0014),
    _side([(-0.055, 1.280), (0.020, 1.130), (0.110, 0.990)], 0.020, -0.0016),
    # quarters
    _side([(0.665, 1.470), (0.742, 1.365), (0.782, 1.225), (0.778, 1.075), (0.742, 0.955), (0.690, 0.882)], 0.0155, -0.0072),
    _blob((0.505, 1.378), (0.135, 0.095), 0.0072, angle=-0.35),
    _blob((0.418, 1.115), (0.056, 0.125), 0.0058, angle=-0.25),
    _side([(0.292, 1.395), (0.300, 1.255), (0.328, 1.105), (0.352, 0.995)], 0.021, -0.0050),
    _blob((0.168, 1.358), (0.085, 0.068), -0.0068),
    _side([(0.535, 1.322), (0.492, 1.160), (0.452, 1.015), (0.430, 0.935)], 0.019, -0.0042),
    _blob((0.660, 1.100), (0.075, 0.140), 0.0042, angle=0.15),
    _blob((0.612, 0.842), (0.055, 0.075), 0.0050),
    _side([(0.756, 0.838), (0.784, 0.745), (0.820, 0.668), (0.838, 0.620)], 0.0110, -0.0092, nx=0.25),
    _side([(0.520, 0.878), (0.602, 0.792), (0.684, 0.700), (0.742, 0.622)], 0.0110, -0.0034),
    _blob((0.290, 1.420), (0.050, 0.034), 0.0030),
    _side([(0.225, 1.120), (0.298, 1.025), (0.362, 0.948)], 0.018, -0.0042),
    # head
    _side(_h((0.045, -0.105), (0.088, -0.180), (0.148, -0.217), (0.226, -0.210)), 0.0100, 0.0056, nx=0.5),
    _side(_h((0.010, -0.124), (0.060, -0.208), (0.136, -0.254), (0.215, -0.254)), 0.0120, -0.0088, nx=0.5),
    _side(_h((0.218, -0.040), (0.272, -0.053), (0.338, -0.054)), 0.0072, 0.0052),
    _side(_h((0.222, -0.074), (0.300, -0.085), (0.374, -0.076)), 0.0130, -0.0046),
    _blob(tuple(H(0.145, -0.125)[1:]), (0.062, 0.062), 0.0042),
    _blob(tuple(H(0.118, 0.025)[1:]), (0.024, 0.019), -0.0068),
    _side(_h((0.156, 0.025), (0.190, 0.043), (0.230, 0.033), (0.254, 0.011)), 0.0072, 0.0046),
    _side(_h((0.166, -0.031), (0.212, -0.040), (0.254, -0.023)), 0.0056, -0.0026),
    _side(_h((0.606, -0.060), (0.566, -0.0605), (0.526, -0.0612)), 0.0040, -0.0052, nx=0.05),
    _side(_h((0.539, 0.035), (0.574, 0.029), (0.590, 0.008), (0.578, -0.012)), 0.0052, 0.0046, nx=0.1),
    _side(_h((0.490, -0.083), (0.540, -0.078)), 0.0060, -0.0032),
    _side(_h((0.265, 0.022), (0.380, 0.012), (0.470, 0.020)), 0.0150, -0.0028),
    _side(_h((0.250, -0.145), (0.340, -0.112), (0.440, -0.094)), 0.0110, -0.0030),
    # front
    dict(view="front", pts=[(0.0, 1.250), (0.0, 1.090), (0.0, 0.920)], s=0.0200, a=-0.0050),
    dict(view="front", pts=[(0.0, 1.545), (0.0, 1.505), (0.0, 1.462)], s=0.0050, a=-0.0022, nx=0.2, head=True),
    _blob((0.068, 1.045), (0.042, 0.070), 0.0045, view="front"),
    dict(view="front", pts=[(0.150, 1.185), (0.120, 1.050), (0.090, 0.935)], s=0.0200, a=-0.0040),
    # top and back
    dict(view="top", pts=[(0.0, 0.080), (0.0, 0.340), (0.0, 0.580), (0.0, 0.790)], s=0.0190, a=-0.0098),
    dict(view="top", pts=[(0.075, -0.060), (0.080, 0.140), (0.090, 0.320)], s=0.038, a=0.0032),
    dict(view="back", pts=[(0.0, 1.345), (0.0, 1.200), (0.0, 1.030), (0.0, 0.975)], s=0.0135, a=-0.0120),
    dict(view="back", pts=[(0.100, 1.400), (0.132, 1.250), (0.140, 1.080), (0.112, 0.940)], s=0.0165, a=-0.0092),
]
_first_head = next(i for i, f in enumerate(RELIEF) if f.get("pts") and f["pts"][0] == tuple(H(0.045, -0.105)[1:]))
for _f in RELIEF[_first_head:_first_head + 14]:
    _f["head"] = True


def _polyline_distance(P, pts):
    """Distance from 2D points to a polyline, and the fraction of its length at the nearest."""
    pts = np.asarray(pts, float)
    seg = np.diff(pts, axis=0)
    L = np.linalg.norm(seg, axis=1)
    start = np.concatenate([[0], np.cumsum(L)])
    best = np.full(len(P), 1e9)
    at = np.zeros(len(P))
    for i in range(len(seg)):
        t = np.clip(((P - pts[i]) @ seg[i]) / max(L[i] ** 2, 1e-12), 0, 1)
        d = np.linalg.norm(P - pts[i] - t[:, None] * seg[i], axis=1)
        m = d < best
        best[m] = d[m]
        at[m] = (start[i] + t[m] * L[i]) / start[-1]
    return best, at


def relief(P, Nrm):
    """Signed offset along the normal that draws the muscles, tendons and grooves."""
    out = np.zeros(len(P))
    ax = np.abs(P[:, 0])
    planes = {
        "side": (np.stack([P[:, 1], P[:, 2]], 1), np.abs(Nrm[:, 0])),
        "front": (np.stack([ax, P[:, 2]], 1), -Nrm[:, 1]),
        "back": (np.stack([ax, P[:, 2]], 1), Nrm[:, 1]),
        "top": (np.stack([ax, P[:, 1]], 1), Nrm[:, 2]),
    }
    for f in RELIEF:
        Q, facing = planes[f["view"]]
        reach = 3.0 * max(f.get("s", 0.0), 0.019) if "pts" in f else 2.6 * max(f["r"])
        centre = np.asarray(f["pts"] if "pts" in f else [f["blob"]], float)
        lo, hi = centre.min(0) - reach, centre.max(0) + reach
        idx = np.nonzero(np.all((Q >= lo) & (Q <= hi), 1))[0]
        if not len(idx):
            continue
        nx = f.get("nx", 0.34)
        w = smoothstep(nx - 0.28, nx + 0.34, facing[idx])
        if f["view"] == "front":
            w *= P[idx, 1] < -0.45
            if f.get("head"):
                w *= P[idx, 1] < -1.30
        if f["view"] == "back":
            w *= P[idx, 1] > 0.55
        if f["view"] == "top":
            w *= P[idx, 2] > 1.3
        if "pts" in f:
            d, t = _polyline_distance(Q[idx], f["pts"])
            wide = f["s"] if f.get("head") or f["s"] < 0.007 else max(f["s"], 0.019)
            prof = np.exp(-(d / wide) ** 2) * smoothstep(-0.06, 0.2, t) * smoothstep(1.06, 0.8, t)
        else:
            q = Q[idx] - f["blob"]
            c, s = math.cos(f["angle"]), math.sin(f["angle"])
            q = np.stack([c * q[:, 0] + s * q[:, 1], -s * q[:, 0] + c * q[:, 1]], 1) / f["r"]
            prof = np.exp(-np.sum(q * q, 1) ** 1.2)
        gain = 1.0 if f.get("head") else BODY_RELIEF
        out[idx] += f["a"] * gain * prof * w
    return out


# ----------------------------------------------------------------------------------- hooves

HOOF_SET = 0.0065                       # the capsule sits this far back of the sole bone's tip


def hoof_mesh(sole, fore, field=None, around=20):
    """A horn capsule leaning back along the 55 degree pastern line: toe wall steep and long,
    quarters nearly upright, heels low. Its coronet is fitted to the skin of the field, so the
    hair meets the horn in one clean band. Returns verts, faces and a 0..1 height-up-the-wall."""
    a = 0.0615 if fore else 0.0575                    # half width on the ground
    toe_len = 0.0655 if fore else 0.0645
    heel_len = 0.0505 if fore else 0.0488
    z_toe = 0.097
    z_heel = 0.053
    lean = 0.655                                      # metres back per metre up
    leg = FORE if fore else HIND
    side = np.sign(sole[0])
    coronet, fetlock = leg["coronet"] * v3(side, 1, 1), leg["fetlock"] * v3(side, 1, 1)

    def axis(z):
        if z >= coronet[2]:
            return coronet + (fetlock - coronet) * (z - coronet[2]) / (fetlock[2] - coronet[2])
        return sole + (coronet - sole) * z / coronet[2]

    def skin_ring(z, dx, dy, fallback):
        if field is None:
            return fallback
        c = axis(z)
        r = np.linspace(0.0, 0.10, 200)
        pts = np.stack([c[0] + dx * r, c[1] + dy * r, np.full_like(r, z)], 1)
        out = np.nonzero(field.sample(pts) > 0)[0]
        return r[out[0]] if len(out) and out[0] > 0 else fallback

    ground, wall, top = [], [], []
    for j in range(around):
        phi = 2 * math.pi * j / around                # 0 at the toe
        c, s = math.cos(phi), math.sin(phi)
        zc = z_heel + (z_toe - z_heel) * ((1 + c) / 2) ** 0.85
        length = toe_len if c >= 0 else heel_len
        gx = a * math.copysign(abs(s) ** (0.86 if fore else 0.93), s)
        gy = -length * math.copysign(abs(c) ** 0.88, c)
        if c < -0.9:                                  # the cleft between the heel bulbs
            gy -= 0.010 * (-(c + 0.9) / 0.1)
        ground.append((sole[0] + gx, sole[1] + HOOF_SET + gy, 0.0))
        # the coronet: along this bearing from the leg's axis, just proud of the skin
        ex = gx * (1 - 0.285 * zc / a)
        ey = gy + HOOF_SET + lean * zc + 0.075 * zc * c - (axis(zc)[1] - sole[1])
        reach = math.hypot(ex, ey)
        dx, dy = ex / reach, ey / reach
        r = skin_ring(zc, dx, dy, reach - 0.004)
        proud = 0.0034
        p = axis(zc)
        wall.append((p[0] + dx * (r + proud), p[1] + dy * (r + proud), zc))
        z2 = zc + 0.0085
        r2 = skin_ring(z2, dx, dy, reach - 0.010)
        p = axis(z2)
        top.append([(p[0] + dx * (r2 + 0.0021), p[1] + dy * (r2 + 0.0021), z2),
                    (p[0] + dx * max(r2 - 0.0075, 0.004), p[1] + dy * max(r2 - 0.0075, 0.004), z2 + 0.0028)])

    ground, wall = np.array(ground), np.array(wall)
    verts, high = [], []
    for k, r in enumerate((0.0, 0.035, 0.14, 0.36, 0.60, 0.83, 1.0)):
        ring = ground + (wall - ground) * r
        if k == 0:
            ring = ground.copy()
            mid = np.array([sole[0], sole[1] + HOOF_SET, 0.0])
            ring = mid + (ring - mid) * 0.955
        verts.extend(ring)
        high.extend([r] * around)
    for i, r in enumerate((1.08, 1.12)):
        verts.extend([t[i] for t in top])
        high.extend([r] * around)
    rings = 9
    faces = []
    for k in range(rings - 1):
        for j in range(around):
            p = k * around + j
            q = k * around + (j + 1) % around
            faces.append((p, p + around, q + around))
            faces.append((p, q + around, q))
    c0 = len(verts)
    verts.append(np.array([sole[0], sole[1] + HOOF_SET + 0.004, 0.0]))
    high.append(0.0)
    c1 = len(verts)
    last = (rings - 1) * around
    verts.append(np.mean(verts[last:last + around], axis=0))
    high.append(1.12)
    for j in range(around):
        faces.append((c0, j, (j + 1) % around))
        faces.append((c1, last + (j + 1) % around, last + j))
    V = np.array(verts)
    V[:around, 2] = 0.0
    V[c0, 2] = 0.0
    return V, np.array(faces), np.array(high)


# ----------------------------------------------------------------------------------- ears

def ear_mesh(side, rows=12, across=7):
    """A fine curved leaf, cupped to the front, tips turning in. Returns verts, faces,
    inner (0..1) and the fraction up the ear."""
    base = H(EAR_BASE[0], EAR_BASE[1], EAR_BASE[2] * side)
    axis = ear_axis(side)
    front = unit(v3(0.42 * side, -1.0, 0.02))
    front = unit(front - (front @ axis) * axis)
    lat = unit(np.cross(axis, front)) * 1.0
    if lat[0] * side < 0:
        lat = -lat
    verts, inner, up = [], [], []
    for i in range(rows):
        t = i / (rows - 1)
        w = np.interp(t, [0, 0.12, 0.30, 0.48, 0.66, 0.82, 0.93, 1.0],
                      [0.031, 0.0355, 0.0415, 0.0410, 0.0330, 0.0212, 0.0108, 0.0014])
        c = base + axis * (t * EAR_LEN - 0.022) - lat * 0.020 * t ** 3 - front * 0.010 * math.sin(math.pi * t) \
            + front * 0.006 * t ** 4
        open_ = smoothstep(0.08, 0.36, t)
        # the back of the shell, rim to rim
        for j in range(across + 1):
            th = math.pi * j / across
            verts.append(c + lat * (w * math.cos(th)) - front * (w * 1.02 * math.sin(th)))
            inner.append(0.0)
            up.append(t)
        # the inside: a hollow behind the rim once the ear opens
        for j in range(1, across):
            th = math.pi * j / across
            depth = (1 - open_) * 0.72 * w + open_ * (-0.30 * w)
            rim = 1.0 - 0.30 * math.sin(th) ** 0.5
            verts.append(c + lat * (w * rim * math.cos(th)) + front * (depth * math.sin(th)))
            inner.append(float(open_) * math.sin(th) ** 0.45)
            up.append(t)
    per = (across + 1) + (across - 1)
    loop = list(range(across + 1)) + [across + 1 + j for j in range(across - 2, -1, -1)]
    faces = []
    for i in range(rows - 1):
        for k in range(per):
            a, b = loop[k], loop[(k + 1) % per]
            p, q = i * per + a, i * per + b
            r, s = p + per, q + per
            faces.append((p, q, s))
            faces.append((p, s, r))
    tip = len(verts)
    verts.append(base + axis * (EAR_LEN - 0.021) - lat * 0.021)
    inner.append(0.0)
    up.append(1.0)
    last = (rows - 1) * per
    for k in range(per):
        faces.append((last + loop[k], last + loop[(k + 1) % per], tip))
    V = np.array(verts)
    F = np.array(faces)
    # orient outward
    vol = np.sum(np.einsum("ij,ij->i", V[F[:, 0]] - base, np.cross(V[F[:, 1]] - base, V[F[:, 2]] - base)))
    if vol < 0:
        F = F[:, ::-1]
    return V, F, np.array(inner), np.array(up)


# ----------------------------------------------------------------------------------- eyes

def sphere_mesh(centre, radii, R, u=15, v=10):
    """A UV sphere with its pole along the first row of R."""
    verts = [centre + R[0] * radii[0]]
    for i in range(1, v):
        th = math.pi * i / v
        for j in range(u):
            ph = 2 * math.pi * j / u
            verts.append(centre + R[0] * radii[0] * math.cos(th) + R[1] * radii[1] * math.sin(th) * math.cos(ph)
                         + R[2] * radii[2] * math.sin(th) * math.sin(ph))
    verts.append(centre - R[0] * radii[0])
    faces = []
    for j in range(u):
        faces.append((0, 1 + j, 1 + (j + 1) % u))
    for i in range(v - 2):
        for j in range(u):
            a = 1 + i * u + j
            b = 1 + i * u + (j + 1) % u
            faces.append((a, a + u, b + u))
            faces.append((a, b + u, b))
    last = len(verts) - 1
    for j in range(u):
        faces.append((last, 1 + (v - 2) * u + (j + 1) % u, 1 + (v - 2) * u + j))
    V = np.array(verts)
    F = np.array(faces)
    p = V[F] - centre
    if np.sum(np.einsum("ij,ij->i", p[:, 0], np.cross(p[:, 1], p[:, 2]))) < 0:
        F = F[:, ::-1]
    return V, F


def eyeball_point(c, look, along, up, a, b, lift):
    """The point over the eyeball at offsets a along and b up, raised by lift."""
    q = 1 - (a / EYE_R[1]) ** 2 - (b / EYE_R[2]) ** 2
    d = EYE_R[0] * math.sqrt(max(q, 0.04))
    return c + along * a + up * b + look * (d + lift)


def lid_mesh(c, look, along, up, upper, steps=15, sides=6):
    """A fold of skin arching over (or under) the eye. Returns verts, faces, and how close
    each vertex lies to the opening (1 at the dark rim)."""
    path, radius = [], []
    for i in range(steps):
        t = i / (steps - 1)
        th = math.pi * (1 - t) if upper else math.pi * (1 + t)
        a = 0.0262 * math.cos(th)
        if upper:
            b = 0.0150 * math.sin(th) ** 0.85 + 0.0016 * math.cos(th)
        else:
            b = -0.0112 * abs(math.sin(th)) ** 0.9 + 0.0016 * math.cos(th)
        r = (0.0076 if upper else 0.0049) * (0.40 + 0.60 * math.sin(math.pi * t) ** 0.6)
        path.append(eyeball_point(c, look, along, up, a, b + (r * 0.55 if upper else -r * 0.5), -r * 0.34))
        radius.append(r)
    path = np.array(path)
    verts, rim = [], []
    for i in range(steps):
        tan = unit(path[min(i + 1, steps - 1)] - path[max(i - 1, 0)])
        n1 = unit(look - (look @ tan) * tan)
        n2 = np.cross(tan, n1)
        if (n2 @ up) * (1 if upper else -1) < 0:
            n2 = -n2
        for j in range(sides):
            ph = 2 * math.pi * j / sides
            verts.append(path[i] + radius[i] * (n1 * math.cos(ph) * 0.85 + n2 * math.sin(ph)))
            rim.append(max(0.0, -math.sin(ph)) * 0.75 + max(0.0, math.cos(ph)) * 0.25)
    faces = []
    for i in range(steps - 1):
        for j in range(sides):
            p, q = i * sides + j, i * sides + (j + 1) % sides
            faces.append((p, q, q + sides))
            faces.append((p, q + sides, p + sides))
    for end, i in ((0, 0), (1, steps - 1)):
        k = len(verts)
        verts.append(path[i])
        rim.append(0.3)
        for j in range(sides):
            p, q = i * sides + j, i * sides + (j + 1) % sides
            faces.append((k, q, p) if end == 0 else (k, p, q))
    V = np.array(verts)
    F = np.array(faces)
    mid = path[steps // 2]
    ring = F[(F >= (steps // 2) * sides).all(1) & (F < (steps // 2 + 1) * sides + sides).all(1)]
    p = V[ring] - mid
    fn = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])
    if np.sum(np.einsum("ij,ij->i", fn, p.mean(1))) < 0:
        F = F[:, ::-1]
    return V, F, np.array(rim), path
