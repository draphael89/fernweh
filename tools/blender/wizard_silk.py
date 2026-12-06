"""Bake the two free scarf ends into the locomotion actions for playback in Blender.

The Hunt renderer simulates the two ends against the live wind. These bones deform
only the studio scarf. Their keyed rotations let an artist scrub or edit either gait.
"""

from math import cos, floor, pi, sin, tau
import bpy
from mathutils import Quaternion, Vector
from wizard_locomotion import GAITS, preserve_pose

SEGMENTS = (9, 7)


def centre(tail, u):
    length = (1.22, 0.86)[tail]
    return Vector(
        (
            -0.04 + 0.08 * tail - 0.39 * u + 0.13 * sin(u * tau + tail * 0.5) * u,
            0.130 + 0.46 * u + 0.15 * sin(pi * u) ** 2 + 0.035 * tail,
            1.526 - length * u + 0.10 * sin(u * pi * 2.1) * u,
        )
    )


def joint(tail, index):
    return f"silk.{('long', 'short')[tail]}.{index + 1:02d}"


def add_silk_bones(armature):
    for tail, count in enumerate(SEGMENTS):
        parent = armature.edit_bones["chest"]
        for i in range(count):
            bone = armature.edit_bones.new(joint(tail, i))
            bone.head, bone.tail = centre(tail, i / count), centre(tail, (i + 1) / count)
            bone.parent = parent
            bone.use_connect = i > 0
            bone["studio_silk"] = True
            parent = bone


def ribbon_weights(tail):
    count = SEGMENTS[tail]
    spine = [centre(tail, i / count) for i in range(count + 1)]
    spans = [b - a for a, b in zip(spine, spine[1:])]

    def skin(vertex):
        p = Vector(vertex)
        nearest, along = float("inf"), 0
        for i, span in enumerate(spans):
            u = max(0, min(1, (p - spine[i]).dot(span) / span.length_squared))
            d = (p - spine[i] - span * u).length_squared
            if d < nearest:
                nearest, along = d, i + u
        t = max(0, min(count - 1, along - 0.5))
        left = floor(t)
        if left == count - 1:
            return {joint(tail, left): 1}
        return {joint(tail, left): 1 - (t - left), joint(tail, left + 1): t - left}

    return skin


def solve_tail(tail, speed, chest_frames, dt, speeds=None):
    count = SEGMENTS[tail]
    rest = [centre(tail, i / count) for i in range(count + 1)]
    lengths = [(b - a).length for a, b in zip(rest, rest[1:])]
    points = [chest_frames[0] @ p for p in rest]
    previous = [p.copy() for p in points]
    frames = []
    # Integrate the same stride repeatedly so the recorded orbit starts in a settled wake.
    cycles = 2 if speeds is not None else 10
    for cycle in range(cycles):
        for frame, chest in enumerate(chest_frames):
            phase = tau * frame / len(chest_frames)
            acceleration = 0
            if speeds is not None:
                # In the traveller's frame a launch throws the ribbon toward +Y;
                # braking carries the free tip forward past its previous resting line.
                speed = speeds[frame]
                acceleration = (speed - speeds[frame - 1]) / dt
                phase *= 5
            points[0] = chest @ rest[0]
            for i in range(1, count + 1):
                u = i / count
                eddy = sin(phase - 4 * u + tail * 1.4)
                air = Vector(
                    (
                        (-1.1 if tail == 0 else 0.8) + (1 + speed * 0.38) * eddy * u,
                        1.4 + 0.39 * speed**2 + 1.1 * cos(2 * phase - 4 * u) + acceleration,
                        -9.81 + 0.06 * speed**2 + u * 1.4 * sin(2 * phase - 3 * u),
                    )
                )
                delta = points[i] - previous[i]
                previous[i] = points[i].copy()
                points[i] += delta * (1 - 3.6 * dt) + air * dt**2
            for _ in range(9):
                for i, length in enumerate(lengths):
                    span = points[i + 1] - points[i]
                    correction = span * (1 - length / max(0.0001, span.length))
                    if i:
                        points[i] += correction * 0.46
                        points[i + 1] -= correction * 0.54
                    else:
                        points[i + 1] -= correction
                    # The ribbon leaves the knot over the back of the doublet and belt.
                    p = points[i + 1]
                    back = 0.325 if p.z < 1.02 else 0.245
                    if 0.22 < p.z < 1.50 and abs(p.x) < 0.38:
                        p.y = max(p.y, back * max(0, 1 - (p.x / 0.38) ** 2) ** 0.5)
            if cycle == cycles - 1:
                frames.append([p.copy() for p in points])
    return frames


def key_gait_silk(rig):
    scene = bpy.context.scene
    # Setting another action can otherwise leave a channel at its last evaluated value.
    for tail, count in enumerate(SEGMENTS):
        for i in range(count):
            b = rig.pose.bones[joint(tail, i)]
            b.rotation_mode = "QUATERNION"
            b.rotation_quaternion = Quaternion()
            b.keyframe_insert(data_path="rotation_quaternion", frame=1, group="Silk pennants")
    with preserve_pose(rig):
        for name, period, stride, _ in GAITS.values():
            action = bpy.data.actions[name]
            rig.animation_data.action = action
            first = round(action.frame_start)
            subs = 6
            chest = rig.pose.bones["chest"]
            chests = []
            for n in range(period * subs):
                scene.frame_set(first + n // subs, subframe=(n % subs) / subs)
                chests.append(chest.matrix @ chest.bone.matrix_local.inverted())
            fps = scene.render.fps / scene.render.fps_base
            for tail, count in enumerate(SEGMENTS):
                history = solve_tail(tail, stride * fps / period, chests, 1 / (fps * subs))
                for n in range(0, len(history) + 1, subs // 2):
                    phase = n % len(history)
                    ref = chests[phase].to_quaternion()
                    inv = chests[phase].inverted()
                    p = [inv @ v for v in history[phase]]
                    parent_pose = ref @ chest.bone.matrix_local.to_quaternion()
                    parent_rest = chest.bone.matrix_local.to_quaternion()
                    for i in range(count):
                        b = rig.pose.bones[joint(tail, i)]
                        rest = b.bone.matrix_local.to_quaternion()
                        axis = (centre(tail, (i + 1) / count) - centre(tail, i / count)).normalized()
                        towards = (p[i + 1] - p[i]).normalized()
                        roll = 0.17 * (i / count) * sin(tau * phase / len(history) - 3 * i / count + tail)
                        orient = ref @ Quaternion(towards, roll) @ axis.rotation_difference(towards) @ rest
                        local = (parent_pose @ parent_rest.inverted() @ rest).inverted() @ orient
                        local.make_compatible(b.rotation_quaternion)
                        b.rotation_quaternion = local
                        b.keyframe_insert(
                            data_path="rotation_quaternion", frame=first + n / subs, group="Silk pennants"
                        )
                        parent_rest, parent_pose = rest, orient
            # ACTION editor playback can extend past the marked stride.
            bag = action.layers[0].strips[0].channelbag(rig.animation_data.action_slot)
            for curve in bag.fcurves:
                if 'pose.bones["silk.' in curve.data_path:
                    curve.modifiers.new("CYCLES")


def study_silk(rig, bag, chests, speeds):
    """Both freely hanging lengths keep their own velocity across the body's NLA cuts."""
    import numpy as np
    from wizard_drape import study_channels

    scene = bpy.context.scene
    dt = scene.render.fps_base / (scene.render.fps * 4)
    n = len(chests)
    # Keys follow simulated chords. The two materials use their own mass and bend models.
    indices = np.arange(0, n + 1, 2)
    times = scene.frame_start + indices / 4
    chest_rest = rig.data.bones["chest"].matrix_local.to_quaternion()
    for tail, count in enumerate(SEGMENTS):
        history = solve_tail(tail, 0, chests, dt, speeds)
        bones = [rig.pose.bones[joint(tail, i)] for i in range(count)]
        rest = [b.bone.matrix_local.to_quaternion() for b in bones]
        axis = [(centre(tail, (i + 1) / count) - centre(tail, i / count)).normalized() for i in range(count)]
        rotations = [[] for _ in bones]
        for t in indices:
            k = int(t % n)
            ref = chests[k].to_quaternion()
            inv = chests[k].inverted()
            points = [inv @ v for v in history[k]]
            parent_pose, parent_rest = ref @ chest_rest, chest_rest
            for i, bone in enumerate(bones):
                towards = (points[i + 1] - points[i]).normalized()
                roll = 0.13 * (i / count) * sin(5 * tau * k / n - 3 * i / count + tail)
                orient = ref @ Quaternion(towards, roll) @ axis[i].rotation_difference(towards) @ rest[i]
                local = ((parent_pose @ parent_rest.inverted() @ rest[i]).inverted() @ orient).normalized()
                if rotations[i]:
                    local.make_compatible(rotations[i][-1])
                rotations[i].append(local)
                parent_rest, parent_pose = rest[i], orient
        for i, bone in enumerate(bones):
            study_channels(bag, bone, times, np.array(rotations[i]), "Free silk pennants", False)
