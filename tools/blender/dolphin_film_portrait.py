"""Compare the existing dolphin with its mapped surface film under the same light.

First create coverage.png and roughness.png with dolphin_film_bake.py. Then run

    blender -b /path/Dolphin.blend --python-exit-code 1 \
      --python tools/blender/dolphin_film_portrait.py -- --out /path/study

The default project is reproducible with tools/blender/dolphin.py. The new
Blender scene contains both materials and the two packed native Substance maps.
"""
import argparse
from pathlib import Path
import sys

import bpy
import numpy as np
from mathutils import Vector

parser = argparse.ArgumentParser()
parser.add_argument('--out', type=Path, required=True)
args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:])
folder = args.out.resolve()
scene = bpy.context.scene
mesh = bpy.data.objects['Dolphin'].data
original = mesh.materials[0]
original.use_fake_user = True
# The reference variant uses the flat coat settings retained on the sockets.
# Current game scenes link two rest-space attributes over those defaults.
for socket in ('Coat Weight', 'Coat Roughness'):
    for link in list(original.node_tree.nodes['Principled BSDF'].inputs[socket].links):
        if link.from_node.type == 'ATTRIBUTE':
            original.node_tree.links.remove(link)
film = original.copy()
film.name = 'Dolphin · mapped water film'
nodes, links = film.node_tree.nodes, film.node_tree.links
shader = nodes['Principled BSDF']
# The bilateral atlas is symmetric across both flanks. The ventral and dorsal
# seams are borders, so neither end of the atlas wraps onto the other.
points = np.array([v.co for v in mesh.vertices])
x, length, z = points.T
u = (length + 2.45) / 5.1
v = .5 + np.arctan2(z, np.abs(x) + 1.e-8) / np.pi
mapping = mesh.uv_layers.new(name='Film · length and flank angle')
loops = np.empty(len(mesh.loops), dtype=np.int32)
mesh.loops.foreach_get('vertex_index', loops)
mapping.data.foreach_set('uv', np.column_stack((u, v))[loops].astype('f').ravel())

coords = nodes.new('ShaderNodeUVMap')
coords.label = 'Rostrum to tail · belly to crown'
coords.uv_map = mapping.name
coords.location = (-610, -80)
for index, (source, socket) in enumerate([('coverage', 'Coat Weight'), ('roughness', 'Coat Roughness')]):
    image = bpy.data.images.load(str(folder / (source + '.png')))
    image.colorspace_settings.name = 'Non-Color'
    image.name = 'Adobe CPU bake · ' + source
    image.pack()
    image.filepath = '//' + source + '.png'
    texture = nodes.new('ShaderNodeTexImage')
    texture.label = 'Native bake · ' + source
    texture.image = image
    texture.extension = 'EXTEND'
    texture.location = (-355, -100 - 270 * index)
    links.new(coords.outputs['UV'], texture.inputs['Vector'])
    links.new(texture.outputs['Color'], shader.inputs[socket])

scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 64
scene.cycles.seed = 913
scene.cycles.use_denoising = True
scene.frame_set(11)
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGB'
scene.render.resolution_percentage = 100
portrait = bpy.data.objects['Portrait · face and flank']
# Frame a second view through a fixed point on the cheek and forward shoulder.
ray = portrait.matrix_world.to_quaternion() @ Vector((.16 * 36 / portrait.data.lens, -.008 * 36 / portrait.data.lens, -1)).normalized()
hit, position, *_ = scene.ray_cast(bpy.context.evaluated_depsgraph_get(), portrait.location, ray)
if not hit:
    raise RuntimeError('Could not frame the face and shoulder')
lens = bpy.data.cameras.new('Film detail')
detail = bpy.data.objects.new('Film detail · near shoulder', lens)
scene.collection.objects.link(detail)
detail.location = position - ray * 3.1
detail.rotation_euler = ray.to_track_quat('-Z', 'Y').to_euler()
lens.lens, lens.clip_start = 58, .01

for camera, label, width, height in [(portrait, 'portrait', 1300, 730), (detail, 'detail', 1000, 550)]:
    scene.camera = camera
    scene.render.resolution_x, scene.render.resolution_y = width, height
    for material, variant in [(original, 'original'), (film, 'mapped')]:
        mesh.materials[0] = material
        scene.render.filepath = str(folder / f'{label}-{variant}.png')
        bpy.ops.render.render(write_still=True)

scene.camera = portrait
scene.render.resolution_x, scene.render.resolution_y = 1300, 730
scene.render.filepath = '//Wet-film portrait.png'
# Keep the authoring recipe with the editable scene when the atlas is shared.
for script in ('dolphin_film_bake.py', 'dolphin_film_portrait.py'):
    text = bpy.data.texts.new(script)
    text.write(Path(__file__).with_name(script).read_text())
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(folder / 'Dolphin wet film.blend'), compress=True)
