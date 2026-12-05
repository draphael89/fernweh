"""Export the animated dolphin with its skin primvars and a matching standalone MaterialX look.

    blender -b Dolphin.blend --python-exit-code 1 --python tools/blender/dolphin_usd.py -- /path/to/Dolphin.usdc

The input is the base scene made by dolphin.py. The wet-film portrait has its own texture inputs.
"""
import argparse
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import xml.etree.ElementTree as ET

import bpy
import MaterialX as mx
import numpy as np
from pxr import Sdf, Usd, UsdGeom, UsdShade, Vt

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from dolphin_usd_look import author_material, check_shader_types


def write_materialx(path, networks):
    doc = ET.Element('materialx', version='1.39')
    readers = set()
    for _, surface, _ in networks:
        for socket in surface.GetInputs():
            connection = socket.GetConnectedSource()
            if not connection:
                continue
            source = UsdShade.Shader(connection[0].GetPrim())
            name = source.GetPrim().GetName()
            if name not in readers:
                readers.add(name)
                kind = 'color3' if socket.GetTypeName() == Sdf.ValueTypeNames.Color3f else 'float'
                reader = ET.SubElement(doc, 'geompropvalue', name=name, type=kind)
                ET.SubElement(reader, 'input', name='geomprop', type='string', value=source.GetInput('geomprop').Get())
    look = ET.Element('look', name='SwimmingDolphin')
    for name, surface, subset in networks:
        node = ET.SubElement(doc, 'open_pbr_surface', name=name + 'Surface', type='surfaceshader')
        for socket in surface.GetInputs():
            kind = 'color3' if socket.GetTypeName() == Sdf.ValueTypeNames.Color3f else 'float'
            field = ET.SubElement(node, 'input', name=socket.GetBaseName(), type=kind)
            source = socket.GetConnectedSource()
            if source:
                field.set('nodename', source[0].GetPrim().GetName())
            else:
                value = socket.Get()
                field.set('value', ', '.join(f'{v:.7g}' for v in value) if kind == 'color3' else f'{value:.7g}')
        material = ET.SubElement(doc, 'surfacematerial', name=name, type='material')
        ET.SubElement(material, 'input', name='surfaceshader', type='surfaceshader', nodename=node.get('name'))
        ET.SubElement(look, 'materialassign', name='Assign' + name, material=name, geom=str(subset.GetPath()))
    doc.append(look)
    ET.indent(doc, space='  ')
    ET.ElementTree(doc).write(path, encoding='utf-8', xml_declaration=True)
    with path.open('ab') as output:
        output.write(b'\n')
    document, library = mx.createDocument(), mx.createDocument()
    mx.readFromXmlFile(document, str(path))
    mx.loadLibraries(mx.getDefaultDataLibraryFolders(), mx.getDefaultDataSearchPath(), library)
    document.setDataLibrary(library)
    valid, reason = document.validate()
    if not valid:
        raise ValueError(reason)


def export(output):
    with TemporaryDirectory(dir=output.parent) as directory:
        usd = Path(directory) / output.name
        bpy.ops.wm.usd_export(filepath=str(usd), root_prim_path='/Dolphin', export_animation=True,
                              export_cameras=False, export_lights=False, convert_world_material=False,
                              generate_preview_surface=False)
        stage = Usd.Stage.Open(str(usd))
        mesh, = [prim for prim in stage.Traverse() if prim.IsA(UsdGeom.Mesh)]
        primvars = UsdGeom.PrimvarsAPI(mesh)
        col = primvars.GetPrimvar('Col')
        rgb = np.ascontiguousarray(np.array(col.Get())[:, :3])
        primvars.CreatePrimvar('displayColor', Sdf.ValueTypeNames.Color3fArray, col.GetInterpolation()).Set(
            Vt.Vec3fArray.FromNumpy(rgb))
        networks = []
        for subset in UsdShade.MaterialBindingAPI(mesh).GetMaterialBindSubsets():
            material, _ = UsdShade.MaterialBindingAPI(subset).ComputeBoundMaterial()
            source = bpy.data.materials[material.GetPrim().GetAttribute('userProperties:blender:data_name').Get()]
            label = {'Countershaded skin': 'SwimmerHide', 'Eye': 'Cornea'}[source.name]
            bsdf = source.node_tree.nodes['Principled BSDF']
            for socket in ('Coat Weight', 'Coat Roughness'):
                for link in bsdf.inputs[socket].links:
                    if link.from_node.type != 'ATTRIBUTE':
                        raise ValueError('Use the portrait exporter for an image-mapped wet film.')
                    field = primvars.GetPrimvar(link.from_node.attribute_name)
                    if not field or not field.HasValue() or field.GetTypeName() != Sdf.ValueTypeNames.FloatArray:
                        raise ValueError(f'Missing exported skin field for {socket}')
            fallback, _, _ = material.ComputeSurfaceSource()
            if fallback:
                stage.RemovePrim(fallback.GetPath())
            _, _, surface = author_material(stage, material.GetPath(), source)
            check_shader_types(material)
            networks.append((label, surface, subset))
        if len(networks) != 2:
            raise ValueError('Expected a skin and an eye material subset.')
        stage.GetRootLayer().Save()
        mtlx = usd.with_suffix('.mtlx')
        write_materialx(mtlx, networks)
        usd.replace(output)
        mtlx.replace(output.with_suffix('.mtlx'))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('output', type=Path)
    export(parser.parse_args(sys.argv[sys.argv.index('--') + 1:]).output.resolve())
