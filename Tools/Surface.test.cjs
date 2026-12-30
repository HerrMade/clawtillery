'use strict';
// Loose objects, shells and cats against props, thin covers, slopes and the tide.
// The tests marked [patch] need Tools/surface-extra.json in runtime/core/sim.js and fail without it.
const test = require('node:test');
const assert = require('node:assert/strict');
const {Match} = require('../runtime/Match.cjs');
const {CT} = globalThis;

const DT = 1 / 60, FLOOR = 80, CAT = 9;
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
// Kind, radius and height as used on the maps.
const KINDS = [['barrel', 25, 48], ['vase', 24, 82], ['shelf', 39, 104], ['glass', 37, 108], ['stein', 35, 82],
  ['duck', 37, 62]];
const MAPS = ['lounge', 'market', 'bath', 'aquarium', 'winter', 'orbit', 'pirates', 'tavern', 'abbey', 'hirnsdorf', 'graz', 'schloss', 'weedshop','casa','hdorf','b54','tankstelle'];
const REST = {vx: 0, vy: 0, vz: 0, pitch: 0, hp: 100, alive: true, state: 'idle', grounded: true, moved: false,
  wedged: false, wedgeT: 0, digT: 0, ice: 0, dizzy: 0, zoom: false, box: false, charm: false, diving: false,
  rope: null, ropeHooks: 0};

// The real solver on a bare world without teams or turns.
function rig(level, terrain) {
  return Object.assign(Object.create(CT.Sim.prototype), {level, terrain, cats: [], objs: [], broken: [], events: [],
    hurt: [], bounces: new Map(), cfg: {}, time: 0, nextId: 1, arena: {effects: []},
    turn: {phase: 'aim', catId: 0, team: 0, bounce: 1, wind: [0, 0], waterLevel: level.waterLevel},
    emit(e) { this.events.push(e); }, damage(c, amount) { this.hurt.push(amount); }});
}
function world(shape, props = [], size = 320, waterLevel = 0) {
  const terrain = new CT.Terrain(size, size, size);
  terrain.generate(shape);
  return rig({id: 'test', width: size, depth: size, height: size, waterLevel, props, fixtures: []}, terrain);
}
const flat = (props, water) => world((x, y) => FLOOR - y, props, 320, water);
const maps = new Map();
function map(id) {
  if (!maps.has(id)) {
    const level = CT.Levels.make(id, 476), terrain = new CT.Terrain(level.width, level.height, level.depth);
    terrain.generate(level.field);
    CT.Levels.prepareCover(level, terrain);
    maps.set(id, {level, terrain});
  }
  return rig(maps.get(id).level, maps.get(id).terrain);
}

// On the x axis through the middle of the test world, so that flat props face the four sides squarely.
const body = ([kind, r, h]) => ({kind, r, h, x: 200, y: FLOOR, z: 160});
const before = (p, [dx, dz], y, distance) => ({x: p.x - dx * distance, y, z: p.z - dz * distance});
const along = ([dx, dz], x, z) => x * dx + z * dz;
// Distance from the axis at which something of this size first touches the prop.
function edgeOf(s, p, side, y, pad) {
  for (let d = 130; d > 0; d -= .25) {
    const at = before(p, side, y, d);
    if (CT.Levels.contact(s, at.x, y, at.z, pad)) return d;
  }
  return assert.fail(`${p.kind} has no side at ${y - p.y} above its foot`);
}
const flying = (type, at, side, speed, vy = 0) => ({id: 1, kind: 'proj', type, ...at, vx: side[0] * speed, vy,
  vz: side[1] * speed, age: 0, fuse: null, yaw: 0, pitch: 0, spin: 0, rest: false, owner: 0, team: 0, target: null});
const report = list => `${list.length} cases, first: ${list.slice(0, 3).join(' | ')}`;

test('[patch] grenades rebound from the side of a prop at any height and phase of a step', t => {
  const wrong = [];
  let runs = 0;
  for (const kind of KINDS) {
    const p = body(kind), s = flat([p]);
    for (const side of SIDES) for (const height of [7, 24]) {
      const y = p.y + height, edge = edgeOf(s, p, side, y, 3);
      for (const speed of [180, 300, 500, 895]) for (let gap = 6; gap < 8; gap += .25) {
        const o = flying('hairball', before(p, side, y, edge + gap), side, speed);
        for (let i = 0; i < 20 && o.spinRate === undefined; i++) s._stepProj(o, DT, true);
        const label = `${p.kind} from ${side}, height ${height}, speed ${speed}, gap ${gap}`;
        assert.notEqual(o.spinRate, undefined, label + ': no contact');
        assert.ok(!CT.Levels.contact(s, o.x, o.y, o.z, 3), label + ': ended inside the prop');
        const back = along(side, o.vx, o.vz) / speed;
        if (back > -.3) wrong.push(`${label}: ${back.toFixed(2)} of the speed is left`);
        runs++;
      }
    }
  }
  t.diagnostic(`${runs} throws`);
  assert.equal(wrong.length, 0, report(wrong));
});

test('[patch] traps, graves and crates come off the foot of a prop', () => {
  const wrong = [];
  for (const kind of KINDS) {
    const p = body(kind), s = flat([p]);
    for (const [name, radius, bounce] of [['trap', 4, .2], ['grave', 6, .2], ['crate', 9, .1]]) for (const side of SIDES) {
      const y = p.y + radius + .6, edge = edgeOf(s, p, side, y, radius);
      const o = flying(name, before(p, side, y, edge + 6), side, 240, 60);
      let hit = false;
      for (let i = 0; i < 10 && !hit; i++) hit = s._stepBody(o, DT, radius, bounce);
      const label = `${name} at ${p.kind} from ${side}`;
      assert.ok(hit, label + ': no contact');
      const speed = along(side, o.vx, o.vz);
      if (speed >= 0) wrong.push(`${label}: still pushes with ${speed.toFixed(1)}`);
    }
  }
  assert.equal(wrong.length, 0, report(wrong));
});

test('[patch] a real low throw at a barrel bounces once, comes back and matches its preview', () => {
  const m = new Match({level: 'backyard', seed: 11, scheme: 'mayhem', players: 2, catsPerTeam: 1, crateRate: 0,
    suddenDeath: 999}), s = m.sim;
  s.terrain.generate((x, y) => 200 - y);
  Object.assign(s.level, {props: [], fixtures: []});
  Object.assign(s, {objs: [], broken: [], pendingBreaks: []});
  s.cats.forEach((c, i) => Object.assign(c, REST, {x: i ? 1200 : 400, y: 212, z: 400, hp: 1000, state: 'air',
    grounded: false}));
  for (let i = 0; s.turn.phase !== 'aim' || !s.activeCat().grounded; i++) {
    assert.ok(i < 600, 'the turn starts');
    m.step();
  }
  const c = s.activeCat(), {x, z} = c, near = 70 - 25 * .91 - 3;
  s.level.props = [{kind: 'barrel', x, y: 200, z: z + 70, r: 25, h: 48}];
  Object.assign(s.turn, {weapon: 'hairball', fuse: 3, bounce: 1, target: null, wind: [0, 0]});
  Object.assign(c, {yaw: Math.PI / 2, pitch: -.08});
  s.teams[s.turn.team].ammo.hairball = -1;
  const preview = s.traceShot(c, 'hairball', c.yaw, c.pitch, .3, 3, null);
  s._fire(c, .3);
  const shot = s.objs.find(o => o.type === 'hairball'), bounces = [];
  assert.ok(shot, 'the grenade was thrown');
  let boom = false;
  for (let i = 0; i < 400 && !boom; i++) {
    for (const e of m.step()) {
      if (e.e === 'bounce') bounces.push(i);
      if (e.e === 'boom' && e.projectileId === shot.id) boom = true;
    }
    assert.ok(shot.z - z <= near + .01, `the grenade entered the barrel at ${shot.z - z}`);
  }
  assert.ok(boom && bounces.length, 'the grenade bounced and went off');
  const burst = bounces.filter(i => i <= bounces[0] + 8).length;
  assert.ok(burst <= 2, `${burst} bounces within 8 ticks of the first`);
  assert.ok(shot.z - z < near - 10, `the grenade stayed at the barrel, ${shot.z - z} of ${near}`);
  assert.equal(preview.result, 'boom');
  const off = Math.hypot(shot.x - preview.x, shot.y - preview.y, shot.z - preview.z);
  assert.ok(off <= .01, `the preview is ${off} units off`);
});

test('[patch] a steep shot starts below a thin ceiling and hits it', () => {
  // Three units of stone, as left between two craters, closely above the ears.
  const under = 222.5, over = 225.5;
  const s = world((x, y) => Math.max(203 - y, 1.5 - Math.abs(y - 224)));
  assert.ok(s.terrain.solid(160, 224, 160) && !s.terrain.solid(160, 220, 160) && !s.terrain.solid(160, 228, 160));
  for (const y of [212.1, 212.25, 212.4]) {
    const c = {...REST, id: 1, team: 0, x: 160, y, z: 160, yaw: 0, pitch: 1.5};
    assert.ok(!s.terrain.sphereHit(c.x, c.y, c.z, CAT), 'the cat has room');
    const muzzle = s._launch(c, 'yarnRocket', null);
    assert.ok(muzzle.y < under, `the muzzle is at ${muzzle.y}, beyond the ceiling at ${under}`);
    const p = s.traceShot(c, 'yarnRocket', 0, 1.5, 1, null, null);
    assert.equal(p.result, 'boom');
    assert.ok(p.t < .2 && p.y >= under - .1 && p.y <= over, `the rocket ended at ${p.y} after ${p.t} s`);
  }
});

test('in the open the muzzle keeps its place', () => {
  const s = flat([]), y = FLOOR + 9.2;
  for (const pitch of [0, .5, 1.2, 1.5]) for (const yaw of [0, .7, 3]) {
    const c = {...REST, id: 1, team: 0, x: 160, y, z: 160, yaw, pitch}, p = s._launch(c, 'yarnRocket', null);
    const flatPart = 14 * Math.cos(pitch);
    for (const [got, want] of [[p.x, 160 + flatPart * Math.cos(yaw)], [p.y, y + 4 + 14 * Math.sin(pitch)],
      [p.z, 160 + flatPart * Math.sin(yaw)]]) assert.ok(Math.abs(got - want) < 1e-9, `${got}, expected ${want}`);
  }
});

test('[patch] a cat on a floating duck rises with the tide and can still walk', () => {
  const m = new Match({level: 'bath', seed: 476, scheme: 'mayhem', players: 2, catsPerTeam: 1, crateRate: 0,
    suddenDeath: 999}), s = m.sim;
  const ducks = s.level.props.filter(p => p.kind === 'duck' && p.y < 150);
  assert.equal(ducks.length, 2, 'two low ducks');
  s.turn.waterLevel = ducks[0].y - 2;
  s.cats.forEach((c, i) => Object.assign(c, REST, {x: ducks[i].x, y: ducks[i].y + ducks[i].h + CAT + .3, z: ducks[i].z}));
  const start = s.turn.waterLevel;
  for (let turn = 0; turn < 8; turn++) {
    s._nextTurn();
    for (let i = 0; i < 10; i++) m.step();
    s.cats.forEach((c, i) => {
      const p = ducks[i], top = Math.max(p.y, s.turn.waterLevel) + p.h, label = `water ${s.turn.waterLevel}`;
      assert.ok(c.alive && c.grounded, label + ': the cat stands');
      assert.ok(!CT.Levels.contact(s, c.x, c.y, c.z, CAT), `${label}: the cat at ${c.y} is stuck in the duck, top ${top}`);
      assert.ok(c.y - top >= CAT && c.y - top < CAT + 1, `${label}: ${c.y - top} above the top`);
      assert.ok(s.safeWalkStep(c, 0, DT, true), label + ': the cat can walk');
    });
  }
  assert.ok(s.turn.waterLevel >= start + 18, 'the tide came in');
});

test('a floating duck is hit where it floats, from four sides', () => {
  const s = map('bath'), p = s.level.props.find(o => o.kind === 'duck' && o.y < 150), lift = 15;
  s.turn.waterLevel = p.y + lift;
  // The second height lies above the duck at low water.
  for (const height of [p.h / 2, p.h - 5]) for (const side of SIDES) {
    const y = p.y + lift + height, edge = edgeOf(s, p, side, y, 0), from = before(p, side, y, edge + 40);
    const o = flying('yarnRocket', from, side, 1010);
    let result = null;
    for (let i = 0; i < 6 && !result; i++) result = s._stepProj(o, DT, true);
    const path = along(side, o.x - from.x, o.z - from.z), label = `height ${height} from ${side}`;
    assert.equal(result, 'boom', label);
    assert.ok(path >= 39.7 && path <= 42.1, `${label}: hit after ${path} instead of 40 units`);
  }
});

for (const id of MAPS) test(`fast shells and bullets stop at every prop on ${id}, from four sides`, t => {
  const s = map(id), {level} = s, surface = CT.aimSurface(s), missing = [], passed = [];
  let shots = 0;
  [...level.props, ...level.fixtures].forEach((p, index) => {
    const y = p.y + p.h / 2, name = `${p.kind} at ${[p.x, p.y, p.z].map(Math.round)}`;
    if (!CT.Levels.contact(s, p.x, y, p.z, 0, null, index)) return missing.push(name);
    for (const side of SIDES) {
      const from = before(p, side, y, 70);
      if (surface.solid(from.x, y, from.z)) continue;
      shots++;
      // More than 33 units per tick, almost three times the thickness of a pane.
      const o = flying('yarnRocket', from, side, 2000);
      let result = null;
      for (let i = 0; i < 6 && !result; i++) result = s._stepProj(o, DT, true);
      const path = along(side, o.x - from.x, o.z - from.z);
      if (result !== 'boom' || path >= 69) passed.push(`shell through ${name} from ${side}: ${result} after ${path.toFixed(1)}`);
      const hit = CT.shotTrace(s, {id: 0, x: from.x, y: y - 4, z: from.z}, [side[0], 0, side[1]], 200);
      if (!hit.solid || hit.dist >= 70) passed.push(`bullet through ${name} from ${side} after ${hit.dist}`);
    }
  });
  t.diagnostic(`${shots} approaches, without collision: ${missing.join('; ') || 'none'}`);
  assert.ok(shots > 0, 'there are props to shoot at');
  assert.equal(passed.length, 0, report(passed));
});

test('a cat knocked at high speed never crosses a prop or a floating duck', () => {
  for (const [kind, water] of [...KINDS.map(k => [k, 0]), [KINDS.find(k => k[0] === 'duck'), FLOOR + 15]]) {
    const p = body(kind), s = flat([p], water), y = (p.kind === 'duck' ? Math.max(p.y, water) : p.y) + p.h / 2;
    for (const side of SIDES) for (const speed of [400, 1500]) {
      const edge = edgeOf(s, p, side, y, CAT), label = `${p.kind} from ${side} at ${speed}, water ${water}`;
      const c = {...REST, id: 1, team: 0, yaw: 0, ...before(p, side, y, edge + 10), vx: side[0] * speed,
        vz: side[1] * speed, state: 'air', grounded: false};
      let turned = false;
      for (let i = 0; i < 14 && !c.grounded; i++) {
        s._catAir(c, DT);
        assert.ok(!CT.Levels.contact(s, c.x, c.y, c.z, CAT), `${label}: inside the prop in tick ${i}`);
        assert.ok(along(side, c.x - p.x, c.z - p.z) < 0, `${label}: on the far side in tick ${i}`);
        turned ||= along(side, c.vx, c.vz) < 0;
      }
      assert.ok(turned, label + ': no rebound');
    }
  }
});

// The factor keeps the density of the surface cells unclamped, so the slope is exact.
const hill = (degrees, ripple) => {
  const rise = Math.tan(degrees * Math.PI / 180), height = x => 200 + (x - 200) * rise + ripple * Math.sin(x / 10);
  return {height, s: world((x, y) => (height(x) - y) * .4, [], 400)};
};
const stand = (s, height) => {
  let y = height(200) + 16;
  while (!s.terrain.sphereHit(200, y - .25, 200, CAT)) y -= .25;
  return {...REST, id: 1, team: 0, yaw: 0, x: 200, y, z: 200};
};

for (const [degrees, ripple] of [[0, 2], [15, 2], [30, 1.5], [40, 0]])
  test(`walking on ${degrees} degrees with ripples of ${ripple} never leaves the ground`, () => {
    const {s, height} = hill(degrees, ripple), surface = CT.aimSurface(s);
    const highest = CAT / Math.cos(degrees * Math.PI / 180) + 2;
    for (const yaw of [0, Math.PI, Math.PI / 2, -Math.PI / 2]) {
      const c = {...stand(s, height), yaw};
      let stride = null;
      for (let i = 0; i < 60; i++) {
        const {x, z} = c, label = `yaw ${yaw.toFixed(2)}, tick ${i}`;
        s._walk(c, 1, DT);
        s._checkFooting(c, surface);
        assert.ok(c.grounded, label + ': the cat lost its footing');
        const step = Math.hypot(c.x - x, c.z - z), gap = c.y - height(c.x);
        stride ??= step;
        assert.ok(step > .5 && Math.abs(step - stride) < 1e-6, `${label}: step of ${step} after ${stride}`);
        assert.ok(gap > CAT - .4 && gap < highest, `${label}: ${gap} above the surface`);
      }
    }
    assert.equal(s.events.length, 0, 'no jump and no landing');
  });

test('a fall hurts by its speed into the surface, a slide along a slope does not', () => {
  const {s, height} = hill(40, 0), angle = 40 * Math.PI / 180, c = stand(s, height);
  Object.assign(c, {vx: -600 * Math.cos(angle), vy: -600 * Math.sin(angle), state: 'air', grounded: false});
  for (let i = 0; i < 30 && !c.grounded; i++) s._catAir(c, DT);
  assert.ok(c.grounded, 'the slide ends on the slope');
  assert.deepEqual(s.hurt, [], 'sliding is free');
  const f = flat([]), d = {...REST, id: 1, team: 0, yaw: 0, x: 160, y: FLOOR + 40, z: 160, vy: -600, state: 'air',
    grounded: false};
  for (let i = 0; i < 30 && !d.grounded; i++) f._catAir(d, DT);
  assert.ok(d.grounded && f.hurt.length === 1 && f.hurt[0] > 0, 'the same speed straight down hurts once');
});
