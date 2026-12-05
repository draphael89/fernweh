// A few older baskets have a visible exhalant current. Particles pass through
// the open mouth, slowly rise, then drift across the ridge with the water.
import { program } from '../gl/gl.js';
import { boxVisible } from '../core/math.js';
import { SUSPENSION_VS, SUSPENSION_FS } from '../shaders/garden-silt.js';

export class GardenSilt {
  constructor(gl) { this.gl = gl; }

  draw(frame, view, water, planes) {
    const roots = view?.glassGarden;
    if (!roots?.length || this.disabled) return;
    const [cx,cy,cz] = frame.uCamPos, { gl } = this;
    const echo = view.echo;
    const call = echo ? [...echo.origin, echo.age] : [0,0,0,-1];
    for (const root of roots) {
      if (root.scale < 1.16 || root.resident < .56) continue;
      const [px,py,pz] = root.outlet;
      const x = px-cx, y = py-cy, z = pz-cz, reach = 13*root.scale;
      if (Math.hypot(x,y,z) > 113+reach || !boxVisible(planes, x-5,y-2,z-7,x+reach,y+reach,z+8)) continue;
      if (!this.paint) {
        try {
          this.paint = program(gl, 'glass-sponge-current', SUSPENSION_VS, SUSPENSION_FS);
        } catch (error) {
          this.disabled = true;
          console.warn('Could not draw the glass sponge current:', error.message);
          return;
        }
      }
      this.paint.use(frame, { uMouth: [px,py,pz,root.scale], uPhase: root.phase, uCall: call,
        uResident: root.resident, uResponse: view.calm ? .35 : 1, uDist: water.dist });
      gl.bindVertexArray(gl.emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 48*6);
    }
  }
}
