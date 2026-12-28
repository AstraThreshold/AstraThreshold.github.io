// The camera offsets and input positions are CSS pixels relative to the
// centre. This also keeps middle-drag and touch zoom independent of DPR.
export function zoomAt({ scale, x, y }, next, from, to = from) {
  return {
    scale: next,
    x: to.x + (x - from.x) * next / scale,
    y: to.y + (y - from.y) * next / scale
  };
}

export function boardControls(viewport, art, model) {
  const stage = viewport.parentElement;
  const plus = stage.querySelector('[data-board-in]');
  const minus = stage.querySelector('[data-board-out]');
  const fit = stage.querySelector('[data-board-fit]');
  const pointers = new Map();
  const centre = { x: 0, y: 0 };
  const is3D = () => viewport.dataset.view === 'model';
  const minZoom = .4;
  const preventMenu = event => event.preventDefault();
  const maxZoom = 6;
  let camera, rotate, anchor, button, mouse;

  function draw() {
    const { scale, x, y } = camera;
    art.style.transform = is3D() || (scale === 1 && !x && !y) ? '' : 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')';
    model.zoom(scale, x, y);
    viewport.classList.toggle('is-zoomed', scale > 1);
    const label = Math.round(scale * 100) + '%';
    if (fit.textContent !== label) fit.textContent = label;
    if (minus.disabled !== (scale <= minZoom)) minus.disabled = scale <= minZoom;
    if (plus.disabled !== (scale >= maxZoom)) plus.disabled = scale >= maxZoom;
  }

  function magnify(factor, from = centre, to = from) {
    if (!pointers.size) dismissOrbit();
    model.interrupt();
    const scale = Math.max(minZoom, Math.min(maxZoom, camera.scale * factor));
    camera = zoomAt(camera, scale, from, to);
    draw();
  }

  function point(event) {
    const rect = viewport.getBoundingClientRect();
    return { x: event.clientX - rect.left - rect.width / 2, y: event.clientY - rect.top - rect.height / 2 };
  }
  function pair() {
    const [a, b] = pointers.values();
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
  }

  function aimOrbit(at) {
    const handle = model.aimOrbit(at);
    if (handle && viewport.dataset.orbit !== handle) viewport.dataset.orbit = handle;
    return Boolean(handle);
  }
  function dismissOrbit() {
    if (!viewport.dataset.orbit) return;
    viewport.removeAttribute('data-orbit');
    model.endDrag(true);
  }
  function shiftMode(shift, at) {
    if (!is3D()) return;
    if (!pointers.size) {
      if (shift) aimOrbit(at);
      else dismissOrbit();
    } else if (button === 2 && shift !== Boolean(rotate)) {
      // Switching between pan and rotation mid-drag starts at the last
      // pointer position and the current camera, so neither can jump.
      if (shift) {
        const guided = aimOrbit(at);
        rotate = model.startDrag(at, guided);
      } else {
        model.endDrag(true);
        viewport.removeAttribute('data-orbit');
        rotate = null;
      }
      viewport.dataset.gesture = rotate ? 'rotate' : 'pan';
    }
  }
  function end(id, cancelled = false, keepOrbit = false) {
    if (!pointers.delete(id)) return;
    if (viewport.hasPointerCapture(id)) viewport.releasePointerCapture(id);
    if (rotate && !keepOrbit) model.endDrag(cancelled);
    if (!keepOrbit) viewport.removeAttribute('data-orbit');
    rotate = null;
    if (pointers.size) {
      if (is3D()) rotate = model.startDrag(pointers.values().next().value);
      viewport.dataset.gesture = rotate ? 'rotate' : 'pan';
    } else {
      // Windows may dispatch contextmenu just after pointerup, on a different
      // element if the right drag ended outside the canvas.
      if (button === 2) setTimeout(() => document.removeEventListener('contextmenu', preventMenu, true), 0);
      viewport.removeAttribute('data-gesture');
    }
  }
  function cancel() {
    for (const id of pointers.keys()) end(id, true);
    viewport.removeAttribute('data-orbit');
    model.endDrag(true);
  }
  function reset() {
    cancel();
    camera = { scale: 1, ...centre };
    draw();
  }
  function home() {
    model.reset();
    reset();
  }

  fit.onclick = reset;
  plus.onclick = () => magnify(1.5);
  minus.onclick = () => magnify(1 / 1.5);
  viewport.addEventListener('dblclick', event => {
    if (event.shiftKey && is3D()) return;
    if (is3D()) home();
    else if (camera.scale === 1 && !camera.x && !camera.y) magnify(2, point(event));
    else reset();
  });
  // Suppress the native context menu and auto-scroll only on the drawing.
  viewport.addEventListener('contextmenu', preventMenu);
  for (const type of ['mousedown', 'auxclick']) viewport.addEventListener(type, event => {
    if (event.button === 1 || (is3D() && event.button === 2)) event.preventDefault();
  });
  function hover(event) {
    if (event.pointerType !== 'mouse') return;
    mouse = event;
    if (!event.buttons && !pointers.size && (event.shiftKey || viewport.dataset.orbit)) {
      shiftMode(event.shiftKey, point(event));
    }
  }
  viewport.addEventListener('pointerenter', hover);
  viewport.addEventListener('pointerleave', event => {
    if (event.pointerType !== 'mouse' || pointers.size) return;
    mouse = null;
    dismissOrbit();
  });
  // The board need not have keyboard focus. Only a hovering mouse or an
  // active right drag can engage this shortcut.
  for (const type of ['keydown', 'keyup']) window.addEventListener(type, event => {
    if (event.key !== 'Shift' || event.repeat || !mouse) return;
    shiftMode(event.shiftKey, pointers.get(mouse.pointerId) || point(mouse));
  });
  viewport.addEventListener('pointerdown', event => {
    if (event.button > 2 || pointers.size >= 2) return;
    if (pointers.size && (event.pointerType !== 'touch' || button !== 0)) return;
    if (event.button) event.preventDefault();
    model.interrupt();
    viewport.setPointerCapture(event.pointerId);
    const p = point(event);
    if (event.pointerType === 'mouse') mouse = event;
    const shift = event.pointerType === 'mouse' && event.shiftKey && is3D() && event.button !== 1;
    if (!shift) dismissOrbit();
    pointers.set(event.pointerId, p);
    if (pointers.size === 2) {
      model.endDrag(true);
      rotate = null;
      viewport.dataset.gesture = 'pinch';
      return;
    }
    button = event.button;
    if (button === 2) document.addEventListener('contextmenu', preventMenu, true);
    anchor = p;
    if (is3D() && (button === 0 || shift)) rotate = model.startDrag(p, shift && aimOrbit(p));
    viewport.dataset.gesture = rotate ? 'rotate' : button === 1 ? 'zoom' : 'pan';
  });
  viewport.addEventListener('pointermove', event => {
    const id = event.pointerId;
    if (!pointers.has(id)) return hover(event);
    if (event.pointerType === 'mouse' && !(event.buttons & [1, 4, 2][button])) return end(id);
    const from = pointers.size === 2 ? pair() : pointers.get(id);
    const next = point(event);
    if (event.pointerType === 'mouse') {
      mouse = event;
      shiftMode(event.shiftKey, from);
    }
    pointers.set(id, next);
    if (pointers.size === 2) {
      const to = pair();
      magnify(to.distance / from.distance, from, to);
    } else if (rotate) {
      Object.assign(camera, rotate(next));
      model.zoom(camera.scale, camera.x, camera.y);
    } else if (button === 1) {
      magnify(Math.exp((from.y - next.y) * .009), anchor);
    } else if (is3D() || button === 2 || camera.scale > 1) {
      // Move the projected image one pixel per pointer pixel, including at 1:1.
      camera.x += next.x - from.x;
      camera.y += next.y - from.y;
      draw();
    }
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    viewport.addEventListener(type, event => {
      if (!pointers.has(event.pointerId)) return;
      const keep = type === 'pointerup' && event.shiftKey && viewport.dataset.orbit;
      end(event.pointerId, type !== 'pointerup', keep);
      if (keep) hover(event);
    });
  }
  window.addEventListener('blur', () => { mouse = null; cancel(); });
  viewport.addEventListener('wheel', event => {
    if (!pointers.size || button !== 1) return;
    event.preventDefault();
    magnify(Math.exp(-event.deltaY * (event.deltaMode ? .08 : .0025)), anchor);
  }, { passive: false });
  stage.addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.target.matches('input')) return;
    switch (event.key) {
      case '+': case '=': plus.click(); break;
      case '-': minus.click(); break;
      case 'Home': case '0': home(); break;
      default: return;
    }
    event.preventDefault();
  });
  reset();
  return { reset, home };
}
