"""Build a giant manta, face, countershading and two instanced meshes in metres.

    blender -b --factory-startup --python-exit-code 1 --python tools/blender/manta.py
    # Append -- --blend /path/Manta.blend for the editable sculpture and animated wing study.
"""
import argparse
import base64
import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

HERE = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(HERE))
from mesh_lod import simplifier

parser = argparse.ArgumentParser()
parser.add_argument("--out", type=Path, default=HERE.parents[1] / "assets" / "manta.js")
parser.add_argument("--blend", type=Path)
args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
PI, TAU = math.pi, math.tau

def mix(a, b, t):
    return np.array(a)*(1-t) + np.array(b)*t

def smooth(a, b, x):
    t = min(1., max(0., (x-a)/(b-a)))
    return t*t*(3-2*t)

def bell(t):
    return math.exp(-t*t)

def profile(table, x):
    i = min(len(table)-2, max(0, np.searchsorted(table[:, 0], x)-1))
    a, b = table[i], table[i+1]
    c, d = table[max(0,i-1)], table[min(len(table)-1,i+2)]
    t = (x-a[0])/(b[0]-a[0])
    p = mix(a[1:], b[1:], t*t*(3-2*t))
    p += (b[1:]-c[1:])*(b[0]-a[0])/(b[0]-c[0])*t*(1-t)**2
    p -= (d[1:]-a[1:])*(b[0]-a[0])/(d[0]-a[0])*t*t*(1-t)
    return np.clip(p,np.minimum(a[1:],b[1:]),np.maximum(a[1:],b[1:]))

# Span stations: leading edge, trailing edge, trunk depth and the outboard dihedral.
DISC=np.array([
    (0,1.54,-2.31,.59,0),(.43,1.59,-2.19,.57,.01),(.75,1.67,-1.98,.49,.04),
    (.97,1.69,-1.62,.46,.055),(1.22,1.55,-1.46,.40,.06),(1.60,1.40,-1.42,.30,.06),
    (2.00,1.19,-1.54,.222,.04),(2.68,.87,-1.77,.172,.035),(3.40,.38,-1.98,.128,.07),
    (4.07,-.17,-1.99,.085,.14),(4.64,-.73,-1.76,.049,.22),(4.98,-1.09,-1.54,.026,.27),
    (5.15,-1.34,-1.365,.006,.31)])
NAVY=np.array([.022,.047,.057])
SLATE=np.array([.101,.161,.173])
CHALK=np.array([.745,.788,.721])
BELLY=np.array([.77,.79,.70])
INK=np.array([.013,.026,.029])
LEAD=np.array([.144,.191,.194])
vertices=[]; paints=[]; faces=[]; distant_faces=[]
far=True

def vertex(p, rgb, rough=.39):
    vertices.append(np.asarray(p,float))
    paints.append([*np.clip(rgb,0,1),rough])
    return len(vertices)-1

def face(indices, outward):
    v=[vertices[i] for i in indices]
    if np.dot(np.cross(v[1]-v[0],v[-1]-v[0]),outward)<0: indices=indices[::-1]
    faces.append(indices); distant_faces.append(far)

def grid(rows, outward):
    for i in range(len(rows)-1):
        for j in range(len(rows[i])-1):
            q=(rows[i][j],rows[i+1][j],rows[i+1][j+1],rows[i][j+1])
            face(q,outward(i,j))

def body(x, t, top):
    w=abs(x); front,back,bulk,lift=profile(DISC,w)
    z=front+(back-front)*t
    mouth=smooth(1.06,.67,w)*(.66+.34*max(0.,1.-(w/1.06)**2))
    arch=max(0.,math.sin(PI*t))**.63*(1.26-.54*t)
    throat=mouth*(1-t)**4
    y=lift + ((1.07*bulk*arch+.17*throat) if top else (-.72*bulk*arch-.224*throat))
    if top:
        y+=.128*bell((w-.87)/.22)*bell((z-1.16)/.45)
        y+=.047*bell((w-.31)/.21)*bell((z-.22)/1.12)
    else:
        z+=.085*throat
        y-=.050*bell((w-.37)/.19)*bell((z-.2)/.79)
    return np.array([x,y,z])

def cut(x,z,top):
    front,back,*_=profile(DISC,abs(x))
    return body(x,np.clip((front-z)/(front-back),0.,1.),top)

def pigment(x,t,top):
    w=abs(x)
    if top:
        grain=(math.sin(w*8.7+t*4.)*math.sin(w*3.9-t*19.))*.035
        base=mix(NAVY,SLATE,.23+.32*t+.19*bell((w-1.15)/.73)+grain)
        # Pale shoulder bars curl aft beside the dark T. Their outer points dissolve into slate.
        center=.155+.27*smooth(2.87,.98,w) + .013*math.sin(2.7*w+x*.29)
        width=(.122+.028*math.sin(w*2.4))*smooth(.83,1.13,w)*smooth(3.67,1.74,w)
        mark=smooth(width+.035,width-.024,abs(t-center))*smooth(.83,1.05,w)
        base=mix(base,CHALK,mark*(.90-.13*smooth(2.,3.5,w)))
        tib=smooth(.80,.996,t)*smooth(.88,2.45,w)
        return mix(base,LEAD,.38*tib + .15*bell((t-.045)/.043)*smooth(1.22,2.,w))
    base=mix(BELLY,[.39,.48,.49],.70*smooth(2.32,5.0,w)+.12*bell((t-.8)/.25))
    base=mix(base,[.18,.26,.29],.48*smooth(1.2,4.13,w)*smooth(.71,.98,t))
    margin=.023+.087*smooth(2.1,4.9,w)
    base=mix(base,[.135,.19,.199],.74*smooth(margin+.027,margin-.014,t)*smooth(.85,2.5,w))
    mask=smooth(1.56,.86,w)*smooth(.21,.015,t)
    return mix(base,[.19,.237,.238],mask*.84)

spans=np.unique(np.round(np.r_[np.arange(0,5.14,.074),DISC[:,0]],6))
xs=np.r_[-spans[:0:-1],spans]
upper=[]; lower=[]
for top,rows in [(True,upper),(False,lower)]:
    for x in xs:
        w=abs(x); c=.155+.27*smooth(2.87,.98,w)+.013*math.sin(2.7*w+x*.29)
        edge=(.122+.028*math.sin(w*2.4))*smooth(.83,1.13,w)*smooth(3.67,1.74,w)
        knots=np.sort(np.r_[.5-.5*np.cos(np.linspace(0,PI,31)),np.clip([c-edge-.029,c-edge+.019,c+edge-.019,c+edge+.029],.001,.999)])
        rows.append([vertex(body(x,t,top),pigment(x,t,top),.39+.045*math.cos(t*6+w)) for t in knots])
    grid(rows,lambda i,j:(0,1 if top else -1,0))
for i in range(len(xs)-1):
    face((upper[i][-1],upper[i+1][-1],lower[i+1][-1],lower[i][-1]),(0,0,-1))

# The mouth is an open pocket rolled back into the leading edge, rather than a painted line.
# Outside the two corners the upper and lower disc meet in an ordinary slender wing edge.
mouth_rows=[]
for i,x in enumerate(xs):
    w=abs(x)
    if w>1.13: continue
    m=smooth(1.06,.67,w)
    lip=vertices[upper[i][0]]; chin=vertices[lower[i][0]]
    row=[upper[i][0]]
    for fraction,zset,col,rough in [
        (.07,.030,[.29,.34,.325],.32),(.14,-.035,[.20,.18,.18],.27),
        (.26,-.24,[.087,.060,.066],.34),(.46,-.49,[.029,.023,.032],.44),
        (.69,-.44,[.032,.032,.045],.43),(.80,-.20,[.112,.089,.093],.34),
        (.91,-.035,[.27,.247,.225],.31),(.97,.019,[.66,.65,.56],.32)]:
        q=mix(lip,chin,fraction);q[2]+=zset*m
        pleat=.82+.18*math.cos(x*46.)*m if .35<fraction<.8 else 1.
        row.append(vertex(q,mix(LEAD,np.array(col)*pleat,m),rough))
    row.append(lower[i][0]);mouth_rows.append(row)
grid(mouth_rows,lambda i,j:(0, -1 if j<4 else 1, .3))

# Each cephalic lobe is a curled membrane, with a broad opening toward the mouth.
for side in (-1,1):
    for inner in (False,True):
        rows=[]
        for u in np.linspace(0,1,30):
            row=[]
            center=.73+.25*math.sin(u*PI*.78)+.16*u
            z=1.13+1.48*u
            radius=.039+.228*(1.-u)**.70+.071*math.sin(PI*u)
            for a in np.linspace(0,1,29):
                theta=(-.42 + (1.10+.61*u)*a - .27*u)*PI
                rr=radius*(.81 if inner else 1.)
                x=side*(center+rr*math.cos(theta))
                y=.009+.22*u+.095*u**3+rr*math.sin(theta)
                tip=.27*(.5+.5*math.sin(theta))*u**2
                color=mix([.054,.091,.098], [.40,.45,.414], .19+.37*u+.28*smooth(-.3,.85,math.sin(theta)))
                if inner: color=mix([.094,.105,.105],[.46,.45,.38],.53*u+.18*math.sin(PI*a))
                edge=smooth(.16,.006,min(a,1-a))*.66+.22*smooth(.78,1.,u)
                row.append(vertex((x,y,z-tip),mix(color,[.69,.67,.57],edge),.31 if inner else .38))
            rows.append(row)
        def lobe_out(i,j):
            u=(i+.5)/29
            theta=(-.42+(1.10+.61*u)*(j+.5)/28-.27*u)*PI
            return np.array((side*math.cos(theta),math.sin(theta),-.10))*(-1 if inner else 1)
        grid(rows,lobe_out)
        if not inner: outside=rows
    for j in range(len(rows[-1])-1):
        face((outside[-1][j],outside[-1][j+1],rows[-1][j+1],rows[-1][j]),(0,0,1))
    for i in range(len(rows)-1):
        for j in (0,-1):
            face((outside[i][j],outside[i+1][j],rows[i+1][j],rows[i][j]),(-side,0,0))

def spindle(path):
    rows=[]
    for i,(z,y,rx,ry) in enumerate(path):
        row=[]
        for a in np.linspace(0,TAU,17):
            row.append(vertex((rx*math.cos(a),y+ry*math.sin(a),z),mix(INK,SLATE,.36+.23*math.sin(a))))
        rows.append(row)
    grid(rows,lambda i,j:(math.cos((j+.5)*TAU/16),math.sin((j+.5)*TAU/16),0))
spindle([(-1.78,-.014,.245,.164),(-2.16,-.047,.21,.129),(-2.52,-.055,.137,.094),
         (-2.93,-.059,.084,.07),(-3.49,-.052,.059,.048),(-4.27,-.028,.039,.032),
         (-4.92,-.002,.026,.023),(-5.45,.07,.009,.009)])
# The narrow dorsal sail and paired low pelvic fins interrupt the smooth line of the tail.
def foil(stations, dorsal, side=1):
    rows=[]
    for run,front,back,width in stations:
        row=[]
        for a in np.linspace(0,TAU,19):
            t=.5-.5*math.cos(a); z=front+(back-front)*t
            v=width*math.sin(a)*(1.33-.72*t)
            if dorsal: p=(v,run-.055,z)
            else: p=(side*run,-.085-.126*run+v,z)
            row.append(vertex(p,mix(NAVY,SLATE,.16+.43*t)))
        rows.append(row)
    grid(rows,lambda i,j:((math.sin((j+.5)*TAU/18),0,0) if dorsal else (0,math.sin((j+.5)*TAU/18),0)))
foil([(.025,-1.48,-2.45,.123),(.12,-1.63,-2.34,.087),(.25,-1.86,-2.32,.049),
      (.39,-2.08,-2.30,.031),(.53,-2.28,-2.32,.008)],True)
for side in (-1,1):
    foil([(.11,-1.62,-2.47,.10),(.28,-1.63,-2.61,.09),(.49,-1.76,-2.72,.067),
          (.65,-2.04,-2.81,.041),(.72,-2.49,-2.82,.018),(.72,-2.80,-2.82,.006)],False,side)

far=False
for side in (-1,1):
    # A low, oval cornea follows the brow surface. Its iris sits inside a fleshy orbital rim.
    rows=[]
    for r in [.001,.26,.49,.60,.72,.84,1.,1.18,1.45]:
        row=[]
        for a in np.linspace(0,TAU,35):
            x=side*(1.017+.096*r*math.cos(a))
            z=1.38+.055*r*math.sin(a)+.026*r*math.cos(a)
            q=cut(x,z,True)
            dx=(cut(x+.002,z,True)-cut(x-.002,z,True))/.004
            dz=(cut(x,z+.002,True)-cut(x,z-.002,True))/.004
            n=np.cross(dz,dx);n/=np.linalg.norm(n)
            q+=n*(.020*(1-min(r,1.)**2)+.012*bell((r-1.07)/.18)+.002)
            iris=.40+.12*math.cos(11*a)+.12*math.sin(21*a)
            c=INK if r<.49 else mix([.084,.078,.051],[.27,.214,.108],iris)
            if .84<=r<1.: c=[.032,.041,.040]
            if r>=1.: c=mix(INK,pigment(x,.09,True),smooth(.99,1.38,r))
            row.append(vertex(q,c,.115 if r<1 else .37))
        rows.append(row)
    grid(rows,lambda i,j:(side*.5,1.,.3))
    # Branchial openings curve under each shoulder. The outer lip overlaps its own dark recess.
    for slit in range(5):
        rows=[]
        for u in np.linspace(0,1,17):
            x=side*(.24+u*(.82-slit*.040)+slit*.006)
            z=.89-slit*.265-.19*u*u+.033*math.sin(PI*u)
            w=(.039+.016*(1-u))*math.sin(PI*u)**.69+.0014
            row=[]
            for off,drop,c in [(-1.3,.003,BELLY),(-.86,.022,[.54,.56,.51]),(-.51,.008,[.105,.135,.139]),
                               (.24,.006,[.035,.056,.063]),(.67,.025,[.32,.36,.352]),(1.26,.004,BELLY)]:
                q=cut(x,z+off*w,False);q[1]-=drop*math.sin(PI*u)**.65+.003
                row.append(vertex(q,c,.41))
            rows.append(row)
        grid(rows,lambda i,j:(0,-1,0))

# Individual ventral fingerprint, in small groups on the lower belly behind the branchial slits.
rng=np.random.default_rng(1973)
for side in [-1,1]:
    for i in range(27):
        x=side*rng.uniform(.12,1.38); z=rng.uniform(-1.70,-.38)
        if -1.10<z<-.74 and abs(x)<.45: continue
        radius=rng.uniform(.018,.077)*(1.2 if abs(x)<.9 else .80); shade=rng.uniform(.06,.23)
        center=cut(x,z,False);center[1]-=.004
        mid=vertex(center,[shade,shade*1.08,shade*1.05])
        rim=[]
        for a in np.arange(9)*TAU/9:
            q=cut(x+radius*math.cos(a),z+radius*1.27*math.sin(a),False);q[1]-=.0035
            rim.append(vertex(q,mix(BELLY,[shade,shade*1.08,shade*1.05],.75)))
        for j in range(9): face((mid,rim[j],rim[(j+1)%9]),(0,-1,0))

bpy.ops.object.select_all(action="SELECT"); bpy.ops.object.delete()
mesh=bpy.data.meshes.new("Giant manta")
v=np.asarray(vertices,np.float32); rgba=np.asarray(paints,np.float32)
mesh.from_pydata(np.column_stack([v[:,0],-v[:,2],v[:,1]]),[],faces);mesh.update()
mesh.polygons.foreach_set("use_smooth",np.ones(len(faces),bool))
color=mesh.color_attributes.new("Pigment","FLOAT_COLOR","POINT")
native=rgba.copy();native[:,3]=1; color.data.foreach_set("color",native.ravel())
mesh.attributes.new("Rough","FLOAT","POINT").data.foreach_set("value",rgba[:,3].copy())
obj=bpy.data.objects.new("Oceanic manta",mesh);bpy.context.collection.objects.link(obj)
mat=bpy.data.materials.new("Carbon mantle and ivory branchial field");mesh.materials.append(mat)
if bpy.app.version<(5,0,0):mat.use_nodes=True
nodes=mat.node_tree.nodes; bsdf=nodes.get("Principled BSDF")
col=nodes.new("ShaderNodeVertexColor"); col.layer_name="Pigment"
rr=nodes.new("ShaderNodeAttribute");rr.attribute_name="Rough"
mat.node_tree.links.new(col.outputs[0],bsdf.inputs["Base Color"]);mat.node_tree.links.new(rr.outputs["Fac"],bsdf.inputs["Roughness"])
bsdf.inputs["IOR"].default_value=1.39

# Preserve the curved shoulders, mouth corners and dark openings while reducing the paint and form together.
mesh.calc_loop_triangles();normals=np.array([i.normal for i in mesh.vertices],np.float32)
normals=np.ascontiguousarray(np.column_stack([normals[:,0],normals[:,2],-normals[:,1]]),np.float32)
tris=np.empty(len(mesh.loop_triangles)*3,np.uint32);mesh.loop_triangles.foreach_get("vertices",tris)
poly=np.empty(len(mesh.loop_triangles),np.int32);mesh.loop_triangles.foreach_get("polygon_index",poly)
base=tris.reshape(-1,3)[np.array(distant_faces)[poly]].ravel()
attrs=np.ascontiguousarray(np.column_stack([normals,rgba]),np.float32)
weights=np.array([.075,.075,.075,.22,.23,.18,.02],np.float32)
simplify=simplifier()
def encode(a): return base64.b64encode(a.tobytes()).decode("ascii")
lines=["// Generated by tools/blender/manta.py from the painted rest sculpture.","export const MANTA_LODS = ["]
for source,budget in [(tris,3300),(base,480)]:
    result=np.empty_like(source)
    n=simplify(result.ctypes.data,source.ctypes.data,len(source),v.ctypes.data,len(v),v.strides[0],
               attrs.ctypes.data,attrs.strides[0],weights.ctypes.data,len(weights),None,budget*3,1.,32 if source is base else 0,None)
    assert n<=budget*3 and n%3==0,(n,budget)
    # Welded lips and sub-pixel edges occasionally collapse under position quantization.
    # Exclude their zero-area faces before building the compact index/vertex tables.
    tri=result[:n].reshape(-1,3)
    q=np.rint(v[tri]*4096).astype(np.int64)
    tri=tri[np.any(np.cross(q[:,1]-q[:,0],q[:,2]-q[:,0]) != 0,axis=1)]
    n=tri.size
    pts,ids=np.unique(tri.ravel(),return_inverse=True)
    block=np.empty((len(pts),13),np.uint8)
    block[:,:6]=np.rint(v[pts]*4096).astype("<i2").view(np.uint8).reshape(-1,6)
    block[:,6:9]=np.rint(normals[pts]*127).astype(np.int8).view(np.uint8)
    block[:,9:]=np.rint(rgba[pts]*255).astype(np.uint8)
    lines+=["  {",f"    vertices: {len(pts)},",f"    data: '{encode(np.r_[block.ravel(),ids.astype('<u2').view(np.uint8)])}',","  },"]
    print(f"Manta LOD: {n//3} triangles, {len(pts)} vertices")
args.out.write_text("\n".join(lines+["];",""]),encoding="ascii")

if args.blend:
    scene=bpy.context.scene
    # A full stroke rolls first through the leading spar, then through the thinner trailing membrane.
    obj.shape_key_add(name="Rest")
    for key,label in [(0,"Leading spar"),(1,"Trailing membrane")]:
        shape=obj.shape_key_add(name=label)
        shape.slider_min=-1;shape.slider_max=1
        phase=(abs(v[:,0])*.34+np.clip((1.35-v[:,2])*.24,0,.90))
        amp=1.56*np.clip((abs(v[:,0])-.61)/4.54,0,1)**1.47
        for i,pt in enumerate(shape.data):pt.co.z+=float(amp[i]*(np.cos(phase[i]) if key==0 else -np.sin(phase[i])))
        for frame in range(1,98,3):
            a=(frame-1)/96*TAU
            shape.value=math.sin(a) if key==0 else math.cos(a)
            shape.keyframe_insert(data_path="value",frame=frame)
    scene.frame_start=1;scene.frame_end=96;scene.frame_set(18)
    def place(data,pos):
        o=bpy.data.objects.new(data.name,data);bpy.context.collection.objects.link(o);o.location=pos
        o.rotation_euler=(Vector((0,0,0))-o.location).to_track_quat("-Z","Y").to_euler();return o
    for name,pos,energy,size,rgb in [('Surface',(-4,-4,7),1200,6.,(.93,.97,1.)),('Sand',(1,-3,-5),700,5.,(1.,.89,.75)),('Edge',(2,5,3),620,3.,(.53,.77,1.))]:
        lamp=bpy.data.lights.new(name,'AREA');lamp.energy=energy;lamp.size=size;lamp.color=rgb;place(lamp,pos)
    camera=bpy.data.cameras.new('Manta portrait');camera.lens=40;scene.camera=place(camera,(4.2,-10.3,5.6))
    scene.world.color=(.25,.30,.32);scene.render.engine="CYCLES";scene.cycles.samples=32;scene.cycles.use_denoising=True
    scene.render.resolution_x=1400;scene.render.resolution_y=880;scene.render.resolution_percentage=100
    bpy.ops.object.select_all(action='DESELECT');obj.select_set(True);bpy.context.view_layer.objects.active=obj
    for area in bpy.context.screen.areas:
        if area.type=='VIEW_3D':
            space=area.spaces.active;space.region_3d.view_distance=13.;space.region_3d.view_rotation=Vector((4.2,-10.3,5.6)).to_track_quat("Z","Y")
            space.shading.color_type='VERTEX';space.overlay.show_overlays=False
    bpy.context.preferences.filepaths.save_version=0;bpy.ops.wm.save_as_mainfile(filepath=str(args.blend.resolve()),compress=True)
