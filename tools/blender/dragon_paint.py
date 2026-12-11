"""The dragon's colours, and the map its scales are laid by.

A red dragon in three flat tones, to be read from far off against blue water and grey rock:
crimson flanks and limbs warming to vermilion low down, plates of old gold under the throat,
belly and tail, and a wine-dark saddle down the back that the shader cuts with a scalloped edge
and breaks into rings toward the tail's tip. Horn is weathered bone going dark at the point.

Colours here are linear light. dragon.py stores their square roots (the file's eight bits go
further in the dark that way) and the shader squares them again.

Besides colour, each point of the hide gets what the shader lays scales by: `loom` (how far along
the body or limb it is and how far round, studio units), `frac` (round the trunk: 0 on the
back's midline, 1 on the belly's), `size` (0 fine scales, 1 the great ones of the back) and
`lay` (0 where the map tears, at the roots of the limbs, so no scale is drawn across the tear).
"""
import numpy as np

import horse_sdf as sdf
import dragon_anatomy as A
from horse_sdf import smoothstep

CRIMSON = np.array([0.235, 0.024, 0.016])
VERMILION = np.array([0.400, 0.062, 0.020])
WINE = np.array([0.046, 0.010, 0.014])
GOLD = np.array([0.560, 0.360, 0.150])
HORN_ROOT = np.array([0.060, 0.040, 0.034])
HORN_TIP = np.array([0.560, 0.470, 0.330])
TOOTH = np.array([0.640, 0.540, 0.360])
FLESH = np.array([0.260, 0.030, 0.030])
EYE = np.array([1.000, 0.560, 0.070])
LIMB_AT = 80.0          # studio units added to a limb's run, so it can never be taken for the trunk's


def blend(a, b, t):
    t = np.asarray(t, float)
    t = t[:, None] if t.ndim else t
    return a * (1 - t) + b * t


def _limb_runs(P):
    """For each point, as if it were on the leg nearest it: (how far down the leg 0..1, run, round)."""
    out_t, out_s, out_g = np.zeros(len(P)), np.zeros(len(P)), np.zeros(len(P))
    best = np.full(len(P), 1e9)
    legs = (
        ([A.HIND[k] for k in ("hip", "knee", "hock", "ankle", "toe")], [0.132, 0.096, 0.056, 0.052, 0.040]),
        ([A.FORE[k] for k in ("shoulder", "elbow", "wrist", "toe")], [0.116, 0.084, 0.052, 0.040]),
    )
    Q = P.copy()
    Q[:, 0] = np.abs(Q[:, 0])
    for pts, radii in legs:
        pts = np.array(pts)
        s, d, _ = A.nearest_on(Q, pts)
        total = np.linalg.norm(np.diff(pts, axis=0), axis=1).sum()
        _, g = A.limb_param(Q, pts, radii)
        m = d < best
        best[m], out_t[m], out_s[m], out_g[m] = d[m], (s / total)[m], s[m], g[m]
    return out_t, out_s, out_g


def hide(P, N):
    """The fused body: colour, the belly-plate mask, the run along it, and the scale map."""
    pts, radius = A.trunk_axis()
    s, _, at = A.nearest_on(P * np.array([0, 1, 1]), pts)
    seg = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))])
    r = np.interp(s, seg, radius)
    off = np.linalg.norm(P - at, axis=1) / r
    limb = smoothstep(1.30, 1.72, off)                           # 1 on the legs and the wing's shoulders
    _, g = A.trunk_param(P)
    frac = np.clip(g / (np.pi * r), 0, 1)
    up = N[:, 2]
    belly = smoothstep(0.42, 0.78, -up) * (1 - limb) * smoothstep(1.35, 0.9, np.abs(P[:, 0]) / r) * smoothstep(0.02, -0.06, P[:, 2] - at[:, 2])

    low = smoothstep(0.42, 0.86, frac)
    col = blend(CRIMSON, VERMILION, 0.85 * low)
    # the legs keep the flank's red and go dark toward the feet, like socks
    t, ls, lg = _limb_runs(P)
    sock = smoothstep(0.52, 0.92, t) * limb
    col = blend(col, blend(CRIMSON, VERMILION, 0.25), limb)
    col = blend(col, WINE * 1.25, sock)
    col = blend(col, GOLD * (0.90 + 0.10 * sdf.value_noise(P, 0.11, 5))[:, None], belly)
    col = col * (0.93 + 0.14 * sdf.value_noise(P, 0.16, 9))[:, None]

    wings = (P[:, 2] - at[:, 2] > 0.02) & (np.abs(P[:, 1] + 0.2) < 0.45)       # the mounds the wings spring from
    on_leg = (limb > 0.5) & ~wings
    loom = np.where(on_leg[:, None], np.stack([LIMB_AT + ls, lg], 1), np.stack([s, g], 1))
    lay = smoothstep(0.0, 0.55, np.abs(limb - 0.5) * 2)
    lay = np.where(wings, 1 - smoothstep(0.15, 0.6, limb), lay)
    frac = np.where(on_leg, 0.62, frac)
    size = 0.5 + 0.5 * (1 - smoothstep(0.14, 0.34, frac))
    size *= smoothstep(0.028, 0.085, r)                                         # fine toward the tail's tip
    size = np.where(on_leg, 0.5 * (1 - smoothstep(0.22, 0.60, t)), size)
    return col, belly, s, dict(loom=loom, frac=frac, size=size, lay=lay)


def head(P, N, jaw):
    """The skull or the lower jaw: colour, which points are the mouth's lining, and the scale map."""
    u = (P - A.SKULL) @ A.HU
    up = N @ A.HN
    rows = A.JAW_ROWS if jaw else A.SKULL_ROWS
    end = rows[-1][0]
    w = A.table([(r[0], r[3]) for r in rows], u)[:, 0]
    across = np.abs(P[:, 0]) / np.maximum(w, 1e-4)
    inside = smoothstep(0.86, 0.70, across)
    if jaw:
        mouth = smoothstep(0.30, 0.60, up) * inside * smoothstep(0.03, 0.07, u) * smoothstep(end - 0.003, end - 0.038, u)
        col = blend(blend(CRIMSON, VERMILION, 0.35), GOLD * 0.92, smoothstep(0.25, 0.75, -up))
    else:
        mouth = smoothstep(0.30, 0.60, -up) * inside * smoothstep(0.02, 0.06, u) * smoothstep(end - 0.008, end - 0.042, u)
        # the saddle's wine runs on over the crown and down the bridge of the snout
        crown = smoothstep(0.10, 0.62, up) * smoothstep(1.0, 0.45, across)
        col = blend(blend(CRIMSON, VERMILION, 0.30 * smoothstep(0.2, -0.5, up)), WINE * 1.15, 0.92 * crown)
    col = col * (0.93 + 0.14 * sdf.value_noise(P, 0.05, 9))[:, None]
    # the lips: a dark line where the jaws meet, and the socket's shade round the eye
    n = (P - A.SKULL) @ A.HN
    if jaw:
        edge = A.table([(r[0], r[1]) for r in rows], u)[:, 0]
        lip = smoothstep(0.026, 0.004, edge - n) * smoothstep(0.02, 0.07, u)
    else:
        edge = A.table([(r[0], r[2]) for r in rows], u)[:, 0]
        lip = smoothstep(0.030, 0.005, n - edge) * smoothstep(0.02, 0.07, u)
        eye = A.H(A.EYE[0], A.EYE[1], A.EYE[2])
        gap = np.linalg.norm(np.stack([np.abs(P[:, 0]), P[:, 1], P[:, 2]], 1) - eye, axis=1)
        lip = np.maximum(lip, 0.85 * smoothstep(A.EYE_R * 2.4, A.EYE_R * 1.15, gap))
    col = blend(col, WINE * 0.9, 0.80 * lip)
    col = blend(col, FLESH * (0.6 + 0.5 * smoothstep(0.45, 0.05, u))[:, None], mouth)
    hu, hg = A.head_param(P)
    s_skull = A.throat_span()[1]
    scale = dict(loom=np.stack([s_skull + hu, hg], 1), frac=np.full(len(P), 0.62), size=np.zeros(len(P)),
                 lay=1 - np.clip(mouth * 2, 0, 1))
    return col, mouth, scale


def fluke(along, out, top):
    """The tail's fluke: the hide's own red down its midrib, darkening through wine to a dark
    warm horn at the edges, which are worn a little pale as a blade's are; ribbed like a fin,
    the ribs sweeping back from the midrib; darker above, as the back is."""
    along, out = np.asarray(along, float), np.asarray(out, float)
    edge = np.array([0.070, 0.030, 0.024])
    base = blend(CRIMSON * 0.80, CRIMSON * 0.40, smoothstep(0.03, 0.40, out))
    base = blend(base, edge, smoothstep(0.50, 0.96, out))
    worn = np.clip(smoothstep(0.93, 1.0, out) * 0.16 + smoothstep(0.90, 1.0, along) * 0.20, 0, 1)
    base = blend(base, HORN_TIP * 0.6, worn)
    ribs = 0.58 + 0.42 * np.cos(along * 21.0 - out * 5.5) ** 2
    ribs = 1 - (1 - ribs) * smoothstep(0.04, 0.22, out)        # the midrib itself is not ribbed
    return base * ribs[:, None] * np.where(np.asarray(top, bool), 0.84, 1.0)[:, None]


def horn(along, dark=0.0):
    """Root to tip: dark where it grows out of the hide, ringed with growth, worn to pale bone
    toward the point. dark: 0 a great horn .. 1 dark all the way (claws, the tail's blade)."""
    along = np.asarray(along, float)
    t = smoothstep(0.16, 0.85, along) ** 1.2
    rings = 0.78 + 0.22 * np.cos(along * 58.0) ** 2
    pale = blend(HORN_ROOT, HORN_TIP, t)
    return blend(pale, HORN_ROOT * 0.85, dark) * rings[:, None]
