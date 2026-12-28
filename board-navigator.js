// Test the same triangles that WebGL displays, including
// holes and component tops. Work in packed units (500 per mm) without making
// per-triangle allocations or reading back the GPU depth buffer.
export function boardHit(mesh, pose, eye, k, dx, dy, miss = [0, 0, 0]) {
  if (!mesh) return miss;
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
  if (!Number.isFinite(closest)) return miss;
  return [(ox + closest*rx) / 500, (oy + closest*ry) / 500, (oz + closest*rz) / 500];
}

function worldPoint(pose, [u, v, z]) {
  return [0, 1, 2].map(i => pose[i] * u + pose[i + 3] * v + pose[i + 6] * z);
}

// For a Shift pick in a hole or off the board, put the pivot on the
// focus plane under the cursor. Invert the pose by transposing it.
export function focusPoint(pose, k, dx, dy) {
  return [0, 3, 6].map(i => 2 * (dx * pose[i] - dy * pose[i + 1]) / k);
}

const spherePixels = (w, h) => Math.min(106, Math.min(w, h) * .237);

export function orbitHandle(pivot, point, w, h, eye, k) {
  // The markings sit near the front of the sphere. Include perspective
  // and give thin strokes a few extra pixels of mouse tolerance.
  const radius = spherePixels(w, h);
  const scale = (1 - 1.8 * radius / (k * eye)) / radius;
  const x = Math.abs(point.x - pivot.x) * scale;
  const y = Math.abs(point.y - pivot.y) * scale;
  const r = Math.hypot(x, y);
  if (r >= .23 && r <= .84 && Math.min(x, y) < .135) return x > y ? 'yaw' : 'pitch';
  if (r >= .29 && r <= .55) return 'roll';
  return 'free';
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

const upright = [0, 0, 0, 1];

function product([x, y, z, w], [a, b, c, d]) {
  return [
    w*a + x*d + y*c - z*b, w*b - x*c + y*d + z*a,
    w*c + x*b - y*a + z*d, w*d - x*a - y*b - z*c
  ];
}

// Same X-then-Y turn as the board, in quaternion form. The sphere can return
// to eye space independently without changing the board pose or picked point.
function gestureRotation(yaw, pitch, roll) {
  const x = Math.sin(pitch / 2), y = Math.sin(yaw / 2);
  const a = Math.cos(pitch / 2), b = Math.cos(yaw / 2);
  const tilt = [x*b, y*a, -x*y, a*b];
  return roll ? product([0, 0, Math.sin(roll / 2), Math.cos(roll / 2)], tilt) : tilt;
}

function smooth(t) {
  const x = Math.min(1, Math.max(0, t));
  return x*x*(3 - 2*x);
}

export function orbitGuide(hit, pivot = null) {
  let delta = upright, rotation = upright;
  let returnAt = -Infinity, fadeAt = Infinity;
  const duration = 180;

  function orientation(now, reduced) {
    if (now < returnAt) return rotation;
    if (reduced || now >= returnAt + duration) return upright;
    // Spherical interpolation along the shorter arc to the camera.
    const angle = Math.acos(Math.min(1, rotation[3]));
    if (angle < 1e-6) return upright;
    const arc = angle * (1 - smooth((now - returnAt) / duration));
    const scale = Math.sin(arc) / Math.sin(angle);
    return [rotation[0]*scale, rotation[1]*scale, rotation[2]*scale, Math.cos(arc)];
  }

  return {
    hit, pivot, handle: null,
    get held() { return fadeAt === Infinity; },
    // Another drag while Shift is down keeps the same physical pivot.
    begin() { delta = upright; },
    move(yaw, pitch, now, reduced, roll = 0) {
      const next = gestureRotation(yaw, pitch, roll);
      if (next.every((v, i) => v === delta[i])) return;
      // Apply only the new movement to the visible orientation. This also
      // handles resuming a drag halfway through a return to the camera.
      const [x, y, z, w] = delta;
      const step = product(next, [-x, -y, -z, w]);
      const q = product(step, orientation(now, reduced));
      const magnitude = Math.hypot(...q) * (q[3] < 0 ? -1 : 1);
      rotation = q.map(v => v / magnitude);
      delta = next;
      returnAt = now + 110;
    },
    release(now) {
      returnAt = Math.min(returnAt, now);
      fadeAt = Math.max(now, returnAt + duration) + 125;
    },
    sample(now, reduced) {
      if (!this.held && (reduced || now >= fadeAt + 145)) return null;
      return {
        rotation: orientation(now, reduced),
        opacity: 1 - smooth((now - fadeAt) / 145),
        animate: !this.held || now < returnAt + (reduced ? 0 : duration)
      };
    }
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
uniform vec4 rotation;
uniform float eye, radius, side, opacity, handle;
out vec4 color;

float marking(vec2 p) {
  // Four separate arc segments and four outward arrows.
  vec2 a = abs(p);
  float x = max(a.x, a.y), y = min(a.x, a.y);
  float stem = max(abs(x - .445) - .137, y - .042);
  float head = max(.565 - x, y * .82 + (x - .737) * .55);
  float arc = max(abs(length(p) - .419) - .038, .13 - y);
  return min(arc, min(stem, head));
}

void main() {
  vec3 dir = normalize(vec3(ray, -eye));
  vec3 toCenter = pivot - vec3(0.,0.,eye);
  vec3 radial = dot(dir, toCenter) * dir - toCenter;
  float chord = 1. - dot(radial,radial) / (radius * radius);
  // Keep derivatives defined across the silhouette, including helper pixels
  // whose rays miss the sphere.
  float facing = sqrt(max(0., chord));
  vec3 n = radial / radius - side * facing * dir;
  vec3 hit = pivot + n * radius;
  // Use the PCB depth transform for both sides of the translucent sphere.
  gl_FragDepth = .5 - .75 * hit.z / (eye - hit.z);

  // Undo the drag rotation before sampling the markings on the sphere.
  // At rest the pole points at the eye, even for an off-centre pick.
  vec3 v = n + 2. * cross(rotation.xyz, cross(rotation.xyz, n) - rotation.w * n);
  vec3 pole = -normalize(toCenter);
  vec3 right = normalize(vec3(pole.z, 0., -pole.x));
  vec2 p = vec2(dot(v, right), dot(v, cross(pole, right)));
  float r = length(p);
  float glyph = marking(p);
  float aa = clamp(.6 * fwidth(glyph), .002, .045);
  float front = step(0., dot(v, pole));
  float ink = front * (1. - smoothstep(-aa, aa, glyph));
  float dotAA = clamp(.6 * fwidth(r), .002, .035);
  float center = front * (1. - smoothstep(.067-dotAA, .067+dotAA, r));
  float halo = front * exp(-pow(abs(r - .057) / .039, 2.));
  float edge = 1. - facing;
  float coverage = smoothstep(0., max(.002, fwidth(chord)), chord);
  if (chord <= 0.) discard;
  vec3 tint = vec3(.063, .049, .033);
  float alpha = side > 0. ? .235 + .095*edge : .14 + .05*edge;
  tint = mix(tint, vec3(1.,.92,.76), halo);
  tint = mix(tint, vec3(1.,.714,.005), ink);
  tint = mix(tint, vec3(1.,.59,.008), center);
  // Shift highlights the selected pair of arrows, the ring or the dot.
  float region = min(abs(p.x), abs(p.y)) > .13 ? 3. : abs(p.x) > abs(p.y) ? 1. : 2.;
  float activeInk = handle == 4. ? center : handle == region ? ink : 0.;
  tint = mix(tint, vec3(1., .98, .81), activeInk);
  float detail = max(ink, max(.88*halo, center));
  alpha = mix(alpha, side > 0. ? 1. : .45, detail);
  color = vec4(tint, alpha * coverage * opacity);
}`;

const handles = { yaw: 1, pitch: 2, roll: 3, free: 4 };

export function boardNavigator(gl, compile) {
  const { program, uniforms: u } = compile(gl, vertex, fragment,
    ['pivot', 'rotation', 'opacity', 'projection', 'offset', 'eye', 'radius', 'side', 'handle']);
  return (hit, state, pose, eye, k, w, h, x, y, handle) => {
    const [a, b, z] = worldPoint(pose, hit);
    const pixels = spherePixels(w, h);
    // Seat the glass just below the picked surface along the same view ray.
    // The screen-space tip stays fixed even on raised parts at high zoom.
    const sink = 1 + .2 * 2 * pixels / (k * eye);
    gl.useProgram(program);
    gl.uniform3f(u.pivot, a * sink, b * sink, eye + (z - eye) * sink);
    gl.uniform4fv(u.rotation, state.rotation);
    gl.uniform1f(u.opacity, state.opacity);
    gl.uniform1f(u.handle, handles[handle] || 0);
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
