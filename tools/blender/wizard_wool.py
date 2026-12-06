"""Jointed coat gores and the separately bound, weighted edge of the star chart."""

from math import asin, atan2, cos, floor, hypot, sin, tau

from mathutils import Quaternion, Vector


COUNT = 16
CHART = range(3, 10)


def ease(t):
    t = min(1, max(0, t))
    return t * t * (3 - 2 * t)


def gore_frame(i):
    a = tau * i / COUNT
    c, s = cos(a), sin(a)
    outward = Vector((s, -c, 0))
    belt = Vector((0.151 * s, -0.108 * c, 1.054))
    knee = Vector((0.215 * s, 0.015 - 0.164 * c, 0.585))
    return outward, belt, knee, Vector((-c, -s, 0))


def add_gore_bones(data):
    for i in range(COUNT):
        out, _, knee, _ = gore_frame(i)
        gore = data.edit_bones.new(f"gore.tip.{i:02d}")
        gore.head = knee
        gore.tail = knee + out * 0.048 + Vector((0, 0, -0.27))
        gore.parent = data.edit_bones[f"hem.{i:02d}"]
        if i in CHART:
            tip = data.edit_bones.new(f"chart.tip.{i:02d}")
            tip.head = knee + out * 0.104 + Vector((0, 0, -0.15))
            tip.tail = tip.head + out * 0.047 + Vector((0, 0, -0.20))
            tip.parent = gore


def gore_skin(p, chart=False):
    x, y, z = p
    a = (atan2(x / 1.12, -y) % tau) * COUNT / tau
    i = floor(a)
    sewn = ease((1.084 - z) / 0.205)
    # A broad overlap through the knee makes an S-curve in wool rather than a hinged crease.
    lower = ease((0.72 - z) / 0.25)
    free = ease((0.465 - z) / 0.16) if chart else 0
    weights = {"pelvis": 1 - sewn}
    for j, w in ((i % COUNT, 1 - a + i), ((i + 1) % COUNT, a - i)):
        if w <= 0:
            continue
        if free and j in CHART:
            weights[f"chart.tip.{j:02d}"] = w * free
            weights[f"gore.tip.{j:02d}"] = w * (1 - free)
        else:
            weights[f"hem.{j:02d}"] = sewn * w * (1 - lower)
            weights[f"gore.tip.{j:02d}"] = sewn * w * lower
    return weights


def clearance(forms, i, hinge, upper):
    out, belt, knee, axle = gore_frame(i)
    bottom = 0.270 + 0.074 * max(0, -out.y) - 0.12 * max(0, out.y)
    front = ease((-out.y - 0.12) / 0.50)
    span = (knee - belt).length + 0.34 * front
    limit = 0 if upper else -0.30
    for p, r in forms:
        local = p - hinge
        d = local.dot(out)
        h = -local.z
        if p.z + r < bottom or (upper and hypot(h, d) - r > span + 0.055) or (not upper and h < -0.035):
            continue
        tangent = abs(local.dot(axle))
        # Each knee carries only its own side of an open riding coat.
        d -= (1.25 - 0.33 * front) * max(0, tangent - r - 0.034 - 0.02 * front)
        if not upper and h < 0 and d < 0:
            continue
        h = max(0.015, h)
        angle = atan2(d, h) + asin(min(0.97, (r + 0.012) / max(0.001, hypot(h, d)))) - 0.040
        limit = max(limit, min(1.27, angle))
    return limit


def thigh_support(forms, i):
    outward, belt, knee, axis = gore_frame(i)
    angle = clearance(forms, i, belt, True)
    if outward.y < 0.25:
        return angle
    # The heel pushes the knee course outward first. Sharing the contact between
    # both lengths leaves the weighted selvedge pointing down over the raised foot.
    for _ in range(8):
        joint = belt + Quaternion(axis, angle) @ (knee - belt)
        excess = clearance(forms, i, joint, False) - 0.53
        if excess <= 0.018 or angle >= 1.16:
            break
        angle += min(0.09, 0.33 * excess)
    return angle


def relax(positions, speeds, limits, goals, stiff, damp, seam, dt):
    old = positions[:]
    for i, (bound, goal) in enumerate(zip(limits, goals)):
        force = stiff * (goal - old[i]) - damp * speeds[i]
        force += seam * (old[(i - 1) % COUNT] + old[(i + 1) % COUNT] - 2 * old[i])
        speeds[i] += dt * force
        positions[i] += dt * speeds[i]
        if positions[i] < bound:
            positions[i] = bound
            speeds[i] = max(speeds[i], min(0.75, (bound - old[i]) / dt))


def key_gait_wool(rig, gait, forms, period, set_joint):
    steps = len(forms)
    dt = period / (24 * steps)
    run = gait == "run"
    frames = [gore_frame(i) for i in range(COUNT)]
    upper_limits = [[thigh_support(row, i) for i in range(COUNT)] for row in forms]
    upper, lower = upper_limits[0][:], [0.0] * COUNT
    upper_speed, lower_speed = [0.0] * COUNT, [0.0] * COUNT
    positions = []
    for cycle in range(6):
        for n, row in enumerate(forms):
            wakes = [max(0, out.y) for out, _, _, _ in frames]
            relax(
                upper,
                upper_speed,
                upper_limits[n],
                [(0.095 if run else 0.018) * b for b in wakes],
                390,
                26,
                40,
                dt,
            )
            knees = [b + Quaternion(ax, angle) @ (k - b) for angle, (_, b, k, ax) in zip(upper, frames)]
            lower_limits = [clearance(row, i, knees[i], False) for i in range(COUNT)]
            lower_limits = [
                max(lo, up - 0.80 + 0.84 * ease((-frame[0].y - 0.16) / 0.48))
                for lo, up, frame in zip(lower_limits, upper, frames)
            ]
            goal = [-0.110 + (0.175 if run else 0.070) * b for b in wakes]
            relax(lower, lower_speed, lower_limits, goal, 315, 23, 33, dt)
            if cycle == 5:
                positions.append((upper[:], lower[:]))
    for n, (upper, lower) in enumerate(positions + [positions[0]]):
        t = n / steps
        frame = 1 + t * period
        for i, (up, down) in enumerate(zip(upper, lower)):
            out, belt, knee, axis = frames[i]
            root = rig.pose.bones[f"hem.{i:02d}"]
            rot = Quaternion(axis, up)
            head = root.bone.head_local
            set_joint(root, rot, frame, belt + rot @ (head - belt) - head)
            child = rig.pose.bones[f"gore.tip.{i:02d}"]
            set_joint(child, Quaternion(axis, down - up), frame)
            if i in CHART:
                # The velvet is sewn along the star field; the bound edge lifts off
                # the supporting skirt on the right heel impulse, then settles onto it.
                behind = max(0, out.y)
                heel = max(0, cos(tau * (t - 0.04) - 0.19 * (i - 6))) ** 2
                lift = (0.044 + (0.13 if run else 0.052) * heel) * (0.6 + 0.4 * behind)
                chart = rig.pose.bones[f"chart.tip.{i:02d}"]
                parent = Quaternion(axis, down)
                # The asymmetric cut shifts the chart over the outside hip. Gravity
                # then turns its free, metal-bound tip back down after the heel impulse.
                sag = Quaternion((1, 0, 0), -(0.205 if run else 0.145) * (1 - 0.66 * heel))
                swing = parent.inverted() @ sag @ parent @ Quaternion(axis, lift)
                set_joint(chart, swing, frame)
