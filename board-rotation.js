// Match the display cabinet's drag sensitivity in degrees per CSS pixel.
// The WebGL display uses +Y up, while the cabinet uses CSS +Y down.
export function dragAngles(start, point) {
  const rad = Math.PI / 180;
  return [(point.x - start.x) * .45 * rad, (point.y - start.y) * .35 * rad];
}

// The Shift sphere picks one handle at press time. Measure the arc in
// screen coordinates, where Y points down, about the original picked point.
export function orbitAngles(start, point, handle, pivot) {
  if (handle === 'roll') {
    const bearing = p => Math.atan2(p.y - pivot.y, p.x - pivot.x);
    return [0, 0, bearing(start) - bearing(point)];
  }
  const [yaw, pitch] = dragAngles(start, point);
  return [handle === 'pitch' ? 0 : yaw, handle === 'yaw' ? 0 : pitch, 0];
}

export function dragPose(base, start) {
  return point => turn(base, ...dragAngles(start, point));
}

// Apply X and then Y to the pointer-down pose, as in DOMMatrix.rotate(x,y,0).
// Using total displacement makes the result independent of the pointer path.
export function turn(base, yaw, pitch, roll = 0) {
  const result = base.slice();
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cx = Math.cos(pitch), sx = Math.sin(pitch);
  const cz = Math.cos(roll), sz = Math.sin(roll);
  for (let i = 0; i < 9; i += 3) {
    const x = base[i], y = base[i+1], z = base[i+2];
    const depth = y * sx + z * cx;
    const u = x * cy + depth * sy, v = y * cx - z * sx;
    result[i] = u * cz - v * sz;
    result[i+1] = u * sz + v * cz;
    result[i+2] = depth * cy - x * sy;
  }
  return result;
}

export function displayPose(model, progress = 1, back = false) {
  const angle = (model[1] > model[0] ? -.31 : .34) * progress;
  const s = Math.sin(angle), c = Math.cos(angle), side = back ? -1 : 1;
  return turn([side*c,side*s,0, -s,c,0, 0,0,side], 0, -.53 * progress);
}

export function boardView([width, height, halfDepth], w, h) {
  const eye = Math.max(width, height) * 2.75;
  // The envelope of the whole rotation is fixed. Neither the optical centre
  // nor the zoom depends on the current pose.
  const radius = Math.hypot(width / 2, height / 2, halfDepth);
  return { eye, fit: Math.min(w, h) * Math.sqrt(1 - (radius / eye) ** 2) / radius };
}

// Shortest rigid rotation between two column-major poses. Interpolating
// matrix entries directly would shrink the PCB as it turns edge-on.
export function posePath(from, to) {
  const relative = (i, j) => to[i]*from[j] + to[i+3]*from[j+3] + to[i+6]*from[j+6];
  const skew = [relative(2,1)-relative(1,2), relative(0,2)-relative(2,0), relative(1,0)-relative(0,1)];
  const trace = relative(0,0) + relative(1,1) + relative(2,2);
  const angle = Math.atan2(Math.hypot(...skew), trace - 1);
  if (angle < 1e-8) return () => to;
  let axis = skew;
  if (Math.PI - angle < 1e-5) {
    // The skew vanishes for a half turn. Recover the axis from R + R^T.
    const diagonal = [relative(0,0), relative(1,1), relative(2,2)];
    const i = diagonal.indexOf(Math.max(...diagonal));
    axis = diagonal.map((_, j) => relative(i,j) + relative(j,i) - (j === i ? trace - 1 : 0));
    if (skew[i] < 0) axis = axis.map(v => -v);
  }
  const length = Math.hypot(...axis);
  const [x, y, z] = axis.map(v => v / length);
  return t => {
    if (t <= 0) return from;
    if (t >= 1) return to;
    const c = Math.cos(t * angle), s = Math.sin(t * angle);
    const matrix = from.slice();
    for (let i = 0; i < 9; i += 3) {
      const a = from[i], b = from[i+1], d = from[i+2];
      const dot = (x*a + y*b + z*d) * (1 - c);
      matrix[i] = c*a + s*(y*d - z*b) + x*dot;
      matrix[i+1] = c*b + s*(z*a - x*d) + y*dot;
      matrix[i+2] = c*d + s*(x*b - y*a) + z*dot;
    }
    return matrix;
  };
}
