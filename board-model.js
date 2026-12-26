import { boardHit, boardNavigator, pinPivot } from './board-navigator.js';
import { boardView, displayPose, dragPose } from './board-rotation.js';

// The STEP assemblies and bare boards share the same Gerber textures.
const vertex = `#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec4 finish;
uniform mat3 pose;
uniform vec2 size, projection, offset;
uniform float eye, perspective;
out vec3 world;
out vec2 uv;
out vec4 surface;
void main() {
  vec3 local = position * .002;
  uv = vec2(.5) + local.xy / size * vec2(1., -1.);
  world = pose * local;
  surface = finish;
  if (finish.a > .99) {
    if (abs(local.z) < .15) surface = vec4(.45, .34, .21, .0);
    else surface.a = local.z > 0. ? 1. : 2.;
  }
  float depth = eye - world.z * perspective;
  gl_Position = vec4(world.xy * projection * eye + offset * depth, -world.z * 1.5, depth);
}`;

const fragment = `#version 300 es
precision highp float;
uniform sampler2D front, reverse, layoutMap;
uniform float eye, layoutWeight;
uniform vec2 layoutScale;
in vec3 world;
in vec2 uv;
in vec4 surface;
out vec4 result;
void main() {
  vec3 n = normalize(cross(dFdx(world), dFdy(world)));
  vec3 v = normalize(vec3(0., 0., eye) - world);
  vec3 light = normalize(vec3(-.45, .65, .86));
  vec3 halfVector = normalize(v + light);
  vec3 base = surface.rgb;
  float metal = surface.a;
  if (surface.a > .95) {
    if (surface.a > 1.005 && surface.a < 1.995) {
      base = vec3(.49, .36, .2);
      metal = .12;
    } else {
      base = surface.a >= 1.995 ? texture(reverse, uv).rgb : texture(front, uv).rgb;
      metal = smoothstep(.15,.44,base.r - base.b) * .86;
    }
  }
  float diffuse = .57 + .28 * max(0., dot(n,light)) + .10 * max(0.,n.z);
  float shine = pow(max(dot(n,halfVector),0.), 48.) * (.045 + metal * .30);
  float edge = pow(1. - max(0.,dot(v,n)), 3.);
  vec3 r = reflect(-v,n);
  float panel = smoothstep(.35,.9,r.y) + .58 * smoothstep(.55,.92,-r.x);
  vec3 color = base * (diffuse + .04 * metal) + shine * mix(vec3(1.),base,metal * .55);
  vec3 reflection = mix(vec3(.85,.92,1.),base,metal * .8);
  color += (.045 + metal * .18) * (panel + edge) * reflection;
  float grain = fract(sin(dot(floor(uv*1750.),vec2(12.9898,78.233))) * 43758.5453);
  color += (grain - .5) * .035;
  if (layoutWeight > 0.) {
    vec2 coord = .5 + (uv - .5) * layoutScale;
    color = mix(color, texture(layoutMap, coord).rgb, layoutWeight);
  }
  result = vec4(color,1.);
}`;

function compile(gl, vert, frag, keys) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  const uniforms = Object.fromEntries(keys.map(key => [key, gl.getUniformLocation(program, key)]));
  return { program, uniforms };
}

async function geometry(path) {
  const response = await fetch(path);
  if (!response.ok) throw Error('Board mesh ' + response.status);
  const { triangles, data } = await response.json();
  const compressed = Uint8Array.from(atob(data), c => c.charCodeAt(0));
  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
  const raw = await new Response(stream).arrayBuffer();
  // Packed indices followed by three int16 coordinates and RGBA per vertex.
  return { indices: new Uint32Array(raw, 0, triangles * 3), vertices: new Uint8Array(raw, triangles * 12) };
}

async function artwork(path) {
  const image = new Image();
  image.src = path;
  await image.decode();
  return image;
}

function ease(t) {
  const x = Math.min(1, Math.max(0, t));
  return x*x*(3 - 2*x);
}

export function boardModel(canvas, unavailable) {
  let gl, program, uniforms, textures, geometryBuffer, navigator, drag;
  let selected, loaded, pose, frame, scale = 1, tx = 0, ty = 0;
  let visible = false;
  let transition;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const resources = new Map();

  function reset() {
    if (!selected) return;
    transition?.finish?.();
    transition = null;
    pose = displayPose(selected.model);
    schedule();
  }

  // Project the selected Gerber onto the mesh before tilting it. The first
  // frame matches the actual image rectangle, including a zoomed or cropped
  // view. The 4 px plotting margin lies outside the physical outline.
  function beginTransition() {
    const { image, back, finish } = transition;
    const rect = image.getBoundingClientRect();
    const crop = image.parentElement.getBoundingClientRect();
    const sx = 1 - 8 / image.naturalWidth, sy = 1 - 8 / image.naturalHeight;
    if (!rect.width || !image.naturalWidth || reduced.matches) {
      transition = null;
      pose = displayPose(selected.model, 1, back);
      finish();
      return;
    }
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, textures[2]);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.uniform1i(uniforms.layoutMap, 2);
    gl.uniform2f(uniforms.layoutScale, back ? -sx : sx, sy);
    finish();
    const box = canvas.getBoundingClientRect();
    transition = {
      start: performance.now(), back,
      fit: 2 * rect.width * sx / selected.model[0],
      dx: rect.left + rect.width / 2 - box.left - box.width / 2,
      dy: rect.top + rect.height / 2 - box.top - box.height / 2,
      clip: [crop.left - box.left, box.bottom - crop.bottom, box.right - crop.right, crop.top - box.top]
    };
  }

  function draw() {
    frame = 0;
    if (!selected || loaded !== selected || !visible || canvas.hidden) return;
    if (transition?.image) beginTransition();
    const { width: w, height: h } = canvas.getBoundingClientRect();
    if (!w || !h) return;
    const ratio = Math.min(2.5, Math.max(1.6, devicePixelRatio), 2600 / Math.max(w,h));
    const width = Math.round(w * ratio), height = Math.round(h * ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const [sx, sy] = selected.model;
    const { eye, fit } = boardView(selected.model, w, h);
    let perspective = 1, weight = 0, k = fit * scale, x = tx, y = ty;
    gl.viewport(0, 0, width, height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (transition) {
      const t = reduced.matches ? 1 : Math.min(1, (performance.now() - transition.start) / 680);
      perspective = ease((t - .04) / .96);
      weight = 1 - ease(t / .58);
      k = transition.fit + (k - transition.fit) * perspective;
      x += (transition.dx - x) * (1 - perspective);
      y += (transition.dy - y) * (1 - perspective);
      pose = displayPose(selected.model, perspective, transition.back);
      const [l,b,r,u] = transition.clip.map(v => Math.max(0, Math.floor(v * ratio * (1 - ease(t / .6)))));
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(l, b, Math.max(0,width-l-r), Math.max(0,height-b-u));
      if (t < 1) schedule();
      else transition = null;
    }
    gl.uniformMatrix3fv(uniforms.pose, false, pose);
    gl.uniform2f(uniforms.size, sx, sy);
    gl.uniform2f(uniforms.offset, 2 * x / w, -2 * y / h);
    gl.uniform2f(uniforms.projection, k / w, k / h);
    gl.uniform1f(uniforms.perspective, perspective);
    gl.uniform1f(uniforms.layoutWeight, weight);
    gl.uniform1f(uniforms.eye, eye);
    gl.drawElements(gl.TRIANGLES, geometryBuffer.indices.length, gl.UNSIGNED_INT, 0);
    gl.disable(gl.SCISSOR_TEST);
    if (drag) {
      navigator(drag, pose, eye, k, w, h, x, y);
      gl.useProgram(program);
    }
    canvas.classList.remove('is-loading');
  }
  function schedule() {
    if (selected && visible && !frame) frame = requestAnimationFrame(draw);
  }
  function prepare() {
    gl = canvas.getContext('webgl2', { antialias: true, alpha: true, preserveDrawingBuffer: true });
    if (!gl || !window.DecompressionStream) throw Error('WebGL 2 or gzip unavailable');
    ({ program, uniforms } = compile(gl, vertex, fragment,
      ['pose','size','projection','offset','eye','front','reverse','perspective','layoutWeight','layoutMap','layoutScale']));
    navigator = boardNavigator(gl, compile);
    gl.useProgram(program);
    gl.enable(gl.DEPTH_TEST);
    const positions = gl.createBuffer();
    const indices = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, positions);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
    gl.enableVertexAttribArray(0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(0, 3, gl.SHORT, false, 10, 0);
    gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, 10, 6);
    textures = [gl.createTexture(), gl.createTexture(), gl.createTexture()];
    gl.uniform1i(uniforms.front, 0);
    gl.uniform1i(uniforms.reverse, 1);
  }
  async function load() {
    const board = selected;
    if (!board || !visible) return;
    if (loaded === board) return schedule();
    try {
      if (!gl) prepare();
      if (!resources.has(board)) {
        const prefix = 'assets/boards/' + board.id;
        if (resources.size >= 2) resources.delete(resources.keys().next().value);
        resources.set(board, Promise.all([
          geometry(prefix + '-mesh.json' + new URL(import.meta.url).search), artwork(prefix + '-front-tex.webp'), artwork(prefix + '-reverse-tex.webp')
        ]));
      }
      const [mesh, ...images] = await resources.get(board);
      if (board !== selected || loaded === board || !gl) return;
      gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
      geometryBuffer = mesh;
      images.forEach((image, i) => {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, textures[i]);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.generateMipmap(gl.TEXTURE_2D);
      });
      loaded = board;
      schedule();
    } catch (error) {
      resources.delete(board);
      if (selected === board) unavailable(error);
    }
  }

  new IntersectionObserver(entries => {
    visible = entries[0].isIntersecting;
    if (visible) load();
  }, { rootMargin: '300px' }).observe(canvas);
  new ResizeObserver(schedule).observe(canvas);
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    gl = loaded = geometryBuffer = null;
    canvas.classList.add('is-loading');
  });
  canvas.addEventListener('webglcontextrestored', load);
  function interrupt() {
    if (!transition) return;
    transition?.finish?.();
    transition = null;
    schedule();
  }
  function startDrag(point) {
    interrupt();
    const rotate = dragPose(pose, point);
    const rect = canvas.getBoundingClientRect();
    const { eye, fit } = boardView(selected.model, rect.width, rect.height);
    const hit = boardHit(loaded === selected && geometryBuffer, pose, eye, fit * scale, point.x - tx, point.y - ty);
    const pinned = pinPivot(hit, pose, eye, fit * scale, tx, ty);
    drag = { hit, dx: 0, dy: 0 };
    schedule();
    return next => {
      if (!drag) return;
      const dx = next.x - point.x, dy = next.y - point.y;
      const distance = Math.max(1, Math.hypot(dx, dy));
      drag.dx = dx / distance;
      drag.dy = dy / distance;
      pose = rotate(next);
      return pinned(pose);
    };
  }
  canvas.addEventListener('keydown', event => {
    const delta = { ArrowLeft: [-24,0], ArrowRight: [24,0], ArrowUp: [0,-24], ArrowDown: [0,24] }[event.key];
    if (!delta || drag) return;
    event.preventDefault();
    event.stopPropagation();
    interrupt();
    pose = dragPose(pose, { x: 0, y: 0 })({ x: delta[0], y: delta[1] });
    schedule();
  });
  return {
    set(board, source) {
      if (board === selected) return;
      transition = null;
      drag = null;
      selected = board;
      canvas.hidden = !board;
      if (!board) return;
      canvas.classList.add('is-loading');
      pose = displayPose(board.model);
      transition = source;
      load();
    },
    startDrag, reset, interrupt,
    endDrag() { drag = null; schedule(); },
    zoom(factor, x, y) { scale = factor; tx = x; ty = y; schedule(); }
  };
}
