'use strict';
/* Supplies that no cat could walk to. Real search, real blasts and real walking with nothing but the run key.
 * Needs the core written by Sync-Core.cjs, the core before this change fails here. */
const test = require('node:test');
const assert = require('node:assert/strict');
const {Match} = require('../runtime/Match.cjs');
const {LEVELS, count, drop, fetch, moved, pairs, ready, summary} = require('./CrateReach70.cjs');
const {CT} = globalThis;

const SEEDS = Array.from({length: 12}, (_, i) => 100 + i);
const HOME = [430, 730], FAR = [1400, 1400]; // the active cat on the pitch, the rival on an island of its own
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const spot = ({box}) => [box.x, box.z];

/* A roof with the pitch of the night town (.6), which ends in a level terrace without a cat. The breach cuts the
 * terrace off down to the sea, 63 units wide or more. */
const box = (x, z, x0, x1, z0, z1) => Math.min(x - x0, x1 - x, z - z0, z1 - z);
const land = (x, y, z) => Math.max(Math.min(box(x, z, 300, 760, 600, 860), 200 + .6 * (Math.min(x, 520) - 300) - y),
  Math.min(box(x, z, 1300, 1500, 1300, 1500), 200 - y));

function scene({breach = false} = {}) {
  const m = new Match({level: 'backyard', seed: 11, scheme: 'standard', players: 2, catsPerTeam: 1, bots: 0,
    turnTime: 45, suddenDeath: 999}), s = m.sim;
  s.terrain.generate(land);
  Object.assign(s.level, {props: [], fixtures: []});
  Object.assign(s, {objs: [], broken: [], pendingBreaks: []});
  Object.assign(s.arena, {effects: [], gates: []});
  const me = s.activeCat(), rival = s.cats.find(c => c !== me);
  for (const [c, [x, z]] of [[me, HOME], [rival, FAR]])
    Object.assign(c, {x, y: s.terrain.topAt(x, z) + 14, z, vx: 0, vy: 0, vz: 0, state: 'air', grounded: false});
  for (let i = 0; s.turn.phase !== 'aim'; i++) { assert.ok(i < 600, 'the first turn opens'); m.step(); }
  if (breach) {
    for (let y = 50; y <= 338; y += 24) for (let z = 590; z <= 870; z += 24) s.explode(540, y, z, 36, 0);
    for (const x of [520, 540, 560]) for (const z of [620, 730, 840])
      assert.ok(s.terrain.topAt(x, z) < s.turn.waterLevel, `the breach is open at ${x}/${z}`);
  }
  m.step();
  assert.ok(s.cats.every(c => c.grounded && c.hp === 100), 'both cats stand unhurt');
  return {m, s, me, rival};
}

/* Lets the box fall and rest while nobody moves. */
function settled(m, fresh) {
  const s = m.sim, {objs} = s, o = {...fresh};
  s.objs = [o];
  s.turn.timer = 45;
  for (let i = 0; i < 240; i++) m.step();
  s.objs = objs;
  return o;
}
function safe(s, o, fresh, label) {
  assert.ok(o.landed && o.rest && !o.dead, label + ': comes to rest');
  assert.ok(flat(o, fresh) < 3, label + ': stays where it came down');
  assert.ok(o.y > s.turn.waterLevel + 15 && Math.abs(o.y - s.terrain.topAt(o.x, o.z)) <= 10, label + ': dry and on the ground');
}

test('a box that a cat can walk to stays exactly where the sim wanted it', () => {
  const {s, me} = scene();
  for (const seed of SEEDS) {
    const [old, now] = [false, true].map(place => drop(s, me, {seed, place}));
    assert.deepEqual([now.box, now.next, now.events], [old.box, old.next, old.events], 'seed ' + seed);
  }
});

test('after a breach the box comes down where a cat can still walk to it', t => {
  const {m, s, me} = scene({breach: true}), places = new Set();
  let lost = 0;
  for (const seed of SEEDS) {
    const [old, now] = [false, true].map(place => drop(s, me, {seed, place})), {box: b} = now, label = 'seed ' + seed;
    assert.deepEqual([b.type, b.round, b.team, b.id, now.next], [old.box.type, old.box.round, old.box.team, old.box.id,
      old.next], label + ': same kind and same random numbers');
    if (old.box.x > 560 && old.box.x < 800) { // the terrace nobody can walk to
      lost++;
      places.add(spot(now).join('/'));
      const room = b.type === 'gold' || b.type === 'epic' ? 94 : 82;
      assert.ok(Math.min(...s.cats.map(c => flat(c, b))) >= room, label + ': not beside a cat');
    }
    assert.ok(b.x < 510 || b.x > 1300, `${label}: ${spot(now)} is out of reach`);
    assert.deepEqual(now.events.map(e => [e.e, e.x, e.y, e.z]), [['crate', b.x, b.y, b.z]], label + ': one event, right place');
    safe(s, settled(m, b), b, label);
    const way = CT.CrateReach.route(s, b);
    assert.ok(way, label + ': has a way');
    assert.ok(fetch(m, s.catById(way.cat), way.path, b), label + ': the cat really gets there');
  }
  t.diagnostic(`${lost} of ${SEEDS.length} drops were lost before, now on ${places.size} different places`);
  assert.ok(lost >= 9, 'the old search leaves the boxes on the empty terrace, only ' + lost);
  assert.ok(places.size >= 4, 'no fixed place to wait at');
});

test('neither the order nor the crew of the cats decides the place', () => {
  const {s, me, rival} = scene({breach: true}), places = () => SEEDS.map(seed => spot(drop(s, me, {seed}))), first = places();
  s.cats.reverse();
  assert.deepEqual(places(), first, 'reversed order');
  [me.team, rival.team] = [rival.team, me.team];
  assert.deepEqual(places(), first, 'swapped crews');
});

test('cats on pillars too small for a box: it is neither lost nor dropped at their feet', () => {
  const {s, me} = scene();
  // The ground under both cats keeps its height, only the terrace offers a landing.
  s.terrain.generate((x, y, z) => Math.max(Math.min(box(x, z, 574, 760, 600, 860), 332 - y),
    Math.min(box(x, z, 410, 450, 710, 750), 278 - y), Math.min(box(x, z, 1380, 1420, 1380, 1420), 200 - y)));
  let found = 0;
  for (const seed of SEEDS) {
    const [old, now] = [false, true].map(place => drop(s, me, {seed, place}));
    assert.deepEqual(now?.box, old?.box, 'seed ' + seed);
    if (!now) continue;
    found++;
    assert.ok(now.box.x > 574 && now.box.x < 760, 'seed ' + seed);
    assert.equal(CT.CrateReach.route(s, now.box), null, 'seed ' + seed);
  }
  assert.ok(found >= 9, found + ' boxes came down');
});

// ------------------------------------------------------------ the real maps
// No attacks, so the cats stay where they started and every way can be tried afterwards.
const RULES = ['standard', 'quick', 'cratechaos', 'brawl', 'artillery'];
test('zero to four boxes per round, under every opening seat and several rule sets', t => {
  let boxes = 0, got = 0;
  for (const [n, scheme] of RULES.entries()) {
    const label = `${scheme}, ${n} per round`, seen = [];
    const m = ready({level: 'rooftops', seed: 476, scheme, startSeat: n % 4, cratesPerRound: n}), s = m.sim;
    for (let i = 0; s.turn.round < 4; i++) {
      assert.ok(i < 20000, label + ': round ' + s.turn.round + ' is stuck');
      if (s.turn.phase === 'aim') s._endControl();
      const known = new Set(s.objs);
      m.step();
      for (const o of s.objs) if (o.kind === 'crate' && o.round < 4 && !known.has(o)) seen.push({o, fresh: {...o}});
    }
    for (let i = 0; i < 60; i++) m.step(); // the last box comes to rest
    assert.deepEqual([2, 3].map(lap => seen.filter(({o}) => o.round === lap).length), [n, n], label);
    for (const {o, fresh} of seen) {
      safe(s, o, fresh, label);
      const way = CT.CrateReach.route(s, fresh);
      assert.ok(way, `${label}: no way to ${fresh.x.toFixed(0)}/${fresh.z.toFixed(0)}`);
      boxes++;
      if (fetch(m, s.catById(way.cat), way.path, fresh)) got++;
    }
  }
  t.diagnostic(`${got} of ${boxes} boxes fetched on foot`);
  assert.equal(boxes, 20);
  assert.ok(got >= .9 * boxes, `only ${got} of ${boxes} boxes were fetched on foot`);
});

for (const [level, blasts] of [...LEVELS.map(id => [id, 0]), ['rooftops', 40]]) {
  test(`${level}, ${blasts} craters: only lost boxes move, and more of them can be fetched`, t => {
    const rows = [476, 2026].flatMap(seed => pairs({level, seed, blasts}));
    for (const line of summary(level, rows)) t.diagnostic(JSON.stringify(line));
    for (const r of rows) {
      const label = 'cat ' + r.cat;
      assert.equal(!r.now, !r.old, label);
      if (!r.old) continue;
      assert.deepEqual([r.now.type, r.now.next], [r.old.type, r.old.next], label + ': same kind and same random numbers');
      if (!moved(r)) continue;
      assert.equal(r.old.walkable, false, label + ': a box within reach was moved');
      assert.ok(r.now.walkable && r.now.nearest >= 82, label + ': new place');
    }
    const [old, now] = ['old', 'now'].map(side => count(rows, side, 'fetched'));
    assert.ok(now >= old, `${now} instead of ${old}`);
    if (level !== 'rooftops') return;
    assert.ok(now > old, 'no gain on the roofs');
    if (!blasts) assert.ok(now >= .9 * rows.length, `only ${now} of ${rows.length} boxes were fetched on foot`);
  });
}
