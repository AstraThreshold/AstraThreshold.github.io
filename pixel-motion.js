const face = '700 16px "WoooLAB Pixel"';
const tick = 45;
// Heights in cells, with one pose per tick. Adjacent columns stay connected.
const jump = [1, 2, 3, 3, 2, 1];
const returnJump = [1, 2, 2, 1];
const twinkle = [2, 5, 7, 8, 8, 8, 8, 7, 5, 2];
const pop = [0, 2, 3, 3, 2, 2, 2, 2, 2, 2, 1, 0];
const star = [
  '...#...',
  '...#...',
  '..###..',
  '#######',
  '..###..',
  '...#...',
  '...#...'
];
const envelope = [
  '###########',
  '#..#####..#',
  '##..###..##',
  '###..#..###',
  '####...####',
  '###########',
  '###########'
];
const check = [
  '.........##',
  '........###',
  '.......###.',
  '##....###..',
  '###..###...',
  '.######....',
  '..####.....',
  '...##......'
];

// At 16px, every occupied cell in the original font is exactly one sample.
// Keep the glyph index so CSS letter-spacing is applied between letters only.
function readPixels(text) {
  const mask = document.createElement('canvas');
  mask.height = 16;
  const ctx = mask.getContext('2d');
  if (!ctx) return;
  ctx.font = face;
  const width = Math.round(ctx.measureText(text).width);
  if (!width || width > mask.width) return;
  ctx.fillText(text, 0, 13);
  let data;
  try { data = ctx.getImageData(0, 0, width, 16).data; }
  catch { return; } // Some browsers block canvas readback.
  const glyphs = [];
  let start = 0;
  for (const [index, letter] of [...text].entries()) {
    const advance = Math.round(ctx.measureText(letter).width);
    const widthInCells = advance - 1; // The final column is the side bearing.
    const cells = [];
    for (let x = 0; x < widthInCells; x++) {
      for (let y = 0; y < 16; y++) {
        const alpha = (y * width + start + x) * 4 + 3;
        if (data[alpha] < 128) continue;
        const foot = y >= 10 && (y === 15 || data[alpha + width * 4] < 128);
        cells.push({ x, y, foot });
      }
    }
    if (!cells.length && letter !== ' ') return;
    glyphs.push({ letter, index, start, width: widthInCells, cells });
    start += advance;
  }
  return { glyphs, at: text.indexOf('@') };
}

function animate(element, { glyphs, at }, copied, finish) {
  const style = getComputedStyle(element);
  const size = parseFloat(style.fontSize);
  const gap = parseFloat(style.letterSpacing) || 0;
  const box = element.getBoundingClientRect();
  if (!box.width || box.height > 1.5 * size) return;
  const canvas = document.createElement('canvas');
  const scale = Math.min(devicePixelRatio, 3);
  const cell = size / 16;
  const top = (box.height - size) / 2 + 10 * cell;
  // Extra rows for the envelope and four columns past the full stop for its star.
  canvas.width = Math.round((box.width + 4 * cell) * scale);
  canvas.height = Math.round((box.height + 10 * cell) * scale);
  canvas.className = 'pixel-wave';
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const ink = style.getPropertyValue('--ink').trim();
  const signal = style.getPropertyValue('--signal').trim();
  const accent = style.getPropertyValue('--accent').trim();
  const reach = Math.max(at, glyphs.length - 1 - at);
  const arc = copied ? returnJump : jump;
  const letters = glyphs.map(({ letter, index, start, width, cells }) => {
    const distance = Math.abs(index - at);
    const delay = at < 0 ? index * 2 : copied ? reach - distance : distance * 2;
    const dot = at < 0 && letter === '.';
    const mail = index === at;
    const left = start * cell + index * gap;
    // Stagger only the wide letters. Keep i, l and the short copy animation whole.
    const stagger = !copied && !mail && width >= 7;
    const blocks = cells.map(({ x, y, foot }) => ({
      x: left + x * cell, y, trail: foot && x % 2 === 0,
      lag: stagger && (index < at ? x < width / 2 : x >= width / 2) ? 1 : 0,
      shade: y + ((x + y) % 2) * 3
    }));
    return { left, delay, dot, mail, blocks };
  });
  const end = Math.max(...letters.map(({ delay, mail, dot }) =>
    delay + (mail ? pop.length : dot ? twinkle.length : arc.length + 1)));

  function pixel(x, y, color) {
    const px = x * scale, py = (top + y * cell) * scale;
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(px), Math.round(py),
      Math.round(px + cell * scale) - Math.round(px),
      Math.round(py + cell * scale) - Math.round(py));
  }
  function sprite(rows, left, y) {
    rows.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) {
        if (row[i] === '#') pixel(left + i * cell, y + j, signal);
      }
    });
  }

  // Use a two-color dither instead of interpolating the colors between poses.
  function paint(step) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const { left, delay, dot, mail, blocks } of letters) {
      const age = step - delay;
      if (dot && age >= 2 && age < twinkle.length - 2) {
        sprite(star, left, 8 - twinkle[age]);
        if (age >= 3 && age <= 6) {
          const inset = age < 5 ? 1 : 0;
          pixel(left + inset * cell, inset, accent);
          pixel(left + (6 - inset) * cell, 6 - inset, accent);
        }
        continue;
      }
      for (const { x, y, lag, shade, trail } of blocks) {
        const lift = mail ? 0 : dot ? twinkle[age] || 0 : arc[age - lag] || 0;
        let color = mail ? accent : dot ? signal : ink;
        if (lift && !dot) {
          const edge = 14 - lift * 4;
          if (shade >= edge) color = shade > edge + 3 ? signal : accent;
          if (trail && lift > 1) pixel(x, y, signal);
        }
        pixel(x, y - lift, color);
      }
      if (mail && age >= 0 && age < pop.length) {
        sprite(copied ? check : envelope, left + 2 * cell, -7 - pop[age]);
      }
    }
  }

  let frame, start, previous = 0;
  function draw(time) {
    start ??= time;
    const step = Math.floor((time - start) / tick);
    if (step >= end) { finish(); return; }
    if (step !== previous) paint(step);
    previous = step;
    frame = requestAnimationFrame(draw);
  }
  paint(0);
  canvas.addEventListener('contextlost', finish, { once: true });
  element.append(canvas);
  frame = requestAnimationFrame(draw);
  return () => { cancelAnimationFrame(frame); canvas.remove(); };
}

export function initPixelMotion(name, email) {
  const quiet = matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active), print');
  const active = new Map();
  function stop(element) {
    active.get(element)?.();
    active.delete(element);
  }
  function start() {
    for (const element of [name, email]) {
      let mask;
      function play(copied = false) {
        if (quiet.matches || document.hidden || (active.has(element) && !copied)) return;
        mask ??= readPixels(element.textContent);
        if (!mask) return;
        stop(element);
        const cancel = animate(element, mask, copied, () => stop(element));
        if (cancel) active.set(element, cancel);
      }
      const observer = new IntersectionObserver(entries => {
        if (entries.at(-1).intersectionRatio < .65) return;
        observer.disconnect();
        play();
      }, { threshold: .65 });
      observer.observe(element);
      element.addEventListener('pointerenter', event => {
        if (event.pointerType === 'mouse' && !event.buttons) play();
      });
      // A tap can emit selectstart after pointerup. Wait for the completed click.
      element.addEventListener('click', () => {
        if (getSelection()?.isCollapsed) play();
      });
      element.addEventListener('selectstart', () => stop(element));
      if (element === email) {
        email.addEventListener('focus', () => { if (email.matches(':focus-visible')) play(); });
        email.addEventListener('email-copied', () => play(true));
      }
    }
    const stopAll = () => { stop(name); stop(email); };
    quiet.addEventListener('change', stopAll);
    document.addEventListener('visibilitychange', stopAll);
    document.addEventListener('site-theme-before-change', stopAll);
    window.addEventListener('resize', stopAll);
  }
  if (document.fonts && 'IntersectionObserver' in window && CSS.supports('selector(:has(*))')) {
    document.fonts.load(face).then(fonts => {
      if (!fonts.length) return;
      if (document.documentElement.hasAttribute('data-fonts-loading')) {
        document.addEventListener('site-fonts-ready', start, { once: true });
      } else start();
    }).catch(() => { /* The unmodified text remains available without the font. */ });
  }
}
