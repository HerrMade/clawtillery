'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {Match} = require('../runtime/Match.cjs');
const {CT} = globalThis;

const DT = 1 / 60;
const MAPS = [['harbor', 476], ['abbey', 476], ['kitchen', 7]];
const COVER = [
  {level: 'casa', seed: 476, props: 8, fixtures: {}},
  {level: 'hdorf', seed: 476, props: 10, fixtures: {}},
  {level: 'hirnsdorf', seed: 476, props: 14, fixtures: {}},
  {level: 'graz', seed: 476, props: 14, fixtures: {}},
  {level: 'schloss', seed: 476, props: 12, fixtures: {}},
  {level: 'weedshop', seed: 476, props: 18, fixtures: {}},
  {level: 'tavern', seed: 476, props: 2, fixtures: {}},
  {level: 'lounge', seed: 476, props: 6, fixtures: {}},
  {level: 'market', seed: 476, props: 16, fixtures: {register: 6}},
  {level: 'bath', seed: 476, props: 6, fixtures: {tap: 2}},
  {level: 'abbey', seed: 476, props: 2, fixtures: {}},
  {level: 'winter', seed: 476, props: 10, fixtures: {bow: 4}},
];
const NEAR = 2.5;
const HEADINGS = Array.from({length: 8}, (_, i) => -3 + i * Math.PI / 4);
const REST = {vx: 0, vy: 0, vz: 0, pitch: 0, hp: 100, alive: true, state: 'idle', grounded: true, moved: false,
  wedged: false, wedgeT: 0, digT: 0, ice: 0, dizzy: 0, zoom: 0, box: false, charm: false, diving: false,
  rope: null, ropeHooks: 0};

const at = c => `(${[c.x, c.y, c.z].map(v => v.toFixed(2)).join(', ')}) yaw ${c.yaw.toFixed(2)}`;
const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const spread = (list, count) => list.length <= count ? list
  : Array.from({length: count}, (_, i) => list[Math.floor((i + .5) * list.length / count)]);
const create = (level, seed) => new Match({level, seed, scheme: 'mayhem', players: 2, catsPerTeam: 2,
  crateRate: 0, suddenDeath: 999, turnTime: 99});

function inspect(match) {
  const {sim} = match, {terrain} = sim, radii = [];
  const quiet = Object.assign(Object.create(sim), {arena: null, emit() {}, damage() {}});
  const surface = CT.aimSurface(sim);
  const cat = (x, y, z, yaw = 0) => ({...sim.cats[0], ...REST, x, y, z, yaw});
  const probe = cat(terrain.W / 2, terrain.H + 200, terrain.D / 2);
  terrain.sphereHit = function (x, y, z, r) {
    radii.push(r);
    return CT.Terrain.prototype.sphereHit.call(this, x, y, z, r);
  };
  try { quiet._walk(probe, 1, DT); } finally { delete terrain.sphereHit; }
  const radius = Math.max(...radii), stride = Math.hypot(probe.vx, probe.vz) * DT;
  assert.ok(Number.isFinite(radius) && radius > 0 && stride > 0, 'walking radius and speed can be measured');
  const blocked = c => surface.sphereHit(c.x, c.y, c.z, radius);
  const drowned = c => c.y < sim.turn.waterLevel - 4;
  const floor = (x, z, high, low) => {
    for (let y = high; y > low; y -= 2) if (surface.solid(x, y, z)) return y;
    return null;
  };
  const stand = (x, y, z, yaw = 0) => {
    for (let lift = -2; lift <= 8; lift += .5) {
      const c = cat(x, y + radius + lift, z, yaw);
      if (blocked(c)) continue;
      if (c.y < sim.turn.waterLevel + 5) return null;
      quiet._checkFooting(c, surface);
      return c.grounded ? c : null;
    }
    return null;
  };
  return {match, sim, terrain, quiet, surface, radius, stride, cat, blocked, drowned, floor, stand};
}

const cache = new Map();
function open(level, seed) {
  const id = level + '/' + seed;
  if (!cache.has(id)) cache.set(id, inspect(create(level, seed)));
  return cache.get(id);
}

function playing(level, seed) {
  const world = inspect(create(level, seed)), {match, sim} = world;
  for (let i = 0; sim.turn.phase !== 'aim'; i++) {
    assert.ok(i < 1200, 'the first turn begins');
    match.step();
  }
  sim.objs = [];
  return world;
}

function spots(world, count) {
  const found = world.terrain.surfacePoints(48).filter(p => p.ny > .75)
    .map(p => world.stand(p.x, p.y, p.z)).filter(Boolean);
  assert.ok(found.length >= 8, 'the map offers places to stand, found ' + found.length);
  return spread(found, count);
}

function advance(world, cat, walking, label) {
  const {quiet, surface, radius, stride} = world, from = {...cat};
  if (cat.grounded && walking) {
    quiet._walk(cat, 1, DT);
    const moved = Math.hypot(cat.x - from.x, cat.z - from.z);
    if (moved > stride + 1e-6) assert.fail(`${label}: walked ${moved} instead of at most ${stride} from ${at(from)}`);
  }
  if (cat.grounded) quiet._checkFooting(cat, surface);
  if (!cat.grounded) quiet._catAir(cat, DT);
  if (!(gap(from, cat) < radius * 1.5)) assert.fail(`${label}: jumped from ${at(from)} to ${at(cat)} in one tick`);
  if (world.blocked(cat)) assert.fail(`${label}: moved from ${at(from)} into a solid at ${at(cat)}`);
}

function travel(world, cat, ticks, label, watch = null) {
  for (let i = 0; i < ticks; i++) {
    const grounded = cat.grounded;
    advance(world, cat, true, label);
    if (watch) watch(cat, grounded);
    if (world.drowned(cat)) return 'water';
  }
  return cat.grounded ? 'ground' : 'air';
}

const place = b => `${b.kind} at ${[b.x, b.base, b.z].map(v => v.toFixed(1)).join(', ')}`;
const sample = found => [...new Set(found.map(b => b.kind))]
  .flatMap(kind => spread(found.filter(b => b.kind === kind), 6));

function bodies(world) {
  const {sim, radius} = world, props = sim.level.props || [], fixtures = sim.level.fixtures || [];
  return [...props, ...fixtures].map((prop, index) => {
    assert.ok([prop.x, prop.y, prop.z, prop.r, prop.h].every(Number.isFinite), `object ${index} has finite geometry`);
    const touch = (c, pad = radius) => CT.Levels.contact(sim, c.x, c.y, c.z, pad, null, index);
    const body = {x: prop.x, z: prop.z, base: prop.y, height: prop.h, kind: String(prop.kind),
      fixture: index >= props.length, top: null, touch,
      near: c => !!touch(c, radius + NEAR),
      holds: c => (touch({x: c.x, y: c.y - NEAR, z: c.z}) || [0, 0, 0])[1] > .55};
    for (let y = prop.y + prop.h + radius + 8; y >= prop.y && body.top === null; y--) {
      if (touch({x: prop.x, y, z: prop.z})) body.top = y;
    }
    return body;
  });
}

function approach(world, body, yaw, height, label) {
  const dx = Math.cos(yaw), dz = Math.sin(yaw);
  let inside = null;
  for (let d = 2; d <= 160; d += 2) {
    const start = world.cat(body.x - dx * d, height, body.z - dz * d, yaw);
    if (body.touch(start)) { inside = start; continue; }
    if (!inside) return null;
    if (body.near(start) || world.blocked(start)) continue;
    const n = body.touch(inside), length = Math.hypot(n[0], n[1], n[2]);
    assert.ok(Math.abs(length - 1) < .05, `${label}: contact normal has length ${length} at ${at(inside)}`);
    return Object.assign(start, {grounded: false, state: 'air', vx: dx * 170, vy: 30, vz: dz * 170});
  }
  return null;
}

function walkup(world, body, yaw) {
  for (let d = 4; d <= 160; d += 4) {
    const x = body.x - Math.cos(yaw) * d, z = body.z - Math.sin(yaw) * d;
    const y = world.floor(x, z, body.base + 24, body.base - 40);
    const start = y === null ? null : world.stand(x, y, z, yaw);
    if (start && !body.near(start)) return start;
  }
  return null;
}

for (const [level, seed] of MAPS) test(`walking cats stay out of every solid on ${level}/${seed}`, t => {
  const world = open(level, seed), {terrain, radius} = world, ends = {ground: 0, air: 0, water: 0};
  const starts = spots(world, 20);
  let moved = 0;
  const go = (start, yaw, ticks) => {
    const cat = {...start, yaw};
    ends[travel(world, cat, ticks, level)]++;
    if (gap(start, cat) > radius) moved++;
  };
  for (const start of starts) {
    for (const yaw of HEADINGS) go(start, yaw, 60);
    go(start, Math.atan2(terrain.D / 2 - start.z, terrain.W / 2 - start.x), 240);
  }
  assert.ok(moved >= starts.length, `only ${moved} walks went anywhere`);
  t.diagnostic(`${level}: ${JSON.stringify(ends)}`);
});

for (const [level, seed] of MAPS) test(`safeWalkStep promises only what _walk delivers on ${level}/${seed}`, t => {
  const world = open(level, seed), {sim, quiet, stride} = world;
  let steps = 0, stops = 0;
  for (const start of spots(world, 12)) for (const yaw of HEADINGS) {
    const cat = {...start, yaw};
    for (let i = 0; i < 70; i++) {
      const before = JSON.stringify(cat), events = sim.events.length;
      const safe = sim.safeWalkStep(cat, yaw, DT), brisk = sim.safeWalkStep(cat, yaw, DT, true);
      assert.equal(JSON.stringify(cat), before, 'the prediction leaves the cat alone');
      assert.equal(sim.events.length, events, 'the prediction emits nothing');
      if (!safe) {
        assert.equal(brisk, false, `${level}: requiring progress cannot make a step safe at ${at(cat)}`);
        stops++;
        break;
      }
      const bare = {...cat};
      quiet._walk(bare, 1, DT);
      const progress = (bare.x - cat.x) * Math.cos(yaw) + (bare.z - cat.z) * Math.sin(yaw);
      assert.equal(brisk, progress >= stride * .2,
        `${level}: predicted progress ${brisk}, walked ${progress} of ${stride} at ${at(cat)}`);
      const from = at(cat);
      advance(world, cat, true, level);
      if (!cat.grounded) for (let k = 0; k < 31; k++) advance(world, cat, false, level);
      assert.ok(cat.grounded && !world.drowned(cat), `${level}: safe step from ${from} ended at ${at(cat)}`);
      steps++;
    }
  }
  assert.ok(steps > 100, `only ${steps} safe steps`);
  t.diagnostic(`${level}: ${steps} safe steps, ${stops} refusals`);
});

for (const {level, seed, props, fixtures} of COVER) test(`props stop cats from the air, the ground and the top on ${level}/${seed}`, t => {
  const world = open(level, seed), found = bodies(world);
  const count = found.filter(b => !b.fixture).length;
  assert.ok(count >= props, `${level} needs at least ${props} props for this test, found ${count}`);
  for (const [kind, least] of Object.entries(fixtures)) {
    const n = found.filter(b => b.fixture && b.kind === kind).length;
    assert.ok(n >= least, `${level} needs at least ${least} fixtures of kind ${kind}, found ${n}`);
  }
  const ghosts = found.filter(b => b.top === null);
  assert.equal(ghosts.length, 0, `${level}: intact objects without collision: ${ghosts.map(place).join('; ')}`);

  const chosen = sample(found), hits = {top: new Set(), air: new Set(), ground: new Set()};
  let runs = 0;
  const go = (cat, ticks, label, watch) => {
    if (!cat || world.blocked(cat)) return;
    runs++;
    travel(world, cat, ticks, label, watch);
  };
  for (const body of chosen) {
    const label = `${level} ${body.kind}`;
    const onTop = c => { if (c.grounded && body.holds(c)) hits.top.add(body); };
    const inAir = (c, grounded) => { if (!grounded && body.near(c)) hits.air.add(body); };
    const onFoot = (c, grounded) => {
      if (grounded && c.grounded && body.near(c) && !body.holds(c)) hits.ground.add(body);
    };
    go(Object.assign(world.cat(body.x + 3, body.top + 70, body.z), {grounded: false, state: 'air', vy: -200}),
      150, label + ' from above', onTop);
    const roof = world.stand(body.x, body.top - world.radius, body.z);
    if (roof) onTop(roof);
    for (const yaw of HEADINGS) {
      for (const height of [body.top - 6, body.top - 18, body.base + body.height / 2]) {
        go(approach(world, body, yaw, height, label), 70, label + ' from the air', inAir);
      }
      const start = walkup(world, body, yaw);
      if (start) {
        const distance = Math.hypot(start.x - body.x, start.z - body.z);
        go(start, Math.max(80, Math.ceil(distance / world.stride) + 20), label + ' from the ground', onFoot);
      }
      if (roof) go({...roof, yaw}, 80, label + ' from its top');
    }
  }

  const missed = chosen.filter(b => !Object.values(hits).some(set => set.has(b)));
  assert.equal(missed.length, 0, `${level}: no cat ever touched ${missed.map(place).join('; ')}`);
  const enough = Math.ceil(chosen.length / 4);
  for (const [way, set] of Object.entries(hits)) {
    assert.ok(set.size >= enough, `${level}: ${way} contact with ${set.size} of ${chosen.length} objects, need ${enough}`);
  }
  for (const kind of Object.keys(fixtures)) {
    assert.ok(chosen.some(b => b.fixture && b.kind === kind && (hits.air.has(b) || hits.ground.has(b))),
      `${level}: no cat ran or flew into a ${kind}`);
  }
  t.diagnostic(`${level}: ${found.length} objects, ${found.length - count} fixtures, ${runs} runs, `
    + `top/air/ground contact ${hits.top.size}/${hits.air.size}/${hits.ground.size} of ${chosen.length}: `
    + [...new Set(chosen.map(b => b.kind))].join(', '));
});

test('fresh craters on harbor have no hidden walls or holes', () => {
  const world = open('harbor', 476), {terrain} = world, before = terrain.d.slice();
  try {
    for (const spot of spots(world, 6)) {
      terrain.carve(spot.x, spot.y - world.radius, spot.z, 42);
      for (const yaw of HEADINGS) {
        travel(world, {...spot, yaw, grounded: false, state: 'air'}, 120, 'inside a crater');
        const x = spot.x - Math.cos(yaw) * 70, z = spot.z - Math.sin(yaw) * 70;
        const y = world.floor(x, z, spot.y + 60, spot.y - 90);
        const rim = y === null ? null : world.stand(x, y, z, yaw);
        if (rim) travel(world, rim, 90, 'into a crater');
      }
    }
  } finally { terrain.d.set(before); }
});

test('the running match carries out every step that safeWalkStep allows on harbor', t => {
  const world = playing('harbor', 476), {match, sim} = world, cat = sim.activeCat();
  const alone = c => sim.cats.every(o => o === cat || !o.alive || gap(o, c) > 45);
  let steps = 0;
  spots(world, 20).forEach((start, n) => {
    if (sim.turn.phase !== 'aim' || !alone(start)) return;
    Object.assign(cat, REST, {x: start.x, y: start.y, z: start.z, yaw: HEADINGS[n * 3 % HEADINGS.length]});
    for (let i = 0; i < 45 && sim.turn.phase === 'aim' && alone(cat); i++) {
      if (!sim.safeWalkStep(cat, cat.yaw, DT)) break;
      const guest = {...cat}, from = at(cat);
      advance(world, guest, true, 'harbor prediction');
      match.step({held: {fwd: true}});
      steps++;
      assert.ok(gap(guest, cat) <= .25, `prediction from ${from} says ${at(guest)}, the match says ${at(cat)}`);
      assert.ok(!world.blocked(cat), `the match moved a cat from ${from} into a solid at ${at(cat)}`);
      for (let k = 0; k < 31 && !cat.grounded; k++) {
        match.step();
        assert.ok(!world.blocked(cat), `a cat fell from ${from} into a solid at ${at(cat)}`);
      }
      assert.ok(cat.alive && cat.grounded, `safe step from ${from} ended at ${at(cat)}`);
    }
  });
  assert.ok(steps > 0, 'the active cat walked');
  t.diagnostic(`${steps} live steps`);
});

test('a cat leaving its footing never enters a wall that hangs over open space', () => {
  const {sim, quiet, radius, stride, cat} = open('harbor', 476);
  const terrain = new CT.Terrain(160, 160, 160, 8);
  terrain.addBox(112, 88, 80, 32, 16, 48);
  const bare = Object.create(quiet, {terrain: {value: terrain},
    level: {value: {...sim.level, props: [], fixtures: []}}});
  const hit = (c, dy = 0) => terrain.sphereHit(c.x, c.y + dy, c.z, radius);
  const start = cat(80 - radius - stride / 2, 76, 80), ahead = {...start, x: start.x + stride};
  assert.ok(!hit(start) && hit(ahead) && !hit(ahead, -5), 'the wall blocks the current height but not the space below');

  const walker = {...start};
  bare._walk(walker, 1, DT);
  assert.ok(!hit(walker), `walked from ${at(start)} into a solid at ${at(walker)}`);
  assert.ok(walker.grounded && gap(start, walker) < 1e-9, `the wall did not stop the cat, it went to ${at(walker)}`);

  for (const [way, from] of [['away from the wall', {...start, yaw: Math.PI}], ['below the wall', {...start, y: 64}]]) {
    const c = {...from};
    bare._walk(c, 1, DT);
    assert.ok(!c.grounded && !hit(c) && Math.abs(gap(from, c) - stride) < 1e-6,
      `${way}: the free step off the ledge went from ${at(from)} to ${at(c)}`);
  }
});

test('open water on harbor drowns a cat at the surface', () => {
  const world = playing('harbor', 476), {match, sim, terrain, radius} = world, cat = sim.activeCat();
  const water = sim.turn.waterLevel;
  const clear = (x, z) => {
    for (let y = water + 60; y >= water - 12; y -= 4) if (world.blocked({x, y, z})) return false;
    return true;
  };
  let place = null;
  for (let x = 40; x < terrain.W - 40 && !place; x += 40) {
    for (let z = 40; z < terrain.D - 40 && !place; z += 40) if (clear(x, z)) place = {x, z};
  }
  assert.ok(place, 'harbor has open water');
  Object.assign(cat, REST, place, {y: water + 50, grounded: false, state: 'air'});
  for (let i = 0; i < 240 && cat.alive; i++) match.step();
  assert.equal(cat.alive, false, `a cat survived in open water at ${at(cat)}`);
  assert.ok(cat.y > water - 4 - radius * 1.5, `the water caught the cat only at ${at(cat)}`);
});

test('a jump beside a wall that leans over the cat gets off the ground', () => {
  // By the harbor. The first bit of the way up touched the wall, which already counted as landing.
  const {match, sim, terrain} = playing('harbor', 601), cat = sim.activeCat(), start = {x: 689.8, y: 102.1, z: 569.8};
  assert.ok(terrain.sphereHit(start.x, start.y + 4, start.z, 9), 'the wall leans over the cat');
  let risen = 0;
  for (let i = 0; i < 12; i++) {
    Object.assign(cat, REST, start, {yaw: i * Math.PI / 6, jumpAt: undefined, edgeAt: undefined});
    let top = cat.y;
    match.step({held: {}, actions: [{a: 'jump'}]});
    for (let k = 0; k < 24 && !cat.grounded; k++) { top = Math.max(top, cat.y); match.step({held: {}, actions: []}); }
    if (top - start.y > 15) risen++;
  }
  assert.ok(risen >= 8, `only ${risen} of 12 headings left the ground`);
});

test('a cat slides along a wall of terrain instead of freezing', () => {
  // Between the snow platform and the presents. Walking stopped dead here at every angle towards the platform.
  const world = open('winter', 476), start = {x: 430.901, y: 128.593, z: 785.693};
  for (const yaw of [-1.408, -1.1, -.808]) {
    const cat = Object.assign(world.cat(start.x, start.y, start.z), {grounded: true, state: 'idle', yaw});
    for (let i = 0; i < 96; i++) advance(world, cat, true, 'winter wall');
    assert.ok(Math.hypot(cat.x - start.x, cat.z - start.z) > 40, `yaw ${yaw}: stuck at ${at(cat)}`);
  }
});

test('a cat keeps sliding where the wall is measured slightly off', () => {
  // On the pirate beach. 30 degrees off the wall she stood still, 15 degrees further round she ran along it.
  const world = open('pirates', 5), start = {x: 773.8, y: 133.6, z: 991.6};
  for (const yaw of [-2.618, -2.356]) {
    const cat = Object.assign(world.cat(start.x, start.y, start.z), {grounded: true, state: 'idle', yaw});
    for (let i = 0; i < 48; i++) advance(world, cat, true, 'pirate beach');
    assert.ok(Math.hypot(cat.x - start.x, cat.z - start.z) > 20, `yaw ${yaw}: stuck at ${at(cat)}`);
  }
});

test('a cat running along a wall does not stick to it', () => {
  // The wall was exactly beside her. She stood still, a few degrees to either side the way was open.
  for (const [level, x, y, z, yaw] of [
    ['kitchen', 991.94, 273.6, 254.57, -0.892], ['abbey', 1309.71, 166.11, 1412.05, 0.876],
  ]) {
    const world = open(level, 611);
    for (const turn of [-.03, 0, .03]) {
      const cat = Object.assign(world.cat(x, y, z), {grounded: true, state: 'idle', yaw: yaw + turn});
      for (let i = 0; i < 48; i++) advance(world, cat, true, level + ' wall');
      assert.ok(Math.hypot(cat.x - x, cat.z - z) > 40, `${level}, turned ${turn}: stuck at ${at(cat)}`);
    }
  }
});
