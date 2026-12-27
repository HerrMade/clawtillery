'use strict';
/* Guided weapons: the Tomcat Ace is flown with the keys, the laser missile follows a dot set before the shot.
 * Every flight goes through the real key and mouse input of a match, one tick at a time, on bare voxel ground.
 * Ballistics.test.cjs compares previews with shots, WeaponAll.test.cjs proves that both weapons work at all.
 * The tests marked [patch] need the current Tools/sim.balance.json in runtime/core/sim.js and fail without it. */
const test = require('node:test');
const assert = require('node:assert/strict');
const {Match} = require('../runtime/Match.cjs');

const ACE = 'tomcatAce', LASER = 'laserMissile';
const FLOOR = 200, SHORE = 1200, ROOF = 240;
const AWAY = [200, FLOOR, 1400]; // far from every flight below
const LAND = {
  flat: (x, y) => FLOOR - y,
  shore: (x, y) => Math.min(FLOOR - y, SHORE - x), // open water behind it
  tunnel: (x, y) => Math.max(FLOOR - y, Math.min(y - ROOF, 300 - y, x - 480, 1000 - x)),
  beam: (x, y) => Math.max(FLOOR - y, Math.min(y - 440, 500 - y, 100 - Math.abs(x - 400))),
  cliff: (x, y) => Math.max(100 - y, Math.min(360 - y, 400 - x)),
};
const down = key => ({key, down: true}), up = key => ({key, down: false});
const CLICK = [down('MOUSE1'), up('MOUSE1')];

/* One cat per crew. Places are [x, ground, z]. The active cat looks along +x. */
function scene(land, at = [400, FLOOR, 800], rival = AWAY, wind = [0, 0]) {
  const m = new Match({level: 'backyard', seed: 11, scheme: 'mayhem', players: 2, catsPerTeam: 1, crateRate: 0,
    suddenDeath: 999}), s = m.sim, me = s.activeCat(), foe = s.cats.find(c => c !== me);
  s.terrain.generate(LAND[land]);
  for (const [c, [x, y, z]] of [[me, at], [foe, rival]])
    Object.assign(c, {x, y: y + 12, z, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: .35, state: 'air', grounded: false});
  const g = {m, s, me, foe, log: [], ammo: s.teams[me.team].ammo};
  g.send = (...msgs) => msgs.map(msg => m.input(msg));
  g.step = (n = 1, input) => { for (let i = 0; i < n; i++) g.log.push(...m.step(input)); };
  g.count = (name, weapon) => g.log.filter(e => e.e === name && e.weapon === weapon).length;
  g.arm = id => {
    assert.deepEqual(g.send({weapon: id}), [true], id + ' can be selected');
    g.step();
    g.stock = g.ammo[id];
  };
  g.launch = () => {
    g.send(...CLICK);
    g.step();
    g.plane = s.objs.find(o => o.type === ACE);
    assert.ok(g.plane && s.turn.phase === 'retreat', 'the plane is out');
  };
  // Whatever the player did: one shot, one round of ammo, and the rival is up next.
  g.handover = id => {
    for (let i = 0; s.turn.catId === me.id; i++) {
      assert.ok(i < 900 && s.turn.phase !== 'over', 'the turn ends');
      g.step();
    }
    assert.equal(s.turn.catId, foe.id);
    assert.deepEqual([g.count('fire', id), g.ammo[id]], [1, g.stock - 1], 'one shot, one round of ammo');
  };
  for (let i = 0; s.turn.phase !== 'aim'; i++) {
    assert.ok(i < 120, 'the first turn opens');
    g.step();
  }
  assert.ok(me.grounded && foe.grounded && s.activeCat() === me);
  s.turn.wind = wind;
  return g;
}

/* keys: {tick after the launch: messages}. Ends with the plane or as soon as stop(plane, tick) holds. */
function fly(g, keys = {}, stop = () => false) {
  for (let tick = 1; g.s.objs.includes(g.plane) && !stop(g.plane, tick); tick++) {
    assert.ok(tick < 700, 'the fuse limits the flight');
    g.send(...(keys[tick] ?? []));
    g.step();
  }
}

const FLIGHTS = {
  'no key: rolls into the rival and explodes unarmed': {end: 'boom', hurt: true},
  'D held throughout: passes the rival and lasts until the fuse ends': {keys: {1: [down('D')]}, end: 'boom', ticks: 600},
  'three clicks: take-off, one too early, detonation': {keys: {5: CLICK, 10: CLICK, 70: CLICK}, end: 'boom', ticks: 70},
  'S held at the shore: dives into the water': {x: 1120, keys: {1: [down('S')]}, end: 'splash'},
};
for (const [name, {x = 400, keys, end, ticks, hurt = false}] of Object.entries(FLIGHTS)) test('Ace, ' + name, () => {
  const g = scene('shore', [x, FLOOR, 800], [520, FLOOR, 800]);
  g.arm(ACE);
  g.launch();
  fly(g, keys);
  assert.equal(g.s.turn.phase, 'settle', 'control ends in the very tick the plane is gone');
  assert.deepEqual(['boom', 'splash'].map(e => g.count(e, ACE)), end === 'boom' ? [1, 0] : [0, 1]);
  if (ticks) assert.ok(Math.abs(g.plane.age * 60 - ticks) < 1.5, `gone after ${(g.plane.age * 60).toFixed(1)} ticks`);
  g.handover(ACE);
  assert.deepEqual([g.foe.hp < 100, g.me.hp], [hurt, 100]);
});

test('Ace under a low ceiling: a short push on S decides between the roof and the way through', () => {
  const crash = scene('tunnel'), pass = scene('tunnel');
  for (const g of [crash, pass]) { g.arm(ACE); g.launch(); }
  fly(crash, {5: CLICK});
  assert.equal(crash.count('boom', ACE), 1);
  assert.ok(crash.plane.x > 480 && crash.plane.x < 600 && Math.abs(crash.plane.y - ROOF) < 8, 'hits the underside');

  fly(pass, {5: CLICK, 6: [down('S')], 17: [up('S')]}, o => o.x > 1010);
  assert.ok(pass.s.objs.includes(pass.plane) && pass.plane.y < ROOF, 'comes out at the far end, still below the roof');
  pass.send(...CLICK);
  pass.step();
  assert.equal(pass.count('boom', ACE), 1, 'and still obeys the trigger');
  for (const g of [crash, pass]) g.handover(ACE);
});

test('wind moves the yarn rocket, but neither the Ace nor the laser missile', () => {
  const [a, b] = [[1, 0], [-1, 0]].map(wind => {
    const g = scene('flat', undefined, undefined, wind), {s, me} = g;
    const laser = s.traceShot(me, LASER, 0, .35, .6, 3, [800, FLOOR + 1, 900]);
    const yarn = s.traceShot(me, 'yarnRocket', 0, .35, .6, 3, null);
    g.arm(ACE);
    g.launch();
    fly(g, {1: [down('D')]}, (o, tick) => tick > 120);
    assert.ok(s.objs.includes(g.plane));
    return {laser, yarn, ace: [g.plane.x, g.plane.y, g.plane.z]};
  });
  assert.ok(a.yarn.x - b.yarn.x > 50, 'the wind is really blowing');
  assert.equal(a.laser.result, 'boom');
  assert.deepEqual(a.laser, b.laser);
  assert.deepEqual(a.ace, b.ace);
});

test('laser missile: the last dot before the trigger counts, a cancelled charge is free', () => {
  const [first, second] = [[800, FLOOR + 1, 700], [760, FLOOR + 1, 1000]];
  const late = {actions: [{a: 'target', x: first[0], y: first[1], z: first[2]}]};
  for (const charge of [3, 50]) {
    const g = scene('flat'), {s} = g, t = s.turn;
    g.arm(LASER);
    for (const dot of [first, second]) {
      assert.deepEqual(g.send({target: dot}), [true]);
      g.step();
      assert.deepEqual(t.target, dot, 'the dot moves');
    }

    g.send(down('MOUSE1'));
    g.step(5);
    assert.equal(t.charging, true);
    g.send(down('BACKSPACE'), up('BACKSPACE'), up('MOUSE1'));
    g.step(2);
    assert.deepEqual([t.phase, t.charging, g.ammo[LASER], s.objs.length], ['aim', false, g.stock, 0]);
    assert.deepEqual(t.target, second, 'cancelling keeps the dot');

    g.send(down('MOUSE1'));
    g.step();
    assert.deepEqual(g.send({target: first}), [false], 'no new dot while charging');
    g.step(1, late); // the sim itself refuses it as well
    g.step(charge - 2);
    g.send(up('MOUSE1'));
    g.step();
    const missile = s.objs.find(o => o.type === LASER);
    assert.ok(missile, 'the missile is out');
    g.step(1, late);
    assert.deepEqual(t.target, second, 'no new dot in flight');
    if (charge === 50) { // leaving the retreat early must not call the missile off
      g.send(down('BACKSPACE'), up('BACKSPACE'));
      g.step();
      assert.deepEqual([t.phase, t.target], ['settle', second]);
    }
    for (let i = 0; s.objs.includes(missile); i++) { assert.ok(i < 420); g.step(); }
    const boom = g.log.find(e => e.e === 'boom' && e.weapon === LASER);
    assert.ok(boom && Math.hypot(boom.x - second[0], boom.y - second[1], boom.z - second[2]) < 1, 'lands on the second dot');
    assert.equal(t.target, null, 'the dot goes out with the impact');
    g.handover(LASER);
  }
});

test('[patch] Ace: a hard landing of the pilot ends the steering, the plane flies straight on', () => {
  const g = scene('cliff', [380, 360, 800], [1400, 100, 1400]), {s, me} = g;
  g.arm(ACE);
  g.send(down('SPACE'));
  g.step();
  g.send(up('SPACE'));
  g.step(9);
  assert.equal(me.grounded, false);
  g.launch(); // in mid-air, on the way down from the cliff
  g.send(down('D'));
  for (let i = 0; s.turn.phase === 'retreat'; i++) {
    assert.ok(i < 200, 'the pilot lands');
    if (me.vy < -450) g.send(down('W'));
    g.step();
  }
  assert.ok(me.alive && me.grounded && me.hp < 100, 'the landing hurts');
  assert.equal(s.turn.phase, 'settle');
  assert.ok(s.objs.includes(g.plane), 'the plane is still up');
  const {yaw, pitch} = g.plane;
  assert.ok(Math.abs(yaw) > .5 && pitch > .4, 'both keys have steered it until then');
  g.step(30);
  assert.ok(s.objs.includes(g.plane));
  assert.ok(Math.abs(g.plane.yaw - yaw) < 1e-6 && Math.abs(g.plane.pitch - pitch) < 1e-6,
    `still turns by ${(g.plane.yaw - yaw).toFixed(3)} and tilts by ${(g.plane.pitch - pitch).toFixed(3)}`);
  g.handover(ACE);
});

test('[patch] Ace from the rope: the rope stops paying out when the plane takes the keys', () => {
  const g = scene('beam'), {s, me} = g;
  g.arm('yarnSwing');
  me.pitch = 1.5;
  g.send(...CLICK);
  g.step();
  assert.equal(me.state, 'swing');
  g.send(down('W'));
  g.step(30);
  g.send(up('W'));
  g.arm(ACE);
  me.pitch = .35;
  const short = me.ropeLen;
  g.send(down('S'));
  g.step(5);
  assert.ok(me.ropeLen > short, 'S lets the cat down');
  g.launch();
  g.send(up('S'));
  const length = me.ropeLen;
  g.step(60);
  assert.ok(me.state === 'swing' && s.objs.includes(g.plane), 'cat on the rope, plane in the air');
  assert.ok(Math.abs(me.ropeLen - length) < 1e-6, `the rope grew by ${(me.ropeLen - length).toFixed(1)} without a key`);
  g.send(...CLICK);
  g.step();
  assert.equal(g.count('boom', ACE), 1);
  g.handover(ACE);
});
