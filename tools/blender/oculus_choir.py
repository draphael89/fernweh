"""The Unblinking Choir. Three living ocular valves, in local +Z-forward, +Y-up metres.

Game mesh: blender -b -t 4 -P tools/blender/oculus.py
Editable study: blender -b -t 4 -P tools/blender/oculus_choir.py -- \
  --blend art/blender/unblinking-choir.blend --proof /path/to/frames

Each petal grows from the orbit, turns out into an abalone-like blade, and
settles over the opaque lid in its retracted pose. Only the central animal
opens during the reveal. Its sisters already have the swimmer in their sight.
"""

import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))

# Root azimuth, spiral sweep, length relative to the middle leaf, curl, dorsal lift.
LEAVES = (
    (1.27, 1.92, 1.16, 0.14, 0.70),
    (-2.87, 1.62, 0.91, -0.09, -0.27),
    (-0.60, 1.81, 1.05, 0.10, 0.36),
)
TAU = math.tau
sin, cos = math.sin, math.cos


def mix(a, b, t):
    return np.asarray(a) * (1 - t) + np.asarray(b) * t


def smooth(x):
    x = np.clip(x, 0.0, 1.0)
    return x * x * (3.0 - 2.0 * x)


def leaf_point(core, which, s, v, opened):
    """Sample homologous points of the fleshy, double-curved valve surface."""
    angle, sweep, length, curl, lift = LEAVES[which]
    insertion = core.facial(0.36 + 0.047 * v, angle + 0.16 * v)
    envelope = max(0.0, sin(math.pi * s)) ** 0.70
    if opened:
        # The heel remains in the fleshy collar. The blade gains width away
        # from it, then folds back toward the pupil in a fine recurved tip.
        theta = angle + sweep * (0.38 * s + 0.62 * s * s) + 0.13 * sin(math.pi * s)
        radius = 4.08 + length * (3.38 * sin(2.47 * s) ** 1.22 + 0.35 * s) - 0.91 * s**4
        breadth = 0.18 * (1 - s) + 0.044 + (1.48 + 0.16 * cos(4 * s + which)) * envelope * length
        # Delicate notches break the outer fringe at different points on each blade.
        notches = (
            1.0
            - 0.30 * math.exp(-(((s - 0.59 - 0.06 * which) / 0.051) ** 2))
            - 0.20 * math.exp(-(((s - 0.78 + 0.03 * which) / 0.040) ** 2))
        )
        if v > 0:
            breadth *= notches
        eff = radius + v * breadth
        a = theta + 0.113 * v * envelope + 0.047 * sin(s * 9.6 + which) * v * v * envelope
        x = eff * cos(a)
        y = 0.91 * eff * sin(a) + 1 + lift * envelope
        z = 4.82 + 1.29 * s + 1.19 * sin(math.pi * s) + curl * s
        z += envelope * (0.45 * v + 0.68 * v * v + 0.13 * cos(7.5 * s + which) * v)
        # Upturned pinnae produce a scalloped, rather than cylindrical, edge.
        z += 0.20 * max(0, v) ** 3 * envelope * sin(21 * s + 1.17 * which)
    else:
        theta = angle + 1.37 * s + 0.23 * sin(math.pi * s)
        r = 4.11 * (1 - s) ** 1.26 + 0.10 * s
        breadth = (0.26 * (1 - s) + 0.95 * envelope + 0.49 * sin(math.pi * 0.81 * s) ** 2) * (
            1.0 if which == 1 else 1.08
        )
        x = r * cos(theta) - v * breadth * sin(theta) + 0.083 * which * s
        y = 1 + 0.90 * r * sin(theta) + v * 0.94 * breadth * cos(theta) + 0.071 * which * s
        z = (
            core.lens_z(x, y)
            + 0.79
            + 0.08 * which
            + 0.107 * v * v
            + 0.073 * envelope * sin(7 * s + 3 * v + which)
        )
    projected = np.array((x, y, z))
    return mix(insertion, projected, smooth(s / 0.185))


def pigment(which, s, v):
    lamina = 0.5 + 0.5 * sin(5.1 * s + 0.91 * which + 2.2 * v + 0.79 * sin(s * 8.4 - 3 * v))
    core = mix((0.036, 0.078, 0.100), (0.199, 0.373, 0.344), 0.19 + 0.66 * lamina)
    plum = (0.5 + 0.5 * cos(0.31 + 4.8 * s - 3.6 * v + which * 0.76)) ** 2
    core = mix(core, (0.279, 0.176, 0.309), 0.50 * plum)
    edge = smooth((s - 0.18) / 0.70) * (0.22 + 0.42 * (0.5 + 0.5 * sin(s * 13 + v * 7 + which)))
    return mix(core, (0.524, 0.564, 0.456), edge)


def build_choir_parts(detail, core):
    """Four contiguous branch IDs isolate the choir from all other Oculus."""
    blade = core.Part("Semitranslucent iridophore leaves", core.WEB)
    nacre = core.Part("Rolled nacre margins and suture ridges", core.OPAL)
    socket = core.Part("Muscular hinges and pigmented leaf heels", core.SKIN)
    lumen = core.Part("Recessed luminous crypts of the three leaves", core.LIGHT)
    ns = core.grid(detail, 22, 10, 53)
    for which in range(3):
        phase = (0.14, 0.48, 0.82)[which]
        # Store large sweeps and shade normals independently for the two poses.
        # The strip joints share identical coordinates, including their curled lip.
        for part, vv in (
            (nacre, np.linspace(-1.0, -0.19, core.grid(detail, 5, 3, 10))),
            (blade, np.linspace(-0.19, 1.0, core.grid(detail, 8, 4, 18))),
        ):
            rows = []
            for s in np.linspace(0.00, 1.0, ns):
                row = []
                for v in vv:
                    # Give the reflective, fleshy edge enough relief to catch a
                    # distant sky, while its adjacent veil still trails freely.
                    col = pigment(which, s, v)
                    if part is nacre:
                        inner = smooth((-0.19 - v) / 0.81)
                        col = mix(
                            col,
                            (0.650, 0.614, 0.444),
                            0.13 + 0.43 * inner * (0.6 + 0.4 * cos(7.9 * s + which)),
                        )
                    else:
                        col = mix(col, (0.139, 0.100, 0.183), 0.26 * smooth(v))
                    motion = (33 if part is nacre else 32, s, s, phase)
                    row.append(
                        part.vert(
                            leaf_point(core, which, s, v, True),
                            col,
                            0.26 if part is nacre else 0.60 + 0.14 * sin(3 * s + v) ** 2,
                            motion,
                            sleep=leaf_point(core, which, s, v, False),
                        )
                    )
                rows.append(row)
            for i in range(len(rows) - 1):
                for j in range(len(vv) - 1):
                    s = (i + 0.5) / (ns - 1)
                    v = (vv[j] + vv[j + 1]) * 0.5
                    if part is blade and 0.21 < s < 0.89 and v > 0.29:
                        # The leaf has a handful of gill windows near its distal
                        # fringe. Their placement is independent of tessellation.
                        slit = cos(8.3 * math.pi * s + 1.1 * which + 2.64 * v)
                        if slit > 0.47 + 0.32 * v and v < 0.82 - 0.13 * sin(8 * s + which):
                            continue
                    part.face(
                        (rows[i][j], rows[i + 1][j], rows[i + 1][j + 1], rows[i][j + 1]), (0, 0, 1)
                    )
        for track in (-0.97, -0.40, 0.18, 0.96):
            ss = np.linspace(0.025, 0.997, core.grid(detail, 21, 9, 46))
            paths = [[], []]
            rr = []
            cc = []
            mo = []
            for s in ss:
                v = track + 0.034 * sin(9 * s + 2 * which) * sin(math.pi * s)
                for k, opened in enumerate((True, False)):
                    paths[k].append(
                        leaf_point(core, which, s, v, opened) + np.array([0.0, 0.0, 0.052])
                    )
                taper = max(0.0, sin(math.pi * s)) ** 0.68
                strength = 0.12 if track == -0.97 else 0.076 if track == 0.96 else 0.050
                rr.append(0.016 + strength * taper)
                cc.append(
                    mix(
                        pigment(which, s, v),
                        (0.714, 0.590, 0.409),
                        (0.23 + 0.32 * taper) * (0.72 + 0.28 * cos(5 * s + which)),
                    )
                )
                mo.append((33, s, s, phase))
            core.morph_tube(nacre, *paths, rr, cc, [0.23] * len(ss), mo, core.grid(detail, 5, 3, 8))
        # Raised split veins sweep from the central band back into a slit.
        for j in range(core.grid(detail, 7, 3, 13)):
            start = 0.16 + 0.62 * j / core.grid(detail, 7, 3, 13)
            u = np.linspace(0, 1, core.grid(detail, 6, 3, 12))
            ss = start + 0.124 * u
            vv = -0.19 + 0.89 * u**1.18 + 0.12 * np.sin(u * math.pi) * sin(which + j)
            contours = [
                [
                    leaf_point(core, which, s, v, opened) + np.array([0.0, 0.0, 0.04])
                    for s, v in zip(ss, vv)
                ]
                for opened in (True, False)
            ]
            core.morph_tube(
                nacre,
                *contours,
                [0.058 - 0.044 * t for t in u],
                [mix(pigment(which, s, v), (0.544, 0.534, 0.413), 0.39) for s, v in zip(ss, vv)],
                [0.24] * len(ss),
                [(33, s, s, phase) for s in ss],
                core.grid(detail, 4, 3, 6),
            )
        # Luminous tissue is infrequent, explicitly inlaid in the inner seam:
        # amber at the base and a cool teal glint on the recurved distal edge.
        for j in range(core.grid(detail, 9, 4, 15)):
            s = 0.18 + 0.71 * j / (core.grid(detail, 9, 4, 15) - 1)
            v = -0.56 + 0.060 * sin(8 * s + which)
            across = 0.060 + 0.022 * sin(j * 2.6 + which) ** 2
            length = 0.014 + 0.013 * sin(j * 0.76 + which) ** 2
            rings = []
            sides = core.grid(detail, 9, 5, 15)
            for rad, cap in ((1.0, 0.024), (0.67, 0.059), (0.16, 0.073)):
                r = []
                for k in range(sides):
                    a = TAU * k / sides
                    t = s + length * rad * cos(a)
                    w = v + across * rad * sin(a)
                    points = [
                        leaf_point(core, which, t, w, opened) + np.array([0, 0, cap])
                        for opened in (True, False)
                    ]
                    tint = mix(
                        (0.781, 0.390, 0.149), (0.271, 0.661, 0.546), 0.71 * s + 0.16 * which
                    )
                    intensity = 0.41 + 0.41 * (1 - rad)
                    r.append(
                        lumen.vert(
                            points[0],
                            tint * (0.60 + 0.39 * (1 - rad)),
                            intensity,
                            (34, t, t, phase),
                            sleep=points[1],
                        )
                    )
                rings.append(r)
            lumen.strips(rings, lambda *_: (0, 0, 1), True)
            lumen.face(rings[-1], (0, 0, 1))
        # Soft insertions continue into the skull. They are stationary at their
        # muscle roots; only the portion which overlaps the rolled leaf slides.
        rows = []
        for s in np.linspace(0, 0.31, core.grid(detail, 5, 3, 9)):
            row = []
            for v in np.linspace(-1.08, 1.05, core.grid(detail, 8, 4, 16)):
                h = 0.092 * sin((s / 0.31) * math.pi) * (1 - 0.62 * v * v)
                pts = [
                    leaf_point(core, which, s, v, opened) + np.array([0, 0, h])
                    for opened in (True, False)
                ]
                col = mix(
                    (0.060, 0.047, 0.076),
                    (0.159, 0.176, 0.169),
                    0.33 + 0.34 * sin(4 * v + which + s * 19) ** 2,
                )
                row.append(socket.vert(pts[0], col, 0.41, (35, s, s, phase), sleep=pts[1]))
            rows.append(row)
        socket.strips(rows, lambda *_: (0, 0, 1))
    return [socket, nacre, lumen, blade]


# Spatial order is the player's from the northbound approach. In particular,
# the small, raised, first sister is already watching before its light moves.
ROLES = (
    ("Cantor", (0, 0, 0), 1.03, 0.00, 9, 42),
    ("Upper sister", (-35, 16, -17), 0.78, 0.17, 44, 72),
    ("Lower sister", (29, -7, -19), 0.87, -0.19, 67, 97),
)


def xyz(q):
    return (q[0], -q[2], q[1])


def key(prop, attr, sequence):
    for frame, value in sequence:
        setattr(prop, attr, value)
        prop.keyframe_insert(attr, frame=frame)


def role_materials(core, base, role):
    """Open receptors on both sisters reflect a cold reef before the beam arrives."""
    name, _, _, _, start, finish = ROLES[role]
    result = list(base)
    for index in (core.IRIS, core.LIGHT):
        mat = result[index] = base[index].copy()
        mat.name = f"{name} · {'iris chromatophores' if index == core.IRIS else 'deep crypts'}"
        tree = mat.node_tree
        bs = tree.nodes["Principled BSDF"]
        if index == core.IRIS:
            pigment = bs.inputs["Base Color"].links[0].from_socket
            adapt = tree.nodes.new("ShaderNodeMixRGB")
            adapt.label = "Raking light reaches the iris"
            adapt.inputs[1].default_value = (0.009, 0.040, 0.050, 1.0)
            tree.links.new(pigment, adapt.inputs[2])
            tree.links.new(adapt.outputs[0], bs.inputs["Base Color"])
            tree.links.new(adapt.outputs[0], bs.inputs["Emission Color"])
            key(
                adapt.inputs[0],
                "default_value",
                ((1, 0.035), (start, 0.035), (finish, 0.98), (145, 0.98)),
            )
            key(
                bs.inputs["Emission Strength"],
                "default_value",
                ((1, 0.11), (start, 0.11), (finish, 0.70), (145, 0.70)),
            )
        else:
            mul = bs.inputs["Emission Strength"].links[0].from_node
            key(
                mul.inputs[1],
                "default_value",
                ((1, 0.07), (start, 0.07), (finish, 1.16), (145, 1.0)),
            )
    return result


def pose(core, obj, part, role):
    _, _, _, _, start, finish = ROLES[role]
    choir = int(part.motion[0][0]) >= 32
    core.animate(obj, part)
    data = obj.data.shape_keys
    data.animation_data_clear()
    for shape in list(data.key_blocks)[1:]:
        shape.value = 0.0
        if shape.name.startswith("Sleeping garden"):
            if choir:
                shape.name = "Gather the three valves against the cornea"
                resting = (0.94, 0.18, 0.18)[role]
                key(
                    shape,
                    "value",
                    (
                        (1, resting),
                        (start, resting),
                        (finish, 0.0),
                        (115, 0.028 + 0.009 * role),
                        (145, 0.0),
                    ),
                )
            else:
                obj.shape_key_remove(shape)
        elif shape.name == "Close against the pulse":
            rest = 1.0 if role == 0 else 0.0
            key(shape, "value", ((1, rest), (start, rest), (finish, 0.0), (145, 0.0)))
        elif shape.name == "Follow the swimmer":
            rest = (0.0, 0.52, 0.26)[role]
            key(
                shape,
                "value",
                (
                    (1, rest),
                    (start, rest),
                    (finish, (0.60, 0.31, 0.72)[role]),
                    (145, 0.29 + 0.1 * role),
                ),
            )
        elif shape.name == "Inhale and follow the current":
            keys = [
                (f, 0.5 + 0.45 * math.sin((f - 12) / 26.0 + role * 2.13))
                for f in (1, 25, 49, 73, 97, 121, 145)
            ]
            key(shape, "value", keys)
        elif shape.name == "Choir hood opens":
            key(
                shape,
                "value",
                ((1, 0.15 + 0.06 * role), (start, 0.15 + 0.06 * role), (finish, 0.87), (145, 0.78)),
            )


def native_study(core, options):
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete()
    scene = bpy.context.scene
    scene.name = "Three witnesses of the abyss"
    scene.frame_start = 1
    scene.frame_end = 145
    scene.render.fps = 24
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.length_unit = "METERS"
    base = core.materials()
    for mat in base:
        mat.node_tree.animation_data_clear()
        for node in mat.node_tree.nodes:
            if node.label == "Contracting chromatophores":
                node.inputs[0].default_value = 0.055
    base[core.OPAL].name = "Living nacre · silver, violet and verdigris"
    # The irregular nacre glints against its translucent trailing web. Subtle
    # thin-film interference is most apparent as the curved rim turns away.
    opal = base[core.OPAL].node_tree.nodes["Principled BSDF"]
    opal.inputs["Metallic"].default_value = 0.25
    opal.inputs["Transmission Weight"].default_value = 0.14
    opal.inputs["Coat Weight"].default_value = 0.51
    ensemble = bpy.data.collections.new("The Unblinking Choir")
    scene.collection.children.link(ensemble)
    ensemble.instance_offset = (0, 0, 0)
    ensemble.asset_mark()
    ensemble.asset_data.author = "Fernweh"
    ensemble.asset_data.description = "Three independently posed abyssal animals. Only the cantor opens its eye; two others have already been watching."
    ensemble.asset_data.tags.new("Abyssal fauna")
    ensemble.asset_data.tags.new("Animated ensemble")
    layer = bpy.data.collections.new("Light crossing the deep")
    scene.collection.children.link(layer)
    parts = core.common_parts("studio") + build_choir_parts("studio", core)
    meshes = [part.mesh(base) for part in parts]
    for i, (name, position, scale, yaw, _, _) in enumerate(ROLES):
        col = bpy.data.collections.new(name)
        ensemble.children.link(col)
        root = bpy.data.objects.new(name + " · anatomical origin", None)
        col.objects.link(root)
        root.location = xyz(position)
        root.scale = (scale,) * 3
        root.rotation_euler.z = yaw
        root.empty_display_size = 0.65
        mats = role_materials(core, base, i)
        for part, mesh in zip(parts, meshes):
            obj = bpy.data.objects.new(part.name, mesh.copy())
            col.objects.link(obj)
            obj.parent = root
            obj.data.materials[0] = mats[part.tissue]
            if part.tissue == core.CORNEA:
                coat = obj.modifiers.new("Water path through corneal film", "SOLIDIFY")
                coat.thickness = 0.045
                coat.offset = -1
            pose(core, obj, part, i)
        # Each creature holds its own bearing throughout the event; the right
        # sister drifts towards the visitor even before the key light finds it.
        for f, v in ((1, -0.015), (50, 0.018), (97, 0), (145, -0.012)):
            root.rotation_euler.z = yaw + v * cos(i * 0.83)
            root.keyframe_insert("rotation_euler", frame=f)
    for mesh in meshes:
        bpy.data.meshes.remove(mesh)

    def put(data, pos, aim):
        obj = bpy.data.objects.new(data.name, data)
        layer.objects.link(obj)
        obj.location = xyz(pos)
        obj.rotation_euler = (Vector(xyz(aim)) - obj.location).to_track_quat("-Z", "Y").to_euler()
        return obj

    def panel(name, pos, aim, width, height, power, tint):
        lamp = bpy.data.lights.new(name, "AREA")
        lamp.shape = "RECTANGLE"
        lamp.size = width
        lamp.size_y = height
        lamp.color = tint
        lamp.energy = power
        return put(lamp, pos, aim)

    # In the wide view the mantle edge survives in dark cyan while only the
    # pupils/wet leaves enter the travelling shaft. Keep the abyss legible.
    panel("High blue water", (-26, 30, 12), (0, 2, 0), 16, 5, 4300, (0.35, 0.65, 1.0))
    panel("Return along the mantle", (9, 20, -24), (1, 0, -6), 21, 4, 8200, (0.27, 0.81, 0.84))
    panel("Dim frontal scatter", (-6, -5, 34), (0, 0, 2), 13, 9, 650, (0.35, 0.50, 0.79))
    for i, (name, pos, scale, _, start, finish) in enumerate(ROLES):
        x, y, z = pos
        at = (x, y + 1 * scale, z + 4.9 * scale)
        edge = panel(
            name + " · wake crossing the nacre",
            (x - 9 * scale, y + 12 * scale, z + 11 * scale),
            at,
            5 * scale,
            1.8 * scale,
            1,
            (0.57, 0.78, 1.0),
        )
        copper = panel(
            name + " · reflected amber",
            (x + 10 * scale, y + 1.1 * scale, z + 11 * scale),
            at,
            3 * scale,
            6 * scale,
            1,
            (1.0, 0.51, 0.29),
        )
        for light, dark, bright in ((edge, 340.0, 3200.0), (copper, 38.0, 1030.0)):
            key(
                light.data,
                "energy",
                (
                    (1, dark * scale**2),
                    (start, dark * scale**2),
                    (finish, bright * scale**2),
                    (145, bright * scale**2),
                ),
            )
        panel(
            name + " · cold corneal reflection",
            (x - 3 * scale, y + 5 * scale, z + 13 * scale),
            at,
            1.9 * scale,
            0.24 * scale,
            280.0 * scale**2,
            (0.79, 0.92, 1.0),
        )

    def camera(name, pos, at, lens):
        cam = bpy.data.cameras.new(name)
        cam.lens = lens
        cam.clip_end = 650
        return put(cam, pos, at)

    group = camera("The whole choir", (0, 7.7, 101), (-0.9, 4.15, -4.9), 35.0)
    close = camera("Three valves and one iris", (-4.7, 4.15, 30.8), (0, 1.36, 5.2), 32)
    eye = camera("At the corneal film", (-2.8, 3.3, 19.8), (0, 1.03, 5.6), 40)
    world = scene.world
    if bpy.app.version < (5, 0, 0):
        world.use_nodes = True
    nodes = world.node_tree.nodes
    link = world.node_tree.links.new
    bg = nodes["Background"]
    tex = nodes.new("ShaderNodeTexCoord")
    xyznode = nodes.new("ShaderNodeSeparateXYZ")
    link(tex.outputs["Normal"], xyznode.inputs[0])
    gradient = nodes.new("ShaderNodeValToRGB")
    r = gradient.color_ramp
    r.elements[0].position = 0.0
    r.elements[0].color = (0.007, 0.013, 0.035, 1)
    r.elements[1].position = 0.62
    r.elements[1].color = (0.030, 0.075, 0.100, 1)
    link(xyznode.outputs["Z"], gradient.inputs[0])
    link(gradient.outputs[0], bg.inputs[0])
    bg.inputs[1].default_value = 0.46
    scene.render.engine = "CYCLES"
    scene.render.threads_mode = "FIXED"
    scene.render.threads = 4
    scene.cycles.samples = 18
    scene.cycles.max_bounces = 6
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 1340
    scene.render.resolution_y = 700
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene["Sequence"] = (
        "At frame 1 the cantor is shut. Its sisters' pupils are physically open throughout. The cantor opens by 42; the upper left and lower right come into the light by 72 and 97."
    )
    for frame, name in (
        (1, "Only cold glints"),
        (9, "First valve parts"),
        (42, "Cantor open"),
        (72, "Upper sister in light"),
        (97, "All three watching"),
    ):
        scene.timeline_markers.new(name, frame=frame)
    scene.camera = group
    scene.frame_set(1)
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == "VIEW_3D":
                space = area.spaces.active
                space.overlay.show_overlays = False
                space.shading.color_type = "VERTEX"
                space.region_3d.view_distance = 65
                space.region_3d.view_perspective = "CAMERA"
                space.region_3d.view_camera_zoom = 17.0
    bpy.context.preferences.filepaths.save_version = 0
    if options.blend:
        options.blend.parent.mkdir(parents=True, exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=str(options.blend.resolve()), compress=True)
    if options.proof:
        options.proof.mkdir(parents=True, exist_ok=True)
        if options.quick:
            scene.render.resolution_percentage = 46
            scene.cycles.samples = 6
        for label, cam, frame in (
            ("cold", group, 1),
            ("one", group, 42),
            ("three", group, 97),
            ("fold", close, 1),
            ("bloom", close, 97),
            ("cornea", eye, 97),
        ):
            scene.frame_set(frame)
            scene.camera = cam
            scene.render.filepath = str((options.proof / (label + ".png")).resolve())
            bpy.ops.render.render(write_still=True)
        if options.blend:
            core.asset_preview(ensemble, options.proof / "three.png")
            scene.frame_set(1)
            scene.camera = group
            scene.render.filepath = "//"
            scene.render.resolution_percentage = 100
            scene.cycles.samples = 18
            bpy.ops.wm.save_as_mainfile(filepath=str(options.blend.resolve()), compress=True)


if __name__ == "__main__":
    import oculus

    native_study(oculus, oculus.options)
