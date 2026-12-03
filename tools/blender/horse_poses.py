"""Posed test shapes for judging the rig's deformation, and a first version of how the mane,
forelock and tail move: the rules the runtime pose (src/render/horse-pose.js) will follow.

Legs are solved in the side plane: the two upper joints reach for the fetlock, the pastern and
hoof take set angles. Every hair chain is a string of point masses on fixed links, pulled by
gravity and the passing air, eased toward its resting bend, and kept out of the body.

Angles are about +X in Blender space: positive lowers whatever points forward, swings a hanging
leg back, and lifts the tail.
"""
import math

import numpy as np

D = math.radians


def T(v):
    m = np.eye(4)
    m[:3, 3] = v
    return m


def rx(a):
    m = np.eye(4)
    m[1, 1], m[1, 2], m[2, 1], m[2, 2] = math.cos(a), -math.sin(a), math.sin(a), math.cos(a)
    return m


def about(p, R):
    return T(p) @ R @ T(-p)


def apply(M, p):
    return M[:3, :3] @ p + M[:3, 3]


# Each leg: where the sole goes (y, z; None leaves it under its rest place), the pastern's and
# hoof's angle from rest, how far the knee or hock folds beyond its coupling, and the girdle.
def stance(y, load=-9.0, girdle=0.0):
    return dict(sole=(y, 0.0), pastern=load, hoof=0.0, fold=0.0, girdle=girdle)


def air(y, z, pastern, hoof, fold=0.0, girdle=0.0, lean=(0.0, 0.0)):
    return dict(sole=(y, z), pastern=pastern, hoof=hoof, fold=fold, girdle=girdle, lean=lean)


POSES = {
    "gallop": dict(
        body=dict(pitch=1.0, lift=0.02, pivot=0.0),
        bones={"neck.1": 20, "neck.2": 9, "neck.3": -2, "neck.4": -6, "head": -17, "jaw": 2.5,
               "spine.1": 1.5, "chest": -1.5, "ear.L": -14, "ear.R": -14, "tail.1": 30, "tail.2": 14},
        legs={"LF": air(-1.50, 0.25, -8, -18, fold=2, girdle=-17),
              "RF": air(-1.06, 0.46, 12, 24, fold=48, girdle=-12, lean=(-0.5, -0.4)),
              "LH": air(1.42, 0.38, 40, 64, fold=-4, girdle=0),
              "RH": air(1.22, 0.085, 24, 36, fold=-4, girdle=0)},
        wind=(0.0, 13.0, 0.8), wave=1.0),
    "canter": dict(
        body=dict(pitch=-7.0, lift=-0.03, pivot=-0.55),
        bones={"neck.1": -4, "neck.2": -4, "neck.3": 6, "neck.4": 13, "head": 15,
               "spine.1": -2, "tail.1": 38, "tail.2": 10},
        legs={"LF": stance(-0.55, -15, girdle=3),
              "RF": air(-0.90, 0.46, 52, 72, fold=90, girdle=-14, lean=(-0.55, -0.35)),
              "LH": air(0.84, 0.11, 18, 30, fold=8),
              "RH": stance(0.34, -16)},
        wind=(0.6, 6.5, 0.2), wave=0.65),
    "graze": dict(
        body=dict(pitch=5.0, lift=-0.045, pivot=0.55),
        bones={"neck.1": 58, "neck.2": 29, "neck.3": 9, "neck.4": -7, "head": -41, "jaw": 4,
               "chest": 5, "ear.L": 4, "ear.R": -14, "tail.1": 2},
        legs={"LF": stance(-0.80, -9, girdle=-3), "RF": stance(-0.36, -11, girdle=8),
              "LH": stance(0.64), "RH": stance(0.80, -7)},
        wind=(1.2, 0.8, 0.0), wave=0.15),
    "arch": dict(
        body=dict(pitch=-1.5, lift=0.0, pivot=-0.55),
        bones={"neck.1": -9, "neck.2": -6, "neck.3": 8, "neck.4": 18, "head": 17,
               "tail.1": 44, "tail.2": 14},
        legs={"LF": air(-1.04, 0.44, 22, 40, fold=50, girdle=-15, lean=(-0.55, -0.45)), "RF": stance(-0.62, -10, girdle=2),
              "LH": stance(0.54, -11), "RH": stance(0.82, -6)},
        wind=(-2.4, 2.4, 0.1), wave=0.35),
    "stand": dict(body={}, bones={"tail.1": 12, "tail.2": 5}, legs={}, wind=(-3.6, 2.6, 0.4), wave=0.35),
}


class Skeleton:
    def __init__(self, d):
        self.names = d["names"]
        self.at = {n: i for i, n in enumerate(self.names)}
        self.parent = d["parents"]
        self.head = d["heads"]
        self.tail = d["tails"]

    def forward(self, local, root):
        """Global skinning matrices from per-bone rotations about their heads."""
        M = [None] * len(self.names)
        for i, p in enumerate(self.parent):          # parents come first
            L = about(self.head[i], local.get(self.names[i], np.eye(4)))
            M[i] = (root if p < 0 else M[p]) @ L
        return np.array(M)


def solve_leg(sk, local, root, leg, spec):
    fore = leg.endswith("F")
    names = (["scapula", "humerus", "radius"] if fore else ["femur", "tibia"]) + ["cannon", "pastern", "hoof"]
    ids = {n: sk.at[f"{n}.{leg}"] for n in names}
    hoof, past, cannon = ids["hoof"], ids["pastern"], ids["cannon"]
    sole = sk.tail[hoof]
    target = np.array([sole[0], spec["sole"][0], spec["sole"][1]])
    coronet, fetlock = sk.head[hoof], sk.head[past]
    want = target - rx(D(spec["hoof"]))[:3, :3] @ (sole - coronet) - rx(D(spec["pastern"]))[:3, :3] @ (coronet - fetlock)
    fold = D(spec["fold"])
    girdle = D(spec["girdle"])
    q = np.array([0.0, 0.0])

    def pose(q):
        if fore:
            local[f"scapula.{leg}"] = rx(girdle)
            local[f"humerus.{leg}"] = rx(q[0])
            local[f"radius.{leg}"] = rx(q[1])
            local[f"cannon.{leg}"] = rx(fold)
        else:
            local[f"femur.{leg}"] = rx(q[0] + girdle)
            local[f"tibia.{leg}"] = rx(q[1])
            local[f"cannon.{leg}"] = rx(-0.92 * q[1] - fold)      # the hock moves with the stifle
        local[f"pastern.{leg}"] = np.eye(4)
        local[f"hoof.{leg}"] = np.eye(4)
        return sk.forward(local, root)

    lo = np.array([-0.95, -1.40]) if fore else np.array([-0.95, -0.95])
    hi = np.array([0.50, 0.75]) if fore else np.array([0.80, 1.05])
    best = None
    for start in ((0.0, 0.0), (-0.45, -0.35), (-0.2, -0.9), (0.25, 0.1), (-0.6, 0.35), (0.35, -0.4)):
        q = np.array(start)
        for _ in range(45):
            M = pose(q)
            f = apply(M[cannon], fetlock)[1:]
            err = want[1:] - f
            if np.linalg.norm(err) < 1e-5:
                break
            J = np.zeros((2, 2))
            for k in range(2):
                dq = q.copy()
                dq[k] += 1e-4
                J[:, k] = (apply(pose(dq)[cannon], fetlock)[1:] - f) / 1e-4
            step = np.linalg.solve(J.T @ J + 1e-4 * np.eye(2), J.T @ err)
            q = np.clip(q + np.clip(step, -0.15, 0.15), lo, hi)
        miss = np.linalg.norm(want[1:] - apply(pose(q)[cannon], fetlock)[1:])
        cost = miss + 0.012 * np.sum((q - np.array(spec.get("lean", (0.0, 0.0)))) ** 2)
        if best is None or cost < best[0]:
            best = (cost, q)
    q = best[1]
    M = pose(q)

    def angle(m):
        return math.atan2(m[2, 1], m[1, 1])

    local[f"pastern.{leg}"] = rx(D(spec["pastern"]) - angle(M[cannon]))
    M = sk.forward(local, root)
    local[f"hoof.{leg}"] = rx(D(spec["hoof"]) - angle(M[past]))
    M = sk.forward(local, root)
    got = apply(M[hoof], sole)
    print(f"  {leg}: sole asked ({target[1]:.2f}, {target[2]:.2f}) got ({got[1]:.2f}, {got[2]:.2f}) "
          f"joints {math.degrees(q[0]):.0f} {math.degrees(q[1]):.0f}", flush=True)


def solve(d, name):
    sk = Skeleton(d)
    pose = POSES[name]
    body = pose.get("body", {})
    root = T((0, 0, body.get("lift", 0.0))) @ about(np.array([0.0, body.get("pivot", 0.0), 1.25]), rx(D(body.get("pitch", 0.0))))
    local = {n: rx(D(a)) for n, a in pose["bones"].items() if n in sk.at}
    for leg, spec in pose["legs"].items():
        solve_leg(sk, local, root, leg, spec)
    M = sk.forward(local, root)
    strands(sk, M, pose)
    muzzle = apply(M[sk.at["head"]], sk.tail[sk.at["head"]])
    print(f"  muzzle bone tip at height {muzzle[2]:.2f} m", flush=True)
    return M


# ------------------------------------------------------------------------------- strands

HAIR = ("mane.", "forelock.", "tail.")


def is_strand(name):
    return name.startswith(HAIR) and name not in ("tail.1", "tail.2")


def chains_of(sk):
    out = []
    for i, n in enumerate(sk.names):
        if not is_strand(n):
            continue
        p = sk.parent[i]
        if p >= 0 and is_strand(sk.names[p]):
            for c in out:
                if c[-1] == p:
                    c.append(i)
                    break
            else:
                out.append([i])
        else:
            out.append([i])
    return out


def colliders(sk):
    """Capsules that keep hair out of the body: (bone, a, b, radius a, radius b) at rest."""
    h = lambda n: sk.head[sk.at[n]]
    t = lambda n: sk.tail[sk.at[n]]
    out = []
    for n, ra, rb in (("neck.1", 0.19, 0.15), ("neck.2", 0.15, 0.115), ("neck.3", 0.115, 0.09), ("neck.4", 0.09, 0.07)):
        out.append((n, h(n), t(n), ra, rb))
    out.append(("head", h("head"), h("head") + (t("head") - h("head")) * 0.8, 0.12, 0.06))
    out.append(("chest", np.array([0, -0.45, 1.24]), np.array([0, -0.10, 1.20]), 0.29, 0.30))
    out.append(("pelvis", np.array([0, 0.30, 1.28]), np.array([0, 0.66, 1.27]), 0.30, 0.26))
    for side in ("L", "R"):
        s = 1 if side == "L" else -1
        out.append((f"femur.{side}H", np.array([0.14 * s, 0.70, 1.20]), np.array([0.15 * s, 0.70, 0.86]), 0.17, 0.10))
        out.append((f"tibia.{side}H", t(f"femur.{side}H"), t(f"tibia.{side}H"), 0.085, 0.05))
    return out


def rotation_between(a, b):
    a = a / np.linalg.norm(a)
    b = b / np.linalg.norm(b)
    v = np.cross(a, b)
    c = a @ b
    if c < -0.9999:
        return -np.eye(3)
    K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + K + K @ K / (1 + c)


def strands(sk, M, pose, steps=420, dt=1 / 120):
    wind = np.array(pose.get("wind", (0, 0, 0)), float)
    wave = pose.get("wave", 0.0)
    caps = colliders(sk)
    gravity = np.array([0, 0, -9.8])
    for k, chain in enumerate(chains_of(sk)):
        first = chain[0]
        anchor = sk.parent[first]
        kind = sk.names[first].split(".")[0]
        # tail locks follow the dock's end, mane locks the neck beneath their root
        A = M[anchor]
        rest = np.array([sk.head[first]] + [sk.tail[i] for i in chain])
        n = len(rest)
        p = np.array([apply(A, q) for q in rest])
        prev = p.copy()
        length = np.linalg.norm(np.diff(rest, axis=0), axis=1)
        drag = {"mane": 1.15, "forelock": 0.7, "tail": 0.95}[kind]
        stiff = {"mane": 34.0, "forelock": 80.0, "tail": 16.0}[kind]
        limits = []
        for bone, a, b, ra, rb in caps:
            ab = b - a
            t = np.clip(((rest - a) @ ab) / (ab @ ab), 0, 1)
            dist = np.linalg.norm(rest - a - t[:, None] * ab, axis=1)
            limits.append(np.minimum(dist, ra + (rb - ra) * t))
        for step in range(steps):
            time = step * dt
            v = (p - prev) / dt
            acc = np.tile(gravity, (n, 1))
            along = np.linspace(0, 1, n)[:, None]
            # gusts ripple down the hair, so streaming locks are not ruler straight
            ripple = np.stack([0.30 * np.sin(7.0 * along[:, 0] + k * 2.1), np.zeros(n),
                               0.55 * np.sin(8.5 * along[:, 0] + k * 1.3)], 1)
            flow = wind + ripple * wave * np.linalg.norm(wind) * (0.3 + 0.7 * along)
            acc += (flow - v) * drag * (0.4 + along)
            for i in range(1, n):
                want = p[i - 1] + A[:3, :3] @ (rest[i] - rest[i - 1])
                acc[i] += (want - p[i]) * stiff * (1.0 - 0.55 * (i - 1) / max(n - 2, 1))
            new = p + (p - prev) * 0.90 + acc * dt * dt
            prev, p = p, new
            p[0] = apply(A, rest[0])
            for _ in range(3):
                for i in range(1, n):
                    d = p[i] - p[i - 1]
                    p[i] = p[i - 1] + d * (length[i - 1] / max(np.linalg.norm(d), 1e-9))
                for (bone, a, b, ra, rb), lim in zip(caps, limits):
                    G = M[sk.at[bone]]
                    wa, wb = apply(G, a), apply(G, b)
                    ab = wb - wa
                    t = np.clip(((p - wa) @ ab) / (ab @ ab), 0, 1)
                    off = p - wa - t[:, None] * ab
                    dist = np.linalg.norm(off, axis=1)
                    inside = (dist < lim) & (np.arange(n) > 0)
                    if inside.any():
                        p[inside] += off[inside] / np.maximum(dist[inside], 1e-6)[:, None] * (lim[inside] - dist[inside])[:, None]
                floor = (p[:, 2] < 0.015)
                p[floor, 2] = 0.015
        R = A[:3, :3]
        for j, i in enumerate(chain):
            d = p[j + 1] - p[j]
            R = rotation_between(R @ (rest[j + 1] - rest[j]), d) @ R
            G = np.eye(4)
            G[:3, :3] = R
            G[:3, 3] = p[j] - R @ rest[j]
            M[i] = G
