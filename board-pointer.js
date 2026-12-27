import { boardHit } from './board-navigator.js';

// The tips share the same local X/Y. A component under the mouse raises
// the near tip, and the other is reflected across the PCB mid-plane.
export function pointerFrame(mesh, pose, eye, k, dx, dy) {
  const hit = boardHit(mesh, pose, eye, k, dx, dy, null);
  const axis = pose.slice(6);
  if (hit) {
    const center = [0, 1, 2].map(i => hit[0]*pose[i] + hit[1]*pose[i+3]);
    return { center, axis, gap: Math.abs(hit[2]) };
  }
  // At a hole or beyond the outline, keep the pointer on its viewing ray
  // even when that ray is parallel to the board.
  const x = 2*dx/k, y = -2*dy/k;
  const dot = x*axis[0] + y*axis[1];
  const z = -dot / (axis[2] - dot/eye);
  const depth = Math.abs(z) < .24*eye ? z : 0;
  return { center: [x * (1-depth/eye), y * (1-depth/eye), depth], axis, gap: 0 };
}

// Two instances of the same closed cone. Their cap normals face away
// from the PCB and the second winding is reversed along with its axis.
const vertex = `#version 300 es
uniform vec3 center, axis;
uniform vec2 projection, offset;
uniform float eye, gap, extent;
out vec2 disc;
out float height;
flat out int cap;
void main() {
  float side = gl_InstanceID == 0 ? 1. : -1.;
  cap = (gl_VertexID / 3) % 2;
  int corner = gl_VertexID % 3;
  int segment = gl_VertexID / 6;
  float index = float(segment + (cap == 1 ? corner - 1 : 2 - corner));
  float angle = 6.28318530718 * index / 48.;
  disc = corner == 0 ? vec2(0.) : vec2(cos(angle), side*sin(angle));
  height = (corner == 0 && cap == 0) ? 0. : 1.;
  vec3 tangent = normalize(cross(abs(axis.x) < .9 ? vec3(1,0,0) : vec3(0,1,0), axis));
  vec3 radial = tangent * disc.x + cross(axis, tangent) * disc.y;
  vec3 p = center + axis * (side * (gap + height*extent)) + radial * (extent * .125);
  float depth = eye - p.z;
  gl_Position = vec4(p.xy * projection * eye + offset * depth, max(-depth*.999, -p.z * 1.5), depth);
}`;

const fragment = `#version 300 es
precision highp float;
in vec2 disc;
in float height;
flat in int cap;
out vec4 color;
void main() {
  vec3 amber = vec3(.91, .52, .045);
  vec3 tip = vec3(1., .88, .015);
  vec3 body = mix(tip, amber, smoothstep(.02, 1., height));
  if (cap == 1) {
    float sheen = 1. - smoothstep(.03, .99, length(disc));
    body = mix(amber, vec3(.96, .60, .61), sheen * .89);
  }
  color = vec4(body, .91);
}`;

export function boardPointer(gl, compile) {
  const { program, uniforms: u } = compile(gl, vertex, fragment,
    ['center', 'axis', 'gap', 'extent', 'projection', 'offset', 'eye']);
  return (pointer, mesh, pose, eye, k, box, x, y) => {
    const { width: w, height: h } = box;
    const dx = pointer.x - box.left - w/2 - x;
    const dy = pointer.y - box.top - h/2 - y;
    const { center, axis, gap } = pointerFrame(mesh, pose, eye, k, dx, dy);
    const pixels = Math.min(94, Math.min(w, h) * .202);
    gl.useProgram(program);
    gl.uniform3fv(u.center, center);
    gl.uniform3fv(u.axis, axis);
    gl.uniform1f(u.gap, gap);
    gl.uniform1f(u.extent, 2 * pixels * (1 - center[2]/eye) / k);
    gl.uniform2f(u.projection, k / w, k / h);
    gl.uniform2f(u.offset, 2 * x / w, -2 * y / h);
    gl.uniform1f(u.eye, eye);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.enable(gl.CULL_FACE);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 48 * 6, 2);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
  };
}
