// SPDX-License-Identifier: GPL-3.0-or-later
import { downloadMesh, pcbLighting, pcbMeshParts } from './oled-model.js';

// The cabinet uses hundredths of a millimetre, Y down, with the OLED
// glass at zero. The viewer picks and renders in 1/500 mm about the PCB
// mid-plane, halfway between the two solder masks at -1.22 and -2.82 mm.
const midPlane = -202;

export function astraGeometry(bytes) {
  const { packed, materials, elements, shadows, indices: count, opaqueIndices,
    indexSize, vertexSize, materialSize } = pcbMeshParts(bytes);
  const source = new DataView(bytes, packed.byteOffset, packed.length);
  const vertexCount = packed.length / vertexSize;
  const vertices = new Uint8Array(vertexCount * 10);
  const positions = new Int16Array(vertices.buffer);
  const parts = new Int8Array(vertexCount * 4);
  for (let i = 0; i < vertexCount; i++) {
    const v = i * vertexSize, m = i * materialSize;
    positions[5*i] = source.getInt16(v, true) * 5;
    positions[5*i+1] = -source.getInt16(v+2, true) * 5;
    positions[5*i+2] = (source.getInt16(v+4, true) - midPlane) * 5;
    vertices[10*i+6] = materials[m];
    vertices[10*i+7] = materials[m+1];
    vertices[10*i+8] = materials[m+2];
    vertices[10*i+9] = materials[m+4]; // polish
    parts[4*i] = source.getInt8(v+6);
    parts[4*i+1] = -source.getInt8(v+7);
    parts[4*i+2] = source.getInt8(v+8);
    parts[4*i+3] = materials[m+3] + 1; // zero selects the regular board shader
  }
  const indices = new Uint32Array(count);
  const data = new DataView(bytes, elements.byteOffset, elements.length);
  for (let i = 0; i < count; i++) {
    indices[i] = indexSize === 2 ? data.getUint16(i*2, true) : data.getUint32(i*4, true);
  }
  return { vertices, indices, parts, shadows, opaqueIndices };
}

// Share the versioned mesh without mounting an engine or reading its power.
// The two high-resolution face textures bake the same artwork and shadows.
export function loadAstra() {
  const source = document.querySelector('.pcb-model[data-mesh]');
  return downloadMesh(source.dataset).then(astraGeometry);
}

export const astraShading = `
${pcbLighting}
vec4 unpoweredCore() {
  float kind = floor(part.w + .5) - 1.;
  vec3 base = surface.rgb;
  if (kind == 1.) base = texture(front, uv).rgb;
  if (kind == 2.) base = texture(reverse, vec2(1. - uv.x, uv.y)).rgb;
  vec3 axes = vec3(1., -1., 1.);
  float cosine;
  vec3 lit = pcbFinish(base, normalize(part.xyz) * axes, world * axes,
    local * axes + vec3(0., 0., ${midPlane / 100}), eye, surface.a, kind == 3., vec3(0.), cosine);
  float alpha = 1.;
  if (kind >= 4. && kind <= 7.) {
    // Unlit, transparent encapsulant over the individual LED dies.
    if (cosine <= 0.) discard;
    alpha = .21 + .31 * (1. - cosine) * (1. - cosine);
  }
  return vec4(lit, alpha);
}`;
