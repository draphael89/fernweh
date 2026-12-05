// Metres about the choir territory. Position is rest, breathNormal the absolute
// inhaled normal. motion.xy carries the moving eye station (−1 = fixed) and weight.
export function decodeChoirReef(buffer) {
  const bytes = new DataView(buffer);
  const fail = () => { throw new Error('Malformed choir reef mesh'); };
  if (bytes.byteLength < 8 || bytes.getUint32(0) !== 0x43485246 || bytes.getUint32(4, true) !== 1) fail();
  let offset = 8;
  function level(contact = false) {
    if (offset + 12 > bytes.byteLength) fail();
    const n = bytes.getUint32(offset, true), count = bytes.getUint32(offset + 4, true);
    const pieces = bytes.getUint32(offset + 8, true);
    offset += 12;
    const stride = contact ? 14 : 24;
    if (!n || n > 65535 || !count || count % 3 || !pieces || pieces > count/3 ||
        offset + n*stride + count*2 + pieces*4 > bytes.byteLength) fail();
    const position = new Float32Array(n*3), breathDelta = new Float32Array(n*3);
    const motion = new Float32Array(n*2), index = new Uint32Array(count);
    const normal = contact ? null : new Float32Array(n*3);
    const breathNormal = contact ? null : new Float32Array(n*3);
    const paint = contact ? null : new Float32Array(n*4);
    for (let i = 0; i < n; i++, offset += stride) {
      for (let a = 0; a < 3; a++) {
        position[i*3+a] = bytes.getInt16(offset+2*a,true)/128;
        breathDelta[i*3+a] = bytes.getInt16(offset+6+2*a,true)/512;
        if (!contact) {
          normal[i*3+a] = bytes.getInt8(offset+14+a)/127;
          breathNormal[i*3+a] = bytes.getInt8(offset+17+a)/127;
          paint[i*4+a] = bytes.getUint8(offset+20+a)/255;
        }
      }
      motion[i*2] = bytes.getInt8(offset+12);
      motion[i*2+1] = bytes.getUint8(offset+13)/255;
      if (motion[i*2] < -1 || motion[i*2] > 2 || (motion[i*2] < 0 && motion[i*2+1])) fail();
      if (!contact) paint[i*4+3] = bytes.getUint8(offset+23)/64;
    }
    for (let i = 0; i < count; i++,offset+=2) {
      index[i] = bytes.getUint16(offset,true);
      if (index[i] >= n) fail();
    }
    const components = [];
    let first = 0;
    for (let i = 0; i < pieces; i++,offset+=4) {
      const len = bytes.getUint32(offset,true);
      if (!len || len%3 || first+len>count) fail();
      components.push({first,count:len});
      first += len;
    }
    if (first !== count) fail();
    return contact ? {position,breathDelta,motion,index,components} :
      {position,breathDelta,motion,index,normal,breathNormal,paint};
  }
  const result = [level(),level()];
  result.contactData = level(true);
  if (offset !== bytes.byteLength) fail();
  return result;
}

let request;
export function loadChoirReef() {
  request ??= fetch(new URL('../../assets/choir-reef.bin',import.meta.url)).then(async response => {
    if (!response.ok) throw new Error(`Cannot load the choir reef (HTTP ${response.status})`);
    return decodeChoirReef(await response.arrayBuffer());
  }).catch(error => { request=undefined; throw error; });
  return request;
}
