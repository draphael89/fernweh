"""Renders assets/horse.hero for judging. What is drawn is the exported file itself: its
positions, its shading normals, vertex colour with baked occlusion, its hair cards with the same
strand mask the runtime will use, skinned here by the same linear blend as the GPU.

    blender -b --factory-startup --python-exit-code 1 --python tools/blender/horse_render.py -- --out DIR
        [--hero PATH] [--views side,front,front34,rear34,head,game,gallop,canter,graze,arch]
        [--samples 96] [--scale 1.0] [--clay] [--cutout] [--grid] [--nohair] [--poses FILE.json]

--poses takes skinning matrices dumped from the runtime's own poseHorse (column-major, engine
space, one list per pose name: stand, gallop, canter, graze ...), so a still shows exactly what
the game shows; without it the poses are solved by horse_poses.py. The dapples, which the game
paints per pixel, are painted here by a matching spot rule.

More views: headfront, back, top, hoof, flexed, dock, crest, gameplay_chase (the follow camera's
own formula). --cutout draws the hair as the game's opaque pass can: each texel kept or thrown
away at half coverage, with nothing soft, glowing or carried through.
"""
import json
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Vector

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, HERE)
import horse_poses as poses      # noqa: E402
import horse_hair as hair        # noqa: E402

ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def arg(name, default):
    return type(default)(ARGS[ARGS.index(name) + 1]) if name in ARGS else default


HERO = arg("--hero", os.path.join(ROOT, "assets", "horse.hero"))
OUT = arg("--out", os.path.join(ROOT, "out", "horse"))
VIEWS = arg("--views", "side,front,front34,rear34,head,game,gallop,canter,graze,arch").split(",")
SAMPLES = arg("--samples", 96)
SCALE = arg("--scale", 1.0)
CLAY = "--clay" in ARGS
GRID = "--grid" in ARGS
NOHAIR = "--nohair" in ARGS
CUTOUT = "--cutout" in ARGS      # hair as the game can draw it: kept or discarded, nothing soft
POSES = json.load(open(arg("--poses", ""))) if "--poses" in ARGS else {}
AO_SHOW = 0.78                   # how much of the baked occlusion darkens the colour


def to_blender(v):
    """Engine (facing -Z, Y up) back to Blender (facing -Y, Z up)."""
    return np.stack([-v[:, 0], v[:, 2], v[:, 1]], 1)


def load_hero(path):
    data = open(path, "rb").read()
    n = int.from_bytes(data[8:12], "little")
    header = json.loads(data[12:12 + n].decode().rstrip(" \0"))
    base = 12 + n
    nv = header["vertices"]

    def get(key, dtype, size):
        a = header["attributes"][key]
        return np.frombuffer(data, dtype, nv * size, base + a["offset"]).reshape(nv, size)

    idx = np.frombuffer(data, np.uint32, header["indices"], base + header["index"]["offset"]).reshape(-1, 3)
    bones = header["bones"]
    heads = to_blender(np.array([b["head"] for b in bones]))
    tails = to_blender(np.array([b["tail"] for b in bones]))
    return header, dict(
        pos=to_blender(get("position", np.float32, 3).astype(float)),
        nor=to_blender(get("normal", np.float32, 3).astype(float)),
        col=get("color", np.uint8, 4).astype(float) / 255.0,
        extra=get("extra", np.uint8, 4).astype(int),
        joints=get("joints", np.uint8, 4).astype(int),
        weights=get("weights", np.uint8, 4).astype(float) / 255.0,
        idx=idx.astype(np.int64),
        names=[b["name"] for b in bones],
        parents=[b["parent"] for b in bones],
        heads=heads, tails=tails,
    )


def skin(d, M):
    """Linear blend skinning, as the vertex shader does it."""
    P = np.concatenate([d["pos"], np.ones((len(d["pos"]), 1))], 1)
    B = np.zeros((len(P), 4, 4))
    for k in range(4):
        B += M[d["joints"][:, k]] * d["weights"][:, k][:, None, None]
    q = np.einsum("nij,nj->ni", B, P)[:, :3]
    n = np.einsum("nij,nj->ni", B[:, :3, :3], d["nor"])
    return q, n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)


def runtime_matrices(name):
    """A pose dumped from the runtime, carried from engine space into Blender's."""
    M = np.array(POSES[name], float).reshape(-1, 4, 4).transpose(0, 2, 1)
    C = np.array([[-1, 0, 0, 0], [0, 0, 1, 0], [0, 1, 0, 0], [0, 0, 0, 1]], float)
    return C @ M @ C.T


# ------------------------------------------------------------------------------- materials

def principled(name):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    return mat, nt, nt.nodes["Principled BSDF"]


def baked_colour(nt, show=AO_SHOW):
    col = nt.nodes.new("ShaderNodeAttribute")
    col.attribute_name = "Col"
    k = nt.nodes.new("ShaderNodeMath")
    k.operation = "MULTIPLY_ADD"
    k.inputs[1].default_value = show
    k.inputs[2].default_value = 1 - show
    nt.links.new(col.outputs["Alpha"], k.inputs[0])
    mul = nt.nodes.new("ShaderNodeVectorMath")
    mul.operation = "SCALE"
    nt.links.new(col.outputs["Color"], mul.inputs[0])
    nt.links.new(k.outputs[0], mul.inputs["Scale"])
    return mul.outputs[0]


def dappled(nt, colour):
    """The renderer's dapples: pale round coins in a soft slate ground where the zone says."""
    def node(kind, **props):
        n = nt.nodes.new(kind)
        for k, v in props.items():
            setattr(n, k, v)
        return n

    rest = node("ShaderNodeAttribute", attribute_name="Rest").outputs["Vector"]
    zone = node("ShaderNodeAttribute", attribute_name="Zone").outputs["Fac"]
    warp = node("ShaderNodeTexNoise")
    warp.inputs["Scale"].default_value = 19.0
    nt.links.new(rest, warp.inputs["Vector"])
    off = node("ShaderNodeVectorMath", operation="SUBTRACT")
    nt.links.new(warp.outputs["Color"], off.inputs[0])
    off.inputs[1].default_value = (0.5, 0.5, 0.5)
    at = node("ShaderNodeVectorMath", operation="MULTIPLY_ADD")
    nt.links.new(off.outputs[0], at.inputs[0])
    at.inputs[1].default_value = (0.048, 0.048, 0.048)
    nt.links.new(rest, at.inputs[2])
    cells = node("ShaderNodeTexVoronoi", feature="F1")
    cells.inputs["Scale"].default_value = 1.0 / 0.062
    nt.links.new(at.outputs[0], cells.inputs["Vector"])
    spot = node("ShaderNodeMapRange", interpolation_type="SMOOTHSTEP", clamp=True)
    spot.inputs["From Min"].default_value, spot.inputs["From Max"].default_value = 0.34, 0.66
    spot.inputs["To Min"].default_value, spot.inputs["To Max"].default_value = 1.0, 0.0
    nt.links.new(cells.outputs["Distance"], spot.inputs["Value"])

    def mix(a, b, fac):
        m = node("ShaderNodeMix", data_type="RGBA")
        nt.links.new(fac, m.inputs[0])
        nt.links.new(a, m.inputs[6])
        m.inputs[7].default_value = (*b, 1.0)
        return m.outputs[2]

    def times(a, b, k=1.0):
        m = node("ShaderNodeMath", operation="MULTIPLY")
        nt.links.new(a, m.inputs[0])
        if isinstance(b, float):
            m.inputs[1].default_value = b * k
            return m.outputs[0]
        nt.links.new(b, m.inputs[1])
        return times(m.outputs[0], k) if k != 1.0 else m.outputs[0]

    ground = node("ShaderNodeMath", operation="SUBTRACT")
    ground.inputs[0].default_value = 1.0
    nt.links.new(spot.outputs[0], ground.inputs[1])
    colour = mix(colour, (0.282, 0.284, 0.304), times(times(zone, ground.outputs[0]), 0.62))
    colour = mix(colour, (0.742, 0.708, 0.640), times(times(zone, spot.outputs[0]), 0.34))
    # the grain of the coat, drawn out along its lie
    squash = node("ShaderNodeVectorMath", operation="MULTIPLY")
    nt.links.new(rest, squash.inputs[0])
    squash.inputs[1].default_value = (90.0, 14.0, 90.0)
    grain = node("ShaderNodeTexNoise")
    grain.inputs["Scale"].default_value = 1.0
    nt.links.new(squash.outputs[0], grain.inputs["Vector"])
    k = node("ShaderNodeMapRange")
    k.inputs["From Min"].default_value, k.inputs["From Max"].default_value = 0.25, 0.75
    k.inputs["To Min"].default_value, k.inputs["To Max"].default_value = 0.88, 1.12
    nt.links.new(grain.outputs["Fac"], k.inputs["Value"])
    out = node("ShaderNodeVectorMath", operation="SCALE")
    nt.links.new(colour, out.inputs[0])
    nt.links.new(k.outputs[0], out.inputs["Scale"])
    return out.outputs[0]


def rough_attr(nt):
    r = nt.nodes.new("ShaderNodeAttribute")
    r.attribute_name = "Rough"
    return r.outputs["Fac"]


def hair_atlas():
    a = hair.strand_atlas()
    img = bpy.data.images.new("strands", a.shape[1], a.shape[0], alpha=True, float_buffer=True)
    img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(np.ascontiguousarray(a, np.float32).ravel())
    img.pack()
    return img


def make_material(name):
    mat, nt, bsdf = principled(name)
    if CLAY and name != "glint":
        bsdf.inputs["Base Color"].default_value = (0.42, 0.40, 0.38, 1)
        bsdf.inputs["Roughness"].default_value = 0.55
        if name != "hair":
            return mat
    if name in ("coat", "hoof", "eye"):
        nt.links.new(baked_colour(nt), bsdf.inputs["Base Color"])
        nt.links.new(rough_attr(nt), bsdf.inputs["Roughness"])
    if name == "coat":
        if not CLAY:
            nt.links.new(dappled(nt, baked_colour(nt)), bsdf.inputs["Base Color"])
        bsdf.inputs["Sheen Weight"].default_value = 0.12
        bsdf.inputs["Sheen Roughness"].default_value = 0.4
        bsdf.inputs["Specular IOR Level"].default_value = 0.4
    if name == "eye":
        bsdf.inputs["Coat Weight"].default_value = 1.0
        bsdf.inputs["Coat Roughness"].default_value = 0.015
    if name == "glint":
        out = baked_colour(nt, 0.0)
        nt.links.new(out, bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = 0.85
        bsdf.inputs["Base Color"].default_value = (0.2, 0.2, 0.22, 1)
    if name == "hair":
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = hair_atlas()
        tex.interpolation = "Linear"
        tex.extension = "EXTEND"
        uv = nt.nodes.new("ShaderNodeUVMap")
        uv.uv_map = "strand"
        nt.links.new(uv.outputs[0], tex.inputs["Vector"])
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(tex.outputs["Color"], sep.inputs[0])
        base = baked_colour(nt, 0.9)
        shade = nt.nodes.new("ShaderNodeVectorMath")
        shade.operation = "SCALE"
        nt.links.new(base, shade.inputs[0])
        k = nt.nodes.new("ShaderNodeMath")
        k.operation = "MULTIPLY_ADD"
        k.inputs[1].default_value = 0.36
        k.inputs[2].default_value = 0.82
        nt.links.new(sep.outputs[1], k.inputs[0])
        nt.links.new(k.outputs[0], shade.inputs["Scale"])
        if not CLAY:
            nt.links.new(shade.outputs[0], bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = 0.42
        bsdf.inputs["Specular IOR Level"].default_value = 0.35
        tan = nt.nodes.new("ShaderNodeTangent")
        tan.direction_type = "UV_MAP"
        tan.uv_map = "strand"
        nt.links.new(tan.outputs[0], bsdf.inputs["Tangent"])
        bsdf.inputs["Anisotropic"].default_value = 0.7
        bsdf.inputs["Anisotropic Rotation"].default_value = 0.0
        # the cut-out, and a little light carried through
        step = nt.nodes.new("ShaderNodeMath")
        if CUTOUT:
            step.operation = "GREATER_THAN"
            step.inputs[1].default_value = 0.5
        else:
            step.operation = "MULTIPLY_ADD"
            step.inputs[1].default_value = 1.7
            step.inputs[2].default_value = -0.35
            step.use_clamp = True
        nt.links.new(sep.outputs[0], step.inputs[0])
        nt.links.new(step.outputs[0], bsdf.inputs["Alpha"])
        if CUTOUT:
            return mat
        bsdf.inputs["Emission Strength"].default_value = 0.025
        if not CLAY:
            nt.links.new(shade.outputs[0], bsdf.inputs["Emission Color"])
            # light carried through the locks, cut by the same strands
            thru = nt.nodes.new("ShaderNodeBsdfTranslucent")
            nt.links.new(shade.outputs[0], thru.inputs["Color"])
            clear = nt.nodes.new("ShaderNodeBsdfTransparent")
            cut = nt.nodes.new("ShaderNodeMixShader")
            nt.links.new(step.outputs[0], cut.inputs[0])
            nt.links.new(clear.outputs[0], cut.inputs[1])
            nt.links.new(thru.outputs[0], cut.inputs[2])
            body = nt.nodes.new("ShaderNodeMixShader")
            body.inputs[0].default_value = 0.26
            out = nt.nodes["Material Output"]
            nt.links.new(bsdf.outputs[0], body.inputs[1])
            nt.links.new(cut.outputs[0], body.inputs[2])
            nt.links.new(body.outputs[0], out.inputs["Surface"])
    return mat


def build(header, d, pos, nor, mats):
    mesh = bpy.data.meshes.new("horse")
    mesh.from_pydata(pos.tolist(), [], d["idx"].tolist())
    mesh.update()
    mesh.polygons.foreach_set("use_smooth", np.ones(len(mesh.polygons), bool))
    attr = mesh.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
    attr.data.foreach_set("color", d["col"].astype(np.float32).ravel())
    mat_v = d["extra"][:, 0]
    ra = mesh.attributes.new("Rough", "FLOAT", "POINT")
    rough = d["extra"][:, 1] / 255.0
    ra.data.foreach_set("value", rough.astype(np.float32))
    mesh.attributes.new("Rest", "FLOAT_VECTOR", "POINT").data.foreach_set("vector", d["pos"].astype(np.float32).ravel())
    zone = np.where(mat_v == 0, d["extra"][:, 2] / 255.0, 0.0)
    mesh.attributes.new("Zone", "FLOAT", "POINT").data.foreach_set("value", zone.astype(np.float32))
    for name in header["materials"]:
        mesh.materials.append(mats[name])
    tri = d["idx"]
    fm = mat_v[tri[:, 0]]
    mesh.polygons.foreach_set("material_index", fm.astype(np.int32))
    # the hair cards' place in the strand atlas
    uvl = mesh.uv_layers.new(name="strand")
    loops = tri.ravel()
    tile = d["extra"][loops, 1]
    u = d["extra"][loops, 2] / 255.0
    v = d["extra"][loops, 3] / 255.0
    coords = hair.atlas_uv(tile, u, v)
    uvl.data.foreach_set("uv", coords.astype(np.float32).ravel())
    mesh.normals_split_custom_set_from_vertices(nor.tolist())
    obj = bpy.data.objects.new("horse", mesh)
    bpy.context.scene.collection.objects.link(obj)
    if NOHAIR:
        import bmesh
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index == 3], context="FACES")
        bm.to_mesh(mesh)
        bm.free()
    return obj


# ------------------------------------------------------------------------------- scenes

def setup_render():
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    try:
        prefs.compute_device_type = "METAL"
        # background specialisation of Metal kernels can bring Blender 5.2 down in headless runs
        if hasattr(prefs, "kernel_optimization_level"):
            prefs.kernel_optimization_level = "OFF"
        prefs.get_devices()
        for dev in prefs.devices:
            dev.use = True
        sc.cycles.device = "GPU"
    except Exception:
        pass
    sc.cycles.samples = SAMPLES
    sc.cycles.use_denoising = True
    sc.cycles.seed = 1
    sc.cycles.transparent_max_bounces = 96
    sc.cycles.max_bounces = 8
    sc.render.resolution_x = int(1600 * SCALE)
    sc.render.resolution_y = int(1200 * SCALE)
    sc.view_settings.view_transform = "AgX"
    sc.view_settings.look = "AgX - Medium High Contrast"


def sky_world(top, horizon, ground, strength):
    w = bpy.data.worlds.new("sky")
    w.use_nodes = True
    nt = w.node_tree
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Generated"], sep.inputs[0])
    rng = nt.nodes.new("ShaderNodeMapRange")
    rng.inputs["From Min"].default_value = -1
    rng.inputs["From Max"].default_value = 1
    nt.links.new(sep.outputs["Z"], rng.inputs["Value"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    cr = ramp.color_ramp
    cr.elements[0].position = 0.38
    cr.elements[0].color = (*ground, 1)
    cr.elements[1].position = 0.505
    cr.elements[1].color = (*horizon, 1)
    e = cr.elements.new(0.80)
    e.color = (*top, 1)
    nt.links.new(rng.outputs[0], ramp.inputs[0])
    bg = nt.nodes["Background"]
    nt.links.new(ramp.outputs[0], bg.inputs[0])
    bg.inputs[1].default_value = strength
    return w


def sun(name, direction, energy, colour, angle=2.0):
    ld = bpy.data.lights.new(name, "SUN")
    ld.energy = energy
    ld.color = colour
    ld.angle = math.radians(angle)
    lo = bpy.data.objects.new(name, ld)
    bpy.context.scene.collection.objects.link(lo)
    lo.rotation_euler = (-Vector(direction)).to_track_quat("-Z", "Y").to_euler()
    return lo


def ground(colour, rough=0.95, noise=0.0, far=False):
    bpy.ops.mesh.primitive_plane_add(size=600 if far else 60, location=(0, 0, -0.001))
    floor = bpy.context.active_object
    m, nt, bsdf = principled("ground")
    bsdf.inputs["Base Color"].default_value = (*colour, 1)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Specular IOR Level"].default_value = 0.1
    if noise:
        n = nt.nodes.new("ShaderNodeTexNoise")
        n.inputs["Scale"].default_value = 1.4
        n.inputs["Detail"].default_value = 6
        geo = nt.nodes.new("ShaderNodeNewGeometry")
        nt.links.new(geo.outputs["Position"], n.inputs["Vector"])
        mixn = nt.nodes.new("ShaderNodeMix")
        mixn.data_type = "RGBA"
        mixn.inputs[6].default_value = (*(np.array(colour) * (1 - noise)), 1)
        mixn.inputs[7].default_value = (*(np.array(colour) * (1 + noise) + np.array((0.03, 0.02, 0.0)) * noise), 1)
        rng = nt.nodes.new("ShaderNodeMapRange")
        rng.inputs["From Min"].default_value = 0.35
        rng.inputs["From Max"].default_value = 0.65
        nt.links.new(n.outputs["Fac"], rng.inputs["Value"])
        nt.links.new(rng.outputs[0], mixn.inputs[0])
        nt.links.new(mixn.outputs[2], bsdf.inputs["Base Color"])
    floor.data.materials.append(m)
    return floor


def grass_tufts():
    """A little scatter of blades, so the gameplay frame has a world's scale to it."""
    rng = np.random.default_rng(5)
    verts, faces = [], []
    for _ in range(5200):
        c = np.array([rng.uniform(-9, 9), rng.uniform(-22, 7), 0.0])
        for _b in range(4):
            a = rng.uniform(0, 2 * math.pi)
            h = rng.uniform(0.035, 0.12)
            w = 0.006
            side = np.array([math.cos(a), math.sin(a), 0])
            off = np.array([rng.uniform(-0.05, 0.05), rng.uniform(-0.05, 0.05), 0])
            lean = np.array([rng.uniform(-0.04, 0.04), rng.uniform(-0.04, 0.04), h])
            k = len(verts)
            verts += [tuple(c + off - side * w), tuple(c + off + side * w), tuple(c + off + lean)]
            faces.append((k, k + 1, k + 2))
    me = bpy.data.meshes.new("grass")
    me.from_pydata(verts, [], faces)
    o = bpy.data.objects.new("grass", me)
    bpy.context.scene.collection.objects.link(o)
    m, nt, bsdf = principled("blade")
    bsdf.inputs["Base Color"].default_value = (0.17, 0.23, 0.055, 1)
    bsdf.inputs["Roughness"].default_value = 0.8
    me.materials.append(m)


def grid_lines():
    m, nt, bsdf = principled("line")
    bsdf.inputs["Base Color"].default_value = (0.02, 0.02, 0.02, 1)
    bsdf.inputs["Emission Color"].default_value = (0.0, 0.25, 0.45, 1)
    bsdf.inputs["Emission Strength"].default_value = 0.6
    def bar(c, s):
        bpy.ops.mesh.primitive_cube_add(size=1, location=c)
        o = bpy.context.active_object
        o.scale = s
        o.data.materials.append(m)
    for i in range(0, 23, 2):
        bar((-1.0, -0.3, i / 10), (0.001, 3.0, 0.0022))
    for i in range(-16, 13, 2):
        bar((-1.0, i / 10, 1.1), (0.001, 0.0022, 2.2))


def clear_scene():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)


def studio():
    sc = bpy.context.scene
    sc.world = sky_world((0.24, 0.33, 0.50), (0.50, 0.53, 0.57), (0.15, 0.14, 0.13), 0.66)
    sun("key", (0.66, -0.52, 0.55), 3.0, (1.0, 0.93, 0.83), 6)
    sun("fill", (-0.80, -0.25, 0.30), 0.45, (0.74, 0.83, 1.0), 30)
    sun("rim", (-0.35, 0.80, 0.50), 2.2, (1.0, 0.92, 0.80), 4)
    sun("rim2", (0.55, 0.78, 0.30), 1.0, (0.85, 0.90, 1.0), 10)
    ground((0.23, 0.235, 0.24), far=True)
    sc.view_settings.exposure = -0.12


def hills():
    """Far ridges sinking into the haze, so the gameplay frame has depth."""
    for ring, (radius, height, colour, seed) in enumerate(
            ((150.0, 7.5, (0.075, 0.115, 0.095), 3), (230.0, 17.0, (0.20, 0.27, 0.34), 8), (320.0, 31.0, (0.36, 0.44, 0.58), 13))):
        rng = np.random.default_rng(seed)
        n = 360
        phase = rng.uniform(0, 6.28, 5)
        verts, faces = [], []
        for i in range(n + 1):
            a = i / n * 2 * math.pi
            h = height * (0.52 + 0.24 * math.sin(a * 5 + phase[0]) + 0.14 * math.sin(a * 11 + phase[1])
                          + 0.08 * math.sin(a * 23 + phase[2]) + 0.04 * math.sin(a * 47 + phase[3]))
            verts += [(radius * math.sin(a), radius * math.cos(a), -1.0), (radius * math.sin(a), radius * math.cos(a), max(h, 0.4))]
        for i in range(n):
            k = i * 2
            faces.append((k, k + 2, k + 3, k + 1))
        me = bpy.data.meshes.new("hill")
        me.from_pydata(verts, [], faces)
        o = bpy.data.objects.new("hill", me)
        bpy.context.scene.collection.objects.link(o)
        m, nt, bsdf = principled("hill")
        bsdf.inputs["Base Color"].default_value = (0, 0, 0, 1)
        bsdf.inputs["Specular IOR Level"].default_value = 0.0
        bsdf.inputs["Emission Color"].default_value = (*colour, 1)
        bsdf.inputs["Emission Strength"].default_value = 1.0
        me.materials.append(m)
        o.visible_shadow = False
        o.visible_diffuse = False


def meadow():
    sc = bpy.context.scene
    sc.world = sky_world((0.085, 0.215, 0.56), (0.80, 0.72, 0.66), (0.075, 0.09, 0.035), 0.95)
    # a late sun low off the right shoulder, ahead: it rims the back and shines through the hair
    sun("sun", (-0.72, -0.56, 0.36), 4.6, (1.0, 0.80, 0.56), 1.0)
    sun("key", (0.55, 0.62, 0.50), 1.75, (1.0, 0.92, 0.80), 20)
    sun("bounce", (0.85, -0.20, 0.25), 0.40, (0.70, 0.82, 1.0), 40)
    ground((0.125, 0.175, 0.045), noise=0.48, far=True)
    grass_tufts()
    hills()
    sc.view_settings.exposure = 0.05


def camera(name, loc, target, vfov=None, ortho=None):
    cd = bpy.data.cameras.new(name)
    co = bpy.data.objects.new(name, cd)
    bpy.context.scene.collection.objects.link(co)
    co.location = loc
    co.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    cd.sensor_fit = "VERTICAL"
    if ortho:
        cd.type = "ORTHO"
        cd.ortho_scale = ortho
    else:
        cd.angle_y = math.radians(vfov)
    cd.clip_end = 2000
    bpy.context.scene.camera = co
    return co


def orbit(target, dist, azimuth, elevation):
    """azimuth 0 is dead ahead of the horse, 90 on its left side, 180 behind."""
    a, e = math.radians(azimuth), math.radians(elevation)
    t = np.array(target, float)
    return tuple(t + dist * np.array([math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)]))


def view_camera(view):
    if view in ("side", "ortho_side"):
        return camera(view, (12, -0.30, 1.08), (0, -0.30, 1.08), ortho=2.62 * 1.0)
    if view == "front":
        return camera(view, (0, -12, 1.08), (0, 0, 1.08), ortho=2.45)
    if view == "back":
        return camera(view, (0, 12, 1.08), (0, 0, 1.08), ortho=2.45)
    if view == "top":
        return camera(view, (0.001, -0.3, 14), (0, -0.3, 0), ortho=2.9)
    if view == "front34":
        t = (0, -0.28, 1.04)
        return camera(view, orbit(t, 6.4, 40, 7), t, 22)
    if view == "rear34":
        t = (0, -0.08, 1.02)
        return camera(view, orbit(t, 6.4, 142, 11), t, 22)
    if view == "head":
        t = (0, -1.14, 1.72)
        return camera(view, orbit(t, 2.6, 58, 4), t, 19)
    if view == "headfront":
        t = (0, -1.2, 1.70)
        return camera(view, orbit(t, 2.6, 14, 6), t, 19)
    if view == "hoof":
        t = (0.1, -0.55, 0.22)
        return camera(view, orbit(t, 1.9, 72, 8), t, 19)
    if view == "game":
        # behind and about 12 degrees above, six metres off, a 56 degree vertical field; the eye
        # looks a little over the horse, as the follow camera does, and a shade to its right
        t = np.array((0.0, 0.0, 1.35))
        eye = np.array(orbit(t, 6.0, 187, 12))
        look = t + np.array((-0.12, -0.55, 0.20))
        return camera(view, tuple(eye), tuple(look), 56)
    if view == "dock":
        t = np.array((0.0, 0.0, 1.35))
        eye = np.array(orbit(t, 6.0, 187, 12))
        return camera(view, tuple(eye), (0.0, 0.86, 1.30), 11)
    if view == "crest":
        t = np.array((0.0, 0.0, 1.35))
        eye = np.array(orbit(t, 6.0, 187, 12))
        return camera(view, tuple(eye), (0.0, -0.70, 1.76), 11)
    if view == "flexed":
        t = (0.14, -0.93, 0.50)
        return camera(view, orbit(t, 1.8, 74, 6), t, 21)
    if view == "gameplay_chase":
        # the follow camera of src/sim/camera.js at a canter, pitch -0.12
        quick = 0.6
        head = np.array((0.0, 0.0, 2.05))
        fwd = np.array((0.0, -math.cos(0.12), -math.sin(0.12)))
        right = np.array((-1.0, 0.0, 0.0))
        anchor = head + right * 0.72 * (1 - quick * 0.7)
        eye = anchor - fwd * (5.7 + quick * 2.1) + np.array((0, 0, 0.28 - quick * 0.22))
        at = anchor + fwd * 12 + np.array((0, 0, 0.1 - quick * 0.5))
        return camera(view, tuple(eye), tuple(at), math.degrees(0.98 + quick * 0.27))
    if view == "gallop":
        t = (0, -0.20, 1.04)
        return camera(view, orbit(t, 7.0, 78, 5), t, 24)
    if view == "canter":
        t = (0, -0.20, 1.05)
        return camera(view, orbit(t, 6.6, 58, 7), t, 23)
    if view == "graze":
        t = (0, -0.38, 0.86)
        return camera(view, orbit(t, 6.4, 66, 9), t, 22)
    if view == "arch":
        t = (0, -0.20, 1.10)
        return camera(view, orbit(t, 6.4, 112, 6), t, 23)
    raise SystemExit(f"unknown view {view}")


def main():
    header, d = load_hero(HERO)
    os.makedirs(OUT, exist_ok=True)
    for view in VIEWS:
        clear_scene()
        setup_render()
        sc = bpy.context.scene
        mats = {name: make_material(name) for name in header["materials"]}
        posed = "arch" if view == "flexed" else view if view in poses.POSES or view in POSES else None
        if view in ("game", "gameplay_chase", "dock", "crest"):
            meadow()
        else:
            studio()
        if posed:
            M = runtime_matrices(posed) if posed in POSES else poses.solve(d, posed)
            pos, nor = skin(d, M)
            low = pos[:, 2].min()
            print(f"pose {posed}: lowest point {low:.3f} m", flush=True)
        else:
            pos, nor = d["pos"], d["nor"]
            if "stand" in POSES:
                pos, nor = skin(d, runtime_matrices("stand"))
            elif view in ("game", "gameplay_chase", "dock", "crest"):
                M = poses.solve(d, "stand")
                pos, nor = skin(d, M)
        build(header, d, pos, nor, mats)
        if GRID and view == "side":
            grid_lines()
        view_camera(view)
        name = f"horse_{view}{'_clay' if CLAY else ''}{'_cutout' if CUTOUT else ''}.png"
        sc.render.filepath = os.path.join(OUT, name)
        bpy.ops.render.render(write_still=True)
        print("wrote", sc.render.filepath, flush=True)


main()
