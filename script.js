import { fetchGithubSnapshot, validGithubSnapshot, githubUsername } from './github-stats.js';
import { RollingCounter } from './rolling-counter.js';
import { initGallery } from './gallery.js';
import { initLogoGlow } from './logo-glow.js';
import { initPixelMotion } from './pixel-motion.js';
import { initAdaptiveCursor } from './adaptive-cursor.js';
import { initTheme } from './theme.js';
import { initOledPlayground } from './oled-playground.js';

// Native dialog focus can inherit a keyboard ring after touch activation.
// Track actual input so pointer focus does not enable keyboard-only behavior.
const inputRoot = document.documentElement;
const setInputMode = mode => {
  if (inputRoot.dataset.inputMode === mode) return;
  inputRoot.dataset.inputMode = mode;
  document.dispatchEvent(new Event('site-input-mode-change'));
};
document.addEventListener('pointerdown', () => setInputMode('pointer'), { capture: true, passive: true });
document.addEventListener('keydown', event => {
  if (event.key === 'Tab' || (!event.ctrlKey && !event.metaKey && !event.altKey
    && !['Shift', 'Control', 'Meta', 'Alt'].includes(event.key))) setInputMode('keyboard');
}, true);

const banner = document.querySelector('.site-banner');
const bannerBrand = banner.querySelector('.brand');
const bannerLogo = bannerBrand.querySelector('img');
const backToTop = document.querySelector('.back-to-top');
const nav = banner.querySelector('nav');
const galleryNav = nav.querySelector('a[href="#gallery"]');
const gallerySection = document.getElementById('gallery');
const sectionLinks = [...nav.querySelectorAll('a')].map(link => ({
  link, section: document.getElementById(link.hash.slice(1))
}));
let bannerHeight, currentLink, scrollFrame = 0;
function markSection() {
  scrollFrame = 0;
  // The gallery is a persistent sidebar on wide screens and an in-flow section on phones.
  const pinnedPhotos = getComputedStyle(gallerySection).position === 'sticky';
  const nearBottom = window.scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
  let next = null, nearest = -Infinity;
  const limit = bannerHeight + Math.min(120, (innerHeight - bannerHeight) * .2);
  for (const { link, section } of sectionLinks) {
    if (link === galleryNav && pinnedPhotos) continue;
    const top = section.getBoundingClientRect().top;
    if ((top <= limit && top > nearest) || (nearBottom && section.id === 'contact')) {
      next = link;
      nearest = top;
    }
  }
  if (currentLink !== next) {
    currentLink?.removeAttribute('aria-current');
    currentLink = next;
    currentLink?.setAttribute('aria-current', 'location');
  }
  backToTop.toggleAttribute('inert', window.scrollY <= bannerHeight);
}
function measureBanner() {
  bannerHeight = banner.offsetHeight;
  inputRoot.style.setProperty('--banner-height', `${bannerHeight}px`);
  syncBanner();
}
function syncBanner() {
  const top = window.scrollY;
  if (!scrollFrame) scrollFrame = requestAnimationFrame(markSection);
  const pinned = top > 0;
  if (banner.hasAttribute('data-pinned') === pinned) return;
  if (pinned) {
    banner.style.setProperty('--brand-glow-from', getComputedStyle(bannerLogo).filter);
    if (!bannerBrand.hasAttribute('data-glow-renderer')) {
      const aura = getComputedStyle(bannerBrand, '::before');
      banner.style.setProperty('--brand-aura-opacity', aura.opacity);
      banner.style.setProperty('--brand-aura-transform', aura.transform);
    }
  }
  banner.toggleAttribute('data-pinned', pinned);
  banner.dispatchEvent(new Event('site-banner-change'));
}
measureBanner();
new ResizeObserver(measureBanner).observe(banner);
new ResizeObserver(syncBanner).observe(document.querySelector('#main'));
window.addEventListener('resize', syncBanner, { passive: true });
window.addEventListener('scroll', syncBanner, { passive: true });
window.addEventListener('pageshow', syncBanner);

const identity = document.querySelector('.identity-column');
const touchPointer = matchMedia('(pointer: coarse)');
identity.addEventListener('selectstart', event => {
  if (touchPointer.matches) event.preventDefault();
});
identity.addEventListener('contextmenu', event => {
  if ((touchPointer.matches || event.pointerType === 'touch') && !event.target.closest('a[href]')) event.preventDefault();
});

initLogoGlow();
initAdaptiveCursor();

/* Both languages remain in the HTML, including the no-JavaScript default. */
const translations = [...document.querySelectorAll('[data-en]')].map(element => ({
  element, zh: element.dataset.zh ?? element.innerHTML, en: element.dataset.en
}));
const countElement = document.getElementById('follower-count');
const statusElement = document.getElementById('follower-status');
const refreshButton = document.getElementById('refresh-followers');
const cacheKey = 'wooolab-bilibili-snapshot';
const githubElement = document.getElementById('github-stars');
const githubStatus = document.getElementById('github-status');
const githubCacheKey = 'wooolab-github-snapshot';
let githubSnapshot = null;
let githubFetching = false;
let githubFailed = false;
let githubMode = 'snapshot';
let nextGithubLiveRead = 0;
let manualRefreshing = false;
let language = inputRoot.lang === 'en' ? 'en' : 'zh';
const theme = initTheme(() => language);
const gallery = initGallery(() => language);
const oledPlayground = initOledPlayground(() => language);
let snapshot = null;
let fetching = false;
let refreshFailed = false;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const portraits = initPortraits(document.querySelector('.portraits'));
const followerReels = new RollingCounter(countElement, reducedMotion);
const githubReels = new RollingCounter(githubElement, reducedMotion);

function validSnapshot(value) {
  return value?.mid === 43483079 && Number.isSafeInteger(value.followers) && value.followers >= 0
    && Number.isFinite(Date.parse(value.updated_at)) && Date.parse(value.updated_at) <= Date.now() + 120000;
}

const initialSnapshot = { mid: 43483079, followers: Number(countElement?.textContent.replaceAll(',', '')), updated_at: countElement?.dataset.updatedAt };
if (validSnapshot(initialSnapshot)) snapshot = initialSnapshot;
const initialGithub = {
  username: githubUsername, stars: Number(githubElement?.textContent.replaceAll(',', '')),
  repository_count: Number(githubElement?.dataset.repositoryCount), updated_at: githubElement?.dataset.updatedAt
};
if (validGithubSnapshot(initialGithub)) githubSnapshot = initialGithub;

function renderCount(animate) {
  const target = snapshot.followers;
  const format = new Intl.NumberFormat(language === 'en' ? 'en-GB' : 'zh-CN');
  const finalText = format.format(target);
  countElement.closest('a')?.setAttribute('aria-label', `${finalText} ${language === 'en' ? 'Bilibili followers' : 'Bilibili 关注者'}`);
  followerReels.render(target, { animate });
}

function displayTimestamp(element, label, time) {
  const text = `${label} ${time}`;
  if (element.firstChild?.nodeValue === text) return;
  const zone = document.createElement('span');
  zone.className = 'stats-zone';
  zone.textContent = ' (UTC+8)';
  element.replaceChildren(text, zone);
}

function renderFollowers({ animate = false } = {}) {
  if (!snapshot || !countElement || !statusElement) return;
  const locale = language === 'en' ? 'en-GB' : 'zh-CN';
  renderCount(animate);
  const updated = new Date(snapshot.updated_at);
  const stale = refreshFailed || Date.now() - updated.getTime() > 2 * 60 * 60 * 1000;
  const label = language === 'en' ? (stale ? 'Last available' : 'Updated') : (stale ? '最近可用' : '更新于');
  const time = new Intl.DateTimeFormat(locale, {
    timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false
  }).format(updated);
  displayTimestamp(statusElement, label, time);
  statusElement.title = language === 'en'
    ? `Read at ${updated.toISOString()}. Collected about every 15 minutes; this page checks every minute. Scheduling and caching may delay updates.`
    : `实际读取时间：${updated.toISOString()}。约每 15 分钟采集一次，页面每分钟检查更新；任务调度与缓存可能造成延迟。`;
}

function renderGithub({ animate = false } = {}) {
  if (!githubSnapshot || !githubElement || !githubStatus) return;
  const format = new Intl.NumberFormat(language === 'en' ? 'en-GB' : 'zh-CN');
  githubReels.render(githubSnapshot.stars, { animate });
  githubElement.closest('a')?.setAttribute('aria-label', `${format.format(githubSnapshot.stars)} GitHub stars`);
  const updated = new Date(githubSnapshot.updated_at);
  const stale = githubFailed || Date.now() - updated.getTime() > 2 * 60 * 60 * 1000;
  const label = language === 'en' ? (stale ? 'Last available' : 'Updated') : (stale ? '最近可用' : '更新于');
  const time = new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : 'zh-CN', {
    timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false
  }).format(updated);
  displayTimestamp(githubStatus, label, time);
  githubStatus.dataset.mode = githubMode;
  githubStatus.title = language === 'en'
    ? `Stars received by ${githubSnapshot.repository_count} public repositories owned by ${githubUsername}. Read at ${updated.toISOString()}.`
    : `${githubUsername} 名下 ${githubSnapshot.repository_count} 个公开仓库的 stars 合计。实际读取时间：${updated.toISOString()}。`;
  if (githubSnapshot.repositories) {
    document.querySelectorAll('.project-stars[data-repo]').forEach(link => {
      const stars = githubSnapshot.repositories[link.dataset.repo];
      if (stars === undefined) return;
      link.querySelector('strong').textContent = format.format(stars);
      link.setAttribute('aria-label', `${format.format(stars)} GitHub stars`);
    });
    const dateLabel = document.getElementById('project-stats-date');
    if (dateLabel) dateLabel.textContent = language === 'en' ? `GitHub figures updated ${time} (UTC+8).` : `GitHub 数据更新于 ${time} (UTC+8)。`;
  }
}

function acceptGithub(next, mode) {
  if (!validGithubSnapshot(next)) throw new Error('Invalid GitHub snapshot');
  if (!githubSnapshot || Date.parse(next.updated_at) >= Date.parse(githubSnapshot.updated_at)) {
    githubSnapshot = next;
    githubMode = mode;
    try { localStorage.setItem(githubCacheKey, JSON.stringify(next)); } catch { /* Storage is optional. */ }
  }
}

async function refreshGithub({ forceLive = false } = {}) {
  if (githubFetching || !githubElement) return;
  githubFetching = true;
  let received = false;
  try {
    try {
      const response = await fetch('assets/data/github.json', { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error('GitHub snapshot unavailable');
      acceptGithub(await response.json(), 'snapshot');
      received = true;
      githubFailed = false;
      renderGithub();
    } catch { /* A cached reading or the public API can still be used. */ }
    if (forceLive || Date.now() >= nextGithubLiveRead) {
      try {
        acceptGithub(await fetchGithubSnapshot(), 'live');
        received = true;
        nextGithubLiveRead = Date.now() + 5 * 60 * 1000;
      } catch {
        // Anonymous API quotas vary by visitor. Keep using the scheduled reading.
        nextGithubLiveRead = Date.now() + 15 * 60 * 1000;
      }
    }
    githubFailed = !received;
  } finally {
    githubFetching = false;
    renderGithub();
  }
}

async function refreshStatistics({ animate = false, forceLive = false } = {}) {
  if (manualRefreshing) return;
  manualRefreshing = true;
  if (refreshButton) refreshButton.disabled = true;
  if (animate) {
    renderFollowers({ animate: true });
    renderGithub({ animate: true });
  }
  try { await Promise.all([refreshFollowers(), refreshGithub({ forceLive })]); }
  finally {
    manualRefreshing = false;
    if (refreshButton) refreshButton.disabled = false;
  }
}

function initPortraits(button) {
  const print = button.querySelector('.print');
  const image = print.querySelector('img');
  const caption = print.querySelector('.print-caption');
  const number = print.querySelector('.print-number');
  const pictures = [
    { src: image.src, zh: '头像', en: 'Portrait' },
    { src: 'assets/gallery/photo-21-thumb.webp', zh: '骑车出门', en: 'Bike ride', focus: '38% 50%' },
    { src: 'assets/gallery/photo-22-thumb.webp', zh: '雪后景山', en: 'Jingshan' },
    { src: 'assets/gallery/workbench-thumb.webp', zh: '工作台', en: 'My desk' },
    { src: 'assets/gallery/photo-13-thumb.webp', zh: '弹会儿琴', en: 'Guitar', focus: '28% 50%' }
  ];
  let current = 0;
  let requested = 0;
  let turn;

  function updateLanguage() {
    const label = pictures[current][language];
    const count = `${current + 1}/${pictures.length}`;
    number.textContent = count;
    caption.textContent = current ? label : '';
    image.alt = current ? label : 'Heng Zhang';
    button.title = language === 'en' ? 'Next photo' : '翻到下一张';
    button.setAttribute('aria-label', `Heng Zhang · ${label} ${count} · ${button.title}`);
  }

  async function flip(step) {
    requested = (requested + step + pictures.length) % pictures.length;
    const next = requested;
    if (next === current) return;
    // Keep the existing print visible while the next gallery thumbnail loads.
    const preview = new Image();
    preview.src = pictures[next].src;
    try { await preview.decode(); } catch { return; }
    if (requested !== next || current === next) return;
    current = next;
    image.style.objectPosition = pictures[current].focus || '';
    image.src = preview.src;
    button.toggleAttribute('data-photo', current !== 0);
    updateLanguage();
    turn?.cancel();
    if (!reducedMotion.matches) {
      turn = print.animate([
        { translate: `${-step * 8}% -3%`, rotate: `${-step * 7}deg`, opacity: .7 },
        { translate: '0 0', rotate: '0deg', opacity: 1 }
      ], { duration: 320, easing: 'cubic-bezier(.2,.8,.25,1)' });
    }
  }
  button.addEventListener('click', () => flip(1));
  button.addEventListener('keydown', event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    flip(event.key === 'ArrowLeft' ? -1 : 1);
  });
  button.disabled = false;
  return { updateLanguage };
}

function setLanguage(value) {
  if (language !== value) {
    language = value === 'en' ? 'en' : 'zh';
    document.documentElement.lang = language === 'en' ? 'en' : 'zh-CN';
    // These fragments are trusted, repository-owned translations, never remote data.
    translations.forEach(item => { item.element.innerHTML = item[language]; });
  }
  nav.setAttribute('aria-label', language === 'en' ? 'Navigation' : '导航');
  banner.querySelector('.language-switch').setAttribute('aria-label', language === 'en' ? 'Language' : '语言');
  document.querySelectorAll('.project-preview').forEach(link => {
    const title = link.closest('article').querySelector('h3').textContent;
    const thumbnail = link.querySelector('img');
    thumbnail.dataset.altZh ??= thumbnail.alt;
    thumbnail.alt = language === 'en' ? thumbnail.dataset.altEn : thumbnail.dataset.altZh;
    link.setAttribute('aria-label', language === 'en' ? `Enlarge ${title} image` : `查看 ${title} 大图`);
  });
  portraits.updateLanguage();
  gallery.updateLanguage();
  oledPlayground.updateLanguage();
  theme.updateLabel();
  backToTop.setAttribute('aria-label', language === 'en' ? 'Back to top' : '回到顶部');
  document.querySelectorAll('[data-language]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.language === language));
  });
  document.querySelector('meta[name="description"]').content = language === 'en'
    ? 'Heng Zhang / AstraThreshold. ROAS PhD student at HKUST(GZ), Electronic Hardware Intern at BrainCo. Hardware, embedded systems, and open source.'
    : 'Heng Zhang / AstraThreshold 的个人主页。港科广 ROAS 博士生、强脑科技电子硬件实习生，关注硬件、嵌入式系统与开源开发。';
  try { localStorage.setItem('wooolab-language', language); } catch { /* Storage is optional. */ }
  renderFollowers();
  renderGithub();
  if (refreshButton) {
    refreshButton.title = language === 'en' ? 'Refresh public statistics' : '刷新公开统计';
    refreshButton.setAttribute('aria-label', refreshButton.title);
  }
  syncBanner();
}

async function refreshFollowers() {
  if (fetching || !countElement) return;
  fetching = true;
  try {
    const response = await fetch('assets/data/bilibili.json', {
      cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) throw new Error('Count unavailable');
    const next = await response.json();
    if (!validSnapshot(next)) throw new Error('Invalid count');
    if (!snapshot || Date.parse(next.updated_at) >= Date.parse(snapshot.updated_at)) {
      snapshot = next;
      try { localStorage.setItem(cacheKey, JSON.stringify(next)); } catch { /* Storage is optional. */ }
    }
    refreshFailed = false;
  } catch { refreshFailed = true; }
  finally {
    fetching = false;
    renderFollowers();
  }
}

document.querySelectorAll('[data-language]').forEach(button => button.addEventListener('click', () => setLanguage(button.dataset.language)));
try {
  const cached = JSON.parse(localStorage.getItem(cacheKey));
  if (validSnapshot(cached) && (!snapshot || Date.parse(cached.updated_at) > Date.parse(snapshot.updated_at))) snapshot = cached;
  const githubCached = JSON.parse(localStorage.getItem(githubCacheKey));
  if (validGithubSnapshot(githubCached)) acceptGithub(githubCached, 'cached');
} catch { /* Use the static content and browser locale. */ }
setLanguage(language);
renderFollowers({ animate: true });
renderGithub({ animate: true });
refreshButton?.addEventListener('click', () => refreshStatistics({ animate: true, forceLive: true }));
refreshStatistics();
setInterval(() => {
  if (!document.hidden) {
    refreshFollowers();
    refreshGithub();
  }
}, 60000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    refreshFollowers();
    refreshGithub();
  }
  else {
    followerReels.finish();
    githubReels.finish();
  }
});
reducedMotion.addEventListener('change', () => {
  if (reducedMotion.matches) {
    followerReels.finish();
    githubReels.finish();
  }
});

galleryNav.addEventListener('click', event => {
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
  if (getComputedStyle(gallerySection).position === 'sticky' && gallery.open(galleryNav)) event.preventDefault();
});

// Both project links use the same radio controls as the hardware demo.
const playground = document.getElementById('playground');
const board = playground.querySelector('.pcb-board');
for (const button of document.querySelectorAll('[data-try-engine]')) {
  const radio = playground.querySelector(`input[value="${button.dataset.tryEngine}"]`);
  button.hidden = false;
  button.addEventListener('click', () => {
    const { top, bottom } = playground.getBoundingClientRect();
    if (top < bannerHeight || bottom > innerHeight) {
      playground.scrollIntoView({ block: 'center' });
    }
    radio.checked = true;
    radio.dispatchEvent(new Event('change', { bubbles: true }));
    const focusTarget = board.closest('[inert]') ? radio : board;
    focusTarget.focus({ preventScroll: true });
  });
}

if ('IntersectionObserver' in window) {
  const projects = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.remove('defer-preview');
      projects.unobserve(entry.target);
    }
  }, { rootMargin: '320px 0px' });
  for (const link of document.querySelectorAll('.project-preview')) {
    link.classList.add('defer-preview');
    projects.observe(link);
  }
}
const projectViewer = document.querySelector('.project-viewer');
if (typeof projectViewer.showModal === 'function') {
  const photo = projectViewer.querySelector('img');
  for (const link of document.querySelectorAll('.project-preview')) {
    link.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
      event.preventDefault();
      projectViewer.querySelector('h2').textContent = link.closest('article').querySelector('h3').textContent;
      photo.alt = link.querySelector('img').alt;
      photo.src = link.href;
      projectViewer.showModal();
    });
  }
  projectViewer.querySelector('button').addEventListener('click', () => projectViewer.close());
  projectViewer.addEventListener('click', event => {
    if (event.target === projectViewer) projectViewer.close();
  });
  projectViewer.addEventListener('close', () => {
    if (!projectViewer.open) photo.removeAttribute('src');
  });
}

const address = document.querySelector('.contact-address');
initPixelMotion(document.getElementById('profile-name'), address);
const copyEmail = document.querySelector('[data-copy-email]');
if (navigator.clipboard?.writeText) {
  const status = document.querySelector('.copy-status');
  let clearStatus;
  copyEmail.hidden = false;
  copyEmail.addEventListener('click', async () => {
    clearTimeout(clearStatus);
    try {
      await navigator.clipboard.writeText(address.textContent.trim());
      status.textContent = language === 'en' ? 'Copied' : '已复制';
      address.dispatchEvent(new Event('email-copied'));
    } catch {
      const range = document.createRange();
      range.selectNodeContents(address);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      status.textContent = language === 'en' ? 'Select Copy to finish' : '请手动复制';
    }
    clearStatus = setTimeout(() => { status.textContent = ''; }, 2400);
  });
}
