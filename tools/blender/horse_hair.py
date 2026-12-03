"""Mane, forelock, tail and lashes: curved cards that a shader cuts into
strands, laid in layers (a dense under-coat, flowing locks, loose fly-aways), draped over the
body's distance field and bound to bone chains the runtime swings.

A card is three vertices wide (a shallow fold, so each lock rounds in the light). Per vertex:
  u   along the card, 0 at the root            -> extra byte 2
  v   across it, 0..1                          -> extra byte 3
  tile = density class << 6 | seed             -> extra byte 1 (the roughness slot; hair has
                                                  one roughness, set in the shader)
strand_alpha() below is the cut-out. The renderer samples it from an atlas built here; the
runtime builds the same atlas from the same rule.

Chains (bones): mane.K.a, mane.K.b (K 1..7, poll to withers, hanging on the right), forelock.1-2,
tail.3-7 down the middle of the tail and tail.L1-3 / tail.R1-3 down its flanks.
"""
import math

import numpy as np

import horse_anatomy as A
import horse_coat as coat
from horse_sdf import v3, unit, smoothstep, hash1

# ------------------------------------------------------------------------------- the cut-out

DENSE, FULL, WISP, LASH = range(4)
VARIANTS = 4
TILE_W, TILE_H = 64, 256
_STRANDS = (17, 13, 9, 5)
_WIDTH = (0.84, 0.60, 0.42, 0.40)          # half width of a strand, in strand spacings
_LENGTH = (0.90, 0.80, 0.68, 0.80)         # shortest strand, as a share of the card


def _h(i, s):
    """The same integer hash the runtime uses."""
    x = (int(i) * 374761393 + int(s) * 668265263) & 0xFFFFFFFF
    x = ((x ^ (x >> 13)) * 1274126177) & 0xFFFFFFFF
    x ^= x >> 16
    return (x & 0xFFFF) / 65535.0


def strand_alpha(u, v, cls, variant):
    """Coverage and strand shade at (u along, v across) for arrays u, v."""
    n = _STRANDS[cls]
    seed = cls * 16 + variant + 1
    cover = np.zeros_like(u)
    shade = np.full_like(u, 0.45)
    soft = 0.7 / TILE_W
    for i in range(n):
        h1, h2, h3, h4 = (_h(i * 4 + k, seed) for k in range(4))
        x0 = (i + 0.5 + (h1 - 0.5) * 0.8) / n
        x = x0 + 0.045 * np.sin(u * (5.0 + 6.0 * h2) + h3 * 6.283) * (0.25 + u)
        x = x + (0.5 + (x0 - 0.5) * 0.55 - x) * u ** 2.2 * 0.7
        length = min(1.0, _LENGTH[cls] + (1.02 - _LENGTH[cls]) * h4)
        half = _WIDTH[cls] / n * (1.0 - 0.9 * smoothstep(0.35 * length, length, u)) * (u < length)
        c = np.clip((half - np.abs(v - x)) / (2 * soft) + 0.5, 0, 1) * (half > 0)
        win = c > cover
        shade = np.where(win, 0.22 + 0.78 * _h(i + 97, seed), shade)
        cover = np.maximum(cover, c)
    if cls == DENSE:
        cover = np.maximum(cover, smoothstep(0.46, 0.20, u))
    edge = 0.16 if cls == DENSE else 0.07
    cover = cover * smoothstep(0.0, edge, v) * smoothstep(1.0, 1.0 - edge, v)
    if cls != LASH:
        # the root melts into the coat: strands start at slightly different heights
        jag = 0.030 * (1.0 + np.sin(v * 37.0 + variant * 2.1)) + 0.012 * np.sin(v * 91.0 + variant)
        cover = cover * smoothstep(-0.005, 0.075, u - np.maximum(jag, 0.0))
    cover = cover * smoothstep(1.0, 0.965, u)
    return cover, shade


def strand_atlas():
    """RGBA image rows from u = 0 upward; 16 tiles side by side (class * 4 + variant)."""
    u = (np.arange(TILE_H) + 0.5) / TILE_H
    v = (np.arange(TILE_W) + 0.5) / TILE_W
    U, V = np.meshgrid(u, v, indexing="ij")
    out = np.ones((TILE_H, TILE_W * 16, 4), np.float32)
    for cls in range(4):
        for var in range(VARIANTS):
            c, s = strand_alpha(U, V, cls, var)
            k = (cls * VARIANTS + var) * TILE_W
            out[:, k:k + TILE_W, 0] = c
            out[:, k:k + TILE_W, 1] = s
            out[:, k:k + TILE_W, 2] = s
    return out


def atlas_uv(tile, u, v):
    tile = np.asarray(tile)
    index = (tile >> 6) * VARIANTS + (tile & 63) % VARIANTS
    x = (index + np.clip(v, 0.5 / TILE_W, 1 - 0.5 / TILE_W)) / 16.0
    y = np.clip(u, 0.5 / TILE_H, 1 - 0.5 / TILE_H)
    return np.stack([x, y], 1)


# ------------------------------------------------------------------------------- layout

#           cards, segments
MANE_UNDER = (36, 8)
MANE_LOCKS = (62, 10)
MANE_FLY = (30, 10)
MANE_NEAR = (36, 10)                  # a short fall on the left, so neither side is bare
MANE_CREST = (18, 9)
FORELOCK = (34, 8)
TAIL_CORE = (20, 10)
TAIL_LOCKS = (60, 12)
TAIL_FLY = (26, 12)
STREAMERS = (6, 14)
DOCK_SKIRT = (14, 8)
TAIL_HEAD = (24, 9)
LASHES = (7, 2)                 # per eye
FEATHER = (18, 2)               # per hoof: the hair rolling over its coronet


def triangle_count():
    flat = [MANE_UNDER, MANE_LOCKS, MANE_FLY, MANE_NEAR, MANE_CREST, FORELOCK, TAIL_CORE, TAIL_LOCKS, TAIL_FLY, STREAMERS,
            DOCK_SKIRT, TAIL_HEAD]
    return sum(n * s * 4 for n, s in flat) + 2 * LASHES[0] * LASHES[1] * 4 + 4 * FEATHER[0] * FEATHER[1] * 4


# where the crest runs, poll to withers
CREST_Y = [-1.040, -0.955, -0.860, -0.765, -0.665, -0.560, -0.445]
CREST_Z = [1.988, 1.995, 1.945, 1.866, 1.782, 1.700, 1.640]
MANE_LEN = [0.34, 0.50, 0.63, 0.70, 0.68, 0.57, 0.38]

FORELOCK_REST = [A.H(0.015, 0.045), A.H(0.115, 0.092), A.H(0.235, 0.090)]
TAIL_REST = [v3(0, 1.030, 1.362), v3(0, 1.128, 1.160), v3(0, 1.172, 0.915), v3(0, 1.168, 0.675),
             v3(0, 1.132, 0.450), v3(0, 1.072, 0.240)]
TAIL_SIDE = [v3(0.028, 1.016, 1.368), v3(0.082, 1.115, 1.065), v3(0.105, 1.160, 0.760), v3(0.088, 1.132, 0.460)]


def mane_rest(k):
    c = v3(-0.012, CREST_Y[k], CREST_Z[k] - 0.012)
    L = MANE_LEN[k]
    mid = c + v3(-0.120, 0.075 + 0.025 * k / 6, -0.37 * L)
    tip = mid + v3(-0.020, 0.105, -0.49 * L)
    return [c, mid, tip]


def chains():
    out = []
    for k in range(7):
        r = mane_rest(k)
        parent = ("head", "neck.4", "neck.3", "neck.3", "neck.2", "neck.1", "neck.1")[k]
        out.append([(f"mane.{k + 1}.a", parent, r[0], r[1]), (f"mane.{k + 1}.b", f"mane.{k + 1}.a", r[1], r[2])])
    out.append([("forelock.1", "head", FORELOCK_REST[0], FORELOCK_REST[1]),
                ("forelock.2", "forelock.1", FORELOCK_REST[1], FORELOCK_REST[2])])
    out.append([(f"tail.{i + 3}", "tail.2" if i == 0 else f"tail.{i + 2}", TAIL_REST[i], TAIL_REST[i + 1])
                for i in range(5)])
    for side, tag in ((1, "L"), (-1, "R")):
        pts = [p * v3(side, 1, 1) for p in TAIL_SIDE]
        out.append([(f"tail.{tag}{i + 1}", "tail.2" if i == 0 else f"tail.{tag}{i}", pts[i], pts[i + 1])
                    for i in range(3)])
    return out


# ------------------------------------------------------------------------------- colour

HAIR_WHITE = v3(0.845, 0.822, 0.762)
HAIR_PEARL = v3(0.760, 0.790, 0.850)
HAIR_CREAM = v3(0.815, 0.700, 0.490)
HAIR_GOLD = v3(0.845, 0.575, 0.185)
HAIR_SHADE = v3(0.330, 0.300, 0.300)
HAIR_SMOKE = v3(0.225, 0.240, 0.305)
HAIR_SILVER = v3(0.262, 0.262, 0.288)
HAIR_PEWTER = v3(0.082, 0.089, 0.126)         # the slate of the bird's wingtips
TAIL_SILVER = v3(0.178, 0.182, 0.210)         # a tail a clear step darker than the quarters


def lerp(a, b, t):
    return a + (b - a) * np.clip(t, 0, 1)[..., None]


def lock_colour(u, tone, gold, root_gold=0.75, smoke=0.0):
    """u along the card; tone 0..1 from lock to lock; gold how golden the whole lock is."""
    col = np.tile(HAIR_WHITE, (len(u), 1))
    col = lerp(col, HAIR_PEARL, np.full(len(u), max(0.0, tone - 0.55) * 1.6) * smoothstep(0.2, 0.8, u))
    col = lerp(col, HAIR_CREAM, np.full(len(u), max(0.0, 0.55 - tone) * 1.2))
    col = lerp(col, HAIR_GOLD, smoothstep(0.55, 0.02, u) * root_gold)
    col = lerp(col, HAIR_GOLD * 1.08, np.full(len(u), gold) * (1 - 0.55 * smoothstep(0.7, 1.0, u)))
    if smoke:
        col = lerp(col, HAIR_SMOKE, np.full(len(u), smoke) * (1 - 0.35 * u))
    return col


# ------------------------------------------------------------------------------- cards

class Cards:
    def __init__(self):
        self.V, self.F, self.col, self.tile, self.N, self.uv, self.ao, self.w = [], [], [], [], [], [], [], []
        self.count = 0

    def add(self, path, side, out, width, col, tile, ao, weights, fold=0.22):
        """path (m, 3); side and out unit vectors per point; width, col, ao per point;
        weights: list of dicts per point."""
        m = len(path)
        base = self.count
        u = np.linspace(0, 1, m)
        for i in range(m):
            for j, (v, s) in enumerate(((0.0, -0.5), (0.5, 0.0), (1.0, 0.5))):
                lift = fold * width[i] if j == 1 else 0.0
                self.V.append(path[i] + side[i] * s * width[i] + out[i] * lift)
                self.N.append(unit(out[i] + side[i] * s * 0.75))
                self.uv.append((u[i], v))
                self.col.append(col[i])
                self.ao.append(ao[i])
                self.tile.append(tile)
                self.w.append(weights[i])
        for i in range(m - 1):
            for j in range(2):
                a = base + i * 3 + j
                b, c, d = a + 1, a + 4, a + 3
                self.F.append((a, b, c))
                self.F.append((a, c, d))
        self.count += m * 3

    def part(self, Part, name):
        n = self.count
        weights = {}
        for i, w in enumerate(self.w):
            for bone, value in w.items():
                if value > 1e-4:
                    weights.setdefault(bone, np.zeros(n))[i] += value
        return Part(np.array(self.V), np.array(self.F), np.array(self.col), np.array(self.tile) / 255.0,
                    3, N=np.array(self.N), weights=weights, uv=np.array(self.uv), ao=np.array(self.ao), name=name)


def tile_of(cls, seed):
    return (cls << 6) | (int(seed) & 63)


def frames_along(path, outward):
    """Per point: the width direction and the outward direction, kept from twisting."""
    t = np.gradient(path, axis=0)
    t /= np.maximum(np.linalg.norm(t, axis=1, keepdims=True), 1e-9)
    o = outward - t * np.sum(outward * t, 1, keepdims=True)
    o /= np.maximum(np.linalg.norm(o, axis=1, keepdims=True), 1e-9)
    s = np.cross(t, o)
    s /= np.maximum(np.linalg.norm(s, axis=1, keepdims=True), 1e-9)
    for i in range(1, len(s)):
        if s[i] @ s[i - 1] < 0:
            s[i] = -s[i]
    return s, o


class Rnd:
    def __init__(self, seed):
        self.seed, self.i = seed, 0

    def __call__(self, lo=0.0, hi=1.0):
        self.i += 1
        return lo + (hi - lo) * float(hash1(self.i, self.seed))


def drape(field, root, d0, length, segs, offset, pull, wave=0.0, freq=1.5, phase=0.0):
    """A path from root along d0, bent by pull (per metre), kept offset above the skin."""
    pts = [np.array(root, float)]
    d = unit(d0)
    ds = length / segs
    for i in range(1, segs + 1):
        u = i / segs
        d = unit(d + pull * ds * (0.6 + 1.2 * u))
        p = pts[-1] + d * ds
        need = offset * min(1.0, 0.25 + u * 2.4)
        for _ in range(4):
            dist = field.sample(p[None])[0]
            if dist >= need:
                break
            p = p + field.gradient(p[None], 0.01)[0] * (need - dist)
        d = unit(p - pts[-1])
        pts.append(pts[-1] + d * ds)
    pts = np.array(pts)
    if wave:
        out = field.gradient(pts, 0.015)
        t = np.gradient(pts, axis=0)
        b = np.cross(t, out)
        b /= np.maximum(np.linalg.norm(b, axis=1, keepdims=True), 1e-9)
        u = np.linspace(0, 1, len(pts))
        swing = np.sin(u * freq * 2 * math.pi + phase) * wave * smoothstep(0.0, 0.45, u)
        lift = np.cos(u * freq * 2 * math.pi + phase) * wave * 0.45 * smoothstep(0.0, 0.45, u)
        pts = pts + b * swing[:, None] + out * lift[:, None]
    return pts


# ------------------------------------------------------------------------------- mane

def crest_point(field, y):
    """The top of the neck at y."""
    zs = np.linspace(2.07, 1.35, 500)
    pts = np.stack([np.zeros_like(zs), np.full_like(zs, y), zs], 1)
    inside = np.nonzero(field.sample(pts) < 0)[0]
    z = zs[inside[0]] if len(inside) else np.interp(y, CREST_Y, CREST_Z)
    return v3(0, y, z)


def mane(field, cards, neck_weights):
    ys = np.array(CREST_Y)

    def crest(c):
        y = np.interp(c, np.linspace(0, 1, 7), ys)
        return crest_point(field, y)

    layers = [
        # cards, segments, side, length, offset, width, class, tag
        (MANE_UNDER, -1, 0.74, 0.006, 0.082, DENSE, "under"),
        (MANE_LOCKS, -1, 1.00, 0.019, 0.050, FULL, "locks"),
        (MANE_FLY, -1, 1.14, 0.032, 0.038, WISP, "fly"),
        (MANE_NEAR, 1, 0.72, 0.012, 0.060, FULL, "near"),
    ]
    for li, ((count, segs), side, reach, offset, width, cls, tag) in enumerate(layers):
        rnd = Rnd(300 + li)
        per_lock = {"under": 2, "locks": 4, "fly": 1, "near": 3}[tag]
        leader = None
        for k in range(count):
            lock = k // per_lock
            L = Rnd(900 + li * 50 + lock)
            c = np.clip((lock * per_lock + per_lock * 0.5 + rnd(-1.7, 1.7) + (rnd(-1.0, 1.0) if tag == "fly" else 0.0)) / count,
                        0.004, 0.996)
            root = crest(c)
            root = root + v3(side * rnd(0.010, 0.023), rnd(-0.012, 0.012), -0.014 + (0.006 if tag != "under" else 0))
            base_len = np.interp(c, np.linspace(0, 1, 7), MANE_LEN)
            length = base_len * reach * (0.82 + 0.30 * L() + rnd(-0.06, 0.06))
            if tag == "locks" and L() > 0.84:
                length *= 1.22
            back = 0.75 + 0.55 * L()
            d0 = v3(side * (0.78 + rnd(-0.12, 0.14)), 0.40 + 0.22 * L() + rnd(-0.08, 0.08), 0.30 + rnd(-0.10, 0.12))
            if tag == "under":
                d0[2] -= 0.20
            if side < 0:
                d0[2] -= 0.14
            if tag == "near":
                d0 = v3(side * 0.66, 0.46 + rnd(-0.10, 0.12), -0.22 + rnd(-0.12, 0.10))
            if tag == "fly":
                d0 = d0 + v3(0, rnd(0.0, 0.3), rnd(0.0, 0.3))
            pull = v3(side * (0.18 if tag == "near" else 0.35), back * 2.3, -8.4 - 2.2 * L())
            # one slow wave travels down the whole mane, so the locks flow together
            wave = (0.009 + 0.008 * L()) * (1.7 if tag == "fly" else 1.0)
            phase = c * 17.0 + L() * 1.5 + rnd(-0.25, 0.25) + li * 0.7
            path = drape(field, root, d0, length, segs, offset + rnd(0, 0.007), pull,
                         wave=wave, freq=1.05 + 0.35 * L(), phase=phase)
            # gather the cards of a lock toward its first one near the ends
            if k % per_lock == 0:
                leader = path
            else:
                t = smoothstep(0.25, 1.0, np.linspace(0, 1, segs + 1))[:, None] * (0.62 if tag != "near" else 0.5)
                path = path * (1 - t) + (leader + (path[0] - leader[0]) * 0.25) * t
            u = np.linspace(0, 1, segs + 1)
            grad = field.gradient(path, 0.03)
            top = 1.0 - smoothstep(0.08, 0.55, u)
            grad[:, 2] += 0.24 + 1.5 * top
            grad[:, 0] += side * 0.40 * (1.0 - top)
            out = grad / np.maximum(np.linalg.norm(grad, axis=1, keepdims=True), 1e-9)
            s, o = frames_along(path, out)
            w0 = width * rnd(0.8, 1.2)
            w = w0 * (0.55 + 0.45 * np.sin(math.pi * np.minimum(u * 0.9 + 0.14, 1.0))) * (1 - 0.66 * u ** 2.6)
            tone = L()
            golden = 0.0
            pick = L()
            if tag in ("locks", "near") and pick < 0.20:
                golden = 0.54
            elif tag in ("locks", "near", "fly") and pick < 0.42:
                golden = 0.28
            col = lock_colour(u, tone * 0.5 + 0.38, golden, root_gold=0.08, smoke=0.0)
            # silver gathering toward the ends and underneath, so the mane parts from the neck
            if tag == "under":
                col = lerp(col, HAIR_SILVER, 0.45 + 0.40 * u)
            elif golden == 0.0:
                col = lerp(col, HAIR_SILVER, smoothstep(0.30, 1.0, u) * (0.30 + 0.45 * smoothstep(0.35, 0.75, np.full(len(u), tone))))
            if tag == "under":
                ao = 0.78 + 0.18 * u
            else:
                ao = 0.78 + 0.22 * smoothstep(0.0, 0.55, u)
            weights = []
            f = c * 6.0
            k0 = min(int(f), 5)
            frac = f - k0
            root_w = neck_weights(crest(c) + v3(0, 0, -0.02))
            for ui in u:
                sa = float(smoothstep(0.04, 0.34, ui))
                sb = float(smoothstep(0.40, 0.80, ui))
                if tag == "near":
                    sa *= 0.40
                    sb *= 0.25
                ws = {bone: value * (1 - sa) for bone, value in root_w.items()}
                for chain, share in ((k0, 1 - frac), (k0 + 1, frac)):
                    ws[f"mane.{chain + 1}.a"] = sa * (1 - sb) * share
                    ws[f"mane.{chain + 1}.b"] = sa * sb * share
                weights.append(ws)
            cards.add(path, s, o, w, col, tile_of(cls, k * 7 + li), ao, weights)

    count, segs = MANE_CREST
    rnd = Rnd(350)
    for k in range(count):
        L = Rnd(1500 + k)
        c = np.clip((k + 0.5) / count * 0.90 + rnd(-0.045, 0.045), 0.02, 0.93)
        x = rnd(-0.006, 0.016)
        root = crest(c) + v3(x, 0, -0.010)
        d0 = v3(-0.78 + rnd(-0.08, 0.10), 0.58 + rnd(-0.08, 0.08), 0.08 + rnd(-0.07, 0.08))
        path = drape(field, root, d0, 0.27 + 0.16 * L(), segs, 0.013 + rnd(0, 0.006), v3(-2.2, 1.1, -8.6),
                     wave=0.002 + 0.003 * L(), freq=0.8 + 0.3 * L(), phase=c * 17.0 + L())
        u = np.linspace(0, 1, segs + 1)
        grad = field.gradient(path, 0.03)
        grad[:, 2] += 1.7
        out = grad / np.maximum(np.linalg.norm(grad, axis=1, keepdims=True), 1e-9)
        s, o = frames_along(path, out)
        w = 0.078 * rnd(0.85, 1.2) * (0.5 + 0.5 * np.sin(math.pi * np.minimum(u * 0.88 + 0.12, 1.0))) * (1 - 0.7 * u ** 2.4)
        col = lock_colour(u, rnd(0.55, 0.9), 0.0, root_gold=0.0)
        col = lerp(col, HAIR_SILVER, smoothstep(0.45, 1.0, u) * 0.4)
        weights = []
        f = c * 6.0
        k0 = min(int(f), 5)
        frac = f - k0
        root_w = neck_weights(crest(c) + v3(0, 0, -0.02))
        for ui in u:
            sa = float(smoothstep(0.10, 0.60, ui)) * 0.6
            ws = {bone: value * (1 - sa) for bone, value in root_w.items()}
            ws[f"mane.{k0 + 1}.a"] = sa * (1 - frac)
            ws[f"mane.{k0 + 2}.a"] = sa * frac
            weights.append(ws)
        cards.add(path, s, o, w, col, tile_of(WISP if k % 4 == 1 else FULL, k * 7 + 5), 0.90 + 0.10 * u, weights, fold=0.12)


def forelock(field, cards):
    count, segs = FORELOCK
    rnd = Rnd(77)
    for k in range(count):
        lock = k // 3
        L = Rnd(1200 + lock)
        a = (k + 0.5) / count * 2 - 1                              # across the poll
        x = a * 0.050 + rnd(-0.010, 0.010)
        root = A.H(rnd(-0.018, 0.052), 0.024 + rnd(0, 0.014), x)
        drift = (a * 0.36 + (L() - 0.5) * 0.7)
        d0 = unit(A.U * 0.55 + A.N * (0.65 + rnd(-0.2, 0.2)) + v3(drift * 0.5, 0, 0.15))
        pull = A.U * 5.0 + v3(drift * 2.6, -0.5, -4.6)
        length = (0.25 + 0.14 * L() + rnd(-0.03, 0.04)) * (1.0 - 0.28 * a * a)
        path = drape(field, root, d0, length, segs, 0.007 + rnd(0, 0.014), pull,
                     wave=0.006 + 0.008 * L(), freq=1.0 + L(), phase=L() * 6.283)
        u = np.linspace(0, 1, segs + 1)
        grad = field.gradient(path, 0.03) + A.N * 0.5
        out = grad / np.maximum(np.linalg.norm(grad, axis=1, keepdims=True), 1e-9)
        s, o = frames_along(path, out)
        w = 0.031 * rnd(0.8, 1.25) * (0.6 + 0.4 * np.sin(math.pi * np.minimum(u * 0.9 + 0.12, 1))) * (1 - 0.7 * u ** 3)
        col = lock_colour(u, L(), 0.18 if L() < 0.40 else 0.0, root_gold=0.16)
        ao = 0.66 + 0.34 * smoothstep(0.0, 0.5, u)
        weights = []
        for ui in u:
            sa = float(smoothstep(0.06, 0.38, ui))
            sb = float(smoothstep(0.46, 0.82, ui))
            weights.append({"head": 1 - sa, "forelock.1": sa * (1 - sb), "forelock.2": sa * sb})
        cards.add(path, s, o, w, col, tile_of(WISP if k % 4 == 0 else FULL, k * 5 + 2), ao, weights)


# ------------------------------------------------------------------------------- tail

_TZ = [0.05, 0.20, 0.36, 0.52, 0.70, 0.90, 1.08, 1.22, 1.33, 1.42, 1.54]
_TY = [0.968, 1.062, 1.130, 1.165, 1.176, 1.170, 1.148, 1.100, 1.048, 0.955, 0.820]
_TR = [0.016, 0.044, 0.080, 0.114, 0.134, 0.132, 0.114, 0.090, 0.068, 0.050, 0.038]


def tail_axis(z):
    return v3(0, np.interp(z, _TZ, _TY), z)


def dock_point(t):
    pts = [p for p, _ in A.TAIL_DOCK]
    rad = [r for _, r in A.TAIL_DOCK]
    f = np.clip(t, 0, 1) * (len(pts) - 1)
    i = min(int(f), len(pts) - 2)
    u = f - i
    return pts[i] + (pts[i + 1] - pts[i]) * u, rad[i] + (rad[i + 1] - rad[i]) * u, unit(pts[i + 1] - pts[i])


def along_chain(z, rest, prefix, first):
    """Blend down a hanging chain by height."""
    joints = [p[2] for p in rest]
    n = len(rest) - 1
    mids = [(joints[i] + joints[i + 1]) / 2 for i in range(n)]
    if z >= mids[0]:
        return {f"{prefix}{first}": 1.0}
    if z <= mids[-1]:
        return {f"{prefix}{first + n - 1}": 1.0}
    for i in range(n - 1):
        if mids[i] >= z >= mids[i + 1]:
            t = float(smoothstep(0, 1, (mids[i] - z) / (mids[i] - mids[i + 1])))
            return {f"{prefix}{first + i}": 1 - t, f"{prefix}{first + i + 1}": t}


def tail_weights(p, u, t_root):
    dock_w = 1 - float(smoothstep(0.04, 0.56, u))
    dock = float(smoothstep(0.36, 0.52, t_root))
    out = {"tail.1": dock_w * (1 - dock), "tail.2": dock_w * dock}
    free = 1 - dock_w
    side = float(smoothstep(0.016, 0.076, abs(p[0])) * smoothstep(1.36, 1.14, p[2]))
    for bone, value in along_chain(p[2], TAIL_REST, "tail.", 3).items():
        out[bone] = out.get(bone, 0) + value * free * (1 - side)
    tag = "L" if p[0] > 0 else "R"
    for bone, value in along_chain(p[2], TAIL_SIDE, f"tail.{tag}", 1).items():
        out[bone] = out.get(bone, 0) + value * free * side
    return out


def tail(field, cards):
    layers = [
        (TAIL_CORE, 0.05, 0.55, 0.086, DENSE, (0.40, 0.64), "core"),
        (TAIL_LOCKS, 0.42, 0.98, 0.062, FULL, (0.24, 0.64), "locks"),
        (TAIL_FLY, 0.86, 1.18, 0.044, WISP, (0.26, 0.74), "fly"),
        (STREAMERS, 0.45, 1.00, 0.038, FULL, (0.06, 0.18), "streamer"),
    ]
    for li, ((count, segs), r0, r1, width, cls, (zlo, zhi), tag) in enumerate(layers):
        rnd = Rnd(500 + li)
        per_lock = {"core": 2, "locks": 4, "fly": 2, "streamer": 1}[tag]
        locks = max(1, count // per_lock)
        leader = None
        for k in range(count):
            lock = k // per_lock
            L = Rnd(2000 + li * 97 + lock)
            # spread the locks evenly round the back and sides of the dock
            slot = (lock * 0.618034 + li * 0.27) % 1.0
            beta = (slot * 2 - 1) * math.radians(158) + rnd(-0.13, 0.13)      # 0 is straight back
            t_root = np.clip((lock + 0.5) / locks * 0.96 + rnd(-0.08, 0.08), 0.02, 1.0)
            t_root = float(t_root) if tag != "streamer" else float(rnd(0.15, 0.7))
            rho = r0 + (r1 - r0) * L() + rnd(-0.06, 0.06)
            c, rad, d = dock_point(t_root)
            across = v3(1, 0, 0)
            top = unit(np.cross(d, across))
            if top[2] < 0:
                top = -top
            around = float(np.clip(beta * 0.72, -2.0, 2.0))
            radial = top * math.cos(around) + across * math.sin(around)
            root = c + radial * rad * 0.62
            z0 = root[2]
            zend = float(np.clip(zlo + (zhi - zlo) * L() ** 1.3 + rnd(-0.04, 0.04), 0.04, 0.9))
            if tag == "core":
                zend = max(zend, 0.38)
            phase = L() * 6.283 + rnd(-0.3, 0.3)
            freq = (0.95 + 0.65 * L()) * (0.55 if tag == "streamer" else 1.0)
            # the long streamers swing slowly and barely wave, or from behind they read as wire
            amp = (0.022 + 0.028 * L()) * (1.1 if tag == "fly" else 0.35 if tag == "streamer" else 1.0)
            sweep = (0.05 + 0.10 * L()) if tag == "streamer" else 0.03 * L()
            path = []
            for i in range(segs + 1):
                u = i / segs
                z = z0 + (zend - z0) * u ** 1.05
                axis = tail_axis(z)
                R = np.interp(z, _TZ, _TR) * rho
                goal = axis + v3(math.sin(beta) * R * 1.08, math.cos(beta) * R * 0.80, 0)
                start = root + (radial * 0.55 + d * 0.9) * u * 0.42 + v3(0, 0, -0.30 * u * u)
                w = float(smoothstep(0.0, 0.46, u))
                p = start * (1 - w) + goal * w
                a = u * freq * 2 * math.pi + phase
                grow = float(smoothstep(0.1, 0.7, u))
                p = p + v3(math.sin(a) * amp, math.cos(a * 0.9) * amp * 0.8 + sweep * u ** 2.2, 0) * grow
                if i:
                    for _ in range(3):
                        dist = field.sample(p[None])[0]
                        need = 0.012 + 0.015 * (tag != "core")
                        if dist >= need or p[1] > 1.105:
                            break
                        p = p + field.gradient(p[None], 0.012)[0] * (need - dist)
                p[2] = max(p[2], 0.02)
                path.append(p)
            path = np.array(path)
            for _ in range(2):
                path[1:-1] = 0.5 * path[1:-1] + 0.25 * (path[:-2] + path[2:])
            u = np.linspace(0, 1, segs + 1)
            if k % per_lock == 0:
                leader = path
            else:
                t = smoothstep(0.30, 1.0, u)[:, None] * 0.58
                path = path * (1 - t) + (leader + (path[0] - leader[0]) * 0.2) * t
            axis = np.stack([tail_axis(z) for z in path[:, 2]])
            outv = path - axis
            outv[:, 2] = 0.0
            outv /= np.maximum(np.linalg.norm(outv, axis=1, keepdims=True), 1e-9)
            blend = smoothstep(0.3, 0.0, u)[:, None]
            outv = outv * (1 - blend) + radial * blend
            outv[:, 2] += 0.28
            outv /= np.maximum(np.linalg.norm(outv, axis=1, keepdims=True), 1e-9)
            s, o = frames_along(path, outv)
            w = width * rnd(0.82, 1.2) * (0.42 + 0.58 * np.sin(math.pi * np.minimum(u * 0.86 + 0.10, 1.0)) ** 0.8) \
                * (1 - 0.5 * u ** 4) * (0.16 + 0.84 * smoothstep(0.0, 0.26, u))
            tone = L()
            pick = L()
            golden = 0.0
            if tag == "locks" and pick < 0.19:
                golden = 0.62
            elif tag == "locks" and pick < 0.38:
                golden = 0.30
            elif tag == "fly" and pick < 0.25:
                golden = 0.42
            if tag == "core":
                golden = 0.22
            col = lock_colour(u, tone * 0.5 + 0.45 if tag != "streamer" else 0.72, golden, root_gold=0.22,
                              smoke=0.0)
            # The tail darkens from a silver root to the slate of the bird's wingtips, so it
            # stands apart from the pale quarters; the streamers stay white, as the bird's are.
            if tag == "core":
                col = lerp(col, HAIR_PEWTER, 0.50 + 0.45 * smoothstep(0.0, 0.7, u))
            elif tag != "streamer":
                dark = smoothstep(0.30, 0.78, np.full(len(u), tone))
                col = lerp(col, TAIL_SILVER, smoothstep(0.0, 0.26, u) * 0.95)
                col = lerp(col, HAIR_PEWTER, smoothstep(0.30, 1.0, u) * (0.22 + 0.62 * dark) * (0.55 if golden > 0.4 else 1.0))
            col = lerp(col, coat.IVORY * 0.9, smoothstep(0.13, 0.0, u))
            if tag == "core":
                ao = 0.62 + 0.22 * u
            else:
                ao = 0.56 + 0.44 * smoothstep(0.0, 0.62, u) * (0.72 + 0.28 * min(1.0, rho))
            weights = [tail_weights(path[i], u[i], t_root) for i in range(segs + 1)]
            cards.add(path, s, o, w, col, tile_of(cls, k * 11 + li), ao, weights, fold=0.28)


def dock_skirt(field, cards):
    count, segs = DOCK_SKIRT
    rnd = Rnd(640)
    for k in range(count):
        side = 1 if k % 2 == 0 else -1
        t = float(np.clip((k // 2 + 0.5) / (count // 2) * 0.82 + 0.10 + rnd(-0.04, 0.04), 0.05, 0.98))
        c, rad, d = dock_point(t)
        top = unit(np.cross(d, v3(1, 0, 0)))
        if top[2] < 0:
            top = -top
        around = math.radians(rnd(62, 150)) * side
        radial = top * math.cos(around) + v3(1, 0, 0) * math.sin(around)
        root = c + radial * rad * 0.70
        d0 = unit(radial * 0.35 + d * 0.9 + v3(0, 0.25, -0.2))
        path = drape(field, root, d0, rnd(0.34, 0.60), segs, 0.010, v3(side * 0.25, 0.4, -7.5),
                     wave=rnd(0.008, 0.022), freq=rnd(0.8, 1.5), phase=rnd(0, 6.28))
        u = np.linspace(0, 1, segs + 1)
        outv = np.tile(radial, (segs + 1, 1)) + v3(0, 0.55, 0.15)
        outv /= np.linalg.norm(outv, axis=1, keepdims=True)
        s, o = frames_along(path, outv)
        w = 0.044 * rnd(0.8, 1.2) * (0.45 + 0.55 * np.sin(math.pi * np.minimum(u * 0.85 + 0.1, 1))) * (1 - 0.6 * u ** 3)
        col = lock_colour(u, rnd(0.35, 0.8), 0.18 if k % 5 == 0 else 0.0, root_gold=0.25)
        col = lerp(col, TAIL_SILVER, smoothstep(0.05, 0.45, u) * 0.9)
        col = lerp(col, HAIR_PEWTER, smoothstep(0.45, 1.0, u) * 0.6)
        weights = [tail_weights(path[i], u[i], t) for i in range(segs + 1)]
        cards.add(path, s, o, w, col, tile_of(FULL, k * 3 + 1), 0.58 + 0.32 * u, weights)


def tail_head(field, cards):
    """The tail grows out of the croup: long fine hair rooted flush on the rump and along the top
    of the dock, in the coat's own colour, running down over the joint into the long locks."""
    count, segs = TAIL_HEAD
    rnd = Rnd(660)
    for k in range(count):
        f = (k * 0.618034) % 1.0
        around = math.radians((f * 2 - 1) * 74 + rnd(-6, 6))          # 0 is the top line
        t = float(np.clip(rnd(-0.34, 0.40), -0.34, 1))
        if t >= 0:
            c, rad, d = dock_point(t)
        else:                                                         # forward of the dock, on the rump
            c, rad, d = dock_point(0.0)
            c = c + v3(0, t * 0.34, -t * 0.02 * 0.34)
            d = unit(v3(0, 1.0, -0.06))
        top = unit(np.cross(d, v3(1, 0, 0)))
        if top[2] < 0:
            top = -top
        radial = top * math.cos(around) + v3(1, 0, 0) * math.sin(around)
        probe = c + radial * np.linspace(0.0, 0.34, 300)[:, None]
        outside = np.nonzero(field.sample(probe) > 0)[0]
        root = probe[outside[0]] - radial * 0.004 if len(outside) else c + radial * rad
        d0 = unit(d * 1.0 + radial * 0.05 + v3(math.sin(around) * 0.18, 0.2, 0))
        length = rnd(0.44, 0.70) + max(0.0, -t) * 0.35
        path = drape(field, root, d0, length, segs, 0.006 + rnd(0, 0.016),
                     v3(math.sin(around) * 0.35, 0.55, -4.4), wave=rnd(0.004, 0.013), freq=rnd(0.7, 1.2), phase=rnd(0, 6.28))
        u = np.linspace(0, 1, segs + 1)
        outv = field.gradient(path, 0.04) * (1 - u[:, None]) + (np.tile(radial, (segs + 1, 1)) + v3(0, 0.7, 0.1)) * u[:, None]
        outv /= np.maximum(np.linalg.norm(outv, axis=1, keepdims=True), 1e-9)
        s, o = frames_along(path, outv)
        w = 0.040 * rnd(0.8, 1.2) * (0.10 + 0.90 * np.sin(math.pi * np.minimum(u * 0.78 + 0.03, 1))) * (1 - 0.55 * u ** 3)
        col = lock_colour(u, rnd(0.55, 0.68), 0.0, root_gold=0.0)
        col = lerp(col, coat.IVORY * 1.02, smoothstep(0.50, 0.0, u))
        col = lerp(col, TAIL_SILVER, smoothstep(0.08, 0.80, u) * 0.94)
        weights = [tail_weights(path[i], float(smoothstep(0.30, 1.0, u[i])) * 0.62, max(t, 0.0)) for i in range(segs + 1)]
        if t < 0:
            weights = [{**{b: v * float(smoothstep(0.0, 0.4, u[i])) for b, v in w_.items()},
                        "pelvis": 1 - float(smoothstep(0.0, 0.4, u[i]))} for i, w_ in enumerate(weights)]
        cards.add(path, s, o, w, col, tile_of(WISP, k * 5 + 3), 0.90 + 0.10 * u, weights, fold=0.10)


# ------------------------------------------------------------------------------- small hair

def feathers(field, cards):
    """Short hair rolling over each coronet from the pastern above it, longer behind, so no hoof
    ends in a clean metal cap."""
    count, segs = FEATHER
    for li, tag in enumerate(("LF", "RF", "LH", "RH")):
        side = 1 if tag[0] == "L" else -1
        leg = A.FORE if tag[1] == "F" else A.HIND
        cor = leg["coronet"] * v3(side, 1, 1)
        axis = unit(leg["fetlock"] * v3(side, 1, 1) - cor)           # up the pastern
        front = unit(np.cross(axis, v3(1, 0, 0)))
        if front[1] > 0:
            front = -front
        rnd = Rnd(700 + li)
        for k in range(count):
            phi = 2 * math.pi * (k + rnd(-0.3, 0.3)) / count          # 0 at the toe
            radial = front * math.cos(phi) + v3(1, 0, 0) * math.sin(phi)
            c = cor + axis * rnd(0.014, 0.030)
            probe = c + radial * np.linspace(0.0, 0.095, 240)[:, None]
            outside = np.nonzero(field.sample(probe) > 0)[0]
            at = probe[outside[0]] if len(outside) else c + radial * 0.04
            behind = max(0.0, -math.cos(phi))
            length = rnd(0.030, 0.044) * (1.0 + 0.55 * behind)
            way = unit(radial * 0.42 - axis * 0.90 + v3(0, 0, -0.1))
            t = np.linspace(0, 1, segs + 1)
            path = at - radial * 0.002 + way * (t * length)[:, None] + radial * (np.sin(math.pi * t) * 0.005)[:, None]
            out = np.tile(radial, (segs + 1, 1))
            s, o = frames_along(path, out)
            w = np.linspace(0.017, 0.011, segs + 1)
            col = lerp(np.tile(coat.LEG_SMOKE * 0.95, (segs + 1, 1)), coat.HORN * 1.15, np.full(segs + 1, rnd(0.0, 0.75)))
            weights = [{f"pastern.{tag}": 1.0 - 0.55 * float(u), f"hoof.{tag}": 0.55 * float(u)} for u in t]
            cards.add(path, s, o, w, col, tile_of(FULL, k * 5 + li), 0.52 + 0.22 * t, weights, fold=0.18)


def lashes(cards, frames):
    count, segs = LASHES
    for side, sfx in ((1, "L"), (-1, "R")):
        c, look, along, up, path = frames[side]
        rnd = Rnd(40 + (side > 0))
        for k in range(count):
            t = 0.12 + 0.70 * k / (count - 1)
            f = t * (len(path) - 1)
            i = min(int(f), len(path) - 2)
            root = path[i] + (path[i + 1] - path[i]) * (f - i) + look * 0.0045 - up * 0.0012
            away = unit(look * 0.75 - up * 0.15 + along * (t - 0.5) * 0.6 + v3(0, 0, 0))
            length = 0.021 + 0.011 * math.sin(math.pi * t) + rnd(-0.003, 0.003)
            pts = [root]
            d = away
            for j in range(segs):
                d = unit(d + v3(0, 0, -0.55))
                pts.append(pts[-1] + d * length / segs)
            pts = np.array(pts)
            out = np.tile(unit(look + up * 0.5), (len(pts), 1))
            s, o = frames_along(pts, out)
            w = np.linspace(0.0085, 0.0045, segs + 1)
            col = np.tile(coat.SKIN * 0.55, (segs + 1, 1))
            cards.add(pts, s, o, w, col, tile_of(LASH, k * 3), np.full(segs + 1, 0.8), [{"head": 1.0}] * (segs + 1),
                      fold=0.05)


def build(Part, field, V, N, W, names, frames):
    """Returns the hair parts. W: skin weights (verts, bones) so roots ride with the skin."""
    top = np.nonzero((np.abs(V[:, 0]) < 0.07) & (V[:, 1] < -0.3) & (V[:, 2] > 1.45) & (N[:, 2] > 0.2))[0]
    axial = [i for i, n in enumerate(names) if n.startswith(("neck", "chest", "head"))]

    def neck_weights(p):
        d = np.linalg.norm(V[top] - p, axis=1)
        near = top[np.argsort(d, kind="stable")[:6]]
        w = W[near][:, axial].mean(0)
        order = np.argsort(-w, kind="stable")[:2]
        total = w[order].sum()
        return {names[axial[i]]: float(w[i] / total) for i in order}

    out = []
    c = Cards()
    mane(field, c, neck_weights)
    forelock(field, c)
    out.append(c.part(Part, "mane"))
    c = Cards()
    tail(field, c)
    dock_skirt(field, c)
    tail_head(field, c)
    out.append(c.part(Part, "tail"))
    c = Cards()
    lashes(c, frames)
    out.append(c.part(Part, "lashes"))
    c = Cards()
    feathers(field, c)
    out.append(c.part(Part, "feathers"))
    return out
