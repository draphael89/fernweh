"""Package the final portrait comparison as a posed OpenUSD asset in Blender 5.2.

blender -b '/path/Dolphin wet film.blend' --python-exit-code 1 \
    --python tools/blender/dolphin_portrait_usdz.py -- --out '/path/Dolphin portrait.usdz'

Select /Portrait{wetFilm=authored} for the original skin, or mapped for the
Substance wet film. Both share a sculpt, skin pigment, cornea, lights and three
cameras. /Portrait/PortraitCamera and /Portrait/ShoulderCamera match the study.
"""
import argparse
from pathlib import Path
import sys
import tempfile
import zipfile

import bpy
from pxr import Gf, Sdf, Usd, UsdGeom, UsdLux, UsdRender, UsdShade, UsdUtils

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from dolphin_usd_look import author_material, check_shader_types


def film_maps(material, directory):
    """Keep the original baked PNG bytes, linear data and UV choice from Blender."""
    maps = {}
    principled = material.node_tree.nodes['Principled BSDF']
    directory.mkdir()
    for name, socket in [('coverage', 'Coat Weight'), ('roughness', 'Coat Roughness')]:
        texture = principled.inputs[socket].links[0].from_node
        uv = texture.inputs['Vector'].links[0].from_node.uv_map
        image = texture.image
        if not image.packed_file or image.colorspace_settings.name != 'Non-Color':
            raise ValueError(f'{socket} needs the packed, non-color baked mask')
        path = directory / (name + '.png')
        data = image.packed_file.data
        if not data.startswith(b'\x89PNG\r\n\x1a\n'):
            raise ValueError(f'{image.name} is not a packed PNG')
        path.write_bytes(data)
        maps[name] = (path, uv)
    return maps


def freeze_study(scene):
    scene.frame_set(11)
    dolphin = bpy.data.objects['Dolphin']
    depsgraph = bpy.context.evaluated_depsgraph_get()
    posed = bpy.data.meshes.new_from_object(dolphin.evaluated_get(depsgraph), depsgraph=depsgraph, preserve_all_data_layers=True)
    world = dolphin.matrix_world.copy()
    rig = dolphin.parent
    dolphin.parent = None
    dolphin.matrix_world = world
    dolphin.modifiers.clear()
    dolphin.data = posed
    dolphin.vertex_groups.clear()
    bpy.data.objects.remove(rig, do_unlink=True)
    return posed


def wet_material(material, preview, openpbr, maps):
    stage = material.GetPrim().GetStage()
    T = Sdf.ValueTypeNames

    def shader(name, identifier):
        node = UsdShade.Shader.Define(stage, material.GetPath().AppendChild(name))
        node.CreateIdAttr(identifier)
        return node

    st = shader('FilmUV', 'UsdPrimvarReader_float2')
    st.CreateInput('varname', T.String).Set('st')
    st_output = st.CreateOutput('result', T.Float2)
    coord = shader('FilmUV_Mtlx', 'ND_texcoord_vector2')
    coord.CreateInput('index', T.Int).Set(0)
    coord_output = coord.CreateOutput('out', T.Float2)
    for key, preview_name, mtlx_name in [('coverage', 'clearcoat', 'coat_weight'), ('roughness', 'clearcoatRoughness', 'coat_roughness')]:
        image = Sdf.AssetPath('./textures/' + maps[key][0].name)
        name = 'Film' + key.title()
        uvtex = shader(name, 'UsdUVTexture')
        uvtex.CreateInput('file', T.Asset).Set(image)
        uvtex.CreateInput('sourceColorSpace', T.Token).Set('raw')
        uvtex.CreateInput('wrapS', T.Token).Set('clamp')
        uvtex.CreateInput('wrapT', T.Token).Set('clamp')
        uvtex.CreateInput('st', T.Float2).ConnectToSource(st_output)
        preview.GetInput(preview_name).ConnectToSource(uvtex.CreateOutput('r', T.Float))
        read = shader(name + '_Mtlx', 'ND_image_float')
        read.CreateInput('file', T.Asset).Set(image)
        read.CreateInput('uaddressmode', T.String).Set('clamp')
        read.CreateInput('vaddressmode', T.String).Set('clamp')
        read.CreateInput('texcoord', T.Float2).ConnectToSource(coord_output)
        openpbr.GetInput(mtlx_name).ConnectToSource(read.CreateOutput('out', T.Float))


def configure_stage(stage, materials, maps):
    root = stage.GetDefaultPrim()
    dolphin = stage.GetPrimAtPath('/Portrait/Dolphin')
    binding = UsdShade.MaterialBindingAPI(dolphin)
    skin = stage.GetPrimAtPath('/Portrait/Dolphin/Skin')
    eye = stage.GetPrimAtPath('/Portrait/Dolphin/Cornea')
    if {s.GetPath() for s in binding.GetMaterialBindSubsets()} != {skin.GetPath(), eye.GetPath()}:
        raise ValueError('Native USD exporter did not retain the two sculpt material assignments')
    for prim in [dolphin, skin, eye]:
        prim.RemoveProperty('material:binding')
    # Remove the native exporter's flat fallback before authoring the two functional terminals.
    stage.RemovePrim('/Portrait/_materials')
    UsdGeom.Scope.Define(stage, '/Portrait/Looks')
    authored, _, _ = author_material(stage, '/Portrait/Looks/AuthoredSkin', materials['authored'])
    mapped, preview, openpbr = author_material(stage, '/Portrait/Looks/MappedSkin', materials['mapped'])
    wet_material(mapped, preview, openpbr, maps)
    cornea, _, _ = author_material(stage, '/Portrait/Looks/Cornea', materials['eye'])
    for material in [authored, mapped, cornea]:
        check_shader_types(material)
    UsdShade.MaterialBindingAPI.Apply(eye).Bind(cornea)
    variants = root.GetVariantSets().AddVariantSet('wetFilm')
    for name, material in [('authored', authored), ('mapped', mapped)]:
        variants.AddVariant(name)
        variants.SetVariantSelection(name)
        with variants.GetVariantEditContext():
            for prim in [dolphin, skin]:
                UsdShade.MaterialBindingAPI.Apply(prim).Bind(material)
    variants.SetVariantSelection('mapped')
    binding.SetMaterialBindSubsetsFamilyType(UsdGeom.Tokens.partition)
    UsdGeom.Scope.Define(stage, '/Portrait/Render')
    beauty = UsdRender.Var.Define(stage, '/Portrait/Render/Beauty')
    beauty.CreateSourceNameAttr('Ci')
    beauty.CreateDataTypeAttr('color3f')
    for camera_name, width, height in [('PortraitCamera', 1300, 730), ('ShoulderCamera', 1000, 550)]:
        camera = UsdGeom.Camera.Get(stage, '/Portrait/' + camera_name)
        camera.GetVerticalApertureAttr().Set(camera.GetHorizontalApertureAttr().Get() * height / width)
        settings = UsdRender.Settings.Define(stage, '/Portrait/Render/' + camera_name.removesuffix('Camera'))
        settings.CreateResolutionAttr(Gf.Vec2i(width, height))
        settings.CreateCameraRel().SetTargets([camera.GetPath()])
        product = UsdRender.Product.Define(stage, settings.GetPath().AppendChild('Image'))
        product.CreateProductNameAttr(camera_name + '.exr')
        product.CreateResolutionAttr(Gf.Vec2i(width, height))
        product.CreateCameraRel().SetTargets([camera.GetPath()])
        product.CreateOrderedVarsRel().SetTargets([beauty.GetPath()])
        settings.CreateProductsRel().SetTargets([product.GetPath()])
    stage.SetMetadata('renderSettingsPrimPath', '/Portrait/Render/Portrait')
    root.SetDocumentation('Frame 11 of the matched dolphin skin comparison. Select the wetFilm variant to change only the skin. The unmodified packed Adobe masks drive coat weight and coat roughness in mapped.')
    stage.GetRootLayer().Save()


def portable_dome(stage, directory):
    # Some USD imaging plugins open EXR on disk but fail for EXR inside USDZ.
    # The Blender world has constant radiance: pure white texels leave its exact
    # linear RGB and strength on the editable UsdLux attributes in every reader.
    dome = UsdLux.DomeLight.Get(stage, '/Portrait/env_light')
    background = bpy.context.scene.world.node_tree.nodes['Background'].inputs
    white = bpy.data.images.new('Uniform dome', 32, 16, alpha=False)
    white.generated_color = (1, 1, 1, 1)
    white.file_format = 'PNG'
    white.filepath_raw = str(directory / 'white-dome.png')
    white.save()
    dome.CreateTextureFileAttr(Sdf.AssetPath('./textures/white-dome.png'))
    dome.CreateTextureFormatAttr('latlong')
    dome.CreateColorAttr(Gf.Vec3f(*background['Color'].default_value[:3]))
    dome.CreateIntensityAttr(background['Strength'].default_value)


def export(folder, output):
    posed = freeze_study(bpy.context.scene)
    original = bpy.data.materials['Countershaded skin']
    skin, eye = posed.materials
    maps = film_maps(skin, folder / 'textures')
    uv_names = {uv for path, uv in maps.values()}
    if len(uv_names) != 1:
        raise ValueError('The two study maps must share the bilateral UV atlas')
    posed.uv_layers[uv_names.pop()].name = 'st'
    posed.color_attributes['Col'].name = 'displayColor'
    skin.name, eye.name = 'Skin', 'Cornea'
    cameras = {'Portrait · face and flank': 'PortraitCamera', 'Film detail · near shoulder': 'ShoulderCamera', 'Portrait · tail quarter': 'TailCamera'}
    for source, dest in cameras.items():
        bpy.data.objects[source].name = dest
    for obj in bpy.context.scene.objects:
        if obj.type == 'LIGHT':
            obj.name = 'Light_' + obj.name.rsplit(' · ', 1)[-1].replace(' ', '_')
    layer = folder / 'DolphinPortrait.usdc'
    bpy.ops.wm.usd_export(filepath=str(layer), root_prim_path='/Portrait', merge_parent_xform=True, export_animation=False,
                          export_armatures=False, export_subdivision='IGNORE', generate_preview_surface=False,
                          generate_materialx_network=False, convert_world_material=True, export_textures_mode='KEEP',
                          export_custom_properties=False, allow_unicode=False)
    stage = Usd.Stage.Open(str(layer))
    portable_dome(stage, folder / 'textures')
    configure_stage(stage, {'mapped': skin, 'authored': original, 'eye': eye}, maps)
    if not UsdUtils.CreateNewUsdzPackage(Sdf.AssetPath(str(layer)), str(output)):
        raise RuntimeError('OpenUSD could not create the portrait package')
    # Resolve materials through the package, not just the loose stage used by the exporter.
    packed = Usd.Stage.Open(str(output))
    variants = packed.GetDefaultPrim().GetVariantSets().GetVariantSet('wetFilm')
    packed.SetEditTarget(packed.GetSessionLayer())
    for choice, name in [('authored','AuthoredSkin'), ('mapped','MappedSkin')]:
        variants.SetVariantSelection(choice)
        for suffix, expected in [('Skin', name), ('Cornea', 'Cornea')]:
            subset = packed.GetPrimAtPath('/Portrait/Dolphin/' + suffix)
            mat = UsdShade.MaterialBindingAPI(subset).ComputeBoundMaterial()[0]
            if mat.GetPrim().GetName() != expected or not all(mat.ComputeSurfaceSource(context)[0] for context in ['', 'mtlx']):
                raise RuntimeError(f'Incomplete material binding in {choice}: {suffix}')
    with zipfile.ZipFile(output) as archive:
        for source, _ in maps.values():
            matches = [name for name in archive.namelist() if Path(name).name == source.name]
            if len(matches) != 1 or archive.read(matches[0]) != source.read_bytes():
                raise RuntimeError(f'Packed mask changed: {source.name}')
    return len(posed.vertices)


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--out', type=Path, required=True)
parser.add_argument('--work', type=Path, help='Parent directory for temporary USD layers and extracted maps')
args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:])
if args.out.suffix.lower() != '.usdz':
    parser.error('--out must name a .usdz package')
output = args.out.resolve()
with tempfile.TemporaryDirectory(dir=args.work, prefix='dolphin-portrait-') as work:
    # Keep an existing artist delivery intact if export or package validation fails.
    # A sibling staging directory makes the final rename atomic across work volumes.
    with tempfile.TemporaryDirectory(dir=output.parent, prefix='.dolphin-usdz-') as staging:
        staged = Path(staging) / output.name
        vertices = export(Path(work), staged)
        staged.replace(output)
print(f'Packaged {vertices:,} posed vertices, three cameras and both wet-film looks in {output}')
