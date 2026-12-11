"""Builds the great dragon from nothing and writes assets/dragon.hero (docs/overhaul.md).

    PYTHONDONTWRITEBYTECODE=1 blender -b --factory-startup --python-exit-code 1 --python tools/blender/dragon.py
        [-- --out PATH --blend PATH --proof PATH --fast]

dragon_anatomy.py holds the measures and lofts the body into a distance field (the horse's own
tools); dragon_wing.py stretches the sails over the fingers; dragon_rig.py gives the skeleton and
the weights; dragon_clips.py authors the performance as Blender actions and samples them back.
Occlusion is ray traced into the colour alpha. Nothing is random: the same script writes the
same bytes.

The file, for whoever puts it in a fight
----------------------------------------
Engine space: metres, +Y up, the dragon faces -Z, its right is +X; the origin is the middle of
the body between the wing shoulders. About 73 m from wingtip to wingtip and 60 m from snout to
tail's tip. Standing, its soles are `performance.ground` below the origin.

Material ids (extra.x): 0 hide, 1 sail, 2 horn, 3 eye, 4 mouth, 5 tooth.

Bones: root; chest, waist, hips; neck1..neck6, head, jaw; tail1..tail10; thigh, shin, hock, foot
and arm, forearm, paw (.L/.R); humerus, radius, hand, thumb and f1a..f4c (.L/.R) in each wing.
`mouth` is a socket with no skin: its head is the point fire leaves from, between the front
teeth, and its tail is the way the fire goes. Hurtboxes are capsules along bones, listed with
their radii in `performance.hurtboxes`.

header.performance = {
  format: "hero-clips-1", fps, sockets: { mouth: "mouth" }, ground: metres,
  hurtboxes: [{ bone, radius: [at head, at tail] }],
  clips: { name: { frames, fps, loop, bones: [index into header.bones], rot: base64 of int16
           (frames x bones x 4: x y z w, each / 32767), pos: [[x, y, z] a frame] for root if it
           moves, events: { name: frame }, curves: { name: [value a frame] } } } }
A bone's turn is relative to its parent's and given in the model's own axes at rest:
world turn = parent's world turn x this one; a bone's head stays where its parent carries it.
src/render/hero-clips.js plays them.
"""
import json
import math
import os
import struct
import sys
import time

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, HERE)
import hero_io                      # noqa: E402
import horse_sdf as sdf             # noqa: E402
import dragon_anatomy as A          # noqa: E402
import dragon_rig as rig            # noqa: E402
import dragon_wing as wing          # noqa: E402
import dragon_clips as clips        # noqa: E402

ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def arg(name, default):
    return type(default)(ARGS[ARGS.index(name) + 1]) if name in ARGS else default


OUT = arg("--out", os.path.join(ROOT, "assets", "dragon.hero"))
BLEND = arg("--blend", "")
PROOF = arg("--proof", "")
FAST = "--fast" in ARGS
VOXEL = arg("--voxel", 0.014 if FAST else 0.0075)
SKIN_TRIS = arg("--triangles", 16000 if FAST else 42000)
MATERIALS = ("hide", "sail", "horn", "eye", "mouth", "tooth")
MAT = {name: i for i, name in enumerate(MATERIALS)}
S = A.SCALE

t0 = time.time()


def log(*a):
    print(f"[dragon {time.time() - t0:6.1f}s]", *a, flush=True)


class Part:
    def __init__(self, V, F, col, rough, mat, N=None, weights=None, uv=None, ao=None, name=""):
        self.V, self.F = np.asarray(V, float), np.asarray(F, np.int64)
        n = len(self.V)
        self.col = np.asarray(col, float)
        self.rough = np.broadcast_to(np.asarray(rough, float), (n,)).copy()
        self.mat = np.full(n, mat)
        self.N = sdf.vertex_normals(self.V, self.F) if N is None else N
        self.weights = weights or {}
        self.uv = np.zeros((n, 2)) if uv is None else uv
        self.ao = ao
        self.name = name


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


def build_skin():
    F = A.build_field(VOXEL)
    log("field", F.f.shape)
    verts, quads = sdf.surface_nets(F)
    edges = sdf.edges_of(quads)
    verts = sdf.taubin(verts, edges, 6)
    log(f"surface nets: {len(verts)} verts")
    obj = make_object("skin", verts, quads)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    m = obj.modifiers.new("t", "TRIANGULATE")
    bpy.ops.object.modifier_apply(modifier=m.name)
    m = obj.modifiers.new("d", "DECIMATE")
    m.ratio = min(1.0, SKIN_TRIS / len(obj.data.polygons))
    m.use_symmetry = True
    m.symmetry_axis = "X"
    m.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=m.name)
    V, T = arrays(obj.data)
    bpy.data.objects.remove(obj)
    used = np.zeros(len(V), bool)
    used[T] = True
    V, T = V[used], (np.cumsum(used) - 1)[T]
    N = sdf.vertex_normals(V, T)
    col, rough = A.body_colour(V, N)
    log(f"skin: {len(V)} verts, {len(T)} tris")
    return Part(V, T, col, rough, MAT["hide"], N=N, name="skin")


def make_rig(bones):
    data = bpy.data.armatures.new("dragon_rig")
    arm = bpy.data.objects.new("dragon_rig", data)
    bpy.context.scene.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    made = {}
    for name, parent, a, b in bones:
        e = data.edit_bones.new(name)
        e.head, e.tail = Vector(a * S), Vector(b * S)
        e.roll = 0.0
        if parent:
            e.parent = made[parent]
        made[name] = e
    bpy.ops.object.mode_set(mode="OBJECT")
    return arm


def heat_weights(skin, arm, names):
    """Blender's own heat weighting of the fused skin to the bones that carry it."""
    deform = set(rig.body_bones(names))
    for b in arm.data.bones:
        b.use_deform = b.name in deform
    obj = make_object("skin_weights", skin.V * S, skin.F)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")
    W = np.zeros((len(skin.V), len(names)))
    index = {g.index: names.index(g.name) for g in obj.vertex_groups}
    for v in obj.data.vertices:
        for g in v.groups:
            W[v.index, index[g.group]] = g.weight
    bpy.data.objects.remove(obj)
    for b in arm.data.bones:
        b.use_deform = True
    lost = int((W.sum(1) < 1e-6).sum())
    if lost:
        raise RuntimeError(f"heat weighting left {lost} vertices unbound")
    W /= W.sum(1, keepdims=True)
    edges = sdf.edges_of(skin.F)
    deg = sdf.degrees(edges, len(W))
    for _ in range(4):
        W = W + 0.5 * (sdf.neighbour_mean(W, edges, deg) - W)
    return {name: W[:, i] for i, name in enumerate(names) if W[:, i].max() > 0}


def occlusion(parts, reach, rays=40):
    """Cosine-weighted rays against everything that stays put; the sails are thin and move, so
    they neither cast nor are traced."""
    solid = [p for p in parts if p.name != "sail"]
    V = np.concatenate([p.V for p in solid])
    off = np.cumsum([0] + [len(p.V) for p in solid])
    T = np.concatenate([p.F + o for p, o in zip(solid, off)])
    bvh = BVHTree.FromPolygons(V.tolist(), T.tolist())
    gold = math.pi * (3 - math.sqrt(5))
    k = np.arange(rays)
    r = np.sqrt((k + 0.5) / rays)
    dirs = np.stack([r * np.cos(k * gold), r * np.sin(k * gold), np.sqrt(np.maximum(0, 1 - r * r))], 1)
    for p in solid:
        n = p.N
        helper = np.where(np.abs(n[:, 0:1]) < 0.9, np.array([[1.0, 0, 0]]), np.array([[0, 1.0, 0]]))
        t1 = np.cross(n, helper)
        t1 /= np.linalg.norm(t1, axis=1, keepdims=True)
        t2 = np.cross(n, t1)
        W = dirs[None, :, 0:1] * t1[:, None] + dirs[None, :, 1:2] * t2[:, None] + dirs[None, :, 2:3] * n[:, None]
        O = p.V + n * (reach * 0.012)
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
            ao = 0.45 * ao + 0.55 * sdf.neighbour_mean(ao, edges, deg)
        p.ao = ao if p.ao is None else p.ao * ao


def assemble(parts, names):
    V = np.concatenate([p.V for p in parts])
    off = np.cumsum([0] + [len(p.V) for p in parts])
    F = np.concatenate([p.F + o for p, o in zip(parts, off)])
    W = np.zeros((len(V), len(names)))
    for p, o in zip(parts, off):
        for name, w in p.weights.items():
            W[o:o + len(p.V), names.index(name)] += w
    return dict(
        V=V * S, F=F, W=rig.four(W),
        col=np.concatenate([p.col for p in parts]),
        ao=np.clip(np.concatenate([np.ones(len(p.V)) if p.ao is None else p.ao for p in parts]), 0.14, 1.0),
        rough=np.concatenate([p.rough for p in parts]),
        mat=np.concatenate([p.mat for p in parts]),
        N=np.concatenate([p.N for p in parts]),
        uv=np.concatenate([p.uv for p in parts]),
    )


def make_mesh(m, arm, names):
    obj = make_object("dragon", m["V"], m["F"])
    mesh = obj.data
    assert len(mesh.vertices) == len(m["V"]) and len(mesh.polygons) == len(m["F"])
    for name in MATERIALS:
        mesh.materials.append(bpy.data.materials.new(name))
    mesh.polygons.foreach_set("material_index", m["mat"][m["F"][:, 0]].astype(np.int32))
    attr = mesh.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
    attr.data.foreach_set("color", np.concatenate([m["col"], m["ao"][:, None]], 1).astype(np.float32).ravel())
    ra = mesh.attributes.new("Rough", "FLOAT", "POINT")
    ra.data.foreach_set("value", m["rough"].astype(np.float32))
    for bi, name in enumerate(names):
        g = obj.vertex_groups.new(name=name)
        for vi in np.nonzero(m["W"][:, bi])[0]:
            g.add([int(vi)], float(m["W"][vi, bi]), "REPLACE")
    obj.parent = arm
    mod = obj.modifiers.new("rig", "ARMATURE")
    mod.object = arm
    return obj


def patch(path, header, m):
    """What hero_io does not carry: authored shading normals, and the two free "extra" bytes."""
    data = bytearray(open(path, "rb").read())
    base = 12 + struct.unpack_from("<I", data, 8)[0]
    nv = header["vertices"]
    at = base + header["attributes"]["normal"]["offset"]
    N = m["N"]
    data[at:at + nv * 12] = np.stack([-N[:, 0], N[:, 2], N[:, 1]], 1).astype(np.float32).tobytes()
    at = base + header["attributes"]["extra"]["offset"]
    extra = np.frombuffer(bytes(data[at:at + nv * 4]), np.uint8).reshape(nv, 4).copy()
    extra[:, 0] = m["mat"]
    extra[:, 1] = np.clip(np.floor(m["rough"] * 255 + 0.5), 0, 255)
    extra[:, 2:4] = np.clip(np.floor(m["uv"] * 255 + 0.5), 0, 255)
    data[at:at + nv * 4] = extra.tobytes()
    open(path, "wb").write(bytes(data))


def bone_order(arm):
    """The order hero_io writes bones in: parents first, children as Blender lists them."""
    out = []

    def walk(b):
        out.append(b.name)
        for c in b.children:
            walk(c)

    for b in arm.data.bones:
        if b.parent is None:
            walk(b)
    return out


def main():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    bones = rig.bone_table()
    names = [b[0] for b in bones]
    assert len(bones) <= hero_io.MAX_BONES
    log(f"{len(bones)} bones")

    skin = build_skin()
    left = wing.bones(Part, MAT) + wing.sails(Part, MAT)
    parts = [skin] + left + [wing.mirrored(p, Part) for p in left]

    arm = make_rig(bones)
    log("weighting the skin")
    skin.weights = heat_weights(skin, arm, names)
    if not FAST:
        log("tracing occlusion")
        occlusion(parts, reach=0.42)

    m = assemble(parts, names)
    obj = make_mesh(m, arm, names)
    log("keying the performance")
    actions = clips.keyed(arm, S)
    order = bone_order(arm)
    tracks, proof = clips.sampled(arm, actions, order)
    performance = {
        "format": "hero-clips-1", "fps": clips.FPS, "sockets": {"mouth": "mouth"}, "ground": round(A.SOLE * S, 4),
        "hurtboxes": [{"bone": b, "radius": [r0, r1]} for b, r0, r1 in rig.HURTBOXES],
        "clips": tracks,
    }
    arm.animation_data.action = None
    for b in arm.pose.bones:
        b.rotation_quaternion = (1, 0, 0, 0)
        b.location = (0, 0, 0)
    bpy.context.view_layer.update()

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    header = hero_io.export(OUT, obj, arm, "dragon", performance=performance)
    assert [b["name"] for b in header["bones"]] == order
    patch(OUT, header, m)
    if PROOF:
        json.dump(proof, open(PROOF, "w"), separators=(",", ":"))
    counts = {}
    for p in parts:
        counts[p.name] = counts.get(p.name, 0) + len(p.F)
    log("triangles by part", counts)
    lo, hi = m["V"].min(0), m["V"].max(0)
    log(f"span {hi[0] - lo[0]:.1f} m, snout to tail {hi[1] - lo[1]:.1f} m, height {hi[2] - lo[2]:.1f} m")
    log(f"{header['vertices']} vertices, {header['indices'] // 3} triangles, {os.path.getsize(OUT) / 1024:.0f} KB -> {OUT}")
    if BLEND:
        actions_named = sorted(a.name for a in bpy.data.actions)
        log("actions", actions_named)
        bpy.ops.wm.save_as_mainfile(filepath=BLEND)
    log("done")


main()
