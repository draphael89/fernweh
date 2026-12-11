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
import dragon_rig as R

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
    """Flying: the hind legs trail back under the tail's root, the forelegs fold against the breast."""
    a = amount
    P.both("thigh", turn(X, 98 * a))
    P.both("shin", turn(X, -74 * a))
    P.both("hock", turn(X, 58 * a))
    P.both("foot", turn(X, 56 * a))
    P.both("arm", turn(X, 36 * a))
    P.both("forearm", turn(X, -74 * a))
    P.both("paw", turn(X, 80 * a))


def legs_ready(P, amount=1.0):
    """Hovering over its prey: the hind legs drawn up under the belly with the feet hanging open,
    the forelegs reaching, claws spread."""
    a = amount
    P.both("thigh", turn(X, -22 * a) @ turn(Y, -7 * a))
    P.both("shin", turn(X, 38 * a))
    P.both("hock", turn(X, -50 * a))
    P.both("foot", turn(X, 26 * a))
    P.both("arm", turn(X, -30 * a) @ turn(Y, -10 * a))
    P.both("forearm", turn(X, -34 * a))
    P.both("paw", turn(X, 44 * a))


def mixed(a, b, w):
    """The pose part of the way from a to b."""
    P = Pose()
    for bone in sorted(set(a) | set(b)):
        P[bone] = a.get(bone, Quaternion()).slerp(b.get(bone, Quaternion()), w)
    P.root = a.root.lerp(b.root, w)
    for key in sorted(set(a.curves) | set(b.curves)):
        P.curves[key] = a.curves.get(key, 0.0) * (1 - w) + b.curves.get(key, 0.0) * w
    return P


# ------------------------------------------------------------------------------- where a pose puts things

BONES = R.bone_table()
REST = {name: (Vector(head), Vector(tail)) for name, _, head, tail in BONES}


def placed(P):
    """Where a pose puts every bone, in studio units: name -> (its turn in the model, its head, its tail)."""
    out = {}
    for name, parent, head, tail in BONES:
        q = P.get(name, Quaternion())
        if parent is None:
            world, at = q, Vector(head) + P.root
        else:
            pq, ph, _ = out[parent]
            world, at = pq @ q, ph + pq @ (Vector(head) - REST[parent][0])
        out[name] = (world, at, at + world @ (Vector(tail) - Vector(head)))
    return out


def settle(P, chains, ground=A.SOLE):
    """Lays chains of bones on level ground. Each bone in turn, from the body outward, is tipped
    about the level line square to it until its far end is `clear` over the ground (its own
    thickness there): what was under the ground comes up, and what hangs in the air comes down,
    by no more than `most` degrees a bone and never steeper than `steep` degrees below level,
    so that a long neck comes down from the shoulders by degrees. `flat`, if given, then turns
    the bone about its own length, by no more than that many degrees, toward lying level from
    side to side (a paw with its sole or its back to the earth, the tail's blade flat; or, with
    an axis of the bone at rest given after it, that axis level: Y for a wing bone, whose sail
    trails toward the tail; and after that 0 or 1 to say which of the two ways of lying level is
    meant, where the nearer is not). chains: lists of (bone, clear in studio units, most, steep[, flat[, axis[, way]]])."""
    parent = {name: par for name, par, _, _ in BONES}
    for chain in chains:
        for bone, clear, most, steep, *more in chain:
            W = placed(P)
            _, head, end = W[bone]
            v = end - head
            level = Vector((v.x, v.y, 0))
            if level.length < 1e-6 * v.length:
                continue
            now = math.atan2(v.z, level.length)
            want = max(math.asin(min(max((ground + clear - head.z) / v.length, -1.0), 1.0)), -math.radians(steep))
            by = min(max(want - now, -math.radians(most)), math.radians(70))
            tip = Quaternion(level.normalized().cross(Z), by)
            pq = W[parent[bone]][0]
            P[bone] = pq.inverted() @ tip @ pq @ P.get(bone, Quaternion())
            if more:
                q, head, end = placed(P)[bone]
                along, side = (end - head).normalized(), q @ (more[1] if len(more) > 1 else X)
                a, b, c = side.z, along.cross(side).z, along.z * along.dot(side)
                r = math.hypot(a - c, b)
                if r > 1e-6:
                    mid, half = math.atan2(b, a - c), math.acos(min(max(-c / r, -1.0), 1.0))
                    ways = [((mid + sign * half + math.pi) % TAU) - math.pi for sign in (1, -1)]
                    by = ways[more[2]] if len(more) > 2 else min(ways, key=abs)
                    by = min(max(by, -math.radians(more[0])), math.radians(more[0]))
                    P[bone] = pq.inverted() @ Quaternion(along, by) @ pq @ P[bone]
    return P


# ------------------------------------------------------------------------------- clips

def beat(phase, down=0.44):
    """A wing beat's clock: 0 at the top of the stroke, 0.5 at the bottom, the downstroke quicker."""
    p = phase % 1.0
    return 0.5 * p / down if p < down else 0.5 + 0.5 * (p - down) / (1 - down)


def beating(P, b, reach=34.0, sweep=9.0, fold=0.16, mid=6.0):
    """Both wings at clock b of a beat. Returns how hard they press down."""
    c = math.cos(TAU * b)
    stroke = math.sin(TAU * b)                       # > 0 going down
    outer = math.cos(TAU * (b - 0.13))
    tips = math.cos(TAU * (b - 0.22))
    rising = max(-stroke, 0.0)
    for side in "LR":
        wing(P, side, up=mid + reach * c, sweep=-3 - sweep * stroke, twist=-4 + 9 * stroke, fold=fold * rising ** 1.5,
             bend=16 * outer - 10 * rising, curl=-6 - 20 * tips, fan=1.5 * stroke)
    return stroke


def flap(t):
    """Level powered flight, one beat."""
    P = Pose()
    b = beat(t)
    P.curves["air"] = beating(P, b)
    legs_tucked(P)
    lift = -math.cos(TAU * (b - 0.20))
    P.root = Vector((0, 0, 0.055 * lift))
    P.add("chest", pitch(2.5 * math.cos(TAU * (b - 0.10))))
    P.add("waist", pitch(-3.0 * math.cos(TAU * (b - 0.20))))
    P.add("hips", pitch(-3.0 * math.cos(TAU * (b - 0.28))))
    neck(P, up=-5.0 * math.cos(TAU * (b - 0.12)), s=10)
    P.add("head", pitch(-6 + 2.5 * math.cos(TAU * (b - 0.12))))
    tail(P, lambda k: (-2 - 9 * k * math.cos(TAU * (b - 0.30 - 0.55 * k)), 0.0))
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


def diving(seconds):
    """Falling on its prey: wings half shut and shaking in the wind of it, the tail streaming."""
    P = Pose()
    t = seconds / DIVE
    for side, lag in (("L", 0.0), ("R", 0.37)):
        shake = math.sin(TAU * (6 * t + lag))
        tips = math.sin(TAU * (10 * t + lag * 2))
        wing(P, side, up=20 + 1.6 * shake, sweep=16, twist=4, fold=0.58 + 0.012 * shake, bend=-4 + 2.5 * shake, curl=8 + 5 * tips)
    legs_tucked(P)
    neck(P, up=-6 + 0.8 * math.sin(TAU * 4 * t), s=-6)
    P.add("head", pitch(3))
    P.add("jaw", turn(X, 4))
    tail(P, lambda k: (1.5 * k + 3.2 * k * math.sin(TAU * (3 * t - 1.2 * k)), 2.6 * k * math.sin(TAU * (2 * t - 0.9 * k))))
    P.root = Vector((0, 0, 0.007 * math.sin(TAU * 8 * t)))
    P.curves["air"] = -0.2
    P.curves["fire"] = 0.0
    return P


DIVE = 2.0


def dive(t):
    return diving(t * DIVE)


MANTLE = dict(up=40.0, sweep=6.0, twist=-6.0, fold=0.24, bend=18.0, curl=-14.0, fan=0.8)


def standing(t, mantle=None):
    """On the ground, four feet down, wings mantled: raised over its back and half open, the way
    a great bird holds them over a kill. Breathing and watching."""
    m = mantle or MANTLE
    P = Pose()
    s = math.sin(TAU * t)
    c = math.sin(TAU * (t - 0.18))
    for side, lag in (("L", 0.0), ("R", 0.11)):
        w = math.sin(TAU * (t - lag))
        wing(P, side, up=m["up"] + 2.2 * w, sweep=m["sweep"], twist=m["twist"], fold=m["fold"] - 0.02 * w,
             bend=m["bend"] + 1.5 * w, curl=m["curl"] - 2 * w, fan=m["fan"])
    P.add("chest", pitch(1.2 * s))
    neck(P, up=22 + 2 * c, left=4 * math.sin(TAU * t + 0.4), s=26)
    P.add("head", pitch(-24 - 1.5 * c) @ yaw(4 * math.sin(TAU * t + 0.4)))
    tail(P, lambda k: (-4 + 9 * k * k, 6 * k * math.sin(TAU * (t - 0.5 * k))))
    P.curves["air"] = 0.0
    P.curves["fire"] = 0.0
    return P


def stand(t):
    return standing(t)


HOVER_BEAT = 1.5          # seconds a hovering beat takes
REAR = 20.0               # degrees the body stands up to hover


def hovering(seconds, rear=REAR, legs=1.0, reach=38.0, mid=13.0, ease_=1.0):
    """What a hovering dragon is doing at a moment: leaning into the air on beating wings held
    high, the neck coiled with the head low and forward, legs drawn up and ready, the tail
    streaming out behind in a long curve. The fight's moves are laid over this, so they begin and
    end in it."""
    P = Pose()
    b = beat(seconds / HOVER_BEAT, down=0.46)
    P.curves["air"] = beating(P, b, reach=reach, sweep=15.0, fold=0.24, mid=mid)
    P.curves["fire"] = 0.0
    P.add("root", pitch(rear))
    P.root = Vector((0, 0, -0.06 * math.cos(TAU * (b - 0.20))))
    legs_ready(P, legs)
    P.add("chest", pitch(3.0 * math.cos(TAU * (b - 0.10))))
    P.add("waist", pitch(4 + 3.0 * math.cos(TAU * (b - 0.20))))
    P.add("hips", pitch(5 + 3.0 * math.cos(TAU * (b - 0.28))))
    # the neck's root drawn back and up, the head carried low and forward of it: ready to strike
    neck(P, up=-rear * 0.55 - 4.0 * math.cos(TAU * (b - 0.12)), s=46)
    P.add("head", pitch(-rear * 0.45 - 7 + 2.0 * math.cos(TAU * (b - 0.12))))
    sway = seconds / (HOVER_BEAT * 2)
    tail(P, lambda k: (-1.5 - 5.5 * k - 5 * k * math.cos(TAU * (b - 0.30 - 0.5 * k)),
                       2.2 + 2.0 * k + 6 * k * math.sin(TAU * (sway - 0.5 * k))))
    # Nothing alive hangs square in the air: it carries its head to one side and looks along its
    # snout, one shoulder a little down, one wing a little ahead of the other, the legs not a pair;
    # and all of it shifts slowly over the two beats (`ease_` takes it off, for a blow that must land true).
    e, drift = ease_, math.sin(TAU * sway)
    P.add("root", bank((3.0 + 2.5 * drift) * e) @ yaw(-1.5 * drift * e))
    neck(P, left=(10 + 5 * drift) * e)
    P.add("head", yaw((-7 - 4 * drift) * e) @ bank(6 * e))
    wing(P, "L", up=(2.0 + 2.0 * drift) * e, sweep=3 * e)
    wing(P, "R", up=(-2.0 - 2.0 * drift) * e, sweep=-2 * e, curl=3 * e)
    P.add("arm.L", turn(X, -9 * e))
    P.add("arm.R", mirrored(turn(X, 7 * e)))
    P.add("paw.L", turn(X, -8 * e))
    P.add("thigh.L", turn(X, 6 * e))
    P.add("thigh.R", mirrored(turn(X, -5 * e)))
    return P


def hover(t):
    """Holding its place in the air: two beats, so the tail's sway closes."""
    return hovering(t * 2 * HOVER_BEAT)


FIRE = (1.0, 2.8, 3.6)    # seconds: the breath begins, the breath ends, the clip ends


def fire(t):
    """Fire: the neck draws back and the furnace climbs the throat, then the head is thrust out,
    jaws wide, and held there on wings braced high and beating short while the breath pours."""
    s = t * FIRE[2]
    wind = bump(s, 0.0, 0.85, FIRE[0], FIRE[0] + 0.18)
    out = bump(s, FIRE[0], FIRE[0] + 0.16, FIRE[1], FIRE[1] + 0.5)
    P = hovering(s, reach=38 - 20 * out, mid=13 + 9 * out + 5 * wind, ease_=1 - bump(s, FIRE[0] - 0.6, FIRE[0] - 0.1, FIRE[1], FIRE[1] + 0.6))
    neck(P, up=16 * wind - 20 * out, s=30 * wind - 34 * out)
    P.add("head", pitch(-20 * wind + 12 * out) @ yaw(3.5 * out * math.sin(TAU * s * 1.7)))
    P.add("jaw", turn(X, 6 * wind + 38 * out))
    P.add("chest", pitch(7 * wind - 4 * out))
    P.add("root", pitch(8 * wind - 7 * out))
    P.root += Vector((0, 0.05 * out - 0.05 * wind, 0.02 * wind))
    P.curves["fire"] = ease(s / 0.95) * (1 - ease((s - FIRE[1]) / 0.45))
    P.curves["breath"] = bump(s, FIRE[0], FIRE[0] + 0.15, FIRE[1] - 0.05, FIRE[1] + 0.2)
    return P


BITE = (0.62, 0.74, 0.90, 1.8)      # seconds: the lunge begins, the jaws meet, it is over, the clip ends


def bite(t):
    """A bite: the neck coils back with the jaws opening, then strikes."""
    s = t * BITE[3]
    wind = bump(s, 0.0, 0.50, 0.60, 0.70)
    strike = bump(s, 0.60, 0.72, 0.86, 1.45)
    # As it lunges the wings are thrown up and back and held there, braking: they do not beat down under the body.
    high = bump(s, 0.40, 0.66, 0.95, 1.5)
    P = hovering(s, reach=38 - 26 * high, mid=13 + 24 * high, ease_=1 - bump(s, 0.25, 0.55, 0.95, 1.45))
    neck(P, up=16 * wind - 30 * strike, s=46 * wind - 44 * strike)
    P.add("head", pitch(-26 * wind + 16 * strike))
    P.add("jaw", turn(X, 34 * bump(s, 0.10, 0.50, 0.71, 0.77)))
    P.add("root", pitch(6 * wind - 12 * strike))
    P.root += Vector((0, 0.06 * wind - 0.34 * strike, 0.03 * wind - 0.05 * strike))
    return P


SWIPE = (0.80, 1.30, 1.75, 2.6)     # seconds: the turn begins, the tail crosses in front, the turn is over, the clip ends


def tailswipe(t):
    """A tail swipe: it twists away with the tail coiled, then throws its whole body round once,
    wings drawn in, and the tail comes round after it like a whip, through everything in front."""
    s = t * SWIPE[3]
    wind = bump(s, 0.0, 0.62, 0.78, 1.0)
    u = min(max((s - SWIPE[0]) / (SWIPE[2] - SWIPE[0]), 0.0), 1.0)
    spin = 0.5 * u + 0.5 * ease(u)                                   # how far round it has gone
    rate = bump(s, SWIPE[0] - 0.05, SWIPE[0] + 0.30, SWIPE[2] - 0.35, SWIPE[2] + 0.05)     # how hard it is turning
    P = hovering(s, rear=REAR + 5 * wind - 12 * rate, legs=1 - 0.35 * rate, reach=38 * (1 - 0.8 * rate), mid=13 + 20 * rate)
    P.add("root", yaw(26 * wind - 360 * spin) @ bank(8 * wind - 15 * rate))
    P.add("waist", yaw(4 * wind - 6 * rate))
    P.add("hips", yaw(6 * wind - 8 * rate))
    for side in "LR":
        wing(P, side, sweep=10 * rate, fold=0.30 * rate, curl=8 * rate)
    for i, bone in enumerate(TAILS):
        k = (i + 0.5) / 10
        coil = bump(s, 0.0, 0.62, 0.80 + 0.10 * k, 1.05 + 0.12 * k)
        lag = bump(s, SWIPE[0] + 0.05 * k, SWIPE[0] + 0.26 + 0.10 * k, SWIPE[2] - 0.36 + 0.10 * k, SWIPE[2] + 0.04 + 0.16 * k)
        over = bump(s, SWIPE[2] - 0.20 + 0.14 * k, SWIPE[2] + 0.10 + 0.16 * k, SWIPE[2] + 0.16 + 0.16 * k, SWIPE[3] - 0.05)
        P.add(bone, yaw((2.5 + 5.5 * k) * coil + (2.0 + 4.5 * k) * lag - (2.0 + 7.0 * k) * over) @ pitch(3.0 * k * rate))
    neck(P, left=-22 * wind - 26 * rate + 10 * bump(s, SWIPE[2] - 0.1, SWIPE[2] + 0.2, SWIPE[2] + 0.3, SWIPE[3]), up=-6 * rate)
    P.add("head", yaw(-10 * wind - 12 * rate))
    P.add("jaw", turn(X, 14 * rate))
    return P


HIT = 0.9


def hit(t):
    """Struck: thrown back and wrenched round, head snapped away, one wing buckling and the legs
    flung; it hangs there beaten for a moment, then catches the air and its head comes back with
    the jaws open."""
    s = t * HIT
    jolt = bump(s, 0.0, 0.13, 0.26, 0.70)
    back = bump(s, 0.46, 0.64, 0.68, HIT)
    P = hovering(s, rear=REAR + 13 * jolt, legs=1 - 0.45 * jolt, reach=38 - 24 * jolt, mid=13 + 6 * jolt)
    # the head thrown back and aside on the neck, the jaws open
    neck(P, up=34 * jolt - 9 * back, left=26 * jolt - 5 * back, s=14 * jolt)
    P.add("head", pitch(20 * jolt - 6 * back) @ yaw(20 * jolt) @ bank(-14 * jolt))
    P.add("jaw", turn(X, 26 * jolt + 16 * back))
    # the heavy body knocked back and a little round, not turned over
    P.add("root", yaw(9 * jolt) @ bank(11 * jolt))
    P.add("chest", pitch(5 * jolt))
    P.add("waist", pitch(-6 * jolt))
    P.add("hips", pitch(-7 * jolt))
    P.root += Vector((0.04 * jolt, 0.20 * jolt, -0.08 * jolt))
    # the beat broken: the near wing buckles and drops, the far one is flung up and open
    wing(P, "L", up=-10 * jolt, sweep=10 * jolt, fold=0.26 * jolt, curl=16 * jolt)
    wing(P, "R", up=15 * jolt, sweep=4 * jolt, fold=0.06 * jolt, curl=-6 * jolt)
    for i, bone in enumerate(TAILS):
        k = (i + 0.5) / 10
        late = bump(s, 0.04 + 0.10 * k, 0.18 + 0.14 * k, 0.30 + 0.16 * k, 0.82)
        P.add(bone, yaw(-5.0 * k * late) @ pitch(-6.0 * k * late))
    return P


FALL = 2.4                # seconds the falling body takes to rock once
DEATH = 2.6
CRASH = 2.2
LYING = -0.405            # studio units from standing height down to lying on its breast
ROLL = -26.0              # degrees it is tipped onto its right shoulder, falling and lying

WINGS = [f"{b}.{side}" for side in "LR" for b in ["humerus", "radius", "hand", "thumb"] + [f"f{k}{j}" for k in "1234" for j in "abc"]]


def mixed_by(a, b, share):
    """The pose part of the way from a to b, each bone by its own share: share(bone) -> 0..1."""
    P = Pose()
    for bone in sorted(set(a) | set(b)):
        P[bone] = a.get(bone, Quaternion()).slerp(b.get(bone, Quaternion()), min(max(share(bone), 0.0), 1.0))
    w = min(max(share("root"), 0.0), 1.0)
    P.root = a.root.lerp(b.root, w)
    for key in sorted(set(a.curves) | set(b.curves)):
        P.curves[key] = a.curves.get(key, 0.0) * (1 - w) + b.curves.get(key, 0.0) * w
    return P


def falling(seconds):
    """Falling dead, breast first: the heavy body lowest, nose down and tipped onto one shoulder,
    and everything that can trail torn upward by the air: both wings over its back, the neck
    thrown up and aside, the tail and the legs after it, all shaking, the whole body rocking as it
    goes. (How fast it falls and whether it turns is the game's.)"""
    P = Pose()
    w = math.sin(TAU * seconds / FALL)

    def torn(phase):
        return math.sin(TAU * (3 * seconds / FALL - phase))

    # (the fingers drawn together as the air closes them; neither wing reaches the other over the
    # back, nor the tail that streams up between them: tools/dragon-check.mjs measures it)
    wing(P, "L", up=30 + 6 * torn(0.0), sweep=14, twist=-4, fold=0.18 + 0.04 * torn(0.2), bend=14 + 7 * torn(0.15), curl=-14 + 9 * torn(0.3), fan=-8)
    wing(P, "R", up=40 + 6 * torn(0.4), sweep=18, twist=-2, fold=0.21 + 0.04 * torn(0.6), bend=10 + 7 * torn(0.55), curl=-12 + 9 * torn(0.7), fan=-11)
    P.add("root", bank(ROLL - 6 + 7 * w) @ pitch(-12 + 5 * math.sin(TAU * seconds / FALL + 1.1)))
    P.add("waist", pitch(-5))
    P.add("hips", pitch(-7))
    # limp legs, left behind by the body: all four streaming back along it, shaken by the air
    P.add("thigh.L", turn(X, 62 + 6 * torn(0.1)) @ turn(Y, -14))
    P.add("thigh.R", mirrored(turn(X, 50 + 6 * torn(0.6)) @ turn(Y, -8)))
    P.both("shin", turn(X, -30))
    P.both("hock", turn(X, 30))
    P.both("foot", turn(X, 40))
    P.add("arm.L", turn(X, 58 + 7 * torn(0.5)) @ turn(Y, -14))
    P.add("arm.R", mirrored(turn(X, 46 + 7 * torn(0.9)) @ turn(Y, -8)))
    P.both("forearm", turn(X, -30))
    P.both("paw", turn(X, 56))
    # the neck hanging from the shoulders, swung to one side, the head lolling at the end of it and the jaw slack
    neck(P, up=-36 + 6 * torn(0.25), left=14 + 9 * w, s=-8)
    P.add("head", pitch(-16 + 6 * torn(0.45)) @ yaw(12 + 8 * w) @ bank(26))
    P.add("jaw", turn(X, 11))
    tail(P, lambda k: (-3.0 - 5.0 * k + 2.5 * k * torn(0.3 + 0.9 * k), -2.0 * k + 2.5 * k * math.sin(TAU * (seconds / FALL - 0.5 * k))))
    P.curves["air"] = -0.9
    P.curves["fire"] = 0.0
    return P


def fall(t):
    return falling(t * FALL)


def death(t):
    """Killed in the air: thrown back with a last roar, wings flung wide; then one wing gives,
    it tips over that shoulder and is falling. Ends as fall begins."""
    s = t * DEATH
    gone = ease((s - 0.45) / 1.75)
    P = mixed(hovering(s, reach=38 * (1 - gone)), falling(s - DEATH), gone)
    recoil = bump(s, 0.0, 0.14, 0.50, 1.15)
    neck(P, up=30 * recoil, s=34 * recoil)
    P.add("head", pitch(34 * recoil))
    P.add("jaw", turn(X, 40 * recoil))
    P.add("root", pitch(14 * recoil))
    P.add("chest", pitch(8 * recoil))
    for side in "LR":
        wing(P, side, up=22 * recoil * (1 - gone), fan=3 * recoil)
    gives = bump(s, 0.35, 0.80, 0.95, 1.7)         # (buckling above its hind leg, not through it)
    wing(P, "R", up=10 * gives, fold=0.28 * gives, curl=8 * gives)
    P.root += Vector((0, 0.10 * recoil, -0.15 * gone))
    return P


def girth(y):
    """How far the underside of the trunk is from its axis, y along the body (studio units)."""
    rows = sorted((r[0], r[3]) for r in A.BODY)
    return float(np.interp(y, [r[0] for r in rows], [r[1] for r in rows]))


def lying():
    """Brought down: on its breast and slumped onto its right shoulder, the hips fallen flatter
    than the shoulders, the neck stretched out along the earth with the head on its cheek and
    the jaw slack, both wings fallen open over the ground (the left thrown wide, the right
    trailing back along its flank), the legs sprawled where they fell, the tail slack behind.
    Authored loosely, then every chain of it is laid on level ground (settle)."""
    P = Pose()
    P.add("root", bank(ROLL) @ pitch(7))
    P.root = Vector((0, 0, LYING))
    P.add("waist", yaw(-4) @ bank(-ROLL * 0.4))
    P.add("hips", yaw(-5) @ bank(-ROLL * 0.4))
    wing(P, "L", up=-40, sweep=10, twist=3, fold=0.28, bend=40, curl=4)
    wing(P, "R", up=-34, sweep=40, twist=0, fold=0.20, bend=34, curl=4)
    neck(P, up=-40, left=-22, s=-6)
    P.add("head", pitch(22) @ yaw(-14) @ bank(-16))
    P.add("jaw", turn(X, 5))
    tail(P, lambda k: (-0.4, 6.0 * math.sin(math.pi * (0.2 + 1.5 * k))))
    # the legs: the left hind trailing back, the right drawn up under its flank; the forelegs thrown out ahead
    P.add("thigh.L", turn(X, 70) @ turn(Y, -30))
    P.add("shin.L", turn(X, -28))
    P.add("hock.L", turn(X, 30))
    P.add("foot.L", turn(X, 40))
    P.add("thigh.R", mirrored(turn(X, 58) @ turn(Y, -34)))
    P.add("shin.R", mirrored(turn(X, -40)))
    P.add("hock.R", mirrored(turn(X, 36)))
    P.add("foot.R", mirrored(turn(X, 30)))
    P.add("arm.L", turn(X, -64) @ turn(Y, -26))
    P.add("forearm.L", turn(X, 34))
    P.add("paw.L", turn(X, 40))
    P.add("arm.R", mirrored(turn(X, -50) @ turn(Y, -30)))
    P.add("forearm.R", mirrored(turn(X, 30)))
    P.add("paw.R", mirrored(turn(X, 44)))
    y = {name: tail[1] for name, _, _, tail in BONES}
    spine = [("waist", girth(y["waist"]), 8, 20), ("hips", girth(y["hips"]), 8, 20)]
    throat = [(b, girth(y[b]) + (0.07 if b == "neck6" else 0.03), 14, 32) for b in NECK] + [("head", 0.20, 40, 14, 40)]
    behind = [(b, max(girth(y[b]) + 0.016, 0.05 if n < 7 else 0.098), 6, 12, 5 if n < 6 else 40) for n, b in enumerate(TAILS)]
    chains = [spine, throat, behind]
    for side in "LR":
        chains.append([(f"humerus.{side}", 0.10 if side == "L" else 0.125, 70, 60), (f"radius.{side}", 0.07, 60, 40, 50, Y), (f"hand.{side}", 0.055, 60, 40, 50, Y), (f"thumb.{side}", 0.04, 70, 40)]
                      + [(f"f{k}{j}.{side}", c, 70, 40) for k in "1234" for j, c in zip("abc", (0.05 + 0.006 * int(k), 0.04 + 0.004 * int(k), 0.02))])
        chains.append([(f"thigh.{side}", 0.16, 80, 70), (f"shin.{side}", 0.08, 70, 60), (f"hock.{side}", 0.07, 70, 60), (f"foot.{side}", 0.085, 70, 60, 180, X, 0)])
        chains.append([(f"arm.{side}", 0.10, 70, 70), (f"forearm.{side}", 0.075, 70, 60), (f"paw.{side}", 0.06, 70, 60, 180)])
    settle(P, chains)
    P.curves["air"] = 0.22        # the sails lie on the ground: the hollow they hang in at rest is taken out
    P.curves["fire"] = 0.0
    return P


_REST = []


def at_rest():
    if not _REST:
        _REST.append(lying())
    P = Pose()
    P.update(_REST[0])
    P.root = _REST[0].root.copy()
    P.curves = dict(_REST[0].curves)
    return P


def crash(t):
    """The fall ends: its breast strikes and stops, it is thrown up once, and what was trailing
    comes down after it: the neck whipped forward onto the ground, the wings falling open over
    it, the tail last. Then it lies still. The game sets it at standing height over the ground
    as this begins."""
    s = t * CRASH
    rest = at_rest()

    def share(bone):
        if bone in WINGS:
            return ease((s - 0.06) / (0.62 if bone.endswith(".L") else 0.46))
        if bone.startswith("neck") or bone in ("head", "jaw"):
            return ease((s - 0.02) / 0.34)
        if bone.startswith("tail"):
            return ease((s - 0.05 - 0.035 * int(bone[4:])) / 0.42)
        return ease(s / 0.14)

    P = mixed_by(falling(s), rest, share)
    bounce = bump(s, 0.10, 0.30, 0.34, 0.70)
    again = bump(s, 0.72, 0.88, 0.92, 1.25)
    loose = bounce + 0.3 * again
    P.root = Vector((0, 0, LYING + 0.085 * bounce + 0.02 * again))
    P.add("root", bank(5 * bounce) @ pitch(-3 * bounce))
    # the head strikes, is thrown up a little, and lies
    nod = bump(s, 0.36, 0.50, 0.54, 0.86)
    neck(P, up=7 * nod + 3 * again)
    P.add("jaw", turn(X, 14 * nod + 4 * again))
    # the wings strike after the body and lift once from the ground
    flop = bump(s, 0.66, 0.84, 0.88, 1.25)
    wing(P, "L", up=7 * flop, curl=-6 * flop)
    wing(P, "R", up=5 * bump(s, 0.50, 0.66, 0.70, 1.0))
    P.both("thigh", turn(X, 6 * loose))
    P.both("arm", turn(X, -6 * loose))
    for i, bone in enumerate(TAILS):
        k = (i + 0.5) / 10
        late = bump(s, 0.30 + 0.3 * k, 0.50 + 0.4 * k, 0.54 + 0.4 * k, 1.0 + 0.5 * k)
        P.add(bone, pitch(-1.6 * late))
    return P


STOOP = 1.3


def stoop(t):
    """The start of a dive: it rears up and back with wings thrown high and the neck coiled,
    hangs there a breath, then tips over its breast and shuts its wings. Ends as dive begins."""
    s = t * STOOP
    up = bump(s, 0.0, 0.42, 0.56, 0.86)
    over = ease((s - 0.56) / 0.62)
    P = hovering(s, rear=REAR + 16 * up, reach=38 - 24 * up, mid=13 + 30 * up)
    neck(P, up=14 * up, s=24 * up)
    P.add("head", pitch(-18 * up))
    P.add("jaw", turn(X, 16 * up))
    P.root += Vector((0, 0.06 * up, 0.08 * up))
    P = mixed(P, diving(s - STOOP), over)
    P.add("root", pitch(-11 * bump(s, 0.60, 0.92, 1.0, STOOP)))
    return P


def land(t):
    """Coming down: a hard braking hover on wings held high, legs reaching, weight onto them, and
    the wings left mantled over its back. Ends as stand begins."""
    s = t * 2.8
    flare = bump(s, 0.0, 0.8, 1.3, 1.9)
    high = ease(s / 0.7)          # the lower it comes the higher it holds its wings: they never beat into the ground
    P = mixed(hovering(s, rear=REAR + 14 * flare, legs=1 - ease(s / 1.2), reach=38 - 29 * high, mid=13 + 38 * high),
              standing(0.0), ease((s - 1.5) / 0.9))
    squat = bump(s, 1.5, 1.85, 1.95, 2.6)
    P.both("thigh", turn(X, -8 * squat))
    P.both("shin", turn(X, 14 * squat))
    P.both("hock", turn(X, -8 * squat))
    P.both("arm", turn(X, 8 * squat))
    P.both("forearm", turn(X, -12 * squat))
    P.root += Vector((0, 0, -0.035 * squat))
    neck(P, up=-8 * squat)
    return P


# name: (seconds, loops, pose function, events in seconds)
CLIPS = {
    "glide": (4.0, True, glide, {}),
    "flap": (1.8, True, flap, {"down": 0.0, "up": 0.44 * 1.8}),
    "hover": (2 * HOVER_BEAT, True, hover, {"down": 0.0, "up": 0.46 * HOVER_BEAT}),
    "stoop": (STOOP, False, stoop, {"windup": 0.0, "active": 0.62}),
    "dive": (DIVE, True, dive, {}),
    "fire": (FIRE[2], False, fire, {"windup": 0.0, "active": FIRE[0], "recover": FIRE[1]}),
    "bite": (BITE[3], False, bite, {"windup": 0.0, "active": BITE[0], "hit": BITE[1], "recover": BITE[2]}),
    "tailswipe": (SWIPE[3], False, tailswipe, {"windup": 0.0, "active": SWIPE[0], "hit": SWIPE[1], "recover": SWIPE[2]}),
    "hit": (HIT, False, hit, {}),
    "death": (DEATH, False, death, {"limp": 0.9}),
    "fall": (FALL, True, fall, {}),
    "crash": (CRASH, False, crash, {"touch": 0.0, "still": 1.5}),
    "land": (2.8, False, land, {"touch": 1.6}),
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
