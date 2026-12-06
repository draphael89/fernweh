"""Check the saved artist scene, including the evaluated Geometry Nodes pose.

blender -b art/blender/choir-ridge.blend --python-exit-code 1 -P tools/choir-ridge-blend-check.py
"""
import bpy
import numpy as np

scene = bpy.context.scene
assert scene.camera and scene.render.fps == 24
assert not bpy.data.libraries
assert not any(image.filepath and not image.packed_file for image in bpy.data.images)

parts = []
for obj in scene.objects:
    if obj.type != 'MESH' or 'Axial distance' not in obj.data.attributes:
        continue
    keys = obj.data.shape_keys.key_blocks
    # A nonzero reference key applies the authored lift twice under the modifier.
    assert keys[1].value == 0 and any(mod.type == 'NODES' for mod in obj.modifiers), obj.name
    size = len(obj.data.vertices)
    axial = np.empty(size, np.float32)
    obj.data.attributes['Axial distance'].data.foreach_get('value', axial)
    basis = np.empty((size, 3), np.float32)
    keys[0].data.foreach_get('co', basis.ravel())
    parts.append((obj, basis, axial < 151, (axial > 372) & (axial < 425)))
assert parts

for frame in (1, 102, 222, 349):
    scene.frame_set(frame)
    graph = bpy.context.evaluated_depsgraph_get()
    peak = [0.0, 0.0]
    for obj, basis, shoulder, crown in parts:
        evaluated = np.empty_like(basis)
        obj.evaluated_get(graph).data.vertices.foreach_get('co', evaluated.ravel())
        travel = np.linalg.norm(evaluated - basis, axis=1)
        for k, region in enumerate((shoulder, crown)):
            peak[k] = max(peak[k], float(travel[region].max(initial=0)))
    print(f'Frame {frame}: shoulder {peak[0]:.3f} m, crown {peak[1]:.3f} m')
    if frame in (1, 349):
        assert max(peak) < .005
    elif frame == 102:
        assert peak[0] > 1 and peak[1] < .005
    else:
        assert peak[0] < 2 and peak[1] > 25
