import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { boardAssets, catalog, views } from '../boards.js';
import { boardView, dragOrigin, turn } from '../board-rotation.js';

test('a straight gesture ignores cross-axis jitter and returns to its original pose', () => {
  const base = turn([1,0,0, 0,1,0, 0,0,1], .39, -.53);
  for (const [x, y] of [[80, 2], [3, -80]]) {
    const drag = dragOrigin(100, 120);
    const at = (dx, dy) => {
      const [sx, sy] = drag(100 + dx, 120 + dy);
      return turn(base, sx / 120, sy / 120);
    };
    const start = at(x, y);
    assert.notDeepEqual(start, base);
    for (let i = 0; i < 20; i++) {
      at(-x, y);
      at(x, -y);
      assert.deepEqual(at(x, y), start);
    }
    assert.deepEqual(at(0, 0), base);
    const [a, b] = drag(100 + x, 120 + y);
    assert.ok(a === 0 || b === 0);
    turn(start, -a / 120, -b / 120).forEach((n, i) => assert.ok(Math.abs(n - base[i]) < 1e-12));
  }
  assert.deepEqual(dragOrigin(20, 30)(32, 42), [12, 12]);
});

test('each assembly fits a stationary perspective camera through a full turn', () => {
  for (const { model } of catalog) {
    const [width, height, depth] = model;
    const { eye, fit } = boardView(model, 600, 400);
    for (let angle = 0; angle < Math.PI * 2; angle += .07) {
      const pose = turn([1,0,0, 0,1,0, 0,0,1], angle, 2 * angle);
      for (const x of [-width/2, width/2]) for (const y of [-height/2, height/2]) for (const z of [-depth, depth]) {
        const axis = i => pose[i]*x + pose[i+3]*y + pose[i+6]*z;
        const factor = fit * eye / (eye - axis(2));
        assert.ok(Math.abs(axis(0) * factor) <= 600 && Math.abs(axis(1) * factor) <= 400);
      }
    }
  }
});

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
