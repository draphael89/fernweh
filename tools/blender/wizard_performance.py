"""Author and sample the astrological falcon's mantle-opening action in Blender."""

from itertools import pairwise
from math import cos, pi, sin

import bpy
from mathutils import Matrix, Quaternion, Vector
from wizard_plumage import BATTENS, feather_specs, plate_label

FRAME_COUNT = 37
FPS = 24
ACTION = "Hymn | the falcon opens"
# Each batten holds the silk from the leading edge down to the scalloped
# trailing edge. In flight the middle joint rolls up past the shoulder.
SPREAD = (
    ((-0.169, -0.077, 1.543), (-0.163, 0.053, 1.404)),
    ((-0.405, -0.072, 1.693), (-0.369, 0.067, 1.515)),
    ((-0.665, -0.049, 1.730), (-0.598, 0.037, 1.547)),
)


def add_performance_bones(data):
    def add(name, head, tail):
        b = data.edit_bones.new(name)
        b.head, b.tail = head, tail
        b.parent = data.edit_bones["chest"]

    for name, head, tail in BATTENS:
        add(name, head, tail)
    for row, i, root, tip, _, _ in feather_specs():
        add(plate_label(row, i), root, tip)


def travel(a, b, t):
    return Vector(a) + (Vector(b) - Vector(a)) * t


def progress(frame, lag=0):
    # An inward draw, a fast cast, a visible overshoot, then the held spread.
    keys = (
        (1, 0),
        (7 + lag, -0.16),
        (12 + lag, -0.09),
        (21 + lag, 1.09),
        (27 + lag, 0.955),
        (33 + lag, 1),
        (37, 1),
    )
    for (f0, v0), (f1, v1) in pairwise(keys):
        if frame <= f1:
            u = max(0, min(1, (frame - f0) / max(1, f1 - f0)))
            u = u * u * (3 - 2 * u)
            return v0 + (v1 - v0) * u
    return 1


def orientation(direction, normal):
    y = direction.normalized()
    x = y.cross(normal).normalized()
    z = x.cross(y).normalized()
    return Matrix((x, y, z)).transposed().to_quaternion()


def cast_orientation(root, tip, normal, q, row):
    # Primaries form a slotted fan; shorter coverts continue from the shoulder,
    # closing the gap between the wool yoke and the distal remiges.
    sweep = ((29 - 90 * q) if row == "Flight" else (15 - 71 * q)) * pi / 180
    extended = Vector((-cos(sweep), 0.11 + 0.24 * q, sin(sweep)))
    rest = orientation(Vector(tip) - Vector(root), Vector(normal))
    open_ = orientation(extended, Vector((0.08, -0.78, 0.63)))
    return open_ @ rest.inverted()


def correction(rig, name, travelled, rotation, frame, previous):
    # Chest is at rest while authoring; matrix_basis is keyed in bone axes.
    b = rig.pose.bones[name]
    rest = b.bone.matrix_local.to_quaternion()
    local_rot = rest.inverted() @ rotation @ rest
    if name in previous:
        local_rot.make_compatible(previous[name])
    previous[name] = local_rot.copy()
    b.rotation_mode = "QUATERNION"
    b.rotation_quaternion = local_rot
    b.location = rest.inverted() @ travelled
    b.keyframe_insert(data_path="rotation_quaternion", frame=frame, group=name)
    b.keyframe_insert(data_path="location", frame=frame, group=name)


def arc(t):
    return sin(pi * max(0, min(1, t)))


def author_performance(rig):
    scene = bpy.context.scene
    scene.render.fps = FPS
    scene.frame_start, scene.frame_end = 1, FRAME_COUNT
    action = bpy.data.actions.new(ACTION)
    action.use_fake_user = True
    rig.animation_data_create().action = action
    specs = list(feather_specs())
    previous = {}
    # Pose armature-space target transforms on authored beats. Two-frame
    # subdivisions follow the bowed opening arc while preserving editable keys.
    for f in sorted(set(range(1, 38, 2)) | {7, 12, 20, 22, 26, 28, 32, 34, 36}):
        arch = progress(f)
        for j, ((name, head, tail), (opened, end)) in enumerate(zip(BATTENS, SPREAD)):
            d = Vector(tail) - Vector(head)
            delta = d.rotation_difference(Vector(end) - Vector(opened))
            angle, axis = delta.angle, delta.axis
            # Joint arcs lead the cast so the weight appears to travel outward.
            bend = arc(arch) * j * 0.041
            target = travel(head, opened, arch) + Vector((-0.27 * bend, -0.16 * bend, bend))
            correction(rig, name, target - Vector(head), Quaternion(axis, angle * arch), f, previous)
        for row, i, head, tail, n, _ in specs:
            q = i / (8 if row == "Flight" else 6)
            lag = round(q * 3) + (1 if row == "Flight" else 0)
            spread = progress(f, lag)
            rot = cast_orientation(head, tail, n, q, row)
            # Sliding sockets distribute the shorter coverts along the inner spar.
            open_head = (
                Vector(SPREAD[2][0]).lerp(Vector(SPREAD[2][1]), q * 0.88)
                if row == "Flight"
                else Vector(SPREAD[0][0]).lerp(Vector(SPREAD[2][0]), 0.13 + 0.72 * q)
            )
            open_head += Vector((0, -0.006, 0.004)) if row == "Flight" else Vector((0, -0.014, 0.010))
            head_t = arch if row == "Flight" else progress(f, 1)
            p = travel(head, open_head, head_t)
            p += Vector((-0.020, -0.011, 0.079 if row == "Flight" else 0.039)) * arc(head_t)
            correction(
                rig,
                plate_label(row, i),
                p - Vector(head),
                Quaternion(rot.axis, rot.angle * spread),
                f,
                previous,
            )
    for f, name in (
        (1, "Mantle folded"),
        (8, "Gather"),
        (14, "Cast"),
        (24, "Catch the wind"),
        (37, "Hymn held"),
    ):
        scene.timeline_markers.new(name, frame=f)
    scene.frame_set(1)
    return action


def export_performance(rig):
    """Flatten a hand-edited rig against its animated chest / star reference."""
    scene = bpy.context.scene
    saved = scene.frame_current
    axes = Matrix.Rotation(-pi / 2, 3, "X").to_quaternion()
    tracks = {b.name: [] for b in rig.pose.bones if b.name.startswith(("quill.", "iris."))}
    body = {name: [] for name in ("chest", "head", "upper.L", "upper.R", "fore.L", "fore.R")}
    signs = {}
    try:
        for frame in range(1, FRAME_COUNT + 1):
            scene.frame_set(frame)
            for name, track in (*tracks.items(), *body.items()):
                b = rig.pose.bones[name]
                ref = (
                    b.parent if name in body else rig.pose.bones["chest" if name.startswith("quill.") else "star"]
                )
                # Remove the reference's full pose delta, retaining armature axes at rest.
                posed = ref.bone.matrix_local @ ref.matrix.inverted() @ b.matrix
                offset = axes @ (posed.translation - b.bone.head_local)
                delta = posed.to_quaternion() @ b.bone.matrix_local.to_quaternion().inverted()
                quat = axes @ delta @ axes.inverted()
                quat.normalize()
                if name in signs:
                    quat.make_compatible(signs[name])
                signs[name] = quat.copy()
                xyzw = (quat.x, quat.y, quat.z, quat.w)
                sample = xyzw if name in body else (*offset, *xyzw)
                track.append([round(x, 6) for x in sample])
    finally:
        scene.frame_set(saved)
    return {"fps": FPS, "frames": FRAME_COUNT, "tracks": tracks, "body": body}
