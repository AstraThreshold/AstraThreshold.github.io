import { boardControls } from './board-controls.js';
import { boardEditor } from './board-editor.js';
import { boardModel } from './board-model.js';
import { boardWidthMm, boardHeightMm } from './oled-grid.js';

// Inner layers are numbered by physical order, starting with L2 under the top.
// Model dimensions are width, height and maximum extent from the centre
// plane. Bare boards use a 1.6 mm display thickness where the files omit it.
const bare = (width, height) => [width, height, .8];
export const catalog = [
  { name: 'neuron', id: 'neuron', size: '30.28 × 22.62', layers: 4, info: 'ESP32 · K210', model: [30.257, 22.595, 1.67] },
  { name: '双路电机驱动板', en: 'Dual motor driver', id: 'foc', size: '41.28 × 64.90', layers: 4, info: 'FOC', model: [41.275, 64.897, 5.2], display: 'assets/boards/foc-display.webp' },
  { name: 'dreamView Core', id: 'dreamview', rev: '2.31', layers: 6, size: '44.45 × 28.25', model: bare(44.45, 28.25039) },
  { name: 'CoreBoard V2.01', id: 'coreboard', layers: 4, size: '45.40 × 27.81', model: bare(45.40225, 27.813) },
  { name: 'astra Core', id: 'astra', rev: '1.0', layers: 6, size: '36.45 × 26.29', model: [boardWidthMm, boardHeightMm, 3.69], cabinet: true },
  { name: 'OSD Screen Adapter', id: 'osd', rev: '0.1', layers: 4, info: '0.5 mm / 0.3 mm', model: bare(67.25, 91.602) },
  { name: 'dreamCore Basic', id: 'dreamcore', rev: '1.4', layers: 4, size: '40.13 × 29.97', model: bare(40.132, 29.972) },
  { name: 'ESP32 Computer', id: 'esp32', layers: 2, size: '117.60 × 118.20', model: bare(117.60048, 118.20042) },
  { name: 'at0m Pro', id: 'at0m', rev: '1.4', layers: 4, size: '28.96 × 18.29', model: bare(28.956, 18.288) },
  { name: 'Jlink Ultra', id: 'zhengui', rev: '9.5', layers: 4, size: '52.45 × 33.02', model: bare(52.451, 33.02) }
];

const asset = (board, view) => 'assets/boards/' + board.id + '-' + view + '.webp';
const number = n => String(n).padStart(2, '0');
export function views(board) {
  const inner = Array.from({ length: board.layers - 2 }, (_, i) => 'l' + (i + 2));
  return ['model', 'all', 'top', ...inner, 'back'];
}

// A slow or failed plot can skip the crossfade. The selected face still
// determines which way the assembly should point when returning to 3D.
export function layerSource(view, image, finish) {
  return { back: view === 'back', image: image?.complete && image.naturalWidth ? image : null, finish };
}

// Only the displayed plates, thumbnails and lightweight viewer meshes ship.
export function boardAssets() {
  return catalog.flatMap(board => [
    asset(board, 'model-mini'),
    ...(board.display ? [board.display] : []),
    ...views(board).filter(mode => mode !== 'model').map(mode => asset(board, mode)),
    asset(board, 'front-tex'), asset(board, 'reverse-tex'),
    ...(board.cabinet ? [] : ['assets/boards/' + board.id + '-mesh.json'])
  ]);
}

export function initBoards(language) {
  const section = document.getElementById('boards');
  const $ = selector => section.querySelector(selector);
  const book = $('.board-book');
  const viewport = $('.board-viewport');
  const art = $('.board-art');
  let image = art.querySelector('img');
  let pendingLayer;
  const index = $('.board-index');
  const choices = $('.board-views');
  const canvas = $('.board-model');
  const reset = $('[data-board-reset]');
  const prev = $('[data-board-prev]');
  const next = $('[data-board-next]');
  const zh = (cn, en) => language() === 'en' ? en : cn;
  const title = entry => zh(entry.name, entry.en || entry.name);
  const failed = new Set();
  let current = 0, view = views(catalog[0])[0];
  const model = boardModel(canvas, error => {
    console.warn('Switching to the layer overlay.', error);
    failed.add(catalog[current]);
    view = 'all';
    render();
  });
  const zoom = boardControls(viewport, art, model);
  reset.onclick = zoom.home;

  const thumbs = catalog.map((board, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    const tile = document.createElement('span');
    tile.className = 'board-art';
    const img = new Image();
    img.alt = '';
    img.loading = 'lazy';
    img.draggable = false;
    img.src = asset(board, 'model-mini') + new URL(import.meta.url).search;
    tile.append(img);
    button.append(tile);
    button.addEventListener('click', () => select(i));
    index.append(button);
    return button;
  });

  const updateEditor = boardEditor($('.board-stage'), thumbs, zh, select);

  function reveal() {
    const rect = thumbs[current].getBoundingClientRect();
    const strip = index.getBoundingClientRect();
    if (rect.left < strip.left || rect.right > strip.right) {
      index.scrollLeft += rect.left - strip.left + (rect.width - strip.width) / 2;
    }
  }

  // Decode off-screen so a slow or superseded request never replaces
  // the last usable drawing with an empty image.
  async function prepareLayer(board, mode, alt) {
    const src = asset(board, mode);
    const next = image.getAttribute('src') === src ? image : new Image();
    pendingLayer = next;
    next.draggable = false;
    next.alt = alt;
    if (next !== image) next.src = src;
    try {
      await next.decode();
    } catch (error) {
      if (pendingLayer !== next) return null;
      pendingLayer = null;
      console.warn('Could not load PCB layer.', error);
      if (image.dataset.board === board.id && canvas.hidden) view = image.dataset.view;
      else if (!failed.has(board)) view = 'model';
      else {
        // If both renderers failed, keep the board preview and allow a retry.
        const preview = thumbs[current].querySelector('img').cloneNode();
        preview.alt = title(board);
        art.replaceChildren(preview);
        art.hidden = false;
        delete viewport.dataset.view;
        return null;
      }
      render();
      return null;
    }
    if (pendingLayer !== next) return null;
    pendingLayer = null;
    if (next !== image) {
      next.dataset.board = board.id;
      next.dataset.view = mode;
      art.replaceChildren(next);
      image = next;
    }
    art.hidden = false;
    return image;
  }

  function render() {
    const board = catalog[current];
    const modes = views(board);
    const labels = {
      all: zh('叠层', 'Overlay'), top: zh('顶层', 'Top'), back: zh('底层', 'Bottom'),
      model: '3D'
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
      const layer = mode === 'top' ? 'Top Layer' : mode === 'back' ? 'Bottom Layer' : 'Mid ' + (i - 2);
      const label = labels[mode] || mode.toUpperCase();
      button.dataset.label = i < 2 ? '' : '[' + (i - 1) + ']';
      button.textContent = i < 2 ? label : button.dataset.label + ' ' + layer;
      button.dataset.short = mode === 'all' ? zh('叠层', 'All') : mode === 'back' ? zh('底层', 'Bot') : label;
      button.disabled = mode === 'model' && failed.has(board);
      button.title = button.disabled ? zh('当前无法载入三维模型', '3D view unavailable') :
        labels[mode] || zh('内层 ', 'Inner layer ') + mode.toUpperCase();
      button.setAttribute('aria-label', button.title);
      button.setAttribute('aria-pressed', String(mode === view));
      button.onclick = () => { view = mode; render(); };
      if (!button.parentElement) choices.append(button);
    });
    thumbs.forEach((button, i) => button.setAttribute('aria-pressed', String(i === current)));
    const isModel = view === 'model';
    updateEditor(board, current, view);
    canvas.setAttribute('aria-label', title(board) + zh(' 三维模型，左键或方向键旋转，按住 Shift 显示旋转球，右键拖动球心、箭头或圆弧旋转。松开 Shift 后右键平移，按住中键上下拖动缩放，双击重置', ' 3D model. Left-drag or use arrows to rotate. Hold Shift and right-drag the center, arrows or arcs of the rotation sphere. Release Shift to pan with the right button. Middle-drag vertically to zoom. Double-click to reset.'));
    const alt = [title(board), board.rev && 'Rev. ' + board.rev, labels[view] || view.toUpperCase()].filter(Boolean).join(' · ');
    if (viewport.dataset.board !== board.id || viewport.dataset.view !== view) {
      const previous = viewport.dataset.view;
      const fromLayer = viewport.dataset.board === board.id && previous !== 'model';
      pendingLayer = null;
      const plate = image.dataset.board === board.id ? image : null;
      const source = fromLayer && isModel ? layerSource(previous, plate?.dataset.view === previous ? plate : null, () => {
        art.hidden = true;
        zoom.reset();
      }) : null;
      viewport.dataset.board = board.id;
      viewport.dataset.view = view;
      art.hidden = isModel ? !source?.image : !plate;
      canvas.inert = !isModel;
      if (!fromLayer) zoom.reset();
      if (!isModel) return model.showLayer(board, prepareLayer(board, view, alt), view === 'back');
      // Keep the previous plate in place until the WebGL resources are ready.
      model.set(board, source);
    } else if (!isModel) (pendingLayer || image).alt = alt;
  }

  function select(i) {
    const target = (i + catalog.length) % catalog.length;
    if (target === current) return;
    current = target;
    const board = catalog[current];
    view = failed.has(board) ? 'all' : views(board)[0];
    render();
    reveal();
  }

  function updateLanguage() {
    for (const [control, cn, en] of [
      [prev, '上一件', 'Previous board'], [next, '下一件', 'Next board'],
      [$('[data-board-fit]'), '还原大小', 'Reset zoom'], [$('[data-board-in]'), '放大', 'Zoom in'],
      [$('[data-board-out]'), '缩小', 'Zoom out'], [choices, '视图', 'View'],
      [reset, '重置视角', 'Reset view'], [index, '选择作品', 'Select a board'],
      [$('[data-board-model]'), '三维视图', '3D view'], [$('[data-board-stack]'), '叠层', 'Overlay'],
      [$('[data-board-grid]'), '显示网格', 'Show grid'],
      [$('[data-layer-prev]'), '上一视图', 'Previous view'], [$('[data-layer-next]'), '下一视图', 'Next view']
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

  prev.onclick = () => select(current - 1);
  next.onclick = () => select(current + 1);
  book.addEventListener('keydown', event => {
    if (event.altKey || event.metaKey || event.ctrlKey || event.target.matches('input')) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      select(current + (event.key === 'ArrowRight' ? 1 : -1));
      if (index.contains(event.target)) thumbs[current].focus({ preventScroll: true });
    }
  });

  return { updateLanguage, point: model.point };
}
