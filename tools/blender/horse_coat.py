"""Colour, in linear RGB, for the pearl coat: warm ivory like the bird, a soft grey bloom over
the quarters (the renderer paints round dapples there from dapple_zone), a slate muzzle, legs
that deepen to a neutral smoke toward dark hooves, dark skin around the eyes, and gold warmth
where mane and tail grow.
"""
import numpy as np

import horse_anatomy as A
from horse_sdf import v3, unit, smoothstep, worley, value_noise, mix

IVORY = v3(0.690, 0.648, 0.570)        # the bird's ivory, a step down so light can still model it
CREAM = v3(0.735, 0.615, 0.425)
PEARL = v3(0.545, 0.560, 0.605)        # the cool side of the pearl
MANTLE = v3(0.292, 0.314, 0.382)       # the bird's grey mantle, for the dapple net
SLATE = v3(0.074, 0.092, 0.140)
LEG_GREY = v3(0.330, 0.308, 0.288)     # neutral, a touch warm: sky light cools it in the game
LEG_SMOKE = v3(0.150, 0.136, 0.128)
SKIN = v3(0.044, 0.042, 0.052)
MUZZLE = v3(0.138, 0.128, 0.148)
HORN = v3(0.098, 0.088, 0.080)
HORN_PALE = v3(0.300, 0.255, 0.196)
GOLD = v3(0.830, 0.470, 0.095)
EYE = v3(0.016, 0.0085, 0.0048)
IRIS = v3(0.078, 0.034, 0.011)
EAR_SKIN = v3(0.420, 0.318, 0.292)


def _over(col, other, t):
    t = np.clip(t, 0, 1)[:, None]
    return col * (1 - t) + other * t


def dapple_zone(P):
    """0..1: how strongly dappled the coat is here, thickest on the quarters, thinning forward
    and fading down the thighs, with a broken edge."""
    y, z = P[:, 1], P[:, 2]
    zone = np.interp(y, [-0.9, -0.60, -0.30, 0.0, 0.28, 0.50, 0.86], [0.0, 0.20, 0.34, 0.50, 0.86, 1.0, 0.92])
    zone *= smoothstep(0.74, 1.10, z) * (1 - (0.52 - 0.34 * smoothstep(0.15, 0.42, y)) * smoothstep(1.46, 1.59, z))
    zone *= 0.68 + 0.64 * value_noise(P, 0.22, 11)
    zone *= smoothstep(-0.95, -0.60, y)
    return np.clip(zone, 0, 1)


def body_colour(P, Nrm):
    n = len(P)
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    ax = np.abs(x)
    col = np.tile(IVORY, (n, 1))
    # a pearl is not one white: cool underneath, warm along the top, softly mottled
    col = _over(col, PEARL, smoothstep(0.25, -0.85, Nrm[:, 2]) * 0.62)
    col = _over(col, CREAM, smoothstep(0.35, 0.98, Nrm[:, 2]) * smoothstep(1.28, 1.52, z) * 0.30)
    col = col * (0.955 + 0.09 * value_noise(P, 0.16, 31))[:, None]
    col = _over(col, PEARL, smoothstep(0.52, 0.80, value_noise(P, 0.30, 47)) * 0.28)

    # where the dapples lie: the renderer draws the coins themselves, here only their ground
    zone = dapple_zone(P)
    col = _over(col, MANTLE, smoothstep(0.30, 0.95, zone) * 0.14)

    spine = smoothstep(0.052, 0.004, ax) * smoothstep(0.75, 0.97, Nrm[:, 2]) * (y > -0.28) * (y < 0.74) * (z > 1.4)
    col = _over(col, MANTLE, spine * 0.34)

    # lower legs: a soft stocking of neutral grey from above the knee and hock, deepening to
    # smoke round the fetlock; paler down the tendons, darker on the joints
    leg = smoothstep(0.86, 0.36, z) * (ax > 0.04)
    col = _over(col, LEG_GREY, leg * 0.62)
    deep = smoothstep(0.34, 0.14, z + 0.060 * (value_noise(P, 0.055, 5) - 0.5)) * (ax > 0.04)
    col = _over(col, LEG_SMOKE, deep * 0.80)
    col = _over(col, HORN * 1.1, smoothstep(0.17, 0.10, z) * 0.60 * (ax > 0.04))
    joint = np.exp(-((z - 0.505) / 0.050) ** 2) + np.exp(-((z - 0.585) / 0.045) ** 2) * (y > 0)
    col = _over(col, LEG_SMOKE, np.clip(joint, 0, 1) * smoothstep(0.48, 0.70, value_noise(P, 0.020, 29)) * 0.45 * (ax > 0.04))
    f1b, f2b = worley(P, 0.040, 23)
    speck = (1 - smoothstep(0.05, 0.3, f2b - f1b)) * smoothstep(0.80, 0.62, z) * smoothstep(0.34, 0.50, z) * (ax > 0.04)
    col = _over(col, LEG_SMOKE, speck * 0.20)
    # chestnuts inside the forearms
    for side in (1, -1):
        d = np.linalg.norm((P - v3(side * 0.094, -0.505, 0.600)) / v3(0.028, 0.020, 0.034), axis=1)
        col = _over(col, SLATE, smoothstep(1.2, 0.5, d) * 0.7)

    # the face
    hs = (P - A.POLL) @ A.U
    hh = (P - A.POLL) @ A.N
    onhead = (hs > -0.06) & (hs < 0.75) & (hh > -0.30) & (hh < 0.16) & (y < -0.9)
    grain = value_noise(P, 0.020, 3) - 0.5
    fade = smoothstep(0.315, 0.475, hs + 0.055 * grain - 0.12 * np.minimum(hh + 0.03, 0)) * onhead
    col = _over(col, MANTLE, smoothstep(0.24, 0.42, hs + 0.04 * grain) * onhead * 0.72)
    col = _over(col, MUZZLE, fade * (0.92 - 0.16 * smoothstep(0.0, 0.04, hh) * smoothstep(0.57, 0.50, hs)))
    mottle = value_noise(P, 0.017, 19)
    col = _over(col, v3(0.230, 0.165, 0.160), smoothstep(0.60, 0.78, mottle) * fade * 0.45)
    col = _over(col, MANTLE, smoothstep(0.55, 0.30, mottle) * fade * 0.20)
    col = _over(col, SKIN, smoothstep(0.515, 0.575, hs + 0.02 * grain) * onhead * 0.72)
    # a breath of gold down the forehead, the bird's gold head remembered
    blaze = smoothstep(0.070, 0.018, ax) * smoothstep(-0.055, 0.015, hh) * smoothstep(0.36, 0.06, hs) * onhead
    col = _over(col, GOLD * 0.62 + CREAM * 0.38, blaze * 0.36)
    # dark skin around the eyes, and the hollow of the nostrils
    for side in (1, -1):
        e = P - A.H(A.EYE_S, A.EYE_H, side * 0.092)
        q = np.sqrt((e @ A.U / 0.058) ** 2 + (e @ A.N / 0.038) ** 2 + (e[:, 0] / 0.05) ** 2)
        col = _over(col, MANTLE, smoothstep(1.30, 0.55, q) * 0.34)
        col = _over(col, SKIN, smoothstep(0.78, 0.46, q) * 0.86)
        nz = np.linalg.norm((P - A.H(0.566, 0.014, side * 0.051)) / v3(0.025, 0.025, 0.025), axis=1)
        col = _over(col, SKIN * 0.55, smoothstep(1.15, 0.45, nz))
    lips = smoothstep(0.0075, 0.0015, np.abs(hh - A.MOUTH)) * smoothstep(0.525, 0.560, hs) * onhead
    col = _over(col, SKIN * 0.6, lips)

    # warm gold where mane and tail take root
    crest = smoothstep(0.050, 0.006, ax) * (y < -0.30) * (y > -1.08) * smoothstep(0.35, 0.8, Nrm[:, 2] - Nrm[:, 1] * 0.3) \
        * smoothstep(1.52, 1.60, z)
    col = _over(col, CREAM, crest * 0.45)
    dock = smoothstep(0.11, 0.045, np.linalg.norm((P - v3(0, 0.86, 1.44)) / v3(1.0, 1.9, 1.6), axis=1))
    col = _over(col, CREAM, dock * 0.8)
    # soft slate under the tail and between the thighs
    between = smoothstep(0.075, 0.015, ax) * (y > 0.55) * smoothstep(1.38, 1.22, z)
    col = _over(col, MANTLE, between * 0.6)

    rough = np.full(n, 0.56)
    rough = np.where(fade > 0.4, 0.47, rough)
    rough = np.where(lips > 0.4, 0.38, rough)
    return np.clip(col, 0, 1), rough


def hoof_colour(P, high, sole):
    n = len(P)
    ang = np.arctan2(P[:, 0] - sole[0], -(P[:, 1] - sole[1]))
    streak = value_noise(np.stack([ang * 0.30, P[:, 2] * 0.10, np.full(n, sole[1])], 1), 0.030, 9)
    col = np.tile(HORN, (n, 1))
    col = _over(col, HORN_PALE, smoothstep(0.46, 0.80, streak) * 0.72)
    col = _over(col, HORN * 0.6, smoothstep(0.10, 0.0, high))
    col = _over(col, SKIN, smoothstep(0.78, 0.99, high) * 0.7)
    # the periople and the hair rolling over it
    col = _over(col, HORN_PALE * 1.1, np.exp(-((high - 1.0) / 0.035) ** 2) * 0.75)
    col = _over(col, SLATE * 1.25, smoothstep(1.03, 1.08, high))
    rough = np.where(high < 0.97, 0.40, 0.62)
    return col, rough


def ear_colour(P, inner, up, side):
    n = len(P)
    col = np.tile(IVORY, (n, 1))
    col = _over(col, MANTLE, smoothstep(0.62, 0.95, up) * 0.42)
    col = _over(col, SLATE, smoothstep(0.86, 1.0, up) * 0.70)
    col = _over(col, EAR_SKIN, smoothstep(0.34, 0.80, inner))
    col = _over(col, SKIN * 1.6, smoothstep(0.84, 1.0, inner) * smoothstep(0.55, 0.30, up) * 0.60)
    col = _over(col, IVORY * 1.05, smoothstep(0.30, 0.70, inner) * smoothstep(0.62, 0.22, np.abs(up - 0.30)) * (0.35 + 0.65 * value_noise(P, 0.006, 61)))
    return col, np.full(n, 0.6)


def eye_colour(P, centre, look, along, up):
    n = len(P)
    d = P - centre
    r = np.sqrt((d @ along / A.EYE_R[1]) ** 2 + (d @ up / A.EYE_R[2]) ** 2)
    front = d @ look > 0
    col = np.tile(EYE, (n, 1))
    iris = smoothstep(0.98, 0.72, r) * front
    low = smoothstep(0.012, -0.016, d @ up)
    col = _over(col, IRIS, iris * (0.35 + 0.65 * low))
    pupil = np.sqrt((d @ along / 0.0125) ** 2 + (d @ up / 0.0072) ** 2)
    col = _over(col, EYE * 0.35, smoothstep(1.15, 0.8, pupil) * front)
    return col, np.full(n, 0.05)


def lid_colour(P, Nrm, rim):
    coat, _ = body_colour(P, Nrm)
    # the lid itself stays coat, pale along its crease, and only its edge is dark
    col = _over(coat, SKIN, 0.10 + smoothstep(0.30, 0.78, rim) * 0.86)
    return col, np.full(len(P), 0.45)
