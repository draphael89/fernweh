"""Build editable Macrocystis growth forms and the indexed meshes used by Fernweh.

blender -b -P tools/blender/giant_kelp.py -- --asset assets/giant-kelp.bin --blend Kelp.blend --portrait Kelp.png
"""

import argparse
import math
from pathlib import Path
import random
import struct
import sys

import bpy
from mathutils import Vector

TAU = math.tau
UP = Vector((0, 0, 1))


def axis(angle):
    return Vector((math.cos(angle), math.sin(angle), 0))


def mesh_form(seed, stems, coarse):
    rng = random.Random(seed)
    vertices, faces, properties, materials = [], [], [], []

    def vertex(p, material, length, across):
        vertices.append(tuple(p))
        properties.append((material, length, across))
        return len(vertices) - 1

    def quad(a, b, c, d, mat):
        faces.extend([(a, b, c), (a, c, d)])
        materials.extend((mat, mat))

    def tube(points, radii, sides, mat):
        last = []
        for i, p in enumerate(points):
            t = i / (len(points) - 1)
            tangent = (
                points[min(i + 1, len(points) - 1)] - points[max(i - 1, 0)]
            ).normalized()
            side = tangent.cross(Vector((0, 1, 0))).normalized()
            other = tangent.cross(side)
            ring = [
                vertex(
                    p
                    + radii[i]
                    * (
                        side * math.cos(TAU * n / sides)
                        + other * math.sin(TAU * n / sides)
                    ),
                    mat,
                    t,
                    n / sides,
                )
                for n in range(sides)
            ]
            for k in range(sides):
                if last:
                    j = (k + 1) % sides
                    quad(last[k], last[j], ring[j], ring[k], mat)
            last = ring

    # The holdfast forks into tapering haptera which cup the rock.
    for i in range(11):
        direction = i * 2.4 + rng.uniform(-0.4, 0.4)
        reach = rng.uniform(0.69, 1.75)
        bend = rng.uniform(-0.4, 0.4)
        for fork in [0] if coarse else [-1, 1]:
            ts = [t / 4 for t in range(5)]
            points = [
                axis(direction + bend * t + fork * max(0, t - 0.45) * 0.43) * reach * t
                + UP * (0.12 + 0.51 * math.sin(t * math.pi) - 0.13 * t)
                for t in ts
            ]
            tube(points, [0.135 * (1.04 - t) for t in ts], 4, 0)

    for stem in range(stems):
        bearing = TAU * stem / stems + rng.uniform(-0.5, 0.5)
        height = rng.uniform(15.4, 20.4) if stem else 21
        swing = rng.uniform(1.6, 4.1)
        lay = rng.uniform(6.3, 11.0)
        phase = rng.uniform(0, TAU)

        def stipe(t):
            splay = axis(bearing + 0.51 * math.sin(4 * t + phase)) * (swing * t**0.8)
            curl = axis(bearing + 1.45) * (
                0.66 * math.sin(5.6 * t + phase) * math.sin(t * math.pi)
            )
            # The high stem is held up by floats and turns down-current at the top.
            return (
                splay
                + curl
                + Vector(
                    (
                        lay * t**3.6,
                        0.45 * math.sin(4.8 * t) * t,
                        height * (1 - (1 - t) ** 1.75),
                    )
                )
            )

        ts = [i / (12 if coarse else 25) for i in range((12 if coarse else 25) + 1)]
        tube(
            [stipe(t) for t in ts],
            [0.136 * (1 - t) ** 0.83 + 0.043 for t in ts],
            4 if coarse else 7,
            1,
        )
        nodes = rng.randint(19, 26)
        for k in range(nodes):
            t = 1 - (1 - (k + rng.uniform(0.34, 0.78)) / nodes) ** 1.46
            p = stipe(t)
            az = bearing + k * 2.40 + rng.uniform(-0.48, 0.48)
            extent = rng.uniform(1.72, 3.83) * (
                0.72 + 0.64 * math.sin(math.pi * t * 0.70)
            )
            breadth = rng.uniform(0.21, 0.42) * (
                0.84 + 0.4 * math.sin(math.pi * t * 0.72)
            )
            turn = rng.uniform(-1.16, 1.16)
            pitch = rng.uniform(0.22, 0.82)
            twist = rng.uniform(-1.53, 1.53)
            ripple = rng.random() * TAU
            neck = rng.uniform(0.34, 0.50)
            if coarse and k % 3 == 1:
                continue
            tangent = (axis(az) * 0.67 + UP * 0.74).normalized()
            # A pear-shaped pneumatocyst sits between the stem and each lamina.
            bulb_length = [0, 0.22, 0.61, 0.85, 1] if not coarse else [0, 0.58, 1]
            widths = (
                [0.033, 0.093, 0.137, 0.082, 0.036]
                if not coarse
                else [0.035, 0.123, 0.035]
            )
            tube(
                [p + tangent * neck * b for b in bulb_length],
                widths,
                4 if coarse else 6,
                2,
            )
            base = p + tangent * neck
            last = []
            rows = 5 if coarse else 8
            cols = [-1, 0, 1] if coarse else [-1, -0.46, 0, 0.46, 1]
            for i in range(rows + 1):
                u = i / rows
                forward = axis(az + turn * u)
                mid = (
                    base
                    + forward * (extent * u * (0.69 + 0.31 * u))
                    + UP
                    * (extent * (pitch * u - 0.90 * u * u + 0.09 * math.sin(u * 4.1)))
                )
                side = axis(az + turn * u + math.pi / 2) * math.cos(
                    twist * (0.25 + u)
                ) + UP * math.sin(twist * (0.25 + u))
                width = breadth * (
                    math.sin(u * math.pi) ** 0.67 * (1.13 - 0.27 * u)
                    + 0.072 * (1 - u)
                    + 0.015
                )
                ring = []
                for v in cols:
                    teeth = math.sin(u * 22.0 + ripple + v * 1.4)
                    margin = 1 + 0.12 * teeth * abs(v)
                    cupping = 0.19 * width * abs(v) ** 1.25
                    furrow = (0.16 + 0.26 * teeth) * width * abs(v) ** 2.7
                    ring.append(
                        vertex(
                            mid + side * (v * width * margin) + UP * (cupping + furrow),
                            3,
                            u,
                            (v + 1) * 0.5,
                        )
                    )
                if last:
                    for j in range(len(cols) - 1):
                        quad(last[j], ring[j], ring[j + 1], last[j + 1], 3)
                last = ring

    data = bpy.data.meshes.new(
        f"Giant kelp {seed}" + (" · distant" if coarse else " · sculpt")
    )
    data.from_pydata(vertices, [], faces)
    data.update()
    uv = data.uv_layers.new(name="Lamina")
    for poly, mat in zip(data.polygons, materials):
        poly.material_index = mat
        poly.use_smooth = True
        for corner in poly.loop_indices:
            _, u, v = properties[data.loops[corner].vertex_index]
            uv.data[corner].uv = (u, v)
    return data, properties


def export_form(data, properties):
    packed = bytearray()
    for v, (material, along, across) in zip(data.vertices, properties):
        x, y, z = v.co
        nx, ny, nz = v.normal
        packed.extend(
            struct.pack(
                "<hhhbbbBBB",
                round(x * 512),
                round(z * 512),
                round(-y * 512),
                round(nx * 127),
                round(nz * 127),
                round(-ny * 127),
                material,
                round(along * 255),
                round(across * 255),
            )
        )
    for poly in data.polygons:
        packed.extend(struct.pack("<3H", *poly.vertices))
    return struct.pack("<II", len(data.vertices), len(data.polygons) * 3) + packed


def material(name, color, rough, leaf=False):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1)
    mat.use_nodes = True
    tree = mat.node_tree
    bs = tree.nodes.get("Principled BSDF")
    bs.inputs["Base Color"].default_value = (*color, 1)
    bs.inputs["Roughness"].default_value = rough
    if leaf:
        uv = tree.nodes.new("ShaderNodeTexCoord")
        split = tree.nodes.new("ShaderNodeSeparateXYZ")
        tree.links.new(uv.outputs["UV"], split.inputs[0])
        ramp = tree.nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].color = (0.39, 0.225, 0.039, 1)
        ramp.color_ramp.elements[1].color = (0.42, 0.275, 0.048, 1)
        for where, c in [
            (0.13, (0.20, 0.131, 0.025, 1)),
            (0.45, (0.105, 0.109, 0.016, 1)),
            (0.5, (0.37, 0.24, 0.05, 1)),
            (0.56, (0.12, 0.115, 0.02, 1)),
            (0.86, (0.25, 0.165, 0.028, 1)),
        ]:
            ramp.color_ramp.elements.new(where).color = c
        tree.links.new(split.outputs["Y"], ramp.inputs[0])
        tree.links.new(ramp.outputs["Color"], bs.inputs["Base Color"])
        trans = tree.nodes.new("ShaderNodeBsdfTranslucent")
        tree.links.new(ramp.outputs["Color"], trans.inputs[0])
        mix = tree.nodes.new("ShaderNodeMixShader")
        mix.inputs[0].default_value = 0.32
        tree.links.new(bs.outputs[0], mix.inputs[1])
        tree.links.new(trans.outputs[0], mix.inputs[2])
        tree.links.new(mix.outputs[0], tree.nodes.get("Material Output").inputs[0])
    return mat


def aim(obj, p):
    obj.rotation_euler = (Vector(p) - obj.location).to_track_quat("-Z", "Y").to_euler()


def animate_current(obj, phase):
    """Move shared crowns in the tide with the holdfast and lower stipes anchored."""
    obj.shape_key_add(name="Still water")
    for step, name in enumerate(["Ocean surge", "Returning swell"]):
        key = obj.shape_key_add(name=name)
        key.slider_min = -1
        for point in key.data:
            z = point.co.z
            weight = max(z / 21.0, 0) ** 2
            wave = z * 0.17 + phase + step * 1.5
            point.co.x += weight * (0.82 if step == 0 else 0.41) * math.cos(wave)
            point.co.y += weight * (0.31 if step == 0 else 0.48) * math.sin(wave)
        for frame in [1, 33, 65, 97, 129]:
            key.value = math.sin((frame - 1) * TAU / 128 + phase + step * math.pi / 2)
            key.keyframe_insert(data_path="value", frame=frame)


def rocky_shelf():
    rng = random.Random(159)
    shelf = material("Shelf · mossy basalt", (0.052, 0.081, 0.055), 0.89)
    tree = shelf.node_tree
    surf = tree.nodes.get("Principled BSDF")
    noise = tree.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 6
    noise.inputs["Detail"].default_value = 3.8
    coords = tree.nodes.new("ShaderNodeTexCoord")
    tree.links.new(coords.outputs["Object"], noise.inputs[0])
    ramp = tree.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (0.025, 0.047, 0.031, 1)
    ramp.color_ramp.elements[1].color = (0.103, 0.131, 0.091, 1)
    tree.links.new(noise.outputs["Fac"], ramp.inputs[0])
    tree.links.new(ramp.outputs["Color"], surf.inputs["Base Color"])
    bump = tree.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.23
    bump.inputs["Distance"].default_value = 0.10
    tree.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    tree.links.new(bump.outputs["Normal"], surf.inputs["Normal"])
    bpy.ops.mesh.primitive_plane_add(size=210, location=(0, 26, -0.12))
    bpy.context.object.name = "Basalt shelf"
    bpy.context.object.data.materials.append(shelf)
    # Scattered boulders and a distant broken bank beneath the crowns.
    for i in range(43):
        x, y = rng.uniform(-35, 35), rng.uniform(-3, 68)
        if i >= 34:
            x, y = rng.uniform(-62, 62), rng.uniform(52, 70)
        size = rng.uniform(0.5, 2.2) if i < 34 else rng.uniform(5, 10)
        bpy.ops.mesh.primitive_ico_sphere_add(
            subdivisions=2, radius=1, location=(x, y, -0.25 * size)
        )
        rock = bpy.context.object
        rock.name = f"Shelf stone · {i + 1:02d}"
        for v in rock.data.vertices:
            v.co *= rng.uniform(0.82, 1.2)
        rock.scale = (
            rng.uniform(1.3, 2.4) * size,
            rng.uniform(0.9, 1.8) * size,
            rng.uniform(0.42, 0.74) * size,
        )
        rock.rotation_euler[2] = rng.uniform(-math.pi, math.pi)
        rock.data.materials.append(shelf)
        for face in rock.data.polygons:
            face.use_smooth = True


def gallery(forms):
    scene = bpy.context.scene
    banks = [
        (-7, 1, 0, 1.04, -0.3),
        (8, 5, 1, 0.95, -2.4),
        (-3, 8, 2, 0.91, 0.9),
        (3, 14, 0, 1.16, -2.65),
        (-11, 13, 1, 0.88, 0.65),
        (-13, 23, 2, 1.12, -0.86),
        (11, 19, 2, 1.05, 2.1),
        (0, 23, 0, 1.06, -1.5),
        (16, 10, 1, 1.02, 2.5),
    ]
    for i, (x, y, k, size, turn) in enumerate(banks):
        ob = bpy.data.objects.new(
            ["Amber tangle", "Split crown", "Arched canopy"][k] + f" · {i + 1:02d}",
            forms[k],
        )
        bpy.context.collection.objects.link(ob)
        ob.location = (x, y, 0)
        ob.rotation_euler[2] = turn
        ob.scale = (size,) * 3
        if i < 3:
            animate_current(ob, i * 0.72)
    scene.frame_end = 129
    scene.frame_set(21)
    rocky_shelf()
    fog = bpy.data.materials.new("Coastal water")
    fog.use_nodes = True
    vol = fog.node_tree.nodes.new("ShaderNodeVolumePrincipled")
    vol.inputs["Density"].default_value = 0.0044
    vol.inputs["Color"].default_value = (0.3, 0.73, 0.70, 1)
    vol.inputs["Anisotropy"].default_value = 0.32
    out = fog.node_tree.nodes.get("Material Output")
    fog.node_tree.links.remove(out.inputs["Surface"].links[0])
    fog.node_tree.links.new(vol.outputs["Volume"], out.inputs["Volume"])
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 33, 13))
    bpy.context.object.name = "Coastal water · light scattering"
    bpy.context.object.dimensions = (113, 126, 29)
    bpy.context.object.data.materials.append(fog)
    bpy.context.object.display_type = "WIRE"
    scene.world.use_nodes = True
    sky = scene.world.node_tree.nodes.get("Background")
    sky.inputs["Color"].default_value = (0.014, 0.084, 0.112, 1)
    sky.inputs["Strength"].default_value = 0.47

    def area(name, pos, target, power, color, size):
        data = bpy.data.lights.new(name, "AREA")
        data.energy = power
        data.shape = "DISK"
        data.size = size
        data.color = color
        ob = bpy.data.objects.new(name, data)
        bpy.context.collection.objects.link(ob)
        ob.location = pos
        aim(ob, target)

    area("Sun window", (-2, 12, 26), (0, 0, 4), 12400, (1, 0.80, 0.50), 6)
    area("Surface wash", (6, -3, 24), (2, 4, 6), 8900, (0.50, 0.85, 1), 9)
    area("Blue ambient", (-2, -12, 11), (0, 12, 8), 4200, (0.34, 0.64, 0.77), 13)
    cam = bpy.data.cameras.new("Inside the grove")
    ob = bpy.data.objects.new("Inside the grove", cam)
    scene.collection.objects.link(ob)
    ob.location = (-0.8, -12, 6.8)
    aim(ob, (-1, 6, 12))
    cam.lens = 20
    scene.camera = ob
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 1360
    scene.render.resolution_y = 860
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "AgX"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--asset", type=Path, required=True)
    parser.add_argument("--blend", type=Path, required=True)
    parser.add_argument("--portrait", type=Path)
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1 :])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.world = bpy.data.worlds.new("Pacific water")
    palette = [
        material("Holdfast · umber", (0.14, 0.072, 0.020), 0.61),
        material("Stipe · lamp olive", (0.19, 0.125, 0.03), 0.42),
        material("Pneumatocyst · honey", (0.38, 0.23, 0.055), 0.29),
        material("Lamina · translucent amber", (0.22, 0.15, 0.03), 0.37, True),
    ]
    grown = []
    models = []
    for seed, stems in [(71, 3), (214, 3), (538, 2)]:
        variants = []
        for coarse in [False, True]:
            data, props = mesh_form(seed, stems, coarse)
            for m in palette:
                data.materials.append(m)
            variants.append(export_form(data, props))
            if coarse:
                bpy.data.meshes.remove(data)
            else:
                grown.append(data)
        models.append(variants)
    args.asset.write_bytes(b"KELP" + b"".join(form for pair in models for form in pair))
    gallery(grown)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(args.blend.resolve()))
    if args.portrait:
        bpy.context.scene.render.filepath = str(args.portrait.resolve())
        bpy.ops.render.render(write_still=True)


main()
