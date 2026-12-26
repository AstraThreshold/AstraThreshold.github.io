// Match the display cabinet's drag sensitivity in degrees per CSS pixel.
// The WebGL display uses +Y up, while the cabinet uses CSS +Y down.
export function dragPose(base, start) {
  const rad = Math.PI / 180;
  return point => turn(base, (point.x - start.x) * .45 * rad, (point.y - start.y) * .35 * rad);
}

// Apply X and then Y to the pointer-down pose, as in DOMMatrix.rotate(x,y,0).
// Using total displacement makes the result independent of the pointer path.
export function turn(base, yaw, pitch) {
  const result = base.slice();
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cx = Math.cos(pitch), sx = Math.sin(pitch);
  for (let i = 0; i < 9; i += 3) {
    const x = base[i], y = base[i+1], z = base[i+2];
    const depth = y * sx + z * cx;
    result[i] = x * cy + depth * sy;
    result[i+1] = y * cx - z * sx;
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
