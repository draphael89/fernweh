"""Isotropic remeshing with a sizing field, so the triangle budget goes where the eye does and
no flat mass is left as a few huge facets (which would starve the coat colours and the skinning).

Split long edges, collapse short ones, flip toward valence six, then relax along the surface and
put every vertex back on the distance field. Deterministic: fixed orders, no random numbers.
"""
import math

import numpy as np

import horse_sdf as sdf


class Mesh:
    def __init__(self, V, F, size):
        self.V = [tuple(p) for p in V.tolist()]
        self.size = size                                   # callable: points (n,3) -> lengths
        self.L = list(size(V))
        self.F = [list(f) for f in F.tolist()]
        self.vf = [set() for _ in self.V]
        for i, f in enumerate(self.F):
            for v in f:
                self.vf[v].add(i)

    def neighbours(self, v):
        out = set()
        for f in self.vf[v]:
            out.update(self.F[f])
        out.discard(v)
        return out

    def edges(self):
        seen = set()
        for f in self.F:
            if f is None:
                continue
            for i in range(3):
                a, b = f[i], f[(i + 1) % 3]
                seen.add((a, b) if a < b else (b, a))
        return sorted(seen)

    def ratio(self, a, b):
        return math.dist(self.V[a], self.V[b]) / (0.5 * (self.L[a] + self.L[b]))

    def new_face(self, f):
        i = len(self.F)
        self.F.append(f)
        for v in f:
            self.vf[v].add(i)

    def drop_face(self, i):
        for v in self.F[i]:
            self.vf[v].discard(i)
        self.F[i] = None

    def split_long(self, limit=1.36):
        todo = [(self.ratio(a, b), a, b) for a, b in self.edges()]
        todo = sorted([t for t in todo if t[0] > limit], reverse=True)
        mids = []
        for _, a, b in todo:
            shared = sorted(self.vf[a] & self.vf[b])
            if not shared or self.ratio(a, b) <= limit:
                continue
            m = len(self.V)
            self.V.append(tuple((p + q) / 2 for p, q in zip(self.V[a], self.V[b])))
            self.L.append((self.L[a] + self.L[b]) / 2)
            self.vf.append(set())
            for i in shared:
                f = self.F[i]
                k = next(k for k in range(3) if {f[k], f[(k + 1) % 3]} == {a, b})
                p, q, r = f[k], f[(k + 1) % 3], f[(k + 2) % 3]
                self.drop_face(i)
                self.new_face([p, m, r])
                self.new_face([m, q, r])
            mids.append(m)
        return len(mids)

    @staticmethod
    def normal(p, q, r):
        ax, ay, az = q[0] - p[0], q[1] - p[1], q[2] - p[2]
        bx, by, bz = r[0] - p[0], r[1] - p[1], r[2] - p[2]
        n = (ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx)
        l = math.sqrt(n[0] * n[0] + n[1] * n[1] + n[2] * n[2]) or 1e-18
        return (n[0] / l, n[1] / l, n[2] / l)

    def collapse_short(self, limit=0.80, longest=1.38):
        todo = sorted((self.ratio(a, b), a, b) for a, b in self.edges())
        done = 0
        for r, a, b in todo:
            if r >= limit:
                break
            if not self.vf[a] or not self.vf[b]:
                continue
            shared = self.vf[a] & self.vf[b]
            if len(shared) != 2 or self.ratio(a, b) >= limit:
                continue
            na, nb = self.neighbours(a), self.neighbours(b)
            if len(na & nb) != 2 or len(na) + len(nb) - 4 < 4:
                continue
            m = tuple((p + q) / 2 for p, q in zip(self.V[a], self.V[b]))
            lm = (self.L[a] + self.L[b]) / 2
            if any(math.dist(m, self.V[c]) > longest * 0.5 * (lm + self.L[c]) for c in (na | nb) - {a, b}):
                continue
            ok = True
            for i in (self.vf[a] | self.vf[b]) - shared:
                f = self.F[i]
                old = self.normal(*(self.V[v] for v in f))
                new = self.normal(*(m if v in (a, b) else self.V[v] for v in f))
                if old[0] * new[0] + old[1] * new[1] + old[2] * new[2] < 0.45:
                    ok = False
                    break
            if not ok:
                continue
            for i in sorted(shared):
                self.drop_face(i)
            for i in sorted(self.vf[b]):
                f = self.F[i]
                f[f.index(b)] = a
                self.vf[a].add(i)
            self.vf[b] = set()
            self.V[a] = m
            self.L[a] = lm
            done += 1
        return done

    def flip(self):
        done = 0
        for a, b in self.edges():
            shared = sorted(self.vf[a] & self.vf[b])
            if len(shared) != 2:
                continue
            f, g = self.F[shared[0]], self.F[shared[1]]
            k = next(k for k in range(3) if f[k] not in (a, b))
            c = f[k]
            p, q = f[(k + 1) % 3], f[(k + 2) % 3]       # the edge as the first face runs it
            d = next(v for v in g if v not in (a, b))
            if c == d or self.vf[c] & self.vf[d]:
                continue
            val = [len(self.neighbours(v)) for v in (p, q, c, d)]
            before = sum((v - 6) ** 2 for v in val)
            after = (val[0] - 7) ** 2 + (val[1] - 7) ** 2 + (val[2] - 5) ** 2 + (val[3] - 5) ** 2
            if after >= before:
                continue
            V = self.V
            n0 = self.normal(V[c], V[p], V[q])
            n1 = self.normal(V[d], V[q], V[p])
            m0 = self.normal(V[c], V[p], V[d])
            m1 = self.normal(V[d], V[q], V[c])
            avg = tuple(x + y for x, y in zip(n0, n1))
            l = math.sqrt(sum(x * x for x in avg)) or 1.0
            if min(sum(x * y for x, y in zip(m, avg)) / l for m in (m0, m1)) < 0.82:
                continue
            self.drop_face(shared[0])
            self.drop_face(shared[1])
            self.new_face([c, p, d])
            self.new_face([d, q, c])
            done += 1
        return done

    def hug(self, field):
        """Turn diagonals so edges run along ridges: pick the one whose middle lies on the skin."""
        edges = self.edges()
        quads = []
        for a, b in edges:
            shared = sorted(self.vf[a] & self.vf[b])
            if len(shared) != 2:
                continue
            f, g = self.F[shared[0]], self.F[shared[1]]
            c = next(v for v in f if v not in (a, b))
            d = next(v for v in g if v not in (a, b))
            quads.append((a, b, c, d))
        q = np.array(quads)
        V = np.array(self.V)
        now = np.abs(field.sample((V[q[:, 0]] + V[q[:, 1]]) / 2))
        other = np.abs(field.sample((V[q[:, 2]] + V[q[:, 3]]) / 2))
        gain = now - other
        order = np.argsort(-gain, kind="stable")
        done = 0
        for k in order:
            if gain[k] < 0.00035:
                break
            a, b, c, d = (int(v) for v in q[k])
            shared = sorted(self.vf[a] & self.vf[b])
            if len(shared) != 2 or self.vf[c] & self.vf[d]:
                continue
            f, g = self.F[shared[0]], self.F[shared[1]]
            if c not in f:
                c, d = d, c
            if c not in f or d not in g:
                continue
            i = f.index(c)
            p, r = f[(i + 1) % 3], f[(i + 2) % 3]
            if len(self.neighbours(p)) <= 4 or len(self.neighbours(r)) <= 4:
                continue
            P = self.V
            n0, n1 = self.normal(P[c], P[p], P[r]), self.normal(P[d], P[r], P[p])
            m0, m1 = self.normal(P[c], P[p], P[d]), self.normal(P[d], P[r], P[c])
            avg = tuple(x + y for x, y in zip(n0, n1))
            l = math.sqrt(sum(x * x for x in avg)) or 1.0
            if min(sum(x * y for x, y in zip(m, avg)) / l for m in (m0, m1)) < 0.6:
                continue
            self.drop_face(shared[0])
            self.drop_face(shared[1])
            self.new_face([c, p, d])
            self.new_face([d, r, c])
            done += 1
        return done

    def arrays(self):
        F = np.array([f for f in self.F if f is not None], np.int64)
        used = np.zeros(len(self.V), bool)
        used[F] = True
        remap = np.cumsum(used) - 1
        V = np.array(self.V)[used]
        return V, remap[F]

    def compact(self):
        V, F = self.arrays()
        self.__init__(V, F, self.size)


def relax(V, F, field, amount=0.62):
    e = sdf.edges_of(F)
    deg = sdf.degrees(e, len(V))
    n = field.gradient(V)
    d = sdf.neighbour_mean(V, e, deg) - V
    d -= n * np.sum(d * n, 1, keepdims=True)
    V = V + amount * d
    for _ in range(3):
        g = field.gradient(V)
        f = field.sample(V)
        V = V - g * np.clip(f, -0.004, 0.004)[:, None]
    return V


def remesh(V, F, field, size, rounds=6):
    m = Mesh(V, F, size)
    for it in range(rounds):
        for _ in range(3):
            if m.split_long() == 0:
                break
        m.collapse_short()
        m.compact()
        m.flip()
        V, F = m.arrays()
        V = relax(V, F, field)
        if it >= rounds - 2:
            V = relax(V, F, field)
        m = Mesh(V, F, size)
    for _ in range(2):
        m.hug(field)
        m.compact()
    return m.arrays()
