"""The horse's skeleton and how the skin follows it.

The legs obey the contract in docs/overhaul.md (hind: femur, tibia, cannon, pastern, hoof; fore:
scapula, humerus, radius, cannon, pastern, hoof; names end in .LH .RH .LF .RF; the tail of each
hoof bone is its sole at rest). The mane, forelock and tail chains come from horse_hair.py.
"""
import numpy as np

import horse_anatomy as A
from horse_sdf import v3, unit, smoothstep, neighbour_mean, degrees

NECK = [v3(0, -0.500, 1.285), v3(0, -0.680, 1.408), v3(0, -0.815, 1.578), v3(0, -0.918, 1.748), v3(0, -1.014, 1.890)]
JAW = (A.H(0.095, -0.090), A.H(0.558, -0.088))
SPINE = [v3(0, 0.400, 1.400), v3(0, 0.120, 1.370), v3(0, -0.185, 1.345), v3(0, -0.500, 1.285)]
PELVIS_TAIL = v3(0, 0.730, 1.440)


def side_joints(leg, side):
    return {k: v * np.array([side, 1, 1]) for k, v in leg.items()}


def bone_table(hair_chains):
    """(name, parent, head, tail) in Blender space, parents first."""
    B = []

    def add(name, parent, head, tail):
        B.append((name, parent, np.asarray(head, float), np.asarray(tail, float)))

    add("pelvis", None, SPINE[0], PELVIS_TAIL)
    add("spine.1", "pelvis", SPINE[0], SPINE[1])
    add("spine.2", "spine.1", SPINE[1], SPINE[2])
    add("chest", "spine.2", SPINE[2], SPINE[3])
    for i in range(4):
        add(f"neck.{i + 1}", "chest" if i == 0 else f"neck.{i}", NECK[i], NECK[i + 1])
    add("head", "neck.4", NECK[4], A.H(0.560, -0.020))
    add("jaw", "head", JAW[0], JAW[1])
    for side, sfx in ((1, "L"), (-1, "R")):
        base = A.H(A.EAR_BASE[0], A.EAR_BASE[1], A.EAR_BASE[2] * side)
        add(f"ear.{sfx}", "head", base, base + A.ear_axis(side) * 0.145)
    for side, sfx in ((1, "L"), (-1, "R")):
        f, g = side_joints(A.FORE, side), side_joints(A.HIND, side)
        L, R = f"{sfx}F", f"{sfx}H"
        add(f"scapula.{L}", "chest", f["scap_top"], f["shoulder"])
        add(f"humerus.{L}", f"scapula.{L}", f["shoulder"], f["elbow"])
        add(f"radius.{L}", f"humerus.{L}", f["elbow"], f["knee"])
        add(f"cannon.{L}", f"radius.{L}", f["knee"], f["fetlock"])
        add(f"pastern.{L}", f"cannon.{L}", f["fetlock"], f["coronet"])
        add(f"hoof.{L}", f"pastern.{L}", f["coronet"], f["sole"])
        add(f"femur.{R}", "pelvis", g["hip"], g["stifle"])
        add(f"tibia.{R}", f"femur.{R}", g["stifle"], g["hock"])
        add(f"cannon.{R}", f"tibia.{R}", g["hock"], g["fetlock"])
        add(f"pastern.{R}", f"cannon.{R}", g["fetlock"], g["coronet"])
        add(f"hoof.{R}", f"pastern.{R}", g["coronet"], g["sole"])
    add("tail.1", "pelvis", A.TAIL_DOCK[0][0], A.DOCK_JOINTS[0])
    add("tail.2", "tail.1", A.DOCK_JOINTS[0], A.DOCK_JOINTS[1])
    for chain in hair_chains:
        for name, parent, head, tail in chain:
            add(name, parent, head, tail)
    return B


def seg_dist(P, a, b):
    ab = b - a
    t = np.clip(((P - a) @ ab) / (ab @ ab), 0, 1)
    return np.linalg.norm(P - (a + t[:, None] * ab), axis=1), t


class Weights:
    def __init__(self, names, n):
        self.names = names
        self.at = {name: i for i, name in enumerate(names)}
        self.W = np.zeros((n, len(names)))

    def add(self, name, w):
        self.W[:, self.at[name]] += w


def chain_split(s, joints, halves):
    """Split unity along a chain: s is a coordinate that grows down the chain, joints where one
    link hands over to the next, halves the half width of each handover."""
    cuts = [smoothstep(j - h, j + h, s) for j, h in zip(joints, halves)]
    for i in range(1, len(cuts)):
        cuts[i] = np.minimum(cuts[i], cuts[i - 1])
    parts = [1 - cuts[0]]
    for i in range(1, len(cuts)):
        parts.append(cuts[i - 1] - cuts[i])
    parts.append(cuts[-1])
    return parts


def along_polyline(P, pts):
    """Arc length along the polyline at the nearest point, ends extended."""
    pts = np.asarray(pts)
    seg = np.diff(pts, axis=0)
    L = np.linalg.norm(seg, axis=1)
    start = np.concatenate([[0], np.cumsum(L)])
    best = np.full(len(P), 1e9)
    s = np.zeros(len(P))
    for i in range(len(seg)):
        t = ((P - pts[i]) @ seg[i]) / L[i] ** 2
        lo = -10.0 if i == 0 else 0.0
        hi = 10.0 if i == len(seg) - 1 else 1.0
        t = np.clip(t, lo, hi)
        d = np.linalg.norm(P - pts[i] - t[:, None] * seg[i], axis=1)
        m = d < best
        best[m] = d[m]
        s[m] = start[i] + t[m] * L[i]
    return s, start, best


def body_weights(P, names, edges):
    n = len(P)
    w = Weights(names, n)
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    ax = np.abs(x)

    # ---- the axis: pelvis, back, neck, head
    back = chain_split(-y, [-0.400, -0.120, 0.185], [0.13, 0.14, 0.14])      # pelvis, spine.1, spine.2, chest
    # neck: beyond a plane leaning back from the base of the neck
    nn = unit(v3(0, -0.80, 0.60))
    sn = (P - NECK[0]) @ nn
    neckness = smoothstep(-0.125, 0.170, sn) * smoothstep(-0.30, -0.56, y)
    s, start, _ = along_polyline(P - np.outer(x, v3(1, 0, 0)), NECK)
    neck = chain_split(s, list(start[1:4]), [0.075, 0.07, 0.06])
    # head: past a line from the poll back down behind the jaw
    hs = (P - A.POLL) @ A.U
    hh = (P - A.POLL) @ A.N
    headness = smoothstep(-0.045, 0.050, hs + 0.62 * np.minimum(hh, 0.02)) * smoothstep(-0.86, -0.93, y)
    headness = np.maximum(headness, smoothstep(0.14, 0.2, hs))
    headness *= (hs > -0.1) & (hs < 0.8) & (hh > -0.34) & (hh < 0.2)
    neckness = np.maximum(neckness, headness)
    for name, part in zip(("pelvis", "spine.1", "spine.2", "chest"), back):
        w.add(name, part * (1 - neckness))
    for i in range(4):
        w.add(f"neck.{i + 1}", neck[i] * neckness * (1 - headness))
    # the lower jaw drops from a line along the mouth up to its hinge
    split = np.interp(hs, [0.08, 0.20, 0.34, 0.46, 0.62], [-0.155, -0.138, -0.100, A.MOUTH, A.MOUTH])
    sharp = np.interp(hs, [0.1, 0.35, 0.5], [0.035, 0.018, 0.0025])
    jaw = smoothstep(sharp, -sharp, hh - split) * smoothstep(0.09, 0.2, hs)
    jaw *= np.interp(hs, [0.1, 0.3, 0.42], [0.55, 0.8, 1.0])
    w.add("head", headness * (1 - jaw))
    w.add("jaw", headness * jaw)

    # ---- the tail dock
    ds = [seg_dist(P, A.TAIL_DOCK[i][0], A.TAIL_DOCK[i + 1][0])[0] for i in range(len(A.TAIL_DOCK) - 1)]
    near = np.min(ds, axis=0)
    dock = smoothstep(0.115, 0.060, near) * smoothstep(0.755, 0.835, y) * smoothstep(1.24, 1.31, z)
    ts, tstart, _ = along_polyline(P, [A.TAIL_DOCK[0][0], A.DOCK_JOINTS[0], A.DOCK_JOINTS[1]])
    t12 = chain_split(ts, [tstart[1]], [0.045])
    w.W *= (1 - dock)[:, None]
    w.add("tail.1", t12[0] * dock)
    w.add("tail.2", t12[1] * dock)

    # ---- legs
    for side, sfx in ((1, "L"), (-1, "R")):
        gate = smoothstep(-0.012, 0.030, x * side)
        f, g = side_joints(A.FORE, side), side_joints(A.HIND, side)

        # fore: how much of this skin belongs to the limb at all
        fore_zone = (y < -0.18) & (y > -0.82)
        d_sc, t_sc = seg_dist(P, f["scap_top"], f["shoulder"])
        d_hu, _ = seg_dist(P, f["shoulder"], f["elbow"])
        d_el, _ = seg_dist(P, f["elbow"], f["elbow"] + (f["knee"] - f["elbow"]) * 0.4)
        reach = np.minimum(np.minimum(d_sc / (0.075 + 0.085 * t_sc), d_hu / 0.165), d_el / 0.13)
        upper = smoothstep(1.55, 0.55, reach) * smoothstep(0.028, 0.115, ax) * smoothstep(1.56, 1.36, z)
        lower = smoothstep(0.915, 0.815, z) * smoothstep(0.0, 0.02, ax)
        limb = np.maximum(upper, lower) * fore_zone * gate
        # which bone of the limb
        k_sc = (np.maximum(d_sc, 0.01) / 0.125) ** -5 * smoothstep(0.94, 1.08, z)
        k_hu = (np.maximum(d_hu, 0.01) / 0.115) ** -5 * smoothstep(0.80, 0.95, z)
        k_ra = (np.maximum(seg_dist(P, f["elbow"], f["knee"])[0], 0.01) / 0.082) ** -5 * smoothstep(1.06, 0.93, z)
        k_ra += 0.30 * (np.maximum(np.linalg.norm(P - (f["elbow"] + v3(0, 0.052, 0.030)), axis=1), 0.01) / 0.060) ** -4
        tot = k_sc + k_hu + k_ra + 1e-9
        u_sc, u_hu, u_ra = k_sc / tot, k_hu / tot, k_ra / tot
        # below the forearm the leg is a clean chain
        pd = unit(f["coronet"] - f["fetlock"])
        s_chain = [1 - 0 * z,
                   smoothstep(f["knee"][2] + 0.040, f["knee"][2] - 0.034, z),
                   smoothstep(-0.034, 0.024, (P - f["fetlock"]) @ pd),
                   smoothstep(-0.016, 0.016, (P - f["coronet"]) @ pd)]
        low = smoothstep(0.86, 0.75, z)
        ra = (1 - low) * u_ra + low * (1 - s_chain[1])
        parts = {
            f"scapula.{sfx}F": (1 - low) * u_sc,
            f"humerus.{sfx}F": (1 - low) * u_hu,
            f"radius.{sfx}F": ra,
            f"cannon.{sfx}F": low * s_chain[1] * (1 - s_chain[2]),
            f"pastern.{sfx}F": low * s_chain[1] * s_chain[2] * (1 - s_chain[3]),
            f"hoof.{sfx}F": low * s_chain[1] * s_chain[2] * s_chain[3],
        }
        w.W *= (1 - limb)[:, None]
        for name, part in parts.items():
            w.add(name, part * limb)

        # hind
        hind_zone = (y > 0.12) & (y < 0.97)
        d_fe, t_fe = seg_dist(P, g["hip"] + v3(0, 0.02, 0.05), g["stifle"])
        d_ti, t_ti = seg_dist(P, g["stifle"], g["hock"])
        d_bu, _ = seg_dist(P, v3(g["hip"][0] * 0.8, 0.80, 1.22), v3(g["hip"][0], 0.74, 0.97))
        reach = np.minimum(np.minimum(d_fe / (0.16 + 0.07 * t_fe), d_ti / 0.14), d_bu / 0.17)
        upper = smoothstep(1.55, 0.60, reach) * smoothstep(0.022, 0.13, ax) * smoothstep(1.56, 1.30, z)
        lower = smoothstep(0.905, 0.785, z) * smoothstep(0.0, 0.02, ax)
        limb = np.maximum(upper, lower) * hind_zone * gate
        k_fe = (np.maximum(np.minimum(d_fe, d_bu * 1.05), 0.01) / 0.150) ** -5 * smoothstep(0.76, 0.92, z)
        k_ti = (np.maximum(d_ti, 0.01) / 0.085) ** -5 * smoothstep(1.10, 0.90, z)
        tot = k_fe + k_ti + 1e-9
        u_fe, u_ti = k_fe / tot, k_ti / tot
        # the hamstrings run down onto the second thigh: hand the back of the thigh over slowly
        ham = smoothstep(1.20, 0.76, z) * smoothstep(0.52, 0.78, y) * 0.85
        u_fe, u_ti = u_fe * (1 - ham), u_ti + u_fe * ham
        pd = unit(g["coronet"] - g["fetlock"])
        bis = unit(unit(g["hock"] - g["stifle"]) + unit(g["fetlock"] - g["hock"]))
        s_hock = smoothstep(-0.052, 0.046, (P - g["hock"]) @ bis)
        s_fet = smoothstep(-0.034, 0.024, (P - g["fetlock"]) @ pd)
        s_cor = smoothstep(-0.016, 0.016, (P - g["coronet"]) @ pd)
        low = smoothstep(0.86, 0.68, z)
        parts = {
            f"femur.{sfx}H": (1 - low) * u_fe,
            f"tibia.{sfx}H": (1 - low) * u_ti + low * (1 - s_hock),
            f"cannon.{sfx}H": low * s_hock * (1 - s_fet),
            f"pastern.{sfx}H": low * s_hock * s_fet * (1 - s_cor),
            f"hoof.{sfx}H": low * s_hock * s_fet * s_cor,
        }
        w.W *= (1 - limb)[:, None]
        for name, part in parts.items():
            w.add(name, part * limb)

    W = w.W / np.maximum(w.W.sum(1, keepdims=True), 1e-12)
    # soften the creases on the big masses; keep the lower leg joints crisp
    free = (smoothstep(0.72, 0.92, z) * (1 - headness * smoothstep(0.15, 0.3, hs)))[:, None]
    deg = degrees(edges, n)
    for _ in range(18):
        W = W + 0.55 * free * (neighbour_mean(W, edges, deg) - W)
    # the back of the thigh and the elbow stretch a long way: smooth them further
    stretch = (smoothstep(0.50, 0.70, y) * smoothstep(0.68, 0.80, z) * smoothstep(1.25, 1.05, z)
               + smoothstep(0.21, 0.07, np.hypot(y + 0.45, z - 0.93))
               # where the neck meets the breast, which a lowered head folds a long way
               + smoothstep(0.34, 0.14, np.hypot(y + 0.67, z - 1.17)))
    stretch = np.clip(stretch, 0, 1)[:, None]
    for _ in range(40):
        W = W + 0.55 * stretch * (neighbour_mean(W, edges, deg) - W)
    low = (1 - free[:, 0:1]) * (z < 0.75)[:, None]
    for _ in range(2):
        W = W + 0.4 * low * (neighbour_mean(W, edges, deg) - W)

    # The gluteal mass wraps over the hip. Spread the leg's pull around that
    # surface, keeping the tail dock and the skin below the hock independent.
    haunch = smoothstep(0.08, 0.41, y) * smoothstep(0.66, 0.95, z)
    dock_root = smoothstep(0.77, 0.94, y) * smoothstep(1.21, 1.36, z)
    soften = (0.7 * haunch * (1 - dock_root))[:, None]
    joints = [names.index(name) for name in ("pelvis", "femur.LH", "tibia.LH", "femur.RH", "tibia.RH")]
    paint = W[:, joints].copy()
    share = paint.sum(axis=1, keepdims=True)
    for _ in range(100):
        paint += soften * (neighbour_mean(paint, edges, deg) - paint)
    paint *= share / np.maximum(paint.sum(axis=1, keepdims=True), 1e-12)
    # The crest stays over the pelvis as the thigh swings out underneath it.
    crest = 0.5 * smoothstep(0.80, 1.39, z) * smoothstep(0.13, 0.53, y)
    paint[:, 0] += paint[:, 1:].sum(axis=1) * crest
    paint[:, 1:] *= 1 - crest[:, None]
    W[:, joints] = paint
    return W


def four(W):
    """Keep the four heaviest and renormalise."""
    order = np.argsort(-W, axis=1, kind="stable")
    keep = np.zeros_like(W, bool)
    np.put_along_axis(keep, order[:, :4], True, axis=1)
    W = np.where(keep & (W > 0.012), W, 0)
    return W / np.maximum(W.sum(1, keepdims=True), 1e-12)
