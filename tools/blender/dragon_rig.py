"""The dragon's skeleton and how its skin follows it.

The chest carries everything: the neck leads from it, the waist, hips and tail trail from it, the
wings and forelegs hang on it. Sided bones end in .L or .R (the dragon's own left and right).
`mouth` carries no skin: its head is where fire leaves and its tail is the way the fire goes.

Hurtboxes are capsules along bones (HURTBOXES: bone, radius in metres at the bone's head and
tail); dragon.py writes them into the file's performance block beside the clips.
"""
import numpy as np

import dragon_anatomy as A
from horse_sdf import v3, smoothstep

SIDES = ((1, "L"), (-1, "R"))
FINGER_PARTS = "abc"


def bone_table():
    """(name, parent, head, tail) in studio units, parents first."""
    B = []

    def add(name, parent, head, tail):
        B.append((name, parent, np.asarray(head, float), np.asarray(tail, float)))

    add("root", None, v3(0, 0, 0), v3(0, -0.25, 0))
    add("chest", "root", A.SPINE[2], A.SPINE[4])
    add("waist", "chest", A.SPINE[2], A.SPINE[1])
    add("hips", "waist", A.SPINE[1], A.SPINE[0])
    for i in range(6):
        add(f"neck{i + 1}", "chest" if i == 0 else f"neck{i}", A.NECK[i], A.NECK[i + 1])
    add("head", "neck6", A.SKULL, A.SNOUT)
    add("jaw", "head", A.JAW_HINGE, A.JAW_TIP)
    add("mouth", "head", A.MOUTH, A.MOUTH + (A.SNOUT - A.SKULL) / np.linalg.norm(A.SNOUT - A.SKULL) * 0.25)
    for i in range(10):
        add(f"tail{i + 1}", "hips" if i == 0 else f"tail{i}", A.TAIL[i], A.TAIL[i + 1])
    for side, s in SIDES:
        m = np.array([side, 1, 1])
        add(f"thigh.{s}", "hips", A.HIND["hip"] * m, A.HIND["knee"] * m)
        add(f"shin.{s}", f"thigh.{s}", A.HIND["knee"] * m, A.HIND["hock"] * m)
        add(f"hock.{s}", f"shin.{s}", A.HIND["hock"] * m, A.HIND["ankle"] * m)
        add(f"foot.{s}", f"hock.{s}", A.HIND["ankle"] * m, A.HIND["toe"] * m)
        add(f"arm.{s}", "chest", A.FORE["shoulder"] * m, A.FORE["elbow"] * m)
        add(f"forearm.{s}", f"arm.{s}", A.FORE["elbow"] * m, A.FORE["wrist"] * m)
        add(f"paw.{s}", f"forearm.{s}", A.FORE["wrist"] * m, A.FORE["toe"] * m)
        add(f"humerus.{s}", "chest", A.WING["shoulder"] * m, A.WING["elbow"] * m)
        add(f"radius.{s}", f"humerus.{s}", A.WING["elbow"] * m, A.WING["wrist"] * m)
        add(f"hand.{s}", f"radius.{s}", A.WING["wrist"] * m, A.WING["hand"] * m)
        add(f"thumb.{s}", f"hand.{s}", A.WING["wrist"] * m, A.WING["thumb"] * m)
        for k, joints in enumerate(A.FINGERS):
            parent = f"hand.{s}"
            for j, part in enumerate(FINGER_PARTS):
                add(f"f{k + 1}{part}.{s}", parent, joints[j] * m, joints[j + 1] * m)
                parent = f"f{k + 1}{part}.{s}"
    return B


# Bones the fused body's skin is given to by Blender's heat weighting.
def body_bones(names):
    keep = ("chest", "waist", "hips", "neck", "head", "tail", "thigh", "shin", "hock", "foot", "arm", "forearm", "paw", "humerus")
    return [n for n in names if n.split(".")[0].rstrip("0123456789") in keep]


# What can be struck: (bone, radius at its head, radius at its tail), metres.
HURTBOXES = [
    ("head", 1.7, 0.9), ("neck2", 2.2, 1.8), ("neck4", 1.4, 1.2), ("neck6", 1.1, 1.2),
    ("chest", 4.0, 3.2), ("waist", 3.3, 3.0), ("hips", 3.0, 2.6),
    ("tail2", 2.1, 1.7), ("tail4", 1.4, 1.0), ("tail6", 0.9, 0.7), ("tail8", 0.6, 0.4),
    ("humerus.L", 1.3, 1.1), ("radius.L", 0.9, 0.7), ("humerus.R", 1.3, 1.1), ("radius.R", 0.9, 0.7),
    ("thigh.L", 1.7, 1.2), ("thigh.R", 1.7, 1.2), ("arm.L", 1.5, 1.0), ("arm.R", 1.5, 1.0),
    # The lower limbs: what stands on the ground beside it reaches nothing higher. (Until the
    # file is built again, src/render/dragon-pose.js adds these to what the file lists.)
    ("shin.L", 1.1, 0.85), ("shin.R", 1.1, 0.85), ("hock.L", 0.85, 0.75), ("hock.R", 0.85, 0.75),
    ("foot.L", 0.8, 0.95), ("foot.R", 0.8, 0.95), ("forearm.L", 1.0, 0.75), ("forearm.R", 1.0, 0.75),
    ("paw.L", 0.8, 0.95), ("paw.R", 0.8, 0.95),
]


# ------------------------------------------------------------------------------- weights by rule

def finger_weights(k, s, sfx):
    """Along finger k (0 leading), s runs 0..3 over its three bones."""
    s = np.asarray(s, float)
    d = 0.16
    a = 1 - smoothstep(1 - d, 1 + d, s)
    c = smoothstep(2 - d, 2 + d, s)
    return {f"f{k + 1}a.{sfx}": a, f"f{k + 1}b.{sfx}": 1 - a - c, f"f{k + 1}c.{sfx}": c}


def arm_weights(s, sfx):
    """Along the wing's arm, s runs 0 at the shoulder, 1 at the elbow, 2 at the wrist, 3 at the palm."""
    s = np.asarray(s, float)
    a = 1 - smoothstep(0.86, 1.14, s)
    c = smoothstep(1.86, 2.10, s)
    return {f"humerus.{sfx}": a, f"radius.{sfx}": 1 - a - c, f"hand.{sfx}": c}


def trunk_weights(y):
    """The trunk's own bones by place along the body (for skin that hangs from the flank)."""
    y = np.asarray(y, float)
    back = smoothstep(-0.02, 0.26, y)          # chest to waist
    far = smoothstep(0.30, 0.56, y)            # waist to hips
    tail = smoothstep(0.66, 0.92, y)
    return {"chest": 1 - back, "waist": back - far, "hips": far - tail, "tail1": tail}


def scaled(w, f):
    return {k: v * f for k, v in w.items()}


def summed(*parts):
    out = {}
    for p in parts:
        for k, v in p.items():
            out[k] = out[k] + v if k in out else v
    return out


def four(W):
    """Keep the four heaviest and renormalise."""
    order = np.argsort(-W, axis=1, kind="stable")
    keep = np.zeros_like(W, bool)
    np.put_along_axis(keep, order[:, :4], True, axis=1)
    W = np.where(keep & (W > 0.012), W, 0)
    return W / np.maximum(W.sum(1, keepdims=True), 1e-12)
