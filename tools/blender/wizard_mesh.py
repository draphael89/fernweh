"""Geometry and surface finish for the wizard. Blender space, metres, facing -Y."""

import math
from collections import defaultdict
from mathutils import Vector, noise
from mathutils.bvhtree import BVHTree
import bpy
import numpy as np

# Linear reflectance, roughness, metalness. Slot order is shared with the live material.
SURFACES = {
    "wine": ((0.192, 0.017, 0.032), 0.84, 0),
    "garnet": ((0.322, 0.042, 0.039), 0.76, 0),
    "lining": ((0.075, 0.024, 0.050), 0.71, 0),
    "ink": ((0.015, 0.046, 0.063), 0.83, 0),
    "brass": ((0.39, 0.192, 0.055), 0.42, 0.65),
    "gold": ((0.73, 0.435, 0.135), 0.33, 0.71),
    "ivory": ((0.75, 0.625, 0.403), 0.48, 0.07),
    "eye": ((1.00, 0.78, 0.36), 0.20, 0.10),
    "verdigris": ((0.044, 0.203, 0.193), 0.55, 0.45),
    "leather": ((0.103, 0.046, 0.026), 0.57, 0.08),
    "silk": ((0.58, 0.265, 0.053), 0.54, 0.04),
    "felt": ((0.073, 0.056, 0.061), 0.91, 0),
    "bronze": ((0.185, 0.092, 0.056), 0.39, 0.69),
    "enamel": ((0.016, 0.092, 0.117), 0.22, 0.37),
    "starlight": ((0.25, 0.91, 0.80), 0.26, 0.16),
    "umbra": ((0.009, 0.014, 0.029), 0.24, 0.68),
    "corona": ((1.0, 0.52, 0.14), 0.29, 0.27),
}
TAU = math.tau


# A 2/2 herringbone draft: reverse the twill every twelve ends and break the
# advancing diagonal by two picks. One thread pitch is 1.2 mm in the garment.
YARN_PITCH = 0.0012
WARP_ENDS, WEFT_PICKS = 24, 8
LOOM_UV = "Worsted | rest-space loom"


def worsted_swatch():
    name = "Broadcloth | twelve-end broken twill"
    image = bpy.data.images.get(name)
    if image:
        return image
    samples = 16
    w, h = WARP_ENDS * samples, WEFT_PICKS * samples
    y, x = (np.mgrid[:h, :w] + 0.5) / samples
    end = np.floor(x)
    forward = end < WARP_ENDS / 2
    # The warp rises over two wefts then dives below two. Each weft follows
    # the complementary path, curving beneath a warp crossing.
    draft = np.where(forward, end, WARP_ENDS + 1 - end)
    continuous = np.where(forward, x - 0.5, WARP_ENDS + 1.5 - x)
    warp_lift = 0.5 + 0.5 * np.cos((y - draft) * math.pi / 2)
    weft_lift = 0.5 - 0.5 * np.cos((np.floor(y) + 0.5 - continuous) * math.pi / 2)
    warp = np.sin(math.pi * (x % 1)) ** 0.70 * (0.27 + 0.73 * warp_lift)
    weft = np.sin(math.pi * (y % 1)) ** 0.70 * (0.27 + 0.73 * weft_lift)
    top = np.clip((warp - weft + 0.12) / 0.24, 0, 1)
    top = top * top * (3 - 2 * top)
    height = np.maximum(warp, weft)
    # Separate dye and height channels allow altitudes and colours to be
    # filtered independently. The tile is packed into the editable blend.
    channels = np.stack((top, height, np.zeros_like(x), np.ones_like(x)), axis=-1)
    image = bpy.data.images.new(name, width=w, height=h, alpha=False)
    image.colorspace_settings.name = "Non-Color"
    image.pixels.foreach_set(channels.astype(np.float32).ravel())
    image.pack()
    return image


def loom_grid(rows, wrap=False):
    """Develop successive cloth sections by distance along the grain, in metres."""
    rest = np.asarray(rows, dtype=float)
    if wrap:
        rest = np.concatenate((rest, rest[:, :1]), axis=1)
    chart = np.zeros((*rest.shape[:2], 2))
    chart[:, 1:, 0] = np.cumsum(np.linalg.norm(np.diff(rest, axis=1), axis=2), axis=1)
    chart[:, :, 0] -= chart[:, -1:, 0] * 0.5
    # A course crosses each gore once. Giving every column a separate vertical
    # origin folds the chart over itself as a tapered hood closes to its point.
    course_depth = np.linalg.norm(np.diff(rest, axis=0), axis=2).mean(axis=1)
    chart[1:, :, 1] = np.cumsum(course_depth)[:, None]
    return chart


def loom_quads(chart, flip):
    corners = np.stack((chart[:-1, :-1], chart[:-1, 1:], chart[1:, 1:], chart[1:, :-1]), axis=2)
    return (corners[:, :, ::-1] if flip else corners).reshape(-1, 2)


def worsted_material(tree, pigment, shader):
    loom = tree.nodes.new("ShaderNodeUVMap")
    loom.uv_map = LOOM_UV
    swatch = tree.nodes.new("ShaderNodeTexImage")
    swatch.image = worsted_swatch()
    swatch.label = "1.2 mm warp and weft"
    tree.links.new(loom.outputs["UV"], swatch.inputs["Vector"])
    channels = tree.nodes.new("ShaderNodeSeparateColor")
    tree.links.new(swatch.outputs["Color"], channels.inputs["Color"])
    dye = tree.nodes.new("ShaderNodeMapRange")
    dye.label = "Two shades of worsted yarn"
    dye.inputs["To Min"].default_value = 0.76
    dye.inputs["To Max"].default_value = 1.24
    tree.links.new(channels.outputs["Red"], dye.inputs["Value"])
    multiply = tree.nodes.new("ShaderNodeVectorMath")
    multiply.operation = "SCALE"
    tree.links.new(pigment.outputs["Color"], multiply.inputs[0])
    tree.links.new(dye.outputs["Result"], multiply.inputs["Scale"])
    tree.links.new(multiply.outputs["Vector"], shader.inputs["Base Color"])
    bump = tree.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.64
    bump.inputs["Distance"].default_value = 0.00040
    tree.links.new(channels.outputs["Green"], bump.inputs["Height"])
    tree.links.new(bump.outputs["Normal"], shader.inputs["Normal"])
    shader.inputs["Sheen Weight"].default_value = 0.19


def materials():
    result = []
    for key, (color, rough, metal) in SURFACES.items():
        mat = bpy.data.materials.new(key)
        mat.diffuse_color = (*color, 1)
        mat.use_nodes = True
        tree = mat.node_tree
        shader = tree.nodes.get("Principled BSDF")
        pigment = tree.nodes.new("ShaderNodeVertexColor")
        pigment.layer_name = "Col"
        tree.links.new(pigment.outputs["Color"], shader.inputs["Base Color"])
        shader.inputs["Roughness"].default_value = rough
        shader.inputs["Metallic"].default_value = metal
        # Object coordinates keep the nap continuous across pattern pieces. Blender
        # units are metres. The live shader uses the same rest-space scale.
        coord = tree.nodes.new("ShaderNodeTexCoord")
        if key in ("wine", "garnet"):
            tree.nodes.remove(coord)
            worsted_material(tree, pigment, shader)
        elif rough > 0.69 or key == "silk":
            shader.inputs["Sheen Weight"].default_value = 0.14 if key != "silk" else 0.27
            grain = tree.nodes.new("ShaderNodeTexNoise")
            grain.inputs["Scale"].default_value = 840
            grain.inputs["Detail"].default_value = 2
            tree.links.new(coord.outputs["Object"], grain.inputs["Vector"])
            bump = tree.nodes.new("ShaderNodeBump")
            bump.inputs["Strength"].default_value = 0.23
            bump.inputs["Distance"].default_value = 0.00065
            tree.links.new(grain.outputs["Fac"], bump.inputs["Height"])
            tree.links.new(bump.outputs["Normal"], shader.inputs["Normal"])
        elif metal > 0.5 or key == "leather":
            grain = tree.nodes.new("ShaderNodeTexNoise")
            grain.inputs["Scale"].default_value = 250 if key == "leather" else 420
            tree.links.new(coord.outputs["Object"], grain.inputs["Vector"])
            wear = tree.nodes.new("ShaderNodeMapRange")
            wear.inputs["To Min"].default_value = rough - 0.11
            wear.inputs["To Max"].default_value = rough + 0.14
            tree.links.new(grain.outputs["Fac"], wear.inputs["Value"])
            tree.links.new(wear.outputs["Result"], shader.inputs["Roughness"])
        else:
            tree.nodes.remove(coord)
        if key in ("eye", "starlight", "corona"):
            shader.inputs["Emission Color"].default_value = (*color, 1)
            shader.inputs["Emission Strength"].default_value = 2.8 if key == "corona" else 0.85
        result.append(mat)
    return result


class ClothMesh:
    """Collect pattern pieces into one draw mesh; face attributes retain each piece's identity."""

    def __init__(self):
        self.verts = []
        self.faces = []
        self.slots = []
        self.names = {}
        self.pieces = []
        self.loom = {}
        self.skin = defaultdict(list)

    def patch(self, name, material, bone, verts, faces):
        start = len(self.verts)
        verts = [tuple(v) for v in verts]
        faces = list(faces)
        self.verts.extend(verts)
        self.faces.extend(tuple(start + i for i in face) for face in faces)
        self.slots.extend([list(SURFACES).index(material)] * len(faces))
        self.pieces.extend([self.names.setdefault(name, len(self.names))] * len(faces))
        if isinstance(bone, list) and len(bone) != len(verts):
            raise ValueError(f"Wrong vertex weight count for {name}")
        minimum_weight = 0 if isinstance(bone, list) else 0.001
        for i, pos in enumerate(verts, start):
            if isinstance(bone, list):
                weights = bone[i - start]
            else:
                weights = bone(pos) if callable(bone) else bone
            for joint, weight in ({weights: 1} if isinstance(weights, str) else weights).items():
                if weight > minimum_weight:
                    self.skin[joint].append((i, weight))

    def surface(self, name, material, bone, rows, wrap=True, flip=False, chart=None):
        rows = list(map(list, rows))
        n = len(rows[0])
        faces = []
        for i in range(len(rows) - 1):
            for j in range(n if wrap else n - 1):
                k = (j + 1) % n
                face = (i * n + j, i * n + k, (i + 1) * n + k, (i + 1) * n + j)
                faces.append(face[::-1] if flip else face)
        if material in ("wine", "garnet"):
            chart = loom_grid(rows, wrap) if chart is None else chart
            self.loom[len(self.faces)] = loom_quads(chart, flip)
        self.patch(name, material, bone, [v for row in rows for v in row], faces)

    def tube(self, name, material, bone, points, radii, sides=8, closed=False):
        pts = list(map(Vector, points))
        if isinstance(radii, (float, int)):
            radii = [radii] * len(pts)
        if closed and (pts[0] - pts[-1]).length < 1e-7:
            pts.pop()
        rows = []
        previous = None
        for i, (pt, radius) in enumerate(zip(pts, radii)):
            before = pts[(i - 1) % len(pts)] if closed or i else pt
            after = pts[(i + 1) % len(pts)] if closed or i + 1 < len(pts) else pt
            tangent = (after - before).normalized()
            axis = (
                previous
                if previous is not None
                else min(
                    (Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))), key=lambda v: abs(v.dot(tangent))
                )
            )
            across = (axis - tangent * axis.dot(tangent)).normalized()
            normal = tangent.cross(across)
            rows.append(
                [
                    pt + radius * (across * math.cos(TAU * j / sides) + normal * math.sin(TAU * j / sides))
                    for j in range(sides)
                ]
            )
            previous = across
        if closed:
            # Index the closing faces directly so smooth normals cross the seam.
            verts = [v for row in rows for v in row]
            faces = [
                (
                    i * sides + j,
                    i * sides + (j + 1) % sides,
                    ((i + 1) % len(rows)) * sides + (j + 1) % sides,
                    ((i + 1) % len(rows)) * sides + j,
                )
                for i in range(len(rows))
                for j in range(sides)
            ]
            if material in ("wine", "garnet"):
                self.loom[len(self.faces)] = loom_quads(loom_grid(rows + rows[:1], wrap=True), False)
            self.patch(name, material, bone, verts, faces)
        else:
            self.surface(name, material, bone, rows)

    def ellipsoid(self, name, material, bone, center, scale, segments=24, rings=14):
        x, y, z = center
        rx, ry, rz = scale
        verts = [(x, y, z - rz)]
        for i in range(1, rings):
            lat = math.pi * (i / rings - 0.5)
            for j in range(segments):
                a = TAU * j / segments
                verts.append(
                    (
                        x + rx * math.cos(lat) * math.sin(a),
                        y - ry * math.cos(lat) * math.cos(a),
                        z + rz * math.sin(lat),
                    )
                )
        top = len(verts)
        verts.append((x, y, z + rz))
        faces = []
        for j in range(segments):
            k = (j + 1) % segments
            faces.extend([(0, 1 + k, 1 + j), (top, top - segments + j, top - segments + k)])
            for i in range(rings - 2):
                p = 1 + i * segments
                faces.append((p + j, p + k, p + segments + k, p + segments + j))
        self.patch(name, material, bone, verts, faces)

    def write_loom(self, mesh):
        if not self.loom:
            return
        uv = mesh.uv_layers.get(LOOM_UV) or mesh.uv_layers.new(name=LOOM_UV)
        values = np.zeros((len(mesh.loops), 2), np.float32)
        for first_face, metres in self.loom.items():
            start = mesh.polygons[first_face].loop_start
            values[start : start + len(metres)] = metres / (YARN_PITCH * np.array([WARP_ENDS, WEFT_PICKS]))
        uv.uv.foreach_set("vector", values.ravel())

    def finish(self, palette=None):
        mesh = bpy.data.meshes.new("Tailoring, chased metal and enamels")
        mesh.from_pydata(self.verts, [], self.faces)
        mesh.update()
        obj = bpy.data.objects.new("Wizard | the sun-reader", mesh)
        bpy.context.collection.objects.link(obj)
        for mat in palette or materials():
            mesh.materials.append(mat)
        mesh.polygons.foreach_set("material_index", self.slots)
        self.write_loom(mesh)
        mesh.polygons.foreach_set("use_smooth", [True] * len(self.faces))
        pieces = mesh.attributes.new("Pattern Piece", "INT", "FACE")
        pieces.data.foreach_set("value", self.pieces)
        obj["Pattern pieces"] = list(self.names)
        for name, entries in self.skin.items():
            group = obj.vertex_groups.new(name=name)
            fixed = [idx for idx, weight in entries if weight >= 0.99999]
            if fixed:
                group.add(fixed, 1, "REPLACE")
            for idx, weight in entries:
                if weight < 0.99999:
                    group.add([idx], weight, "REPLACE")
        # Trace a short hemispherical occlusion bake into the collar, pleats and tooling.
        tree = BVHTree.FromPolygons(self.verts, self.faces)
        mesh.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="POINT")
        for name in ("Rough", "Metal", "Glow"):
            mesh.attributes.new(name, "FLOAT", "POINT")
        colors = mesh.color_attributes["Col"]
        rough, metal, glow = [mesh.attributes[name] for name in ("Rough", "Metal", "Glow")]
        slots = [0] * len(self.verts)
        for face, slot in zip(self.faces, self.slots):
            for i in face:
                slots[i] = slot
        palette = list(SURFACES.values())
        directions = []
        for j in range(12):
            z = (j + 0.5) / 12
            rho = math.sqrt(1 - z * z)
            angle = j * 2.39996323
            directions.append((rho * math.cos(angle), rho * math.sin(angle), z))
        for v, slot in zip(mesh.vertices, slots):
            base, r, metallic = palette[slot]
            p, n = v.co, v.normal
            tangent = n.orthogonal().normalized()
            side = n.cross(tangent)
            start = p + n * 0.0007
            shade = 0
            for dx, dy, dz in directions:
                hit = tree.ray_cast(start, tangent * dx + side * dy + n * dz, 0.145)[3]
                if hit is not None:
                    shade += (1 - hit / 0.145) ** 2
            ao = max(0.28, 1 - shade / 12)
            variation = 0.095 * noise.noise(p * 13) + 0.045 * noise.noise(p * 66)
            if r > 0.69:
                variation += 0.09 * math.sin(p.z * 7 + 0.6) * math.cos(p.x * 8 - p.y * 7)
            brightness = (1 + variation) * (0.76 + 0.24 * ao)
            colors.data[v.index].color = (*[c * brightness for c in base], ao)
            rough.data[v.index].value = r
            metal.data[v.index].value = metallic
            glow.data[v.index].value = 1 if slot in (7, 16) else 0.72 if slot == 14 else 0
        return obj
