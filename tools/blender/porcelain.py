"""Shared palette, modelling tools and rig export for the Crossing.
One scene per run. Metres in game coordinates, Y up, facing down -Z.
"""
import argparse
import os
import sys
from math import sin, cos, pi, tau
from pathlib import Path

import bpy
from mathutils import Vector as V

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from hero_io import export

bpy.ops.wm.read_factory_settings(use_empty=True)

# Linear reflectances. The game adds moving light at the eye, the throat
# and the living tips of the tines. No painted highlights on the mask.
palette = [
    ('Night velvet', (.018, .026, .052), .78),
    ('Winter ruff', (.076, .105, .15), .66),
    ('Lunar porcelain', (.67, .59, .45), .41),
    ('Gilt', (.48, .259, .07), .24),
    ('Amber', (1., .52, .07), .19),
    ('Pupil', (.004, .004, .009), .12),
    ('Yew', (.21, .132, .078), .52),
    ('Vermilion', (.43, .042, .016), .55),
    ('Glacial blue', (.035, .36, .48), .21),
]
VELVET, RUFF, BONE, GOLD, SUN, BLACK, WOOD, RED, ICE = range(len(palette))
vertices, faces, slots, coats, weights, bones = [], [], [], [], [], []


def blender(p):
    return (-p[0], p[2], p[1])


def bone(name, head, tip, parent='body'):
    bones.append((name, blender(head), blender(tip), parent))
    return name


def rings(joint, material, rows, sides, point, shade=None):
    first = len(vertices)
    for i in range(rows + 1):
        t = i / rows
        group = joint(t) if callable(joint) else joint
        for j in range(sides):
            a = tau * j / sides
            p = point(t, a)
            vertices.append(blender(p))
            weights.append(group)
            q = shade(t, a) if shade else 1
            colour = palette[material][1]
            coats.append(tuple(c * q for c in colour) + (max(.38, min(1., .71 + p[1] * .105)),))
            if i:
                k = first + i * sides + j
                n = first + i * sides + (j + 1) % sides
                faces.append((k - sides, n - sides, n, k))
                slots.append(material)
    # Close the sections. No transparent cuts through a tusk in backlight.
    faces.extend([tuple(range(first + sides - 1, first - 1, -1)),
                  tuple(range(first + rows * sides, first + (rows + 1) * sides))])
    slots.extend([material, material])


def loft(joint, material, poles, steps=2, sides=10, ridge=0, shade=None, axis=(1, 0, 0)):
    """Sweep elliptical sections through a Catmull-Rom centreline. The
    transverse frame is carried along the tangent to keep curves untwisted."""
    n = (len(poles) - 1) * steps
    basis, centres = [], []
    for k in range(n + 1):
        i = min(k // steps, len(poles) - 2)
        t = k / steps - i
        a, b, c, d = [poles[max(0, min(len(poles)-1, i+j))] for j in (-1, 0, 1, 2)]
        def sample(x, y, z, w):
            return y + t * .5 * ((z - x) + t * ((2*x - 5*y + 4*z - w) + t * (3*(y-z) + w-x)))
        xyz = [sample(*v) for v in zip(a, b, c, d)]
        centres.append((V(xyz[:3]), max(.001, xyz[3]), max(.001, xyz[-1])))
    side = V(axis)
    for k, (p, width, depth) in enumerate(centres):
        tangent = (centres[min(n, k+1)][0] - centres[max(0, k-1)][0]).normalized()
        if abs(side.dot(tangent)) > .998:
            side = V((0, 1, 0)) if abs(tangent.y) < .95 else V((1, 0, 0))
        normal = tangent.cross(side).normalized()
        side = normal.cross(tangent).normalized()
        basis.append((p, side * width, normal * depth))

    def sample(t, a):
        p, u, v = basis[round(n*t)]
        return p + (u * cos(a) + v * sin(a)) * (1 + ridge * cos(5*a + t*2.8))
    rings(joint, material, n, sides, sample, shade)


def orb(joint, mat, p, r, sides=10, tilt=0):
    def sample(t, a):
        b = (t-.5) * (pi-.018)
        x, y, z = cos(b)*cos(a)*r[0], sin(b)*r[1], -cos(b)*sin(a)*r[2]
        return (p[0]+cos(tilt)*x-sin(tilt)*y, p[1]+sin(tilt)*x+cos(tilt)*y, p[2]+z)
    rings(joint, mat, max(4, sides//2), sides, sample)


def hoop(joint, mat, p, radii, tube, start=0, end=tau, segments=40, cant=0):
    def sample(t, a):
        b = start + (end-start)*t
        x, y, z = (radii[0] + tube*cos(a))*cos(b), (radii[1] + tube*cos(a))*sin(b), -tube*sin(a)
        return (p[0]+x, p[1]+y*cos(cant)-z*sin(cant), p[2]+y*sin(cant)+z*cos(cant))
    rings(joint, mat, segments, 6, sample)


def mix_bones(first, second, share):
    t = max(0., min(1., share))
    return {first: 1-t, second: t}


def mirror(s, poles):
    return [(x*s, *rest) for x, *rest in poles]


def finish(asset, title, camera=(6,-11,3.1), target=(0,-.3,2.8), reference=None):
    args = argparse.ArgumentParser()
    args.add_argument("--blend")
    args.add_argument("--out", default=str(HERE.parents[1] / 'assets' / (asset + '.hero')))
    options = args.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
    # The .blend is the editable, rigged character. .hero keeps four weights per
    # point and the same named hierarchy for the live pose in the renderer.
    scene = bpy.context.scene
    data = bpy.data.meshes.new("Velvet and porcelain")
    data.from_pydata(vertices, [], faces)
    data.update()
    animal = bpy.data.objects.new(title, data)
    scene.collection.objects.link(animal)
    for slot, (label, rgb, roughness) in enumerate(palette):
        material = bpy.data.materials.new(label)
        material.diffuse_color = (*rgb, 1)
        material.use_nodes = True
        shader = material.node_tree.nodes.get('Principled BSDF')
        shader.inputs['Base Color'].default_value = (*rgb, 1)
        shader.inputs['Roughness'].default_value = roughness
        if slot in (SUN, ICE):
            shader.inputs['Emission Color'].default_value = (*rgb, 1)
            shader.inputs['Emission Strength'].default_value = 2.4
        if label == 'Gilt':
            shader.inputs['Metallic'].default_value = .84
        data.materials.append(material)
    for poly, mat in zip(data.polygons, slots):
        poly.material_index = mat
        poly.use_smooth = mat not in (GOLD, SUN)
    col = data.color_attributes.new(name='Col', type='FLOAT_COLOR', domain='POINT')
    for i, colour in enumerate(coats):
        col.data[i].color = colour
    rig = bpy.data.armatures.new(title + " · skeleton")
    arm = bpy.data.objects.new(title + " · pose", rig)
    scene.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    for name, p, q, parent in bones:
        joint = rig.edit_bones.new(name)
        joint.head = p
        joint.tail = q
        if parent:
            joint.parent = rig.edit_bones[parent]
    bpy.ops.object.mode_set(mode='OBJECT')
    groups = {name: animal.vertex_groups.new(name=name) for name, *_ in bones}
    for i, group in enumerate(weights):
        for name, weight in (group if isinstance(group,dict) else {group: 1.0}).items():
            if weight > 0:
                groups[name].add([i], weight, 'REPLACE')
    animal.parent = arm
    animal.modifiers.new('Crown and limbs', 'ARMATURE').object = arm
    rig.display_type = 'STICK'
    bpy.context.view_layer.update()
    export(options.out, animal, arm, asset)
    if options.blend:
        if reference is not None:
            reference(arm)
        scene.world = bpy.data.worlds.new('Dusk')
        scene.world.color = (.028, .045, .085)
        def aim(obj, at):
            obj.rotation_euler = (V(at) - obj.location).to_track_quat('-Z','Y').to_euler()
        def light(label, where, colour, power, diameter):
            lamp = bpy.data.lights.new(label, 'AREA')
            lamp.energy, lamp.color, lamp.size = power, colour, diameter
            obj = bpy.data.objects.new(label, lamp)
            scene.collection.objects.link(obj)
            obj.location = where
            aim(obj, target)
        light('Low sun',(-5,-5,6), (1,.72,.48),1200,4)
        light('Rim',(2,3,5),(.52,.81,1),1250,3.5)
        light('Fill',(5,-6,4),(.43,.63,1),540,4)
        bpy.ops.object.camera_add(location=camera)
        scene.camera = bpy.context.object
        scene.camera.data.lens = 40
        aim(scene.camera,target)
        for area in bpy.context.screen.areas:
            if area.type == 'VIEW_3D':
                area.spaces.active.overlay.show_overlays = False
                area.spaces.active.shading.color_type = 'MATERIAL'
                area.spaces.active.region_3d.view_perspective = 'CAMERA'
        bpy.context.preferences.filepaths.save_version = 0
        scene.render.engine = 'CYCLES'
        scene.cycles.samples = 12
        scene.render.resolution_x = 1400
        scene.render.resolution_y = 1024
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(options.blend), compress=True)
