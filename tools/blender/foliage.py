"""Crown hulls for the trees and bushes that stand a little way off (55 to 260 m).

Up close a broadleaf is cut from leaf cards. Past that it used to be a handful of separate
lumpy balls, which read as a ball on a stick. Here each crown is made as one skin: its lumps are
fused, swollen and pitted the way foliage masses are, reduced to a few hundred triangles, and
every vertex carries how much sky it sees, so the hollows between boughs stay dark at any
distance. The lumps are the ones src/render/plant-meshes.js hangs its leaf cards on, so the near
tree and its hull agree.

    PYTHONDONTWRITEBYTECODE=1 blender -b --factory-startup --python-exit-code 1 \
        --python tools/blender/foliage.py -- --out assets/foliage.js [--blend crowns.blend]

Axes are the game's: y is up. Nothing here depends on Blender's own up.
"""
import argparse
import base64
import math
import struct
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector, noise
from mathutils.bvhtree import BVHTree

# name: heart (normals lean away from it), lumps (x, y, z, radius, squash), triangles kept.
BROAD = [(0, 7.0, 0, 2.3), (2.1, 5.5, 0.5, 1.8), (-1.9, 5.8, -0.7, 1.85), (0.4, 5.1, 2.1, 1.7), (-0.5, 4.9, -2.1, 1.65),
         (-1.2, 7.3, 1.1, 1.45), (1.2, 7.2, -1.0, 1.5), (2.75, 3.95, -1.6, 1.3), (-2.85, 4.05, 1.3, 1.35),
         (1.4, 3.75, 2.75, 1.2), (-1.6, 3.85, -2.75, 1.25)]
OAK = [(0, 7.6, 0, 2.75), (3.3, 6.2, 0.6, 2.35), (-3.2, 6.4, -0.8, 2.4), (0.6, 6.1, 3.3, 2.25), (-0.7, 5.9, -3.3, 2.25),
       (2.3, 7.7, -2.0, 1.85), (-2.2, 7.8, 1.9, 1.85), (4.7, 4.5, -1.6, 1.65), (-4.8, 4.6, 1.4, 1.7),
       (1.8, 4.3, 4.6, 1.6), (-2.0, 4.4, -4.6, 1.65), (3.5, 4.5, 3.2, 1.45), (-3.4, 4.6, -3.3, 1.45)]
BIRCH = [(0.35, 10.3, 0.05, 1.2), (1.0, 8.7, 0.4, 1.35), (-0.6, 9.0, -0.5, 1.3), (0.4, 7.5, -1.1, 1.3), (-0.45, 7.1, 1.0, 1.35),
         (1.2, 6.1, -0.3, 1.2), (-0.95, 5.7, 0.2, 1.2), (0.4, 4.7, 0.95, 1.0), (0.05, 4.5, -0.95, 0.95)]
THICKET = [(0, 1.3, 0, 1.0), (0.95, 0.85, 0.35, 0.8), (-0.85, 0.9, -0.45, 0.82), (0.1, 0.75, -0.95, 0.7), (-0.2, 0.8, 0.95, 0.72)]
BUSH = [(0, 0.55, 0, 0.85), (0.62, 0.4, 0.3, 0.62), (-0.58, 0.42, -0.34, 0.64), (-0.15, 0.4, 0.6, 0.5), (0.2, 0.38, -0.6, 0.5)]
SHRUB = [(0, 1.0, 0, 1.2), (1.0, 0.65, 0.4, 0.85), (-0.8, 0.7, -0.5, 0.9)]

CROWNS = {
    # The close crowns come in two skins: the dome and shoulders, and the skirt of low boughs,
    # which a tree in a closed wood has shed (LOW in src/render/plant-meshes.js).
    "broadleafClose": dict(heart=(0, 5.4, 0), lumps=BROAD[:7], squash=0.8, swell=1.0, pit=0.34, voxel=0.3, tris=400, seed=3),
    "broadleafSkirt": dict(heart=(0, 5.4, 0), lumps=BROAD[7:], squash=0.8, swell=1.0, pit=0.3, voxel=0.3, tris=160, seed=3),
    "broadleafMid": dict(heart=(0, 5.4, 0), lumps=BROAD, squash=0.8, swell=1.04, pit=0.3, voxel=0.42, tris=150, seed=3),
    "oakClose": dict(heart=(0, 5.2, 0), lumps=OAK[:7], squash=0.74, swell=1.0, pit=0.4, voxel=0.34, tris=440, seed=11),
    "oakSkirt": dict(heart=(0, 5.2, 0), lumps=OAK[7:], squash=0.74, swell=1.0, pit=0.34, voxel=0.34, tris=220, seed=11),
    "oakMid": dict(heart=(0, 5.2, 0), lumps=OAK, squash=0.74, swell=1.04, pit=0.34, voxel=0.5, tris=180, seed=11),
    "birchClose": dict(heart=(0.2, 7.2, 0.05), lumps=BIRCH, squash=0.95, swell=0.98, pit=0.3, voxel=0.24, tris=400, seed=17),
    "birchMid": dict(heart=(0.2, 7.2, 0.05), lumps=BIRCH, squash=0.95, swell=1.06, pit=0.24, voxel=0.34, tris=110, seed=17),
    "thicket": dict(heart=(0, 0.5, 0), lumps=THICKET, squash=0.8, swell=0.96, pit=0.2, voxel=0.15, tris=190, seed=23, floor=-0.05),
    "bush": dict(heart=(0, 0.15, 0), lumps=BUSH, squash=0.74, swell=1.0, pit=0.14, voxel=0.1, tris=200, seed=29, floor=-0.02),
    "shrubClose": dict(heart=(0, 0.4, 0), lumps=SHRUB, squash=0.76, swell=1.0, pit=0.2, voxel=0.16, tris=200, seed=31, floor=-0.05),
}

RAYS = 64


def fuse(name, spec):
    """One watertight skin over every lump."""
    bm = bmesh.new()
    for x, y, z, r in spec["lumps"]:
        r *= spec["swell"]
        m = Matrix.Translation((x, y, z)) @ Matrix.Diagonal((r, r * spec["squash"], r, 1.0))
        bmesh.ops.create_icosphere(bm, subdivisions=3, radius=1.0, matrix=m)
    me = bpy.data.meshes.new(name + "-lumps")
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name + "-lumps", me)
    bpy.context.scene.collection.objects.link(ob)
    mod = ob.modifiers.new("skin", "REMESH")
    mod.mode = "VOXEL"
    mod.voxel_size = spec["voxel"]
    mod.use_smooth_shade = True
    dg = bpy.context.evaluated_depsgraph_get()
    fused = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    bpy.data.objects.remove(ob)
    return fused


def pit(me, spec):
    """Foliage is not smooth: boughs stand proud and the gaps between them fall back."""
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.smooth_vert(bm, verts=bm.verts, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.normal_update()
    seed = Vector((spec["seed"] * 7.1, spec["seed"] * 3.3, spec["seed"] * 5.7))
    floor = spec.get("floor")
    for v in bm.verts:
        p = v.co
        broad = noise.noise(p * 0.62 + seed)
        fine = noise.noise(p * 1.7 + seed * 2.0)
        v.co = p + v.normal * spec["pit"] * (broad * 0.9 + fine * 0.5 - 0.15)
        if floor is not None and v.co.y < floor:
            v.co.y = floor
    bm.to_mesh(me)
    bm.free()


def reduce(name, me, tris):
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    tri = ob.modifiers.new("tri", "TRIANGULATE")
    dg = bpy.context.evaluated_depsgraph_get()
    have = len(ob.evaluated_get(dg).data.polygons)
    ob.modifiers.remove(tri)
    dec = ob.modifiers.new("fewer", "DECIMATE")
    dec.ratio = min(1.0, tris / max(have, 1))
    ob.modifiers.new("tri", "TRIANGULATE")
    dg = bpy.context.evaluated_depsgraph_get()
    out = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    ob.modifiers.clear()
    ob.data = out
    for p in out.polygons:
        p.use_smooth = True
    return ob


def hemisphere(n, k):
    """The k-th of RAYS directions about a normal, more of them near it than at the horizon."""
    ref = Vector((0, 1, 0)) if abs(n.y) < 0.9 else Vector((1, 0, 0))
    s = n.cross(ref).normalized()
    t = n.cross(s)
    u = (k + 0.5) / RAYS
    r = math.sqrt(u)
    a = k * 2.399963229728653
    return (s * (r * math.cos(a)) + t * (r * math.sin(a)) + n * math.sqrt(1.0 - u)).normalized()


def pack(ob, spec):
    me = ob.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.normal_update()
    bm.verts.ensure_lookup_table()
    tree = BVHTree.FromBMesh(bm)
    heart = Vector(spec["heart"])
    reach = max(r for *_, r in spec["lumps"]) * 2.2
    verts = bytearray()
    for v in bm.verts:
        n = v.normal.normalized() if v.normal.length > 1e-6 else (v.co - heart).normalized()
        start = v.co + n * 0.03
        open_ = 0
        for k in range(RAYS):
            if tree.ray_cast(start, hemisphere(n, k), reach)[0] is None:
                open_ += 1
        sky = open_ / RAYS
        # Shade as the hand-built lumps had it: about 0.3 in the hollows, 1 on a sunlit shoulder.
        shade = min(1.0, max(0.24, 0.26 + 0.78 * sky * (0.78 + 0.22 * max(n.y, -0.4))))
        soft = (n * 0.6 + (v.co - heart).normalized()).normalized()
        verts += struct.pack("<7f", v.co.x, v.co.y, v.co.z, soft.x, soft.y, soft.z, shade)
    index = bytearray()
    for f in bm.faces:
        index += struct.pack("<3H", *(v.index for v in f.verts))
    count = (len(bm.verts), len(bm.faces))
    bm.free()
    return verts, index, count


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--blend")
    args = ap.parse_args(argv)
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob)
    lines = ["// Generated by tools/blender/foliage.py: crown hulls, each one skin over a tree's lumps.",
             "// v: seven little-endian floats a vertex (position, normal, sky seen); i: 16-bit triangle indices.",
             "export const FOLIAGE = {"]
    at = 0.0
    for name, spec in CROWNS.items():
        me = fuse(name, spec)
        pit(me, spec)
        ob = reduce(name, me, spec["tris"])
        verts, index, (nv, nf) = pack(ob, spec)
        ob.location.x = at
        at += 12.0
        print(f"{name}: {nv} vertices, {nf} triangles")
        lines.append(f"  {name}: {{ v: '{base64.b64encode(bytes(verts)).decode()}', i: '{base64.b64encode(bytes(index)).decode()}' }},")
    lines.append("};")
    with open(args.out, "w") as f:
        f.write("\n".join(lines) + "\n")
    if args.blend:
        bpy.ops.wm.save_as_mainfile(filepath=args.blend)


main()
