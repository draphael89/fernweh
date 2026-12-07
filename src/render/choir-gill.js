import {boxVisible,smoothstep} from '../core/math.js';
import {stageProgram} from '../gl/gl.js';
import {poseReefVertex} from '../world/choir-reef-pose.js';
import {boundsOf,distanceToBounds,surface} from './choir-surface.js';
import {GILL_VS,GILL_FS,LAMP_COUNT} from '../shaders/choir-gill.js';
import {GillCurrent} from './gill-current.js';
import {createLazyAsset} from './lazy-asset.js';

// In basin-local metres. The exact bounds replace this survey box on upload.
const MOUTH = {min:[-230,-400,129],max:[-94,-59,253]};
const NO_SOCKETS = [];
const AT_REST = [0,0,0,0];

// Obtain a strip of light sources from the real native filament. The light
// and the material share the same deformation, including the opened roof.
function ribbonVertices(form,path,hem) {
  const cells=Array.from({length:LAMP_COUNT},()=>[]);
  const start=path[0][2],span=path[path.length-1][2]-start;
  for(let i=0;i<form.axial.length;i++){
    // The Blender material distinguishes the roof cord and the descending
    // branchial hem by finish. Their short tributaries do not bridge the void.
    const paint=form.paint[4*i+3];
    if(paint<3 || (hem ? paint<3.78 : paint<3.62 || paint>3.71)) continue;
    const u=Math.max(0,Math.min(1,(form.position[3*i+2]-start)/span));
    cells[Math.round(u*(LAMP_COUNT-1))].push(i);
  }
  const lamps=cells.map(ids=>{
    if(!ids.length)return -1;
    const mean=[0,0,0];
    for(const i of ids)for(let k=0;k<3;k++)mean[k]+=form.position[3*i+k]/ids.length;
    let best=ids[0],cost=Infinity;
    for(const i of ids){
      const d=(form.position[3*i]-mean[0])**2+(form.position[3*i+1]-mean[1])**2+
              (form.position[3*i+2]-mean[2])**2;
      if(d<cost){cost=d;best=i;}
    }
    return best;
  });
  const any=lamps.find(i=>i>=0);
  if(any===undefined)return [];
  for(let i=0;i<lamps.length;i++){
    if(lamps[i]>=0)continue;
    lamps[i]=i>0?lamps[i-1]:any;
  }
  return lamps;
}

export class ChoirGill {
  constructor(gl,host) {
    this.gl=gl;
    this.host=host;
    this.bounds=MOUTH;
    this.lamps=new Float32Array(2*LAMP_COUNT*3);
    this.point=[0,0,0];
    this.asset=createLazyAsset({
      label:'the choir gill',
      retryDelay:12,
      stage:()=>{
        this.stage=stageProgram(gl,'choir-gill',GILL_VS,GILL_FS);
        this.stageDepth=stageProgram(gl,'choir-gill-depth',GILL_VS,'void main(){}');
      },
      load:()=>Promise.all([import('./choir-reef-mesh.js').then(m=>m.loadChoirGill()),import('../world/choir-gill.js')]),
      onReady:([forms,{GILL_PATH}])=>{
        this.paint=this.stage();
        this.depth=this.stageDepth();
        this.bounds=boundsOf(forms[0]);
        this.models=forms.map(f=>surface(gl,f));
        this.lampForm=forms[1];
        const roof=ribbonVertices(this.lampForm,GILL_PATH,false);
        const hem=ribbonVertices(this.lampForm,GILL_PATH,true);
        this.indices=[...roof,...hem];
        this.current=new GillCurrent(gl,GILL_PATH);
        this.contactData=forms.contactData;
      },
    });
  }

  get ready() { return this.asset.promise; }
  get loaded() { return this.asset.loaded; }

  prepare(time) {
    if(!this.host.far)return;
    this.asset.ensure(time);
  }

  update(frame,ridge,planes,calm) {
    this.shown=null;
    this.casts=false;
    if(!ridge)return;
    const [x,y,z]=ridge.center.map((p,i)=>p-frame.uCamPos[i]);
    this.distance=distanceToBounds(this.bounds,x,y,z);
    if(this.distance>292)return;
    this.prepare(frame.uTime);
    if(!this.loaded || !this.host.far)return;
    const presence=(1-smoothstep(220,273,this.distance))*smoothstep(250,285,-frame.uCamPos[1]);
    const {min,max}=this.bounds;
    if(presence<=0 || !boxVisible(planes,x+min[0],y+min[1],z+min[2],x+max[0],y+max[1],z+max[2]))return;
    const detailed=this.distance<Math.min(91,.116/frame.uPixelAngle)*(this.detailed?1.18:1);
    this.detailed=detailed;
    this.shown=this.models[detailed?0:1];
    const gill=ridge.gill;
    for(let j=0;j<this.indices.length;j++){
      poseReefVertex(this.lampForm,this.indices[j],ridge,NO_SOCKETS,this.point);
      this.lamps.set(this.point,j*3);
    }
    this.uniforms={uReefCenter:ridge.center,uWaveAge:ridge.waveAge??-1,uBreath:[ridge.breath,ridge.phase],
      uGillState:gill?[gill.clock,gill.flow,gill.reverse,1]:AT_REST,uTravel:gill?.travel??0,
      uLamps:this.lamps,uLampCount:this.indices.length,uPresence:presence,uMotion:calm ? .32 : 1};
    this.casts=this.distance<150;
  }

  draw(frame) {
    if(!this.shown)return;
    this.paint.use(frame,this.uniforms);
    this.shown.draw();
  }

  drawShadow(frame) {
    if(!this.casts)return;
    this.depth.use(frame,this.uniforms);
    this.shown.draw();
  }

  drawCurrent(frame,water) {
    if(this.shown && this.distance<130 && this.uniforms.uGillState[3])
      this.current.draw(frame,this.uniforms,water);
  }
}
