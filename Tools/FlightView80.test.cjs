'use strict';
// Run with: node --test Tools/FlightView80.test.cjs
// Jet and rope push along the cat. A run or the mouse leaves the view beside the cat, so the first push
// turns the cat into the picture: W always flies into it, no matter where the cat ran before.
const test = require('node:test');
const assert = require('node:assert/strict');
const {Match} = require('../runtime/Match.cjs');

const turned = a => Math.atan2(Math.sin(a), Math.cos(a));
const near = (a, b, label) => assert.ok(Math.abs(turned(a - b)) < 1e-6, `${label}: ${a}, expected ${b}`);
const down = (m, k) => m.input({key: k, down: true}), up = (m, k) => m.input({key: k, down: false});
const tap = (m, k) => { down(m, k); up(m, k); };
const run = (m, n) => { for (let i = 0; i < n; i++) m.step(); };
const view = m => m.ui.cameraYaw ?? m.sim.activeCat().yaw;

// A flat floor with a ceiling for the rope, the cat waits in the middle with the weapon in hand.
function flat(weapon) {
  const m = new Match({level: 'backyard', seed: 11, scheme: 'mayhem', players: 2, catsPerTeam: 1, crateRate: 0}), s = m.sim;
  s.terrain.generate((x, y) => weapon === 'yarnSwing' && y > 340 ? y - 340 : 200 - y);
  Object.assign(s.level, {props: [], fixtures: []});
  Object.assign(s, {objs: [], broken: [], pendingBreaks: []});
  Object.assign(s.arena, {effects: [], gates: []});
  s.cats.forEach((c, i) => Object.assign(c, {x: i ? 1300 : 700, y: 212, z: i ? 1300 : 700, vx: 0, vy: 0, vz: 0}));
  for (let i = 0; s.turn.phase !== 'aim'; i++) { assert.ok(i < 600, 'the turn opens'); m.step(); }
  s.turn.round = 30;
  s.activeTeam().ammo[weapon] = 3;
  m.step(); // the round belongs to the turn key, so the ui starts afresh here
  assert.equal(m.input({weapon}), true);
  run(m, 20);
  return m;
}
const STARTS = {
  stand: () => {}, W: m => walk(m, 'W'), S: m => walk(m, 'S'), A: m => walk(m, 'A'), D: m => walk(m, 'D'),
  mouse: m => m.input({dx: 300, dy: 0}),
};
function walk(m, k) { down(m, k); run(m, 25); up(m, k); run(m, 5); }

for (const [name, start] of Object.entries(STARTS)) {
  test(`jet after ${name}: W starts into the picture, S out of it, A and D turn cat and view together`, () => {
    for (const [key, side] of [['W', 0], ['S', Math.PI]]) {
      const m = flat('jetpack'), c = m.sim.activeCat();
      start(m);
      const sight = view(m);
      tap(m, 'MOUSE1'); run(m, 5);
      assert.equal(c.grounded, true, 'the jet waits for a push');
      near(view(m), sight, 'the click leaves the view alone');
      down(m, key); run(m, 1);
      assert.equal(c.state, 'jet');
      near(Math.atan2(c.vz, c.vx), sight + side, key + ' in the picture');
      near(view(m), sight, 'the view stays');
      up(m, key); down(m, 'D'); run(m, 20);
      assert.equal(m.ui.cameraYaw, null, 'the view follows');
      assert.ok(turned(c.yaw - sight) > .5, 'D turns right');
    }
  });

  test(`rope after ${name}: W, S, A and D swing in the picture, a look around in between changes nothing`, () => {
    const m = flat('yarnSwing'), c = m.sim.activeCat();
    start(m);
    const sight = view(m);
    c.pitch = 1.5;
    tap(m, 'MOUSE1'); run(m, 1);
    assert.equal(c.state, 'swing');
    near(view(m), sight, 'the hook leaves the view alone');
    down(m, 'D'); run(m, 1);
    near(c.yaw, sight, 'the cat looks into the picture');
    assert.deepEqual(c.swingIn, [1, 0]);
    up(m, 'D');
    m.input({dx: -200, dy: 0});
    const other = view(m);
    run(m, 10);
    near(view(m), other, 'without a key the mouse only looks');
    down(m, 'W'); run(m, 1);
    near(c.yaw, other, 'W takes the new view');
    assert.deepEqual(c.swingIn, [0, 1]);
  });
}

test('Q on the rope aims into the picture', () => {
  const m = flat('yarnSwing'), c = m.sim.activeCat();
  walk(m, 'S');
  const sight = view(m);
  c.pitch = 1.5;
  tap(m, 'MOUSE1'); run(m, 1);
  assert.equal(c.state, 'swing');
  down(m, 'Q'); run(m, 1);
  near(c.yaw, sight, 'the next hook flies into the picture');
  near(view(m), sight, 'the view does not jump');
});
