"""Bake the fused skeleton of one Acropora palmata colony into the reef instancer."""
import argparse
import base64
import math
from pathlib import Path
import random
import struct
import sys

import bpy
import bmesh
from mathutils import Vector

parser = argparse.ArgumentParser()
parser.add_argument("--mesh", type=Path, required=True)
args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
rng = random.Random(149)
bpy.ops.wm.read_factory_settings(use_empty=True)
field = bpy.data.metaballs.new("Elkhorn colony")
field.resolution = field.render_resolution = 0.065
field.threshold = 0.56
colony = bpy.data.objects.new("Elkhorn", field)
bpy.context.collection.objects.link(colony)
tips = []


def tissue(center, direction, width, thickness, length):
    blob = field.elements.new(type="ELLIPSOID")
    blob.co = center
    blob.radius = 1.0
    blob.size_x, blob.size_y, blob.size_z = width, thickness, length
    blob.rotation = direction.to_track_quat("Z", "Y")


def branch(start, angle, length, width, depth):
    # Broad palms ascend, then fork and spread along the same growth plane.
    horizontal = rng.uniform(0.62, 1.04)
    slope = rng.uniform(0.46, 0.80) if depth else rng.uniform(0.27, 0.72)
    drift = rng.uniform(-0.32, 0.32)
    previous = start
    for j in range(1, 7):
        t = j / 6
        direction = angle + drift * t
        end = start + Vector((math.cos(direction) * length * horizontal * t,
                              math.sin(direction) * length * horizontal * t,
                              length * (slope*t + 0.12*t*t)))
        axis = end - previous
        taper = (0.94 + 0.15*math.sin(math.pi*t)) * (1-0.33*t if depth==0 else 1)
        tissue((previous+end)*0.5, axis, width*taper,
               width*(0.37 if depth==0 else 0.53)*taper, 0.22+axis.length*0.93)
        previous = end
    if depth == 0:
        tips.append(previous)
        return
    for sign in (-1, 1):
        branch(previous, direction+sign*rng.uniform(0.39, 0.68),
               length*rng.uniform(0.53, 0.83), width*rng.uniform(0.53, 0.71), depth-1)


up = Vector((0, 0, 1))
tissue(Vector((0, 0, 0.03)), up, 0.71, 0.66, 0.56)
for i in range(5):
    a = i * 2.39996
    base = Vector((0.18*math.cos(a), 0.18*math.sin(a), 0.12))
    branch(base, a, rng.uniform(0.81, 1.10), rng.uniform(0.22, 0.31), 2)
bpy.context.view_layer.objects.active = colony
colony.select_set(True)
bpy.ops.object.convert(target="MESH")
model = bpy.context.object
# Tiny isolated isosurfaces can occur at the tip of a metaball. Retain the one
# connected colony so a close swim never reveals floating fragments.
edit = bmesh.new()
edit.from_mesh(model.data)
unseen = set(edit.verts)
parts = []
while unseen:
    front = [unseen.pop()]
    component = []
    while front:
        v = front.pop()
        component.append(v)
        for edge in v.link_edges:
            other = edge.other_vert(v)
            if other in unseen:
                unseen.remove(other)
                front.append(other)
    parts.append(component)
parts.sort(key=len, reverse=True)
bmesh.ops.delete(edit, geom=[v for part in parts[1:] for v in part], context="VERTS")
edit.to_mesh(model.data)
edit.free()
simplify = model.modifiers.new("Game mesh", "DECIMATE")
simplify.ratio = min(1.0, 2300 / max(1, len(model.data.polygons)))
bpy.ops.object.modifier_apply(modifier=simplify.name)
mesh = model.data
mesh.calc_loop_triangles()
data = bytearray()
positions = []
for v in mesh.vertices:
    x, y, z = v.co
    tip = min((v.co - t).length for t in tips)
    growth = max(0.0, min(1.0, (0.34-tip)/0.24))
    # Blender Z-up to Fernweh Y-up. The last byte follows the living growing rims.
    nx, ny, nz = v.normal
    positions.append((round(x*4096), round(z*4096), round(-y*4096)))
    data.extend(struct.pack("<hhhBbbb", *positions[-1], round(255*growth),
                            round(nx*127), round(nz*127), round(-ny*127)))
triangles = 0
for t in mesh.loop_triangles:
    a, b, c = (Vector(positions[i]) for i in t.vertices)
    if (b-a).cross(c-a).length_squared == 0:
        continue
    data.extend(struct.pack("<HHH", *t.vertices))
    triangles += 1
args.mesh.write_text("// Generated with tools/blender/elkhorn.py. Quantized positions, tip pigment, smooth normals, then triangle indices.\n"
                     f"export const vertexCount = {len(mesh.vertices)};\n"
                     "export const elkhorn = '" + base64.b64encode(data).decode() + "';\n")
print(f"{len(mesh.vertices)} vertices, {triangles} triangles")
