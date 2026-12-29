import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { boardAssets, catalog, layerSource, views } from '../boards.js';
import { astraGeometry } from '../board-astra.js';
import { zoomAt } from '../board-controls.js';
import { boardHit, focusPoint, orbitGuide, orbitHandle, pinPivot } from '../board-navigator.js';
import { pointerFrame } from '../board-pointer.js';
import { boardView, displayPose, dragAngles, dragPose, orbitAngles, posePath, turn } from '../board-rotation.js';

const close = (actual, expected) => actual.forEach((v, i) =>
  assert.ok(Math.abs(v - expected[i]) < 1e-8, v + ' differs from ' + expected[i]));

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

test('the Shift sphere selects free, single-axis and roll handles at different zoom levels', () => {
  const pivot = { x: 105, y: -32 };
  const { eye, fit } = boardView(catalog[0].model, 660, 380);
  for (const zoom of [.4, 1, 6]) {
    const k = fit * zoom;
    const aim = (dx, dy) => orbitHandle(pivot, { x: pivot.x + dx, y: pivot.y + dy }, 660, 380, eye, k);
    assert.equal(aim(2, -3), 'free');
    assert.equal(aim(95, 95), 'free');
    for (const sign of [-1, 1]) {
      assert.equal(aim(50 * sign, 3), 'yaw');
      assert.equal(aim(-2, 50 * sign), 'pitch');
      assert.equal(aim(30 * sign, 30), 'roll');
      assert.equal(aim(30 * sign, -30), 'roll');
    }
  }
});

test('constrained drags ignore cross-axis motion and a repeated drag keeps its pinned center', () => {
  const base = turn(displayPose(catalog[4].model), .9, -.37);
  const pivot = { x: 82, y: -56 }, start = { x: 112, y: -26 }, end = { x: 112, y: -86 };
  const next = { x: -47, y: 98 };
  const [yaw, pitch] = dragAngles(start, next);
  close(orbitAngles(start, next, 'free', pivot), [yaw, pitch, 0]);
  close(orbitAngles(start, next, 'yaw', pivot), [yaw, 0, 0]);
  close(orbitAngles(start, next, 'pitch', pivot), [0, pitch, 0]);
  const roll = orbitAngles(start, end, 'roll', pivot);
  close(roll, [0, 0, Math.PI / 2]);
  const rotated = turn(base, ...roll);
  close(rotated, base.map((v, i) => i % 3 === 0 ? -base[i+1] : i % 3 === 1 ? base[i-1] : v));
  close(turn(rotated, ...orbitAngles(end, start, 'roll', pivot)), base);

  const { eye, fit } = boardView(catalog[4].model, 660, 380);
  const hit = focusPoint(base, fit, pivot.x, pivot.y);
  const camera = pinPivot(hit, base, eye, fit, 0, 0)(rotated);
  close([camera.x, camera.y], [pivot.x - pivot.y, pivot.y + pivot.x]);
  const guide = orbitGuide(hit, pivot);
  for (const t of [0, 500]) {
    guide.begin();
    guide.move(0, 0, t, false, roll[2]);
    close(guide.sample(t).rotation, [0, 0, Math.SQRT1_2, Math.SQRT1_2]);
    close(guide.sample(t + 300).rotation, [0, 0, 0, 1]);
  }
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

test('the selected face survives a slow, failed or cached layer image', () => {
  for (const image of [
    null, { complete: false, naturalWidth: 0 }, { complete: false, naturalWidth: 198 },
    { complete: true, naturalWidth: 0 }, { complete: true, naturalWidth: 1760 }
  ]) {
    for (const view of ['top', 'all', 'l5', 'back']) {
      const source = layerSource(view, image);
      assert.equal(source.back, view === 'back');
      assert.equal(source.image, image?.naturalWidth === 1760 ? image : null);
    }
  }
});

test('returning from an arbitrary 3D pose to either layer face is a rigid shortest turn', () => {
  const model = catalog[0].model;
  const front = displayPose(model, 0);
  const back = displayPose(model, 0, true);
  const tilted = turn(displayPose(model), 1.49, -1.02);
  for (const to of [front, back]) {
    for (const from of [front, back, tilted, turn(to, Math.PI - 1e-7, .5), turn(to, 0, Math.PI)]) {
      const path = posePath(from, to);
      close(path(0), from);
      close(path(1), to);
      for (const t of [.1, .32, .5, .87]) {
        const m = path(t);
        const [a,b,c,d,e,f,g,h,i] = m;
        close([Math.hypot(a,b,c), Math.hypot(d,e,f), Math.hypot(g,h,i)], [1,1,1]);
        close([b*f-c*e, c*d-a*f, a*e-b*d], [g,h,i]);
        close(posePath(m, to)(.5), path((1 + t) / 2));
      }
    }
  }
  close(posePath(turn(front, 1.7 * Math.PI, 0), front)(.5), turn(front, -.15 * Math.PI, 0));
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

test('the driver has a native 128 by 64 panel and a pickable cover above the PCB', async () => {
  const driver = catalog.find(b => b.id === 'foc');
  assert.ok(boardAssets().includes(driver.display));
  const panel = await readFile(new URL('../' + driver.display, import.meta.url));
  assert.equal(panel.toString('ascii', 12, 16), 'VP8L');
  const header = panel.readUInt32LE(21);
  assert.deepEqual([(header & 16383) + 1, ((header >>> 14) & 16383) + 1], [128, 64]);
  const { triangles, data } = JSON.parse(await readFile(new URL('../assets/boards/foc-mesh.json', import.meta.url)));
  const raw = gunzipSync(Buffer.from(data, 'base64'));
  const mesh = {
    indices: new Uint32Array(raw.buffer, raw.byteOffset, triangles * 3),
    vertices: raw.subarray(triangles * 12)
  };
  const pose = displayPose(driver.model, 0);
  const { eye, fit } = boardView(driver.model, 600, 400);
  const hit = boardHit(mesh, pose, eye, fit, -5 * fit / 2, -20 * fit / 2);
  assert.ok(hit[2] > 1.5 && hit[2] < 1.7);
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

test('the two pointer tips mirror across the PCB and the visible tip projects onto the mouse', () => {
  const data = [];
  for (const z of [-.8, .8, 1.6]) {
    for (const [x, y] of [[-5,-5], [5,-5], [0,5]]) data.push(x*500, y*500, z*500, 0, 0);
  }
  const mesh = { vertices: new Uint8Array(new Int16Array(data).buffer), indices: Uint32Array.from({ length: 9 }, (_, i) => i) };
  const model = [10, 10, 1.6];
  const { eye, fit } = boardView(model, 600, 400);
  for (const back of [false, true]) for (const scale of [.4, 1, 6]) {
    const pose = turn(displayPose(model, 1, back), .48, .24);
    const z = back ? -.8 : 1.6;
    const point = [0,1,2].map(i => -.5*pose[i] + .3*pose[i+3] + z*pose[i+6]);
    const k = fit * scale;
    const project = ([x, y, z]) => [x, -y].map(v => v*k*.5*eye/(eye-z));
    const mouse = project(point);
    const { center, axis, gap } = pointerFrame(mesh, pose, eye, k, ...mouse);
    const dot = v => v.reduce((s, x, i) => s + x*axis[i], 0);
    close([dot(center), dot(axis), gap], [0, 1, Math.abs(z)]);
    const tips = [1,-1].map(s => center.map((x, i) => x + s*gap*axis[i]));
    close(tips.map(dot), [gap, -gap]);
    close(project(tips[Number(back)]), mouse);
  }
  const edge = pointerFrame(null, [0,0,-1, 0,1,0, 1,0,0], eye, fit, 0, 20);
  close(edge.center, [0, -40/fit, 0]);
});

test('the sphere follows the full rotation until the board stops, then only its markings recenter', () => {
  const guide = orbitGuide([1, 2, .4]);
  const origin = { x: 0, y: 0 };
  const start = [1,0,0, 0,1,0, 0,0,1];
  const camera = [0,0,0,1];
  const rotate = dragPose(start, origin);
  for (const [i, point] of [{ x: 75, y: -33 }, { x: -80, y: 123 }, { x: 118, y: 62 }].entries()) {
    const now = 50*i;
    guide.move(...dragAngles(origin, point), now);
    const [x,y,z,w] = guide.sample(now).rotation;
    close([
      1-2*(y*y+z*z), 2*(x*y+w*z), 2*(x*z-w*y),
      2*(x*y-w*z), 1-2*(x*x+z*z), 2*(y*z+w*x),
      2*(x*z+w*y), 2*(y*z-w*x), 1-2*(x*x+y*y)
    ], rotate(point));
  }
  const moved = guide.sample(100).rotation;
  close(guide.sample(200).rotation, moved);
  const returning = guide.sample(300).rotation;
  assert.ok(returning[3] > moved[3] && returning[3] < 1);
  close(guide.sample(392).rotation, camera);
  assert.equal(guide.sample(392).animate, false);
  assert.equal(guide.held, true);
  guide.move(...dragAngles(origin, { x: 119, y: 62 }), 600);
  assert.ok(guide.sample(600).rotation[3] > .9999);
  guide.release(615);
  assert.equal(guide.held, false);
  close(guide.sample(800).rotation, camera);
  assert.equal(guide.sample(800).opacity, 1);
  assert.equal(guide.sample(1300), null);
});

test('release, interrupted returns and reduced motion leave no residual sphere rotation', () => {
  const guide = orbitGuide([0, 0, 0]);
  guide.move(1, 0, 0);
  const before = guide.sample(200).rotation;
  guide.move(1.00001, 0, 200);
  const after = guide.sample(200).rotation;
  assert.ok(Math.hypot(...before.map((v, i) => after[i] - v)) < .00001);
  guide.release(202);
  close(guide.sample(202).rotation, after);
  close(guide.sample(382).rotation, [0,0,0,1]);
  assert.ok(guide.sample(590).opacity < 1);
  assert.equal(guide.sample(660), null);
  const still = orbitGuide([0, 0, 0]);
  still.move(.9, .4, 0, true);
  close(still.sample(200, true).rotation, [0,0,0,1]);
  still.release(240);
  assert.equal(still.sample(240, true), null);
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

test('astra Core shares the complete cabinet assembly with an independent six-layer view', async () => {
  const board = catalog.find(b => b.cabinet);
  assert.equal(board.id, 'astra');
  assert.deepEqual(views(board), ['model','all','top','l2','l3','l4','l5','back']);
  assert.ok(!boardAssets().includes('assets/boards/astra-mesh.json'));
  const file = await readFile(new URL('../assets/simulator/astra-core-mesh.bin', import.meta.url));
  const mesh = astraGeometry(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));
  const { vertices, indices, opaqueIndices, parts, shadows } = mesh;
  const p = new Int16Array(vertices.buffer);
  assert.equal(vertices.length, file.readUInt32LE(4) * 10);
  assert.equal(indices.length, file.readUInt32LE(8));
  assert.equal(shadows.length, file.readUInt32LE(12) * 6);
  assert.ok(opaqueIndices > 0 && opaqueIndices < indices.length);
  const areas = new Set(), solder = new Set();
  let height = 0;
  for (let i = 0; i < vertices.length / 10; i++) {
    const kind = parts[4*i + 3] - 1, z = p[5*i+2] / 500;
    areas.add(kind);
    height = Math.max(height, Math.abs(z));
    if (kind === 1) assert.equal(z, .8);
    if (kind === 2) assert.equal(z, -.8);
    if (vertices[i*10 + 6] === 161 && vertices[i*10 + 9] === 198) solder.add(Math.sign(z));
  }
  assert.deepEqual(solder, new Set([1,-1]));
  assert.equal(height, board.model[2]);
  for (const surface of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) assert.ok(areas.has(surface));
  for (let i = 0; i < indices.length; i++) {
    const kind = parts[indices[i]*4+3]-1;
    assert.ok(kind >= 0);
    assert.equal(kind >= 4 && kind <= 7, i >= opaqueIndices);
  }
  const { eye, fit } = boardView(board.model, 600, 400);
  const front = displayPose(board.model, 0);
  const back = displayPose(board.model, 0, true);
  assert.equal(boardHit(mesh, front, eye, fit, 0, 0)[2].toFixed(2), '2.02');
  assert.ok(boardHit(mesh, back, eye, fit, 0, 0)[2] <= -.8);
});

test('populated Gerber boards carry solder, with valid normals on both faces and a clear M-key', async () => {
  for (const { id } of catalog.filter(board => !board.cabinet)) {
    const path = new URL('../assets/boards/' + id + '-mesh.json', import.meta.url);
    const { triangles, data } = JSON.parse(await readFile(path));
    const bytes = gunzipSync(Buffer.from(data, 'base64'));
    const faces = new Set();
    const nose = new Set();
    // Eight populated lands have no corresponding stencil aperture.
    const capacitors = id === 'neuron' ? [
      ...[-10.18, -7.87, -5.56].flatMap(y => [[-4.58,y,1], [-2.85,y,1]]),
      [7.36,-8.68,-1], [9.09,-8.68,-1]
    ] : [];
    let halfHole = false;
    for (let i = triangles * 12; i < bytes.length; i += 10) {
      const x = bytes.readInt16LE(i) / 500;
      const z = bytes.readInt16LE(i + 4) / 500;
      const material = bytes[i + 9];
      if (id === 'neuron') {
        if (material === 215 && x < -13) halfHole = true;
        if (x >= 14.868) nose.add([x, z].join(','));
      }
      if (material !== 238) continue;
      faces.add(Math.sign(z));
      if (id === 'neuron') {
        assert.ok(x < 12 && Math.abs(z) > .4);
        const y = bytes.readInt16LE(i + 2) / 500;
        const pad = capacitors.findIndex(([a,b,side]) => side*z > .45 && Math.abs(a-x) < .54 && Math.abs(b-y) < .68);
        if (pad >= 0) capacitors.splice(pad, 1);
      }
      const normal = [6, 7, 8].map(k => bytes[i+k] / 127.5 - 1);
      assert.ok(Math.abs(Math.hypot(...normal) - 1) < .008);
    }
    if (id === 'neuron') {
      assert.deepEqual(capacitors, []);
      assert.ok(halfHole);
      for (const side of [-1, 1]) {
        assert.ok(nose.has('14.868,' + side * .4));
        assert.ok(nose.has('15.128,' + side * .25));
        assert.ok(!nose.has('15.128,' + side * .4));
      }
    }
    assert.deepEqual(faces, new Set(['neuron', 'foc'].includes(id) ? [-1, 1] : []));
  }
});
