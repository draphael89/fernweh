"""Author the silver descent's original marine hatchetfish and both instanced meshes.

blender -b --factory-startup --python-exit-code 1 -P tools/blender/hatchetfish.py -- \
    --blend art/blender/hatchetfish.blend --portrait /path/hatchetfish.png

The giant hatchetfish specimen AMS I.27594-008 informed the deep, scuted breast,
superior mouth, tubular eyes and separated abdominal organs. The colour, plate
pattern and enlarged game scale are art direction.
https://australian.museum/learn/animals/fishes/giant-hatchetfish-argyropelecus-gigas/
https://fishesofaustralia.net.au/Home/species/3939
"""
import argparse
from functools import lru_cache
import math
from pathlib import Path
import struct
import sys

import bpy
import numpy as np
from mathutils import Vector

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.dont_write_bytecode = True
sys.path.insert(0, str(HERE))
from mesh_lod import simplifier

parser = argparse.ArgumentParser()
parser.add_argument("--out", type=Path, default=ROOT / "assets" / "hatchetfish.bin")
parser.add_argument("--blend", type=Path)
parser.add_argument("--portrait", type=Path)
args = parser.parse_args(sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else [])
TAU = math.tau
SCALE = .42
simplify = simplifier()

# Longitudinal section: caudal base to raised dentary, upper outline, keel, half-breadth.
SECTIONS = np.array([
    [-.445,.014,.011,.0018],[-.429,.021,.004,.0060],[-.414,.027,-.004,.011],[-.369,.034,-.009,.014],[-.307,.039,-.013,.018],
    [-.243,.050,-.020,.022],[-.183,.075,-.025,.027],[-.133,.107,-.041,.033],
    [-.104,.125,-.105,.041],[-.078,.145,-.185,.048],[-.040,.157,-.237,.054],
    [.015,.169,-.255,.060],[.078,.180,-.250,.066],[.140,.181,-.228,.073],
    [.205,.191,-.186,.077],[.274,.207,-.126,.073],[.334,.193,-.069,.056],
    [.367,.169,-.012,.045],[.389,.145,.065,.032],[.404,.129,.112,.009],
])
GRAPHITE = np.array([.036,.052,.070])
TIN = np.array([.55,.62,.65])
BRONZE = np.array([.31,.253,.168])
INK = np.array([.008,.015,.025])
MATS = ["Lamellar silver", "Tubular eyes", "Fin membranes", "Ventral photophores", "Skeletal rays"]

def mix(a,b,t):
    return np.asarray(a)*(1.-t)+np.asarray(b)*t

def smooth(a,b,x):
    t=min(1.,max(0.,(x-a)/(b-a)))
    return t*t*(3.-2.*t)

def bell(x):
    return math.exp(-x*x)

def unit(x):
    return x/max(1e-12,np.linalg.norm(x))

@lru_cache(maxsize=2048)
def section(z):
    j=max(0,min(len(SECTIONS)-2,np.searchsorted(SECTIONS[:,0],z)-1))
    a,b=SECTIONS[j:j+2]
    p,q=SECTIONS[max(j-1,0)],SECTIONS[min(j+2,len(SECTIONS)-1)]
    w=b[0]-a[0]; t=np.clip((z-a[0])/w,0,1)
    out=mix(a[1:],b[1:],t*t*(3-2*t))
    out+=(b[1:]-p[1:])*w/(b[0]-p[0])*t*(1-t)**2
    out-=(q[1:]-a[1:])*w/(q[0]-a[0])*t*t*(1-t)
    out=np.clip(out,np.minimum(a[1:],b[1:]),np.maximum(a[1:],b[1:]))
    # The overlapping bony keel scales form a finely saw-toothed lower edge.
    scutes=smooth(-.079,-.040,z)*smooth(.197,.139,z)
    out[1]-=.009*scutes*(.5+.5*math.cos((z+.054)*TAU/.035))**2
    return out

def shell_x(z,y):
    crown,keel,width=section(z)
    e=np.clip((2*y-crown-keel)/(crown-keel),-1.,1.)
    flank=max(0,1-e*e)**.36
    gill=.137+.046*e+.026*e*e
    plate=.010*bell((z-gill-.045)/.046)*bell((e-.18)/.81)
    crease=-.007*bell((z-gill)/.014)*bell((e-.12)/.72)
    ribs=.0015*math.sin(z*112.+e*3.7)*bell(z/.14)*bell((e+.13)/.66)
    line,closed=jaw(z)
    mouth=closed*(.0025*bell((y-line+.006)/.003)-.0038*bell((y-line)/.0034))
    scute=.005*bell((e+.86)/.11)*smooth(-.09,-.04,z)*smooth(.19,.15,z)
    scute*=.5+.5*math.cos((z+.054)*TAU/.035+(e+.86)*6)
    return flank*(width+plate+crease+ribs+mouth+scute)

def jaw(z):
    t=np.clip((z-.260)/.145,0.,1.)
    return .043+.087*t+.004*t*t, smooth(.255,.28,z)*smooth(.404,.39,z)

def skin(z,e,side):
    # A tarnished dorsum and blue-green guanine plates flank the dark photophore bed.
    dorsal=smooth(.31,.91,e)
    abdominal=smooth(-.27,-.80,e)*smooth(-.18,-.065,z)
    col=mix(TIN,[.16,.19,.234],.35+.19*math.sin(z*10.-e*3.8)**2)
    stripes=math.cos(z*93.+3.3*e+.48*math.sin(7.*e+.2*side))
    col=mix(col,[.22,.34,.375],(.5+.5*stripes)**3*.47*bell((z+.005)/.21))
    glint=(.5+.5*math.cos(z*80.-4*e))**5
    col=mix(col,[.76,.755,.66],.24*glint*bell((e-.05)/.8))
    col=mix(col,[.203,.231,.257],.30*bell((e-.38)/.18))
    col=mix(col,[.033,.045,.060],dorsal*.97)
    col=mix(col,[.025,.048,.065],abdominal*.93)
    head=smooth(.16,.35,z)
    col=mix(col,[.177,.160,.168],head*(.31+.23*bell((e-.21)/.35)))
    gill=.137+.046*e+.026*e**2
    notch=bell((z-gill)/.012)*bell((e-.14)/.73)
    col=mix(col,[.045,.083,.103],.75*notch)
    # The side of the narrow tail carries a dark, oblique band of muscle.
    col=mix(col,[.161,.221,.242],.61*smooth(-.08,-.31,z)*bell(e/.49))
    # Green-silver below the lateral line, smoky rose at the rear of the operculum.
    blush=.29*bell((z-.10)/.083)*bell((e-.13)/.50)
    col=mix(col,[.356,.285,.313],blush)
    scutes=bell((e+.89)/.093)*smooth(-.075,-.049,z)*smooth(.21,.14,z)
    ridges=(.5+.5*math.cos((z+.054)*TAU/.035+(e+.86)*6))**2
    col=mix(col,[.38,.47,.44],.72*ridges*scutes)
    if z>.254:
        line,closed=jaw(z)
        crown,keel,_=section(z); y=(crown+keel+e*(crown-keel))*.5
        col=mix(col,[.57,.52,.43],.48*closed*bell((y-line+.006)/.003))
        col=mix(col,INK,.96*closed*bell((y-line)/.0033))
    return col, .35+.51*(1-dorsal)*(1-abdominal)*(.75+.25*glint)

class Part:
    def __init__(self,name,material):
        self.name=name; self.material=material
        self.points=[]; self.colors=[]; self.response=[]; self.faces=[]
    def point(self,p,c,r):
        self.points.append(np.asarray(p,dtype=float))
        self.colors.append(np.clip(c,0.,1.)); self.response.append(r)
        return len(self.points)-1
    def face(self,ids,normal):
        pts=[self.points[i] for i in ids]
        rev=np.dot(np.cross(pts[1]-pts[0],pts[-1]-pts[0]),normal)<0
        self.faces.append(tuple(reversed(ids)) if rev else tuple(ids))
    def patch(self,rows,normal,closed=False):
        for j,(a,b) in enumerate(zip(rows,rows[1:])):
            for k in range(len(a) if closed else len(a)-1):
                h=(k+1)%len(a)
                self.face((a[k],a[h],b[h],b[k]),normal(j,k))
    def mesh(self):
        # Engine +Z forward translates to Blender -Y. Both coordinate systems are right handed.
        coords=[(x*SCALE,-z*SCALE,y*SCALE) for x,y,z in self.points]
        m=bpy.data.meshes.new(self.name);m.from_pydata(coords,[],self.faces);m.update()
        m.polygons.foreach_set("use_smooth",np.ones(len(m.polygons),dtype=bool))
        rgba=np.column_stack((self.colors,np.ones(len(coords)))).astype(np.float32)
        m.color_attributes.new("Pigment","FLOAT_COLOR","POINT").data.foreach_set("color",rgba.ravel())
        m.attributes.new("Response","FLOAT","POINT").data.foreach_set("value",np.array(self.response,np.float32))
        m.materials.append(materials[self.material])
        return m

def hull(detail):
    part=Part("Laterally compressed thorax and caudal muscle",0)
    if detail=="far":
        zs=[-.434,-.23,-.13,-.066,.026,.194,.318,.404]
    else:
        zs=np.unique(np.round(np.r_[SECTIONS[:,0],np.linspace(-.44,.4,70),np.arange(-.063,.19,.00875)],6))
    rows=[]
    for z in zs:
        crown,keel,width=section(z); row=[]
        if detail=="far":
            ring_angles=np.arange(4)*TAU/4
        else:
            line,_=jaw(z)
            lip=np.arcsin(np.clip((2*line-crown-keel)/(crown-keel),-.82,.82))
            half=np.sort(np.r_[np.linspace(-math.pi/2,math.pi/2,20),lip+np.array([-.055,-.031,-.015,0.,.018,.048])])
            ring_angles=np.r_[half,math.pi-half[-2:0:-1]]
        for a in ring_angles:
            e=math.sin(a); side=1 if math.cos(a)>=0 else -1
            y=(keel+crown+e*(crown-keel))*.5
            col,r=skin(z,e,side)
            if detail=="far" and abs(e)<.2: col=mix(col,[.65,.72,.73],.47)
            row.append(part.point((side*shell_x(z,y),y,z),col,r))
        rows.append(row)
    part.patch(rows,lambda j,k:(part.points[rows[j][k]][0],
               part.points[rows[j][k]][1]-(section(zs[j])[0]+section(zs[j])[1])*.5,0),True)
    part.face(rows[0],(0,0,-1));part.face(rows[-1],(0,0,1))
    return part

def cheeks(part,side,coords,width,color,gloss,detail):
    path=np.array(coords); steps=22 if detail=="studio" else 13
    knots=np.linspace(0,1,len(path)); ts=np.linspace(0,1,steps); rows=[]
    for i,t in enumerate(ts):
        y,z=[np.interp(t,knots,path[:,k]) for k in (0,1)]
        dy,dz=path[min(len(path)-1,int(t*(len(path)-1))+1)]-path[max(0,int(t*(len(path)-1)) - (i==steps-1))]
        unitline=unit(np.array([dz,-dy])); w=width*(.16+.84*math.sin(math.pi*t)**.55)
        row=[]
        for h,lip in ((-1.,0.),(-.40,.0020),(.28,.0027),(1.,0.)):
            yy,zz=np.array([y,z])+unitline*w*h
            p=(side*(shell_x(zz,yy)+.0011+lip),yy,zz)
            tint=mix(color,[.115,.156,.169],.61 if h<-.8 else .05)
            row.append(part.point(p,tint,gloss))
        rows.append(row)
    part.patch(rows,lambda *_:(side,0,0))

def facial_bones(detail):
    part=Part("Opercular rim, upward jaw and muscular arches",4)
    for s in (-1,1):
        cheeks(part,s,[(.13,.207),(.086,.185),(.028,.158),(-.046,.141),(-.112,.165),(-.131,.199)],.0048,[.39,.43,.412],.50,detail)
        cheeks(part,s,[(.033,.258),(-.007,.250),(-.078,.209),(-.118,.180)],.0034,[.312,.340,.330],.55,detail)
    return part

def eyes(detail):
    part=Part("Paired upward eyes with sclerotic cups and irides",1)
    slices=48 if detail=="studio" else (13 if detail=="near" else 5)
    rings=([1.48,1.31,1.15,1.04,.95,.87,.80,.73,.65,.58,.32]
           if detail=="studio" else [1.45,1.03,.89,.78,.65,.575])
    if detail=="far": rings=[.88]
    for s in (-1,1):
        rows=[]
        for r in rings:
            row=[]
            for a in np.arange(slices)*TAU/slices:
                z=.283+.050*r*math.cos(a)
                y=.141+.040*r*math.sin(a)+.003*r*math.cos(a)
                c,k,_=section(z)
                # Chart rings in the side plane so the rising optical axis has a
                # smooth lower lid even as the collar tucks beneath the cheek.
                y=min(y,c-.001)
                body=shell_x(z,y)
                dome=.090-.47*(y-.141)+.012*(1-min(r,1.)**2)
                collar=smooth(1.46,.88,r)
                xx=mix(body-.0035,dome,collar)+.002*bell((r-1.02)/.105)
                t=(2*y-c-k)/(c-k)
                base,_=skin(z,t,s)
                if r>1.10:
                    color=mix(base,[.043,.064,.076],smooth(1.48,1.10,r)*.84)
                elif r>=.96:
                    color=mix([.067,.087,.091],[.274,.292,.249],.35+.29*math.sin(a))
                elif r>=.85: color=[.020,.034,.040]
                elif r>.60:
                    lines=.5+.5*math.cos(19*a+2.3*math.sin(a*5.2))
                    color=mix([.096,.071,.044],[.46,.37,.153],.30+.54*lines)
                else: color=[.006,.013,.016]
                if detail=="far": color=INK
                row.append(part.point((s*xx,y,z),color,.94 if r<.85 else .54))
            rows.append(row)
        part.patch(rows,lambda *_:(s,.45,0),True)
        if detail=="far": part.face(rows[-1],(s,.45,0))
        else:
            center=part.point((s*.102,.141,.283),[.004,.010,.014],.95)
            for j in range(slices):
                part.face((rows[-1][j],rows[-1][(j+1)%slices],center),(s,.45,0))
    return part

def lights(detail):
    part=Part("Abdominal, anal and subcaudal photophore groups",3)
    sides={"studio":14,"near":8,"far":3}[detail]
    angles=np.arange(sides)*TAU/sides
    for s in (-1,1):
        abdominal=[(.227,-.81),(.203,-.80),(.179,-.80),(.156,-.79),(.133,-.79),
                   (.106,-.78),(.080,-.775),(.049,-.77),(.018,-.77),(-.011,-.77),(-.042,-.76)]
        posterior=[(-.119,-.51),(-.151,-.51),(-.186,-.47),(-.219,-.49),(-.286,-.43),(-.332,-.41)]
        if detail=="far": abdominal=[(.176,-.74),(.097,-.74),(.017,-.74)];posterior=[]
        for j,(z,e) in enumerate(abdominal+posterior):
            crown,keel,_=section(z);y=(keel+crown+e*(crown-keel))*.5
            radius=(.0105 if z>-.08 else .0063)*(.88+.12*math.sin(j*1.1))
            if detail=="far": radius=.017
            top,bottom=(.43,.66) if z>-.08 else (.33,.49)
            rings=[]
            band=[(1.20,.0006,[.019,.033,.043],.03),(.91,.0012,[.095,.169,.164],.12),
                  (.70,.0016,[.504,.70,.64],.76),(.04,.0028,[.82,.93,.76],.94)]
            if detail=="far": band=[(1,.0018,[.58,.79,.70],.80)]
            for r,lift,col,response in band:
                ring=[]
                for a in angles:
                    zz=z+math.cos(a)*r*radius*top
                    yy=y+math.sin(a)*r*radius*bottom
                    ring.append(part.point((s*(shell_x(zz,yy)+lift),yy,zz),col,response))
                rings.append(ring)
            part.patch(rings,lambda *_:(s,-.18,0),True)
            part.face(rings[-1],(s,-.18,0))
    return part

def fins(detail):
    membrane=Part("Caudal, dorsal, anal and pectoral membranes",2)
    rays=Part("Dorsal blade and articulated fin rays",4)
    # Root and outer edge curves are specified in transverse / height / length.
    fans=[
        ([(0,-.003,-.403),(0,.010,-.397),(0,.025,-.402)],
         [(0,-.089,-.586),(0,-.059,-.554),(0,.015,-.506),(0,.085,-.561),(0,.112,-.596)],12),
        ([(0,.069,-.175),(0,.117,-.104),(0,.149,-.036)],
         [(0,.064,-.207),(0,.131,-.194),(0,.181,-.161),(0,.225,-.116),(0,.235,-.094),(0,.201,-.078)],9),
        ([(0,-.026,-.178),(0,-.046,-.134),(0,-.136,-.097)],
         [(0,-.038,-.234),(0,-.065,-.243),(0,-.105,-.224),(0,-.151,-.194),(0,-.186,-.163),(0,-.185,-.145)],9),
    ]
    for s in (-1,1):
        fans.append(([(s*.061,-.039,.127),(s*.067,-.016,.145),(s*.069,.002,.155)],
                     [(s*.092,-.051,.070),(s*.120,-.080,.02),(s*.140,-.092,-.041),(s*.132,-.061,-.025),(s*.115,-.032,.033),(s*.095,-.013,.073)],8))
    def sample(path,t):
        return np.array([np.interp(t,np.linspace(0,1,len(path)),np.array(path)[:,k]) for k in range(3)])
    for num,(base,edge,nr) in enumerate(fans):
        if detail=="far" and num>2: continue
        columns=2*nr+1 if detail!="far" else (5 if num==0 else 3)
        rows=[]
        for distance in ([0,.36,.73,1.] if detail!="far" else [0,1]):
            row=[]
            for u in np.linspace(0,1,columns):
                a,b=sample(base,u),sample(edge,u)
                free=distance*(1-.028*math.sin(math.pi*u*nr)**2)
                q=mix(a,b,free)
                q[0]+=(.006 if num<3 else np.sign(q[0])*.014)*math.sin(math.pi*free)*math.sin(math.pi*u)
                col=mix([.185,.281,.301],[.387,.474,.461],.25+.44*free)
                row.append(membrane.point(q,col,.56-.36*free))
            rows.append(row)
        membrane.patch(rows,lambda *_:(1,0,0))
        if detail=="far": continue
        # Separate fine bony rays carry the web. Distal segments alternate in length.
        for r in range(nr+1):
            u=r/nr
            width=(.0019 if num==0 else .00125)*(1.16 if r in (0,nr) else .85)
            a,b=sample(base,u),sample(edge,u)
            outward=unit(np.cross(b-a,(1,0,0)))
            rows=[]
            for distance in (0,.44,.78,.96 if r%3 else 1.):
                q=mix(a,b,distance); q[0]+=(.006 if num<3 else np.sign(q[0])*.014)*math.sin(math.pi*distance)*math.sin(math.pi*u)
                w=width*(1-distance*.86); row=[]
                for d in (-1,1):
                    point=q+outward*w*d;point[0]+=.0007*(1 if num<3 else np.sign(q[0]))
                    row.append(rays.point(point,mix([.283,.367,.370],[.59,.62,.55],distance),.65))
                rows.append(row)
            rays.patch(rows,lambda *_:(1,0,0))
    if detail=="far":
        blade=[rays.point(p,[.26,.32,.33],.62) for p in [(0,.15,-.11),(0,.241,.005),(0,.168,.052)]]
        rays.face(blade,(1,0,0))
        return membrane,rays
    # Flattened, serried dorsal blade anterior to the soft-rayed fin.
    rows=[]
    for z,rise in [(-.102,.003),(-.082,.013),(-.055,.028),(-.024,.047),
                   (-.006,.061),(.010,.068),(.026,.045),(.043,.018),(.062,.002)]:
        crown=section(z)[0]
        row=[]
        for k in range(6):
            a=TAU*k/6
            v=(1+math.sin(a))*.5
            row.append(rays.point((.008*math.cos(a),crown-.018+v*(.018+rise),z-.018*v),
                                  mix([.104,.130,.148],[.35,.39,.35],.28+.55*v),.63))
        rows.append(row)
    rays.patch(rows,lambda j,k:(math.cos((k+.5)*TAU/6),math.sin((k+.5)*TAU/6),0),True)
    return membrane,rays

def create_materials():
    result=[]
    for i,name in enumerate(MATS):
        mat=bpy.data.materials.new(name)
        if bpy.app.version<(5,0,0): mat.use_nodes=True
        nodes=mat.node_tree.nodes; links=mat.node_tree.links
        shader=nodes.get("Principled BSDF")
        pigment=nodes.new("ShaderNodeVertexColor");pigment.layer_name="Pigment"
        response=nodes.new("ShaderNodeAttribute");response.attribute_name="Response"
        links.new(pigment.outputs["Color"],shader.inputs["Base Color"])
        shader.inputs["Roughness"].default_value=(.34,.20,.36,.28,.36)[i]
        shader.inputs["Metallic"].default_value=(.67,.13,.07,.12,.46)[i]
        shader.inputs["Coat Weight"].default_value=(.13,.48,.19,0.,.12)[i]
        if i==0:
            links.new(response.outputs["Fac"],shader.inputs["Metallic"])
            noise=nodes.new("ShaderNodeTexNoise");noise.inputs["Scale"].default_value=87.
            noise.inputs["Detail"].default_value=2.
            bump=nodes.new("ShaderNodeBump");bump.inputs["Strength"].default_value=.14
            bump.inputs["Distance"].default_value=.00028
            links.new(noise.outputs["Fac"],bump.inputs["Height"]);links.new(bump.outputs["Normal"],shader.inputs["Normal"])
        if i==1:
            gloss=nodes.new("ShaderNodeMapRange")
            gloss.inputs["To Min"].default_value=.60;gloss.inputs["To Max"].default_value=.15
            links.new(response.outputs["Fac"],gloss.inputs["Value"])
            links.new(gloss.outputs["Result"],shader.inputs["Roughness"])
        if i==2:
            links.new(response.outputs["Fac"],shader.inputs["Alpha"])
            shader.inputs["Transmission Weight"].default_value=.15
            shader.inputs["IOR"].default_value=1.39
        if i==3:
            links.new(pigment.outputs["Color"],shader.inputs["Emission Color"])
            links.new(response.outputs["Fac"],shader.inputs["Emission Strength"])
        result.append(mat)
    return result

def parts(detail):
    membrane,rays=fins(detail)
    forms=[(hull(detail),315),(membrane,112),(rays,118),(eyes(detail),300),(lights(detail),187)]
    if detail!="far": forms.append((facial_bones(detail),66))
    return forms

def packed(detail):
    vertices=[]; faces=[]; start=0
    for part,budget in parts(detail):
        mesh=part.mesh();mesh.calc_loop_triangles()
        position=np.array(part.points,np.float32)*SCALE
        # The runtime basis is (Blender X, Blender Z, -Blender Y).
        n=np.array([v.normal[:] for v in mesh.vertices],np.float32)[:,[0,2,1]].copy()
        n[:,2]*=-1
        source=np.array([t.vertices[:] for t in mesh.loop_triangles],np.uint32).ravel()
        rgb=np.array(part.colors,np.float32);response=np.array(part.response,np.float32)
        if detail=="near" and len(source)>3*budget:
            attrib=np.ascontiguousarray(np.column_stack((n,rgb,response)),np.float32)
            weights=np.array([.09,.09,.09,.28,.31,.22,.18],np.float32)
            result=np.empty_like(source)
            count=simplify(result.ctypes.data,source.ctypes.data,len(source),position.ctypes.data,
                           len(position),position.strides[0],attrib.ctypes.data,attrib.strides[0],
                           weights.ctypes.data,len(weights),None,budget*3,1.,0,None)
            source=result[:count]
        keep,remap=np.unique(source,return_inverse=True)
        if len(keep):
            block=np.empty((len(keep),13),np.uint8)
            block[:,:6]=np.rint(position[keep]*100000).astype("<i2").view(np.uint8).reshape(-1,6)
            block[:,6:9]=np.rint(n[keep]*127).astype(np.int8).view(np.uint8)
            block[:,9:12]=np.rint(rgb[keep]*255).astype(np.uint8)
            block[:,12]=part.material*32+np.rint(response[keep]*31).astype(np.uint8)
            vertices.append(block);faces.append((remap+start).astype("<u2"));start+=len(keep)
        bpy.data.meshes.remove(mesh)
    points=np.concatenate(vertices);indices=np.concatenate(faces)
    limit=1100 if detail=="near" else 100
    if len(indices)//3>limit: raise ValueError(f"{detail} mesh has {len(indices)//3} triangles (budget {limit})")
    print(f"{detail}: {len(points)} vertices, {len(indices)//3} triangles")
    return struct.pack("<II",len(points),len(indices))+points.tobytes()+indices.tobytes()

def studio():
    scene=bpy.context.scene
    sculpt=bpy.data.collections.new("Silver hatchetfish · original sculpt")
    scene.collection.children.link(sculpt)
    main=None
    for part,_ in parts("studio"):
        obj=bpy.data.objects.new(part.name,part.mesh());sculpt.objects.link(obj)
        if main is None: main=obj
    main["Source anatomy"]="Marine hatchetfishes (Argyropelecus); original game interpretation, 0.42 m."
    lights=bpy.data.collections.new("Specimen portrait");scene.collection.children.link(lights)
    def place(data,loc,aim):
        obj=bpy.data.objects.new(data.name,data);lights.objects.link(obj)
        obj.location=loc;obj.rotation_euler=(Vector(aim)-Vector(loc)).to_track_quat("-Z","Y").to_euler()
        return obj
    def panel(name,loc,size,height,watts,color,target=(0,0,0)):
        source=bpy.data.lights.new(name,"AREA");source.shape="ELLIPSE"
        source.size=size;source.size_y=height;source.energy=watts;source.color=color
        return place(source,loc,target)
    panel("Surface silk",(-.08,-.14,.54),.68,.16,3.1,(.70,.87,1.))
    panel("Silver bounce",(-.53,.31,.17),.45,.30,1.13,(.98,.88,.74))
    panel("Deep blue fill",(.26,.22,.02),.36,.31,3.4,(.36,.67,.97))
    panel("Keel reflection",(-.20,-.12,-.34),.42,.07,.61,(.33,.75,.68))
    panel("Eye catch",(-.26,-.31,.28),.048,.035,.17,(.97,.87,.69))
    d=bpy.data.cameras.new("Specimen · lateral three-quarter")
    d.type="ORTHO";d.ortho_scale=.498
    scene.camera=place(d,(-.77,-.265,.153),(0,.031,-.003))
    close=bpy.data.cameras.new("Orbital and opercular detail")
    close.type="ORTHO";close.ortho_scale=.252
    place(close,(-.65,-.32,.13),(0,-.07,-.004))
    world=scene.world
    if bpy.app.version<(5,0,0): world.use_nodes=True
    world.node_tree.nodes["Background"].inputs["Color"].default_value=(.054,.145,.204,1)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value=.35
    scene.render.engine="CYCLES";scene.cycles.samples=48;scene.cycles.use_denoising=True
    scene.render.resolution_x=1400;scene.render.resolution_y=810;scene.render.resolution_percentage=100
    scene.render.image_settings.file_format="PNG"
    bpy.context.view_layer.objects.active=main;main.select_set(True)
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type=="VIEW_3D":
                view=area.spaces.active
                view.shading.color_type="VERTEX";view.overlay.show_overlays=False
                view.region_3d.view_rotation=scene.camera.rotation_euler.to_quaternion()
                view.region_3d.view_distance=.58
    bpy.context.preferences.filepaths.save_version=0
    if args.blend:
        args.blend.parent.mkdir(parents=True,exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=str(args.blend.resolve()),compress=True)
    if args.portrait:
        scene.render.filepath=str(args.portrait.resolve());bpy.ops.render.render(write_still=True)

bpy.ops.object.select_all(action="SELECT");bpy.ops.object.delete()
materials=create_materials()
near,far=packed("near"),packed("far")
args.out.write_bytes(b"HATCH\x01\0\0"+near+far)
if args.blend or args.portrait: studio()
