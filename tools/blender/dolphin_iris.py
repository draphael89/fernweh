"""Iris opening controls for the game and editable Blender eye material.

The curved operculum divides the bright-water pupil into two lateral openings.
The signed contours are nested so the opening grows continuously into an oval.
"""
import math

MID = .47
PIGMENT = (.30, .158, .055)


def opening(x, y):
    hole = math.hypot(abs(x)-.51, y-.045)-.092
    edge = min(.54, abs(x))
    arc_y = -.24+.285*(edge/.51)**2
    curve = min(hole, math.hypot(max(0.,abs(x)-.54), (y-arc_y)*.90)-.13)
    oval = min(curve, math.hypot(x/.78,(y+.015)/.72)-1.)
    if hole <= 0:
        return 0.
    if oval >= 0:
        return 1.
    if curve < 0:
        return MID*hole/(hole-curve)
    return MID+(1.-MID)*curve/(curve-oval)


def material(mat, base, bsdf):
    """Reconstruct the change from the medium-light Col layer used by static exports."""
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    def node(kind, label, x, y):
        n = nodes.new(kind)
        n.label = label
        n.location = (x,y)
        return n
    field = node('ShaderNodeAttribute','Iris opening threshold',-920,100)
    field.attribute_name = 'CoatCoverage'
    tone = node('ShaderNodeAttribute','Amber fibre strength',-920,-250)
    tone.attribute_name = 'CoatRoughness'
    control = node('ShaderNodeValue','Dark adaptation · 0 bright / 1 dark',-920,380)
    control.name = 'Dark adaptation'
    control.outputs[0].default_value = MID
    def edge(darkness, threshold, x, y):
        subtract = node('ShaderNodeMath','Opening minus adaptation',x,y)
        subtract.operation = 'SUBTRACT'
        links.new(threshold,subtract.inputs[0])
        if isinstance(darkness,float):
            subtract.inputs[1].default_value = darkness
        else:
            links.new(darkness,subtract.inputs[1])
        ramp = node('ShaderNodeMapRange','Iris fibres at pupil edge',x+185,y)
        ramp.interpolation_type = 'SMOOTHSTEP'
        ramp.inputs['From Min'].default_value = -.032
        ramp.inputs['From Max'].default_value = .032
        links.new(subtract.outputs[0],ramp.inputs['Value'])
        return ramp.outputs[0]
    actual = edge(control.outputs[0],field.outputs['Fac'],-675,400)
    reference = node('ShaderNodeAttribute','Painted iris beneath the glass',-215,-100)
    reference.attribute_name = 'PaintedIris'
    difference = node('ShaderNodeMath','Change from painted aperture',-245,360)
    difference.operation = 'SUBTRACT'

    strength = node('ShaderNodeMapRange','Recover iris fibre pigment',-620,-230)
    strength.inputs['From Min'].default_value = .60
    strength.inputs['From Max'].default_value = .95
    links.new(tone.outputs['Fac'],strength.inputs['Value'])
    product = node('ShaderNodeMath','Moving iris',0,200)
    product.operation = 'MULTIPLY'
    links.new(actual,product.inputs[0])
    links.new(strength.outputs[0],product.inputs[1])
    links.new(product.outputs[0],difference.inputs[0])
    links.new(reference.outputs['Fac'],difference.inputs[1])
    difference.location = (155,375)
    scale = node('ShaderNodeVectorMath','Honey and umber',180,200)
    scale.operation = 'SCALE'
    scale.inputs[0].default_value = PIGMENT
    links.new(difference.outputs[0],scale.inputs['Scale'])
    add = node('ShaderNodeVectorMath','Painted cornea and adaptive iris',400,60)
    add.operation = 'ADD'
    links.new(scale.outputs[0],add.inputs[0])
    links.new(base,add.inputs[1])
    bsdf.location = (645,100)
    links.new(add.outputs[0],bsdf.inputs['Base Color'])


def detail_camera(scene):
    import bpy
    from mathutils import Vector
    deps = bpy.context.evaluated_depsgraph_get()
    original = bpy.data.objects['Dolphin']
    obj = original.evaluated_get(deps)
    mesh = obj.to_mesh()
    try:
        indices = {v for p in mesh.polygons if p.material_index == 1 for v in p.vertices}
        pts = [obj.matrix_world @ mesh.vertices[v].co for v in indices if mesh.vertices[v].co.x < 0]
        middle = sum(pts,Vector())/len(pts)
    finally:
        obj.to_mesh_clear()
    cam = bpy.data.cameras.new('Eye · iris detail')
    camera = bpy.data.objects.new(cam.name,cam)
    scene.collection.objects.link(camera)
    camera.location = middle + Vector((-.49,-.09,.064))
    camera.rotation_euler = (middle-camera.location).to_track_quat('-Z','Y').to_euler()
    cam.lens, cam.clip_start = 66, .015
    return camera


if __name__ == '__main__':
    # blender -b art/blender/dolphin.blend -P tools/blender/dolphin_iris.py -- /path/to/stills
    import sys
    from pathlib import Path
    import bpy
    folder = Path(sys.argv[sys.argv.index('--')+1])
    folder.mkdir(parents=True,exist_ok=True)
    scene = bpy.context.scene
    scene.camera = bpy.data.objects.get('Eye · iris detail') or detail_camera(scene)
    scene.cycles.samples = 32
    scene.cycles.seed = 42
    scene.render.resolution_x, scene.render.resolution_y = 840, 520
    scene.render.resolution_percentage = 100
    control = bpy.data.materials['Eye'].node_tree.nodes['Dark adaptation']
    for state, intensity in [('bright',.055), ('twilight',MID), ('deep',.94)]:
        control.outputs[0].default_value = intensity
        scene.render.filepath = str(folder/(state+'.png'))
        bpy.ops.render.render(write_still=True)
