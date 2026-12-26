import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { boardAssets, catalog, views } from '../boards.js';
import { zoomAt } from '../board-controls.js';
import { boardHit, pinPivot } from '../board-navigator.js';
import { boardView, displayPose, dragPose, turn } from '../board-rotation.js';

test('one gesture can change direction freely and always retraces to its starting pose', () => {
  const base = turn([1,0,0, 0,1,0, 0,0,1], .39, -.53);
  const start = { x: 100, y: 120 };
  const drag = dragPose(base, start);
  const horizontal = drag({ x: 180, y: 120 });
  const vertical = drag({ x: 100, y: 160 });
  for (let i = 0; i < 20; i++) {
    assert.notDeepEqual(drag({ x: 180, y: 121 }), horizontal);
    assert.notDeepEqual(drag({ x: 101, y: 160 }), vertical);
    assert.deepEqual(drag({ x: 180, y: 120 }), horizontal);
    assert.deepEqual(drag(start), base);
  }
  assert.deepEqual(drag({ x: 180, y: 160 }), turn(base, Math.PI / 5, 14 * Math.PI / 180));
});

test('entering 3D starts on the selected copper face and tilts without turning it over', () => {
  for (const { model } of catalog) for (const back of [false, true]) {
    const flat = displayPose(model, 0, back);
    assert.equal(flat[8], back ? -1 : 1);
    assert.equal(flat[0], flat[8]);
    assert.equal(flat[4], 1);
    for (const t of [.1,.5,.8,1]) assert.ok(displayPose(model, t, back)[8] * flat[8] > 0);
  }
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

test('every board opens in 3D, followed by the composite and all physical copper layers', () => {
  assert.equal(new Set(catalog.map(board => board.id)).size, catalog.length);
  for (const board of catalog) {
    const inner = Array.from({ length: board.layers - 2 }, (_, i) => 'l' + (i + 2));
    assert.deepEqual(views(board), ['model', 'all', 'top', ...inner, 'back']);
    assert.ok(board.model.every(value => value > 0));
    assert.ok(boardAssets().includes('assets/boards/' + board.id + '-model-mini.webp'));
  }
  assert.equal(catalog[1].id, 'foc');
  assert.ok(!boardAssets().some(path => path.includes('photo')));
});

test('panned and pinched cameras keep the chosen point under the cursor', () => {
  const camera = { scale: 1.25, x: -83, y: 26 };
  const from = { x: 98, y: -44 }, to = { x: -16, y: 81 };
  for (const scale of [.4, 1, 2.75, 6]) {
    for (const target of [from, to]) {
      const next = zoomAt(camera, scale, from, target);
      for (const axis of ['x', 'y']) {
        const local = (from[axis] - camera[axis]) / camera.scale;
        assert.ok(Math.abs(next[axis] + local * scale - target[axis]) < 1e-9);
      }
    }
  }
});

test('picking finds the nearest physical surface from both sides and ignores empty space', () => {
  const triangles = [];
  for (const z of [-.4, .4, 2]) {
    for (const [x, y] of [[-5,-5], [5,-5], [0,5]]) triangles.push(x*500, y*500, z*500, 0, 0);
  }
  const mesh = { vertices: new Uint8Array(new Int16Array(triangles).buffer), indices: Uint32Array.from({ length: 9 }, (_, i) => i) };
  const model = [10, 10, 2];
  for (const back of [false, true]) {
    const pose = displayPose(model, 0, back);
    const { eye, fit } = boardView(model, 580, 390);
    const hit = boardHit(mesh, pose, eye, fit, 30, 0);
    const z = back ? -.4 : 2;
    assert.ok(Math.abs(hit[2] - z) < 1e-8);
    const screen = pose[0] * hit[0] * fit * .5 * eye / (eye - pose[8] * z);
    assert.ok(Math.abs(screen - 30) < 1e-8);
    assert.deepEqual(boardHit(mesh, pose, eye, fit, 240, 150), [0, 0, 0]);
  }
});

test('rotating around a component holds its projection fixed without accumulated drift', () => {
  for (const { model } of catalog) for (const back of [false, true]) {
    const pose = turn(displayPose(model, 1, back), .52, -.14);
    const { eye, fit } = boardView(model, 580, 390);
    const point = [.37 * model[0], -.42 * model[1], back ? -model[2] : model[2]];
    const k = fit * 2.3;
    function project(matrix, offset) {
      const axis = i => matrix[i]*point[0] + matrix[i+3]*point[1] + matrix[i+6]*point[2];
      const scale = k * .5 * eye / (eye - axis(2));
      return [offset.x + axis(0)*scale, offset.y - axis(1)*scale];
    }
    const origin = { x: 2.5, y: -80 };
    const start = project(pose, origin);
    const anchor = pinPivot(point, pose, eye, k, origin.x, origin.y);
    for (const angle of [.18, 1.9, -2.2, 4.15]) {
      const next = turn(pose, angle, .7 * angle);
      const check = project(next, anchor(next));
      check.forEach((v, i) => assert.ok(Math.abs(v - start[i]) < 1e-8));
    }
    assert.deepEqual(anchor(pose), origin);
  }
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
