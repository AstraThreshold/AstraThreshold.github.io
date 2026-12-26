import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { boardAssets, catalog, views } from '../boards.js';

test('each board has a composite and every physical copper layer in order', () => {
  assert.equal(new Set(catalog.map(board => board.id)).size, catalog.length);
  for (const board of catalog) {
    const modes = views(board);
    assert.equal(modes[0], 'all');
    assert.equal(modes[1], 'top');
    for (let layer = 2; layer < board.layers; layer++) assert.equal(modes[layer], 'l' + layer);
    assert.equal(modes[board.layers], 'back');
    assert.equal(modes.length, 1 + board.layers + Number(!!board.photo) + Number(!!board.model));
    assert.ok(modes.includes(board.initial || 'all'));
  }
  assert.equal(catalog[0].initial, 'model');
  assert.equal(catalog[1].id, 'foc');
  assert.ok(catalog.slice(1).every(board => !board.initial || board.initial === 'all'));
});

test('only display images and packed viewer meshes are exported', async () => {
  const paths = boardAssets();
  assert.equal(paths.length, new Set(paths).size);
  for (const path of paths) {
    assert.match(path, /^assets\/boards\/[a-z0-9-]+(?:\.webp|-mesh\.json)$/);
    const file = await readFile(new URL('../' + path, import.meta.url));
    if (path.endsWith('.webp')) {
      assert.equal(file.toString('ascii', 8, 12), 'WEBP', path);
      continue;
    }
    const mesh = JSON.parse(file);
    assert.deepEqual(Object.keys(mesh).sort(), ['data', 'triangles']);
    const bytes = gunzipSync(Buffer.from(mesh.data, 'base64'));
    const count = (bytes.length - mesh.triangles * 12) / 10;
    assert.ok(Number.isInteger(count) && count > 0);
    for (let i = 0; i < mesh.triangles * 12; i += 4) {
      if (bytes.readUInt32LE(i) >= count) assert.fail('Invalid triangle index in ' + path);
    }
  }
});
