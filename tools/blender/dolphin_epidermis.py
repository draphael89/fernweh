"""Reproduce the two matched material views using Blender 5.2 on macOS.

From the repository root, use an existing output directory in both commands:

    blender -b --factory-startup --python-exit-code 1 --python tools/blender/dolphin.py -- --blend /path/Dolphin.blend --out /path/Dolphin.hero
    blender -b /path/Dolphin.blend --python-exit-code 1 --python tools/blender/dolphin_epidermis.py -- --out /path/study

The output directory receives four Cycles renders and the alternate material's
editable .blend with its baked tile packed inside. No external textures are needed.
"""
import argparse
import sys
import tempfile
from pathlib import Path

import bpy
import numpy as np
import MaterialX as mx
from MaterialX import PyMaterialXGenShader as sg, PyMaterialXRender as render
from MaterialX import PyMaterialXGenMsl as msl, PyMaterialXRenderMsl as metal
from mathutils import Vector

GRAPH = Path(__file__).with_suffix(".mtlx")
parser = argparse.ArgumentParser()
parser.add_argument("--out", type=Path, required=True)
args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
output = args.out.resolve()
output.mkdir(parents=True, exist_ok=True)


def bake_channels(doc):
    """Evaluate the graph on Metal in linear float, then pack its three data channels."""
    search = mx.getDefaultDataSearchPath()
    library = mx.createDocument()
    mx.loadLibraries(mx.getDefaultDataLibraryFolders(), search, library)
    doc.setDataLibrary(library)
    valid, message = doc.validate()
    if not valid:
        raise ValueError(message)
    generator = msl.MslShaderGenerator.create()
    context = sg.GenContext(generator)
    context.registerSourceCodeSearchPath(search)
    context.getOptions().shaderInterfaceType = sg.ShaderInterfaceType.SHADER_INTERFACE_REDUCED
    generator.registerTypeDefs(doc)
    generator.generate("open_pbr_surface_study", doc.getNode("Pelagic_epidermis"), context)
    channels = doc.getNodeGraph("Epidermis").getOutput("packed_channels")
    renderer = metal.MslRenderer.create(2048, 2048, render.BaseType.FLOAT)
    renderer.initialize()
    renderer.createProgram(generator.generate("skin_channels", channels, context))
    camera = renderer.getCamera()
    camera.setViewMatrix(mx.Matrix44.IDENTITY)
    camera.setProjectionMatrix(mx.Matrix44.IDENTITY)
    renderer.renderTextureSpace(mx.Vector2(0., 0.), mx.Vector2(1., 1.))
    image = renderer.captureImage(None).copy(3, render.BaseType.UINT8)
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "Epidermis.png"
        if not render.StbImageLoader.create().saveImage(mx.FilePath(str(path)), image, False):
            raise IOError("Could not write the MaterialX tile")
        packed = bpy.data.images.load(str(path))
        packed.colorspace_settings.name = "Non-Color"
        packed.pack()
        packed.filepath = "//Epidermis.png"
    return packed


def add_surface(mesh, material, graph):
    """Keep the original vertex pigment and mapped tissue parameters in Cycles."""
    uv = mesh.uv_layers.new(name="Epidermis • 12cm rest coordinates")
    x, y, z = np.array([p.co for p in mesh.vertices]).T
    coords = np.column_stack(((y + .096*z*z + .023*x*x)/.12, (z + .23*x)/.12))
    loops = np.empty(len(mesh.loops), np.int32)
    mesh.loops.foreach_get("vertex_index", loops)
    uv.data.foreach_set("uv", coords[loops].astype(np.float32).ravel())
    uv.active_render = True
    nt = material.node_tree
    shader = nt.nodes["Principled BSDF"]
    source = graph.getNode("Dolphin_surface")
    for name, socket in [("specular_ior", "IOR"), ("coat_weight", "Coat Weight"),
                         ("coat_roughness", "Coat Roughness"), ("coat_ior", "Coat IOR"),
                         ("subsurface_weight", "Subsurface Weight"), ("subsurface_radius", "Subsurface Scale")]:
        shader.inputs[socket].default_value = source.getInputValue(name)
    shader.inputs["Subsurface Radius"].default_value = list(source.getInputValue("subsurface_radius_scale"))

    def add_node(kind, name, location):
        node = nt.nodes.new(kind)
        node.name = node.label = name
        node.location = location
        return node

    link = nt.links.new
    shader.location = (640, 150)
    nt.nodes["Material Output"].location = (970, 150)
    nt.nodes["Attribute"].location = (-190, 420)
    nt.nodes["Color Attribute"].location = (180, 480)
    mapping = add_node("ShaderNodeUVMap", "Rest coordinates", (-830, 80))
    mapping.uv_map = uv.name
    texture = add_node("ShaderNodeTexImage", "MaterialX linear channels", (-635, 80))
    texture.image = bake_channels(graph)
    link(mapping.outputs[0], texture.inputs[0])
    split = add_node("ShaderNodeSeparateColor", "Film and ridge heights", (-360, 80))
    link(texture.outputs["Color"], split.inputs[0])
    film = add_node("ShaderNodeMath", "Wet film factor", (-125, 140))
    film.operation = "MULTIPLY_ADD"
    film.inputs[1].default_value = graph.getNode("Local_film_variation").getInputValue("in2")
    film.inputs[2].default_value = graph.getNode("Film_roughness_factor").getInputValue("in2")
    link(split.outputs["Red"], film.inputs[0])
    rough = add_node("ShaderNodeMath", "Anatomical roughness", (145, 160))
    rough.operation = "MULTIPLY"
    link(nt.nodes["Attribute"].outputs["Fac"], rough.inputs[0])
    link(film.outputs[0], rough.inputs[1])
    link(rough.outputs[0], shader.inputs["Roughness"])
    bump = add_node("ShaderNodeBump", "Epidermal relief", (145, -110))
    bump.inputs["Distance"].default_value = graph.getNode("Epidermal_ridge_normal").getInputValue("scale")
    link(split.outputs["Green"], bump.inputs["Height"])
    link(bump.outputs[0], shader.inputs["Normal"])


scene = bpy.context.scene
mesh = bpy.data.objects["Dolphin"].data
original = mesh.materials[0]
original.use_fake_user = True
candidate = original.copy()
candidate.name = "Pelagic epidermis · MaterialX"
graph = mx.createDocument()
mx.readFromXmlFile(graph, str(GRAPH))
add_surface(mesh, candidate, graph)
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 76
scene.cycles.seed = 14
scene.cycles.use_denoising = True
scene.frame_set(11)
scene.render.resolution_x, scene.render.resolution_y = 1240, 720
scene.render.resolution_percentage = 100
body = bpy.data.objects["Portrait · face and flank"]
# A ray through the marked shoulder on the full portrait fixes the macro view.
dx = (.434 - .5) * 36 / body.data.lens
dy = (.5 - .419) * 36 / body.data.lens * 720 / 1240
ray = body.matrix_world.to_quaternion() @ Vector((dx, dy, -1)).normalized()
found, hit, *_ = scene.ray_cast(bpy.context.evaluated_depsgraph_get(), body.location, ray)
if not found:
    raise RuntimeError("The portrait camera could not find the shoulder")
camera = bpy.data.cameras.new("Study · ridge detail")
detail = bpy.data.objects.new(camera.name, camera)
scene.collection.objects.link(detail)
detail.location = hit - ray*.53
detail.rotation_euler = (hit - detail.location).to_track_quat("-Z", "Y").to_euler()
camera.lens, camera.clip_start = 75, .001
for view, label, width, height in [(body, "body", 1240, 720), (detail, "patch", 820, 575)]:
    scene.camera = view
    scene.render.resolution_x, scene.render.resolution_y = width, height
    for surface, variant in [(original, "original"), (candidate, "pelagic")]:
        mesh.materials[0] = surface
        scene.render.filepath = str(output / f"{label}-{variant}.png")
        scene.render.image_settings.file_format = "PNG"
        scene.render.image_settings.color_mode = "RGB"
        bpy.ops.render.render(write_still=True)
scene.camera = body
scene.render.resolution_x, scene.render.resolution_y = 1500, 900
scene.render.filepath = "//Epidermis portrait.png"
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(output / "Pelagic epidermis.blend"), compress=True)
