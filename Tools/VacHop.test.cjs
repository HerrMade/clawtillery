'use strict';
// Run with: node --test Tools/VacHop.test.cjs
// A vacuum in front of a wall hops. The hop has to lift it, also when the wall is touched in the very first tick.
const {test} = require('node:test'), assert = require('node:assert/strict');
const {Match} = require('../runtime/Match.cjs');
const {CT} = globalThis;

const FLOOR = 200, WALL = 460;
// Flat floor, then rising ground from x=460 on. The shooter stands at x=400 and looks along +x.
function drive(rise, gap = 60) {
  const m = new Match({level: 'backyard', seed: 11, scheme: 'mayhem', players: 2, catsPerTeam: 1, crateRate: 0}), s = m.sim;
  const me = s.activeCat(), rival = s.cats.find(c => c !== me);
  Object.assign(s.level, {props: [], fixtures: []});
  Object.assign(s, {objs: [], broken: [], pendingBreaks: []});
  Object.assign(s.arena, {effects: [], gates: []});
  s.terrain.generate((x, y) => FLOOR + (x > WALL ? rise(x - WALL) : 0) - y);
  for (const [c, x, z] of [[me, WALL - gap, 800], [rival, 400, 1300]]) Object.assign(c, {x, y: FLOOR + 12, z, yaw: 0, pitch: 0,
    vx: 0, vy: 0, vz: 0, hp: 100, alive: true, state: 'air', grounded: false});
  for (let i = 0; s.turn.phase !== 'aim'; i++) { assert.ok(i < 200, 'the turn opens'); m.step(); }
  const vac = {...s._vacuum(me, 0), id: s.nextId++}, path = [], events = [];
  s.objs.push(vac);
  for (let i = 0; i < 590 && !vac.dead; i++) {
    s._stepVac(vac, 1 / 60, false);
    path.push([vac.x, vac.y, vac.z]);
    events.push(...s.takeEvents());
  }
  return {path, end: path.at(-1), hops: events.filter(e => e.e === 'jump' && e.vacId === vac.id).length};
}
const stairs = h => () => h, slope = k => d => d * k;

test('a wall within reach of the hop is climbed from any distance', () => {
  for (const h of [24, 45, 65]) for (const gap of [40, 60, 60.4, 60.8, 77]) {
    const {end, hops} = drive(stairs(h), gap), label = `${h} high, ${gap} away`;
    assert.ok(hops > 0, label + ': it hops');
    assert.ok(end[0] > WALL + 60, label + ': it drives on behind the edge');
    assert.ok(end[1] > FLOOR + h, label + ': on top');
  }
  assert.equal(drive(stairs(16)).hops, 0, 'a low step needs no hop');
});

test('a slope too steep to drive on is climbed hop by hop', () => {
  for (const k of [2.5, 4]) {
    const {path, end, hops} = drive(d => Math.min(slope(k)(d), 160));
    assert.ok(hops > 0, `slope ${k}: it hops`);
    assert.ok(end[1] > FLOOR + 100, `slope ${k}: ${Math.round(end[1] - FLOOR)} units up`);
    for (let i = 1; i < path.length; i++) assert.ok(path[i][1] - path[i - 1][1] < 7.5, `slope ${k}: no jump in tick ${i}`);
  }
});

test('a wall above the reach of the hop stops it', () => {
  const {path, end, hops} = drive(stairs(140));
  assert.ok(hops > 1 && end[0] < WALL, 'still in front of the wall');
  const top = Math.max(...path.map(p => p[1])) - FLOOR;
  assert.ok(top > 45 && top < 100, `it hops ${Math.round(top)} units high`);
  const downs = path.filter((p, i) => i && p[1] < FLOOR + 12 && path[i - 1][1] >= FLOOR + 12).length;
  assert.ok(downs >= hops - 1, 'and comes all the way down before the next hop');
});

test('a contact partway through a tick never adds a second climb', () => {
  // At these offsets the first substep is clear before the wall is touched.
  for (const gap of [60, 60.25, 60.5, 60.75]) {
    const {path} = drive(stairs(140), gap);
    for (let i = 1; i < path.length; ++i)
      assert.ok(path[i][1] - path[i-1][1] <= 260 / 60 + 1e-6, 'extra rise at ' + gap + ', tick ' + i);
  }
});
