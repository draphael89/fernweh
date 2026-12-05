import {stageProgram} from '../gl/gl.js';
import {GILL_CURRENT_VS,GILL_CURRENT_FS,LANE_STATIONS} from '../shaders/gill-current.js';

// Sample the same authored passage the swimmer experiences. Extend slightly
// past each lip so motes can enter and leave the chamber in the water.
function flowLane(path) {
  const head=path[0],last=path.length-1,tail=path[last];
  function extend(a,b,n){
    const v=a.map((x,i)=>x-b[i]),length=Math.hypot(...v);
    return a.map((x,i)=>x+n*v[i]/length);
  }
  const points=[extend(head,path[1],14),...path,extend(tail,path[last-1],9)];
  const arc=[0];
  for(let i=1;i<points.length;i++)arc.push(arc[i-1]+Math.hypot(...points[i].map((x,k)=>x-points[i-1][k])));
  const length=arc.at(-1),samples=new Float32Array(3*LANE_STATIONS);
  let j=0;
  for(let i=0;i<LANE_STATIONS;i++){
    const s=length*i/(LANE_STATIONS-1);
    while(j+2<points.length && arc[j+1]<s)j++;
    const t=(s-arc[j])/(arc[j+1]-arc[j]);
    for(let k=0;k<3;k++)samples[3*i+k]=points[j][k]+t*(points[j+1][k]-points[j][k]);
  }
  return {uLane:samples,uLaneLength:length};
}

export class GillCurrent {
  constructor(gl,path) {
    this.gl=gl;
    this.lane=flowLane(path);
    this.stage=stageProgram(gl,'choir-gill-current',GILL_CURRENT_VS,GILL_CURRENT_FS);
  }
  draw(frame,state,water) {
    const gl=this.gl;
    this.paint??=this.stage();
    this.paint.use(frame,this.lane,state,{uDist:water.dist});
    gl.bindVertexArray(gl.emptyVao);
    gl.drawArrays(gl.TRIANGLES,0,6*(state.uMotion<.5?144:384));
  }
}
