// Display meshes are tessellated from the two assemblies and textured with
// exposed copper, solder mask and silkscreen from the matching Gerbers.
const vertex = `#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec4 finish;
uniform mat3 pose;
uniform vec2 size, projection, offset;
uniform float eye;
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
  float depth = eye - world.z;
  gl_Position = vec4(world.xy * projection * eye + offset * depth, -world.z * 1.5, depth);
}`;

const fragment = `#version 300 es
precision highp float;
uniform sampler2D front, reverse;
uniform float eye;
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
  result = vec4(color,1.);
}`;

function compile(gl) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST);
  return Object.fromEntries(['pose','size','projection','offset','eye','front','reverse'].map(
    key => [key, gl.getUniformLocation(program, key)]
  ));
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

// Column-major rotation. Drag axes stay aligned to the screen even when
// looking at the reverse face.
function rotate(matrix, a, b, angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  for (let i = 0; i < 9; i += 3) {
    const x = matrix[i+a], y = matrix[i+b];
    matrix[i+a] = x * c - y * s;
    matrix[i+b] = x * s + y * c;
  }
}

export function boardModel(canvas, unavailable) {
  let gl, uniforms, indices, textures, indexCount;
  let selected, loaded, pose, frame, scale = 1, tx = 0, ty = 0;
  let visible = false;
  const resources = new Map();

  function reset() {
    pose = [1,0,0, 0,1,0, 0,0,1];
    rotate(pose, 0, 1, selected?.id === 'foc' ? -.35 : .36);
    rotate(pose, 1, 2, selected?.id === 'foc' ? -.58 : -.75);
    schedule();
  }

  function draw() {
    frame = 0;
    if (!selected || loaded !== selected || !visible || canvas.hidden) return;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const ratio = Math.min(2.5, Math.max(1.6, devicePixelRatio), 2600 / Math.max(w,h));
    const width = Math.round(w * ratio), height = Math.round(h * ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const [sx, sy, thickness] = selected.model;
    const eye = Math.max(sx, sy) * 2.75;
    // Fit the projected corners including the tallest components, preserving
    // perspective. The lens itself stays fixed while the board rotates.
    let left = 0, right = 0, bottom = 0, top = 0;
    for (const x of [-sx/2, sx/2]) for (const y of [-sy/2, sy/2]) for (const z of [-thickness, thickness]) {
      const axis = i => pose[i]*x + pose[i+3]*y + pose[i+6]*z;
      const k = eye / (eye - axis(2));
      left = Math.min(left, axis(0) * k);
      right = Math.max(right, axis(0) * k);
      bottom = Math.min(bottom, axis(1) * k);
      top = Math.max(top, axis(1) * k);
    }
    const fit = 2 * Math.min(w / (right - left), h / (top - bottom)) * scale;
    gl.viewport(0, 0, width, height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix3fv(uniforms.pose, false, pose);
    gl.uniform2f(uniforms.size, sx, sy);
    gl.uniform2f(uniforms.offset, (2 * tx - (left + right) * fit / 2) / w, (-2 * ty - (top + bottom) * fit / 2) / h);
    gl.uniform2f(uniforms.projection, fit / w, fit / h);
    gl.uniform1f(uniforms.eye, eye);
    gl.drawElements(gl.TRIANGLES, indexCount, gl.UNSIGNED_INT, 0);
  }
  function schedule() {
    if (selected && visible && !frame) frame = requestAnimationFrame(draw);
  }
  function prepare() {
    gl = canvas.getContext('webgl2', { antialias: true, alpha: true, preserveDrawingBuffer: true });
    if (!gl || !window.DecompressionStream) throw Error('WebGL 2 or gzip unavailable');
    uniforms = compile(gl);
    const positions = gl.createBuffer();
    indices = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, positions);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
    gl.enableVertexAttribArray(0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(0, 3, gl.SHORT, false, 10, 0);
    gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, 10, 6);
    textures = [gl.createTexture(), gl.createTexture()];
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
        resources.set(board, Promise.all([
          geometry(prefix + '-mesh.json'), artwork(prefix + '-front-tex.webp'), artwork(prefix + '-reverse-tex.webp')
        ]));
      }
      const [mesh, ...images] = await resources.get(board);
      if (board !== selected || loaded === board || !gl) return;
      gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
      indexCount = mesh.indices.length;
      textures.forEach((texture, i) => {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, images[i]);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.generateMipmap(gl.TEXTURE_2D);
      });
      loaded = board;
      canvas.classList.remove('is-loading');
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
    gl = loaded = null;
    canvas.classList.add('is-loading');
  });
  canvas.addEventListener('webglcontextrestored', load);
  function orbit(dx, dy) {
    const speed = 4 / Math.min(canvas.clientWidth, canvas.clientHeight);
    rotate(pose, 2, 0, dx * speed);
    rotate(pose, 1, 2, dy * speed);
    schedule();
  }
  canvas.addEventListener('keydown', event => {
    const delta = { ArrowLeft: [-24,0], ArrowRight: [24,0], ArrowUp: [0,-24], ArrowDown: [0,24] }[event.key];
    if (!delta && event.key !== 'Home') return;
    event.preventDefault();
    event.stopPropagation();
    if (delta) orbit(...delta);
    else reset();
  });
  return {
    set(board) {
      if (board === selected) return;
      selected = board;
      canvas.hidden = !board;
      if (!board) return;
      canvas.classList.toggle('is-loading', board !== loaded);
      reset();
      load();
    },
    orbit, reset,
    zoom(factor, x, y) { scale = factor; tx = x; ty = y; schedule(); }
  };
}
