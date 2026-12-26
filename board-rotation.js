// Measure from pointer-down. Small perpendicular movements from a mouse or
// fingertip must not introduce a second rotation on a straight drag.
export function dragOrigin(x, y) {
  let axis;
  return (clientX, clientY) => {
    const dx = clientX - x, dy = clientY - y;
    if (!axis) {
      if (Math.hypot(dx, dy) < 6) return [0, 0];
      const horizontal = Math.abs(dx), vertical = Math.abs(dy);
      axis = horizontal > 2 * vertical ? 'x' : vertical > 2 * horizontal ? 'y' : 'both';
    }
    if (axis === 'x') return [dx, 0];
    if (axis === 'y') return [0, dy];
    return [dx, dy];
  };
}

// Column-major, applied in screen space. Never compose individual pointermove
// deltas, since turns about different axes do not commute.
export function turn(base, yaw, pitch) {
  const result = base.slice();
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cx = Math.cos(pitch), sx = Math.sin(pitch);
  for (let i = 0; i < 9; i += 3) {
    const x = base[i], y = base[i+1], z = base[i+2];
    const depth = z * cy - x * sy;
    result[i] = x * cy + z * sy;
    result[i+1] = y * cx - depth * sx;
    result[i+2] = depth * cx + y * sx;
  }
  return result;
}

export function boardView([width, height, halfDepth], w, h) {
  const eye = Math.max(width, height) * 2.75;
  // The envelope of the whole rotation is fixed. Neither the optical centre
  // nor the zoom depends on the current pose.
  const radius = Math.hypot(width / 2, height / 2, halfDepth);
  return { eye, fit: Math.min(w, h) * Math.sqrt(1 - (radius / eye) ** 2) / radius };
}
