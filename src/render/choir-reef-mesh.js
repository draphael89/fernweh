// Metres about the choir territory. Position is rest, breathNormal the absolute
// inhaled normal. motion.xy carries the moving eye station (−1 = fixed) and weight.
function decode(buffer, section) {
  const bytes = new DataView(buffer);
  const fail = () => { throw new Error('Malformed choir reef mesh'); };
  let offset = section ? 14 : 8;
  if (bytes.byteLength < offset || bytes.getUint32(0) !== (section ? 0x43524447 : 0x43485246) ||
      bytes.getUint32(4, true) !== 1) fail();
  // Far plates are packed about their own origin so they retain the same
  // millimetre precision as the original reef. All consumers use basin metres.
  const origin = section ? [8,10,12].map(i => bytes.getInt16(i,true)) : [0,0,0];
  function level(contact = false) {
    if (offset + 12 > bytes.byteLength) fail();
    const n = bytes.getUint32(offset, true), count = bytes.getUint32(offset + 4, true);
    const pieces = bytes.getUint32(offset + 8, true);
    offset += 12;
    const stride = (contact ? 14 : 24) + (section ? 2 : 0);
    if (!n || n > 65535 || !count || count % 3 || !pieces || pieces > count/3 ||
        offset + n*stride + count*2 + pieces*4 > bytes.byteLength) fail();
    const position = new Float32Array(n*3), breathDelta = new Float32Array(n*3);
    const motion = new Float32Array(n*2), index = new Uint32Array(count);
    const normal = contact ? null : new Float32Array(n*3);
    const breathNormal = contact ? null : new Float32Array(n*3);
    const paint = contact ? null : new Float32Array(n*4);
    const axial = section ? new Float32Array(n) : null;
    for (let i = 0; i < n; i++, offset += stride) {
      for (let a = 0; a < 3; a++) {
        position[i*3+a] = origin[a]+bytes.getInt16(offset+2*a,true)/128;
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
      if (axial) axial[i] = bytes.getUint16(offset+stride-2,true)/32;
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
    const result = {position,breathDelta,motion,index};
    if (axial) result.axial = axial;
    return Object.assign(result, contact ? {components} : {normal,breathNormal,paint});
  }
  const result = [level(),level()];
  result.contactData = level(true);
  if (offset !== bytes.byteLength) fail();
  return result;
}

export const decodeChoirReef = buffer => decode(buffer,false);
export const decodeChoirRidge = buffer => decode(buffer,true);

export function decodeChoirGill(buffer) {
  const forms = decodeChoirRidge(buffer);
  for (const data of [...forms,forms.contactData]) data.gill = true;
  return forms;
}

export async function loadChoirGill() {
  const url = new URL('../../assets/choir-gill.bin',import.meta.url);
  const response = await fetch(url);
  if (!response.ok) throw new Error('Cannot load the choir gill (HTTP '+response.status+')');
  return decodeChoirGill(await response.arrayBuffer());
}

export async function loadChoirRidge(index) {
  if (!Number.isInteger(index) || index < 0 || index > 2) throw new RangeError('Unknown choir ridge section');
  const url = new URL('../../assets/choir-ridge-'+index+'.bin',import.meta.url);
  const response = await fetch(url);
  if (!response.ok) throw new Error('Cannot load the choir ridge (HTTP '+response.status+')');
  return decodeChoirRidge(await response.arrayBuffer());
}

let request;
export function loadChoirReef() {
  request ??= fetch(new URL('../../assets/choir-reef.bin',import.meta.url)).then(async response => {
    if (!response.ok) throw new Error(`Cannot load the choir reef (HTTP ${response.status})`);
    return decodeChoirReef(await response.arrayBuffer());
  }).catch(error => { request=undefined; throw error; });
  return request;
}
