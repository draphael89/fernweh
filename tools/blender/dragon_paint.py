"""The dragon's colours. Obsidian down the back, oxblood barred with black on the flanks, plates
of old bone under the neck, belly and tail; horns that darken to their tips; ember sails.

Colours here are linear light. dragon.py stores their square roots (the file's eight bits go
further in the dark that way) and the shader squares them again.
"""
import numpy as np

import horse_sdf as sdf
import dragon_anatomy as A
from horse_sdf import smoothstep

OBSIDIAN = np.array([0.026, 0.025, 0.031])
SLATE = np.array([0.060, 0.058, 0.070])
OXBLOOD = np.array([0.215, 0.026, 0.020])
EMBER = np.array([0.440, 0.085, 0.030])
BONE = np.array([0.520, 0.400, 0.265])
HORN_ROOT = np.array([0.640, 0.540, 0.380])
HORN_TIP = np.array([0.030, 0.026, 0.026])
TOOTH = np.array([0.860, 0.800, 0.640])
FLESH = np.array([0.300, 0.040, 0.034])
EYE = np.array([1.000, 0.560, 0.070])


def blend(a, b, t):
    t = np.asarray(t, float)
    t = t[:, None] if t.ndim else t
    return a * (1 - t) + b * t


def hide(P, N):
    """Colour and the belly-plate mask for the fused body, and how far along the body each point is."""
    pts, radius = A.trunk_axis()
    s, _, at = A.nearest_on(P * np.array([0, 1, 1]), pts)
    seg = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))])
    r = np.interp(s, seg, radius)
    off = np.linalg.norm(P - at, axis=1) / r
    trunk = 1 - smoothstep(1.30, 1.75, off)                      # 0 on the legs and wing shoulders
    up = N[:, 2]
    back = smoothstep(0.10, 0.70, up)
    belly = smoothstep(0.42, 0.78, -up) * trunk * smoothstep(1.35, 0.9, np.abs(P[:, 0]) / r) * smoothstep(0.02, -0.06, P[:, 2] - at[:, 2])
    wobble = sdf.value_noise(P, 0.11, 5)
    bars = smoothstep(-0.15, 0.55, np.sin(s * 30.0 + 5.0 * wobble + 1.2 * np.abs(P[:, 0]) / r))
    flank = blend(OXBLOOD, OBSIDIAN, 0.82 * bars * (0.35 + 0.65 * trunk))
    flank = blend(flank, EMBER, 0.30 * smoothstep(0.05, -0.55, up) * (1 - bars))
    col = blend(flank, blend(OBSIDIAN, SLATE, sdf.value_noise(P, 0.06, 11)), back)
    col = blend(col, OBSIDIAN, (1 - trunk) * smoothstep(-0.30, -0.68, P[:, 2]) * 0.9)      # dark toward the feet
    col = blend(col, BONE * (0.80 + 0.20 * wobble)[:, None], belly)
    col = col * (0.82 + 0.36 * sdf.value_noise(P, 0.035, 9))[:, None]
    return col, belly, s


def head(P, N, jaw):
    u = (P - A.SKULL) @ A.HU
    up = N @ A.HN
    w = A.table([(r[0], r[3]) for r in (A.JAW_ROWS if jaw else A.SKULL_ROWS)], u)[:, 0]
    inside = smoothstep(0.86, 0.70, np.abs(P[:, 0]) / np.maximum(w, 1e-4))
    if jaw:
        mouth = smoothstep(0.30, 0.60, up) * inside * smoothstep(0.03, 0.07, u) * smoothstep(0.535, 0.50, u)
        col = blend(blend(OXBLOOD, OBSIDIAN, 0.55), BONE * 0.85, smoothstep(0.30, 0.75, -up))
    else:
        mouth = smoothstep(0.30, 0.60, -up) * inside * smoothstep(0.02, 0.06, u) * smoothstep(0.545, 0.51, u)
        side = blend(OXBLOOD, OBSIDIAN, 0.45 + 0.4 * sdf.value_noise(P, 0.03, 3))
        col = blend(side, blend(OBSIDIAN, SLATE, sdf.value_noise(P, 0.03, 11)), smoothstep(-0.05, 0.55, up))
    col = col * (0.84 + 0.32 * sdf.value_noise(P, 0.018, 9))[:, None]
    col = blend(col, FLESH * (0.6 + 0.5 * smoothstep(0.45, 0.05, u))[:, None], mouth)
    return col, mouth


def horn(along, dark=0.0):
    """Root to tip: bone, banded with growth, going to black."""
    along = np.asarray(along, float)
    t = smoothstep(0.10, 0.95, along) ** 0.8
    rings = 0.88 + 0.12 * np.cos(along * 46.0)
    return blend(HORN_ROOT * (1 - 0.6 * dark), HORN_TIP, np.clip(t + dark * 0.5, 0, 1)) * rings[:, None]
