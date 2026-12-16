const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function photoShadow(width, height, scale) {
  const canvas = document.createElement('canvas');
  if (typeof canvas.getContext !== 'function') return null;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  const padding = 88, outerWidth = width + padding * 2, outerHeight = height + padding * 2;
  const density = Math.min((window.devicePixelRatio || 1) * scale, 3,
    Math.sqrt(700000 / (outerWidth * outerHeight)));
  canvas.width = Math.ceil(outerWidth * density); canvas.height = Math.ceil(outerHeight * density);
  const pixelWidth = canvas.width, pixelHeight = canvas.height;
  canvas.className = 'photo-float-shadow';
  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, { left: `${-padding}px`, top: `${-padding}px`, width: `${outerWidth}px`, height: `${outerHeight}px` });
  const normal = value => {
    const absolute = Math.abs(value), t = 1 / (1 + .2316419 * absolute);
    const tail = Math.exp(-absolute * absolute / 2) / Math.sqrt(2 * Math.PI)
      * t * (.31938153 + t * (-.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    return value >= 0 ? 1 - tail : tail;
  };
  const coverage = (length, edge, sigma, offset = 0) => Float32Array.from({ length }, (_, index) => {
    const distance = (index + .5) / density - padding - offset;
    return Math.max(0, normal(distance / sigma) - normal((distance - edge) / sigma));
  });
  const layers = [[12, 8, .30], [24, 14, .20]].map(([sigma, offset, opacity]) => ({
    x: coverage(pixelWidth, width, sigma), y: coverage(pixelHeight, height, sigma, offset), opacity
  }));
  const paper = window.getComputedStyle(document.documentElement).getPropertyValue('--paper').trim();
  const channels = /^#[a-f\d]{6}$/i.test(paper) ? [1, 3, 5].map(start => parseInt(paper.slice(start, start + 2), 16)) : [128];
  const levels = Math.max(24, Math.min(...channels));
  const alphaBytes = Uint8Array.from({ length: levels + 1 }, (_, shade) => Math.round(shade / levels * 255));
  const pixels = context.createImageData(pixelWidth, pixelHeight), data = pixels.data;
  const nearX = layers[0].x, wideX = layers[1].x;
  let seed = 0x7152a93b;
  // Quantize the final shade on the current paper, not just the shadow alpha.
  // This distributes one-level steps instead of leaving long, flat contours.
  for (let y = 0; y < pixelHeight; y++) {
    const near = layers[0].y[y] * layers[0].opacity, wide = layers[1].y[y] * layers[1].opacity;
    for (let x = 0; x < pixelWidth; x++) {
      const alpha = 1 - (1 - nearX[x] * near) * (1 - wideX[x] * wide);
      seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
      const shade = (alpha * levels + (seed >>> 0) / 4294967296) | 0;
      data[(y * pixelWidth + x) * 4 + 3] = alphaBytes[shade];
    }
  }
  context.putImageData(pixels, 0, 0);
  return canvas;
}

export function initGallery(getLanguage) {
  const gallery = document.getElementById('gallery');
  const wall = gallery?.querySelector('[data-photo-wall]');
  let tracks;
  const links = [...(wall?.querySelectorAll('.photo-link') || [])]
    .sort((a, b) => Number(a.dataset.photoIndex) - Number(b.dataset.photoIndex));
  const openButton = gallery?.querySelector('[data-gallery-open]');
  const pauseButton = gallery?.querySelector('[data-gallery-pause]');
  const total = gallery?.querySelector('[data-gallery-total]');
  const viewer = document.getElementById('photo-viewer');
  let image = document.getElementById('photo-viewer-image');
  const position = document.getElementById('photo-viewer-count');
  const dialogReady = links.length && viewer && image && position && typeof viewer.showModal === 'function';
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const hoverPointer = window.matchMedia('(any-hover: hover) and (any-pointer: fine)');
  let current = 0;
  let imageRequest = 0;
  let fullImageLoad = null;
  let motionVersion = 0, viewerMotions = [], closing = false, viewerHandoff = false;
  let origin = null;
  let pointerInside = false, paused = false;
  let keyboardInside = false;
  let resizeFrame = null;
  let thumbnails;
  let active = null;
  let pointer = null;
  let touchActive = false;
  let wallVisible = true, windowFocused = document.hasFocus?.() ?? true, resting = false, idleTimer = null;
  const idleDelay = 30000;
  const now = () => window.performance?.now() ?? Date.now();
  let lastActivity = now();
  const returning = new Set();
  const magneticPhoto = () => wall?.querySelector('.photo-link[data-cursor-magnet]');

  const label = index => getLanguage() === 'en'
    ? `View photo ${index + 1} of ${links.length}` : `查看照片 ${index + 1} / ${links.length}`;

  function updatePlayback() {
    if (!pauseButton) return;
    const text = getLanguage() === 'en'
      ? (paused ? 'Resume scrolling' : 'Pause scrolling')
      : (paused ? '继续滚动照片' : '暂停滚动照片');
    pauseButton.setAttribute('aria-pressed', String(paused));
    pauseButton.setAttribute('aria-label', text);
    pauseButton.title = text;
  }

  function updateLanguage() {
    updatePlayback();
    if (openButton) {
      openButton.title = getLanguage() === 'en' ? 'View all photos' : '查看全部照片';
      openButton.setAttribute('aria-label', openButton.title);
    }
    gallery?.setAttribute('aria-label', getLanguage() === 'en' ? 'Photos' : '照片墙');
    viewer?.setAttribute('aria-label', getLanguage() === 'en' ? 'Photo viewer' : '照片');
    wall?.querySelectorAll('.photo-link').forEach(link => {
      link.setAttribute('aria-label', label(Number(link.dataset.photoIndex)));
    });
    if (viewer?.open) image.alt = getLanguage() === 'en' ? `Photo ${current + 1}` : `照片 ${current + 1}`;
  }

  function syncMotion() {
    wall?.classList.toggle('is-paused', paused || pointerInside || keyboardInside || Boolean(magneticPhoto()) || returning.size > 0 || Boolean(viewer?.open) || viewerHandoff || document.hidden || !wallVisible || !windowFocused || resting);
  }

  function checkIdle() {
    idleTimer = null;
    const remaining = idleDelay - (now() - lastActivity);
    if (remaining > 0) idleTimer = window.setTimeout(checkIdle, remaining);
    else { resting = true; syncMotion(); }
  }

  function noteActivity() {
    if (document.hidden) return;
    lastActivity = now();
    if (resting) { resting = false; syncMotion(); }
    if (idleTimer === null) idleTimer = window.setTimeout(checkIdle, idleDelay);
  }

  function cancelFullImageLoad() {
    if (!fullImageLoad) return;
    const previous = fullImageLoad;
    fullImageLoad = null;
    previous.controller.abort();
    previous.image.removeAttribute('src');
  }

  function returnPhoto(immediate = false) {
    if (immediate) {
      for (const previous of [...returning]) previous.finish();
    }
    if (!active) return;
    const previous = active;
    active = null;
    previous.phase = 'shrinking';
    previous.floating.style.translate = '0px 0px';
    returning.add(previous);
    const sourceIsLifted = () => active?.link === previous.link
      || [...returning].some(other => other !== previous && other.link === previous.link && other.phase === 'shrinking');
    const finish = () => {
      if (previous.finished) return;
      previous.finished = true;
      returning.delete(previous);
      previous.animation?.cancel();
      if (!sourceIsLifted()) previous.link.classList.remove('is-lifted');
      previous.floating.remove();
      syncMotion();
    };
    previous.finish = finish;
    if (immediate || reducedMotion.matches || typeof previous.floating.animate !== 'function') {
      previous.animation?.cancel();
      finish();
      return;
    }
    const transform = window.getComputedStyle(previous.floating).transform;
    previous.animation?.cancel();
    previous.floating.classList.add('is-returning');
    const retreat = previous.floating.animate([
      { transform, opacity: 1 },
      { transform: 'translate(0px, 0px) scale(1)', opacity: 1, outlineColor: 'transparent', boxShadow: '0 0 0 0 transparent' }
    ], { duration: 180, easing: 'cubic-bezier(.3,0,.3,1)', fill: 'forwards' });
    previous.animation = retreat;
    retreat.finished.then(() => {
      if (previous.finished) return;
      // Match the source geometry first, then reveal it behind the fading copy.
      // This also blends into the wall's edge mask instead of switching masks.
      previous.phase = 'handoff';
      if (!sourceIsLifted()) previous.link.classList.remove('is-lifted');
      Object.assign(previous.floating.style, { transform: 'translate(0px, 0px) scale(1)', outlineColor: 'transparent', boxShadow: 'none' });
      retreat.cancel();
      const handoff = previous.floating.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 80, easing: 'linear', fill: 'forwards'
      });
      previous.animation = handoff;
      return handoff.finished;
    }).then(finish, finish);
  }

  function liftPhoto(link) {
    if (active?.link === link || viewer?.open || viewerHandoff) return;
    returnPhoto();
    const bounds = link.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const source = link.querySelector('img');
    if (!source || source.naturalWidth === 0) return;
    const floating = document.createElement('div');
    floating.className = 'photo-float';
    floating.setAttribute('aria-hidden', 'true');
    Object.assign(floating.style, {
      left: `${bounds.left}px`, top: `${bounds.top}px`, width: `${bounds.width}px`, height: `${bounds.height}px`
    });
    const preview = document.createElement('img');
    Object.assign(preview, { className: 'photo-float-image', src: source.currentSrc || source.dataset.thumbnail || source.src, alt: '' });
    preview.style.objectPosition = link.style.getPropertyValue('--photo-focus') || 'center';
    const scale = Math.min(2.1, (window.innerWidth - 32) / bounds.width, (window.innerHeight - 40) / bounds.height);
    const shadow = photoShadow(bounds.width, bounds.height, scale);
    if (shadow) { floating.append(shadow); floating.dataset.shadowReady = ''; }
    floating.append(preview);
    document.body.append(floating);
    const centerX = bounds.left + bounds.width / 2;
    const centerY = bounds.top + bounds.height / 2;
    const halfWidth = bounds.width * scale / 2;
    const halfHeight = bounds.height * scale / 2;
    const x = clamp(centerX, 16 + halfWidth, window.innerWidth - 16 - halfWidth) - centerX;
    const y = clamp(centerY, 20 + halfHeight, window.innerHeight - 20 - halfHeight) - centerY;
    const transform = `translate(${x}px, ${y}px) scale(${scale})`;
    floating.style.transform = transform;
    link.classList.add('is-lifted');
    const animation = !reducedMotion.matches && typeof floating.animate === 'function'
      ? floating.animate([
        { transform: 'translate(0px, 0px) scale(1)', opacity: 1 },
        { transform, opacity: 1 }
      ], { duration: 270, easing: 'cubic-bezier(.2,.75,.25,1)', fill: 'forwards' }) : null;
    active = { link, floating, animation, shadowSize: [bounds.width, bounds.height, scale] };
    movePhoto();
  }

  function movePhoto() {
    if (!active || !pointer || reducedMotion.matches || viewer?.open) return;
    const box = active.link.getBoundingClientRect();
    const x = clamp((pointer.x - box.left - box.width / 2) * .035, -3, 3);
    const y = clamp((pointer.y - box.top - box.height / 2) * .035, -3, 3);
    active.floating.style.translate = `${x}px ${y}px`;
  }

  function syncPhotoHover() {
    if (!viewer?.open && !viewerHandoff) {
      const link = hoverPointer.matches && !touchActive
        && (magneticPhoto() || (!document.documentElement.classList.contains('has-adaptive-cursor') && wall.querySelector('.photo-link:hover')));
      if (link) liftPhoto(link);
      else returnPhoto();
    }
    syncMotion();
  }

  function show(index) {
    stopViewerMotion();
    current = (index + links.length) % links.length;
    const request = ++imageRequest;
    cancelFullImageLoad();
    const link = links[current];
    const thumbnail = link.querySelector('img');
    // A reused img can keep painting its old bitmap while a new URL loads.
    // Start with a fresh element and the requested photo's existing thumbnail.
    const preview = document.createElement('img');
    Object.assign(preview, {
      id: image.id, className: image.className, decoding: 'async',
      width: Number(link.dataset.width), height: Number(link.dataset.height),
      alt: getLanguage() === 'en' ? `Photo ${current + 1}` : `照片 ${current + 1}`
    });
    preview.style.width = `${preview.width}px`;
    preview.style.aspectRatio = `${preview.width} / ${preview.height}`;
    preview.src = thumbnail?.currentSrc || thumbnail?.dataset.thumbnail || thumbnail?.src || link.href;
    image.replaceWith(preview);
    image = preview;
    position.textContent = `${current + 1} / ${links.length}`;
    viewer.setAttribute('aria-busy', 'true');
    const isCurrent = () => request === imageRequest && image === preview && viewer.open;
    const settle = () => {
      if (isCurrent()) viewer.setAttribute('aria-busy', 'false');
      if (fullImageLoad?.image === full) cancelFullImageLoad();
    };
    const full = document.createElement('img');
    const controller = new AbortController();
    fullImageLoad = { image: full, controller };
    full.decoding = 'async';
    full.addEventListener('load', async () => {
      try { if (typeof full.decode === 'function') await full.decode(); }
      catch { settle(); return; }
      if (isCurrent()) {
        preview.src = link.href;
        try { if (typeof preview.decode === 'function') await preview.decode(); } catch { /* Closing can cancel the decode. */ }
      }
      settle();
    }, { once: true, signal: controller.signal });
    full.addEventListener('error', settle, { once: true, signal: controller.signal });
    full.src = link.href;
  }

  function openPhoto(index, trigger) {
    if (!dialogReady) return false;
    const start = active?.link === trigger ? active.floating.getBoundingClientRect() : photoBox(trigger);
    returnPhoto(true);
    origin = trigger;
    show(index);
    const root = document.documentElement;
    if (!root.classList.contains('photo-viewer-open')) root.style.setProperty('--viewer-scrollbar-gap', `${Math.max(0, window.innerWidth - root.getBoundingClientRect().width)}px`);
    root.classList.add('photo-viewer-open');
    if (!viewer.open) viewer.showModal();
    viewer.style.setProperty('--viewer-panel-start', panelTransform(start));
    syncMotion();
    animateViewer(start, false);
    return true;
  }

  function stopViewerMotion() {
    motionVersion++;
    viewerMotions.forEach(animation => animation.cancel()); viewerMotions = [];
    closing = false; viewerHandoff = false;
    viewer?.classList.remove('is-closing', 'is-animating');
  }

  function photoBox(link) {
    if (!link?.matches('.photo-link') || !link.isConnected) return null;
    const box = link.getBoundingClientRect(), clip = wall.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && box.right > Math.max(0, clip.left) && box.left < Math.min(window.innerWidth, clip.right)
      && box.bottom > Math.max(0, clip.top) && box.top < Math.min(window.innerHeight, clip.bottom) ? box : null;
  }

  function pictureBox() {
    const box = image.getBoundingClientRect();
    const width = image.naturalWidth || image.width, height = image.naturalHeight || image.height;
    const scale = Math.min(box.width / width, box.height / height);
    return { left: box.left + (box.width - width * scale) / 2, top: box.top + (box.height - height * scale) / 2,
      width: width * scale, height: height * scale };
  }

  function photoTransform(target) {
    if (!target) return 'scale(.94)';
    const box = pictureBox();
    const scale = Math.max(.04, Math.min(target.width / box.width, target.height / box.height));
    return `translate(${target.left + target.width / 2 - box.left - box.width / 2}px, ${target.top + target.height / 2 - box.top - box.height / 2}px) scale(${scale})`;
  }

  function panelTransform(target) {
    if (!target) return 'scale(.94)';
    const box = viewer.getBoundingClientRect();
    return `translate(${target.left + target.width / 2 - box.left - box.width / 2}px, ${target.top + target.height / 2 - box.top - box.height / 2}px) scale(${target.width / box.width}, ${target.height / box.height})`;
  }

  function photoReturnPose(target, link) {
    if (!target) return { transform: 'scale(.94)', clipPath: 'inset(0px round 0px)' };
    const box = image.getBoundingClientRect(), picture = pictureBox();
    const scale = Math.max(target.width / picture.width, target.height / picture.height);
    const source = link?.querySelector('img');
    const focus = (source && window.getComputedStyle(source).objectPosition || '50% 50%').split(/\s+/)
      .map(value => { const percent = parseFloat(value); return Number.isFinite(percent) ? clamp(percent / 100, 0, 1) : .5; });
    const left = target.left + (target.width - picture.width * scale) * focus[0];
    const top = target.top + (target.height - picture.height * scale) * (focus[1] ?? .5);
    const x = left + picture.width * scale / 2 - picture.left - picture.width / 2;
    const y = top + picture.height * scale / 2 - picture.top - picture.height / 2;
    const clipLeft = picture.left - box.left + (target.left - left) / scale;
    const clipTop = picture.top - box.top + (target.top - top) / scale;
    const clipRight = Math.max(0, box.width - clipLeft - target.width / scale);
    const clipBottom = Math.max(0, box.height - clipTop - target.height / scale);
    return { transform: `translate(${x}px, ${y}px) scale(${scale})`,
      clipPath: `inset(${clipTop}px ${clipRight}px ${clipBottom}px ${clipLeft}px round ${3 / scale}px)` };
  }

  function animateViewer(target, retreat, from = 'none', returnLink) {
    const version = motionVersion;
    if (reducedMotion.matches || typeof image.animate !== 'function') { if (retreat) viewer.close(); return; }
    const duration = retreat ? 220 : 300, easing = retreat ? 'cubic-bezier(.3,0,.3,1)' : 'cubic-bezier(.2,.75,.25,1)';
    // Shared keyframes need the panel's center in each control row's coordinates.
    // Measure before enabling them, while every row is still untransformed.
    const panel = viewer.getBoundingClientRect();
    for (const element of [viewer.querySelector('.photo-viewer-bar'), viewer.querySelector('.photo-viewer-footer')].filter(Boolean)) {
      const box = element.getBoundingClientRect();
      element.style.setProperty('transform-origin', `${panel.left + panel.width / 2 - box.left}px ${panel.top + panel.height / 2 - box.top}px`);
    }
    viewer.classList.add('is-animating');
    const transform = photoTransform(target);
    // Match the wall's cover crop before blending into its stationary thumbnail.
    const motion = image.animate(retreat ? [
      { transform: from, clipPath: 'inset(0px round 0px)', opacity: 1 },
      { ...photoReturnPose(target, returnLink), opacity: target ? 1 : 0 }
    ] : [{ transform, opacity: 1 }, { transform: 'none', opacity: 1 }], { duration, easing, fill: 'both' });
    viewerMotions = [motion];
    motion.finished.then(async () => {
      if (version !== motionVersion) return;
      if (retreat && viewer.open) {
        if (target) {
          const handoff = image.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 80, easing: 'linear', fill: 'both' });
          viewerMotions.push(handoff);
          try { await handoff.finished; } catch { return; }
        }
        if (version === motionVersion && viewer.open) viewer.close();
      }
      else stopViewerMotion();
    }, () => {});
  }

  function closePhoto() {
    if (!viewer.open || closing) return;
    const from = window.getComputedStyle(image).transform || 'none';
    const shade = window.getComputedStyle(viewer, '::backdrop');
    const backdrop = shade.backgroundColor || '#100d0be6';
    const panel = window.getComputedStyle(viewer, '::before'), panelCurrent = panel.transform || 'none', panelOpacity = panel.opacity || '1';
    stopViewerMotion(); closing = true; imageRequest++;
    cancelFullImageLoad();
    viewer.style.setProperty('--viewer-backdrop-from', backdrop);
    viewer.style.setProperty('--viewer-panel-current', panelCurrent);
    viewer.style.setProperty('--viewer-panel-opacity', panelOpacity);
    const link = origin?.matches('.photo-link') && Number(origin.dataset.photoIndex) === current ? origin
      : [...wall.querySelectorAll('.photo-link')].find(link => Number(link.dataset.photoIndex) === current && photoBox(link));
    viewer.style.setProperty('--viewer-panel-end', panelTransform(photoBox(link)));
    viewer.classList.add('is-closing');
    animateViewer(photoBox(link), true, from, link);
  }

  function setDurations() {
    tracks.forEach(track => {
      // One complete group plus its following gap is exactly one loop.
      const distance = track.querySelector('.photo-group').getBoundingClientRect().height + 8;
      track.style.setProperty('--photo-duration', `${Math.max(30, distance / 11)}s`);
    });
  }

  function startTracks() {
    thumbnails?.disconnect();
    tracks = wall.querySelectorAll('.photo-track');
    tracks.forEach((track, index) => {
      const repeat = track.querySelector('.photo-group').cloneNode(true);
      repeat.dataset.photoClone = '';
      repeat.setAttribute('aria-hidden', 'true');
      repeat.querySelectorAll('a').forEach(link => { link.tabIndex = -1; });
      repeat.querySelectorAll('img').forEach(img => { delete img.dataset.mediaReady; });
      // The downward track starts one group up. Its original images stay visible at startup.
      if (index % 2 === 1) track.prepend(repeat);
      else track.append(repeat);
    });
    setDurations();
    wall.classList.add('is-ready');
    if (thumbnails) {
      for (const image of wall.querySelectorAll('img[data-thumbnail]')) thumbnails.observe(image);
    }
    syncMotion();
  }

  if (wall && links.length) {
    if (typeof IntersectionObserver === 'function') {
      // Cloning a lazy image with a URL can start its request immediately.
      // Keep loaded images and the no-script markup intact.
      for (const image of wall.querySelectorAll('img[loading="lazy"][src]')) {
        if (image.complete || image.currentSrc) continue;
        image.dataset.thumbnail = image.getAttribute('src');
        image.removeAttribute('src');
      }
      // Watch the clipped wall, including one row ahead in each direction.
      thumbnails = new IntersectionObserver(entries => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const image = entry.target;
          thumbnails.unobserve(image);
          if (!image.dataset.thumbnail) continue;
          image.src = image.dataset.thumbnail;
          delete image.dataset.thumbnail;
        }
      }, { root: wall, rootMargin: '120px 0px' });
    }
    if (total) total.textContent = String(links.length);
    if (pauseButton) {
      pauseButton.hidden = false;
      pauseButton.addEventListener('click', () => {
        paused = !paused;
        updatePlayback();
        syncMotion();
      });
    }
    if (dialogReady && openButton) {
      openButton.hidden = false;
      links.forEach(link => { link.tabIndex = -1; });
      openButton.addEventListener('click', () => openPhoto(current, openButton));
    }
    startTracks();
    wall.addEventListener('site-gallery-layout', () => {
      returnPhoto(true);
      startTracks();
    });
    const resize = () => {
      if (resizeFrame !== null) return;
      resizeFrame = window.requestAnimationFrame(() => {
        resizeFrame = null;
        returnPhoto(true);
        setDurations();
      });
    };
    if (typeof ResizeObserver === 'function') new ResizeObserver(resize).observe(wall);
    if (typeof IntersectionObserver === 'function') new IntersectionObserver(entries => {
      wallVisible = entries[0].isIntersecting;
      syncMotion();
    }).observe(wall);
    window.addEventListener('resize', resize);
    window.addEventListener('blur', () => { windowFocused = false; pointerInside = false; returnPhoto(true); syncMotion(); });
    window.addEventListener('focus', () => { windowFocused = true; noteActivity(); syncMotion(); });
    document.addEventListener('pointerdown', event => {
      noteActivity();
      touchActive = event.pointerType === 'touch';
      if (touchActive) {
        pointerInside = false; pointer = null;
        returnPhoto(true);
        syncMotion();
      }
    }, { passive: true });
    document.addEventListener('keydown', noteActivity);
    wall.addEventListener('pointerenter', event => {
      if (event.pointerType === 'touch' || !hoverPointer.matches) return;
      pointerInside = true;
      syncMotion();
    });
    const pointToPhoto = event => {
      if (event.pointerType === 'touch' || !hoverPointer.matches) return;
      touchActive = false;
      pointerInside = true;
      syncMotion();
      const link = document.documentElement.classList.contains('has-adaptive-cursor') ? magneticPhoto() : event.target.closest('.photo-link');
      if (link && wall.contains(link)) liftPhoto(link);
      else returnPhoto();
    };
    wall.addEventListener('pointerover', pointToPhoto);
    wall.addEventListener('pointermove', pointToPhoto);
    document.addEventListener('pointermove', event => {
      noteActivity();
      if (event.pointerType !== 'mouse' || !hoverPointer.matches) return;
      touchActive = false;
      pointer = { x: event.clientX, y: event.clientY };
      movePhoto();
    }, { passive: true });
    wall.addEventListener('pointerleave', () => {
      pointerInside = false;
      if (!magneticPhoto()) returnPhoto();
      syncMotion();
    });
    document.addEventListener('adaptive-cursor-change', syncPhotoHover);
    document.addEventListener('site-theme-change', () => {
      if (active?.floating.dataset.shadowReady === undefined) return;
      const shadow = photoShadow(...active.shadowSize);
      if (shadow) active.floating.querySelector('canvas').replaceWith(shadow);
    });
    document.addEventListener('site-input-mode-change', () => {
      const focused = document.activeElement;
      keyboardInside = focused !== pauseButton && document.documentElement.dataset.inputMode !== 'pointer'
        && gallery.contains(focused) && focused.matches(':focus-visible');
      syncMotion();
    });
    gallery.addEventListener('focusin', event => {
      keyboardInside = event.target !== pauseButton && document.documentElement.dataset.inputMode !== 'pointer' && event.target.matches(':focus-visible');
      syncMotion();
    });
    gallery.addEventListener('focusout', event => {
      if (gallery.contains(event.relatedTarget)) return;
      keyboardInside = false;
      syncMotion();
    });
    wall.addEventListener('click', event => {
      const link = event.target.closest('.photo-link');
      if (!link || !wall.contains(link) || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      if (openPhoto(Number(link.dataset.photoIndex), link)) event.preventDefault();
    });
    window.addEventListener('scroll', () => {
      if (!document.hidden && !windowFocused) { windowFocused = true; syncMotion(); }
      noteActivity();
      returnPhoto(true);
    }, { passive: true });
    wall.addEventListener('scroll', () => returnPhoto(true), { passive: true });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        pointerInside = false; returnPhoto(true); resting = true;
        window.clearTimeout(idleTimer); idleTimer = null;
      } else {
        windowFocused = document.hasFocus?.() ?? true;
        noteActivity();
      }
      syncMotion();
    });
    reducedMotion.addEventListener('change', () => {
      returnPhoto(true);
      if (reducedMotion.matches) { const finish = closing; stopViewerMotion(); if (finish && viewer?.open) viewer.close(); }
      syncMotion();
    });
    noteActivity();
  }

  if (dialogReady) {
    // Keep pinch zoom and vertical gestures native. Only page on a horizontal swipe.
    let swipe = null;
    viewer.addEventListener('pointerdown', event => {
      swipe = event.isPrimary && event.pointerType === 'touch' && event.target === image
        ? { id: event.pointerId, x: event.clientX, y: event.clientY } : null;
    }, { passive: true });
    // Otherwise a fast horizontal flick can consume the next tap as a scroll stop.
    viewer.addEventListener('touchmove', event => {
      if (!swipe || !event.cancelable || event.touches.length !== 1) return;
      const { clientX, clientY } = event.touches[0];
      if (Math.abs(clientX - swipe.x) > Math.abs(clientY - swipe.y) * 1.5) event.preventDefault();
    }, { passive: false });
    viewer.addEventListener('pointercancel', () => { swipe = null; });
    viewer.addEventListener('pointerup', event => {
      if (!swipe || swipe.id !== event.pointerId) return;
      const dx = event.clientX - swipe.x, dy = event.clientY - swipe.y;
      swipe = null;
      if (closing || Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      // Leave the touch target in place until the browser has delivered touchend.
      const request = imageRequest;
      window.requestAnimationFrame(() => {
        if (viewer.open && !closing && request === imageRequest) show(current + (dx < 0 ? 1 : -1));
      });
    }, { passive: true });
    viewer.querySelector('[data-photo-close]').addEventListener('click', closePhoto);
    viewer.querySelector('[data-photo-previous]').addEventListener('click', () => { if (!closing) show(current - 1); });
    viewer.querySelector('[data-photo-next]').addEventListener('click', () => { if (!closing) show(current + 1); });
    viewer.addEventListener('cancel', event => { event.preventDefault(); closePhoto(); });
    viewer.addEventListener('keydown', event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      if (!closing) show(current + (event.key === 'ArrowRight' ? 1 : -1));
    });
    viewer.addEventListener('click', event => {
      if (event.target === image) {
        const box = pictureBox();
        if (event.clientX >= box.left && event.clientX <= box.left + box.width && event.clientY >= box.top && event.clientY <= box.top + box.height) return;
      } else if (!event.target.matches('.photo-viewer, .photo-viewer-bar, .photo-viewer-footer, .photo-viewer-controls')) return;
      closePhoto();
    });
    viewer.addEventListener('close', () => {
      // A queued close event may arrive after another photo has reopened it.
      if (viewer.open) return;
      stopViewerMotion();
      viewerHandoff = !reducedMotion.matches;
      const version = motionVersion;
      imageRequest++;
      cancelFullImageLoad();
      image.removeAttribute('src');
      image.removeAttribute('data-media-ready');
      viewer.setAttribute('aria-busy', 'false');
      document.documentElement.classList.remove('photo-viewer-open');
      if (document.documentElement.dataset.inputMode === 'pointer') {
        // close() may natively restore a touch-activated link before this event.
        keyboardInside = false;
        if (gallery.contains(document.activeElement)) document.activeElement.blur();
      } else (origin?.isConnected ? origin : openButton)?.focus({ preventScroll: true });
      syncMotion();
      if (viewerHandoff) window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
        if (version !== motionVersion) return;
        viewerHandoff = false;
        syncPhotoHover();
      }));
    });
  }
  return { updateLanguage, open: trigger => openPhoto(current, trigger) };
}
