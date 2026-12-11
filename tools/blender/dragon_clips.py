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


def hovering(seconds, rear=REAR, legs=1.0, reach=38.0, mid=13.0):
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
    P = hovering(s, reach=38 - 20 * out, mid=13 + 9 * out + 5 * wind)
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
    P = hovering(s)
    wind = bump(s, 0.0, 0.50, 0.60, 0.70)
    strike = bump(s, 0.60, 0.72, 0.86, 1.45)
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
    jolt = bump(s, 0.0, 0.15, 0.28, 0.72)
    back = bump(s, 0.46, 0.64, 0.68, HIT)
    P = hovering(s, rear=REAR + 26 * jolt, legs=1 - 0.8 * jolt, reach=38 - 18 * jolt, mid=13 + 4 * jolt)
    neck(P, up=44 * jolt - 9 * back, left=30 * jolt - 5 * back, s=18 * jolt)
    P.add("head", pitch(26 * jolt - 6 * back) @ yaw(24 * jolt) @ bank(-18 * jolt))
    P.add("jaw", turn(X, 30 * jolt + 18 * back))
    P.add("root", yaw(20 * jolt) @ bank(24 * jolt))
    P.add("waist", pitch(-9 * jolt))
    P.add("hips", pitch(-10 * jolt))
    P.root += Vector((0.07 * jolt, 0.28 * jolt, -0.10 * jolt))
    wing(P, "L", sweep=12 * jolt, fold=0.30 * jolt, curl=18 * jolt)
    wing(P, "R", up=14 * jolt, sweep=6 * jolt, fold=0.12 * jolt, curl=10 * jolt)
    for i, bone in enumerate(TAILS):
        k = (i + 0.5) / 10
        late = bump(s, 0.04 + 0.10 * k, 0.18 + 0.14 * k, 0.30 + 0.16 * k, 0.82)
        P.add(bone, yaw(-5.0 * k * late) @ pitch(-6.0 * k * late))
    return P


FALL = 2.4                # seconds the falling body takes to rock once
DEATH = 2.6
CRASH = 2.2
LYING = -0.44             # studio units from standing height down to lying on its back


def falling(seconds):
    """Falling dead, back first: the heavy breast lowest, and everything that can trail torn
    upward by the air: wings, neck, legs and tail, all shaking, the whole body rocking as it goes.
    (How fast it falls and whether it turns is the game's.)"""
    P = Pose()
    w = math.sin(TAU * seconds / FALL)

    def torn(phase):
        return math.sin(TAU * (3 * seconds / FALL - phase))

    wing(P, "L", up=-46 + 7 * torn(0.0), sweep=10, twist=6, fold=0.30 + 0.05 * torn(0.2), bend=-24 + 8 * torn(0.15), curl=26 + 10 * torn(0.3))
    wing(P, "R", up=-30 + 9 * torn(0.4), sweep=18, twist=4, fold=0.50 + 0.05 * torn(0.6), bend=-30 + 8 * torn(0.55), curl=30 + 10 * torn(0.7))
    P.add("root", bank(158 + 9 * w) @ pitch(12 + 5 * math.sin(TAU * seconds / FALL + 1.1)))
    legs_ready(P, 0.6)
    P.both("thigh", turn(X, 6 * torn(0.1)))
    P.both("arm", turn(X, 7 * torn(0.5)))
    P.add("waist", pitch(-8))
    P.add("hips", pitch(-10))
    # (at rest the neck climbs from the shoulders; on its back that is downward, so it is bent far the other way)
    neck(P, up=-112 + 7 * torn(0.25), left=12 * w, s=0)
    P.add("head", pitch(-8 + 6 * torn(0.45)) @ yaw(9 * w))
    P.add("jaw", turn(X, 18))
    tail(P, lambda k: (5.5 + 3.0 * k + 2.5 * k * torn(0.3 + 0.9 * k), 4.0 * k * math.sin(TAU * (seconds / FALL - 0.5 * k))))
    P.curves["air"] = -0.9
    P.curves["fire"] = 0.0
    return P


def fall(t):
    return falling(t * FALL)


def death(t):
    """Killed in the air: thrown back with a last roar, wings flung wide; then one wing gives,
    it rolls onto its back and is falling. Ends as fall begins."""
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
        wing(P, side, up=22 * recoil, fan=3 * recoil)
    wing(P, "R", fold=0.36 * bump(s, 0.35, 0.80, 0.95, 1.7), curl=20 * bump(s, 0.35, 0.80, 0.95, 1.7))
    P.root += Vector((0, 0.10 * recoil, -0.15 * gone))
    return P


def lying():
    """Dead on the ground, on its back: wings thrown out flat, neck and tail slack along the earth."""
    P = Pose()
    wing(P, "L", up=-7, sweep=14, twist=0, fold=0.22, bend=2, curl=-5)
    wing(P, "R", up=-5, sweep=24, twist=0, fold=0.52, bend=4, curl=-4)
    P.add("root", bank(170) @ pitch(0))
    legs_ready(P, 0.85)
    P.both("thigh", turn(Y, -10))
    neck(P, up=-24, left=30, s=0)
    P.add("head", pitch(-4) @ yaw(22) @ bank(-25))
    P.add("jaw", turn(X, 24))
    tail(P, lambda k: (-0.9, 1.0 + 5.0 * k))
    P.root = Vector((0, 0, LYING))
    P.curves["air"] = 0.0
    P.curves["fire"] = 0.0
    return P


def crash(t):
    """The fall ends: it strikes on its back, is thrown up once with everything loose flung after
    it, and lies still. The game sets it at standing height over the ground as this begins."""
    s = t * CRASH
    P = mixed(falling(s), lying(), ease(s / 0.14))
    bounce = bump(s, 0.10, 0.34, 0.38, 0.74)
    again = bump(s, 0.74, 0.92, 0.95, 1.30)
    loose = bounce + 0.3 * again
    P.root = Vector((0, 0, LYING + 0.11 * bounce + 0.025 * again))
    P.add("root", bank(-7 * bounce) @ pitch(-4 * bounce))
    for side in "LR":
        wing(P, side, up=-13 * loose, curl=10 * loose, bend=-6 * loose)
    neck(P, up=-16 * bump(s, 0.14, 0.40, 0.44, 0.84) - 4 * again, left=-5 * loose)
    P.add("jaw", turn(X, 12 * loose))
    P.both("thigh", turn(X, 10 * loose))
    P.both("arm", turn(X, 12 * loose))
    for i, bone in enumerate(TAILS):
        k = (i + 0.5) / 10
        late = bump(s, 0.12 + 0.2 * k, 0.36 + 0.3 * k, 0.40 + 0.3 * k, 0.9 + 0.5 * k)
        P.add(bone, pitch(2.2 * late))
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
