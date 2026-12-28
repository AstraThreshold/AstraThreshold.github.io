import { copyFile, lstat, mkdir, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { validGithubSnapshot } from '../github-stats.js';
import { boardAssets } from '../boards.js';
import { pcbPreviewBounds } from '../simulator/tools/pcb-preview.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.join(root, 'dist');
const required = ['index.html', 'styles.css', 'script.js', 'github-stats.js', 'rolling-counter.js', 'gallery.js', 'boards.js', 'board-editor.js', 'board-model.js', 'board-astra.js', 'board-rotation.js', 'board-controls.js', 'board-navigator.js', 'board-pointer.js', 'boards.css', 'logo-glow.js', 'pixel-motion.js', 'adaptive-cursor.js', 'theme.js', 'oled-playground.js', 'oled-clock.js', 'oled-grid.js', 'oled-keys.js', 'oled-stage.js', 'oled-model.js', 'oled-playground.css'];
const optional = ['404.html', 'robots.txt', 'sitemap.xml', 'site.webmanifest', '.nojekyll'];
const assetExtensions = new Set(['.svg', '.png', '.jpg', '.jpeg', '.webp', '.avif', '.gif', '.ico', '.woff', '.woff2', '.wasm']);
let count = 0;

// Keep every authored CJK character in the embedded fonts when content changes.
const fontCoverage = JSON.parse(await readFile(path.join(root, 'assets/fonts/coverage.json'), 'utf8'));
const coveredCharacters = new Set(fontCoverage.characters);
const latinCoverage = JSON.parse(await readFile(path.join(root, 'assets/fonts/latin-coverage.json'), 'utf8'));
const coveredLatin = new Set(latinCoverage.characters);
const fontSources = [...required, ...optional].filter(file => /\.(html|css|js)$/.test(file));
const cjkPattern = /[\u2e80-\u9fff\uf900-\ufaff\ufe10-\ufe1f\ufe30-\ufe4f\uff00-\uffef\u{20000}-\u{323af}]/gu;
for (const file of [...fontSources, 'scripts/build.mjs']) {
  const source = await readFile(path.join(root, file), 'utf8').catch(error => {
    if (optional.includes(file) && error.code === 'ENOENT') return '';
    throw error;
  });
  const missing = [...new Set(source.match(cjkPattern))].filter(character => !coveredCharacters.has(character));
  if (missing.length) throw new Error(`Embedded PingFang lacks ${missing.join('')} in ${file}; regenerate with scripts/prepare-pingfang.py.`);
  const cjkCharacters = new Set(source.match(cjkPattern));
  const missingLatin = [...new Set(source)].filter(character => character.codePointAt(0) >= 0x20 && !cjkCharacters.has(character) && !coveredLatin.has(character));
  if (missingLatin.length) throw new Error(`Embedded Latin fonts lack ${missingLatin.join('')} in ${file}; regenerate with scripts/prepare-latin-fonts.py.`);
}
for (const face of fontCoverage.faces) {
  if (!/^pingfang-sc-(light|regular|semibold)\.[a-f0-9]{12}\.woff2$/.test(face.file)) throw new Error('Invalid webfont asset.');
  await readFile(path.join(root, 'assets/fonts', face.file));
}
for (const face of latinCoverage.faces) {
  if (!/^(serif|mono|sans|symbols)-(regular|bold|italic|bold-italic)\.[a-f0-9]{12}\.woff2$/.test(face.file)) throw new Error('Invalid Latin webfont asset.');
  await readFile(path.join(root, 'assets/fonts', face.file));
}

async function exists(file) {
  try { return await lstat(file); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

// Only replace this checkout's literal dist directory, never a linked target.
const previous = await exists(output);
if (previous) {
  if (previous.isSymbolicLink() || !previous.isDirectory()) throw new Error('dist must be a regular directory.');
  const [actualRoot, actualOutput] = await Promise.all([realpath(root), realpath(output)]);
  if (path.relative(actualRoot, actualOutput) !== 'dist') throw new Error('Refusing to replace dist outside this checkout.');
}
for (const file of required) {
  const info = await exists(path.join(root, file));
  if (!info?.isFile() || info.isSymbolicLink()) throw new Error(`Missing regular source file: ${file}`);
}
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });

async function copy(source, destination) {
  const info = await lstat(source);
  if (info.isSymbolicLink() || !info.isFile()) throw new Error(`Unsupported source: ${source}`);
  await mkdir(path.dirname(destination), { recursive: true });
  await copyFile(source, destination);
  count++;
}
for (const file of required) await copy(path.join(root, file), path.join(output, file));
for (const file of optional) {
  if (await exists(path.join(root, file))) await copy(path.join(root, file), path.join(output, file));
}

async function copyAssets(relative) {
  const source = path.join(root, relative);
  const info = await lstat(source);
  if (info.isSymbolicLink()) throw new Error(`Linked assets are not supported: ${relative}`);
  if (info.isDirectory()) {
    if (relative === path.join('assets', 'boards')) return;
    for (const item of await readdir(source)) {
      if (!item.startsWith('.')) await copyAssets(path.join(relative, item));
    }
  } else if (info.isFile() && (assetExtensions.has(path.extname(relative).toLowerCase()) || ['assets/simulator/engines.json', 'assets/simulator/source.zip', 'assets/data/bilibili.json', 'assets/data/github.json', 'assets/fonts/pingfang.css', 'assets/fonts/latin.css', 'assets/fonts/CASCADIA-LICENSE.txt', 'assets/icons/LICENSE-octicons.txt', 'assets/icons/LICENSE-simple-icons.txt', 'assets/icons/LICENSE-heroicons.txt'].includes(relative.split(path.sep).join('/')))) {
    await copy(source, path.join(output, relative));
  }
}
if (await exists(path.join(root, 'assets'))) await copyAssets('assets');
const modelVersion = createHash('sha256');
for (const file of boardAssets()) {
  await copy(path.join(root, file), path.join(output, file));
  if (/-((front|reverse)-tex|mesh|display|model-mini)\./.test(file)) {
    modelVersion.update(await readFile(path.join(output, file)));
  }
}
// Loading an archive or a raw binary on page view opens download managers such as IDM.
// Both the normal and compatibility paths are JSON data, including retries.
const meshAsset = 'assets/simulator/astra-core-mesh.json';
const meshFallback = 'assets/simulator/astra-core-mesh-raw.json';
const mesh = await readFile(path.join(root, 'assets/simulator/astra-core-mesh.bin'));
const previewBounds = JSON.stringify(pcbPreviewBounds(mesh));
for (const [file, encoding, bytes] of [
  [meshAsset, 'gzip+base64', gzipSync(mesh, { level: 9 })],
  [meshFallback, 'base64', mesh]
]) {
  await writeFile(path.join(output, file), JSON.stringify({ encoding, data: bytes.toString('base64') }));
  count++;
}

// Keep the entry module and its imports on the same fresh source version.
const modules = required.filter(file => file.endsWith('.js'));
const moduleContents = await Promise.all(modules.map(file => readFile(path.join(output, file), 'utf8')));
const engineManifestText = await readFile(path.join(output, 'assets/simulator/engines.json'), 'utf8');
const engineManifest = JSON.parse(engineManifestText);
for (const name of ['modern', 'lite']) {
  const binary = await readFile(path.join(output, `assets/simulator/${name}.wasm`));
  if (binary.length !== engineManifest[name]?.bytes || createHash('sha256').update(binary).digest('hex') !== engineManifest[name]?.sha256) {
    throw new Error(`OLED engine ${name} does not match its checked-in manifest; rebuild with simulator/build.py.`);
  }
}
const moduleVersion = createHash('sha256').update(moduleContents.join('\0')).update(engineManifestText).update(modelVersion.digest()).digest('hex').slice(0, 12);
for (let i = 0; i < modules.length; i++) {
  const code = moduleContents[i].replace(/(\bfrom\s*)(['"])(\.\/[^'"?]+\.js)\2/g, (_match, before, quote, file) => `${before}${quote}${file}?v=${moduleVersion}${quote}`);
  await writeFile(path.join(output, modules[i]), code);
}

// A changed stylesheet gets a new URL, even while older CSS is cached.
const stylesheetVersions = new Map();
const assetVersions = new Map();
async function versionAsset(reference) {
  const relative = new URL(reference, 'https://astrathreshold.github.io/').pathname.replace(/^\/+/, '');
  const file = path.resolve(output, relative);
  if (path.relative(output, file).startsWith('..')) throw new Error('Asset must stay inside dist.');
  if (!assetVersions.has(relative)) assetVersions.set(relative, createHash('sha256').update(await readFile(file)).digest('hex').slice(0, 12));
  return `${reference}?v=${assetVersions.get(relative)}`;
}
async function versionBrandAssets(markup) {
  const pattern = /\b(src|href|content)="((?:(?:https:\/\/astrathreshold\.github\.io)?\/?assets\/brand\/[^"?#]+|\/?site\.webmanifest))"/g;
  for (const match of markup.matchAll(pattern)) {
    markup = markup.replace(match[0], `${match[1]}="${await versionAsset(match[2])}"`);
  }
  return markup;
}
const manifestPath = path.join(output, 'site.webmanifest');
if (await exists(manifestPath)) {
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  for (const icon of manifest.icons || []) icon.src = await versionAsset(icon.src);
  await writeFile(manifestPath, JSON.stringify(manifest) + '\n');
}
function preloadFonts(markup, errorPage = false) {
  const faces = [
    ...fontCoverage.faces.filter(face => face.weight === 400 || (!errorPage && face.weight === 600)),
    ...latinCoverage.faces.filter(face =>
      (face.family === 'WoooLAB Sans' && face.style === 'regular')
      || (face.family === (errorPage ? 'WoooLAB Serif' : 'WoooLAB Sans') && face.style === 'bold')
      || (!errorPage && face.family === 'WoooLAB Mono' && ['regular', 'bold'].includes(face.style)))
  ];
  const prefix = errorPage ? '/' : '';
  const links = faces.map(face => `<link rel="preload" href="${prefix}assets/fonts/${face.file}" as="font" type="font/woff2" crossorigin>`);
  return markup.replace('<!-- font-preloads -->', links.join('\n  '));
}
async function versionStylesheets(markup) {
  for (const match of markup.matchAll(/<link\b[^>]*>/g)) {
    const tag = match[0];
    if (!/\brel="stylesheet"/.test(tag)) continue;
    const href = tag.match(/\bhref="([^"]+)"/)?.[1];
    if (!href || /^(?:[a-z]+:|\/\/)/i.test(href)) continue;
    const relative = href.split(/[?#]/, 1)[0].replace(/^\/+/, '');
    const file = path.resolve(output, relative);
    if (path.relative(output, file).startsWith('..')) throw new Error('Stylesheet must stay inside dist.');
    if (!stylesheetVersions.has(relative)) {
      stylesheetVersions.set(relative, createHash('sha256').update(await readFile(file)).digest('hex').slice(0, 12));
    }
    const versionedHref = `${href.startsWith('/') ? '/' : ''}${relative}?v=${stylesheetVersions.get(relative)}`;
    markup = markup.replace(tag, tag.replace(`href="${href}"`, `href="${versionedHref}"`));
  }
  return markup;
}
// Keep the initial HTML reading useful even before JavaScript or if a request fails.
const stats = JSON.parse(await readFile(path.join(root, 'assets/data/bilibili.json'), 'utf8'));
if (stats.mid !== 43483079 || !Number.isSafeInteger(stats.followers) || stats.followers < 0 || !Number.isFinite(Date.parse(stats.updated_at))) {
  throw new Error('A verified Bilibili snapshot is required.');
}
const indexPath = path.join(output, 'index.html');
const initialTime = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(stats.updated_at));
const github = JSON.parse(await readFile(path.join(root, 'assets/data/github.json'), 'utf8'));
if (!validGithubSnapshot(github)) throw new Error('A verified GitHub snapshot is required.');
const githubTime = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(github.updated_at));
let index = (await readFile(indexPath, 'utf8'))
  .replace(/<strong id="follower-count"[^>]*>[^<]*<\/strong>/, `<strong id="follower-count" data-updated-at="${new Date(stats.updated_at).toISOString()}">${stats.followers.toLocaleString('en-US')}</strong>`)
  .replace(/(id="follower-status"[^>]*>)[^<]*/, `$1最近读取：${initialTime} (UTC+8)`)
  .replace(/<strong id="github-stars"[^>]*>[^<]*<\/strong>/, `<strong id="github-stars" data-updated-at="${new Date(github.updated_at).toISOString()}" data-repository-count="${github.repository_count}">${github.stars.toLocaleString('en-US')}</strong>`)
  .replace(/(id="github-status"[^>]*>)[^<]*/, `$1最近读取：${githubTime} (UTC+8)`);
index = index.replace(/(<a class="project-stars" data-repo="([^"]+)"[^>]*aria-label=")[^"]*("[^>]*><strong>)[^<]*(<\/strong>)/g, (match, before, repo, middle, after) => {
  const stars = github.repositories?.[repo];
  return stars === undefined ? match : `${before}${stars.toLocaleString('en-US')} GitHub stars${middle}${stars.toLocaleString('en-US')}${after}`;
});
index = index.replace(/(<span id="project-stats-date"[^>]*>)[^<]*/, `$1GitHub 数据更新于 ${githubTime} (UTC+8)。`);
index = index.replace('src="script.js"', `src="script.js?v=${moduleVersion}"`);
// Inline the scene so both illustrations inherit the page theme and motion preferences.
for (const name of ['beijing', 'cyclist']) {
  const illustration = await readFile(path.join(output, 'assets/brand', name + '.svg'), 'utf8');
  index = index.replace(new RegExp(`<img class="${name}" [^>]+>`), () => illustration.trim());
}
index = index.replace('href="assets/simulator/source.zip"', `href="${await versionAsset('assets/simulator/source.zip')}"`);
index = index.replace('src="assets/simulator/astra-core-artwork.svg"', `src="${await versionAsset('assets/simulator/astra-core-artwork.svg')}"`);
index = index.replace('src="assets/simulator/astra-core-back.svg"', `src="${await versionAsset('assets/simulator/astra-core-back.svg')}"`);
index = index.replace(`data-mesh="${meshAsset}"`, `data-mesh="${await versionAsset(meshAsset)}" data-mesh-fallback="${await versionAsset(meshFallback)}" data-preview="${previewBounds}"`);
if (!index.includes('data-mesh-fallback=') || /\bdata-mesh[^=]*="[^"]*\.(?:bin|gz|zip)\b/i.test(index)) {
  throw new Error('PCB models must use JSON resources for both load paths.');
}
await writeFile(indexPath, await versionStylesheets(await versionBrandAssets(preloadFonts(index))));
const errorPage = path.join(output, '404.html');
if (await exists(errorPage)) await writeFile(errorPage, await versionStylesheets(await versionBrandAssets(preloadFonts(await readFile(errorPage, 'utf8'), true))));
console.log(`Built ${count} public files into dist/.`);
