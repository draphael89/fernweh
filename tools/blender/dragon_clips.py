"""The dragon's performance: every clip a boss fight plays, authored as Blender actions.

A pose is a turn for each bone, given in the armature's own axes at rest (the dragon faces -Y,
+Z is up, its left is +X) and relative to its parent's turn: world turn = parent's world turn
x this bone's. Bones keep their length; only `root` also moves. Poses are written for the left
side and mirrored, so a clip is symmetric unless it says otherwise.

keyed() writes each clip into an action on the rig, frame by frame; sampled() then reads the
evaluated pose bones back, so what the file carries is what Blender shows. The tracks go into
the .hero header's performance block (see dragon.py for the layout).
"""
import base64
import math

import bpy
import numpy as np
from mathutils import Quaternion, Vector

import dragon_anatomy as A

FPS = 30
X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))
TAU = math.tau


def turn(axis, degrees):
    return Quaternion(axis, math.radians(degrees))


def pitch(d):
    """Nose up."""
    return turn(X, -d)


def yaw(d):
    """Nose to the dragon's left."""
    return turn(Z, d)


def bank(d):
    """Left wing down."""
    return turn(Y, d)


def mirrored(q):
    return Quaternion((q.w, q.x, -q.y, -q.z))


def ease(t):
    t = min(max(t, 0.0), 1.0)
    return t * t * (3 - 2 * t)


def bump(t, a, b, c, d):
    """0 before a, rising to 1 at b, held to c, falling to 0 at d."""
    return ease((t - a) / max(b - a, 1e-6)) * (1 - ease((t - c) / max(d - c, 1e-6)))


class Pose(dict):
    """bone -> turn; .root is the body's travel in studio units; .curves are numbers for the shader."""

    def __init__(self):
        super().__init__()
        self.root = Vector((0, 0, 0))
        self.curves = {}

    def add(self, bone, q):
        self[bone] = q @ self[bone] if bone in self else q

    def both(self, bone, q):
        self.add(f"{bone}.L", q)
        self.add(f"{bone}.R", mirrored(q))


# ------------------------------------------------------------------------------- the parts of a pose

def _dir(a, b):
    d = Vector(b) - Vector(a)
    return d.normalized()


HUMERUS = _dir(A.WING["shoulder"], A.WING["elbow"])
FINGER_DIR = [_dir(f[0], f[1]) for f in A.FINGERS]
FINGER_ANGLE = [math.degrees(math.atan2(d.y, d.x)) for d in FINGER_DIR]     # from straight out, toward the tail


def wing(P, side, up=0.0, sweep=0.0, twist=0.0, fold=0.0, bend=0.0, curl=0.0, fan=0.0):
    """One wing. up: the arm raised at the shoulder; sweep: swung back; twist: leading edge down;
    fold: 0 spread .. 1 shut along the body; bend: the outer wing raised at the elbow and wrist;
    curl: the finger tips drawn down; fan: the fingers spread wider (degrees a finger)."""
    q = {}
    q["humerus"] = turn(Y, -up) @ turn(Z, sweep + 62 * fold) @ turn(HUMERUS, twist)
    q["radius"] = turn(Z, -112 * fold) @ turn(Y, -bend * 0.6)
    q["hand"] = turn(Z, 128 * fold) @ turn(Y, -bend * 0.4)
    q["thumb"] = turn(Z, -30 * fold)
    for k in range(4):
        closing = (78 - FINGER_ANGLE[k]) * 0.86 * fold + fan * (k - 1.5)
        perp = Z.cross(FINGER_DIR[k]).normalized()
        q[f"f{k + 1}a"] = turn(Z, closing) @ turn(perp, curl * 0.30)
        q[f"f{k + 1}b"] = turn(perp, curl * 0.50)
        q[f"f{k + 1}c"] = turn(perp, curl * 0.80)
    for name, value in q.items():
        P.add(f"{name}.{side}", value if side == "L" else mirrored(value))


def spread(P, bones, total, share=None):
    """Lay one turn over a chain of bones, by share."""
    n = len(bones)
    share = share or [1.0 / n] * n
    for bone, s in zip(bones, share):
        P.add(bone, Quaternion(total.axis, total.angle * s) if total.angle else Quaternion())


NECK = [f"neck{i + 1}" for i in range(6)]
TAILS = [f"tail{i + 1}" for i in range(10)]


def neck(P, up=0.0, left=0.0, s=0.0):
    """The neck as a whole: up and left in degrees over its length; s adds the swan's S (base down, top up)."""
    for i, bone in enumerate(NECK):
        k = (i + 0.5) / 6
        P.add(bone, yaw(left / 6) @ pitch(up / 6 + s * math.cos(math.pi * k) * 0.5))


def tail(P, wave):
    """wave(k) -> (up, left) in degrees for the tail bone at k = 0 (root) .. 1 (tip)."""
    for i, bone in enumerate(TAILS):
        up, left = wave((i + 0.5) / 10)
        P.add(bone, yaw(left) @ pitch(up))


def legs_tucked(P, amount=1.0):
    """Flying: the hind legs trail under the tail's root, the forelegs fold against the breast."""
    a = amount
    P.both("thigh", turn(X, 62 * a))
    P.both("shin", turn(X, -58 * a))
    P.both("hock", turn(X, 52 * a))
    P.both("foot", turn(X, 34 * a))
    P.both("arm", turn(X, 48 * a))
    P.both("forearm", turn(X, -78 * a))
    P.both("paw", turn(X, 58 * a))


# ------------------------------------------------------------------------------- clips

def beat(phase, down=0.44):
    """A wing beat's clock: 0 at the top of the stroke, 0.5 at the bottom, the downstroke quicker."""
    p = phase % 1.0
    return 0.5 * p / down if p < down else 0.5 + 0.5 * (p - down) / (1 - down)


def flap(t):
    """Level powered flight, one beat."""
    P = Pose()
    b = beat(t)
    c = math.cos(TAU * b)
    stroke = math.sin(TAU * b)                       # > 0 going down
    outer = math.cos(TAU * (b - 0.13))
    tips = math.cos(TAU * (b - 0.22))
    rising = max(-stroke, 0.0)
    for side in "LR":
        wing(P, side, up=6 + 34 * c, sweep=-3 - 9 * stroke, twist=-4 + 9 * stroke, fold=0.16 * rising ** 1.5,
             bend=16 * outer - 10 * rising, curl=-6 - 20 * tips, fan=1.5 * stroke)
    legs_tucked(P)
    lift = -math.cos(TAU * (b - 0.20))
    P.root = Vector((0, 0, 0.055 * lift))
    P.add("chest", pitch(2.5 * math.cos(TAU * (b - 0.10))))
    P.add("waist", pitch(-3.0 * math.cos(TAU * (b - 0.20))))
    P.add("hips", pitch(-3.0 * math.cos(TAU * (b - 0.28))))
    neck(P, up=-5.0 * math.cos(TAU * (b - 0.12)), s=10)
    P.add("head", pitch(-6 + 2.5 * math.cos(TAU * (b - 0.12))))
    tail(P, lambda k: (-2 - 9 * k * math.cos(TAU * (b - 0.30 - 0.55 * k)), 0.0))
    P.curves["air"] = stroke
    return P


def glide(t):
    """Wings held out on still air, breathing."""
    P = Pose()
    s = math.sin(TAU * t)
    for side in "LR":
        wing(P, side, up=9 + 1.5 * s, sweep=4, twist=-2, bend=-5 + s, curl=-9 - 2 * s)
    legs_tucked(P)
    neck(P, up=-4, s=12)
    P.add("head", pitch(-5))
    tail(P, lambda k: (-3 * k + 2 * k * math.sin(TAU * (t - 0.6 * k)), 3 * k * math.sin(TAU * (t - 0.4 * k) + 1.0)))
    P.curves["air"] = 0.35
    return P


def dive(t):
    """Wings half shut, falling on its prey."""
    P = Pose()
    s = math.sin(TAU * t)
    for side in "LR":
        wing(P, side, up=14 + s, sweep=10, twist=3, fold=0.62, bend=-6, curl=6)
    legs_tucked(P)
    neck(P, up=-8, s=-4)
    P.add("head", pitch(4))
    tail(P, lambda k: (2 * k + 1.5 * k * math.sin(TAU * (t - 0.7 * k)), 0.0))
    P.curves["air"] = -0.2
    return P


def stand(t):
    """On the ground, wings shut."""
    P = Pose()
    s = math.sin(TAU * t)
    for side in "LR":
        wing(P, side, up=24, sweep=0, twist=0, fold=1.0, bend=0, curl=4)
    neck(P, up=22 + s, s=26)
    P.add("head", pitch(-24))
    tail(P, lambda k: (-4 + 9 * k * k, 5 * k * math.sin(TAU * (t - 0.5 * k))))
    P.curves["air"] = 0.0
    return P


# name: (seconds, loops, pose function, events in seconds)
CLIPS = {
    "glide": (4.0, True, glide, {}),
    "flap": (1.8, True, flap, {"down": 0.0, "up": 0.44 * 1.8}),
    "dive": (2.0, True, dive, {}),
    "stand": (4.0, True, stand, {}),
}


def frames_of(name):
    seconds, loops, _, _ = CLIPS[name]
    n = int(round(seconds * FPS))
    return n if loops else n + 1


def pose_at(name, frame):
    seconds, loops, fn, _ = CLIPS[name]
    n = int(round(seconds * FPS))
    return fn(frame / n)


# ------------------------------------------------------------------------------- Blender actions

def keyed(rig, scale):
    """Write every clip into an action of its own, a key on every frame."""
    scene = bpy.context.scene
    scene.render.fps = FPS
    rest = {b.name: b.bone.matrix_local.to_quaternion() for b in rig.pose.bones}
    for b in rig.pose.bones:
        b.rotation_mode = "QUATERNION"
    rig.animation_data_create()
    actions = {}
    for name in CLIPS:
        action = bpy.data.actions.new(f"dragon | {name}")
        action.use_fake_user = True
        rig.animation_data.action = action
        last = {}
        for frame in range(frames_of(name)):
            P = pose_at(name, frame)
            for b in rig.pose.bones:
                q = P.get(b.name, Quaternion())
                basis = rest[b.name].inverted() @ q @ rest[b.name]
                if b.name in last:
                    basis.make_compatible(last[b.name])
                last[b.name] = basis.copy()
                b.rotation_quaternion = basis
                b.keyframe_insert("rotation_quaternion", frame=frame + 1, group=b.name)
            root = rig.pose.bones["root"]
            root.location = rest["root"].inverted() @ (P.root * scale)
            root.keyframe_insert("location", frame=frame + 1, group="root")
        actions[name] = action
    return actions


def engine_quat(q):
    """A turn in Blender's axes as (x, y, z, w) in the engine's."""
    return (-q.x, q.z, q.y, q.w)


def sampled(rig, actions, order, proof_frames=3):
    """Read each action back off the evaluated rig. Returns the clips for the header and, for the
    truth test, a few frames of whole skinning matrices in engine axes."""
    scene = bpy.context.scene
    clips, proof = {}, {}
    parent = {b.name: b.parent.name if b.parent else None for b in rig.pose.bones}
    rest_q = {b.name: b.bone.matrix_local.to_quaternion() for b in rig.pose.bones}
    for name, action in actions.items():
        seconds, loops, _, events = CLIPS[name]
        n = frames_of(name)
        rig.animation_data.action = action
        rot = np.zeros((n, len(order), 4))
        pos = np.zeros((n, 3))
        last = {}
        curves = {}
        marks = sorted({0, n // 3, (2 * n) // 3})[:proof_frames]
        proof[name] = {}
        for f in range(n):
            scene.frame_set(f + 1)
            bpy.context.view_layer.update()
            G = {b.name: b.matrix.to_quaternion() @ rest_q[b.name].inverted() for b in rig.pose.bones}
            for i, bone in enumerate(order):
                q = G[bone] if parent[bone] is None else G[parent[bone]].inverted() @ G[bone]
                q.normalize()
                if bone in last:
                    q.make_compatible(last[bone])
                elif q.w < 0:
                    q.negate()
                last[bone] = q.copy()
                rot[f, i] = engine_quat(q)
            root = rig.pose.bones["root"]
            t = root.matrix.translation - root.bone.head_local
            pos[f] = (-t.x, t.z, t.y)
            for key, value in pose_at(name, f).curves.items():
                curves.setdefault(key, []).append(round(float(value), 4))
            if f in marks:
                out = []
                for bone in order:
                    b = rig.pose.bones[bone]
                    m = b.matrix @ b.bone.matrix_local.inverted()
                    # Blender (x, y, z) -> engine (-x, z, y), for rows and for columns
                    e = [[m[0][0], -m[0][2], -m[0][1], -m[0][3]],
                         [-m[2][0], m[2][2], m[2][1], m[2][3]],
                         [-m[1][0], m[1][2], m[1][1], m[1][3]]]
                    out.append([round(float(v), 6) for row in e for v in row])
                proof[name][str(f)] = out
        moving = [i for i in range(len(order)) if np.abs(rot[:, i] - np.array([0, 0, 0, 1])).max() > 2e-4]
        packed = np.clip(np.rint(rot[:, moving] * 32767), -32767, 32767).astype("<i2")
        clip = {
            "frames": n, "fps": FPS, "loop": loops,
            "bones": moving,
            "rot": base64.b64encode(packed.tobytes()).decode("ascii"),
            "events": {k: int(round(v * FPS)) for k, v in events.items()},
            "curves": curves,
        }
        if np.abs(pos).max() > 1e-5:
            clip["pos"] = [[round(float(v), 4) for v in p] for p in pos]
        clips[name] = clip
    scene.frame_set(1)
    return clips, proof
