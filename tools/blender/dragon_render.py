"""Renders assets/dragon.hero for judging. What is drawn is the exported file itself: its
positions, its shading normals, vertex colour with baked occlusion, skinned here by the same
linear blend as the GPU and posed from the clips in its own header (read by this script's own
player, not the game's, so the two check each other).

    blender -b --factory-startup --python-exit-code 1 --python tools/blender/dragon_render.py -- --out DIR
        [--hero PATH] [--views side,front34,rear34,top,front,head,under] [--clip NAME --t SECONDS]
        [--strip CLIP:N[:VIEW]] [--size 960x540] [--clay] [--samples 32] [--ground]

--views renders stills and joins them into turnaround.png; --strip renders N poses across a clip
from one view into strip-CLIP.png, read left to right, top to bottom. --ground lays level ground
where the file says a standing dragon's soles are (for the clips that end on it).
"""
import base64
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
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def arg(name, default):
    return type(default)(ARGS[ARGS.index(name) + 1]) if name in ARGS else default


HERO = arg("--hero", os.path.join(ROOT, "assets", "dragon.hero"))
OUT = arg("--out", os.path.join(ROOT, "out", "dragon"))
VIEWS = [v for v in arg("--views", "").split(",") if v]
CLIP = arg("--clip", "")
T = arg("--t", 0.0)
STRIPS = [ARGS[i + 1] for i, a in enumerate(ARGS) if a == "--strip"]
SIZE = [int(v) for v in arg("--size", "960x540").split("x")]
CLAY = "--clay" in ARGS
SAMPLES = arg("--samples", 32)
COLS = arg("--cols", 0)
GROUND = "--ground" in ARGS

# name: (azimuth from the front toward the dragon's left, elevation, distance, target in Blender metres, lens mm)
CAMERAS = {
    "side": (90, 4, 150, (0, 6, -1), 50),
    "front34": (38, 12, 140, (0, 2, 0), 50),
    "rear34": (140, 16, 140, (0, 6, 0), 50),
    "top": (0, 88, 195, (0, 6, 0), 50),
    "front": (0, 4, 140, (0, 0, 0), 50),
    "under": (60, -38, 170, (0, 4, 0), 50),
    "head": (52, 8, 24, (0, -19.5, 4.6), 55),
    "headside": (90, 2, 22, (0, -20.5, 4.4), 55),
    "body": (75, 10, 60, (0, 0, -1), 50),
    "ground": (55, 6, 165, (0, 2, 5), 50),
    "fight": (20, -6, 190, (0, 0, 0), 35),
    # for what lies on the ground
    "down34": (40, 30, 100, (0, 4, -7), 50),
    "downrear": (150, 26, 100, (0, 6, -7), 50),
    "downright": (-55, 24, 100, (0, 4, -7), 50),
    "low": (78, 4, 90, (0, 4, -6), 50),
    "lowfront": (12, 5, 80, (0, -4, -6), 50),
    "above": (0, 88, 120, (0, 6, 0), 50),
    "headlow": (-40, 9, 34, (-3, -19, -8), 50),
    "tailend": (140, 24, 30, (0, 33, -1), 50),
    "tailtop": (180, 70, 34, (0, 32, -1), 50),
    "far": (62, 8, 420, (0, 6, 0), 50),
}


def to_blender(v):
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
    return header, dict(
        pos=get("position", np.float32, 3).astype(float), nor=get("normal", np.float32, 3).astype(float),
        col=get("color", np.uint8, 4).astype(float) / 255.0, extra=get("extra", np.uint8, 4).astype(int),
        joints=get("joints", np.uint8, 4).astype(int), weights=get("weights", np.uint8, 4).astype(float) / 255.0,
        idx=idx,
    )


# ------------------------------------------------------------------------------- this script's own player

def quat_mul(a, b):
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return np.array([aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx,
                     aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz])


def quat_matrix(q):
    x, y, z, w = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
                     [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
                     [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)]])


def pose_matrices(header, clip_name, seconds):
    """Skinning matrices (engine space, 3x4 a bone) for a moment of a clip; rest if no clip."""
    bones = header["bones"]
    n = len(bones)
    quats = np.tile(np.array([0, 0, 0, 1.0]), (n, 1))
    travel = np.zeros(3)
    curves = {}
    if clip_name:
        c = header["performance"]["clips"][clip_name]
        rot = np.frombuffer(base64.b64decode(c["rot"]), "<i2").reshape(c["frames"], len(c["bones"]), 4) / 32767.0
        f = seconds * c["fps"]
        f = f % c["frames"] if c["loop"] else min(max(f, 0), c["frames"] - 1)
        a = min(int(math.floor(f)), c["frames"] - 1)
        b = (a + 1) % c["frames"] if c["loop"] else min(a + 1, c["frames"] - 1)
        t = f - a
        for k, bone in enumerate(c["bones"]):
            qa, qb = rot[a, k], rot[b, k]
            if qa @ qb < 0:
                qb = -qb
            q = qa * (1 - t) + qb * t
            quats[bone] = q / np.linalg.norm(q)
        if "pos" in c:
            travel = np.array(c["pos"][a]) * (1 - t) + np.array(c["pos"][b]) * t
        curves = {k: v[a] * (1 - t) + v[b] * t for k, v in c.get("curves", {}).items()}
    world = [None] * n
    heads = [None] * n
    M = np.zeros((n, 3, 4))
    for i, b in enumerate(bones):
        head = np.array(b["head"])
        if b["parent"] < 0:
            world[i] = quats[i]
            heads[i] = head + travel
        else:
            p = b["parent"]
            world[i] = quat_mul(world[p], quats[i])
            heads[i] = heads[p] + quat_matrix(world[p]) @ (head - np.array(bones[p]["head"]))
        R = quat_matrix(world[i])
        M[i, :, :3] = R
        M[i, :, 3] = heads[i] - R @ head
    return M, curves


def skinned(h, M, air=0.0):
    pos = h["pos"].copy()
    sail = h["extra"][:, 0] == 1
    pos[sail] += h["nor"][sail] * (air * h["extra"][sail, 1:2] / 255.0 * 1.9)
    P = np.zeros_like(pos)
    N = np.zeros_like(pos)
    for k in range(4):
        m = M[h["joints"][:, k]]
        w = h["weights"][:, k:k + 1]
        P += w * (np.einsum("nij,nj->ni", m[:, :, :3], pos) + m[:, :, 3])
        N += w * np.einsum("nij,nj->ni", m[:, :, :3], h["nor"])
    N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
    return to_blender(P), to_blender(N)


# ------------------------------------------------------------------------------- the stage

def material(name, kind):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    for node in list(nt.nodes):
        nt.nodes.remove(node)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    col = nt.nodes.new("ShaderNodeVertexColor")
    col.layer_name = "Shown"
    rough = nt.nodes.new("ShaderNodeAttribute")
    rough.attribute_name = "Rough"
    nt.links.new(col.outputs["Color"], bsdf.inputs["Base Color"])
    # Matte, as the game draws it: no metal, almost no gloss, so the sky is not mirrored in the hide.
    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Specular IOR Level"].default_value = 0.02
    if kind == "sail":
        bsdf.inputs["Roughness"].default_value = 0.9
        bsdf.inputs["Subsurface Weight"].default_value = 0.0
        tr = nt.nodes.new("ShaderNodeBsdfTranslucent")
        mul = nt.nodes.new("ShaderNodeMixRGB")
        mul.blend_type = "MULTIPLY"
        mul.inputs["Fac"].default_value = 1.0
        mul.inputs["Color2"].default_value = (2.6, 1.1, 0.5, 1)
        nt.links.new(col.outputs["Color"], mul.inputs["Color1"])
        nt.links.new(mul.outputs["Color"], tr.inputs["Color"])
        add = nt.nodes.new("ShaderNodeMixShader")
        add.inputs["Fac"].default_value = 0.45
        nt.links.new(bsdf.outputs["BSDF"], add.inputs[1])
        nt.links.new(tr.outputs["BSDF"], add.inputs[2])
        nt.links.new(add.outputs["Shader"], out.inputs["Surface"])
        return m
    if kind == "eye":
        nt.links.new(col.outputs["Color"], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = 2.0
        bsdf.inputs["Roughness"].default_value = 0.08
    else:
        bsdf.inputs["Roughness"].default_value = {"horn": 0.62, "tooth": 0.45, "mouth": 0.55}.get(kind, 0.85)
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return m


def stage():
    scene = bpy.context.scene
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    scene.render.engine = "BLENDER_EEVEE"
    scene.eevee.taa_render_samples = SAMPLES
    scene.render.resolution_x, scene.render.resolution_y = SIZE
    scene.render.image_settings.file_format = "PNG"
    scene.render.film_transparent = False
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    world = bpy.data.worlds.new("sky")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    bg = nt.nodes["Background"]
    grad = nt.nodes.new("ShaderNodeTexGradient")
    coord = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.38
    ramp.color_ramp.elements[0].color = (0.50, 0.56, 0.62, 1)
    ramp.color_ramp.elements[1].position = 0.75
    ramp.color_ramp.elements[1].color = (0.16, 0.30, 0.58, 1)
    mapr = nt.nodes.new("ShaderNodeMapRange")
    mapr.inputs["From Min"].default_value = -1
    mapr.inputs["From Max"].default_value = 1
    nt.links.new(coord.outputs["Generated"], sep.inputs["Vector"])
    nt.links.new(sep.outputs["Z"], mapr.inputs["Value"])
    nt.links.new(mapr.outputs["Result"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bg.inputs["Color"])
    nt.nodes.remove(grad)
    bg.inputs["Strength"].default_value = 1.0
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    scene.collection.objects.link(sun)
    sun.data.energy = 4.2
    sun.data.angle = math.radians(2.0)
    sun.rotation_euler = (math.radians(52), math.radians(8), math.radians(-128))
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.data.clip_start, cam.data.clip_end = 0.5, 2000
    return scene, cam


def aim(cam, view):
    az, el, dist, target, lens = CAMERAS[view]
    az, el = math.radians(az), math.radians(el)
    target = Vector(target)
    # azimuth 0 stands in front of the dragon (which faces -Y); 90 is off its left side (+X)
    offset = Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el))) * dist
    cam.location = target + offset
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = lens


def build(header, h):
    mesh = bpy.data.meshes.new("dragon")
    P, _ = skinned(h, pose_matrices(header, "", 0)[0])
    mesh.from_pydata(P.tolist(), [], h["idx"][:, [0, 2, 1]].tolist())      # the turn into Blender's axes mirrors the winding
    mesh.polygons.foreach_set("use_smooth", np.ones(len(mesh.polygons), bool))
    shown = h["col"][:, :3] ** 2 * (0.28 + 0.72 * h["col"][:, 3:4])      # the file holds square roots
    if CLAY:
        shown = np.tile(np.array([[0.55, 0.52, 0.48]]), (len(P), 1)) * (0.25 + 0.75 * h["col"][:, 3:4])
    attr = mesh.color_attributes.new("Shown", "FLOAT_COLOR", "POINT")
    attr.data.foreach_set("color", np.concatenate([shown, np.ones((len(P), 1))], 1).astype(np.float32).ravel())
    ra = mesh.attributes.new("Rough", "FLOAT", "POINT")
    ra.data.foreach_set("value", (h["extra"][:, 1] / 255.0).astype(np.float32))
    kinds = header["materials"]
    for name in kinds:
        mesh.materials.append(material(name, "hide" if CLAY else name))
    mat = h["extra"][:, 0]
    mesh.polygons.foreach_set("material_index", np.minimum(mat[h["idx"][:, 0]], len(kinds) - 1).astype(np.int32))
    mesh.update()
    obj = bpy.data.objects.new("dragon", mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def set_pose(obj, header, h, clip, seconds):
    M, curves = pose_matrices(header, clip, seconds)
    P, N = skinned(h, M, curves.get("air", 0.0))
    obj.data.vertices.foreach_set("co", P.astype(np.float32).ravel())
    mesh = obj.data
    mesh.normals_split_custom_set_from_vertices(N.tolist())
    mesh.update()


def tile(paths, out, cols):
    imgs = []
    for p in paths:
        im = bpy.data.images.load(p)
        w, hgt = im.size
        px = np.array(im.pixels[:], np.float32).reshape(hgt, w, 4)
        imgs.append(px)
        bpy.data.images.remove(im)
    hgt, w = imgs[0].shape[:2]
    rows = math.ceil(len(imgs) / cols)
    sheet = np.zeros((rows * hgt, cols * w, 4), np.float32)
    sheet[..., 3] = 1
    for i, px in enumerate(imgs):
        r, c = divmod(i, cols)
        y0 = (rows - 1 - r) * hgt
        sheet[y0:y0 + hgt, c * w:(c + 1) * w] = px
    im = bpy.data.images.new("sheet", cols * w, rows * hgt, alpha=False)
    im.pixels.foreach_set(sheet.ravel())
    im.filepath_raw = out
    im.file_format = "PNG"
    im.save()
    bpy.data.images.remove(im)


def main():
    os.makedirs(OUT, exist_ok=True)
    header, h = load_hero(HERO)
    scene, cam = stage()
    obj = build(header, h)
    if GROUND:
        z = header["performance"]["ground"]
        mesh = bpy.data.meshes.new("ground")
        mesh.from_pydata([(-400, -400, z), (400, -400, z), (400, 400, z), (-400, 400, z)], [], [(0, 1, 2, 3)])
        earth = bpy.data.materials.new("ground")
        earth.use_nodes = True
        bsdf = earth.node_tree.nodes["Principled BSDF"]
        bsdf.inputs["Base Color"].default_value = (0.30, 0.27, 0.22, 1)
        bsdf.inputs["Roughness"].default_value = 0.95
        mesh.materials.append(earth)
        scene.collection.objects.link(bpy.data.objects.new("ground", mesh))
    if VIEWS:
        set_pose(obj, header, h, CLIP, T)
        paths = []
        for view in VIEWS:
            aim(cam, view)
            scene.render.filepath = os.path.join(OUT, f"view-{view}.png")
            bpy.ops.render.render(write_still=True)
            paths.append(scene.render.filepath)
        tile(paths, os.path.join(OUT, f"turnaround{'-' + CLIP if CLIP else ''}{'-clay' if CLAY else ''}.png"), COLS or (3 if len(paths) > 4 else 2))
        for p in paths:
            os.remove(p)
    for spec in STRIPS:
        parts = spec.split(":")
        clip, n = parts[0], int(parts[1])
        view = parts[2] if len(parts) > 2 else "front34"
        c = header["performance"]["clips"][clip]
        seconds = (c["frames"] if c["loop"] else c["frames"] - 1) / c["fps"]
        aim(cam, view)
        paths = []
        for i in range(n):
            t = seconds * i / (n if c["loop"] else max(n - 1, 1))
            set_pose(obj, header, h, clip, t)
            scene.render.filepath = os.path.join(OUT, f"strip-{clip}-{i:02d}.png")
            bpy.ops.render.render(write_still=True)
            paths.append(scene.render.filepath)
        tile(paths, os.path.join(OUT, f"strip-{clip}-{view}.png"), COLS or min(n, 4))
        for p in paths:
            os.remove(p)
    print("rendered to", OUT)


main()
