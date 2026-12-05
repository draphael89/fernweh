"""Sculpt the Ribbed Vault from the actual game collision spines in sea-sites.js.

blender -b --factory-startup --python-exit-code 1 -P tools/blender/fossil_vault.py -- \
    --blend art/blender/fossil-vault.blend --portrait /path/Vault.png

Tabular accretion, weathered colonial calices, and their radial skeletal septa
inform the exposed surfaces. Their scale is deliberately exaggerated at the vault.
https://www.bgs.ac.uk/discovering-geology/fossils-and-geological-time/corals/
"""
import argparse
import json
import math
from pathlib import Path
import struct
import subprocess
import sys

import bpy
import bmesh
import numpy as np
from mathutils import Vector

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.dont_write_bytecode = True
sys.path.insert(0, str(HERE))
from mesh_lod import simplifier

parser = argparse.ArgumentParser()
parser.add_argument("--asset", type=Path, default=ROOT / "assets" / "fossil-vault.bin")
parser.add_argument("--blend", type=Path)
parser.add_argument("--portrait", type=Path)
parser.add_argument("--interior", type=Path)
options = parser.parse_args(sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else [])
TAU = math.tau
reduce_mesh = simplifier()

# Read the authority directly so a collision edit cannot silently leave a duplicate
# table of artistic landmarks behind. Node is already required by the game.
spines = json.loads(subprocess.check_output(
    ["node", "--input-type=module", "-e",
     "import {seaStoneSpines} from './src/world/sea-sites.js';console.log(JSON.stringify(seaStoneSpines.fossilReef))"],
    cwd=ROOT, text=True))

def smooth(lo, hi, x):
    a=np.clip((x-lo)/(hi-lo),0.,1.)
    return a*a*(3.-2.*a)

def mix(a,b,k):
    return np.asarray(a)+(np.asarray(b)-a)*np.asarray(k)[...,None]

def normalize(vec):
    return vec/np.maximum(np.linalg.norm(vec,axis=-1,keepdims=True),1e-9)

def angle_diff(a,b):
    return (a-b+math.pi)%TAU-math.pi

class Rib:
    def __init__(self,spine,index):
        self.points=np.asarray(spine)
        vectors=np.diff(self.points[:,:3],axis=0)
        self.distance=np.r_[0,np.cumsum(np.linalg.norm(vectors,axis=1))]
        self.length=self.distance[-1]
        rng=np.random.default_rng(7921+931*index)
        self.phase=rng.uniform(0,TAU,5)
        self.index=index
        # Some coralla fuse again above an erosion window; others split into
        # two uneven tines at the broken growing end of the colony.
        self.windows=[
            (self.length*rng.uniform(.25,.45),rng.uniform(2.2,4.6),rng.uniform(.32,.54),rng.uniform(-1.,1.),rng.uniform(-.35,.35)),
            (self.length*rng.uniform(.56,.81),rng.uniform(2.2,4.7),rng.uniform(.24,.49),rng.uniform(-1.3,1.5),rng.uniform(-.31,.27)),
            (self.length*rng.uniform(.92,1.),rng.uniform(3.8,6.5),rng.uniform(.17,.30),rng.uniform(-1.1,1.4),rng.uniform(-.25,.22)),
        ]
        # Broken bands of corallites follow the old living surface, instead of
        # covering every square metre with an identical honeycomb pattern.
        self.cups=[]
        for j,at in enumerate((.20,.40,.65,.84)):
            s=self.length*(at+rng.uniform(-.06,.05))
            radius=self.radius(s)
            # The e (across) axis generally points into/out of the canyon.
            side_angle=(0 if spine[0][0]<0 else math.pi)+rng.uniform(-.85,.85)
            if j==1 and index%3==1: side_angle+=math.pi
            scale=rng.uniform(.40,.72) if j<3 else rng.uniform(.23,.40)
            for k in range(7 if (j+index)%3 else 10):
                row=k//3
                ds=(k%3-1)*scale*1.58+(row%2)*scale*.65
                da=(row-1)*scale*1.48
                ss=s+ds+rng.uniform(-.11,.11)*scale
                angle=side_angle+da/radius+rng.uniform(-.13,.12)*scale/radius
                rr=scale*rng.uniform(.65,1.02)
                self.cups.append((ss,angle,rr,rng.uniform(0,TAU),rng.integers(8,12)))
        self.cuts=[(self.length*rng.uniform(.24,.37),rng.uniform(1.10,2.),rng.uniform(-1.2,1.3)),
                   (self.length*rng.uniform(.61,.78),rng.uniform(1.25,2.7),rng.uniform(1.9,4.0))]

    def radius(self,s):
        return np.interp(s,self.distance,self.points[:,3])

    def center(self,s):
        return np.stack([np.interp(s,self.distance,self.points[:,axis]) for axis in range(3)],axis=-1)

    def frame(self,s):
        # A modest fillet at each polyline joint smooths the renderable centreline.
        center=.50*self.center(s)+.25*(self.center(s-.48)+self.center(s+.48))
        tangent=normalize(self.center(s+.70)-self.center(s-.70))
        across=normalize(np.cross(tangent,[0.,0.,1.]))
        forward=np.cross(tangent,across)
        return center,across,forward,tangent

    def world(self,u,v,s):
        center,a,b,t=self.frame(np.clip(s,0,self.length))
        radius=self.radius(s)
        p=center+(u*radius)[...,None]*a+(v*radius)[...,None]*b
        p+=np.where(s<0,s,np.maximum(0,s-self.length))[...,None]*t
        return p

    def geology(self,a,s):
        p,q,b,c,d=self.phase
        # Twisting bundles of calcium-carbonate tubes share broad buttressed roots.
        axis=a+.34*np.sin(s*.14+p)+np.sin(s*.067+c)*.31
        fibre=(.126*np.cos(3*axis+b)+.052*np.cos(5*axis+p)+.031*np.cos(8*a+.15*s+d))
        seam=s*.59+1.3*np.sin(a*2+.061*s+p)+.52*np.cos(3*a-.15*s+d)+.56*np.sin(.19*s)
        strata=.5+.5*np.cos(seam*2.4+.4*np.sin(1.5*seam))
        weather=np.sin(.27*s+2*a+b)*np.cos(.41*s-3*a+p)
        grain=np.cos(s*4.4+3.8*np.sin(a+.09*s)+.38*np.sin(6*a+.3*s))
        radius=.813+fibre+.059*weather+.086*strata**5-.048*(1-strata)**3+.020*grain
        # Lost shoulders end in oblique fracture planes; they expose the pale material
        # beneath the tan cortex, avoiding a line of uninterrupted cylindrical ribs.
        fresh=np.zeros(np.broadcast_shapes(np.shape(a),np.shape(s)))
        for along,width,orientation in self.cuts:
            aspect=np.cos(a-orientation)
            inside=smooth(1.04,.73,np.abs(s-along+.75*np.sin(a-orientation))/width)
            facet=(.571+.055*(s-along)/width)/np.maximum(.001,aspect)
            chip=inside*smooth(.015,.12,radius-facet)
            radius=np.minimum(radius,radius+inside*(facet-radius))
            fresh=np.maximum(fresh,chip)
        return radius,strata,weather,fresh

    def holes(self,u,v,s):
        r=self.radius(s); p=self.phase[1]
        hole=np.full(np.broadcast_shapes(np.shape(u),np.shape(v),np.shape(s)),5.)
        for mid,half,width,angle,bias in self.windows:
            slant=angle+.16*np.sin(.26*(s-mid)+p)
            transverse=(v*np.cos(slant)+u*np.sin(slant)-bias-.12*np.sin((s-mid)*.58+p))*r
            ellipse=np.sqrt((transverse/width)**2+((s-mid)/half)**2)-1.
            hole=np.minimum(hole,ellipse*width/r)
        return hole

    def radial(self,a,s):
        radius,_,_,_=self.geology(a,s)
        # Recess the stone under each remaining skeletal cup before adding its septa.
        for sc,ac,size,phase,_ in self.cups:
            select=np.abs(s-sc)<size*1.22
            if not np.any(select): continue
            da=angle_diff(a[select],ac)*self.radius(sc)
            ds=s[select]-sc
            x=(ds*np.cos(phase)+da*np.sin(phase))/size
            y=(-ds*np.sin(phase)+da*np.cos(phase))/(size*.81)
            rr=np.sqrt(x*x+y*y)
            radius[select]-=(.43*size/self.radius(sc))*(1-smooth(.50,1.23,rr))
        return radius

    def surface(self):
        # Surface nets model the through-windows and fused spines as closed stone.
        # The mesh is authored in a curving volume about the collision polyline.
        n=33; levels=math.ceil(self.length/.245)+7
        ux=np.linspace(-1.21,1.21,n); sy=np.linspace(-.80,self.length+.62,levels)
        u,v,s=np.meshgrid(ux,ux,sy,indexing="ij")
        a=np.arctan2(v,u)
        field=np.hypot(u,v)-self.radial(a,s)
        void=-self.holes(u,v,s)
        fillet=np.maximum(.105-np.abs(field-void),0.)
        field=np.maximum(field,void)+fillet*fillet/(4*.105)
        # Caps follow a tilted, chipped fracture rather than a flat cylinder end.
        crown=self.length-.04+.42*u+.29*v+.12*np.sin(5*a+self.phase[0])
        field=np.maximum(field,(s-crown)/self.radius(s))
        field=np.maximum(field,(-.24-s)/self.radius(s))
        verts,faces=surface_nets(field)
        u=ux[0]+verts[:,0]*(ux[1]-ux[0]);v=ux[0]+verts[:,1]*(ux[1]-ux[0])
        s=sy[0]+verts[:,2]*(sy[1]-sy[0]);a=np.arctan2(v,u)
        xyz=self.world(u,v,s)
        radius,strata,weather,fresh=self.geology(a,s)
        hole=self.holes(u,v,s)
        throat=1-smooth(.015,.22,hole)
        wash=.46+.18*weather+.20*np.sin(1.7*a-.115*s+self.phase[2])+.11*np.sin(.23*s+a)
        paint=mix([.181,.100,.060],[.66,.516,.335],np.clip(wash,0.,1.))
        oxide=smooth(-.07,.53,weather+.29*np.cos(.11*s+2*a+self.phase[3]))
        paint=mix(paint,[.252,.132,.071],.58*oxide)
        paint=mix(paint,[.805,.704,.522],.80*strata**5)
        paint=mix(paint,[.109,.079,.064],.72*(1-strata)**5)
        cut_texture=.5+.5*np.cos(7.*a+s*.59)
        paint=mix(paint,mix([.503,.411,.311],[.759,.649,.473],cut_texture),.81*fresh)
        paint=mix(paint,[.104,.101,.084],.71*throat)
        exposure=np.clip(.88+.065*weather-.42*throat-.12*(1-strata)**5,.28,.96)
        fractured=(fresh>.63)|(s>self.length-.17+.42*u+.29*v)
        exposure=exposure+2*fractured
        return xyz,faces,paint,exposure

    def cups_mesh(self):
        groups=[]
        for sc,ac,size,phase,septa in self.cups:
            # Visible buried skeleton is sparse where a branch has broken through.
            base=self.geology(ac,sc)[0]
            if self.holes(base*np.cos(ac),base*np.sin(ac),sc)<.19: continue
            sectors=septa*2
            a=np.arange(sectors)*TAU/sectors
            ridge=(.5+.5*np.cos(a*septa))
            outline=1+.072*np.cos(5*a+phase)+.035*np.sin(3*a-phase)
            rows=[]; pigments=[]; exposures=[]
            # Raised lip, radiating septa, and a dark infilled central columella.
            for scale,bias,relief,col,ao in [
              (1.12,-.087,.012,[.379,.296,.204],.82),(1.00,.090,.030,[.713,.597,.416],.94),
              (.83,.075,.071,[.749,.644,.448],.91),(.60,-.21,.185,[.375,.337,.251],.68),
              (.32,-.32,.112,[.242,.238,.192],.54),(.17,-.32,.028,[.147,.159,.139],.48),
              (.057,-.20,.014,[.499,.468,.339],.67)]:
                d=size*outline*scale
                ds=d*(np.cos(a)*math.cos(phase)-.80*np.sin(a)*math.sin(phase))
                arc=d*(np.cos(a)*math.sin(phase)+.80*np.sin(a)*math.cos(phase))
                ss=sc+ds; angle=ac+arc/self.radius(sc)
                rr=self.geology(angle,ss)[0]+(bias+relief*ridge)*size/self.radius(ss)
                rows.append(self.world(rr*np.cos(angle),rr*np.sin(angle),ss))
                pigments.append(mix(col,[.744,.676,.505],ridge*(.36 if scale<.82 else .17)))
                exposures.append(1+np.clip(ao+ridge*.05,0,.97))
            verts=np.vstack(rows);faces=[]
            for i in range(len(rows)-1):
                for j in range(sectors):
                    q=(j+1)%sectors
                    faces.append((i*sectors+j,i*sectors+q,(i+1)*sectors+q,(i+1)*sectors+j))
            faces.append(tuple(range((len(rows)-1)*sectors,len(rows)*sectors)))
            # Order the chart by its world-space radius, including cups on the far bank.
            ref=self.world(np.array([np.cos(ac)]),np.array([np.sin(ac)]),np.array([sc]))[0]-self.center(sc)
            f=faces[0]
            if np.dot(np.cross(verts[f[1]]-verts[f[0]],verts[f[2]]-verts[f[0]]),ref)<0:
                faces=[f[::-1] for f in faces]
            groups.append((verts,faces,np.vstack(pigments),np.concatenate(exposures)))
        return groups

def surface_nets(field):
    """One averaged edge intersection per active voxel; quads surround sign changes."""
    corners=np.array([[x,y,z] for x in (0,1) for y in (0,1) for z in (0,1)])
    shape=np.asarray(field.shape)-1
    values=np.stack([field[x:x+shape[0],y:y+shape[1],z:z+shape[2]] for x,y,z in corners],axis=-1)
    active=(values.min(axis=3)<0)&(values.max(axis=3)>=0)
    cell=np.argwhere(active);samples=values[active]
    position=np.zeros((len(cell),3));count=np.zeros(len(cell))
    for i,start in enumerate(corners):
        for axis in range(3):
            j=i+(4,2,1)[axis]
            if start[axis]: continue
            a=samples[:,i];b=samples[:,j];hit=(a<0)!=(b<0)
            position[hit]+=start
            position[hit,axis]+=a[hit]/(a[hit]-b[hit])
            count[hit]+=1
    ids=np.full(shape,-1,np.int32);ids[tuple(cell.T)]=np.arange(len(cell))
    faces=[];inside=field<0
    for axis in range(3):
        before=np.take(inside,np.arange(shape[axis]),axis=axis)
        after=np.take(inside,np.arange(1,shape[axis]+1),axis=axis)
        loc=np.argwhere(before!=after)
        j,k=(axis+1)%3,(axis+2)%3
        valid=(loc[:,j]>0)&(loc[:,k]>0)&(loc[:,j]<shape[j])&(loc[:,k]<shape[k])
        loc=loc[valid]
        ej=np.eye(3,dtype=int)[j];ek=np.eye(3,dtype=int)[k]
        quad=np.stack([ids[tuple((loc-off).T)] for off in (ej+ek,ek,0,ej)],axis=1)
        flip=~inside[tuple(loc.T)];quad[flip]=quad[flip,::-1]
        faces.extend(quad.tolist())
    return cell+position/count[:,None],faces

def bounded(points,rib):
    # Limit even detached calcite lips to the local capsule the game tests. The
    # swimmer/lens clearance margin belongs to the simulator and stays untouched.
    best=np.full(len(points),np.inf);center=np.zeros_like(points);rad=np.zeros(len(points))
    for a,b in zip(rib.points,rib.points[1:]):
        axis=b[:3]-a[:3]
        t=np.clip(np.sum((points-a[:3])*axis,axis=1)/np.dot(axis,axis),0,1)
        c=a[:3]+t[:,None]*axis;r=a[3]+(b[3]-a[3])*t
        d=np.linalg.norm(points-c,axis=1)-r
        keep=d<best;best[keep]=d[keep];center[keep]=c[keep];rad[keep]=r[keep]
    clipped=best>.095
    points[clipped]=center[clipped]+normalize(points[clipped]-center[clipped])*(rad[clipped]+.095)[:,None]
    return points

def mesh_component(rib,name,groups,collection,material):
    xyz=[];faces=[];colors=[];visibility=[];start=0
    for vertices,polys,pigment,ao in groups:
        vertices=bounded(vertices,rib)
        xyz.append(vertices);colors.append(pigment);visibility.append(ao)
        faces.extend(tuple(i+start for i in poly) for poly in polys)
        start+=len(vertices)
    points=np.concatenate(xyz).astype(np.float32)
    mesh=bpy.data.meshes.new(name)
    native=points[:,[0,2,1]].copy();native[:,1]*=-1
    mesh.from_pydata(native.tolist(),[],faces);mesh.update()
    mesh.polygons.foreach_set("use_smooth",np.ones(len(faces),bool))
    rgb=np.concatenate(colors).astype(np.float32)
    ao=np.concatenate(visibility).astype(np.float32)
    mesh.color_attributes.new("Mineral colour","FLOAT_COLOR","POINT").data.foreach_set(
        "color",np.column_stack((rgb,np.ones(len(rgb),np.float32))).ravel())
    mesh.attributes.new("Surface","FLOAT","POINT").data.foreach_set("value",ao)
    mesh.materials.append(material)
    obj=bpy.data.objects.new(name,mesh);collection.objects.link(obj)
    mesh.calc_loop_triangles()
    normal=np.array([v.normal[:] for v in mesh.vertices],np.float32)[:,[0,2,1]].copy()
    normal[:,2]*=-1
    indices=np.array([tri.vertices[:] for tri in mesh.loop_triangles],np.uint32).ravel()
    return points,normal,rgb,ao,indices

def simplify_component(data,budget):
    pos,nor,col,ao,indices=data
    dest=np.empty_like(indices)
    # Material classes must not interpolate across a fractured facet edge.
    # Retain authored physical normals and the native stratigraphy in both LODs.
    attrib=np.ascontiguousarray(np.column_stack((nor,col,ao)),np.float32)
    weights=np.array([.075,.075,.075,.19,.20,.16,.105],np.float32)
    used=reduce_mesh(dest.ctypes.data,indices.ctypes.data,len(indices),pos.ctypes.data,len(pos),
                     pos.strides[0],attrib.ctypes.data,attrib.strides[0],weights.ctypes.data,
                     len(weights),None,budget*3,1.,0,None)
    retained=dest[:used].reshape(-1,3)
    # Duplicate only boundary vertices where the surviving face material differs.
    # Each triangle thus carries one material ID, including at the coarse LOD.
    face_material=np.median(np.floor(ao[retained]),axis=1).astype(np.int32)
    keys,remap=np.unique(retained*3+face_material[:,None],return_inverse=True)
    remap=remap.ravel()
    keep=keys//3
    block=np.empty((len(keep),13),np.uint8)
    block[:,:6]=np.rint(pos[keep]*512).astype("<i2").view(np.uint8).reshape(-1,6)
    block[:,6:9]=np.rint(nor[keep]*127).astype(np.int8).view(np.uint8)
    block[:,9:12]=np.rint(np.clip(col[keep],0,1)*255).astype(np.uint8)
    block[:,12]=64*(keys%3)+np.rint((ao[keep]%1)*64).astype(np.uint8)
    return block,remap.astype(np.int32)

def separate_saddles(mesh):
    """Separate sheets which meet diagonally in a surface-net cell.

    Both sheets follow the same isosurface. Give each its own edge and vertex
    fan in the editable Blender cage so a brush can work either sheet cleanly.
    """
    bm=bmesh.new()
    bm.from_mesh(mesh)
    pigment=bm.verts.layers.float_color["Mineral colour"]
    surface=bm.verts.layers.float["Surface"]
    additions={}
    contacts=set()
    for edge in list(bm.edges):
        if len(edge.link_faces)==2: continue
        loops=list(edge.link_loops)
        a,b=edge.verts
        contacts.update((a,b))
        outgoing=[l.face for l in loops if l.vert==a]
        incoming=[l.face for l in loops if l.vert==b]
        if len(outgoing)!=len(incoming): raise ValueError("Open edge in fossil isosurface")
        for first in outgoing:
            # At the saddle, continue onto the sheet with the nearest tangent plane.
            second=max(incoming,key=lambda f:f.normal.dot(first.normal));incoming.remove(second)
            middle=(a.co+b.co)*.5
            toward=(first.calc_center_median()+second.calc_center_median())*.5-middle
            midpoint=bm.verts.new(middle+toward.normalized()*min(.004,toward.length*.06))
            midpoint[pigment]=[(x+y)*.5 for x,y in zip(a[pigment],b[pigment])]
            midpoint[surface]=(a[surface]+b[surface])*.5
            for face in (first,second): additions.setdefault(face,{})[edge]=midpoint
    for face,insert in additions.items():
        vertices=[]
        for loop in face.loops:
            vertices.append(loop.vert)
            if loop.edge in insert: vertices.append(insert[loop.edge])
        bm.faces.remove(face);bm.faces.new(vertices).smooth=True
    for edge in list(bm.edges):
        if edge.is_wire: bm.edges.remove(edge)
    # Sheets whose shared edge was separated can still meet at just one point.
    # Each connected cycle of faces at that point owns exactly one editable vertex.
    contacts.update(v for v in bm.verts if not v.is_manifold)
    replacements={}
    for vertex in contacts:
        remaining=set(vertex.link_faces);first=True
        while remaining:
            start=remaining.pop();fan=[start];pending=[start]
            while pending:
                face=pending.pop()
                for edge in face.edges:
                    if vertex not in edge.verts: continue
                    for neighbour in edge.link_faces:
                        if neighbour in remaining:
                            remaining.remove(neighbour);fan.append(neighbour);pending.append(neighbour)
            if first:
                first=False
                continue
            copy=bm.verts.new(vertex.co)
            copy[pigment]=vertex[pigment];copy[surface]=vertex[surface]
            for face in fan: replacements.setdefault(face,{})[vertex]=copy
    for face,replace in replacements.items():
        vertices=[replace.get(v,v) for v in face.verts]
        bm.faces.remove(face);bm.faces.new(vertices).smooth=True
    for edge in list(bm.edges):
        if edge.is_wire: bm.edges.remove(edge)
    for v in list(bm.verts):
        if not v.link_faces: bm.verts.remove(v)
    if any(not e.is_manifold for e in bm.edges) or any(not v.is_manifold for v in bm.verts):
        raise ValueError("Unresolved fossil mesh saddle")
    bm.normal_update();bm.to_mesh(mesh);bm.free()

def material():
    mat=bpy.data.materials.new("Fossil carbonate · iron oxide and calcite")
    if bpy.app.version<(5,0,0): mat.use_nodes=True
    nodes=mat.node_tree.nodes;connect=mat.node_tree.links.new
    shader=nodes["Principled BSDF"];shader.inputs["Roughness"].default_value=.77
    pigment=nodes.new("ShaderNodeVertexColor");pigment.layer_name="Mineral colour"
    geometry=nodes.new("ShaderNodeNewGeometry")
    noise=nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value=4.3;noise.inputs["Detail"].default_value=3.2
    connect(geometry.outputs["Position"],noise.inputs["Vector"])
    # Iron staining and chalk grains are visible when the specimen is opened
    # outside the game. The portable game shader supplies the finer grain there.
    granular=nodes.new("ShaderNodeValToRGB")
    granular.color_ramp.elements[0].position=.24
    granular.color_ramp.elements[0].color=(.31,.253,.192,1)
    granular.color_ramp.elements[1].position=.75
    granular.color_ramp.elements[1].color=(1.,.96,.86,1)
    connect(noise.outputs["Fac"],granular.inputs[0])
    weathering=nodes.new("ShaderNodeMixRGB");weathering.blend_type="MULTIPLY"
    weathering.inputs[0].default_value=.68
    connect(pigment.outputs["Color"],weathering.inputs[1]);connect(granular.outputs[0],weathering.inputs[2])
    connect(weathering.outputs[0],shader.inputs["Base Color"])
    bump=nodes.new("ShaderNodeBump");bump.inputs["Distance"].default_value=.084
    bump.inputs["Strength"].default_value=.48
    connect(noise.outputs["Fac"],bump.inputs["Height"]);connect(bump.outputs["Normal"],shader.inputs["Normal"])
    return mat

def studio():
    scene=bpy.context.scene
    lights=bpy.data.collections.new("Specimen lighting and cameras");scene.collection.children.link(lights)
    # A removable shelf catches contact shadows at the same zero-height datum
    # as a level game foundation. Only the 14 colonial skeletons enter the binary.
    floor=bpy.data.meshes.new("Shelf datum")
    floor.from_pydata([(-180,-180,0),(180,-180,0),(180,180,0),(-180,180,0)],[],[(0,1,2,3)])
    stage=bpy.data.objects.new("Studio seabed · site floor",floor);lights.objects.link(stage)
    sand=bpy.data.materials.new("Studio sediment")
    if bpy.app.version<(5,0,0): sand.use_nodes=True
    bed=sand.node_tree.nodes["Principled BSDF"]
    bed.inputs["Base Color"].default_value=(.073,.101,.106,1)
    bed.inputs["Roughness"].default_value=.96
    floor.materials.append(sand)
    def place(data,p,at):
        obj=bpy.data.objects.new(data.name,data);lights.objects.link(obj)
        obj.location=p
        obj.rotation_euler=(Vector(at)-Vector(p)).to_track_quat("-Z","Y").to_euler()
        return obj
    def panel(name,p,at,width,height,watts,color):
        lamp=bpy.data.lights.new(name,"AREA");lamp.shape="RECTANGLE"
        lamp.size=width;lamp.size_y=height;lamp.energy=watts;lamp.color=color
        return place(lamp,p,at)
    panel("Surface opening",(-21.,-12.,57.),(0,0,18),41,18,37000,(1.,.85,.66))
    panel("Cold water scatter",(27.,13.,32.),(0,0,19),41,53,15500,(.43,.71,1.))
    panel("Reflected sand",(-12.,33.,4.),(-10,0,19),34,18,9600,(.69,.79,.75))
    panel("Inner raking light",(3.,-18.,20.),(-18,2,16),10,22,4750,(.96,.80,.62))
    def camera(name,p,at,lens):
        cam=bpy.data.cameras.new(name);cam.lens=lens;cam.clip_end=400
        return place(cam,p,at)
    chamber=camera("Along the nave",(.7,49.,10.),(0,-1.,20.),27)
    camera("The old colony · exterior",(-64.,68.,42.),(0,1,17),40)
    # A raking look down the first bank presents the cup depth together with its scale.
    detail=camera("Weathered corallites · inner wall",(8.413,11.425,30.672),
                  (13.778,4.981,31.140),41)
    scene.camera=chamber
    world=scene.world
    if bpy.app.version<(5,0,0): world.use_nodes=True
    bg=world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value=(.060,.155,.190,1);bg.inputs["Strength"].default_value=.46
    scene.render.engine="CYCLES";scene.cycles.samples=24;scene.cycles.use_denoising=True
    scene.render.resolution_x=1400;scene.render.resolution_y=820;scene.render.resolution_percentage=100
    scene.render.image_settings.file_format="PNG"
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type=="VIEW_3D":
                view=area.spaces.active;view.shading.color_type="VERTEX";view.overlay.show_overlays=False
                view.region_3d.view_location=(0,0,17);view.region_3d.view_distance=94
                view.region_3d.view_rotation=Vector((-64,68,34)).to_track_quat("Z","Y")
    bpy.context.preferences.filepaths.save_version=0
    if options.blend:
        options.blend.parent.mkdir(parents=True,exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=str(options.blend.resolve()),compress=True)
    for path,cam in [(options.interior,chamber),(options.portrait,detail)]:
        if path:
            scene.camera=cam;scene.render.filepath=str(path.resolve());bpy.ops.render.render(write_still=True)

def build():
    bpy.ops.object.select_all(action="SELECT");bpy.ops.object.delete()
    stone=material()
    site=bpy.data.collections.new("The Ribbed Vault · fourteen colonies");bpy.context.scene.collection.children.link(site)
    lods=[[],[]]
    for i,spine in enumerate(spines):
        rib=Rib(spine,i);surface=rib.surface()
        name=f"{'West' if i%2==0 else 'East'} bank {1+i//2:02d}"
        native=mesh_component(rib,name+" · colonial skeleton",[surface],site,stone)
        calices=mesh_component(rib,name+" · calices and radial septa",rib.cups_mesh(),site,stone)
        for components,shell,polyps in [(lods[0],2110,1140),(lods[1],319,42)]:
            components.extend([simplify_component(native,shell),simplify_component(calices,polyps)])
        if options.blend or options.portrait or options.interior:
            separate_saddles(bpy.data.objects[name+" · colonial skeleton"].data)
    payload=bytearray(b"RIBS"+struct.pack("<I",1))
    for parts in lods:
        points=[];triangles=[];start=0
        for block,indices in parts:
            points.append(block);triangles.append(indices+start);start+=len(block)
        assert start<=65535
        index=np.concatenate(triangles).astype("<u2")
        payload.extend(struct.pack("<II",start,len(index)))
        payload.extend(np.concatenate(points).tobytes());payload.extend(index.tobytes())
        print(f"Vault LOD: {start} vertices, {len(index)//3} triangles",flush=True)
    options.asset.write_bytes(payload)
    if options.blend or options.portrait or options.interior: studio()

if __name__=="__main__":
    build()
