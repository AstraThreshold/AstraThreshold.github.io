import { boardModel } from './board-model.js';

// Inner layers are numbered by physical order, starting with L2 under the top.
// Model dimensions are width, height and maximum extent from the centre
// plane. Bare boards use a 1.6 mm display thickness where the files omit it.
const bare = (width, height) => [width, height, .8];
export const catalog = [
  { name: 'neuron', id: 'neuron', size: '30.28 × 22.62', layers: 4, info: 'ESP32 · K210', model: [30.257, 22.595, 1.67], initial: 'model' },
  { name: '双路电机驱动板', en: 'Dual motor driver', id: 'foc', size: '41.28 × 64.90', layers: 4, info: 'FOC', model: [41.275, 64.897, 5.2], photo: true },
  { name: 'dreamView Core', id: 'dreamview', rev: '2.31', layers: 6, size: '44.45 × 28.25', model: bare(44.45, 28.25039) },
  { name: 'CoreBoard V2.01', id: 'coreboard', layers: 4, size: '45.40 × 27.81', model: bare(45.40225, 27.813) },
  { name: 'astra Core', id: 'astra', rev: '1.0', layers: 6, size: '36.45 × 26.29', model: bare(36.449, 26.289) },
  { name: 'OSD Screen Adapter', id: 'osd', rev: '0.1', layers: 4, info: '0.5 mm / 0.3 mm', frame: [2322, 3160, 4, 815, 2314, 898], model: bare(67.25, 91.602) },
  { name: 'dreamCore Basic', id: 'dreamcore', rev: '1.4', layers: 4, size: '40.13 × 29.97', model: bare(40.132, 29.972) },
  { name: 'ESP32 Computer', id: 'esp32', layers: 2, size: '117.60 × 118.20', model: bare(117.60048, 118.20042) },
  { name: 'at0m Pro', id: 'at0m', rev: '1.4', layers: 4, size: '28.96 × 18.29', model: bare(28.956, 18.288) },
  { name: 'Jlink Ultra', id: 'zhengui', rev: '9.5', layers: 4, size: '52.45 × 33.02', model: bare(52.451, 33.02) }
];

const asset = (board, view) => 'assets/boards/' + board.id + '-' + view + '.webp';
const number = n => String(n).padStart(2, '0');
export function views(board) {
  const inner = Array.from({ length: board.layers - 2 }, (_, i) => 'l' + (i + 2));
  const modes = ['all', 'top', ...inner, 'back'];
  if (board.model) modes.push('model');
  if (board.photo) modes.push('photo');
  return modes;
}

// Only the displayed plates, thumbnails and lightweight viewer meshes ship.
export function boardAssets() {
  return catalog.flatMap(board => [
    asset(board, 'all-mini'),
    ...views(board).filter(mode => mode !== 'model').map(mode => asset(board, mode)),
    ...(board.model ? [
      asset(board, 'front-tex'), asset(board, 'reverse-tex'), 'assets/boards/' + board.id + '-mesh.json'
    ] : [])
  ]);
}

function frame(art, bounds) {
  art.classList.toggle('is-framed', !!bounds);
  if (!bounds) return;
  const [width, height, x, y, w, h, radius = '0'] = bounds;
  art.style.setProperty('--ratio', w / h);
  art.style.setProperty('--corners', radius);
  art.style.setProperty('--width', width / w * 100 + '%');
  art.style.setProperty('--left', -x / w * 100 + '%');
  art.style.setProperty('--top', -y / h * 100 + '%');
}

export function initBoards(language) {
  const section = document.getElementById('boards');
  const $ = selector => section.querySelector(selector);
  const book = $('.board-book');
  const dialog = $('.board-dialog');
  const viewport = $('.board-viewport');
  const art = $('.board-art');
  const image = art.querySelector('img');
  const index = $('.board-index');
  const choices = $('.board-views');
  const canvas = $('.board-model');
  const reset = $('[data-board-reset]');
  const open = $('[data-board-open]');
  const close = $('[data-board-close]');
  const prev = $('[data-board-prev]');
  const next = $('[data-board-next]');
  const zh = (cn, en) => language() === 'en' ? en : cn;
  const title = entry => zh(entry.name, entry.en || entry.name);
  const failed = new Set();
  let current = 0, view = catalog[0].initial;
  const model = boardModel(canvas, error => {
    console.warn('Switching to the layer overlay.', error);
    failed.add(catalog[current]);
    view = 'all';
    render();
  });
  const zoom = initZoom(viewport, art, dialog, canvas, model);
  reset.onclick = () => { model.reset(); zoom.reset(); };

  const thumbs = catalog.map((board, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    const tile = document.createElement('span');
    tile.className = 'board-art';
    const img = new Image();
    img.alt = '';
    img.loading = 'lazy';
    img.draggable = false;
    img.src = asset(board, 'all-mini');
    frame(tile, board.frame);
    tile.append(img);
    button.append(tile);
    button.addEventListener('click', () => select(i));
    index.append(button);
    return button;
  });

  function reveal() {
    const rect = thumbs[current].getBoundingClientRect();
    const strip = index.getBoundingClientRect();
    if (rect.left < strip.left || rect.right > strip.right) {
      index.scrollLeft += rect.left - strip.left + (rect.width - strip.width) / 2;
    }
  }

  function render() {
    const board = catalog[current];
    const modes = views(board);
    const labels = {
      all: zh('叠层', 'Overlay'), top: zh('顶层', 'Top'), back: zh('底层', 'Bottom'),
      model: '3D', photo: zh('实拍', 'Photo')
    };
    $('.board-count').textContent = number(current + 1) + ' / ' + number(catalog.length);
    $('.board-name').textContent = title(board);
    const specs = [
      board.info, board.rev && 'Rev. ' + board.rev,
      zh(board.layers + ' 层', board.layers + ' layers'), board.size && board.size + ' mm'
    ].filter(Boolean);
    $('.board-specs').replaceChildren(...specs.map(spec => {
      const part = document.createElement('span');
      part.textContent = spec;
      return part;
    }));

    // Reuse controls so a layer change keeps keyboard focus.
    while (choices.childElementCount > modes.length) choices.lastElementChild.remove();
    modes.forEach((mode, i) => {
      const button = choices.children[i] || document.createElement('button');
      button.type = 'button';
      button.dataset.view = mode;
      button.textContent = labels[mode] || mode.toUpperCase();
      button.disabled = mode === 'model' && failed.has(board);
      button.title = button.disabled ? zh('当前无法载入三维模型', '3D view unavailable') :
        labels[mode] || zh('内层 ', 'Inner layer ') + mode.toUpperCase();
      button.setAttribute('aria-pressed', String(mode === view));
      button.onclick = () => { view = mode; render(); };
      if (!button.parentElement) choices.append(button);
    });
    thumbs.forEach((button, i) => button.setAttribute('aria-pressed', String(i === current)));
    const isModel = view === 'model';
    art.hidden = isModel;
    reset.hidden = !isModel;
    reset.querySelector('span').textContent = zh('拖动旋转', 'Drag to rotate');
    canvas.setAttribute('aria-label', title(board) + zh(' 三维模型，拖动或用方向键旋转', ' 3D model. Drag or use arrow keys to rotate.'));
    if (viewport.dataset.board !== board.id || viewport.dataset.view !== view) {
      const sameStack = viewport.dataset.board === board.id &&
        !['photo','model'].includes(view) && !['photo','model'].includes(viewport.dataset.view);
      viewport.dataset.board = board.id;
      viewport.dataset.view = view;
      if (!sameStack) zoom.reset();
      model.set(isModel ? board : null);
    }
    if (isModel) return;
    const source = asset(board, view);
    image.alt = [title(board), board.rev && 'Rev. ' + board.rev, labels[view] || view.toUpperCase()].filter(Boolean).join(' · ');
    if (image.getAttribute('src') !== source) {
      frame(art, !dialog.open && board.frame);
      art.classList.add('is-loading');
      image.src = source;
    }
  }

  function select(i) {
    const target = (i + catalog.length) % catalog.length;
    if (target === current) return;
    current = target;
    const board = catalog[current];
    view = failed.has(board) ? 'all' : board.initial || 'all';
    render();
    if (!dialog.open) reveal();
  }

  function updateLanguage() {
    for (const [control, cn, en] of [
      [prev, '上一件', 'Previous board'], [next, '下一件', 'Next board'],
      [open, '放大查看', 'Enlarge board'], [close, '关闭大图', 'Close viewer'],
      [$('[data-board-fit]'), '还原大小', 'Reset zoom'], [$('[data-board-in]'), '放大', 'Zoom in'],
      [$('[data-board-out]'), '缩小', 'Zoom out'], [choices, '视图', 'View'],
      [reset, '重置三维视角', 'Reset 3D orientation'], [index, '选择作品', 'Select a board']
    ]) {
      control.setAttribute('aria-label', zh(cn, en));
      if (control.tagName === 'BUTTON') control.title = zh(cn, en);
    }
    thumbs.forEach((button, i) => {
      button.title = title(catalog[i]);
      button.setAttribute('aria-label', button.title);
    });
    render();
  }

  image.addEventListener('load', () => art.classList.remove('is-loading'));
  image.addEventListener('error', () => art.classList.remove('is-loading'));
  prev.onclick = () => select(current - 1);
  next.onclick = () => select(current + 1);
  book.addEventListener('keydown', event => {
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      select(current + (event.key === 'ArrowRight' ? 1 : -1));
      if (index.contains(event.target)) thumbs[current].focus({ preventScroll: true });
    }
  });

  // Reuse the same plate in the top layer so closing preserves the chosen
  // layer, model orientation and the page's reading position.
  function expand() {
    if (dialog.open) return;
    section.style.height = section.offsetHeight + 'px';
    frame(art, null);
    dialog.append(book);
    dialog.showModal();
    close.focus({ preventScroll: true });
  }
  open.onclick = expand;
  viewport.addEventListener('click', () => { if (canvas.hidden) expand(); });
  close.onclick = () => dialog.close();
  dialog.addEventListener('close', () => {
    zoom.reset();
    frame(art, catalog[current].frame);
    section.prepend(book);
    section.style.height = '';
    open.focus({ preventScroll: true });
    reveal();
  });
  return { updateLanguage };
}

function initZoom(viewport, art, dialog, canvas, model) {
  const controls = viewport.parentElement;
  const plus = controls.querySelector('[data-board-in]');
  const minus = controls.querySelector('[data-board-out]');
  const fit = controls.querySelector('[data-board-fit]');
  const pointers = new Map();
  let rotate;
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  let scale = 1, x = 0, y = 0;

  function draw() {
    const target = canvas.hidden ? art : canvas;
    const limitX = Math.max(0, (scale * target.offsetWidth - viewport.clientWidth) / 2);
    const limitY = Math.max(0, (scale * target.offsetHeight - viewport.clientHeight) / 2);
    x = clamp(x, -limitX, limitX);
    y = clamp(y, -limitY, limitY);
    art.style.transform = scale === 1 ? '' : 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')';
    model.zoom(scale, x, y);
    viewport.classList.toggle('is-zoomed', scale > 1);
    fit.textContent = Math.round(scale * 100) + '%';
    minus.disabled = scale === 1;
    plus.disabled = scale === 6;
  }

  // Coordinates are relative to the viewport centre. Keep the copper under
  // the pointer (or the midpoint of the two fingers) fixed while scaling.
  function magnify(factor, from = { x: 0, y: 0 }, to = from) {
    const value = clamp(scale * factor, 1, 6);
    x = to.x + (x - from.x) * value / scale;
    y = to.y + (y - from.y) * value / scale;
    scale = value;
    draw();
  }
  function reset() {
    pointers.clear();
    rotate = null;
    scale = 1;
    x = y = 0;
    draw();
  }
  function point(event) {
    const r = viewport.getBoundingClientRect();
    return { x: event.clientX - r.left - r.width / 2, y: event.clientY - r.top - r.height / 2 };
  }
  function gesture() {
    const [a, b] = pointers.values();
    if (!b) return { ...a, distance: 1 };
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
  }

  fit.onclick = reset;
  plus.onclick = () => magnify(1.5);
  minus.onclick = () => magnify(1 / 1.5);
  viewport.addEventListener('wheel', event => {
    if (!dialog.open) return;
    event.preventDefault();
    magnify(Math.exp(-event.deltaY * (event.deltaMode ? .08 : .0025)), point(event));
  }, { passive: false });
  viewport.addEventListener('dblclick', event => {
    if (!canvas.hidden) { model.reset(); reset(); }
    else if (dialog.open) scale === 1 ? magnify(2, point(event)) : reset();
  });
  viewport.addEventListener('pointerdown', event => {
    if ((!dialog.open && canvas.hidden) || event.button !== 0 || pointers.size >= 2) return;
    viewport.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, point(event));
    rotate = !canvas.hidden && pointers.size === 1 && !event.shiftKey ? model.startDrag(point(event)) : null;
  });
  viewport.addEventListener('pointermove', event => {
    if (!pointers.has(event.pointerId)) return;
    const from = gesture();
    pointers.set(event.pointerId, point(event));
    const to = gesture();
    if (rotate) rotate(to);
    else if (dialog.open) magnify(to.distance / from.distance, from, to);
  });
  viewport.addEventListener('lostpointercapture', event => {
    if (!pointers.delete(event.pointerId)) return;
    rotate = !canvas.hidden && pointers.size === 1 ? model.startDrag(gesture()) : null;
  });
  dialog.addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === '+' || event.key === '=') plus.click();
    if (event.key === '-') minus.click();
    if (event.key === '0') reset();
  });
  new ResizeObserver(() => { if (dialog.open) draw(); }).observe(viewport);
  reset();
  return { reset };
}
