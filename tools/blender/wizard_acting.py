"""Key poses for the sun-reader's hymn, in anatomical rest axes, degrees.

The head finds the light first. The hand draws it near, then casts outward while the
other shoulder takes the weight of the wing. Keys at the same beats deform the mantle.
"""

from math import radians
import bpy
from mathutils import Euler

JOINTS = ("chest", "head", "upper.L", "upper.R", "fore.L", "fore.R")
# Six local rotations at each beat: chest, head, left/right upper arm, left/right elbow.
BEATS = (
    (1, ((-2, 3, -3), (2, -3, 13), (-9, 8, -3), (-18, -17, -8), (-16, 0, 0), (-65, -8, 9))),
    (5, ((4, 1, 1), (-10, -8, 34), (-7, 10, -5), (-28, -14, 0), (-19, 0, 0), (-82, -3, 17))),
    (11, ((26, -14, 16), (-17, 6, 31), (-13, 13, 4), (-41, -22, 8), (-35, -8, 0), (-99, 4, 28))),
    (18, ((3, 7, 0), (-9, -6, 24), (-11, 39, -10), (-36, -49, -18), (-32, 6, -14), (-72, 3, 32))),
    (24, ((-9, 26, -15), (-7, -15, 17), (1, 44, 3), (-22, -84, -14), (-29, 4, -20), (-44, -12, 26))),
    (30, ((-5, 17, -9), (-5, -9, 16), (-4, 31, -3), (-26, -65, -13), (-28, 4, -18), (-53, -8, 31))),
    (37, ((-7, 20, -12), (-6, -11, 18), (-3, 35, -1), (-25, -72, -14), (-13, 5, -18), (-51, -9, 30))),
)


def key_hymn(rig):
    for frame, rotations in BEATS:
        for name, angles in zip(JOINTS, rotations):
            joint = rig.pose.bones[name]
            axes = joint.bone.matrix_local.to_quaternion()
            joint.rotation_mode = "QUATERNION"
            joint.rotation_quaternion = (
                axes.inverted() @ Euler([radians(v) for v in angles]).to_quaternion() @ axes
            )
            joint.keyframe_insert(data_path="rotation_quaternion", frame=frame, group="The singer")


def key_recovery(rig):
    # The game can release R on any frame. A held breath and delayed return make
    # the complete performance available directly on the Blender source timeline.
    scene = bpy.context.scene
    cast = [b for b in rig.pose.bones if b.name.startswith(("quill.", "iris.")) or b.name in JOINTS]
    beats = sorted(set(range(1, 38, 3)) | {8, 11, 18, 24, 30})
    samples = []
    for frame in beats:
        scene.frame_set(frame)
        samples.append([(b.rotation_quaternion.copy(), b.location.copy()) for b in cast])
    for frame, sample in reversed(list(zip(beats, samples))):
        recovery = 49 + round((37 - frame) * 0.89)
        for bone, (orientation, location) in zip(cast, sample):
            bone.rotation_quaternion = orientation
            bone.keyframe_insert(data_path="rotation_quaternion", frame=recovery)
            if bone.name.startswith("quill."):
                bone.location = location
                bone.keyframe_insert(data_path="location", frame=recovery)
    scene.timeline_markers.new("Release the light", frame=49)
    scene.timeline_markers.new("At rest", frame=81)
    scene.frame_end = 88
    scene.frame_set(1)
