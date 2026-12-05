"""Writes a Blender mesh and its armature to the engine's .hero format (docs/overhaul.md).

Model facing -Y with +Z up, metres, feet on the origin. Apply modifiers first. The mesh needs
a point-domain colour attribute (linear RGB, alpha = baked occlusion, default "Col"), and may
carry a point-domain float "Rough" and two optional coating fields. Vertex groups named like bones give the weights; the
material slot of a vertex's first face becomes its material id.

    import hero_io
    hero_io.export("assets/horse.hero", mesh_object, armature_object, "horse")
"""
import json
import struct

import numpy as np

MAX_BONES = 64


def engine(v):
    """Blender (facing -Y, Z up) to the engine (facing -Z, Y up). A proper rotation."""
    return (-v[0], v[2], v[1])


def _pad(b):
    return b + b"\0" * (-len(b) % 4)


def export(path, obj, armature, name, color_attr="Col", rough_attr="Rough", coat_attrs=()):
    mesh = obj.data
    mesh.calc_loop_triangles()
    world = obj.matrix_world
    turn = world.to_3x3().inverted().transposed()
    count = len(mesh.vertices)

    # Bones, parents before children.
    ordered = []

    def walk(bone):
        ordered.append(bone)
        for child in bone.children:
            walk(child)

    for bone in armature.data.bones:
        if bone.parent is None:
            walk(bone)
    if len(ordered) > MAX_BONES:
        raise ValueError(f"{len(ordered)} bones; the engine takes {MAX_BONES}")
    index_of = {b.name: i for i, b in enumerate(ordered)}
    am = armature.matrix_world
    bones = [
        {
            "name": b.name,
            "parent": index_of[b.parent.name] if b.parent else -1,
            "head": [round(c, 6) for c in engine(am @ b.head_local)],
            "tail": [round(c, 6) for c in engine(am @ b.tail_local)],
        }
        for b in ordered
    ]

    positions = np.zeros((count, 3), np.float32)
    normals = np.zeros((count, 3), np.float32)
    for i, v in enumerate(mesh.vertices):
        positions[i] = engine(world @ v.co)
        normals[i] = engine((turn @ v.normal).normalized())

    if color_attr not in mesh.attributes:
        raise ValueError(f"mesh has no colour attribute {color_attr!r}")
    attr = mesh.attributes[color_attr]
    if attr.domain != "POINT":
        raise ValueError("the colour attribute must be on points")
    colors = np.array([list(d.color) for d in attr.data], np.float32)
    rough = np.full(count, 0.7, np.float32)
    if rough_attr in mesh.attributes:
        rough = np.array([d.value for d in mesh.attributes[rough_attr].data], np.float32)

    material = np.full(count, 255, np.int32)
    for tri in mesh.loop_triangles:
        for vi in tri.vertices:
            if material[vi] == 255:
                material[vi] = tri.material_index
    material[material == 255] = 0

    joints = np.zeros((count, 4), np.uint8)
    weights = np.zeros((count, 4), np.uint8)
    groups = {g.index: index_of[g.name] for g in obj.vertex_groups if g.name in index_of}
    loose = 0
    for i, v in enumerate(mesh.vertices):
        pairs = sorted(((g.weight, groups[g.group]) for g in v.groups if g.group in groups and g.weight > 0.005), reverse=True)[:4]
        if not pairs:
            loose += 1
            pairs = [(1.0, 0)]
        total = sum(w for w, _ in pairs)
        quant = [int(round(w / total * 255)) for w, _ in pairs]
        quant[0] += 255 - sum(quant)
        for k, ((_, bone), q) in enumerate(zip(pairs, quant)):
            joints[i, k] = bone
            weights[i, k] = q

    extra = np.zeros((count, 4), np.uint8)
    extra[:, 0] = material
    extra[:, 1] = np.clip(rough * 255, 0, 255)
    for channel, attr_name in enumerate(coat_attrs, start=2):
        values = np.empty(count, np.float32)
        mesh.attributes[attr_name].data.foreach_get("value", values)
        extra[:, channel] = np.clip(np.rint(values * 255), 0, 255)
    indices = np.array([vi for tri in mesh.loop_triangles for vi in tri.vertices], np.uint32)

    sections = [
        ("position", positions.tobytes(), "f32", 3),
        ("normal", normals.tobytes(), "f32", 3),
        ("color", np.clip(colors * 255 + 0.5, 0, 255).astype(np.uint8).tobytes(), "u8", 4),
        ("extra", extra.tobytes(), "u8", 4),
        ("joints", joints.tobytes(), "u8", 4),
        ("weights", weights.tobytes(), "u8", 4),
    ]
    blob = b""
    attributes = {}
    for key, data, kind, size in sections:
        attributes[key] = {"offset": len(blob), "type": kind, "size": size}
        blob += _pad(data)
    index_offset = len(blob)
    blob += indices.tobytes()
    header = {
        "name": name,
        "vertices": count,
        "indices": int(indices.size),
        "bones": bones,
        "materials": [m.name if m else "" for m in mesh.materials],
        "attributes": attributes,
        "index": {"offset": index_offset},
    }
    text = json.dumps(header, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    with open(path, "wb") as f:
        f.write(b"HERO" + struct.pack("<II", 1, len(text)) + text + blob)
    print(f"{path}: {count} vertices, {indices.size // 3} triangles, {len(bones)} bones, {loose} unweighted")
    return header
