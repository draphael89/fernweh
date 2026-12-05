"""Build the dolphin's MaterialX and universal USD shading terminals from its Blender material."""
from pxr import Sdf, Sdr, Usd, UsdShade


def check_shader_types(material):
    """Check declared ports against their node definitions, including both ends of each connection."""
    registry = Sdr.Registry()
    for prim in Usd.PrimRange(material.GetPrim()):
        if not prim.IsA(UsdShade.Shader):
            continue
        shader = UsdShade.Shader(prim)
        definition = registry.GetShaderNodeByIdentifier(shader.GetShaderId())
        if not definition:
            raise ValueError(f'Unknown shader {shader.GetShaderId()} at {prim.GetPath()}')
        for ports, lookup in [(shader.GetInputs(), definition.GetShaderInput), (shader.GetOutputs(), definition.GetShaderOutput)]:
            for port in ports:
                spec = lookup(port.GetBaseName())
                if not spec or spec.GetTypeAsSdfType().GetSdfType() != port.GetTypeName():
                    raise ValueError(f'Unknown or mistyped shader port {port.GetAttr().GetPath()}')
                source = port.GetConnectedSource()
                if not source and port.GetRawConnectedSourcePaths():
                    raise ValueError(f'Unresolved shader connection at {port.GetAttr().GetPath()}')
                if source:
                    node = UsdShade.Shader(source[0].GetPrim())
                    upstream = registry.GetShaderNodeByIdentifier(node.GetShaderId())
                    output = upstream.GetShaderOutput(source[1]) if upstream else None
                    if not output or not spec.CanConnectTo(output):
                        raise ValueError(f'Invalid upstream shader port for {port.GetAttr().GetPath()}')


def author_material(stage, path, blender_material):
    material = UsdShade.Material.Define(stage, path)
    sockets = blender_material.node_tree.nodes['Principled BSDF'].inputs
    types = Sdf.ValueTypeNames

    def shader(name, identifier):
        node = UsdShade.Shader.Define(stage, material.GetPath().AppendChild(name))
        node.CreateIdAttr(identifier)
        return node

    def reader(name, identifier, var_input, primvar, output, type_name):
        node = shader(name, identifier)
        node.CreateInput(var_input, types.String).Set(primvar)
        return node.CreateOutput(output, type_name)

    pigment = reader('PreviewPigment', 'UsdPrimvarReader_float3', 'varname', 'displayColor', 'result', types.Float3)
    rough = reader('PreviewRoughness', 'UsdPrimvarReader_float', 'varname', 'Rough', 'result', types.Float)
    preview = shader('PortablePreview', 'UsdPreviewSurface')
    preview.CreateInput('diffuseColor', types.Color3f).ConnectToSource(pigment)
    preview.CreateInput('roughness', types.Float).ConnectToSource(rough)
    for name, socket in [('ior', 'IOR'), ('clearcoat', 'Coat Weight'), ('clearcoatRoughness', 'Coat Roughness')]:
        preview.CreateInput(name, types.Float).Set(sockets[socket].default_value)
    # The portable preview schema has no independent coat IOR or subsurface control.
    material.CreateSurfaceOutput().ConnectToSource(preview.CreateOutput('surface', types.Token))

    pigment = reader('Pigment', 'ND_geompropvalue_color3', 'geomprop', 'displayColor', 'out', types.Color3f)
    rough = reader('SkinRoughness', 'ND_geompropvalue_float', 'geomprop', 'Rough', 'out', types.Float)
    openpbr = shader('OpenPBR', 'ND_open_pbr_surface_surfaceshader')
    openpbr.CreateInput('base_color', types.Color3f).ConnectToSource(pigment)
    openpbr.CreateInput('specular_roughness', types.Float).ConnectToSource(rough)
    for name, socket in [('specular_ior', 'IOR'), ('coat_weight', 'Coat Weight'),
                         ('coat_roughness', 'Coat Roughness'), ('coat_ior', 'Coat IOR')]:
        openpbr.CreateInput(name, types.Float).Set(sockets[socket].default_value)
    for socket, portable, mtlx in [('Coat Weight', 'clearcoat', 'coat_weight'),
                                   ('Coat Roughness', 'clearcoatRoughness', 'coat_roughness')]:
        links = sockets[socket].links
        if links and links[0].from_node.type == 'ATTRIBUTE':
            field = links[0].from_node.attribute_name
            value = reader('Preview' + field, 'UsdPrimvarReader_float', 'varname', field, 'result', types.Float)
            preview.GetInput(portable).ConnectToSource(value)
            value = reader(field, 'ND_geompropvalue_float', 'geomprop', field, 'out', types.Float)
            openpbr.GetInput(mtlx).ConnectToSource(value)
    if sockets['Subsurface Weight'].default_value:
        openpbr.CreateInput('subsurface_color', types.Color3f).ConnectToSource(pigment)
        openpbr.CreateInput('subsurface_weight', types.Float).Set(sockets['Subsurface Weight'].default_value)
        openpbr.CreateInput('subsurface_radius', types.Float).Set(sockets['Subsurface Scale'].default_value)
        openpbr.CreateInput('subsurface_radius_scale', types.Color3f).Set(tuple(sockets['Subsurface Radius'].default_value))
    material.CreateSurfaceOutput('mtlx').ConnectToSource(openpbr.CreateOutput('out', types.Token))
    return material, preview, openpbr
