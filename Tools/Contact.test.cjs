'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {Match} = require('../runtime/Match.cjs');
const {CT} = globalThis;

const DT = 1 / 60;
const NOISE = 1e-6;
const NEAR = 2.5;
const WALL = 80;
const HEADINGS = Array.from({length: 8}, (_, i) => -3 + i * Math.PI / 4);
const REST = {vx: 0, vy: 0, vz: 0, pitch: 0, hp: 100, alive: true, state: 'idle', grounded: true, moved: false,
  wedged: false, wedgeT: 0, digT: 0, ice: 0, dizzy: 0, zoom: 0, box: false, charm: false, diving: false,
  rope: null, ropeHooks: 0};
const REPORT = {
  yaw: HEADINGS[3],
  from: {x: 422.78, y: 219.42, z: 450.40},
  to: {x: 424.03, y: 219.42, z: 449.46},
};

const at = c => `(${[c.x, c.y, c.z].map(v => v.toFixed(4)).join(', ')}) yaw ${c.yaw.toFixed(4)}`;
const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const derive = (base, own) => Object.create(base, Object.getOwnPropertyDescriptors(own));
const create = () => new Match({level: 'winter', seed: 476, scheme: 'mayhem', players: 2, catsPerTeam: 2,
  crateRate: 0, suddenDeath: 999, turnTime: 99});

function inspect(match) {
  const {sim} = match, {terrain} = sim, radii = [];
  const quiet = derive(sim, {arena: null, emit() {}, damage() {}});
  const cat = (x, y, z, yaw = 0) => ({...sim.cats[0], ...REST, x, y, z, yaw});
  const probe = cat(terrain.W / 2, terrain.H + 200, terrain.D / 2);
  terrain.sphereHit = function (x, y, z, r) {
    radii.push(r);
    return CT.Terrain.prototype.sphereHit.call(this, x, y, z, r);
  };
  try { quiet._walk(probe, 1, DT); } finally { delete terrain.sphereHit; }
  const radius = Math.max(...radii), stride = Math.hypot(probe.vx, probe.vz) * DT;
  assert.ok(Number.isFinite(radius) && radius > 0 && stride > 0, 'walking radius and speed can be measured');
  return {match, sim, terrain, quiet, surface: CT.aimSurface(sim), radius, stride, cat};
}

let shared = null;
const open = () => shared || (shared = inspect(create()));

function playing() {
  const world = inspect(create());
  for (let i = 0; world.sim.turn.phase !== 'aim'; i++) {
    assert.ok(i < 1200, 'the first turn begins');
    world.match.step();
  }
  world.sim.objs = [];
  return world;
}

function slab(base, shape) {
  const terrain = new CT.Terrain(160, 240, 160, 8);
  terrain.generate(shape);
  const level = derive(base.sim.level, {props: [], fixtures: []});
  const quiet = derive(base.quiet, {terrain, level});
  return {...base, sim: quiet, quiet, terrain, surface: terrain};
}

function overlap(hits, radius) {
  if (!hits(radius)) return 0;
  let bad = radius, good = null;
  for (let r = radius - .02; r > 0; r -= .02) {
    if (!hits(r)) { good = r; break; }
    bad = r;
  }
  if (good === null) return radius;
  for (let i = 0; i < 40; i++) {
    const middle = (bad + good) / 2;
    if (hits(middle)) bad = middle; else good = middle;
  }
  return radius - good;
}

const measure = (world, c) => ({
  terrain: overlap(r => world.terrain.sphereHit(c.x, c.y, c.z, r), world.radius),
  prop: overlap(r => !!CT.Levels.contact(world.sim, c.x, c.y, c.z, r), world.radius),
});
const total = d => Math.max(d.terrain, d.prop);
const describe = d => total(d) === 0 ? 'clear'
  : `terrain ${d.terrain.toFixed(6)}, prop ${d.prop.toFixed(6)}, ${total(d) > NOISE ? 'real overlap' : 'numerical noise'}`;
const line = h => `tick ${h.tick} from ${at(h.from)} to ${at(h.to)}`
  + (h.walked ? ` [after _walk: ${describe(h.walked)}]` : '') + ` [end of tick: ${describe(h.end)}]`;
function report(name, hits) {
  if (!hits.length) return `${name}: clear`;
  const deepest = hits.reduce((a, b) => total(b.end) > total(a.end) ? b : a);
  return `${name}: ${hits.length} ticks in a solid; first ${line(hits[0])}; deepest ${line(deepest)}`;
}

function drive(world, cat, ticks) {
  const {quiet, surface, sim} = world, hits = [];
  let walks = 0;
  for (let tick = 0; tick < ticks; tick++) {
    const from = {...cat};
    let walked = {terrain: 0, prop: 0};
    if (cat.grounded) {
      quiet._walk(cat, 1, DT);
      walked = measure(world, cat);
      walks++;
    }
    if (cat.grounded) quiet._checkFooting(cat, surface);
    if (!cat.grounded) quiet._catAir(cat, DT);
    const end = measure(world, cat);
    if (total(walked) || total(end)) hits.push({tick, from, to: {...cat}, walked, end});
    if (cat.y < sim.turn.waterLevel - 4) break;
  }
  return {hits, walks};
}

function place(world, start) {
  const {x, y, z, yaw, vx, vy, vz, grounded, state, wedged} = start;
  return Object.assign(world.sim.activeCat(), REST,
    {x, y, z, yaw, vx, vy, vz, grounded, state, wedged, jumpAt: undefined});
}

function play(world, ticks) {
  const {match, sim} = world, cat = sim.activeCat(), hits = [];
  let tick = 0;
  for (; tick < ticks && sim.turn.phase === 'aim' && cat.alive; tick++) {
    const from = {...cat};
    match.step({held: {fwd: true}});
    const end = measure(world, cat);
    if (total(end)) hits.push({tick, from, to: {...cat}, end});
  }
  return {hits, ticks: tick};
}

function settle(world, pose) {
  const nudges = [0, .0051, -.0051];
  for (const dx of nudges) for (const dy of nudges) for (const dz of nudges) {
    const c = world.cat(pose.x + dx, pose.y + dy, pose.z + dz, pose.yaw);
    if (!total(measure(world, c))) return Object.assign(c, {wedged: true});
  }
  return null;
}

function flights(world, ball) {
  const {sim, radius} = world, index = sim.level.props.indexOf(ball), list = [];
  const touch = (c, pad = radius) => !!CT.Levels.contact(sim, c.x, c.y, c.z, pad, null, index);
  let top = ball.y + ball.h + radius + 8;
  while (top >= ball.y && !touch({x: ball.x, y: top, z: ball.z})) top--;
  assert.ok(top >= ball.y, 'the ball has collision');
  for (const yaw of HEADINGS) for (const height of [top - 6, top - 18, ball.y + ball.h / 2]) {
    const dx = Math.cos(yaw), dz = Math.sin(yaw);
    let inside = false;
    for (let d = 2; d <= 160; d += 2) {
      const c = world.cat(ball.x - dx * d, height, ball.z - dz * d, yaw);
      if (touch(c)) { inside = true; continue; }
      if (!inside) break;
      if (touch(c, radius + NEAR) || total(measure(world, c))) continue;
      list.push(Object.assign(c, {grounded: false, state: 'air', vx: dx * 170, vy: 30, vz: dz * 170}));
      break;
    }
  }
  return list;
}

test('the depth gauge tells real overlap from rounding on a flat wall', () => {
  const world = slab(open(), x => x - WALL);
  for (const deep of [1e-7, .01, .5, 1, 1.5]) {
    const found = measure(world, {x: WALL - world.radius + deep, y: 120, z: 80});
    assert.ok(Math.abs(found.terrain - deep) < 1e-9, `depth ${deep} was measured as ${found.terrain}`);
    assert.equal(found.prop, 0, 'a bare wall is not a prop');
    assert.equal(describe(found).includes('numerical noise'), deep < NOISE, `depth ${deep} has the wrong label`);
  }
  assert.equal(total(measure(world, {x: WALL - world.radius - 1e-7, y: 120, z: 80})), 0, 'a near miss is clear');
});

test('a step against an overhanging lid never ends inside the lid', t => {
  const world = slab(open(), (x, y) => Math.min(x - WALL, y - WALL)), hits = [];
  let cases = 0;
  for (const space of [.01, .5, 1, 1.4]) for (const yaw of [-.6, 0, .6]) {
    for (let y = WALL - 6; y < WALL + 16; y += .35) {
      const cat = world.cat(WALL - world.radius - space, y, 80, yaw);
      assert.equal(total(measure(world, cat)), 0, `the start is clear at ${at(cat)}`);
      hits.push(...drive(world, cat, 1).hits);
      cases++;
    }
  }
  t.diagnostic(`${cases} steps, ${report('lid', hits)}`);
  assert.equal(hits.length, 0, report('lid', hits));
});

test('a cat still walks off an edge below a lid and still stops at a full wall', () => {
  const world = slab(open(), (x, y) => Math.min(x - WALL, y - WALL)), {quiet, radius, stride} = world;
  const below = world.cat(WALL - radius - .01, WALL - 20, 80), wall = world.cat(WALL - radius - .01, WALL + 20, 80);
  const start = below.x, stop = {...wall};
  quiet._walk(below, 1, DT);
  assert.ok(Math.abs(below.x - start - stride) < 1e-9, `walked ${below.x - start} instead of ${stride}`);
  assert.equal(below.grounded, false, 'nothing supports the cat below the lid');
  assert.equal(total(measure(world, below)), 0, 'the cat below the lid is clear');
  quiet._walk(wall, 1, DT);
  assert.equal(gap(wall, stop), 0, `the wall let the cat move to ${at(wall)}`);
  assert.equal(wall.grounded, true, 'the wall does not push the cat into the air');
});

test('the reported winter step stays clear in the harness and in the running match', t => {
  const world = open(), start = settle(world, {...REPORT.from, yaw: REPORT.yaw});
  assert.ok(start, 'the reported start is clear within its rounding');
  const there = measure(world, REPORT.to);
  t.diagnostic(`reported end: ${describe(there)}`);
  assert.equal(there.prop, 0, 'no prop reaches the reported end');
  assert.ok(there.terrain > .01, 'the reported end still lies inside terrain, otherwise this pose is out of date');

  const game = playing(), cat = game.sim.activeCat(), guest = {...start};
  assert.ok(game.sim.cats.every(o => o === cat || !o.alive || gap(o, start) > 45), 'no other cat is close');
  place(game, start);
  const harness = drive(world, guest, 1), real = play(game, 1), drift = gap(guest, cat);
  const first = `${report('harness', harness.hits)} | ${report('match', real.hits)} | difference ${drift}`;
  t.diagnostic('one step: ' + first);
  const longer = drive(world, guest, 89), held = play(game, 89);
  const later = `${report('harness', longer.hits)} | ${report('match', held.hits)}`;
  t.diagnostic(`forward held for ${held.ticks} more ticks: ${later}`);

  assert.equal(real.ticks, 1, 'the match carried out the step');
  assert.ok(drift <= .25, `harness ends at ${at(guest)}, the match differs by ${drift}`);
  assert.equal(harness.hits.length + real.hits.length, 0, first);
  assert.equal(longer.hits.length + held.hits.length, 0, later);
});

test('flights at every winter ball end each tick outside terrain and props', t => {
  const world = open(), balls = world.sim.level.props.filter(p => p.kind === 'ball'), hits = [];
  let runs = 0, walks = 0;
  for (const ball of balls) for (const start of flights(world, ball)) {
    const found = drive(world, {...start}, 70);
    hits.push(...found.hits);
    walks += found.walks;
    runs++;
  }
  t.diagnostic(`${balls.length} balls, ${runs} flights, ${walks} walking ticks, ${report('harness', hits)}`);
  assert.ok(runs > 0 && walks > 0, `${runs} flights led to ${walks} walking ticks`);
  assert.equal(hits.length, 0, report('harness', hits));
});

test('the running match keeps the reported ball flight out of solids', t => {
  const world = open(), balls = world.sim.level.props.filter(p => p.kind === 'ball');
  const away = b => Math.hypot(b.x - REPORT.from.x, b.z - REPORT.from.z);
  const ball = balls.reduce((a, b) => away(b) < away(a) ? b : a);
  assert.ok(away(ball) < 60, `the nearest ball is ${away(ball)} from the reported pose`);
  const starts = flights(world, ball).filter(c => c.yaw === REPORT.yaw), hits = [];
  assert.ok(starts.length > 0, 'the reported heading has a flight');
  for (const start of starts) {
    const game = playing();
    place(game, start);
    const twin = drive(world, {...start}, 70), real = play(game, 70);
    t.diagnostic(`from ${at(start)}, ${real.ticks} live ticks: ${report('harness', twin.hits)} | ${report('match', real.hits)}`);
    assert.ok(real.ticks > 0, 'the match carried out the flight');
    hits.push(...real.hits);
  }
  assert.equal(hits.length, 0, report('match', hits));
});
