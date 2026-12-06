"""In-place character actions, in metres, facing -Y. Each stride starts at left contact."""

from contextlib import contextmanager
from math import cos, floor, pi, radians, sin, sqrt, tau

import bpy
from mathutils import Euler, Matrix, Quaternion, Vector

from wizard_limbs import ANKLE_Y, ANKLE_Z, boot_sole
from wizard_performance import ACTION as HYMN
from wizard_wool import key_gait_wool


# name, scene frames per cycle at 24 fps, travel per cycle, weight-bearing fraction per foot
GAITS = {
    "walk": ("Walk | the meridian survey", 14, 1.80, 0.55),
    "run": ("Run | the falcon pursuit", 10, 3.15, 0.305),
}
BODY = (
    "pelvis",
    "chest",
    "head",
    "upper.L",
    "upper.R",
    "fore.L",
    "fore.R",
    "thigh.L",
    "thigh.R",
    "shin.L",
    "shin.R",
    "foot.L",
    "foot.R",
)
AXES = Matrix.Rotation(-pi / 2, 3, "X").to_quaternion()
IDENTITY = Quaternion()


def add_foot_bones(data):
    for side, sign in ((".L", -1), (".R", 1)):
        foot = data.edit_bones.new("foot" + side)
        foot.head = (sign * 0.095, ANKLE_Y, ANKLE_Z)
        foot.tail = (sign * 0.095, -0.167, 0.034)
        foot.parent = data.edit_bones["shin" + side]


def sole_contour():
    """Sole vertices in the walker's right-ankle space. Reflect lateral X for the left foot."""
    return [
        [round(x - 0.095, 6), round(z - ANKLE_Z, 6), round(ANKLE_Y - y, 6)]
        for ring in boot_sole(1)[:2]
        for x, y, z in ring
    ]


PROFILE = tuple({(z, f) for _, z, f in sole_contour()})


def ankle_height(angle):
    return max(f * sin(angle) - z * cos(angle) for z, f in PROFILE)


def rocker(angle):
    # Integrate the rolling contact radius so that heel, tread and toe successively
    # support the boot without translating the point currently touching the floor.
    n = 8
    return angle / n * sum(ankle_height(angle * (i + 0.5) / n) for i in range(n))


def curve(keys, phase):
    for (p, a), (q, b) in zip(keys, keys[1:]):
        if phase <= q:
            t = max(0, (phase - p) / (q - p))
            return a + (b - a) * t * t * (3 - 2 * t)
    return keys[-1][1]


def rotation(x, y, z):
    return Euler(tuple(radians(a) for a in (x, y, z)), "XYZ").to_quaternion()


def swing_arc(start, end, velocity, u, run):
    # Foot continues rearward at release. The knee then carries it almost
    # straight through before it reaches out and retracts for the next contact.
    keys = (
        (0, start, velocity),
        (0.14, start - (0.10 if run else 0.047), 0),
        (0.52, -0.10 if run else -0.05, 2.8 if run else 2.4),
        (0.86, end + (0.11 if run else 0.044), 0),
        (1, end, velocity),
    )
    for (a, x, dx), (b, y, dy) in zip(keys, keys[1:]):
        if u <= b:
            t = (u - a) / (b - a)
            return (
                (1 + 2 * t) * (1 - t) ** 2 * x
                + t * (1 - t) ** 2 * (b - a) * dx
                + t * t * (3 - 2 * t) * y
                + t * t * (t - 1) * (b - a) * dy
            )
    return end


def ankle_target(gait, sign, phase):
    _, _, stride, stance = GAITS[gait]
    run = gait == "run"
    p = (phase + (0 if sign < 0 else 0.5)) % 1
    strike, release = (7, 58) if run else (-15, 48)
    strike_forward = 0.365 if run else 0.408
    forward = strike_forward - stride * p
    clearance = spread = 0.0
    if p <= stance:
        pitch = curve(((0, strike), (0.22, 0), (0.51, 0), (0.77, 17 if run else 9), (1, release)), p / stance)
    else:
        u = (p - stance) / (1 - stance)
        pitch = curve(
            (
                (0, release),
                (0.25, 68 if run else 42),
                (0.57, 11 if run else -1),
                (0.82, -9 if run else -17),
                (1, strike),
            ),
            u,
        )
        forward = swing_arc(strike_forward - stride * stance, strike_forward, -stride * (1 - stance), u, run)
        clearance = (0.33 if run else 0.112) * sin(pi * u) ** 1.65 * (1 + 0.30 * sin(tau * u))
        spread = (0.040 if run else 0.018) * sin(pi * u) ** 2
    angle = radians(pitch)
    forward += rocker(angle) - rocker(radians(strike))
    position = Vector((sign * (0.100 + spread), -forward, ankle_height(angle) + clearance))
    return position, rotation(pitch, 0, 0)


def set_joint(bone, delta, frame, translation=None):
    axes = bone.bone.matrix_local.to_quaternion()
    bone.rotation_mode = "QUATERNION"
    q = axes.inverted() @ delta @ axes
    q.make_compatible(bone.rotation_quaternion)
    bone.rotation_quaternion = q
    bone.keyframe_insert(data_path="rotation_quaternion", frame=frame, group=bone.name)
    if translation is not None:
        bone.location = axes.inverted() @ translation
        bone.keyframe_insert(data_path="location", frame=frame, group=bone.name)


def leg_rotations(thigh, shin, boot, hip, target, sign):
    """Solve the bent knee from the modeled femur, tibia, and forward knee plane."""
    d = target - hip
    axis = d.normalized()
    pole = Vector((sign * 0.075, -1, 0))
    bend = (pole - axis * pole.dot(axis)).normalized()
    femur = shin.bone.head_local - thigh.bone.head_local
    tibia = boot.bone.head_local - shin.bone.head_local
    along = (femur.length_squared + d.length_squared - tibia.length_squared) / (2 * d.length)
    knee = hip + axis * along + bend * sqrt(max(0, femur.length_squared - along**2))
    thigh_r = femur.rotation_difference(knee - hip)
    shin_r = tibia.rotation_difference(target - knee)
    return thigh_r, shin_r, knee


def body_pose(rig, gait, p, frame, key_arms):
    """Two-link knee solve around a metrical rolling sole; hips and ribs counterrotate."""
    run = gait == "run"
    beat = tau * p
    stride = cos(beat)
    shift = sin(beat - 0.30)
    bounce = sin(2 * beat - 0.48)
    # Deep loading precedes the aerial arc on the pursuit. The walk vaults over
    # the supporting leg with a brief level window for the reader's unobstructed gaze.
    hip_r = rotation(
        12 + 2 * bounce if run else 2 + 1.4 * bounce,
        (5.7 if run else 5.2) * shift,
        -(11.2 if run else 8.6) * stride,
    )
    offset = Vector(
        (
            -(0.025 if run else 0.040) * sin(beat + 0.24),
            (0.014 if run else 0.006) * cos(2 * beat - 0.62),
            (-0.062 if run else -0.047) - (0.057 if run else 0.026) * cos(2 * beat - 1.25),
        )
    )
    foot = [ankle_target(gait, s, p) for s in (-1, 1)]
    pelvis = rig.pose.bones["pelvis"].bone.head_local
    hips = []
    for s, (target, _) in zip((-1, 1), foot):
        thigh = rig.pose.bones["thigh.L" if s < 0 else "thigh.R"].bone.head_local
        hip = pelvis + hip_r @ (thigh - pelvis)
        hips.append(hip)
        dx = hip.x + offset.x - target.x
        dy = hip.y + offset.y - target.y
        reach = 0.44 + sqrt((0.47 - ANKLE_Z) ** 2 + ANKLE_Y**2) - 0.004
        offset.z = min(offset.z, target.z + sqrt(max(0.001, reach**2 - dx**2 - dy**2)) - hip.z)

    set_joint(rig.pose.bones["pelvis"], hip_r, frame, offset)
    cloth_forms = []
    for i, (side, sign) in enumerate(((".L", -1), (".R", 1))):
        thigh, shin, boot = [rig.pose.bones[n + side] for n in ("thigh", "shin", "foot")]
        target, foot_r = foot[i]
        hip = hips[i] + offset
        thigh_r, shin_r, knee = leg_rotations(thigh, shin, boot, hip, target, sign)
        set_joint(thigh, hip_r.inverted() @ thigh_r, frame)
        set_joint(shin, thigh_r.inverted() @ shin_r, frame)
        set_joint(boot, shin_r.inverted() @ foot_r, frame)

        # Rounded fitting forms correspond to the hose, folded boot shaft and last.
        for z, radius in ((0.855, 0.091), (0.76, 0.087), (0.64, 0.080), (0.53, 0.070), (0.47, 0.069)):
            cloth_forms.append((hip + thigh_r @ Vector((0, 0.009, z - 0.91)), radius))
        for z, radius in ((0.41, 0.066), (0.36, 0.077), (0.325, 0.072), (0.24, 0.065), (0.15, 0.061)):
            cloth_forms.append((knee + shin_r @ Vector((0, 0.008, z - 0.47)), radius))
        for f, z, radius in (
            (-0.038, 0.08, 0.055),
            (0.035, 0.072, 0.064),
            (0.108, 0.062, 0.060),
            (0.158, 0.054, 0.045),
        ):
            cloth_forms.append((target + foot_r @ Vector((0, -f, z - ANKLE_Z)), radius))

    # The hand beneath the sun keeps its palm high; the unburdened falcon-side
    # elbow sweeps much farther. The eyes arrive before the metal and feathers.
    twist = cos(beat - 0.42)
    if run:
        chest = rotation(15 + 3.3 * bounce, -7.8 * shift - 3.4, 25.5 * twist - 4)
        neck = rotation(-24.5 - 3.4 * bounce, 4.5 * shift + 2, -13 * twist + 9)
        left_upper = rotation(-9 + 43 * cos(beat - 0.20), 24 + 7.4 * sin(beat - 0.62), 9 * stride)
        right_upper = rotation(-45 - 22 * cos(beat - 0.26), -30 - 4 * shift, -13 + 8 * stride)
        left_fore = rotation(-78 + 19 * cos(beat - 0.62), 9, -12)
        right_fore = rotation(-82 - 12 * cos(beat - 0.61), -20, 27)
    else:
        chest = rotation(2 + 1.7 * bounce, -7.2 * shift + 1.7, 16.8 * twist + 2)
        neck = rotation(-3.2 - 1.6 * bounce, 4.4 * shift - 2, 17 - 8 * twist)
        left_upper = rotation(2 + 26 * cos(beat - 0.22), 17 + 5 * shift, -8 + 6 * stride)
        right_upper = rotation(-38 - 11 * cos(beat - 0.38), -25 - 3 * shift, -5)
        left_fore = rotation(-20 - 9 * cos(beat + 0.28), 3, -8)
        right_fore = rotation(-80 - 7 * sin(beat - 0.62), -11, 23)
    if key_arms:
        for name, q in zip(BODY[1:7], (chest, neck, left_upper, right_upper, left_fore, right_fore)):
            set_joint(rig.pose.bones[name], q, frame)
    # Transform the fitting forms into the resting pelvis coordinates used by the gores.
    hip_inv = hip_r.inverted()
    return [(pelvis + hip_inv @ (v - offset - pelvis), r) for v, r in cloth_forms]


def cycle_curves(action, rig):
    # The Action Editor can preview indefinitely while the studio timeline is set to Hymn.
    bag = action.layers[0].strips[0].channelbag(rig.animation_data.action_slot)
    for fc in bag.fcurves:
        fc.modifiers.new("CYCLES")
        keys = fc.keyframe_points
        if len(keys) < 3:
            continue
        # Set the same central tangent on both copies of the loop seam. Flattening
        # quaternion components independently at the contact key makes a planted
        # ankle hurry and hesitate as the cycle wraps in the Action Editor.
        last = len(keys) - 1
        for i, key in enumerate(keys):
            left, right = keys[(i - 1) % last], keys[(i + 1) % last]
            dx = (keys[1].co.x - keys[0].co.x) / 3
            dy = (right.co.y - left.co.y) / 6
            key.handle_left_type = key.handle_right_type = "FREE"
            key.handle_left = (key.co.x - dx, key.co.y - dy)
            key.handle_right = (key.co.x + dx, key.co.y + dy)


@contextmanager
def preserve_pose(rig):
    scene = bpy.context.scene
    active = rig.animation_data.action
    saved = [(b, b.location.copy(), b.rotation_quaternion.copy(), b.scale.copy()) for b in rig.pose.bones]
    frame, sub = scene.frame_current, scene.frame_subframe
    try:
        yield
    finally:
        rig.animation_data.action = active
        for b, loc, rot, scale in saved:
            b.location, b.rotation_quaternion, b.scale = loc, rot, scale
        scene.frame_set(frame, subframe=sub)


def author_gaits(rig):
    scene = bpy.context.scene
    with preserve_pose(rig):
        rig.animation_data.action = bpy.data.actions[HYMN]
        scene.frame_set(37)
        feathers = {
            b.name: (b.location.copy(), b.rotation_quaternion.copy())
            for b in rig.pose.bones
            if b.name.startswith("quill.")
        }
        for gait, (name, period, _, stance) in GAITS.items():
            action = bpy.data.actions.new(name)
            action.use_fake_user = True
            action.asset_mark()
            action.use_frame_range = True
            action.frame_start, action.frame_end = 1, period + 1
            rig.animation_data.action = action
            for bone in rig.pose.bones:
                bone.matrix_basis = Matrix.Identity(4)
                if bone.name.startswith("iris."):
                    bone.keyframe_insert(data_path="rotation_quaternion", frame=1, group="Closed shutter")
            leg_forms = []
            for i in range(4 * period + 1):
                phase = i / (4 * period)
                frame = 1 + i * 0.25
                forms = body_pose(rig, gait, phase, frame, i % 4 == 0)
                if i < 4 * period:
                    leg_forms.append(forms)
                if i % 4:
                    continue
                for n, (loc, spread_rotation) in feathers.items():
                    # Like the distal gannet primaries, tips react after the spar.
                    feather = rig.pose.bones[n]
                    j = int(n[-2:]) / 9 if n[-2:].isdigit() else 0
                    wave = cos(tau * (phase - 0.055 * j) - 0.70)
                    spread = (
                        (0.235 + 0.074 * wave + 0.030 * cos(2 * tau * phase - 1.1))
                        if gait == "run"
                        else (0.060 + 0.032 * wave)
                    )
                    feather.location = loc * spread
                    feather.rotation_quaternion = IDENTITY.slerp(spread_rotation, spread)
                    feather.keyframe_insert(data_path="rotation_quaternion", frame=frame, group=n)
                    feather.keyframe_insert(data_path="location", frame=frame, group=n)
            key_gait_wool(rig, gait, leg_forms, period, set_joint)
            for label, fraction in (
                ("Left contact", 0),
                ("Load", 0.10),
                ("Passing", 0.23),
                ("Left toe releases", stance),
                ("Right contact", 0.5),
                ("Next left contact", 1),
            ):
                action.pose_markers.new(label).frame = round(1 + period * fraction)
            cycle_curves(action, rig)


def pin_hymn_stance(rig):
    """Author the standing support independently from whichever gait was evaluated last."""
    hip = rig.pose.bones["pelvis"]
    hip_r = rotation(0, -1.5, -3)
    offset = Vector((-0.012, 0.036, -0.057))
    hip.location = (0, 0, 0)
    set_joint(hip, hip_r, 1, offset)
    for sign, side in ((-1, ".L"), (1, ".R")):
        thigh, shin, boot = [rig.pose.bones[prefix + side] for prefix in ("thigh", "shin", "foot")]
        # The forward boot receives the body's weight as the short catch step settles.
        target = Vector(((-0.115, -0.135, ankle_height(0)) if sign < 0 else (0.100, 0.2706, ankle_height(0))))
        socket = hip.bone.head_local + offset + hip_r @ (thigh.bone.head_local - hip.bone.head_local)
        thigh_r, shin_r, _ = leg_rotations(thigh, shin, boot, socket, target, sign)
        for joint in (thigh, shin, boot):
            joint.location = (0, 0, 0)
            joint.scale = (1, 1, 1)
        set_joint(thigh, hip_r.inverted() @ thigh_r, 1)
        set_joint(shin, thigh_r.inverted() @ shin_r, 1)
        set_joint(boot, shin_r.inverted() @ rotation(0, 0, sign * 5), 1)
    for bone in (b for b in rig.pose.bones if b.name.startswith(("hem.", "gore.tip.", "chart.tip."))):
        bone.rotation_quaternion = Quaternion()
        bone.location = (0, 0, 0)
        bone.keyframe_insert(data_path="rotation_quaternion", frame=1, group="Settled coat")
        bone.keyframe_insert(data_path="location", frame=1, group="Settled coat")


def export_gaits(rig):
    scene = bpy.context.scene
    result = {}
    with preserve_pose(rig):
        for gait, (name, _, stride, stance) in GAITS.items():
            action = bpy.data.actions.get(name)
            if not action:
                continue
            rig.animation_data.action = action
            first, last = action.frame_range
            count = max(2, round(4 * (last - first)))
            tracks = {n: [] for n in BODY}
            tracks.update(
                {
                    b.name: []
                    for b in rig.pose.bones
                    if b.name.startswith(("quill.", "hem.", "gore.tip.", "chart.tip."))
                }
            )
            signs = {}
            for i in range(count):
                time = first + (last - first) * i / count
                scene.frame_set(floor(time), subframe=time % 1)
                for n, samples in tracks.items():
                    b = rig.pose.bones[n]
                    posed = (
                        b.parent.bone.matrix_local @ b.parent.matrix.inverted() @ b.matrix
                        if b.parent
                        else b.matrix
                    )
                    t = AXES @ (posed.translation - b.bone.head_local)
                    delta = posed.to_quaternion() @ b.bone.matrix_local.to_quaternion().inverted()
                    q = (AXES @ delta @ AXES.inverted()).normalized()
                    if n in signs:
                        q.make_compatible(signs[n])
                    signs[n] = q
                    samples.append([round(v, 6) for v in (*t, q.x, q.y, q.z, q.w)])
            result[gait] = {
                "frames": count,
                "fps": round(count * scene.render.fps / ((last - first) * scene.render.fps_base), 6),
                "stride": stride,
                "stance": stance,
                "tracks": tracks,
            }
    return result


def study_contacts(rig, travel, first, last, kind):
    """Solve sole contacts against the marked floor across overlapping body actions."""
    import numpy as np

    scene = bpy.context.scene
    pelvis = rig.pose.bones["pelvis"]
    sides = (".L", ".R")
    legs = [[rig.pose.bones[n + side] for n in ("thigh", "shin", "foot")] for side in sides]
    times = np.linspace(first, last, 8 * (last - first) + 1)

    # All positions below are in armature space until the distance travelled is
    # subtracted. The target in that frame is a point on the stationary studio floor.
    def sample(time):
        scene.frame_set(floor(time), subframe=float(time % 1))
        root = Vector((0, travel(time), 0))
        result = []
        for _, _, boot in legs:
            delta = boot.matrix.to_quaternion() @ boot.bone.matrix_local.to_quaternion().inverted()
            result.append((boot.head - root, delta))
        return result

    incoming = sample(first - 0.25)
    starts, ends = sample(first), sample(last)
    soles = [
        [
            Vector((x - boot.bone.head_local.x, y - ANKLE_Y, z - ANKLE_Z))
            for ring in boot_sole(sign)[:2]
            for x, y, z in ring
        ]
        for sign, (_, _, boot) in zip((-1, 1), legs)
    ]
    tracks = {b.name: [] for leg in legs for b in leg}
    locations = []
    for time in times:
        sampled = sample(time)
        hip_r = pelvis.matrix.to_quaternion() @ pelvis.bone.matrix_local.to_quaternion().inverted()
        targets, rotations = [], []
        lower = 0
        for i, (thigh, shin, boot) in enumerate(legs):
            p0, q0 = starts[i]
            p1, q1 = ends[i]

            def ease(t):
                t = max(0, min(1, t))
                return t * t * (3 - 2 * t)

            if kind == "transfer":
                # NLA interpolates joint rotations independently. Preserve its
                # articulated swing and restore the floor to each boot as it loads.
                target, q = sampled[i]
                target = target.copy()
                clearance = max(0, target.z + min((q @ p).z for p in soles[i]))
            elif kind == "walk-in":
                contact = first + 0.5 * (last - first)
                if i:
                    # The rear boot steps through and supports the returning gait.
                    # Its toe stays on the slate as the heel rolls into the next cycle.
                    u = max(0, min(1, (time - first) / (contact - first)))
                    q = q0.slerp(q1, ease((time - contact) / (last - contact)))
                    toe = min(soles[i], key=lambda p: (q1 @ p).z)
                    anchor = p1 + q1 @ toe - q @ toe
                    target = p0.lerp(anchor, ease(u))
                    clearance = 0.112 * sin(pi * u) ** 2
                else:
                    # The forward boot holds until the other has taken the weight.
                    u = max(0, min(1, (time - contact) / (last - contact)))
                    q = q0.slerp(q1, ease(u))
                    target = p0.lerp(p1, ease(u))
                    clearance = 0.125 * sin(pi * u) ** 2
            else:
                duration = last - first if i else last - first - 2
                t = min(1, (time - first) / duration)
                blend = ease(t)
                q = q0.slerp(q1, blend)
                target = p0.lerp(p1, blend)
                clearance = 0
                if not i:
                    # Incoming swing velocity carries through the transfer. The toe
                    # reaches the floor two frames before the pelvis finishes braking.
                    tangent = (p0 - incoming[i][0]) * (4 * duration)
                    target += tangent * (t * (1 - t) ** 2)
                    start_clearance = p0.z + min((q0 @ p).z for p in soles[i])
                    clearance = start_clearance * (1 - blend) + 0.045 * sin(pi * t) ** 2
            target.y += travel(time)
            target.z = clearance - min((q @ p).z for p in soles[i])
            targets.append(target)
            rotations.append(q)
            femur = shin.bone.head_local - thigh.bone.head_local
            tibia = boot.bone.head_local - shin.bone.head_local
            reach = femur.length + tibia.length - 0.001
            delta = target - thigh.head
            lower = min(lower, delta.z + sqrt(max(0, reach * reach - delta.x**2 - delta.y**2)))
        drop = Vector((0, 0, lower))
        locations.append(list(pelvis.location + pelvis.bone.matrix_local.to_quaternion().inverted() @ drop))
        for i, (thigh, shin, boot) in enumerate(legs):
            if kind == "transfer":
                # Preserve the authored knee plane and twist at the ends of a crossfade.
                hip = thigh.head + drop
                axis = (targets[i] - hip).normalized()
                upper, lower_leg = shin.head - thigh.head, boot.head - shin.head
                bend = (upper - axis * upper.dot(axis)).normalized()
                length = (targets[i] - hip).length
                along = (upper.length_squared + length**2 - lower_leg.length_squared) / (2 * length)
                knee = hip + axis * along + bend * sqrt(max(0, upper.length_squared - along**2))
                a = (
                    upper.rotation_difference(knee - hip)
                    @ thigh.matrix.to_quaternion()
                    @ thigh.bone.matrix_local.to_quaternion().inverted()
                )
                b = (
                    lower_leg.rotation_difference(targets[i] - knee)
                    @ shin.matrix.to_quaternion()
                    @ shin.bone.matrix_local.to_quaternion().inverted()
                )
            else:
                a, b, _ = leg_rotations(thigh, shin, boot, thigh.head + drop, targets[i], (-1, 1)[i])
            for bone, q in (
                (thigh, hip_r.inverted() @ a),
                (shin, a.inverted() @ b),
                (boot, b.inverted() @ rotations[i]),
            ):
                axes = bone.bone.matrix_local.to_quaternion()
                local = (axes.inverted() @ q @ axes).normalized()
                if tracks[bone.name]:
                    local.make_compatible(tracks[bone.name][-1])
                tracks[bone.name].append(local)

    name = {
        "catch": "Catch | plant and gather",
        "walk-in": "Step | set out",
        "transfer": f"Transfer | sole contacts at {first}",
    }[kind]
    old = bpy.data.actions.get(name)
    if old and not old.users:
        bpy.data.actions.remove(old)
    action = bpy.data.actions.new(name)
    slot = action.slots.new("OBJECT", rig.name)
    bag = action.layers.new("Final boot contacts").strips.new(type="KEYFRAME").channelbags.new(slot)
    linear = bpy.types.Keyframe.bl_rna.properties["interpolation"].enum_items["LINEAR"].value

    def curves(bone, prop, values):
        for index, component in enumerate(np.asarray(values, dtype=np.float32).T):
            curve = bag.fcurves.new(bone.path_from_id(prop), index=index, group_name=bone.name)
            curve.keyframe_points.add(len(times))
            curve.keyframe_points.foreach_set("co", np.column_stack((times, component)).astype(np.float32).ravel())
            curve.keyframe_points.foreach_set("interpolation", np.full(len(times), linear, np.int32))
            curve.update()

    curves(pelvis, "location", locations)
    for name, keys in tracks.items():
        curves(rig.pose.bones[name], "rotation_quaternion", keys)
    track = rig.animation_data.nla_tracks.new()
    track.name = "Sole contacts | " + str(first)
    track.strips.new(action.name, first, action).extrapolation = "NOTHING"
