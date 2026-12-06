import { GILL_FLUTTER_BOUND } from '../world/choir-gill-pose.js';
import { mesh } from '../gl/gl.js';

export function surface(gl, form) {
  const attributes = [
    { loc: 0, size: 3, data: form.position }, { loc: 1, size: 3, data: form.normal },
    { loc: 2, size: 4, data: form.paint }, { loc: 3, size: 2, data: form.motion },
    { loc: 4, size: 3, data: form.breathDelta }, { loc: 5, size: 3, data: form.breathNormal },
  ];
  if (form.axial) attributes.push({loc:6,size:1,data:form.axial});
  return mesh(gl,attributes,form.index);
}

export function boundsOf(form) {
  const min = [Infinity,Infinity,Infinity], max = [-Infinity,-Infinity,-Infinity];
  for (let j=0; j<form.position.length; j+=3) {
    // The attachments can follow a swaying head through a half turn.
    const tag=2*j/3, flex=form.motion[tag+1];
    const slack = form.gill ? (form.motion[tag]===0 ? GILL_FLUTTER_BOUND*flex*flex : 0) : 18*flex;
    for (let axis=0; axis<3; axis++) {
      const rest = form.position[j+axis], top = rest+form.breathDelta[j+axis];
      min[axis] = Math.min(min[axis],rest-slack,top-slack);
      max[axis] = Math.max(max[axis],rest+slack,top+slack);
    }
  }
  return {min,max};
}

export function distanceToBounds({min,max}, x, y, z) {
  return Math.hypot(Math.max(0,x+min[0],-x-max[0]), Math.max(0,y+min[1],-y-max[1]),
                    Math.max(0,z+min[2],-z-max[2]));
}
