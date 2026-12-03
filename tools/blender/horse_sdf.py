"""Signed-distance building blocks for the horse: lofted cross-sections along authored
silhouettes, a few solid primitives, surface nets, smoothing and hashed noise.

Everything is deterministic: noise comes from integer hashes, nothing holds RNG state.
"""
import numpy as np


def v3(*a):
    return np.array(a, float)


def unit(v):
    v = np.asarray(v, float)
    return v / np.linalg.norm(v)


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    t = np.asarray(t)
    if np.ndim(a) == 1 and t.ndim == 1:
        t = t[:, None]
    return a + (b - a) * t


def smin(a, b, k):
    if k <= 0:
        return np.minimum(a, b)
    h = np.maximum(k - np.abs(a - b), 0.0) / k
    return np.minimum(a, b) - h * h * k * 0.25


def smax(a, b, k):
    return -smin(-a, -b, k)


def mirror(p):
    return np.array([-p[0], p[1], p[2]])


def frame(long_axis, side=(1.0, 0.0, 0.0)):
    """Rows: the long axis, the lateral axis made perpendicular to it, and the third."""
    a = unit(long_axis)
    side = np.asarray(side, float)
    s = unit(side - (side @ a) * a)
    return np.array([a, s, np.cross(a, s)])


def cubic(q, knots, vals):
    """Hermite interpolation with Catmull-Rom tangents over uneven knots (clamped ends)."""
    knots, vals = np.asarray(knots, float), np.asarray(vals, float)
    m = np.zeros_like(vals)
    m[1:-1] = (vals[2:] - vals[:-2]) / (knots[2:] - knots[:-2])[(...,) + (None,) * (vals.ndim - 1)]
    m[0] = (vals[1] - vals[0]) / (knots[1] - knots[0])
    m[-1] = (vals[-1] - vals[-2]) / (knots[-1] - knots[-2])
    q = np.clip(q, knots[0], knots[-1])
    i = np.clip(np.searchsorted(knots, q) - 1, 0, len(knots) - 2)
    h = knots[i + 1] - knots[i]
    t = (q - knots[i]) / h
    t2, t3 = t * t, t * t * t
    ex = (...,) + (None,) * (vals.ndim - 1)
    return ((2 * t3 - 3 * t2 + 1)[ex] * vals[i] + ((t3 - 2 * t2 + t) * h)[ex] * m[i]
            + (-2 * t3 + 3 * t2)[ex] * vals[i + 1] + ((t3 - t2) * h)[ex] * m[i + 1])


# ----------------------------------------------------------------------------------- the grid

class Field:
    """Signed distances on a grid symmetric about x = 0, built one primitive at a time."""

    def __init__(self, h, lo, hi):
        self.h = h
        n = np.ceil((np.array(hi) - np.array(lo)) / h).astype(int) + 1
        nx = int(n[0]) | 1
        self.x = ((np.arange(nx) - (nx - 1) / 2) * h).astype(np.float32)
        self.y = (lo[1] + np.arange(n[1]) * h).astype(np.float32)
        self.z = (lo[2] + np.arange(n[2]) * h).astype(np.float32)
        self.f = np.full((nx, n[1], n[2]), 1.0, np.float32)

    def slices(self, lo, hi):
        out = []
        for axis, a, b in zip((self.x, self.y, self.z), lo, hi):
            i0 = int(np.searchsorted(axis, a))
            i1 = int(np.searchsorted(axis, b))
            out.append(slice(max(i0 - 1, 0), min(i1 + 1, len(axis))))
        return tuple(out)

    def apply(self, prim, k, mode="union"):
        lo, hi = prim.box()
        m = k + 0.02
        s = self.slices(lo - m, hi + m)
        if any(a.start >= a.stop for a in s):
            return
        d = prim.sdf(self.x[s[0]], self.y[s[1]], self.z[s[2]]).astype(np.float32)
        a = self.f[s]
        if mode == "union":
            self.f[s] = smin(a, d, k)
        elif mode == "subtract":
            self.f[s] = smax(a, -d, k)
        else:
            self.f[s] = smax(a, d, k)

    def sample(self, p):
        """Trilinear distance at points (n, 3); far outside the grid reads as 1 m."""
        p = np.asarray(p, float)
        g = np.stack([(p[:, 0] - self.x[0]) / self.h, (p[:, 1] - self.y[0]) / self.h,
                      (p[:, 2] - self.z[0]) / self.h], 1)
        n = np.array(self.f.shape)
        out = np.any((g < 0) | (g > n - 1.001), axis=1)
        g = np.clip(g, 0, n - 1.001)
        i = g.astype(int)
        t = g - i
        v = 0.0
        for dx in (0, 1):
            for dy in (0, 1):
                for dz in (0, 1):
                    w = ((t[:, 0] if dx else 1 - t[:, 0]) * (t[:, 1] if dy else 1 - t[:, 1])
                         * (t[:, 2] if dz else 1 - t[:, 2]))
                    v = v + w * self.f[i[:, 0] + dx, i[:, 1] + dy, i[:, 2] + dz]
        return np.where(out, np.maximum(v, 0.05), v)

    def gradient(self, p, e=None):
        e = e or self.h
        g = np.stack([self.sample(p + d) - self.sample(p - d) for d in np.eye(3) * e], 1)
        n = np.linalg.norm(g, axis=1, keepdims=True)
        return g / np.maximum(n, 1e-9)


# ----------------------------------------------------------------------------------- primitives

def _grid(x, y, z):
    return x[:, None, None], y[None, :, None], z[None, None, :]


class Ellipsoid:
    """Centre c, local axes (rows of R, in world), radii r along them."""

    def __init__(self, c, r, R=None):
        self.c = np.asarray(c, float)
        self.r = np.asarray(r, float)
        self.R = np.eye(3) if R is None else np.asarray(R, float)

    def box(self):
        ext = np.abs(self.R.T) @ self.r
        return self.c - ext, self.c + ext

    def sdf(self, x, y, z):
        x, y, z = _grid(x, y, z)
        dx, dy, dz = x - self.c[0], y - self.c[1], z - self.c[2]
        R, r = self.R, self.r
        lx = (R[0, 0] * dx + R[0, 1] * dy + R[0, 2] * dz) / r[0]
        ly = (R[1, 0] * dx + R[1, 1] * dy + R[1, 2] * dz) / r[1]
        lz = (R[2, 0] * dx + R[2, 1] * dy + R[2, 2] * dz) / r[2]
        k0 = np.sqrt(lx * lx + ly * ly + lz * lz)
        k1 = np.sqrt((lx / r[0]) ** 2 + (ly / r[1]) ** 2 + (lz / r[2]) ** 2)
        return np.where(k1 > 1e-6, k0 * (k0 - 1.0) / np.maximum(k1, 1e-6), -r.min())


class RoundCone:
    """Round cone between spheres (a, ra) and (b, rb)."""

    def __init__(self, a, b, ra, rb):
        self.a, self.b = np.asarray(a, float), np.asarray(b, float)
        self.ra, self.rb = ra, rb

    def box(self):
        r = max(self.ra, self.rb)
        return np.minimum(self.a, self.b) - r, np.maximum(self.a, self.b) + r

    def sdf(self, x, y, z):
        x, y, z = _grid(x, y, z)
        a, b, r1, r2 = self.a, self.b, self.ra, self.rb
        ba = b - a
        l2 = ba @ ba
        rr = r1 - r2
        a2 = l2 - rr * rr
        il2 = 1.0 / l2
        px, py, pz = x - a[0], y - a[1], z - a[2]
        yy = px * ba[0] + py * ba[1] + pz * ba[2]
        zz = yy - l2
        qx, qy, qz = px * l2 - ba[0] * yy, py * l2 - ba[1] * yy, pz * l2 - ba[2] * yy
        x2 = qx * qx + qy * qy + qz * qz
        y2 = yy * yy * l2
        z2 = zz * zz * l2
        k = np.sign(rr) * rr * rr * x2
        d3 = (np.sqrt(np.maximum(x2 * a2 * il2, 0)) + yy * rr) * il2 - r1
        d1 = np.sqrt(x2 + z2) * il2 - r2
        d2 = np.sqrt(x2 + y2) * il2 - r1
        return np.where(np.sign(zz) * a2 * z2 > k, d1, np.where(np.sign(yy) * a2 * y2 < k, d2, d3))


class Loft:
    """Cross-sections swept along a silhouette authored in side view.

    Each station is (ay, az, by, bz, w, um, na, nb, cx): A and B are the two silhouette points
    of the section (the section's plane holds the line AB and the x axis), w its half width, um
    how far from A toward B the widest point sits, na and nb the superellipse exponents of the
    A and B halves (2 is an ellipse, below 2 draws a ridge, above 2 a flat side), cx its
    centre line. The side silhouette is exactly the A and B points.
    """

    def __init__(self, stations, side=1, per=10):
        s = np.array(stations, float)
        mid = (s[:, 0:2] + s[:, 2:4]) / 2
        knots = np.concatenate([[0], np.cumsum(np.maximum(np.linalg.norm(np.diff(mid, axis=0), axis=1), 1e-3))])
        count = max((len(s) - 1) * per, int(knots[-1] / 0.008) + 2)
        q = np.linspace(0, knots[-1], count)
        t = cubic(q, knots, s)
        t[:, 4] = np.maximum(t[:, 4], 0.004)
        t[:, 5] = np.clip(t[:, 5], 0.08, 0.92)
        if side < 0:
            t[:, 8] = -t[:, 8]
        self.t = t
        d = t[:, 2:4] - t[:, 0:2]
        self.len = np.linalg.norm(d, axis=1)
        self.n = np.stack([d[:, 1], -d[:, 0]], 1) / self.len[:, None]
        m = (t[:, 0:2] + t[:, 2:4]) / 2
        self.first = np.sign(self.n[0] @ (m[min(count - 1, per * 2)] - t[0, 0:2])) or 1.0
        self.last = np.sign(self.n[-1] @ (m[max(0, count - 1 - per * 2)] - t[-1, 0:2])) or 1.0

    def box(self):
        t = self.t
        ys = np.concatenate([t[:, 0], t[:, 2]])
        zs = np.concatenate([t[:, 1], t[:, 3]])
        lo = np.array([(t[:, 8] - t[:, 4]).min(), ys.min(), zs.min()])
        hi = np.array([(t[:, 8] + t[:, 4]).max(), ys.max(), zs.max()])
        return lo, hi

    def _section(self, x, y, z, i, f):
        """Distance in the section plane at station i + f, for the (y, z) points given."""
        t = self.t
        j = np.minimum(i + 1, len(t) - 1)
        p = t[i] + (t[j] - t[i]) * f[:, None]
        ay, az, by, bz, w, um, na, nb, cx = p.T
        dy, dz = by - ay, bz - az
        L = np.sqrt(dy * dy + dz * dz)
        u = ((y - ay) * dy + (z - az) * dz) / (L * L)
        v = (u - um) * L
        low = v < 0
        hv = np.where(low, um, 1 - um) * L
        n = np.where(low, na, nb)
        lat = np.abs(x[:, None] - cx[None, :]) / w[None, :]
        ver = (np.abs(v) / hv)[None, :]
        r = (lat ** n[None, :] + ver ** n[None, :]) ** (1.0 / n[None, :])
        rs = np.maximum(r, 1e-6)
        gx = (lat / rs) ** (n[None, :] - 1) / w[None, :]
        gv = (ver / rs) ** (n[None, :] - 1) / hv[None, :]
        g = np.sqrt(gx * gx + gv * gv)
        d = (r - 1.0) / np.maximum(g, 1e-6)
        return np.maximum(d, -np.minimum(w, hv)[None, :])

    def sdf(self, x, y, z):
        x, y, z = x.astype(float), y.astype(float), z.astype(float)
        ny, nz = len(y), len(z)
        Y = np.repeat(y, nz)
        Z = np.tile(z, ny)
        out = np.full((len(x), ny * nz), 1.0)
        T = len(self.t)
        # signed distance of every (y, z) to every station line
        S = np.empty((T, ny * nz), np.float32)
        for k in range(T):
            S[k] = (Y - self.t[k, 0]) * self.n[k, 0] + (Z - self.t[k, 1]) * self.n[k, 1]
        change = (S[:-1] >= 0) != (S[1:] >= 0)
        for _ in range(2):
            has = change.any(0)
            idx = np.nonzero(has)[0]
            if not len(idx):
                break
            i = np.argmax(change[:, idx], axis=0)
            s0, s1 = S[i, idx], S[i + 1, idx]
            f = np.clip(s0 / np.where(s0 - s1 == 0, 1e-9, s0 - s1), 0, 1)
            d = self._section(x, Y[idx], Z[idx], i, f)
            out[:, idx] = np.minimum(out[:, idx], d)
            change[i, idx] = False
        # beyond either end: the end section, closed by its distance along the axis
        before = np.sign(S[0]) == -self.first
        after = np.sign(S[-1]) == -self.last
        for mask, k in ((before, 0), (after, T - 1)):
            idx = np.nonzero(mask)[0]
            if not len(idx):
                continue
            over = np.abs(S[k, idx]).astype(float)
            d = self._section(x, Y[idx], Z[idx], np.full(len(idx), k), np.zeros(len(idx)))
            d = np.where(d > 0, np.sqrt(d * d + over[None, :] ** 2), np.maximum(d, over[None, :]))
            out[:, idx] = np.minimum(out[:, idx], d)
        return out.reshape(len(x), ny, nz)


# ----------------------------------------------------------------------------------- meshing

def surface_nets(F):
    f = F.f
    inside = f < 0
    nx, ny, nz = f.shape
    h = F.h
    ex = inside[:-1] != inside[1:]
    ey = inside[:, :-1] != inside[:, 1:]
    ez = inside[:, :, :-1] != inside[:, :, 1:]

    def crossing(a, b, m):
        out = np.zeros(m.shape, np.float32)
        out[m] = np.clip(a[m] / (a[m] - b[m]), 0, 1)
        return out

    tx = crossing(f[:-1], f[1:], ex)
    ty = crossing(f[:, :-1], f[:, 1:], ey)
    tz = crossing(f[:, :, :-1], f[:, :, 1:], ez)
    cs = (nx - 1, ny - 1, nz - 1)
    sx = np.zeros(cs, np.float32)
    sy = np.zeros(cs, np.float32)
    sz = np.zeros(cs, np.float32)
    cnt = np.zeros(cs, np.float32)
    for a in (0, 1):
        for b in (0, 1):
            m = ex[:, a:a + ny - 1, b:b + nz - 1]
            sx += tx[:, a:a + ny - 1, b:b + nz - 1]
            sy += m * a
            sz += m * b
            cnt += m
            m = ey[a:a + nx - 1, :, b:b + nz - 1]
            sx += m * a
            sy += ty[a:a + nx - 1, :, b:b + nz - 1]
            sz += m * b
            cnt += m
            m = ez[a:a + nx - 1, b:b + ny - 1, :]
            sx += m * a
            sy += m * b
            sz += tz[a:a + nx - 1, b:b + ny - 1, :]
            cnt += m
    ids = np.full(cs, -1, np.int64)
    ii, jj, kk = np.nonzero(cnt > 0)
    ids[ii, jj, kk] = np.arange(len(ii))
    c = cnt[ii, jj, kk]
    verts = np.stack([F.x[ii] + sx[ii, jj, kk] / c * h, F.y[jj] + sy[ii, jj, kk] / c * h,
                      F.z[kk] + sz[ii, jj, kk] / c * h], 1).astype(np.float64)
    quads = []
    i, j, k = np.nonzero(ex[:, 1:ny - 1, 1:nz - 1])
    j, k = j + 1, k + 1
    q = np.stack([ids[i, j - 1, k - 1], ids[i, j, k - 1], ids[i, j, k], ids[i, j - 1, k]], 1)
    flip = ~inside[i, j, k]
    q[flip] = q[flip][:, ::-1]
    quads.append(q)
    i, j, k = np.nonzero(ey[1:nx - 1, :, 1:nz - 1])
    i, k = i + 1, k + 1
    q = np.stack([ids[i - 1, j, k - 1], ids[i - 1, j, k], ids[i, j, k], ids[i, j, k - 1]], 1)
    flip = ~inside[i, j, k]
    q[flip] = q[flip][:, ::-1]
    quads.append(q)
    i, j, k = np.nonzero(ez[1:nx - 1, 1:ny - 1, :])
    i, j = i + 1, j + 1
    q = np.stack([ids[i - 1, j - 1, k], ids[i, j - 1, k], ids[i, j, k], ids[i - 1, j, k]], 1)
    flip = ~inside[i, j, k]
    q[flip] = q[flip][:, ::-1]
    quads.append(q)
    return verts, np.concatenate(quads)


def edges_of(faces):
    n = faces.shape[1]
    e = np.concatenate([faces[:, [i, (i + 1) % n]] for i in range(n)])
    e = np.concatenate([e, e[:, ::-1]])
    key = e[:, 0] * (faces.max() + 1) + e[:, 1]
    _, first = np.unique(key, return_index=True)
    return e[first]


def neighbour_mean(v, edges, deg):
    if v.ndim == 1:
        return np.bincount(edges[:, 0], v[edges[:, 1]], len(v)) / deg
    return np.stack([np.bincount(edges[:, 0], v[edges[:, 1], c], len(v)) for c in range(v.shape[1])], 1) / deg[:, None]


def degrees(edges, n):
    return np.maximum(np.bincount(edges[:, 0], minlength=n), 1).astype(float)


def taubin(verts, edges, iterations):
    deg = degrees(edges, len(verts))
    v = verts.copy()
    for _ in range(iterations):
        for lam in (0.55, -0.575):
            v = v + lam * (neighbour_mean(v, edges, deg) - v)
    return v


def vertex_normals(verts, faces):
    """Area-weighted vertex normals for triangles or quads."""
    p = verts[faces]
    if faces.shape[1] == 4:
        fn = np.cross(p[:, 2] - p[:, 0], p[:, 3] - p[:, 1])
    else:
        fn = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])
    n = np.zeros_like(verts)
    for k in range(faces.shape[1]):
        for c in range(3):
            n[:, c] += np.bincount(faces[:, k], fn[:, c], len(verts))
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


# ----------------------------------------------------------------------------------- noise

def hash3(ix, iy, iz, seed):
    h = ((ix.astype(np.int64) * 73856093) ^ (iy.astype(np.int64) * 19349663)
         ^ (iz.astype(np.int64) * 83492791) ^ (seed * 2654435761))
    h = h & 0xFFFFFFFF
    h = (h ^ (h >> 13)) * 1274126177 & 0xFFFFFFFF
    h = h ^ (h >> 16)
    return (h & 0xFFFFFF) / float(0xFFFFFF)


def hash1(i, seed):
    i = np.asarray(i, np.int64)
    return hash3(i, i * 7 + 3, i * 13 + 11, seed + 101)


def worley(p, cell, seed):
    """F1 and F2 distances (in cells) to jittered feature points."""
    q = p / cell
    base = np.floor(q).astype(np.int64)
    best = np.full((len(p), 2), 9.0)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dz in (-1, 0, 1):
                c = base + np.array([dx, dy, dz])
                fp = c + np.stack([hash3(c[:, 0], c[:, 1], c[:, 2], seed + s) for s in range(3)], 1) * 0.75 + 0.125
                d = np.linalg.norm(q - fp, axis=1)
                lower = d < best[:, 0]
                best[:, 1] = np.where(lower, best[:, 0], np.minimum(best[:, 1], d))
                best[:, 0] = np.where(lower, d, best[:, 0])
    return best[:, 0], best[:, 1]


def value_noise(p, cell, seed):
    q = p / cell
    b = np.floor(q).astype(np.int64)
    f = q - b
    f = f * f * (3 - 2 * f)
    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = ((f[:, 0] if dx else 1 - f[:, 0]) * (f[:, 1] if dy else 1 - f[:, 1])
                     * (f[:, 2] if dz else 1 - f[:, 2]))
                out = out + w * hash3(b[:, 0] + dx, b[:, 1] + dy, b[:, 2] + dz, seed)
    return out


def srgb(r, g, b):
    c = np.array([r, g, b], float) / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
