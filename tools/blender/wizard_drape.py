"""Pinned, bias-cut half-cloak. Solve the tailor's pattern in Blender, then bind its settled shell."""

from math import cos, floor, hypot, isfinite, pi, sin, sqrt, tau

import bpy
import numpy as np
from wizard_mesh import LOOM_UV, WARP_ENDS, WEFT_PICKS, YARN_PITCH
from mathutils import Vector

ACROSS = 36
DOWN = 48
SETTLED = 45


def clamp(v):
    return max(0.0, min(1.0, v))


def smooth(v):
    t = clamp(v)
    return t * t * (3 - 2 * t)


# The short storm mantle is flared, and carries a raised brass device on the back.
# These sections include the brocade and piping that stand above its wool shell.
YOKE_FORM = [
    (1.10, 0, 0.006, 0.229, 0.167),
    (1.17, 0, 0.009, 0.304, 0.229),
    (1.23, 0, 0.009, 0.349, 0.242),
    (1.34, 0, 0.008, 0.338, 0.237),
    (1.42, 0, 0.006, 0.308, 0.224),
    (1.48, 0, 0.005, 0.285, 0.207),
    (1.51, 0, 0.004, 0.258, 0.185),
    (1.54, 0, 0.003, 0.209, 0.159),
    (1.57, 0, 0, 0.133, 0.117),
]


# Rear extent of the right glove, gauntlet and sleeve through a full Hunt walk and
# run cycle, expressed in the cloak's rest frame. The smaller end sections turn
# the fit allowance smoothly back into the normal coat and shoulder forms.
ARM_SWEEP = [
    (0.77, 0.29, 0.145, 0.045, 0.045),
    (0.86, 0.296, 0.114, 0.084, 0.115),
    (0.96, 0.285, 0.094, 0.111, 0.153),
    (1.08, 0.274, 0.087, 0.133, 0.162),
    (1.18, 0.266, 0.081, 0.147, 0.174),
    (1.29, 0.249, 0.087, 0.150, 0.189),
    (1.37, 0.230, 0.082, 0.140, 0.188),
    (1.44, 0.221, 0.061, 0.123, 0.164),
    (1.49, 0.211, 0.030, 0.098, 0.111),
    (1.525, 0.180, 0.005, 0.066, 0.060),
]


def over_sleeve(x, y, z):
    for low, high in zip(ARM_SWEEP, ARM_SWEEP[1:]):
        if low[0] <= z <= high[0]:
            t = (z - low[0]) / (high[0] - low[0])
            cx, cy, rx, ry = [a + (b - a) * t for a, b in zip(low[1:], high[1:])]
            u = (x - cx) / rx
            if abs(u) < 1:
                y = max(y, cy + ry * sqrt(1 - u * u) + 0.012)
            break
    return x, y, z


def shoulder_clearance(x, y, z):
    for lower, upper in zip(YOKE_FORM, YOKE_FORM[1:]):
        if lower[0] <= z <= upper[0]:
            t = (z - lower[0]) / (upper[0] - lower[0])
            cy, rx, ry = [a + (b - a) * t for a, b in zip(lower[2:], upper[2:])]
            length = hypot(x / rx, (y - cy) / ry)
            scale = max(1, 1.055 / length)
            return x * scale, cy + (y - cy) * scale, z
    return x, y, z


def cut(u, v):
    # From the centre-back clasp to the outer shoulder seam. Two unequal bias-cut
    # tails fall on either side of a high arch that keeps the chart exposed.
    arch = sin(pi * u) ** 1.28
    end_z = 0.49 * (1 - u) + 0.245 * u + 0.26 * arch
    z = (1 - v) * (1.481 + 0.048 * u + 0.018 * sin(pi * u)) + v * end_z
    inside = 0.045 + 0.020 * v + 0.247 * v**1.48
    outside = 0.260 + 0.235 * sin(0.77 * pi * v) + 0.136 * v
    x = inside + (outside - inside) * u
    back = 0.174 + 0.136 * v + 0.178 * v**1.60
    flank = 0.065 + 0.094 * v + 0.084 * v * v
    y = back + (flank - back) * u + 0.047 * sin(pi * u)
    # The slack of a 2:1 cartridge pleat is present in the rest lengths. Each
    # sewn gather fans out slightly on the bias toward the two hand-cut points.
    phase = tau * (3.55 * u + 0.18 * v + 0.085 * sin(pi * v + u * 2))
    radius = (0.014 + 0.024 * sin(pi * v * 0.91) ** 0.76) * (0.85 + 0.15 * sin(pi * u))
    ridge = radius * (sin(phase) - 0.25 * cos(2 * phase))
    return over_sleeve(
        *shoulder_clearance(x + 0.64 * ridge, y + 0.82 * ridge, z + 0.009 * cos(phase) * sin(pi * v))
    )


def solver_mesh(collection, name, vertices, faces):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    collection.objects.link(obj)
    return obj


def collider(collection, name, rings):
    """Smooth closed form. The invisible fit allowance includes the coat beneath the cloak."""
    segments = 40
    verts = [
        (cx + rx * cos(tau * i / segments), cy + ry * sin(tau * i / segments), z)
        for z, cx, cy, rx, ry in rings
        for i in range(segments)
    ]
    faces = []
    for row in range(len(rings) - 1):
        for i in range(segments):
            p, k = row * segments, (i + 1) % segments
            faces.append((p + i, p + k, p + segments + k, p + segments + i))
    faces += [tuple(reversed(range(segments))), tuple(range(len(verts) - segments, len(verts)))]
    obj = solver_mesh(collection, name, verts, faces)
    obj.modifiers.new("Worn over the robe", "COLLISION")
    obj.collision.thickness_outer = 0.009
    obj.collision.cloth_friction = 4
    obj.display_type = "WIRE"
    return obj


def drape_solver():
    scene = bpy.context.scene
    previous = scene.frame_current
    atelier = bpy.data.collections.new("Half-cloak | editable cloth study")
    scene.collection.children.link(atelier)
    forms = bpy.data.collections.new("Half-cloak | fitting forms")
    atelier.children.link(forms)
    collider(
        forms,
        "Form | fitted coat and hip",
        [
            (0.10, 0, 0.04, 0.30, 0.24),
            (0.26, 0, 0.042, 0.365, 0.300),
            (0.46, 0, 0.035, 0.329, 0.258),
            (0.67, 0, 0.021, 0.291, 0.221),
            (0.90, 0, 0.008, 0.221, 0.166),
            (1.055, 0, 0, 0.164, 0.129),
            (1.16, 0, 0, 0.168, 0.125),
            (1.35, 0, 0, 0.198, 0.127),
            (1.49, 0, 0, 0.219, 0.127),
            (1.56, 0, 0, 0.145, 0.100),
        ],
    )
    collider(forms, "Form | short mantle over the shoulders", YOKE_FORM)
    collider(forms, "Form | right arm travel in the gait", ARM_SWEEP)
    # Keep the small wind field inside the atelier so it never couples to unrelated simulations.
    bpy.ops.object.effector_add(type="WIND", location=(-0.8, -0.6, 0.80))
    wind = bpy.context.object
    for previous_collection in list(wind.users_collection):
        previous_collection.objects.unlink(wind)
    atelier.objects.link(wind)
    wind.name = "Fitting breeze | off the right shoulder"
    wind.rotation_euler = Vector((0.72, 1.0, 0.11)).to_track_quat("Z", "Y").to_euler()
    wind.field.strength = 7
    wind.field.flow = 1.2
    wind.field.noise = 0

    stride = ACROSS + 1
    verts = [cut(i / ACROSS, j / DOWN) for j in range(DOWN + 1) for i in range(stride)]
    faces = [
        (j * stride + i, j * stride + i + 1, (j + 1) * stride + i + 1, (j + 1) * stride + i)
        for j in range(DOWN)
        for i in range(ACROSS)
    ]
    source = solver_mesh(atelier, "Pattern | bias-cut half-cloak", verts, faces)
    source["Cut"] = "Cartridge-pleated across the right shoulder. Short inner tail clears the chart."
    source["Fitting frame"] = SETTLED
    pin = source.vertex_groups.new(name="Stitches | shoulder gathers and waist stay")
    for j in range(DOWN + 1):
        for i in range(stride):
            u = i / ACROSS
            # A short stay at the shoulder seam holds the shell off the raised arm.
            fall = 2.2 + 7.0 * u * u
            weight = 1.0 if j <= 1 else 1 - smooth((j - 1) / fall)
            # A hidden waist stay prevents the entire drape from winding around the arm.
            stay = ((u - 0.16) / 0.092) ** 2 + ((j / DOWN - 0.40) / 0.069) ** 2
            weight = max(weight, 1 - smooth(stay))
            if weight > 0.001:
                pin.add([j * stride + i], weight, "REPLACE")
    cloth = source.modifiers.new("Fit | weight, gathers and crosswind", "CLOTH")
    settings = cloth.settings
    settings.quality = 8
    settings.mass = 0.22
    settings.air_damping = 8
    settings.tension_stiffness = 32
    settings.compression_stiffness = 28
    settings.shear_stiffness = 15
    settings.bending_stiffness = 10
    settings.bending_damping = 1.7
    settings.vertex_group_mass = pin.name
    settings.pin_stiffness = 1
    settings.time_scale = 0.42
    settings.effector_weights.gravity = 0.64
    settings.effector_weights.collection = atelier
    collision = cloth.collision_settings
    collision.collection = forms
    collision.distance_min = 0.005
    collision.collision_quality = 4
    collision.use_self_collision = True
    collision.self_distance_min = 0.005
    collision.self_friction = 3
    finish = source.modifiers.new("Press fine ripples after fitting", "SMOOTH")
    finish.factor = 0.34
    finish.iterations = 3
    cloth.point_cache.frame_start = 1
    cloth.point_cache.frame_end = SETTLED
    try:
        for frame in range(1, SETTLED + 1):
            scene.frame_set(frame)
        result = source.evaluated_get(bpy.context.evaluated_depsgraph_get())
        points = [v.co.copy() for v in result.data.vertices]
        travel = max((p - Vector(rest)).length for p, rest in zip(points, verts))
        if not all(isfinite(c) for p in points for c in p) or not 0.008 < travel < 2.0:
            raise RuntimeError(f"Invalid half-cloak fit; largest displacement was {travel:.4f} m")
        source["Maximum fitting displacement, m"] = round(travel, 4)
        print(f"Half-cloak: fitted {len(points)} vertices over {SETTLED} frames; max travel {travel:.3f} m")
    finally:
        atelier.hide_render = True
        atelier.hide_viewport = True
        scene.frame_set(previous)
    return points


CAGE_ROWS, CAGE_COLS = 7, 5


def cage_bone(row, col):
    return f"drape.{row:02d}.{col:02d}"


def cage_weights(u, v):
    # Parameter space is shared by both faces of the cloth, every turned hem,
    # and the centre lines of the trim. Adjacent folds can nearly touch in 3D.
    x, y = clamp(u) * (CAGE_COLS - 1), clamp(v) * (CAGE_ROWS - 1)
    col, row = min(int(x), CAGE_COLS - 2), min(int(y), CAGE_ROWS - 2)
    dx, dy = x - col, y - row
    return {
        cage_bone(row, col): (1 - dx) * (1 - dy),
        cage_bone(row, col + 1): dx * (1 - dy),
        cage_bone(row + 1, col): (1 - dx) * dy,
        cage_bone(row + 1, col + 1): dx * dy,
    }


def cutting_table(source):
    """Unfold the unsimulated, gathered cloth and restore its physical yarn pitch."""
    # Work on the cut alone. The hidden study may have a live cloth modifier or
    # be in an excluded collection when a costume is reopened in the atelier.
    active = bpy.context.view_layer.objects.active
    selected = bpy.context.selected_objects[:]
    for obj in selected:
        obj.select_set(False)
    mesh = source.data.copy()
    table = bpy.data.objects.new("Cutting table", mesh)
    bpy.context.collection.objects.link(table)
    bpy.context.view_layer.objects.active = table
    table.select_set(True)
    try:
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.unwrap(method="MINIMUM_STRETCH", iterations=60, no_flip=True, correct_aspect=False, margin=0)
        bpy.ops.object.mode_set(mode="OBJECT")
        uv = mesh.uv_layers.active
        loops = np.empty(len(mesh.loops), np.int32)
        mesh.loops.foreach_get("vertex_index", loops)
        values = np.empty((len(loops), 2), np.float32)
        uv.uv.foreach_get("vector", values.ravel())
        flat = np.empty((len(mesh.vertices), 2))
        flat[loops] = values
        quads = flat[loops].reshape(-1, 4, 2)
        diag1, diag2 = quads[:, 2] - quads[:, 0], quads[:, 3] - quads[:, 1]
        area = 0.5 * np.abs(diag1[:, 0] * diag2[:, 1] - diag1[:, 1] * diag2[:, 0]).sum()
        scale = sqrt(sum(face.area for face in mesh.polygons) / area)
        grid = flat.reshape(DOWN + 1, ACROSS + 1, 2)
        across = (grid[:, -1] - grid[:, 0]).mean(axis=0)
        across /= np.linalg.norm(across)
        down = np.array([-across[1], across[0]])
        if np.dot((grid[-1] - grid[0]).mean(axis=0), down) < 0:
            down *= -1
        # The outer shoulder bears the bias. Both tails and the turned guard
        # keep the same counts and orientation from the cut through the solve.
        chart = (grid - grid[0, ACROSS // 2]) @ np.column_stack((across, down)) * scale
        bias = pi / 4
        chart = chart @ np.array([[cos(bias), sin(bias)], [-sin(bias), cos(bias)]])
        pattern_uv = source.data.uv_layers.get(LOOM_UV) or source.data.uv_layers.new(name=LOOM_UV)
        repeat = YARN_PITCH * np.array([WARP_ENDS, WEFT_PICKS])
        pattern_uv.uv.foreach_set("vector", (chart.reshape(-1, 2)[loops] / repeat).astype(np.float32).ravel())
        return chart
    finally:
        if table.mode == "EDIT":
            bpy.ops.object.mode_set(mode="OBJECT")
        bpy.data.objects.remove(table, do_unlink=True)
        bpy.data.meshes.remove(mesh)
        for obj in selected:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = active


def build_drape(m, points=None):
    if points is None:
        points = drape_solver()
    cut_chart = cutting_table(bpy.data.objects["Pattern | bias-cut half-cloak"])
    stride = ACROSS + 1
    normals = []
    for j in range(DOWN + 1):
        for i in range(stride):
            across = points[j * stride + min(i + 1, ACROSS)] - points[j * stride + max(0, i - 1)]
            down = points[min(j + 1, DOWN) * stride + i] - points[max(j - 1, 0) * stride + i]
            normals.append(across.cross(down).normalized())

    def fabric(u, v, depth=0):
        # All seams follow the same bilinear fitted surface, including the lining and turnbacks.
        x, y = clamp(u) * ACROSS, clamp(v) * DOWN
        i, j = min(int(x), ACROSS - 1), min(int(y), DOWN - 1)
        pos = Vector((0, 0, 0))
        for di, wi in ((0, 1 - x + i), (1, x - i)):
            for dj, wj in ((0, 1 - y + j), (1, y - j)):
                index = (j + dj) * stride + i + di
                pos += wi * wj * (points[index] + depth * normals[index])
        return pos

    def panel(name, mat, u0, u1, v0, v1, depth, cols, rows, reverse=False):
        chart = None
        if mat in ("wine", "garnet"):
            xs = np.linspace(u0, u1, cols + 1) * ACROSS
            ys = np.linspace(v0, v1, rows + 1)[:, None] * DOWN
            i, j = np.minimum(xs.astype(int), ACROSS - 1), np.minimum(ys.astype(int), DOWN - 1)
            u, v = (xs - i)[..., None], (ys - j)[..., None]
            chart = (1 - v) * ((1 - u) * cut_chart[j, i] + u * cut_chart[j, i + 1]) + v * (
                (1 - u) * cut_chart[j + 1, i] + u * cut_chart[j + 1, i + 1]
            )
        m.surface(
            "Half-cloak | " + name,
            mat,
            [
                cage_weights(u0 + (u1 - u0) * i / cols, v0 + (v1 - v0) * j / rows)
                for j in range(rows + 1)
                for i in range(cols + 1)
            ],
            [
                [fabric(u0 + (u1 - u0) * i / cols, v0 + (v1 - v0) * j / rows, depth) for i in range(cols + 1)]
                for j in range(rows + 1)
            ],
            wrap=False,
            flip=reverse,
            chart=chart,
        )

    panel("vermilion broadcloth", "garnet", 0, 1, 0, 1, 0.002, ACROSS, DOWN)
    panel("plum lining", "lining", 0, 1, 0, 1, -0.002, ACROSS, DOWN, True)
    panel("turned lower guard", "wine", 0, 1, 0.945, 1, 0.0029, ACROSS, 4)

    def binding(name, mat, uv, depth, radius, sides):
        m.tube(
            "Half-cloak | " + name,
            mat,
            [cage_weights(u, v) for u, v in uv for _ in range(sides)],
            [fabric(u, v, depth) for u, v in uv],
            radius,
            sides,
        )

    # Small toggle loops hold the gathered top edge against the short yoke.
    for u in (0.09, 0.51, 0.87):
        binding(
            "bronze shoulder toggle",
            "brass",
            [(u + x, 0.018) for x in (-0.032, -0.018, 0.018, 0.032)],
            0.006,
            [0.0027, 0.004, 0.004, 0.0027],
            8,
        )
        binding(
            "braided toggle loop",
            "silk",
            [
                (u + x, v)
                for x, v in [
                    (-0.011, 0.001),
                    (-0.011, 0.014),
                    (-0.009, 0.024),
                    (0.009, 0.024),
                    (0.011, 0.014),
                    (0.011, 0.001),
                ]
            ],
            0.007,
            0.0017,
            6,
        )
    # Fold four edges around the real thickness of the lining.
    for axis, edge in [("u", 0), ("u", 1), ("v", 0), ("v", 1)]:
        n = DOWN if axis == "u" else ACROSS

        def edge_uv(t, offset):
            e = offset if edge == 0 else 1 - offset
            return (e, t) if axis == "u" else (t, e)

        hem = [edge_uv(i / n, 0) for i in range(n + 1)]

        m.surface(
            "Half-cloak | hand-rolled edge",
            "wine",
            [cage_weights(*uv) for _ in range(3) for uv in hem],
            [[fabric(*uv, d) for uv in hem] for d in [-0.002, 0, 0.002]],
            wrap=False,
            flip=(axis == "u") == (edge == 1),
        )
        for offset, r, mat in [(0, 0.0019, "brass"), (0.016, 0.00115, "silk")]:
            binding("couched binding", mat, [edge_uv(i / n, offset) for i in range(n + 1)], 0.0034, r, 6)
    for level, mat, r in [(0.941, "brass", 0.002), (0.958, "silk", 0.0016)]:
        binding("guard piping", mat, [(i / ACROSS, level) for i in range(ACROSS + 1)], 0.0033, r, 6)


def add_drape_bones(rig, wizard):
    """Bind the paired shell and its trimmings to the open 7 × 5 support lattice."""
    mesh = wizard.data
    names = list(wizard["Pattern pieces"])
    ids = np.empty(len(mesh.polygons), np.int32)
    mesh.attributes["Pattern Piece"].data.foreach_get("value", ids)

    def pattern_vertices(suffix):
        faces = np.flatnonzero(ids == names.index("Half-cloak | " + suffix))
        return sorted({i for k in faces for i in mesh.polygons[int(k)].vertices})

    outer, inner = pattern_vertices("vermilion broadcloth"), pattern_vertices("plum lining")
    if len(outer) != (DOWN + 1) * (ACROSS + 1) or len(inner) != len(outer):
        raise ValueError("The fitted cloak needs matching outer cloth and lining grids")
    centre = [(mesh.vertices[a].co + mesh.vertices[b].co) * 0.5 for a, b in zip(outer, inner)]
    if cage_bone(0, 0) not in wizard.vertex_groups:
        # Refit older costumes without repeating the cloth solve or disturbing edited vertices.
        # The same tailoring pass supplies the exact material coordinates for every trim ring.
        from wizard_mesh import ClothMesh

        binding = ClothMesh()
        build_drape(binding, points=centre)
        cloth_ids = {i for i, name in enumerate(names) if name.startswith("Half-cloak | ")}
        selected = np.flatnonzero(np.isin(ids, list(cloth_ids)))
        vert_ids = sorted({i for k in selected for i in mesh.polygons[int(k)].vertices})
        if len(vert_ids) != len(binding.verts) or any(
            tuple(vert_ids[i] for i in face) != tuple(mesh.polygons[int(k)].vertices)
            for face, k in zip(binding.faces, selected, strict=True)
        ):
            raise ValueError("Half-cloak topology changed since its fitting")
        used = {g.group for i in vert_ids for g in mesh.vertices[i].groups}
        for index in used:
            wizard.vertex_groups[index].remove(vert_ids)
        for name, entries in binding.skin.items():
            group = wizard.vertex_groups.get(name) or wizard.vertex_groups.new(name=name)
            for i, weight in entries:
                group.add([vert_ids[i]], weight, "REPLACE")

    active = bpy.context.view_layer.objects.active
    was_selected = rig.select_get()
    bpy.context.view_layer.objects.active = rig
    rig.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    try:
        for row in range(CAGE_ROWS):
            for col in range(CAGE_COLS):
                j = row * DOWN // (CAGE_ROWS - 1)
                i = col * ACROSS // (CAGE_COLS - 1)
                pos = centre[j * (ACROSS + 1) + i]
                name = cage_bone(row, col)
                bone = rig.data.edit_bones.get(name) or rig.data.edit_bones.new(name)
                bone.parent = rig.data.edit_bones["chest"]
                bone.use_connect = False
                bone.head, bone.tail = pos, pos + Vector((0, -0.035, 0))
                bone.roll = 0
    finally:
        bpy.ops.object.mode_set(mode="OBJECT")
        rig.select_set(was_selected)
        bpy.context.view_layer.objects.active = active


def study_channels(bag, bone, times, values, group, with_location):
    """Retain enough editable keys for 2 mm position and three-quarter-degree rotation accuracy."""
    # All components of a quaternion share their key times so interpolation follows
    # one material frame. Constant tracks still override the underlying gait.
    values = np.asarray(values, dtype=float)
    scales = np.array(([0.002] * 3 if with_location else []) + [0.00654] * 4)
    keep = {0, len(times) - 1}
    stack = [(0, len(times) - 1)]
    while stack:
        a, b = stack.pop()
        if b <= a + 1:
            continue
        t = ((times[a + 1 : b] - times[a]) / (times[b] - times[a]))[:, None]
        error = (values[a + 1 : b] - ((1 - t) * values[a] + t * values[b])) / scales
        norms = np.linalg.norm(error, axis=1)
        middle = int(np.argmax(norms))
        if norms[middle] > 1:
            i = middle + a + 1
            keep.add(i)
            stack.extend(((a, i), (i, b)))
    indices = sorted(keep)
    linear = bpy.types.Keyframe.bl_rna.properties["interpolation"].enum_items["LINEAR"].value
    for n in range(values.shape[1]):
        loc = with_location and n < 3
        index = n if loc or not with_location else n - 3
        path = bone.path_from_id("location" if loc else "rotation_quaternion")
        curve = bag.fcurves.new(path, index=index, group_name=group)
        curve.keyframe_points.add(len(indices))
        co = np.column_stack((times[indices], values[indices, n])).astype(np.float32)
        curve.keyframe_points.foreach_set("co", co.ravel())
        curve.keyframe_points.foreach_set("interpolation", np.full(len(indices), linear, np.int32))
        curve.update()


def bake_fabric_study(rig, travel):
    """Layer continuous secondary motion over the evaluated walk, brake and standing strips."""
    from wizard_silk import study_silk

    scene = bpy.context.scene
    name = "Fabric | survey, pursuit and halt"
    previous = bpy.data.actions.get(name)
    if previous and not previous.users:
        bpy.data.actions.remove(previous)
    action = bpy.data.actions.new(name)
    slot = action.slots.new("OBJECT", rig.name)
    layer = action.layers.new("Fabric")
    bag = layer.strips.new(type="KEYFRAME").channelbags.new(slot)
    chests, speeds = bake_drape_actions(rig, study=(action, bag, travel))
    study_silk(rig, bag, chests, speeds)
    track = rig.animation_data.nla_tracks.new()
    track.name = "Fabric follow-through"
    strip = track.strips.new(action.name, scene.frame_start, action)
    strip.extrapolation = "NOTHING"
    strip.blend_type = "REPLACE"


def bake_drape_actions(rig, study=None):
    """Run the game's cloth solver against Blender's evaluated body and save native F-curves."""
    import json
    from pathlib import Path
    import subprocess

    from mathutils import Quaternion
    from wizard_locomotion import AXES, GAITS, preserve_pose
    from wizard_performance import ACTION as HYMN

    bones = [rig.pose.bones[cage_bone(r, c)] for r in range(CAGE_ROWS) for c in range(CAGE_COLS)]
    scene = bpy.context.scene
    fps = scene.render.fps / scene.render.fps_base
    solver = Path(__file__).with_name("bake-wizard-drape.mjs")
    rest = [list(AXES @ b.bone.head_local) for b in bones]
    joints = {k: list(AXES @ rig.data.bones[k].head_local) for k in ("pelvis", "chest")}
    inv_axes = AXES.inverted()

    def pose(name):
        b = rig.pose.bones[name]
        q = AXES @ b.matrix.to_quaternion() @ b.bone.matrix_local.to_quaternion().inverted() @ inv_axes
        return {"t": list(AXES @ b.matrix.translation), "q": [q.x, q.y, q.z, q.w]}

    def frame():
        record = {k: pose(k) for k in joints}
        for plural, prefix in (
            ("thighs", "thigh"),
            ("shins", "shin"),
            ("feet", "foot"),
            ("uppers", "upper"),
            ("forearms", "fore"),
        ):
            record[plural] = [pose(prefix + "." + side) for side in ("L", "R")]
        return record

    clips = [(name, True, stride * fps / period) for name, period, stride, _ in GAITS.values()]
    clips.append((HYMN, False, 0))
    if study:
        clips = [(study[0].name, True, 0)]
    with preserve_pose(rig):
        for name, loop, speed in clips:
            action = bpy.data.actions[name]
            if study:
                first, last = scene.frame_start, scene.frame_end + 1
            else:
                rig.animation_data.action = action
                first, last = action.frame_range
            # A gait has one duplicate pose at its closing key. The nonperiodic
            # cast includes its final recovery frame so its settling remains visible.
            count = round((last - first) * 4) + (0 if loop else 1)
            times = first + np.arange(count) / 4
            frames = []
            parent_inverses = []
            speeds = []
            chest = rig.pose.bones["chest"]
            for time in times:
                scene.frame_set(floor(time), subframe=float(time % 1))
                frames.append(frame())
                if study:
                    travel = study[2]
                    v = (travel(time + 0.25) - travel(time)) * fps * 4
                    frames[-1]["speed"] = v
                    speeds.append(v)
                parent_inverses.append(chest.bone.matrix_local @ chest.matrix.inverted())
            payload = dict(rest=rest, joints=joints, frames=frames, dt=1 / (4 * fps), loop=loop, speed=speed)
            result = subprocess.run(
                ["node", str(solver)], input=json.dumps(payload), text=True, capture_output=True
            )
            if result.returncode:
                raise RuntimeError(f"{name}: cloth solver exited {result.returncode}: {result.stderr.strip()}")
            response = json.loads(result.stdout)
            samples = response["frames"] if isinstance(response, dict) else response
            if len(samples) != count or any(len(row) != len(bones) for row in samples):
                raise ValueError(f"{name}: incorrect number of simulated cloth samples")
            bag = study[1] if study else action.layers[0].strips[0].channelbag(rig.animation_data.action_slot)
            keys = np.append(times, last) if loop else times
            linear = bpy.types.Keyframe.bl_rna.properties["interpolation"].enum_items["LINEAR"].value
            for j, b in enumerate(bones):
                b.rotation_mode = "QUATERNION"
                rest_rot = b.bone.matrix_local.to_quaternion()
                inv_rest = rest_rot.inverted()
                transforms = np.empty((len(keys), 7), np.float32)
                previous = None
                for k, history in enumerate(samples):
                    node = history[j]
                    t = inv_axes @ Vector(node["t"])
                    x, y, z, w = node["q"]
                    skin = inv_axes @ Quaternion((w, x, y, z)).normalized() @ AXES
                    inv_parent = parent_inverses[k]
                    loc = inv_rest @ ((inv_parent @ t) - b.bone.head_local)
                    rot = (inv_rest @ inv_parent.to_quaternion() @ skin @ rest_rot).normalized()
                    if previous:
                        rot.make_compatible(previous)
                    transforms[k] = (*loc, *rot)
                    previous = rot
                if loop:
                    transforms[-1] = transforms[0]
                if not np.all(np.isfinite(transforms)):
                    raise ValueError(f"{name}: invalid cloth transform for {b.name}")
                if study:
                    study_channels(bag, b, keys[::2], transforms[::2], "Half-cloak", True)
                    continue
                for component in range(7):
                    channel = "location" if component < 3 else "rotation_quaternion"
                    index = component if component < 3 else component - 3
                    path = b.path_from_id(channel)
                    old = bag.fcurves.find(path, index=index)
                    if old:
                        bag.fcurves.remove(old)
                    curve = bag.fcurves.new(path, index=index, group_name="Half-cloak | fitted broadcloth")
                    curve.keyframe_points.add(len(keys))
                    co = np.column_stack((keys, transforms[:, component])).astype(np.float32)
                    curve.keyframe_points.foreach_set("co", co.ravel())
                    curve.keyframe_points.foreach_set("interpolation", np.full(len(keys), linear, np.int32))
                    if loop:
                        curve.modifiers.new("CYCLES")
                    curve.update()
            print(f"{name}: baked {len(keys)} cloth poses on {len(bones)} controls")
            if study:
                return [m.inverted() for m in parent_inverses], speeds
