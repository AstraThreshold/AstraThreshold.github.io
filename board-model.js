import { astraShading, loadAstra } from './board-astra.js';
import { inflateMesh } from './oled-model.js';
import { boardHit, boardNavigator, focusPoint, orbitGuide, orbitHandle, pinPivot } from './board-navigator.js';
import { boardPointer } from './board-pointer.js';
import { boardView, displayPose, dragPose, orbitAngles, posePath, turn } from './board-rotation.js';

// The STEP assemblies and bare boards share the same Gerber textures.
const vertex = `#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec4 finish;
layout(location=2) in vec4 assembly;
uniform mat3 pose;
uniform vec2 size, projection, offset;
uniform float eye, perspective, layoutWeight;
out vec3 world, local;
out vec4 part;
out vec2 uv;
out vec4 surface;
void main() {
  local = position * .002;
  uv = vec2(.5) + local.xy / size * vec2(1., -1.);
  // Collapse the component heights as the copper artwork takes over.
  world = pose * vec3(local.xy, local.z * (1. - .998 * layoutWeight));
  surface = finish;
  part = vec4(pose * (assembly.xyz / 127.), assembly.w);
  if (part.w < .5 && finish.a > .99) {
    if (abs(local.z) < .15) surface = vec4(.45, .34, .21, .0);
    else surface.a = local.z > 0. ? 1. : 2.;
  } else if (part.w < .5 && finish.a > .92) {
    // Solder uses the RGB bytes for smooth, board-local vertex normals.
    surface.rgb = pose * (finish.rgb * 2. - 1.);
  }
  float depth = eye - world.z * perspective;
  gl_Position = vec4(world.xy * projection * eye + offset * depth, -world.z * 1.5, depth);
}`;

const fragment = `#version 300 es
precision highp float;
uniform sampler2D front, reverse, layoutMap, displayMap;
uniform float eye, layoutWeight;
uniform vec2 layoutScale;
in vec3 world, local;
in vec4 part;
in vec2 uv;
in vec4 surface;
out vec4 result;

${astraShading}

vec3 oled(vec2 glass) {
  // The bitmap is the native one-bit 128 x 64 panel. Only the active
  // area emits. The glass around it extends by 16 columns and 11 rows.
  vec2 size = vec2(textureSize(displayMap, 0));
  vec2 cell = glass * (size + vec2(32., 22.)) - vec2(16., 11.);
  vec2 delta = fract(cell) - .5;
  vec2 dx = dFdx(cell), dy = dFdy(cell);
  vec2 pixel = max(abs(dx) + abs(dy), vec2(.001));
  float footprint = max(pixel.x, pixel.y);
  // Resolve square emitters when zoomed in and integrate them below
  // screen-pixel size to avoid moire while tilting the assembly.
  float farView = smoothstep(.28, .8, footprint);
  vec2 sampleAt = (cell - delta * (1. - farView)) / size;
  float bit = textureGrad(displayMap, sampleAt, dx / size, dy / size).r;
  vec2 aa = min(pixel * .55, vec2(.34));
  vec2 square = 1. - smoothstep(.406 - aa, .406 + aa, abs(delta));
  float intensity = bit * mix(square.x * square.y, .78, farView);
  vec2 margin = min(cell, size - cell);
  float inside = min(margin.x / pixel.x, margin.y / pixel.y);
  float halo = textureLod(displayMap, cell / size, 1.3).r;
  vec3 light = cell.y < 32. ? vec3(.69, .83, 1.) : vec3(.94, 1., 1.14);
  vec3 glow = vec3(.045, .082, .23) * halo * smoothstep(-2., .5, min(margin.x, margin.y));
  return vec3(.046,.055,.094) + glow + light * intensity * smoothstep(-.5, .5, inside);
}

vec4 gerberBoard() {
  vec3 n = normalize(cross(dFdx(world), dFdy(world)));
  vec3 v = normalize(vec3(0., 0., eye) - world);
  vec3 light = normalize(vec3(-.45, .65, .86));
  vec3 halfVector = normalize(v + light);
  vec3 base = surface.rgb;
  float metal = surface.a;
  bool solder = metal > .92 && metal < .95;
  if (solder) {
    n = normalize(surface.rgb);
    base = vec3(.55, .575, .58);
  }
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
  if (solder) {
    // A broad reflection and two narrower softbox glints follow the fillet.
    float band = dot(r, normalize(vec3(.32, .89, .34)));
    float bright = 1. - smoothstep(.016, .23, abs(band - .59));
    float rim = 1. - smoothstep(.01, .16, abs(band + .47));
    float room = smoothstep(-.7, .8, r.y);
    vec3 ambient = mix(vec3(.29, .335, .33), vec3(.625, .65, .68), room);
    float strip = 1. - smoothstep(.05, .37, abs(r.x + .32*r.z + .035));
    color = ambient - .155*strip + .39*bright + .33*rim + .13*edge + .6*shine;
  }
  float grain = fract(sin(dot(floor(uv*1750.),vec2(12.9898,78.233))) * 43758.5453);
  color += (grain - .5) * .035;
  if (metal > .89 && metal < .91) {
    // The panel carries its own UVs. Emission is independent of the
    // board lighting, with a soft reflection on the cover glass.
    vec3 screen = oled(surface.rg);
    float gloss = 1. - smoothstep(.07, .38, abs(r.x - .37*r.y + .45));
    color = screen + vec3(.82, .92, 1.) * (.05*gloss + .14*edge + .07*shine);
  }
  return vec4(color,1.);
}

void main() {
  result = part.w > .5 ? unpoweredCore() : gerberBoard();
  if (layoutWeight > 0.) {
    vec2 coord = .5 + (uv - .5) * layoutScale;
    result.rgb = mix(result.rgb, texture(layoutMap, coord).rgb, layoutWeight);
  }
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
  const raw = await inflateMesh(compressed);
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

function flight(from, to, outgoing) {
  const rotate = posePath(from.pose, to.pose);
  let start;
  return {
    outgoing,
    sample(now, reduced) {
      start ??= now;
      const t = reduced ? 1 : Math.min(1, (now - start) / 650);
      if (t >= 1) return to;
      const p = ease(t);
      const blend = key => from[key] + (to[key] - from[key]) * p;
      const ink = ease(outgoing ? (t - .4) / .55 : t / .55);
      return {
        pose: rotate(p), k: blend('k'), x: blend('x'), y: blend('y'),
        perspective: blend('perspective'), weight: from.weight + (to.weight - from.weight) * ink
      };
    },
    to
  };
}

export function boardModel(canvas, unavailable) {
  let gl, program, uniforms, textures, geometryBuffer, navigator, guide;
  let drawPointer, pointer, positions, parts;
  let selected, loaded, pose, frame, scale = 1, tx = 0, ty = 0;
  let visible = false;
  let transition, lastFrame;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const resources = new Map();

  function reset() {
    guide = null;
    interrupt();
    if (!selected) return;
    pose = displayPose(selected.model);
    schedule();
  }

  function hideModel() {
    transition = lastFrame = guide = pointer = selected = null;
    canvas.hidden = true;
  }

  // Match the actual plate, including pan and zoom. The 4 px plotting
  // margin lies outside the physical outline. Bottom plots face the viewer.
  function plateFrame(image, back, box) {
    const rect = image.getBoundingClientRect();
    if (!rect.width || !image.naturalWidth) return null;
    const sx = 1 - 8 / image.naturalWidth, sy = 1 - 8 / image.naturalHeight;
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, textures[2]);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.uniform1i(uniforms.layoutMap, 2);
    gl.uniform2f(uniforms.layoutScale, back ? -sx : sx, sy);
    return {
      pose: displayPose(selected.model, 0, back), perspective: 0, weight: 1,
      k: 2 * rect.width * sx / selected.model[0],
      x: rect.left + rect.width / 2 - box.left - box.width / 2,
      y: rect.top + rect.height / 2 - box.top - box.height / 2
    };
  }

  function modelFrame(box) {
    const { fit } = boardView(selected.model, box.width, box.height);
    return { pose, perspective: 1, weight: 0, k: fit * scale, x: tx, y: ty };
  }

  function enterModel(source, box, from) {
    const back = source?.back;
    transition = null;
    source?.finish();
    pose = displayPose(selected.model, 1, back);
    if (from && !reduced.matches) transition = flight(from, modelFrame(box), false);
  }

  async function showLayer(board, ready, back) {
    pointer = guide = null;
    if (selected !== board || !lastFrame || !visible || !gl) return hideModel();
    // Keep the last rendered frame until the replacement is on the page,
    // even when the user skips the animation by zooming or panning.
    const pending = transition = { outgoing: true, waiting: true };
    const image = await ready;
    if (transition !== pending) return;
    if (!image || !visible || reduced.matches || pending.interrupted) return hideModel();
    const to = plateFrame(image, back, canvas.getBoundingClientRect());
    if (!to) return hideModel();
    transition = flight(lastFrame, to, true);
    schedule();
  }

  function draw() {
    frame = 0;
    if (!selected || loaded !== selected || !visible || canvas.hidden || transition?.waiting) return;
    const box = canvas.getBoundingClientRect();
    if (transition?.finish) {
      const { image, back } = transition;
      enterModel(transition, box, !reduced.matches && image && plateFrame(image, back, box));
    }
    const { width: w, height: h } = box;
    if (!w || !h) return;
    const ratio = Math.min(2.5, Math.max(1.6, devicePixelRatio), 2600 / Math.max(w,h));
    const width = Math.round(w * ratio), height = Math.round(h * ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const [sx, sy] = selected.model;
    const { eye } = boardView(selected.model, w, h);
    lastFrame = transition ? transition.sample(performance.now(), reduced.matches) : modelFrame(box);
    const { perspective, weight, k, x, y } = lastFrame;
    pose = lastFrame.pose;
    gl.viewport(0, 0, width, height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix3fv(uniforms.pose, false, pose);
    gl.uniform2f(uniforms.size, sx, sy);
    gl.uniform2f(uniforms.offset, 2 * x / w, -2 * y / h);
    gl.uniform2f(uniforms.projection, k / w, k / h);
    gl.uniform1f(uniforms.perspective, perspective);
    gl.uniform1f(uniforms.layoutWeight, weight);
    gl.uniform1f(uniforms.eye, eye);
    const count = geometryBuffer.indices.length;
    const opaque = geometryBuffer.opaqueIndices ?? count;
    gl.drawElements(gl.TRIANGLES, opaque, gl.UNSIGNED_INT, 0);
    if (opaque < count) {
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.drawElements(gl.TRIANGLES, count - opaque, gl.UNSIGNED_INT, opaque * 4);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
    if (transition) {
      if (lastFrame !== transition.to) schedule();
      else if (transition.outgoing) return hideModel();
      else transition = null;
    }
    const state = guide?.sample(performance.now(), reduced.matches);
    if (state) {
      navigator(guide.hit, state, pose, eye, k, w, h, x, y, guide.handle);
      if (state.animate) schedule();
    } else {
      guide = null;
    }
    if (pointer && !guide?.held && !transition) {
      drawPointer(pointer, geometryBuffer, pose, eye, k, box, x, y);
    }
    if (state || pointer) {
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
      ['pose','size','projection','offset','eye','front','reverse','perspective','layoutWeight','layoutMap','layoutScale','displayMap']));
    navigator = boardNavigator(gl, compile);
    drawPointer = boardPointer(gl, compile);
    gl.useProgram(program);
    gl.enable(gl.DEPTH_TEST);
    positions = gl.createBuffer();
    parts = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, parts);
    gl.vertexAttribPointer(2, 4, gl.BYTE, false, 4, 0);
    gl.vertexAttrib4f(2, 0, 0, 0, 0);
    const indices = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, positions);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
    gl.enableVertexAttribArray(0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(0, 3, gl.SHORT, false, 10, 0);
    gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, 10, 6);
    textures = Array.from({ length: 4 }, () => gl.createTexture());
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
        const version = new URL(import.meta.url).search;
        if (resources.size >= 2) resources.delete(resources.keys().next().value);
        resources.set(board, Promise.all([
          board.cabinet ? loadAstra() : geometry(prefix + '-mesh.json' + version),
          artwork(prefix + '-front-tex.webp' + version), artwork(prefix + '-reverse-tex.webp' + version),
          ...(board.display ? [artwork(board.display + version)] : [])
        ]));
      }
      const [mesh, ...images] = await resources.get(board);
      if (board !== selected || loaded === board || !gl) return;
      if (mesh.parts) {
        gl.enableVertexAttribArray(2);
        gl.bindBuffer(gl.ARRAY_BUFFER, parts);
        gl.bufferData(gl.ARRAY_BUFFER, mesh.parts, gl.STATIC_DRAW);
        gl.bindBuffer(gl.ARRAY_BUFFER, positions);
      } else {
        gl.disableVertexAttribArray(2);
      }
      gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
      geometryBuffer = mesh;
      gl.uniform1i(uniforms.displayMap, board.display ? 3 : 0);
      images.forEach((image, i) => {
        const slot = i === 2 ? 3 : i; // Unit 2 holds the transitioning Gerber.
        gl.activeTexture(gl.TEXTURE0 + slot);
        gl.bindTexture(gl.TEXTURE_2D, textures[slot]);
        if (slot === 3) gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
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
    guide = null;
    if (transition?.outgoing) hideModel();
    gl = loaded = geometryBuffer = null;
    canvas.classList.add('is-loading');
  });
  canvas.addEventListener('webglcontextrestored', load);
  function interrupt() {
    if (guide && !guide.held) {
      guide = null;
      schedule();
    }
    if (!transition) return;
    if (transition.waiting) {
      transition.interrupted = true;
      return;
    }
    if (transition.outgoing) return hideModel();
    transition.finish?.();
    transition = null;
    schedule();
  }
  function aimOrbit(point) {
    if (!visible || !selected || loaded !== selected || !gl || transition) return null;
    const rect = canvas.getBoundingClientRect();
    const { eye, fit } = boardView(selected.model, rect.width, rect.height);
    const k = fit * scale;
    if (!guide?.held || !guide.pivot) {
      const x = point.x - tx, y = point.y - ty;
      const hit = boardHit(geometryBuffer, pose, eye, k, x, y, focusPoint(pose, k, x, y));
      guide = orbitGuide(hit, point);
    }
    const handle = orbitHandle(guide.pivot, point, rect.width, rect.height, eye, k);
    if (guide.handle !== handle) {
      guide.handle = handle;
      schedule();
    }
    return handle;
  }
  function startDrag(point, useGuide = false) {
    interrupt();
    const rect = canvas.getBoundingClientRect();
    const { eye, fit } = boardView(selected.model, rect.width, rect.height);
    if (!useGuide || !guide?.held || !guide.pivot) {
      const hit = boardHit(loaded === selected && geometryBuffer, pose, eye, fit * scale, point.x - tx, point.y - ty);
      guide = orbitGuide(hit);
    }
    const active = guide, base = pose;
    active.begin();
    const pinned = pinPivot(active.hit, base, eye, fit * scale, tx, ty);
    schedule();
    return next => {
      if (guide !== active || !active.held) return;
      const [yaw, pitch, roll] = orbitAngles(point, next, active.handle, active.pivot);
      active.move(yaw, pitch, performance.now(), reduced.matches, roll);
      pose = turn(base, yaw, pitch, roll);
      return pinned(pose);
    };
  }
  canvas.addEventListener('keydown', event => {
    const delta = { ArrowLeft: [-24,0], ArrowRight: [24,0], ArrowUp: [0,-24], ArrowDown: [0,24] }[event.key];
    if (!delta || guide?.held || transition?.outgoing) return;
    event.preventDefault();
    event.stopPropagation();
    interrupt();
    pose = dragPose(pose, { x: 0, y: 0 })({ x: delta[0], y: delta[1] });
    schedule();
  });
  return {
    set(board, source) {
      if (board === selected && transition?.outgoing) {
        enterModel(source, canvas.getBoundingClientRect(), lastFrame);
        schedule();
        return;
      }
      lastFrame = guide = null;
      selected = board;
      canvas.hidden = false;
      canvas.classList.add('is-loading');
      pose = displayPose(board.model, 1, source?.back);
      transition = source;
      load();
    },
    showLayer, aimOrbit, startDrag, reset, interrupt,
    endDrag(cancelled) {
      if (!guide) return;
      if (cancelled || reduced.matches) guide = null;
      else guide.release(performance.now());
      schedule();
    },
    point(at) {
      if (!at && !pointer) return;
      pointer = at;
      // Pointer positions arrive in the adaptive cursor's animation frame.
      // Use that same frame when the camera has no pending redraw.
      if (guide?.held || frame) return;
      if (at) draw();
      else schedule();
    },
    zoom(factor, x, y) { scale = factor; tx = x; ty = y; schedule(); }
  };
}
