"""The Keeper's mantle follows the same bones as the wild forms.

    blender -b --factory-startup --python-exit-code 1 -P tools/blender/mantle.py -- horse
    blender -b --factory-startup --python-exit-code 1 -P tools/blender/mantle.py -- bird
    blender -b --factory-startup --python-exit-code 1 -P tools/blender/mantle.py -- wizard

Add --blend PATH after the species for an editable scene with the original
body skinned alongside it. Only the new cloth and metal go into the game.
"""
import json
from math import sin, cos, pi, tau
from pathlib import Path
import struct
import sys

import bpy
import numpy as np
from mathutils import Vector as V
from mathutils.bvhtree import BVHTree
from mathutils.interpolate import poly_3d_calc

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from porcelain import (GOLD, RED, SUN, VELVET, ICE, BLACK, blender, bone,
                       coats, faces, finish, hoop, loft, orb, palette, slots,
                       vertices, weights)

kind = sys.argv.pop(sys.argv.index('--') + 1)
assert kind in ('bird', 'horse', 'wizard')
bird = kind == 'bird'
if kind == 'wizard':
    # The human only wears this after taking the crown. Match the shader's
    # Thorns colour in the editable scene and its material preview.
    palette[ICE] = ('Ruby', (.85, .072, .013), .21)
blob = (HERE.parents[1] / 'assets' / (kind + '.hero')).read_bytes()
base = 12 + struct.unpack_from('<I', blob, 8)[0]
header = json.loads(blob[12:base])
rig = header['bones']
for joint in rig:
    parent = joint['parent']
    bone(joint['name'], joint['head'], joint['tail'], rig[parent]['name'] if parent >= 0 else None)


def array(key, dtype='u1'):
    spec = header['attributes'][key]
    n = spec['size']
    return np.frombuffer(blob, dtype=dtype, offset=base+spec['offset'],
                         count=header['vertices']*n).reshape(-1, n)


body = array('position', '<f4')
ids, influence = array('joints'), array('weights')
mat = array('extra')[:, 0]
tris = np.frombuffer(blob, dtype='<u4', offset=base+header['index']['offset'],
                     count=header['indices']).reshape(-1, 3)
skin = tris[(mat[tris] == 0).all(axis=1)]
bvh = None if kind == 'wizard' else BVHTree.FromPolygons(body.tolist(), skin.tolist(), all_triangles=True)


def model(arm):
    mesh = bpy.data.meshes.new('Keeper' if kind == 'wizard' else 'Wild ' + kind)
    mesh.from_pydata([blender(p) for p in body], [], tris.tolist())
    mesh.update()
    form = bpy.data.objects.new('Keeper' if kind == 'wizard' else 'Wild ' + kind, mesh)
    bpy.context.scene.collection.objects.link(form)
    col = mesh.color_attributes.new(name='Col', type='FLOAT_COLOR', domain='POINT')
    rgba = array('color').astype('f') / 255
    rgba[:, 3] = 1
    col.data.foreach_set('color', rgba.ravel())
    paint = bpy.data.materials.new('Plumage' if bird else 'Coat')
    paint.use_nodes = True
    attr = paint.node_tree.nodes.new('ShaderNodeVertexColor')
    attr.layer_name = 'Col'
    shader = paint.node_tree.nodes.get('Principled BSDF')
    paint.node_tree.links.new(attr.outputs['Color'], shader.inputs['Base Color'])
    mesh.materials.append(paint)
    for poly in mesh.polygons:
        poly.use_smooth = True
    groups = [form.vertex_groups.new(name=b['name']) for b in rig]
    for i, row in enumerate(influence):
        for j, w in enumerate(row):
            if w:
                groups[ids[i, j]].add([i], float(w)/255, 'REPLACE')
    form.parent = arm
    form.modifiers.new('Wild form', 'ARMATURE').object = arm


# Interpolate the animal's actual skin weights at each stitch. A strap
# crossing a moving shoulder must follow the shoulder, not the spine.
def drape(a, z, lift):
    axis = V((0, -.02 if bird else 1.28, z))
    ray = V((sin(a), cos(a), 0))
    p, _, i, _ = bvh.ray_cast(axis+ray*.67, -ray, .67)
    if p is None:
        raise ValueError((kind, a, z))
    triangle = skin[i]
    fractions = poly_3d_calc([V(body[v]) for v in triangle], p)
    group = {}
    for v, t in zip(triangle, fractions):
        for k, w in zip(ids[v], influence[v]):
            if w:
                name = rig[k]['name']
                group[name] = group.get(name, 0) + t * w / 255
    return p + ray * lift, group


def patch(material, point, across=36, along=24):
    first = len(vertices)
    for i in range(along+1):
        for j in range(across+1):
            p, group, shade = point(j/across, i/along)
            vertices.append(blender(p))
            weights.append(group)
            coats.append(tuple(c * shade for c in palette[material][1]) + (.94,))
            if i and j:
                k = first + i*(across+1) + j
                faces.append((k-across-2, k-1, k, k-across-1))
                slots.append(material)


def field(q, t, lift=0):
    # A fan of pleats worn down to points. The split at the rump clears
    # the tail. Up on the bird the two sides meet along the breastbone.
    u = abs(q)
    if bird:
        a = q * (.93 - .35*t)
        front = -.73 + .39*u**1.5
        back = .96 - .59*u + .042*cos(tau*u*3)
        pad = .039
    else:
        a = q * (1.79 + .18*sin(pi*t) - .21*t)
        front = -.353 - .135*u + .026*cos(tau*u*4)
        back = .64 + .16*sin(pi*u) - .21*u**6 + .044*cos(tau*u*6)
        pad = .027 + .021*t*t*u + .009*(1-t)
    z = front + t*(back-front)
    pleat = sin(q*pi*(4 if bird else 6) + q*cos(4*t))**2
    p, group = drape(a, z, pad + .018*t*pleat + lift)
    return p, group, .70 + .34*pleat + .18*(1-t)


if kind != "wizard":
    patch(RED, lambda s, t: field(s*2-1, t), 72, 25)
    for low, high, material, height in [(0,.15,VELVET,.005), (.15,.18,GOLD,.008),
                                        (.78,.97,VELVET,.005), (.82,.85,GOLD,.008),
                                        (.96,1.,GOLD,.009)]:
        patch(material, lambda s, t: field(s*2-1, low+t*(high-low), height), 72, 3)
    for side in (-1,1):
        for q, width in [(.955,.045), (.55,.021), (.37,.012)]:
            patch(GOLD, lambda s,t: field(side*q+width*(s-(side+1)/2), t, .010), 2, 25)
        for i in range(3 if bird else 6):
            p, g, _ = field(side*(i+.5)/(3 if bird else 6), .898, .012)
            orb(g, SUN, p, (.010,.010,.013), 6)

# An armillary brooch with a dark centre, the same gilt eclipse worn by
# the Keeper. The stone in each setting takes the colour of the oath.
def orrery(group, p, radius, bank):
    start = len(vertices)
    r = radius
    orb(group, VELVET, (0,0,0), (r,.035,r), 24)
    hoop(group, GOLD, (0,.015,0), (r,r), .085*r, cant=pi/2)
    hoop(group, GOLD, (0,.031,0), (.72*r,.72*r), .045*r, cant=pi/2)
    hoop(group, SUN, (0,.036,0), (.53*r,.53*r), .033*r, cant=pi/2, end=1.56*pi)
    orb(group, BLACK, (0,.042,0), (.43*r,.029,.43*r), 16)
    orb(group, ICE, (0,.058,0), (.285*r,.028,.285*r), 16)
    for i in range(12):
        a = i*tau/12
        if i%3:
            orb(group, GOLD, (.84*r*sin(a), .027, .84*r*cos(a)), (.008,.009,.008), 6)
        else:
            loft(group, GOLD, [(s*r*sin(a),.027,s*r*cos(a),w*r,w*r)
                              for s,w in [(.67,.008),(.94,.092),(1.4,.009)]], sides=6)
    for i in range(start, len(vertices)):
        x,y,z = blender(vertices[i])
        v = (x*cos(bank)+y*sin(bank), y*cos(bank)-x*sin(bank),z)
        vertices[i] = blender(V(p)+V(v))


if kind == 'wizard':
    # In the wizard file +Z is forward. The swept-back velvet hood peaks
    # off-centre, above the left temple. Bridge its folds with a double band.
    hoop('head', VELVET, (0,1.787,.013), (.165,.222), .018, cant=pi/2)
    for y in (1.773, 1.800):
        hoop('head', GOLD, (0,y,.013), (.178,.233), .0065, cant=pi/2)
    for face, z in ((-1,-.219), (1,.249)):
        hoop('head', GOLD, (0,1.79,z), (.045,.058), .007, segments=20)
        orb('head', BLACK, (0,1.79,z), (.043,.055,.014), 14)
        orb('head', ICE, (0,1.79,z+face*.015), (.017,.039,.009), 12)
        loft('head', GOLD, [(0,1.824,z,.028,.013),(0,1.87,z-face*.017,.025,.011),
                            (0,1.938,z-face*.046,.001,.001)],3,8)
    # Forked tines echo the defeated Hart. Ruby thorns run up the
    # inside of the long beam, visible on both sides of the face.
    for s in (-1,1):
        def tine(nodes, mat=GOLD, sides=9):
            loft('head', mat, [(s*x, y, z, r) for x,y,z,r in nodes], 3, sides, .10)
        tine([(.148,1.774,.03,.028),(.207,1.866,-.02,.031),(.307,1.935,-.082,.023),
              (.361,2.048,-.133,.013),(.325,2.171,-.167,.001)])
        tine([(.205,1.856,-.02,.019),(.235,1.988,-.074,.016),(.196,2.092,-.14,.001)])
        tine([(.295,1.927,-.08,.018),(.414,1.982,-.107,.011),(.489,2.077,-.098,.001)])
        tine([(.212,1.879,-.016,.012),(.261,1.925,.032,.008),(.273,2.018,.072,.001)])
        tine([(.19,1.819,.034,.012),(.229,1.891,-.003,.012),(.308,1.952,-.057,.008),
              (.338,2.021,-.10,.001)], RED, 6)
        for z in (-.108,.137):
            orb('head', GOLD, (.157*s,1.787,z), (.023,.031,.021), 10)
            orb('head', ICE, (.175*s,1.787,z), (.012,.016,.011), 8)
        for x,y,z in ((.258,1.91,-.052), (.385,1.976,-.113), (.344,2.107,-.15)):
            orb('head', SUN, (s*x,y,z), (.009,.010,.009), 6)
        tine([(.401,1.988,-.107,.004),(.401,1.886,-.104,.003)], GOLD, 5)
        tine([(.401,1.893,-.104,.002),(.401,1.871,-.104,.013),(.401,1.831,-.104,.001)], ICE, 6)
elif bird:
    orrery('root', (0,.36,-.08), .194, 0)
else:
    hoop('head', VELVET, (0,1.884,-1.11), (.113,.107), .018, cant=pi/2)
    hoop('head', GOLD, (0,1.893,-1.11), (.122,.116), .006, cant=pi/2)
    hoop('head', GOLD, (0,1.881,-1.11), (.129,.123), .004, cant=pi/2)
    loft('head', GOLD, [(0,1.903,-1.221,.013,.012), (0,1.868,-1.236,.031,.017),
                         (0,1.813,-1.258,.002,.001)])
    orb('head', ICE, (0,1.869,-1.252), (.017,.020,.009))
    for side in (-1, 1):
        orrery('pelvis', (side*.33,1.48,.516), .135, side*1.03)
        # Tailward lengths are left free for the wind vertex shader.
        for close in (0,1):
            def ribbon(s, t):
                w = (s-.5)*(.135+.05*cos(pi*t))*(1-.87*t**5)
                z = .53 + t*(1.53-.34*close) - abs(w)*t
                p = (.311+.092*(1-(1-t)**9)+.146*t+.038*close+.032*sin(t*8)+w*.35,
                     1.477-.139*close-.36*t+.075*sin(t*6)-w*side, z)
                return (side*p[0],p[1],p[2]), 'pelvis', .95+.15*cos(9*s+3*t)
            patch(VELVET if close else RED, ribbon, 8, 32)
            for edge in (.04, .90):
                def trim(s, t):
                    (x,y,z), g, q = ribbon(edge+s*.06,t)
                    return (x+side*.003,y,z), g, q
                patch(GOLD, trim, 1, 32)
    orrery('spine.2', (0,1.563,-.065), .158, 0)

camera, target = {
    'bird': ((5,7.2,8.4), (0,1.05,0)),
    'horse': ((4,2.65,3.25), (0,.2,1.1)),
    'wizard': ((1.04,1.68,1.97), (0,0,1.625)),
}[kind]
finish(kind+'-mantle', 'The Keeper · '+kind, camera, target, reference=model)
