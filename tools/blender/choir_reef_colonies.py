"""Cold-water lace fans growing on the Choir. Coordinates are local game metres."""

import math

import numpy as np


def reef_colonies(detail, piece_type, mantle_surface, vaults):
    tissue = piece_type("Attached life · lace gorgonians on the outer valves", 1)
    # Each colony stays rooted to its host in both shape keys. The tallest
    # fans occupy its outer shoulders, well clear of the three corneas.
    colonies = []
    for s, a, height, seed in (
        (0.16, 2.02, 4.2, 43),
        (0.31, 2.66, 2.9, 13),
        (0.51, 2.21, 3.4, 97),
        (0.64, 2.65, 2.1, 52),
        (0.83, 2.13, 4.8, 80),
        (0.90, 1.59, 2.0, 29),
    ):
        colonies.append((mantle_surface(s, a, False), mantle_surface(s, a, True), height, seed))
    for arch, s, a, height, seed in (
        (0, 0.35, 1.7, 4.2, 37),
        (0, 0.28, 1.4, 2.2, 23),
        (3, 0.51, 1.67, 4.6, 68),
        (3, 0.60, 1.5, 2.1, 54),
    ):
        vault = vaults[arch]
        colonies.append((vault.surface(s, a, False), vault.surface(s, a, True), height, seed))

    sides = {"far": 3, "near": 4, "studio": 6}[detail]
    tiers = [1, 2, 4, 7] if detail == "far" else [1, 2, 4, 7, 11, 15]
    for base, full, height, seed in colonies:
        if detail == "far" and height < 2.5:
            continue
        rng = np.random.default_rng(seed)
        azimuth = rng.uniform(-0.60, 0.72)
        axis = np.array([math.cos(azimuth), 0.0, math.sin(azimuth)])
        cross = np.array([-axis[2], 0.0, axis[0]])
        up = np.array([0.0, 1.0, 0.0])
        fan_count = (
            2 + (seed % 3 == 0) if detail == "studio" else 1 + (detail == "near" and height > 4.0)
        )
        for fan in range(fan_count):
            size = height if fan == 0 else height * rng.uniform(0.28, 0.60)
            foot = base + axis * fan * size * 0.35 - up * (0.1 + 0.21 * fan)
            lean = rng.uniform(-0.19, 0.30)
            tone = np.array([0.66, 0.39, 0.31]) if seed % 3 else np.array([0.37, 0.62, 0.57])
            rim = np.array([0.76, 0.68, 0.52]) if seed % 3 else np.array([0.57, 0.74, 0.70])

            def twig(a, b, radius, terminal):
                mid = (a + b) * 0.5 + cross * size * rng.uniform(-0.026, 0.026)
                direction = b - a
                normal = np.cross(direction, cross)
                normal /= max(np.linalg.norm(normal), 1e-9)
                second = np.cross(direction, normal)
                second /= max(np.linalg.norm(second), 1e-9)
                rings = []
                end = (b, 0.29 if terminal else 0.68)
                sections = ((a, 1.0), (mid, 0.87), end) if detail == "studio" else ((a, 1.0), end)
                for point, taper in sections:
                    h = np.clip((point[1] - foot[1]) / size, 0, 1)
                    shift = full - base + cross * (0.14 * size * h * h)
                    color = tone * (1 - h) + rim * h
                    ring = []
                    for k in range(sides):
                        phi = math.tau * k / sides
                        p = point + taper * radius * (math.cos(phi) * normal + math.sin(phi) * second)
                        ring.append(tissue.vertex(p, p + shift, color, 0.63))
                    rings.append(ring)
                tissue.join(rings)

            previous = []
            for level, count in enumerate(tiers):
                u = level / (len(tiers) - 1)
                points = []
                for i in range(count):
                    v = 0 if count == 1 else 2 * i / (count - 1) - 1
                    spread = 0.78 * u**0.87 * (1 - 0.20 * u)
                    x = v * spread + lean * u * u + rng.uniform(-0.025, 0.025) * u
                    y = u * (1 - 0.30 * abs(v) ** 1.6) + rng.uniform(-0.045, 0.045) * u
                    z = (0.15 * math.sin(3.1 * v + u + seed) + 0.13 * u + 0.17 * v * v) * u
                    points.append(foot + size * (axis * x + up * y + cross * z))
                if previous:
                    for i, tip in enumerate(points):
                        parent = round(i * (len(previous) - 1) / max(1, count - 1))
                        radius = size * (0.010 + 0.032 * (1 - u) ** 1.3)
                        twig(previous[parent], tip, radius, level == len(tiers) - 1)
                        # Anastomosing branches leave irregular windows in the fan.
                        if level > 1 and i % 3 == seed % 3 and parent + 1 < len(previous):
                            fork = (previous[parent + 1] + tip) * 0.5 + up * size * 0.035
                            twig(previous[parent + 1], fork, radius * 0.61, False)
                            twig(fork, tip, radius * 0.59, False)
                previous = points
    return tissue
