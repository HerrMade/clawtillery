'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {Match} = require('../runtime/Match.cjs');
const {CT} = globalThis;

const DT = 1 / 60, FLOOR = 200, EXACT = .01, WIND = [.5, -.3];
const DEFAULTS = {power: .6, fuse: 3, bounce: 1, target: null};
const fired = new WeakMap();
const point = o => ({x: o.x, y: o.y, z: o.z});
const apart = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const ticksOf = o => Math.round(o.age * 60);
const LOST = ['water', 'out'];
const lossOf = ({level, turn}, o) => o.y < turn.waterLevel - 2 ? 'water' :
  o.x < -800 || o.x > level.width + 800 || o.z < -800 || o.z > level.depth + 800 ? 'out' : 'gone';
const state = sim => JSON.stringify([sim.time, sim.nextId, sim.turn, sim.cats, sim.objs, sim.teams, sim.arena,
  sim.events]);
const ahead = (c, yaw, distance) => [c.x + Math.cos(yaw) * distance, FLOOR + 1, c.z + Math.sin(yaw) * distance];
const toCentre = (m, c) => Math.atan2(m.sim.terrain.D / 2 - c.z, m.sim.terrain.W / 2 - c.x);
const create = (level, catsPerTeam = 1, seed = 11) => new Match({level, seed, scheme: 'mayhem', players: 2,
  catsPerTeam, crateRate: 0, suddenDeath: 999});

function arrange(m) {
  const s = m.sim, {W, D} = s.terrain;
  s.terrain.generate((x, y) => FLOOR - y);
  Object.assign(s.level, {props: [], fixtures: []});
  Object.assign(s, {objs: [], broken: [], pendingBreaks: []});
  Object.assign(s.arena, {effects: [], gates: []});
  s.cats.forEach((c, i) => {
    const x = W * (i % 2 ? .75 : .25), z = D * (i % 4 < 2 ? .25 : .75);
    Object.assign(c, {x, y: FLOOR + 12, z, vx: 0, vy: 0, vz: 0, hp: 1000, alive: true, state: 'air', grounded: false,
      yaw: Math.atan2(D / 2 - z, W / 2 - x), pitch: .35, wedgeT: 0, digT: 0, ice: 0, dizzy: 0, moved: false,
      box: false, charm: false, diving: false, rope: null, ropeHooks: 0});
  });
}

function ready(m) {
  const s = m.sim;
  if (s.turn.phase === 'retreat') m.step({actions: [{a: 'endRetreat'}]});
  for (let i = 0; s.turn.phase !== 'aim' || s.turn.catId === fired.get(m); i++) {
    assert.ok(i < 7200 && s.turn.phase !== 'over', 'the next turn starts');
    m.step();
  }
  for (let i = 0; i < 20; i++) m.step();
  return s.activeCat();
}

function stand(m) {
  arrange(m);
  const c = ready(m);
  assert.ok(c.grounded, 'the shooter stands on the flat floor');
  return c;
}

function buildWall(m, gap, top = FLOOR + 90) {
  const s = m.sim, x0 = s.activeCat().x, dir = x0 < s.terrain.W / 2 ? 1 : -1;
  s.terrain.generate((x, y) => {
    const u = (x - x0) * dir;
    return Math.max(FLOOR - y, Math.min(u - gap, gap + 40 - u, top - y));
  });
  return dir > 0 ? 0 : Math.PI;
}

function load(m, id, shot) {
  const s = m.sim, c = s.activeCat(), {yaw, pitch, fuse, bounce, target, wind} = {...DEFAULTS, ...shot};
  Object.assign(s.turn, {weapon: id, fuse, bounce, target});
  if (wind) s.turn.wind = wind.slice();
  Object.assign(c, {yaw, pitch});
  s.teams[s.turn.team].ammo[id] = -1;
  assert.ok(s._canUse(s.turn.team, id), id + ' is available');
  return c;
}

function release(m, type, power) {
  const s = m.sim, c = s.activeCat(), known = new Set(s.objs);
  s._fire(c, power);
  fired.set(m, c.id);
  const shots = s.objs.filter(o => !known.has(o) && o.type === type);
  assert.ok(shots.length, type + ' was fired');
  return shots;
}

function fly(m, shot, limit = 900) {
  const path = new Map();
  for (let i = 0; i < limit; i++) {
    const boom = m.step().some(e => e.e === 'boom' && e.projectileId === shot.id);
    path.set(ticksOf(shot), {...point(shot), touched: !!shot.rest || shot.spinRate != null});
    if (boom || shot.dead || !m.sim.objs.includes(shot)) {
      return {...point(shot), result: boom ? 'boom' : lossOf(m.sim, shot), ticks: ticksOf(shot), path};
    }
  }
  assert.fail(`${shot.type} is still in flight after ${limit} ticks`);
}

function duel(m, id, shot) {
  const c = load(m, id, shot), s = m.sim, from = point(c);
  const {yaw, pitch, power, fuse, target} = {...DEFAULTS, ...shot};
  const preview = s.traceShot(c, id, yaw, pitch, power, fuse, target);
  const guide = CT.throwGuide(s, c, id, power);
  const [round] = release(m, id, power);
  return {preview, guide, from, hit: fly(m, round)};
}

function matches(preview, hit, label, endings = ['boom']) {
  assert.ok(endings.includes(hit.result), `${label}: the real shot ended with ${hit.result}, expected ${endings.join('/')}`);
  assert.equal(preview.result, hit.result, `${label}: the preview ends like the real shot`);
  const off = apart(preview, hit);
  assert.ok(off <= EXACT, `${label}: real impact is ${off.toFixed(3)} units away from the preview`);
  assert.equal(hit.ticks, Math.round(preview.t * 60) + 1, `${label}: flight time in ticks`);
}

function guided(guide, hit, label) {
  const at = ([x, y, z]) => ({x, y, z});
  guide.points.forEach((p, i) => {
    const real = hit.path.get(3 * (i + 1));
    assert.ok(real && apart(real, at(p)) <= EXACT, `${label}: guide point ${i + 1} lies on the real path`);
  });
  const real = hit.path.get(guide.ticks);
  assert.ok(real, `${label}: the shot lives as long as its guide`);
  assert.ok(!hit.path.get(guide.ticks - 1)?.touched, `${label}: no contact before the guide ends`);
  if (guide.type === 'flight') return assert.ok(!real.touched, `${label}: still in free flight`);
  assert.ok(apart(real, at(guide.contact)) <= EXACT, `${label}: first contact`);
  if (guide.type === 'bounce') assert.ok(real.touched, `${label}: the real shot bounces on the same tick`);
  if (guide.type === 'fuse') assert.equal(hit.ticks, guide.ticks, `${label}: the fuse ends on the same tick`);
}

const describe = (id, shot) => `${id} ${JSON.stringify({...DEFAULTS, ...shot})}`;

test('direct and homing shots land where the preview ends', () => {
  const m = create('backyard');
  for (const [id, shot, distance] of [
    ['yarnRocket', {pitch: .6, wind: WIND}],
    ['yarnRocket', {pitch: -.3, power: .3, wind: WIND}],
    ['yarnRocket', {pitch: 1.2, power: .5, wind: WIND}],
    ['fishbone', {pitch: .35}],
    ['sardineSwarm', {pitch: .7}],
    ['chainTuna', {pitch: .5, power: .5}],
    ['litter', {pitch: .5, power: .5}],
    ['laserMissile', {pitch: -.1}, 500],
    ['laserMissile', {pitch: .9}, 500],
  ]) {
    const c = stand(m), yaw = toCentre(m, c);
    const controls = {...shot, yaw, target: distance ? ahead(c, yaw, distance) : null};
    const {preview, hit} = duel(m, id, controls);
    matches(preview, hit, describe(id, controls));
  }
});

test('contact with a cat happens where the preview reports it', () => {
  const m = create('backyard');
  for (const [id, distance, reach, step] of [
    ['yarnRocket', 120, 13], ['laserMissile', 300], ['roboVac', 120, 19], ['roboVac', 200, 0, true],
  ]) {
    const c = stand(m), enemy = m.sim.cats.find(o => o.team !== c.team);
    const yaw = step ? buildWall(m, 60, FLOOR + 24) : toCentre(m, c), [x, , z] = ahead(c, yaw, distance);
    Object.assign(enemy, {x, y: c.y, z});
    const body = point(enemy), target = id === 'laserMissile' ? [x, c.y, z] : null;
    const {preview, hit} = duel(m, id, {yaw, pitch: 0, power: 1, target, wind: [0, 0]});
    matches(preview, hit, `${id} at a cat ${distance} units away${step ? ' behind a step' : ''}`);
    if (reach) assert.ok(apart(hit, body) < reach, `${id}: detonates on the cat`);
  }
});

test('shots at a near wall agree with the preview, even point-blank', () => {
  const m = create('backyard');
  for (const gap of [14, 30, 90]) for (const [id, shot] of [
    ['yarnRocket', {pitch: .1}],
    ['hairball', {pitch: .2, power: .5, fuse: 2, bounce: 2}],
    ['laserMissile', {pitch: .1}],
  ]) {
    const c = stand(m), yaw = buildWall(m, gap);
    const target = id === 'laserMissile' ? ahead(c, yaw, gap + 140) : null;
    const {preview, guide, hit, from} = duel(m, id, {...shot, yaw, target});
    const label = `${id}, wall at ${gap}`;
    matches(preview, hit, label);
    if (guide) guided(guide, hit, label);
    if (id === 'yarnRocket') {
      const depth = Math.abs(hit.x - from.x);
      assert.ok(Math.abs(depth - gap) <= 8, `${label}: impact on the face of the wall, got ${depth.toFixed(2)}`);
    }
  }
});

test('timed throws bounce and detonate exactly as previewed', () => {
  const m = create('backyard'), seen = new Set();
  for (const [id, shot] of [
    ['hairball', {pitch: 1.1, fuse: 1}],
    ['hairball', {pitch: .5, power: .5, fuse: 3, bounce: 0}],
    ['hairball', {pitch: .4, power: .35, fuse: 5, bounce: 2}],
    ['catnipCluster', {pitch: .2, power: .5, fuse: 3}],
    ['milkBomb', {pitch: .9}],
    ['saintBell', {pitch: 1.2, power: .8}],
  ]) {
    stand(m);
    const controls = {...shot, yaw: buildWall(m, 90)};
    const {preview, guide, hit} = duel(m, id, controls), label = describe(id, controls);
    matches(preview, hit, label);
    guided(guide, hit, label);
    seen.add(guide.type);
  }
  assert.ok(seen.has('bounce') && seen.has('fuse'), 'covers a first bounce and a detonation in the air');
});

test('orbit: low gravity is identical in preview and flight', () => {
  const m = create('orbit');
  for (const [id, shot, distance, endings] of [
    ['yarnRocket', {pitch: .8, power: .3, wind: WIND}],
    ['hairball', {pitch: .6, power: .3, fuse: 4}],
    ['fishbone', {pitch: 0, power: .4}],
    ['fishbone', {pitch: .35, power: .4}, 0, LOST],
    ['laserMissile', {pitch: .5}, 350],
  ]) {
    const c = stand(m), yaw = toCentre(m, c);
    const controls = {...shot, yaw, target: distance ? ahead(c, yaw, distance) : null};
    const {preview, guide, hit} = duel(m, id, controls), label = 'orbit ' + describe(id, controls);
    matches(preview, hit, label, endings);
    if (guide) guided(guide, hit, label);
  }
});

test('orbit: a steep full-power rocket is previewed until it lands', () => {
  const m = create('orbit'), c = stand(m);
  const {preview, hit} = duel(m, 'yarnRocket', {yaw: toCentre(m, c), pitch: 1.5, power: 1, wind: [0, 0]});
  matches(preview, hit, 'steep rocket');
  assert.ok(preview.t > 7, 'covers a flight beyond the normal-gravity time limit');
});

for (const {id: level} of CT.Levels.list) test(`natural terrain on ${level}: preview and shot agree`, () => {
  const m = create(level, 2, 476), s = m.sim;
  for (const id of ['yarnRocket', 'hairball']) {
    const c = ready(m), base = c.yaw;
    const options = Array.from({length: 8}, (_, i) => ({yaw: base + i * Math.PI / 4, pitch: .5, power: .5}));
    load(m, id, options[0]);
    const shot = options.find(o => {
      const p = s.traceShot(c, id, o.yaw, o.pitch, o.power, DEFAULTS.fuse, null);
      return p.result === 'boom' && s.cats.every(k => !k.alive || apart(k, p) > 60);
    }) ?? options[0];
    const {preview, guide, hit} = duel(m, id, shot), label = `${level} ${describe(id, shot)}`;
    matches(preview, hit, label, ['boom', ...LOST]);
    if (guide) guided(guide, hit, label);
  }
});

const decksAt = (s, time) => CT.Levels.ferries(s.level, time).map(d => ({...d}));
const onDeck = (d, p) => Math.abs(p.x - d.x) <= d.hx + 2 && Math.abs(p.z - d.z) <= d.hz + 2 &&
  p.y <= d.y + 2 && p.y >= d.y - 10;
function search(s, c, goal, accept) {
  for (const lead of [0, -.1, .1]) for (const pitch of [-.2, .1, .3, .5, .8, 1.1]) for (let n = 10; n <= 50; n++) {
    const yaw = Math.atan2(goal.z - c.z, goal.x - c.x) + lead, power = n / 50;
    const p = s.traceShot(c, 'yarnRocket', yaw, pitch, power, DEFAULTS.fuse, null);
    if (p.result === 'boom' && accept(p)) return {yaw, pitch, power};
  }
  return null;
}

test('pirates: a rocket meets the moving ferry where the preview meets it', t => {
  for (const seed of [31, 476, 7]) {
    const m = create('pirates', 1, seed), c = ready(m), s = m.sim;
    load(m, 'yarnRocket', {yaw: c.yaw, pitch: .5, wind: [0, 0]});
    const now = decksAt(s, s.time);
    for (let i = 0; i < now.length; i++) {
      const shot = search(s, c, now[i], p => {
        const d = decksAt(s, s.time + p.t + DT)[i];
        return Math.hypot(d.x - now[i].x, d.z - now[i].z) > 2 && onDeck(d, p);
      });
      if (!shot) continue;
      const {preview, hit} = duel(m, 'yarnRocket', shot);
      return matches(preview, hit, `ferry ${i}, seed ${seed}`);
    }
  }
  t.skip('no moving ferry in range for these seeds');
});

function leadShot(s, c, whereAt, accept) {
  for (const pitch of [-.2, .1, .3, .5, .8, 1.1]) for (let n = 10; n <= 50; n++) {
    const power = n / 50;
    let goal = whereAt(0);
    for (let pass = 0; pass < 3; pass++) {
      const yaw = Math.atan2(goal.z - c.z, goal.x - c.x);
      const p = s.traceShot(c, 'yarnRocket', yaw, pitch, power, DEFAULTS.fuse, null);
      if (p.result === 'boom' && accept(p)) return {yaw, pitch, power};
      goal = whereAt(p.t + DT);
    }
  }
  return null;
}

test('pirates: a cat riding a ferry is hit where the preview shows it', () => {
  for (const seed of [31, 476, 7]) {
    const m = create('pirates', 1, seed), c = ready(m), s = m.sim;
    const rider = s.cats.find(o => o.team !== c.team);
    load(m, 'yarnRocket', {yaw: c.yaw, pitch: .5, wind: [0, 0]});
    for (let i = 0; i < decksAt(s, s.time).length; i++) {
      const d = decksAt(s, s.time)[i];
      Object.assign(rider, {x: d.x, y: d.y + 12, z: d.z, vx: 0, vy: 0, vz: 0, state: 'air', grounded: false});
      for (let wait = 0; wait < 6; wait++) {
        for (let n = 0; n < 60; n++) m.step();
        if (!rider.alive || !rider.grounded || s.turn.phase !== 'aim') break;
        const from = point(rider), start = decksAt(s, s.time)[i], before = state(s);
        const whereAt = time => {
          const deck = decksAt(s, s.time + time)[i];
          return {x: from.x + deck.x - start.x, y: from.y + deck.y - start.y, z: from.z + deck.z - start.z};
        };
        const shot = leadShot(s, c, whereAt, p => apart(p, whereAt(p.t + DT)) < 12 && apart(p, from) > 12 &&
          p.y > decksAt(s, s.time + p.t + DT)[i].y);
        assert.equal(state(s), before, 'previews with a passenger have no side effects');
        if (!shot) continue;
        const {preview, hit} = duel(m, 'yarnRocket', shot);
        return matches(preview, hit, `rider on ferry ${i}, seed ${seed}`);
      }
    }
  }
  assert.fail('no moving ferry rider could be hit on any of these seeds');
});

test('pirates: shot at a moving passenger resolves at tick 71', () => {
  const seed = 31;
  const m = create('pirates', 1, seed), c = ready(m), s = m.sim;
  const rider = s.cats.find(o => o.team !== c.team);
  load(m, 'yarnRocket', {yaw: c.yaw, pitch: .5, wind: [0, 0]});
  const i = 0;
  const d = decksAt(s, s.time)[i];
  Object.assign(rider, {x: d.x, y: d.y + 12, z: d.z, vx: 0, vy: 0, vz: 0, state: 'air', grounded: false});
  for (let n = 0; n < 60; n++) m.step();
  assert.ok(rider.alive && rider.grounded && s.turn.phase === 'aim');
  const shot = {yaw: -1.6983471077643348, pitch: .3, power: .8};
  const {preview, hit} = duel(m, 'yarnRocket', shot);
  assert.equal(hit.ticks, 71);
  matches(preview, hit, 'first deck, crossing behind passenger');
});


function workOf(s, run) {
  const levels = CT.Levels, {ferries, ride} = levels, step = s._stepProj, rng = s.rng;
  const work = {steps: 0, decks: 0, rides: 0, draws: 0};
  const count = (key, fn) => function (...args) {
    work[key]++;
    return fn.apply(this, args);
  };
  levels.ferries = count('decks', ferries);
  levels.ride = count('rides', ride);
  s._stepProj = count('steps', step);
  s.rng = count('draws', rng);
  try {
    return Object.assign(work, {result: run()});
  } finally {
    Object.assign(levels, {ferries, ride});
    s._stepProj = step;
    s.rng = rng;
  }
}

test('pirates: preview setup does not evaluate the decks again for every cat', t => {
  const m = create('pirates', 1, 31), c = ready(m), s = m.sim;
  const rider = s.cats.find(o => o.team !== c.team);
  load(m, 'yarnRocket', {yaw: c.yaw, pitch: .5, wind: [0, 0]});
  const d = decksAt(s, s.time)[0];
  Object.assign(rider, {x: d.x, y: d.y + 12, z: d.z, vx: 0, vy: 0, vz: 0, state: 'air', grounded: false});
  for (let n = 0; n < 60; n++) m.step();
  const now = decksAt(s, s.time);
  const aboard = k => k.alive && k.grounded && !k.diving && CT.Levels.ferryIndex(now, k.x, k.y, k.z, 2) >= 0;
  assert.ok(aboard(rider), 'the passenger stands on the deck');
  const before = state(s), cats = s.cats, high = s.level.height + 400;
  const probe = crowd => {
    s.cats = crowd;
    try {
      return workOf(s, () => s.trace('yarnRocket', c.x, high, c.z, 0, 0, 0, null, .5));
    } finally {
      s.cats = cats;
    }
  };
  const clones = (k, n) => Array.from({length: n}, (_, i) => ({...k, id: 1000 + i}));
  probe(cats);
  const base = probe([]);
  assert.ok(base.steps > 0, 'the probe flies');
  for (const crowd of [cats, [...cats, ...clones(c, 6)], [...cats, ...clones(rider, 6)]]) {
    const work = probe(crowd), riders = crowd.filter(aboard).length;
    const label = `${crowd.length} cats, ${riders} passengers`;
    assert.equal(work.steps, base.steps, `${label}: same flight length`);
    assert.ok(work.decks <= base.decks, `${label}: ${work.decks} deck evaluations, ${base.decks} without cats`);
    assert.ok(work.rides <= riders * work.steps, `${label}: at most one ride per passenger and step`);
    assert.equal(work.draws, 0, `${label}: no random numbers drawn`);
    t.diagnostic(`${label}: ${work.steps} steps, ${work.decks} deck evaluations in sim.js, ${work.rides} rides`);
  }
  assert.equal(state(s), before, 'the probes have no side effects');
});

test('orbit: a long preview takes one step per tick and does no deck work', t => {
  const m = create('orbit'), c = stand(m), s = m.sim, yaw = toCentre(m, c);
  load(m, 'yarnRocket', {yaw, pitch: 1.5, power: 1, wind: [0, 0]});
  const before = state(s);
  const work = workOf(s, () => s.traceShot(c, 'yarnRocket', yaw, 1.5, 1, DEFAULTS.fuse, null));
  assert.equal(work.result.result, 'boom');
  assert.equal(work.steps, Math.round(work.result.t * 60) + 1, 'one projectile step per tick');
  assert.deepEqual([work.decks, work.rides, work.draws], [0, 0, 0], 'no ferries, passengers or random numbers');
  assert.equal(state(s), before, 'the preview has no side effects');
  t.diagnostic(`${work.steps} steps for ${work.result.t.toFixed(2)} s of flight`);
});

test('the first fish of an air strike lands on its marker', () => {
  const m = create('backyard'), s = m.sim, c = stand(m), yaw = toCentre(m, c), target = ahead(c, yaw, 450);
  load(m, 'fishStrike', {yaw, pitch: .3, target, wind: WIND});
  const plan = CT.fishTargets(s, c, target), fish = release(m, 'fish', 1);
  assert.equal(fish.length, plan.length, 'one marker per fish');
  const first = plan.reduce((best, p, i) => p.t < plan[best].t ? i : best, 0), hit = fly(m, fish[first]);
  assert.equal(plan[first].result, 'boom');
  assert.equal(hit.result, 'boom');
  assert.ok(apart(plan[first], hit) <= EXACT, `fish lands ${apart(plan[first], hit).toFixed(3)} units off its marker`);
  assert.equal(hit.ticks, Math.round(plan[first].t * 60), 'fall time in ticks');
});

test('the Tomcat Ace launch warning matches an unsteered launch', () => {
  const m = create('backyard'), s = m.sim;
  let c = stand(m);
  load(m, 'tomcatAce', {yaw: buildWall(m, 40), pitch: .35});
  assert.equal(CT.aceLaunchRisk(s, c), true, 'warns in front of a wall');
  const from = point(c), hit = fly(m, release(m, 'tomcatAce', 1)[0], 70);
  assert.equal(hit.result, 'boom');
  assert.ok(apart(hit, from) < 90, 'the plane crashes next to the pilot');
  c = stand(m);
  load(m, 'tomcatAce', {yaw: toCentre(m, c), pitch: .35});
  assert.equal(CT.aceLaunchRisk(s, c), false, 'no warning on open ground');
  const [plane] = release(m, 'tomcatAce', 1);
  for (let i = 0; i < 60; i++) m.step();
  assert.ok(!plane.dead && s.objs.includes(plane), 'the plane is still flying after a second');
});

test('a charged shot through the match input follows the preview taken at the trigger', () => {
  const m = create('backyard'), s = m.sim, fire = s._fire;
  stand(m);
  let preview = null, known = null;
  s._fire = function (cat, power) {
    const T = this.turn;
    known = new Set(this.objs);
    preview = this.traceShot(cat, T.weapon, cat.yaw, cat.pitch, power, T.fuse, T.target);
    return fire.call(this, cat, power);
  };
  m.step({actions: [{a: 'select', w: 'yarnRocket'}]});
  m.step({actions: [{a: 'aim', dyaw: .1, dpitch: .2}]});
  m.step({actions: [{a: 'fireDown'}]});
  for (let i = 0; i < 20; i++) m.step();
  m.step({actions: [{a: 'fireUp'}]});
  for (let i = 0; i < 10 && !preview; i++) m.step();
  assert.ok(preview, 'the trigger reached the simulation');
  const shot = s.objs.find(o => !known.has(o) && o.type === 'yarnRocket');
  assert.ok(shot, 'the rocket is in flight');
  matches(preview, fly(m, shot), 'charged rocket');
});

test('the coarse probe for bots stays within half a blast radius', () => {
  const m = create('backyard'), s = m.sim, c = stand(m);
  load(m, 'yarnRocket', {yaw: toCentre(m, c), pitch: .8, wind: WIND});
  const [o] = release(m, 'yarnRocket', .5);
  const probe = s.trace(o.type, o.x, o.y, o.z, o.vx, o.vy, o.vz, null, 7), hit = fly(m, o);
  assert.equal(probe.result, 'boom');
  assert.equal(hit.result, 'boom');
  const off = apart(probe, hit);
  assert.ok(off < CT.WEAPONS.yarnRocket.boom[0] / 2, `probe is ${off.toFixed(2)} units off`);
});

test('previews leave the match and its random numbers untouched', () => {
  const quiet = create('backyard'), curious = create('backyard'), s = curious.sim;
  stand(quiet);
  const c = stand(curious), target = ahead(c, c.yaw, 300);
  for (let i = 0; i < 5; i++) {
    const before = state(s);
    for (const id of ['yarnRocket', 'hairball', 'catnipCluster', 'sardineSwarm', 'fishbone', 'laserMissile', 'roboVac']) {
      s.traceShot(c, id, c.yaw, .5, .6, 3, id === 'laserMissile' ? target : null);
      assert.equal(state(s), before, id + ' preview has no side effects');
    }
    CT.throwGuide(s, c, 'hairball', .6);
    CT.fishTargets(s, c, target);
    CT.aceLaunchRisk(s, c);
    assert.equal(state(s), before, 'guides and markers have no side effects');
    quiet.step();
    curious.step();
  }
  const outcome = m => {
    load(m, 'catnipCluster', {yaw: m.sim.activeCat().yaw, pitch: .5, fuse: 2});
    release(m, 'catnipCluster', .5);
    const events = [];
    for (let i = 0; i < 300; i++) events.push(...m.step());
    assert.ok(events.some(e => e.e === 'boom' && e.weapon === 'catnipBomblet'), 'random bomblets went off');
    return JSON.stringify(events) + state(m.sim);
  };
  assert.equal(outcome(curious), outcome(quiet), 'same match with and without previews');
});
