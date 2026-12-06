"""Sculpt and export the Wandering Arch from its original seed-42 rock and canopy.

Rebuild: blender -b -P tools/blender/home_arch.py
Export edits: blender -b art/blender/home-arch.blend -P tools/blender/home_arch.py -- --export
The Blender scene uses metres, Z up. Node reads the game's original seeded generator.
"""

import json
import math
import struct
import subprocess
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parents[2]
EXPORT_ONLY = "--export" in sys.argv
if not EXPORT_ONLY:
    bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def smooth(low, high, t):
    u = max(0, min(1, (t - low) / (high - low)))
    return u * u * (3 - 2 * u)


def sculpt(p):
    x, y, z = p
    # Shift the crest and the root together. The original seed supplies the
    # smaller fractures, rough lip, weathered feet and every moss-grown shelf.
    shoulder = math.exp(-(((x + 71) / 83) ** 2))
    high = smooth(3, 106, z)
    foot = (1 - smooth(12, 100, z)) * smooth(80, 166, -x)
    slip = math.exp(-(((x + 125) / 45) ** 2)) * smooth(0, 50, z)
    return Vector(
        (
            1.055 * x - (11 + 14 * high) * shoulder - 29 * foot,
            y * (1 + 0.16 * foot) + 6.7 * slip - 4 * high * shoulder,
            z + 22.5 * high * shoulder - 4 * high * math.exp(-(((x - 85) / 40) ** 2)),
        )
    )


def tilt(p, n):
    # Inverse-transpose the seeded smooth normals through the local deformation.
    axes = [Vector(axis) * 0.1 for axis in [(1, 0, 0), (0, 1, 0), (0, 0, 1)]]
    jacobian = Matrix([(sculpt(p + a) - sculpt(p - a)) * 5 for a in axes]).transposed()
    return (jacobian.inverted_safe().transposed() @ n).normalized()


def make_geometry():
    # Read the very same generator that supplies all the other procedural arches.
    script = """
import {buildArch} from './src/render/landmark-meshes.js';
import {createRng} from './src/core/rng.js';
const mesh = buildArch(createRng(1391363737), 'verdant').geo;
console.log(JSON.stringify(Object.fromEntries(Object.entries(mesh).map(([k,v]) => [k,Array.from(v)]))));
"""
    raw = subprocess.run(["node", "--input-type=module", "-e", script], cwd=ROOT, capture_output=True, check=True)
    source = json.loads(raw.stdout)
    pos, norm, rgb, info, idx = (source[k] for k in ("position", "normal", "colour", "info", "index"))
    for material, name in [
        (0, "Wandering Arch — sea-worn stone"),
        (1, "Wandering Arch — seventy sheltered crowns"),
    ]:
        ids = [i for i in range(len(info) // 2) if info[i * 2] == material]
        lookup = {v: i for i, v in enumerate(ids)}
        pts, normals, colors = [], [], []
        for i in ids:
            x, h, d = pos[3 * i : 3 * i + 3]
            nx, nh, nd = norm[3 * i : 3 * i + 3]
            p = Vector((x, -d, h))
            pts.append(sculpt(p))
            normals.append(tilt(p, Vector((nx, -nd, nh))))
            colors.append(rgb[3 * i : 3 * i + 3])
        faces = []
        for j in range(0, len(idx), 3):
            if idx[j] not in lookup:
                continue
            a, b, c = (lookup[v] for v in idx[j : j + 3])
            # The original double-sided strip winds its rock faces inward.
            faces.append((a, c, b) if material == 0 else (a, b, c))
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(pts, [], faces)
        mesh.update()
        for poly in mesh.polygons:
            poly.use_smooth = True
        mesh.normals_split_custom_set_from_vertices(normals)
        pigment = mesh.color_attributes.new(name="Seeded pigment", type="FLOAT_COLOR", domain="POINT")
        for i, color in enumerate(colors):
            pigment.data[i].color = (*color, 1)
        ob = bpy.data.objects.new(name, mesh)
        ob["wonder material"] = material
        scene.collection.objects.link(ob)
        preview = bpy.data.materials.new("Lichen and coastal stone" if material == 0 else "Verdant leaves")
        preview.use_nodes = True
        attr = preview.node_tree.nodes.new("ShaderNodeVertexColor")
        attr.layer_name = pigment.name
        bsdf = preview.node_tree.nodes.get("Principled BSDF")
        bsdf.inputs["Roughness"].default_value = 0.87
        preview.node_tree.links.new(attr.outputs["Color"], bsdf.inputs["Base Color"])
        mesh.materials.append(preview)


def fit_collision(ob):
    mesh = ob.data
    verts = [ob.matrix_world @ v.co for v in mesh.vertices]
    mesh.calc_loop_triangles()
    tree = BVHTree.FromPolygons(verts, [p.vertices[:] for p in mesh.loop_triangles], all_triangles=True)
    low = [min(v[k] for v in verts) for k in range(3)]
    high = [max(v[k] for v in verts) for k in range(3)]
    ray = Vector((0.0713, 0.994, 0.0821)).normalized()

    def inside(p):
        # Count through the depth, away from the submerged ends of the strip.
        crossings = 0
        hit = tree.ray_cast(p, ray)[0]
        while hit is not None:
            crossings += 1
            hit = tree.ray_cast(hit + ray * 0.01, ray)[0]
        return crossings % 2 == 1

    candidates = []
    step = 8
    for i in range(math.ceil((high[0] - low[0]) / step)):
        for j in range(math.ceil((high[1] - low[1]) / step)):
            for k in range(math.ceil((high[2] - low[2]) / step)):
                p = Vector((low[0] + (i + 0.5) * step, low[1] + (j + 0.5) * step, low[2] + (k + 0.5) * step))
                if p.z < -7:
                    continue
                dist = tree.find_nearest(p)[3]
                if dist > step * 0.35 and inside(p):
                    candidates.append((dist + step * 0.2, p))
    candidates.sort(key=lambda a: -a[0])
    spheres = []
    for r, p in candidates:
        if not any((p - q).length_squared < (radius - 0.1 * r) ** 2 for radius, q in spheres):
            spheres.append((r, p))
    return spheres


def export():
    vertices, indices, solids = [], [], []
    objects = sorted(
        (o for o in scene.objects if o.type == "MESH" and "wonder material" in o), key=lambda o: o.name
    )
    if not objects:
        raise ValueError("Open the editable home-arch.blend scene first")
    for ob in objects:
        mesh = ob.data
        material = ob["wonder material"]
        mesh.calc_loop_triangles()
        transform = ob.matrix_world.to_3x3().inverted_safe().transposed()
        pigments = mesh.color_attributes["Seeded pigment"]
        base = len(vertices)
        normals = [v.normal for v in mesh.vertices]
        for loop, corner in zip(mesh.loops, mesh.corner_normals):
            normals[loop.vertex_index] = corner.vector
        for i, vertex in enumerate(mesh.vertices):
            p = ob.matrix_world @ vertex.co
            n = (transform @ normals[i]).normalized()
            rgb = pigments.data[i].color
            vertices.append(
                struct.pack(
                    "<3h3b4B",
                    *[round(v * 64) for v in (p.x, p.z, -p.y)],
                    *[round(v * 127) for v in (n.x, n.z, -n.y)],
                    *[round(min(1, max(0, c)) * 255) for c in rgb[:3]],
                    material,
                )
            )
        for poly in mesh.loop_triangles:
            indices.extend(base + i for i in poly.vertices)
        if material == 0:
            solids.extend(fit_collision(ob))
    data = bytearray(struct.pack("<4sIII", b"ARCH", len(vertices), len(indices), len(solids)))
    data.extend(b"".join(vertices))
    data.extend(struct.pack("<%dH" % len(indices), *indices))
    for r, p in solids:
        data.extend(struct.pack("<4f", p.x, p.z, -p.y, r))
    (ROOT / "assets/home-arch.bin").write_bytes(data)
    print(
        f"Arch: {len(vertices)} vertices, {len(indices) // 3} triangles, {len(solids)} fitted spheres, {len(data)} bytes"
    )


if not EXPORT_ONLY:
    make_geometry()
    scene.world = bpy.data.worlds.new("Atlantic light")
    scene.world.color = (0.20, 0.23, 0.27)
    bpy.ops.object.camera_add(location=(115, -718, 128))
    camera = bpy.context.object
    camera.rotation_euler = (Vector((-7, 0, 76)) - camera.location).to_track_quat("-Z", "Y").to_euler()
    camera.data.lens = 47
    camera.data.clip_end = 4000
    scene.camera = camera
    bpy.ops.object.light_add(type="SUN", location=(-430, -280, 400))
    sun = bpy.context.object
    sun.rotation_euler = (-sun.location).to_track_quat("-Z", "Y").to_euler()
    sun.data.energy = 2.7
    sun.data.angle = 0.14
    sun.data.color = (1, 0.92, 0.81)
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 24
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 720
    bpy.ops.object.select_all(action="DESELECT")
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == "VIEW_3D":
                space = area.spaces.active
                space.clip_end = 5000
                space.region_3d.view_distance = 510
                space.region_3d.view_location = (-15, 0, 64)
                space.region_3d.view_rotation = Vector((-0.1, 1, -0.14)).to_track_quat("-Z", "Y")
                space.shading.color_type = "VERTEX"
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "art/blender/home-arch.blend"), compress=True)
export()
