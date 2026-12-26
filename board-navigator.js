// Pick once per press. Test the same triangles that WebGL displays, including
// holes and component tops. Work in packed units (500 per mm) without making
// per-triangle allocations or reading back the GPU depth buffer.
export function boardHit(mesh, pose, eye, k, dx, dy) {
  if (!mesh) return [0, 0, 0];
  const { indices, vertices } = mesh;
  const p = new Int16Array(vertices.buffer, vertices.byteOffset, vertices.byteLength / 2);
  // Invert the orthonormal pose by transposing it. A point at t=1 is on
  // the camera's focus plane, with the origin at the eye.
  const x = dx * 1000 / k, y = -dy * 1000 / k;
  const ox = pose[2] * eye * 500, oy = pose[5] * eye * 500, oz = pose[8] * eye * 500;
  const rx = pose[0]*x + pose[1]*y - ox;
  const ry = pose[3]*x + pose[4]*y - oy;
  const rz = pose[6]*x + pose[7]*y - oz;
  let closest = Infinity;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i]*5, b = indices[i+1]*5, c = indices[i+2]*5;
    const ux = p[b]-p[a], uy = p[b+1]-p[a+1], uz = p[b+2]-p[a+2];
    const vx = p[c]-p[a], vy = p[c+1]-p[a+1], vz = p[c+2]-p[a+2];
    // Two-sided Moller-Trumbore intersection. Skip degenerate triangles.
    const hx = ry*vz - rz*vy, hy = rz*vx - rx*vz, hz = rx*vy - ry*vx;
    const det = ux*hx + uy*hy + uz*hz;
    if (Math.abs(det) < 1e-7) continue;
    const sx = ox-p[a], sy = oy-p[a+1], sz = oz-p[a+2];
    const u = (sx*hx + sy*hy + sz*hz) / det;
    if (u < 0 || u > 1) continue;
    const qx = sy*uz - sz*uy, qy = sz*ux - sx*uz, qz = sx*uy - sy*ux;
    const v = (rx*qx + ry*qy + rz*qz) / det;
    if (v < 0 || u + v > 1) continue;
    const t = (vx*qx + vy*qy + vz*qz) / det;
    if (t > 0 && t < closest) closest = t;
  }
  if (!Number.isFinite(closest)) return [0, 0, 0];
  return [(ox + closest*rx) / 500, (oy + closest*ry) / 500, (oz + closest*rz) / 500];
}

function worldPoint(pose, [u, v, z]) {
  return [0, 1, 2].map(i => pose[i] * u + pose[i + 3] * v + pose[i + 6] * z);
}

// Project the pivot at each pose, always relative to the press, never to the
// previous frame. A reversed drag therefore restores the camera exactly.
export function pinPivot(hit, base, eye, k, x, y) {
  const project = pose => {
    const [a, b, z] = worldPoint(pose, hit);
    const scale = k * .5 * eye / (eye - z);
    return { x: a * scale, y: -b * scale };
  };
  const from = project(base);
  return pose => {
    const to = project(pose);
    return { x: x + (from.x - to.x), y: y + (from.y - to.y) };
  };
}

const vertex = `#version 300 es
uniform vec3 pivot;
uniform vec2 projection, offset;
uniform float eye, radius;
out vec2 ray;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  // A conservative screen rectangle contains both intersections of each ray.
  ray = (pivot.xy + corner * radius * 1.35) * eye / (eye - pivot.z);
  gl_Position = vec4(ray * projection + offset, 0., 1.);
}`;

const fragment = `#version 300 es
precision highp float;
in vec2 ray;
uniform vec3 pivot;
uniform vec2 motion;
uniform float eye, radius, side;
out vec4 color;

float arrow(vec2 p) {
  float stem = max(abs(p.x - .362) - .211, abs(p.y) - .037);
  float head = max(.524 - p.x, abs(p.y) * .91 + (p.x - .84) * .52);
  return min(stem, head);
}

void main() {
  vec3 dir = normalize(vec3(ray, -eye));
  vec3 toCenter = pivot - vec3(0.,0.,eye);
  float along = dot(dir, toCenter);
  vec3 radial = along * dir - toCenter;
  float chord = 1. - dot(radial,radial) / (radius * radius);
  if (chord <= 0.) discard;
  float facing = sqrt(chord);
  vec3 n = radial / radius - side * facing * dir;
  vec3 hit = pivot + n * radius;
  // Match the PCB vertex shader's clip-space depth. Back glass is hidden by
  // the board and tall packages may break the outline of the front glass.
  gl_FragDepth = .5 - .75 * hit.z / (eye - hit.z);
  vec2 p = radial.xy / radius;
  float r = length(p);
  float aa = max(.003, fwidth(r) * .72);
  float edge = pow(1. - facing, 2.);
  float coverage = smoothstep(0., aa * 3., chord);
  float glow = pow(max(0., dot(n, normalize(vec3(-.42,.62,.78)))), 17.);
  vec3 orange = mix(vec3(.98,.32,.025), vec3(1.,.67,.115), .38 + .34*n.y + .26*edge);
  orange += glow * vec3(.21,.26,.24);
  float alpha = .27 + .38*edge + .15*glow;
  if (side < 0.) {
    color = vec4(orange, (.12 + edge * .13) * coverage);
    return;
  }

  // Four curved orbit marks surround the directional arrows on the glass.
  vec2 q = abs(p);
  float sweep = max(abs(r - .891) - .012, .212 - min(q.x,q.y));
  vec2 a = q.x > q.y ? p.xy : p.yx;
  float direction = q.x > q.y ? motion.x : motion.y;
  float glyph = min(arrow(abs(a)), abs(r - .076) - .018);
  float line = min(glyph, sweep);
  float outline = 1. - smoothstep(.019 - aa, .019 + aa, line);
  float ink = 1. - smoothstep(-aa, aa, line);
  float lit = smoothstep(0., .85, sign(a.x) * direction);
  vec3 mark = mix(vec3(1.,.75,.31), vec3(1.,1.,.89), .22 + .78*lit);
  orange = mix(orange, vec3(.63,.24,.018), outline * .84);
  orange = mix(orange, mark, ink);
  alpha = mix(alpha, .98, max(ink, outline * .84));
  color = vec4(orange, alpha * coverage);
}`;

export function boardNavigator(gl, compile) {
  const { program, uniforms: u } = compile(gl, vertex, fragment,
    ['pivot', 'motion', 'projection', 'offset', 'eye', 'radius', 'side']);
  return (drag, pose, eye, k, w, h, x, y) => {
    const [a, b, z] = worldPoint(pose, drag.hit);
    const pixels = Math.min(82, Math.min(w, h) * .175);
    // Seat the glass just below the picked surface along the same view ray.
    // The screen-space tip stays fixed even on raised parts at high zoom.
    const sink = 1 + .2 * 2 * pixels / (k * eye);
    gl.useProgram(program);
    gl.uniform3f(u.pivot, a * sink, b * sink, eye + (z - eye) * sink);
    gl.uniform2f(u.motion, drag.dx, -drag.dy);
    gl.uniform1f(u.eye, eye);
    gl.uniform1f(u.radius, 2 * pixels * (1 - z / eye) * sink / k);
    gl.uniform2f(u.projection, k / w, k / h);
    gl.uniform2f(u.offset, 2 * x / w, -2 * y / h);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    for (const face of [-1, 1]) {
      gl.uniform1f(u.side, face);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  };
}
