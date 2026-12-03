"""Builds the horse from nothing and writes assets/horse.hero (docs/overhaul.md).

    blender -b --factory-startup --python-exit-code 1 --python tools/blender/horse.py
        [-- --voxel 0.0046 --out PATH --triangles 39200 --nohair]

horse_anatomy.py authors silhouettes from conformation proportions and draws the muscles;
horse_sdf.py lofts them into a distance field and meshes it finely; horse_remesh.py brings the
skin to the budget evenly, with edges shortening on the face, the joints and the carved muscles;
relief then draws those muscles, and shading normals are read back from the fine carved skin.
Hooves, ears, eyes and lids are surfaces of their own. horse_coat.py colours it, horse_hair.py
grows mane, forelock, tail and lashes as strand cards on bone chains, horse_rig.py gives the
skeleton and weights. Occlusion is ray traced into the colour alpha. Nothing is random: the same
script writes the same file.

Material ids: 0 coat, 1 eye, 2 hoof, 3 hair, 4 glint. For hair, the two free "extra" bytes are
(along the card, across it) and the roughness byte is (density class << 6 | seed).

Blender space: metres, facing -Y, +Z up, the horse's left on +X, hooves on z = 0.
"""
import json
import math
import os
import struct
import sys
import time

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, HERE)
import hero_io                      # noqa: E402
import horse_sdf as sdf             # noqa: E402
import horse_anatomy as A           # noqa: E402
import horse_coat as coat           # noqa: E402
import horse_remesh as remesh       # noqa: E402
import horse_rig as rig             # noqa: E402
import horse_hair as hair           # noqa: E402

ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def arg(name, default):
    return type(default)(ARGS[ARGS.index(name) + 1]) if name in ARGS else default


VOXEL = arg("--voxel", 0.0046)
OUT = arg("--out", os.path.join(ROOT, "assets", "horse.hero"))
TRIANGLES = arg("--triangles", 39200)
HAIR = "--nohair" not in ARGS
MATERIALS = ("coat", "eye", "hoof", "hair", "glint")
COAT, EYE, HOOF, HAIRM, GLINT = range(5)

t0 = time.time()


def log(*a):
    print(f"[horse {time.time() - t0:6.1f}s]", *a, flush=True)


# ------------------------------------------------------------------------------- body skin

def make_object(name, verts, faces):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts.tolist(), [], faces.tolist())
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def arrays(mesh):
    V = np.zeros(len(mesh.vertices) * 3, np.float32)
    mesh.vertices.foreach_get("co", V)
    F = np.zeros(len(mesh.polygons) * 3, np.int32)
    mesh.polygons.foreach_get("vertices", F)
    return V.reshape(-1, 3).astype(float), F.reshape(-1, 3).astype(np.int64)


def largest_piece(obj):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    seen, islands = set(), []
    for v in bm.verts:
        if v.index in seen:
            continue
        stack, island = [v], []
        seen.add(v.index)
        while stack:
            a = stack.pop()
            island.append(a)
            for e in a.link_edges:
                o = e.other_vert(a)
                if o.index not in seen:
                    seen.add(o.index)
                    stack.append(o)
        islands.append(island)
    islands.sort(key=len, reverse=True)
    if len(islands) > 1:
        log("dropping islands", [len(i) for i in islands[1:]])
        bmesh.ops.delete(bm, geom=[v for isl in islands[1:] for v in isl], context="VERTS")
    bm.to_mesh(obj.data)
    bm.free()


def sizing(field):
    """Relative edge length over the body: coarse on the broad masses, fine on the face, the
    joints and wherever the surface turns tightly."""
    def size(P, base=1.0):
        hs = (P - A.POLL) @ A.U
        y, z = P[:, 1], P[:, 2]
        r = np.ones(len(P))
        r *= 1 - 0.18 * sdf.smoothstep(0.15, 0.40, y) * sdf.smoothstep(0.95, 1.15, z)      # quarters (dapples)
        r *= 1 - 0.14 * sdf.smoothstep(-0.35, -0.60, y)                                    # neck and shoulder
        r = np.minimum(r, np.interp(z, [0.45, 0.62, 0.85, 1.05], [0.52, 0.60, 0.78, 1.0]))
        onhead = sdf.smoothstep(-0.07, 0.04, hs) * (y < -0.90) * (z > 1.3)
        r = r * (1 - onhead) + np.minimum(r, 0.52) * onhead
        for side in (1, -1):
            for centre, reach in ((A.H(A.EYE_S, A.EYE_H, side * 0.09), 0.085), (A.H(0.565, 0.0, side * 0.045), 0.075)):
                near = sdf.smoothstep(reach * 1.5, reach * 0.6, np.linalg.norm(P - centre, axis=1))
                r = r * (1 - near) + np.minimum(r, 0.33) * near
        near = sdf.smoothstep(0.060, 0.025, np.abs((P - A.POLL) @ A.N - A.MOUTH)) * sdf.smoothstep(0.46, 0.53, hs) * onhead
        r = r * (1 - near) + np.minimum(r, 0.30) * near
        # curvature of the field's level set: tight turns want shorter edges
        e = 0.012
        div = 0.0
        for k in range(3):
            d = np.zeros(3)
            d[k] = e
            div = div + (field.gradient(P + d)[:, k] - field.gradient(P - d)[:, k]) / (2 * e)
        radius = 2.0 / np.maximum(np.abs(div), 1e-3)
        turn = np.clip(np.sqrt(radius / 0.085), 0.62, 1.0)
        r *= np.where(onhead > 0.5, np.maximum(turn, 0.8), turn)
        carved = np.abs(A.relief(P, field.gradient(P, 0.022)))
        r *= 1 - 0.34 * sdf.smoothstep(0.0016, 0.0075, carved) * (1 - onhead)
        return base * r
    return size


def build_body(target):
    F = A.build_field(VOXEL)
    frames = A.cut_sockets(F)
    log("field", F.f.shape)
    verts, quads = sdf.surface_nets(F)
    log(f"surface nets: {len(verts)} verts")
    edges = sdf.edges_of(quads)
    verts = sdf.taubin(verts, edges, 9)
    Nrm = sdf.vertex_normals(verts, quads)
    # relief reads a calmer normal than the one it carves
    soft = Nrm.copy()
    deg = sdf.degrees(edges, len(verts))
    for _ in range(14):
        soft = sdf.neighbour_mean(soft, edges, deg)
    soft /= np.maximum(np.linalg.norm(soft, axis=1, keepdims=True), 1e-9)
    carve = A.relief(verts, soft)
    for _ in range(3):
        carve = 0.5 * carve + 0.5 * sdf.neighbour_mean(carve, edges, deg)
    fine = sdf.taubin(verts + soft * carve[:, None], edges, 2)
    fine_n = sdf.vertex_normals(fine, quads)
    log(f"relief {carve.min() * 1000:.1f} .. {carve.max() * 1000:.1f} mm")

    # a first collapse to a workable size, then an even remesh on the uncarved field
    obj = make_object("skin", verts, quads)
    largest_piece(obj)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    m = obj.modifiers.new("t", "TRIANGULATE")
    bpy.ops.object.modifier_apply(modifier=m.name)
    m = obj.modifiers.new("d", "DECIMATE")
    m.ratio = min(1.0, target * 2.6 / len(obj.data.polygons))
    m.use_symmetry = True
    m.symmetry_axis = "X"
    m.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=m.name)
    V0, T0 = arrays(obj.data)
    bpy.data.objects.remove(obj)
    used = np.zeros(len(V0), bool)
    used[T0] = True
    V0, T0 = V0[used], (np.cumsum(used) - 1)[T0]
    log(f"  collapsed to {len(T0)} tris")

    size = sizing(F)
    c = V0[T0].mean(1)
    area = 0.5 * np.linalg.norm(np.cross(V0[T0[:, 1]] - V0[T0[:, 0]], V0[T0[:, 2]] - V0[T0[:, 0]]), axis=1)
    base = math.sqrt(np.sum(area / (0.4330 * size(c) ** 2)) / target)
    V, T = remesh.remesh(V0, T0, F, lambda p: size(p, base), rounds=4)
    log(f"  remeshed: {len(T)} tris at base edge {base * 1000:.1f} mm")
    base *= math.sqrt(len(T) / target)
    V, T = remesh.remesh(V, T, F, lambda p: size(p, base), rounds=4)
    log(f"skin: {len(V)} verts, {len(T)} tris, base edge {base * 1000:.1f} mm")

    # the muscles, then shading normals read back from the fine carved skin
    kd = KDTree(len(verts))
    for i, p in enumerate(verts.tolist()):
        kd.insert(p, i)
    kd.balance()
    out = V.copy()
    groove = np.zeros(len(V))
    for i, p in enumerate(V.tolist()):
        near = kd.find_n(p, 8)
        idx = np.array([q[1] for q in near])
        w = 1.0 / (np.array([q[2] for q in near]) + 0.002)
        w /= w.sum()
        groove[i] = w @ carve[idx]
        out[i] = V[i] + (w @ soft[idx]) * groove[i]
    V = out
    low_n = sdf.vertex_normals(V, T)
    kd = KDTree(len(fine))
    for i, p in enumerate(fine.tolist()):
        kd.insert(p, i)
    kd.balance()
    N = np.zeros_like(V)
    for i, p in enumerate(V.tolist()):
        near = kd.find_n(p, 26)
        idx = np.array([q[1] for q in near])
        d = np.array([q[2] for q in near])
        w = np.exp(-((d - d[0]) / 0.0070) ** 2) * np.maximum(fine_n[idx] @ low_n[i] - 0.1, 0)
        s = (fine_n[idx] * w[:, None]).sum(0)
        length = np.linalg.norm(s)
        N[i] = s / length if length > 1e-6 else low_n[i]
    N = 0.8 * N + 0.2 * low_n
    N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
    # a vertex whose faces cancel out takes the direction the field climbs
    lost = ~np.isfinite(N).all(1) | (np.linalg.norm(N, axis=1) < 0.5)
    if lost.any():
        log(f"  {int(lost.sum())} normals read from the field")
        N[lost] = F.gradient(V[lost], 0.006)
    assert np.isfinite(V).all() and (np.linalg.norm(N, axis=1) > 0.5).all()
    # no shading normal may lean far from the faces around it, or light breaks up there
    fn = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]])
    fn /= np.maximum(np.linalg.norm(fn, axis=1, keepdims=True), 1e-12)
    for _ in range(6):
        worst = np.ones(len(V))
        for k in range(3):
            np.minimum.at(worst, T[:, k], np.sum(fn * N[T[:, k]], 1))
        lean = worst < 0.70
        if not lean.any():
            break
        N[lean] = 0.6 * N[lean] + 0.4 * low_n[lean]
        N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
    return F, frames, V, T, N, groove


def paint(V, T, N):
    """The coat averaged over the patch each vertex stands for, so no dapple turns into facets."""
    e = sdf.edges_of(T)
    length = np.bincount(e[:, 0], np.linalg.norm(V[e[:, 0]] - V[e[:, 1]], axis=1), len(V)) / sdf.degrees(e, len(V))
    helper = np.where(np.abs(N[:, 0:1]) < 0.9, np.array([[1.0, 0, 0]]), np.array([[0, 1.0, 0]]))
    a = np.cross(N, helper)
    a /= np.linalg.norm(a, axis=1, keepdims=True)
    b = np.cross(N, a)
    col, rough = coat.body_colour(V, N)
    total = col * 1.6
    for k in range(6):
        t = k * math.pi / 3
        off = (a * math.cos(t) + b * math.sin(t)) * (length * 0.30)[:, None]
        total = total + coat.body_colour(V + off, N)[0]
    return total / 7.6, rough


# ------------------------------------------------------------------------------- parts

class Part:
    def __init__(self, V, F, col, rough, mat, N=None, weights=None, uv=None, ao=None, name=""):
        self.V, self.F = np.asarray(V, float), np.asarray(F, np.int64)
        n = len(self.V)
        self.col = col
        self.rough = np.broadcast_to(np.asarray(rough, float), (n,)).copy()
        self.mat = np.full(n, mat)
        self.N = sdf.vertex_normals(self.V, self.F) if N is None else N
        self.weights = weights or {}                 # bone name -> per vertex weight, or "body"
        self.uv = np.zeros((n, 2)) if uv is None else uv
        self.ao = ao
        self.name = name


def hoof_parts(field=None):
    parts = []
    for leg, fore in ((A.FORE, True), (A.HIND, False)):
        for side, sfx in ((1, "L"), (-1, "R")):
            sole = leg["sole"] * np.array([side, 1, 1])
            V, F, high = A.hoof_mesh(sole, fore, field)
            name = f"{sfx}{'F' if fore else 'H'}"
            col, rough = coat.hoof_colour(V, high, sole)
            up = sdf.smoothstep(0.99, 1.13, high)
            p = Part(V, F, col, rough, HOOF, weights={f"hoof.{name}": 1 - up * 0.6, f"pastern.{name}": up * 0.6},
                     name="hoof")
            p.mat[high > 1.04] = COAT
            parts.append(p)
    return parts


def head_parts(frames):
    parts = []
    for side, sfx in ((1, "L"), (-1, "R")):
        V, F, inner, up = A.ear_mesh(side)
        col, rough = coat.ear_colour(V, inner, up, side)
        w = sdf.smoothstep(0.02, 0.30, up)
        parts.append(Part(V, F, col, rough, COAT, weights={"head": 1 - w, f"ear.{sfx}": w},
                          ao=1 - 0.24 * inner * (1 - 0.5 * up), name="ear"))
        c, look, along, up_ = frames[side]
        V, F = A.sphere_mesh(c, A.EYE_R, np.array([look, along, up_]))
        col, rough = coat.eye_colour(V, c, look, along, up_)
        parts.append(Part(V, F, col, rough, EYE, weights={"head": 1.0}, name="eye"))
        # the catchlight: a small bright bead high and forward on the cornea
        g = A.eyeball_point(c, look, along, up_, -0.0070, 0.0046, 0.00045)
        V, F = A.sphere_mesh(g, (0.0010, 0.0036, 0.0027), np.array([look, along, up_]), u=7, v=4)
        parts.append(Part(V, F, np.tile((0.93, 0.95, 1.0), (len(V), 1)), 0.05, GLINT, weights={"head": 1.0},
                          ao=np.ones(len(V)), name="glint"))
        for upper in (True, False):
            V, F, rim, path = A.lid_mesh(c, look, along, up_, upper)
            Nn = sdf.vertex_normals(V, F)
            col, rough = coat.lid_colour(V, Nn, rim)
            parts.append(Part(V, F, col, rough, COAT, N=Nn, weights={"head": 1.0}, name="lid"))
            if upper:
                frames[side] = frames[side][:4] + (path,)
    return parts


def occlusion(parts, reach=0.42, rays=56, only=None):
    """Cosine-weighted rays against the whole body, hair left out."""
    solid = [p for p in parts if p.name not in ("hair", "glint")]
    V = np.concatenate([p.V for p in solid])
    off = np.cumsum([0] + [len(p.V) for p in solid])
    T = np.concatenate([p.F + o for p, o in zip(solid, off)])
    bvh = BVHTree.FromPolygons(V.tolist(), T.tolist())
    gold = math.pi * (3 - math.sqrt(5))
    k = np.arange(rays)
    r = np.sqrt((k + 0.5) / rays)
    dirs = np.stack([r * np.cos(k * gold), r * np.sin(k * gold), np.sqrt(np.maximum(0, 1 - r * r))], 1)
    for p in solid:
        if only is not None and p is not only:
            continue
        n = p.N
        helper = np.where(np.abs(n[:, 0:1]) < 0.9, np.array([[1.0, 0, 0]]), np.array([[0, 1.0, 0]]))
        t1 = np.cross(n, helper)
        t1 /= np.linalg.norm(t1, axis=1, keepdims=True)
        t2 = np.cross(n, t1)
        W = dirs[None, :, 0:1] * t1[:, None] + dirs[None, :, 1:2] * t2[:, None] + dirs[None, :, 2:3] * n[:, None]
        O = p.V + n * 0.0022
        ao = np.ones(len(p.V))
        for i in range(len(p.V)):
            o = Vector(O[i])
            occ = 0.0
            for d in W[i]:
                hit = bvh.ray_cast(o, Vector(d), reach)
                if hit[0] is not None:
                    occ += 1.0 - (hit[3] / reach) ** 0.65
            ao[i] = 1.0 - occ / rays
        if len(p.V) > 20:
            edges = sdf.edges_of(p.F)
            deg = sdf.degrees(edges, len(p.V))
            for _ in range(2 if p.name == "skin" else 1):
                ao = 0.45 * ao + 0.55 * sdf.neighbour_mean(ao, edges, deg)
        p.ao = ao if p.ao is None else p.ao * ao
    return bvh


# ------------------------------------------------------------------------------- export

def assemble(parts, bones):
    names = [b[0] for b in bones]
    V = np.concatenate([p.V for p in parts])
    off = np.cumsum([0] + [len(p.V) for p in parts])
    F = np.concatenate([p.F + o for p, o in zip(parts, off)])
    col = np.concatenate([p.col for p in parts])
    ao = np.concatenate([np.ones(len(p.V)) if p.ao is None else p.ao for p in parts])
    rough = np.concatenate([p.rough for p in parts])
    mat = np.concatenate([p.mat for p in parts])
    N = np.concatenate([p.N for p in parts])
    uv = np.concatenate([p.uv for p in parts])
    W = np.zeros((len(V), len(names)))
    for p, o in zip(parts, off):
        for name, w in p.weights.items():
            W[o:o + len(p.V), names.index(name)] += w
    W = rig.four(W)
    return dict(V=V, F=F, col=col, ao=np.clip(ao, 0.16, 1.0), rough=rough, mat=mat, N=N, uv=uv, W=W)


def export(path, m, bones):
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    obj = make_object("horse", m["V"], m["F"])
    mesh = obj.data
    assert len(mesh.vertices) == len(m["V"]) and len(mesh.polygons) == len(m["F"])
    for name in MATERIALS:
        mesh.materials.append(bpy.data.materials.new(name))
    face_mat = m["mat"][m["F"][:, 0]].astype(np.int32)
    mesh.polygons.foreach_set("material_index", face_mat)
    attr = mesh.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
    attr.data.foreach_set("color", np.concatenate([m["col"], m["ao"][:, None]], 1).astype(np.float32).ravel())
    ra = mesh.attributes.new("Rough", "FLOAT", "POINT")
    ra.data.foreach_set("value", m["rough"].astype(np.float32))

    arm_data = bpy.data.armatures.new("horse_rig")
    arm = bpy.data.objects.new("horse_rig", arm_data)
    bpy.context.scene.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    made = {}
    for name, parent, a, b in bones:
        e = arm_data.edit_bones.new(name)
        e.head, e.tail = Vector(a), Vector(b)
        e.roll = 0.0
        if parent:
            e.parent = made[parent]
        made[name] = e
    bpy.ops.object.mode_set(mode="OBJECT")
    names = [b[0] for b in bones]
    for bi, name in enumerate(names):
        g = obj.vertex_groups.new(name=name)
        for vi in np.nonzero(m["W"][:, bi])[0]:
            g.add([int(vi)], float(m["W"][vi, bi]), "REPLACE")
    obj.parent = arm
    os.makedirs(os.path.dirname(path), exist_ok=True)
    header = hero_io.export(path, obj, arm, "horse")

    # What hero_io does not carry: the carved shading normals, and the hair cards' coordinates
    # in the two free "extra" bytes.
    data = bytearray(open(path, "rb").read())
    base = 12 + struct.unpack_from("<I", data, 8)[0]
    nv = header["vertices"]
    at = base + header["attributes"]["normal"]["offset"]
    N = m["N"]
    eng = np.stack([-N[:, 0], N[:, 2], N[:, 1]], 1).astype(np.float32)
    data[at:at + nv * 12] = eng.tobytes()
    at = base + header["attributes"]["extra"]["offset"]
    extra = np.frombuffer(bytes(data[at:at + nv * 4]), np.uint8).reshape(nv, 4).copy()
    extra[:, 0] = m["mat"]
    extra[:, 1] = np.clip(np.floor(m["rough"] * 255 + 0.5), 0, 255)
    extra[:, 2:4] = np.clip(np.floor(m["uv"] * 255 + 0.5), 0, 255)
    data[at:at + nv * 4] = extra.tobytes()
    open(path, "wb").write(bytes(data))
    return header


# ------------------------------------------------------------------------------- measure

def measure(skin, parts):
    V = skin.V
    x, y, z = V[:, 0], V[:, 1], V[:, 2]
    withers = z[(y > -0.385) & (y < -0.30) & (np.abs(x) < 0.04)].max()
    croup = z[(y > 0.3) & (y < 0.7) & (np.abs(x) < 0.06)].max()
    rear = y[z > 0.95].max()
    nose = y.min()
    girth = z[(np.abs(x) < 0.04) & (y > -0.45) & (y < -0.3)].min()
    log(f"withers {withers:.3f}  croup {croup:.3f}  depth of girth {withers - girth:.3f}  under girth {girth:.3f}")
    log(f"muzzle y {nose:.3f}  buttock y {rear:.3f}  nose to buttock {rear - nose:.3f}")
    for tag, leg in (("fore", A.FORE), ("hind", A.HIND)):
        p = leg["fetlock"] - leg["coronet"]
        q = leg["coronet"] - leg["sole"]
        log(f"{tag}: pastern {math.degrees(math.atan2(p[2], p[1])):.1f} deg, hoof axis {math.degrees(math.atan2(q[2], q[1])):.1f} deg")
    wid = []
    for zz in (0.55, 0.9, 1.1, 1.25, 1.4, 1.5):
        f_ = (np.abs(z - zz) < 0.02) & (y < -0.4) & (y > -0.85)
        h_ = (np.abs(z - zz) < 0.02) & (y > 0.25)
        m_ = (np.abs(z - zz) < 0.02) & (np.abs(y) < 0.2)
        wid.append(" ".join([f"{zz}:"] + [f"{2 * np.abs(x[s]).max():.2f}" if s.any() else "-" for s in (f_, m_, h_)]))
    log("width front/middle/rear  " + "  |  ".join(wid))


def main():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    chains = hair.chains() if HAIR else []
    bones = rig.bone_table(chains)
    assert len(bones) <= hero_io.MAX_BONES, f"{len(bones)} bones"
    log(f"{len(bones)} bones")

    # geometry that has a fixed size is made first; the skin gets what is left of the budget
    hooves = hoof_parts()
    F0 = A.build_field(0.012)
    frames = A.cut_sockets(F0)
    heads = head_parts(dict(frames))
    fixed = sum(len(p.F) for p in hooves + heads)
    hair_tris = hair.triangle_count() if HAIR else 0
    skin_target = TRIANGLES - fixed - hair_tris
    log(f"budget {TRIANGLES}: hooves and head parts {fixed}, hair {hair_tris}, skin {skin_target}")

    F, frames, V, T, N, groove = build_body(skin_target)
    col, rough = paint(V, T, N)
    # grooves are painted harder on the quarters, which are mostly seen from behind in flat light
    deep = sdf.smoothstep(-0.0014, -0.0095, groove) * (1 + 0.75 * sdf.smoothstep(0.38, 0.62, V[:, 1]))
    col = col * (1 - np.outer(deep, (0.112, 0.102, 0.080)))
    col = np.clip(col * (1 + 0.045 * sdf.smoothstep(0.0020, 0.0090, groove))[:, None], 0, 1)
    skin = Part(V, T, col, rough, COAT, N=N, name="skin")
    # the renderer paints the dapples; the skin tells it where they lie
    skin.uv = np.stack([coat.dapple_zone(V), np.zeros(len(V))], 1)
    hooves = hoof_parts(F)
    frames_full = dict(frames)
    heads = head_parts(frames_full)

    log("tracing occlusion")
    solids = [skin] + hooves + heads
    bvh = occlusion(solids)
    broad = skin.ao
    skin.ao = None
    occlusion([skin] + [p for p in solids if p is not skin], reach=0.11, rays=40, only=skin)
    crease = np.clip(skin.ao, 0, 1)
    skin.ao = (1 - (1 - broad) * 0.84) * (1 - (1 - crease) * 0.45)
    skin.ao = skin.ao * (1 - (0.13 + 0.15 * sdf.smoothstep(0.38, 0.62, V[:, 1])) * sdf.smoothstep(-0.001, -0.0085, groove))
    junction = sdf.smoothstep(0.28, 0.12, np.abs(V[:, 2] - 0.90)) * sdf.smoothstep(0.03, 0.09, np.abs(V[:, 0]))
    skin.ao = np.maximum(skin.ao, 0.62 * junction)
    skin.ao = np.clip(0.06 + 0.94 * skin.ao, 0, 1)

    names = [b[0] for b in bones]
    W = rig.body_weights(V, names, sdf.edges_of(T))
    skin.weights = {name: W[:, i] for i, name in enumerate(names) if W[:, i].max() > 0}

    parts = solids
    if HAIR:
        log("growing mane and tail")
        locks = hair.build(Part, F, V, N, W, names, frames_full)
        parts = solids + locks
        # the skin lies a little darker where the hair hangs over it
        kd = KDTree(sum(len(p.V) for p in locks))
        i = 0
        for p in locks:
            for q in p.V.tolist():
                kd.insert(q, i)
                i += 1
        kd.balance()
        shade = np.array([len(kd.find_range(q, 0.045)) for q in (V + N * 0.022).tolist()])
        crest = sdf.smoothstep(0.075, 0.025, np.abs(V[:, 0])) * (N[:, 2] > 0.2)
        skin.ao = skin.ao * (1 - 0.13 * sdf.smoothstep(1.0, 9.0, shade.astype(float)) * (1 - crest))
        skin.ao = np.maximum(skin.ao, 0.82 * crest * (V[:, 1] < -0.4) * (V[:, 2] > 1.55))
    m = assemble(parts, bones)
    measure(skin, parts)
    header = export(OUT, m, bones)
    counts = {}
    for p in parts:
        counts[p.name] = counts.get(p.name, 0) + len(p.F)
    log("triangles by part", counts)
    log(f"{header['vertices']} vertices, {header['indices'] // 3} triangles, {len(bones)} bones -> {OUT}")
    log("done")


main()
