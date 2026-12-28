// Menus and document tabs forward to the portfolio's existing controls.
export function boardEditor(stage, thumbs, zh, select) {
  const $ = selector => stage.querySelector(selector);
  const choices = $('.board-views');
  const grid = $('[data-board-grid]');
  const cube = $('[data-board-model]');
  const stack = $('[data-board-stack]');
  const popup = $('.board-popup');
  const menubar = $('.board-menubar');
  const strip = $('.board-docs');
  const closeDoc = $('[data-tool="close"]');
  const expand = $('[data-tool="expand"]');
  const minimize = $('[data-tool="min"]');
  let opener, board, current;

  const docs = thumbs.map((thumb, i) => {
    const doc = document.createElement('button');
    doc.type = 'button';
    doc.onclick = () => select(i);
    strip.append(doc);
    return doc;
  });
  function reveal(button) {
    const parent = button.parentElement;
    if (button.offsetLeft < parent.scrollLeft || button.offsetLeft + button.offsetWidth > parent.scrollLeft + parent.clientWidth) {
      parent.scrollLeft = button.offsetLeft - (parent.clientWidth - button.offsetWidth) / 2;
    }
  }
  new ResizeObserver(() => {
    if (!board || !strip.clientWidth) return;
    reveal(docs[current]);
    reveal(choices.querySelector('[aria-pressed="true"]'));
  }).observe(strip);
  function collapse(value) {
    stage.classList.toggle('is-minimized', value);
    minimize.title = value ? 'Restore' : 'Minimize';
    minimize.setAttribute('aria-label', minimize.title);
    if (!value) reveal(docs[current]);
  }
  minimize.onclick = () => collapse(!stage.classList.contains('is-minimized'));
  expand.onclick = () => {
    collapse(false);
    expand.setAttribute('aria-pressed', String(stage.classList.toggle('hide-panels')));
  };
  // Closing a tab only removes it from the open documents list. The thumbnail
  // and Projects panel always open the board again.
  closeDoc.onclick = () => {
    docs[current].hidden = true;
    const next = docs.findIndex((doc, i) => i > current && !doc.hidden);
    select(next === -1 ? docs.findLastIndex(doc => !doc.hidden) : next);
  };
  $('[data-tool="prev"]').onclick = () => select(current - 1);
  $('[data-tool="next"]').onclick = () => select(current + 1);
  $('[data-tool="fit"]').onclick = () => $('[data-board-fit]').click();
  cube.onclick = () => choices.querySelector('[data-view="model"]').click();
  stack.onclick = () => choices.querySelector('[data-view="all"]').click();
  grid.onclick = () => grid.setAttribute('aria-pressed', String(stage.classList.toggle('show-grid')));

  function step(direction, focus = false) {
    const buttons = [...choices.querySelectorAll(':enabled')];
    const selected = buttons.findIndex(b => b.getAttribute('aria-pressed') === 'true');
    const target = buttons[(selected + direction + buttons.length) % buttons.length];
    target.click();
    if (focus) target.focus({ preventScroll: true });
  }
  $('[data-layer-prev]').onclick = () => step(-1);
  $('[data-layer-next]').onclick = () => step(1);
  choices.addEventListener('keydown', event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    event.stopPropagation();
    step(event.key === 'ArrowRight' ? 1 : -1, true);
  });

  function close(restore = false) {
    if (!opener) return;
    opener.setAttribute('aria-expanded', 'false');
    popup.hidden = true;
    if (restore) opener.focus({ preventScroll: true });
    opener = null;
  }

  function row(label, hint, control) {
    const item = document.createElement(control ? 'button' : 'div');
    const key = document.createElement('span');
    key.textContent = hint;
    item.append(label, key);
    if (control) {
      item.type = 'button';
      item.disabled = control.disabled;
      if (control.getAttribute('aria-pressed') === 'true') item.classList.add('is-current');
      item.onclick = () => { close(true); control.click(); };
    }
    popup.append(item);
    return item;
  }

  function projectList(menu) {
    const search = document.createElement('input');
    if (menu === 'search') {
      search.type = 'search';
      search.placeholder = 'Search';
      search.setAttribute('aria-label', 'Search');
      popup.append(search);
    }
    const rows = thumbs.map((thumb, i) => {
      const entry = row(thumb.title + '.PcbDoc', String(i + 1).padStart(2, '0'), thumb);
      entry.hidden = menu === 'window' && docs[i].hidden;
      return entry;
    });
    search.oninput = () => {
      const term = search.value.trim().toLowerCase();
      rows.forEach(item => { item.hidden = !item.textContent.toLowerCase().includes(term); });
    };
    search.onkeydown = event => {
      if (event.key === 'Enter') rows.find(item => !item.hidden)?.click();
    };
  }

  function fill(menu) {
    switch (menu) {
      case 'project': case 'window': case 'search':
        projectList(menu);
        break;
      case 'file':
        row('Open Project', '', $('.board-quick [data-menu]'));
        row('Close Document', '', closeDoc);
        break;
      case 'layers':
        for (const tab of choices.children) row(tab.title, tab.dataset.label, tab);
        break;
      case 'tools':
        row(cube.title, '3D', cube);
        row(stack.title, '2D', stack);
        row(grid.title, '', grid);
        break;
      case 'view':
        for (const [name, hint] of [['in', '+'], ['out', '-'], ['fit', '100%'], ['reset', 'Home'], ['grid', '']]) {
          const control = $('[data-board-' + name + ']');
          row(control.title, hint, control);
        }
        break;
      case 'panels':
        for (const side of stage.querySelectorAll('.board-dock button')) row(side.textContent, '', side);
        break;
      case 'info':
        row('PCB', thumbs[current].title);
        row('Board Size', board.size + ' mm');
        row('Copper Layers', board.layers);
        if (board.rev) row('Revision', board.rev);
        break;
      case 'help':
        row(zh('旋转', 'Rotate'), zh('左键拖动', 'Left-drag'));
        row(zh('旋转球', 'Orbit'), zh('Shift + 右键拖动', 'Shift + right-drag'));
        row(zh('平移', 'Pan'), zh('右键拖动', 'Right-drag'));
        row(zh('缩放', 'Zoom'), zh('中键上下拖动', 'Middle-drag'));
        row(zh('重置视角', 'Reset view'), zh('双击 / Home', 'Double-click / Home'));
        break;
    }
  }

  function open(button, keyboard) {
    close();
    collapse(false);
    opener = button;
    opener.setAttribute('aria-expanded', 'true');
    popup.replaceChildren();
    fill(button.dataset.menu);
    const up = button.offsetWidth ? button.closest('.board-status') : $('.board-status');
    const side = up ? null : button.closest('.board-dock');
    const origin = stage.getBoundingClientRect();
    const rect = (up || button).getBoundingClientRect();
    const left = up ? rect.right - 232 : side?.classList.contains('board-dock-right') ? rect.left - 232 : side ? rect.right : rect.left;
    popup.style.setProperty('--menu-x', left - origin.left + 'px');
    popup.style.top = up ? '' : (side ? side.offsetTop : rect.bottom - origin.top) + 'px';
    popup.style.bottom = up ? stage.clientHeight - up.offsetTop + 'px' : '';
    popup.hidden = false;
    popup.scrollTop = 0;
    const focus = popup.querySelector('input') || (keyboard && popup.querySelector('button:enabled:not([hidden])'));
    if (focus) focus.focus({ preventScroll: true });
  }

  for (const menu of stage.querySelectorAll('[data-menu]')) {
    menu.setAttribute('aria-controls', popup.id);
    menu.setAttribute('aria-expanded', 'false');
    menu.onclick = event => opener === menu ? close() : open(menu, !event.detail);
    menu.onpointerenter = event => {
      if (event.pointerType === 'mouse' && opener && menu !== opener && opener.parentNode === menubar && menu.parentNode === menubar) open(menu);
    };
    menu.onkeydown = event => {
      if (event.key !== 'ArrowDown') return;
      event.preventDefault();
      event.stopPropagation();
      open(menu, true);
    };
  }
  stage.addEventListener('keydown', event => {
    if (!opener) return;
    if (event.key === 'Escape') {
      close(true);
    } else if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
      const items = [...popup.querySelectorAll('button:enabled:not([hidden])')];
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      items[(items.indexOf(event.target) + delta + items.length) % items.length]?.focus();
    } else if (['ArrowLeft', 'ArrowRight'].includes(event.key) && !event.target.matches('input')) {
      const bar = [...menubar.querySelectorAll(':scope > [data-menu]')].filter(item => item.offsetWidth);
      const delta = event.key === 'ArrowRight' ? 1 : -1;
      const next = bar[(bar.indexOf(opener) + delta + bar.length) % bar.length];
      next.focus({ preventScroll: true });
      open(next, true);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  });
  for (const type of ['pointerdown', 'focusin']) document.addEventListener(type, event => {
    if (opener && !popup.contains(event.target) && !event.target.closest('.board-stage [data-menu]')) close();
  });
  window.addEventListener('blur', () => close());

  return function update(entry, position, view) {
    close();
    board = entry;
    current = position;
    docs[current].hidden = false;
    docs.forEach((doc, i) => {
      doc.textContent = thumbs[i].title + '.PcbDoc';
      doc.setAttribute('aria-pressed', String(current === i));
    });
    closeDoc.disabled = docs.filter(doc => !doc.hidden).length < 2;
    collapse(false);
    const model = view === 'model';
    $('.board-filename').textContent = thumbs[current].title + '.PrjPcb';
    $('.board-layout').textContent = model ? '3D Layout' : '2D Layout';
    $('[data-view-hint]').textContent = model ?
      zh('左键或 Shift + 右键旋转 · 右键平移 · 中键缩放', 'Left or Shift + right to rotate · Right to pan · Middle to zoom') :
      zh('右键平移 · 中键缩放 · 双击放大或还原', 'Right to pan · Middle to zoom · Double-click to zoom or fit');
    $('[data-orbit-hint]').textContent = zh('右键拖动 · 球心自由旋转 · 箭头单轴旋转 · 圆弧绕 Z 轴旋转', 'Right-drag the center to orbit, arrows to tilt, arcs to roll');
    cube.disabled = choices.firstElementChild.disabled;
    cube.setAttribute('aria-pressed', String(model));
    stack.setAttribute('aria-pressed', String(view === 'all'));
    $('.board-layerbar').dataset.layer = view;
    reveal(choices.querySelector('[aria-pressed="true"]'));
    for (const button of stage.querySelectorAll('button[aria-label]:not([title])')) button.title = button.getAttribute('aria-label');
  };
}
