"""The dragon's wings: an arm, a thumb claw, four long fingers and the skin stretched between them.

Each sail is one sheet, seen from both sides. Its two free bytes are (u, v): u from the palm (or
the body) out to the trailing edge, v across the panel from one finger to the next; the shader
draws its veins and fills it with air from these. The roughness byte of a sail vertex is how far
it may belly out, 0..1.

Built for the left side in studio units and mirrored.
"""
import math

import numpy as np

import dragon_anatomy as A
import dragon_rig as R
import horse_sdf as sdf
from horse_sdf import v3, smoothstep

ARM_N = 7           # points a span along the arm
FINGER_N = 8
BONE_DARK = np.array([0.036, 0.012, 0.014])
BONE_WARM = np.array([0.150, 0.022, 0.016])
SAIL_ROOT = np.array([0.110, 0.012, 0.012])       # by the bones: thick, blood-dark
SAIL = np.array([0.340, 0.040, 0.016])            # the open panel
SAIL_OUT = np.array([0.470, 0.105, 0.024])        # warming toward the free edge
SAIL_EDGE = np.array([0.050, 0.012, 0.014])       # the hem


def arm_path():
    return A.bezier([A.WING["shoulder"], A.WING["elbow"], A.WING["wrist"], A.WING["hand"]], ARM_N)


def finger_path(k):
    return A.bezier(A.FINGERS[k], FINGER_N)


def at(path, s, per):
    """A point on a path at s in joint units (per points a span)."""
    s = np.clip(np.asarray(s, float) * per, 0, len(path) - 1 - 1e-9)
    i = s.astype(int)
    f = (s - i)[..., None]
    return path[i] * (1 - f) + path[i + 1] * f


def bones(Part, MAT):
    parts = []
    path = arm_path()
    s = np.arange(len(path)) / ARM_N
    radii = np.interp(s, [0, 0.35, 1, 1.5, 2, 3], [0.098, 0.104, 0.068, 0.062, 0.050, 0.040])
    V, F, _ = A.tube(path, radii, n=10, squash=0.82)
    sv = np.concatenate([np.repeat(s, 10), [s[0], s[-1]]])
    col = np.outer(np.ones(len(V)), BONE_DARK) + np.outer(smoothstep(0.2, -0.6, sdf.vertex_normals(V, F)[:, 2]), BONE_WARM - BONE_DARK)
    parts.append(Part(V, F, col, 0.0, MAT["hide"], weights=R.arm_weights(sv, "L"), name="wingarm"))
    for k in range(4):
        path = finger_path(k)
        s = np.arange(len(path)) / FINGER_N
        radii = np.interp(s, [0, 1, 2, 3], [0.037, 0.029, 0.020, 0.005])
        V, F, _ = A.tube(path, radii, n=7, squash=0.9)
        sv = np.concatenate([np.repeat(s, 7), [s[0], s[-1]]])
        col = np.outer(np.ones(len(V)), BONE_DARK)
        parts.append(Part(V, F, col, 0.0, MAT["hide"], weights=R.finger_weights(k, sv, "L"), name="finger"))
    # the thumb: a hooked claw standing forward of the wrist
    w, t = A.WING["wrist"], A.WING["thumb"]
    path = A.bezier([w, w + (t - w) * 0.55 + v3(0.02, 0, 0.012), t], 5)
    V, F, u = A.tube(path, np.interp(np.linspace(0, 1, len(path)), [0, 0.5, 1], [0.044, 0.034, 0.002]), n=7)
    col = np.outer(1 - smoothstep(0.45, 0.8, u), BONE_DARK) + np.outer(smoothstep(0.45, 0.8, u), (0.30, 0.27, 0.22))
    parts.append(Part(V, F, col, 0.30, MAT["horn"], weights={"thumb.L": np.ones(len(V))}, name="thumb"))
    return parts


def sail_colour(u, v, edge):
    """Blood-dark by the bones it hangs from, scarlet in the open panel, warming toward the free
    edge, with a dark hem."""
    rib = smoothstep(0.0, 0.22, np.minimum(v, 1 - v)) * smoothstep(0.0, 0.14, u)
    c = np.outer(1 - rib, SAIL_ROOT) + np.outer(rib, SAIL)
    out = smoothstep(0.45, 0.92, u) * rib
    c = c * (1 - out[:, None]) + np.outer(out, SAIL_OUT)
    e = smoothstep(0.94, 0.985, edge)
    return c * (1 - e[:, None]) + np.outer(e, SAIL_EDGE)


# Half the skin's thickness, studio units, by the bones and at the free edge (16 cm thinning to
# 11 cm in the whole): enough that a wing seen edge-on is a dark line of skin and not nothing.
THICK = (0.0065, 0.0045)


def two_faced(p, out, Part):
    """A sail drawn as one sheet has no edge: seen edge-on it is not there. This gives the sheet
    p its two faces, half the skin's thickness either side of where it was, and a hem round
    its border joining them. out: 0 by the bones .. 1 at the free edge, a value a vertex. The
    under face is marked in the first of the two free bytes (1), for the shader that bellies the
    sail along its normals: the under face's point the other way."""
    n = len(p.V)
    half = (THICK[0] + (THICK[1] - THICK[0]) * np.clip(out, 0, 1))[:, None]
    V = np.concatenate([p.V + p.N * half, p.V - p.N * half])
    under = p.F[:, ::-1] + n
    # the hem: across every edge the sheet has only one triangle on, turned so the whole is one closed skin
    way = {}
    for a, b, c in p.F.tolist():
        for e in ((a, b), (b, c), (c, a)):
            way[e] = way.get(e, 0) + 1
    hem = []
    for (a, b), count in way.items():
        if (b, a) not in way:
            hem += [(b, a, a + n), (b, a + n, b + n)]
    F = np.concatenate([p.F, under, np.array(hem, np.int64)])
    twice = lambda x: np.concatenate([x, x])
    uv = np.zeros((2 * n, 2))
    uv[n:, 0] = 1.0
    weights = {name: twice(np.broadcast_to(np.asarray(w, float), (n,))) for name, w in p.weights.items()}
    # The two faces' normals are the sheet's own and its opposite, hem or no hem: the air moves
    # both faces of a point by the same step, and the hem is shaded round from one to the other.
    return Part(V, F, twice(p.col), twice(p.rough), int(p.mat[0]), N=np.concatenate([p.N, -p.N]), weights=weights, uv=uv,
                loom=twice(p.loom), name=p.name)


def sails(Part, MAT):
    parts = []
    nu, nv = 26, 13
    u = np.linspace(0, 1, nu)[:, None] * np.ones((1, nv))
    v = np.ones((nu, 1)) * np.linspace(0, 1, nv)[None, :]
    # between the fingers
    for k in range(3):
        a, b = finger_path(k), finger_path(k + 1)
        reach = 3.0 * (1 - 0.20 * np.sin(math.pi * v) ** 0.85)        # the free edge hangs in a scallop
        s = u * reach
        P = at(a, s, FINGER_N) * (1 - v[..., None]) + at(b, s, FINGER_N) * v[..., None]
        P[..., 2] -= 0.030 * np.sin(math.pi * v) * u ** 0.7           # and bellies a little at rest
        V, F = A.sheet(P)
        uu, vv, ss = u.ravel(), v.ravel(), s.ravel()
        blend = smoothstep(0.0, 1.0, vv)
        w = R.summed(R.scaled(R.finger_weights(k, ss, "L"), 1 - blend), R.scaled(R.finger_weights(k + 1, ss, "L"), blend))
        p = Part(V, F, sail_colour(uu, vv, uu), np.sin(math.pi * vv) * uu ** 0.6, MAT["sail"], weights=w,
                 loom=np.stack([uu, vv], 1), name="sail")
        parts.append(two_faced(p, uu, Part))
    # behind the arm, from the last finger in to the flank
    # s: 0 at the body, 1 at the last finger; t: 0 along the arm, 1 at the free edge
    s, t = np.linspace(0, 1, 30)[:, None] * np.ones((1, 22)), np.ones((30, 1)) * np.linspace(0, 1, 22)[None, :]
    arm = arm_path()
    f4 = finger_path(3)
    flank = A.bezier(A.FLANK, 8)
    c0 = at(arm, s * 3.0, ARM_N)
    p01, p11 = flank[-1], f4[-1]
    lead = (arm[len(arm) // 2] - (p01 + p11) / 2)
    lead /= np.linalg.norm(lead)
    c1 = p01 + (p11 - p01) * s[..., None] + lead * (0.30 * np.sin(math.pi * s) ** 0.9)[..., None]
    d0 = A.polyline_at(flank, t)
    d1 = at(f4, t * 3.0, FINGER_N)
    p00, p10 = arm[0], arm[-1]
    S, T = s[..., None], t[..., None]
    P = ((1 - T) * c0 + T * c1 + (1 - S) * d0 + S * d1
         - ((1 - S) * (1 - T) * p00 + S * (1 - T) * p10 + (1 - S) * T * p01 + S * T * p11))
    P[..., 2] -= 0.045 * np.sin(math.pi * s) * np.sin(math.pi * np.clip(t, 0, 1) ** 0.8)
    V, F = A.sheet(P)
    ss, tt = s.ravel(), t.ravel()
    by_arm = (1 - tt) ** 1.6
    out = smoothstep(0.0, 1.0, ss)
    w = R.summed(
        R.scaled(R.arm_weights(ss * 3.0, "L"), by_arm),
        R.scaled(R.trunk_weights(d0.reshape(-1, 3)[:, 1]), (1 - by_arm) * (1 - out)),
        R.scaled(R.finger_weights(3, tt * 3.0, "L"), (1 - by_arm) * out),
    )
    edge = np.maximum(tt, 0)
    parts.append(two_faced(Part(V, F, sail_colour(tt, ss, edge), np.sin(math.pi * ss) * np.sin(math.pi * tt ** 0.8), MAT["sail"],
                                weights=w, loom=np.stack([tt, ss], 1), name="sail"), tt, Part))
    # in front of the arm, from before the shoulder to the wrist: it shuts with the elbow
    s, t = np.linspace(0, 1, 18)[:, None] * np.ones((1, 7)), np.ones((18, 1)) * np.linspace(0, 1, 7)[None, :]
    back = at(arm, s * 2.0, ARM_N)
    wrist = arm[2 * ARM_N]
    front = A.PROP + (wrist - A.PROP) * s[..., None] + v3(0, 0.06, 0) * (np.sin(math.pi * s) ** 1.2)[..., None]
    P = back * (1 - t[..., None]) + front * t[..., None]
    V, F = A.sheet(P, flip=True)
    ss, tt = s.ravel(), t.ravel()
    lead = 0.55 * tt
    w = R.summed(
        R.scaled(R.arm_weights(ss * 2.0, "L"), 1 - lead),
        {"humerus.L": lead * (1 - ss), "radius.L": lead * ss},
    )
    parts.append(two_faced(Part(V, F, sail_colour(tt, ss * 0 + 0.5, tt), np.sin(math.pi * ss) * tt * 0.5, MAT["sail"], weights=w,
                                loom=np.stack([tt, ss], 1), name="sail"), tt, Part))
    return parts


def mirrored(p, Part):
    V = p.V * np.array([-1, 1, 1])
    w = {(k[:-2] + ".R" if k.endswith(".L") else k): v for k, v in p.weights.items()}
    q = Part(V, p.F[:, ::-1], p.col, p.rough, 0, N=p.N * np.array([-1, 1, 1]), weights=w, uv=p.uv, loom=p.loom, ao=p.ao, name=p.name)
    q.mat = p.mat.copy()
    return q
