'use strict';
/* W41-N1: a worn parachute stays closed on harmless jumps and still protects the next deep fall.
 * Run with: node --test Tools/Fallschirm79.test.cjs
 * Chute, jumps and steps go through the keys and clicks of the match. The expected values come from
 * the same input without a chute, never from the rule that opens it. */
const test = require('node:test');
const assert = require('node:assert/strict');
const {CT, Lab, FLOOR} = require('./WeaponAudit.cjs');
const {Match} = require('../runtime/Match.cjs');

const HP = 1000, EDGE = 800;
const lab = new Lab(), grounds = new Map();

// ------------------------------------------------------------ helpers
const tap = key => [[key, true], [key, false]];
const chutes = ({sim, cat}) => sim.arena.effects.filter(f => f.type === 'parachute' && f.owner === cat.id && f.until > sim.time);
const closed = l => chutes(l).length === 1 && !chutes(l)[0].open;
const lift = (cat, height) => Object.assign(cat, {y: cat.y + height, vx: 0, vy: 0, vz: 0, state: 'air', grounded: false});

// Regular turn on a height profile, the active cat stands at x on the given level.
function stage(name, height, x, level) {
  lab.match.input({clear: true}); // no key of the previous case stays down
  lab.reset({from: 400});
  const {terrain} = lab.sim;
  if (grounds.has(name)) { terrain.d.set(grounds.get(name)); terrain.version++; }
  else { terrain.generate((px, y, pz) => height(px, pz) - y); grounds.set(name, terrain.d.slice()); }
  Object.assign(lab.cat, {x, y: level + 12, vx: 0, vy: 0, vz: 0, state: 'air', grounded: false});
  lab.run(35);
  assert.ok(lab.cat.grounded && Math.abs(lab.cat.y - level) < 14, name + ': the cat stands');
}
const flat = () => stage('flat', () => FLOOR, 400, FLOOR);
// High ground up to EDGE, everything beyond lies `drop` lower.
const plateau = (drop, x) => stage('plateau ' + drop,
  (px, pz) => px < EDGE && pz > 500 && pz < 1050 ? FLOOR + drop : FLOOR, x, FLOOR + drop);
// A strait with a lower shore, too wide for a plain jump.
const strait = x => stage('strait', px => px < EDGE ? FLOOR : px < 960 ? 0 : 120, x, FLOOR);

// Select and click like a player. The control run lets the same three ticks pass.
function equip(l, chute) {
  const {ammo} = l.sim.teams[l.cat.team];
  ammo.parachute = chute ? 1 : 0;
  if (chute) l.match.input({weapon: 'parachute'});
  l.step();
  if (chute) l.match.input({key: 'MOUSE1', down: true});
  l.step();
  l.match.input({key: 'MOUSE1', down: false});
  l.step();
  assert.equal(closed(l), chute, 'chute worn');
  assert.equal(ammo.parachute, 0);
}

// keys: {tick: [[key, down], ...]}
function fly(l, keys, ticks, done = () => false) {
  const {cat} = l, seen = {track: [], open: null, top: cat.y, fastest: 0};
  for (let i = 0; i < ticks && !done(); i++) {
    for (const [key, down] of keys[i] || []) l.match.input({key, down});
    l.step();
    seen.track.push([cat.x, cat.y, cat.z, cat.vx, cat.vy, cat.vz, cat.yaw, cat.state, cat.hp]);
    seen.top = Math.max(seen.top, cat.y);
    seen.fastest = Math.max(seen.fastest, -cat.vy);
    if (!seen.open && chutes(l)[0]?.open) seen.open = {tick: i, y: cat.y};
  }
  return seen;
}
const both = play => [play(true), play(false)];

function shove(l, [vx, vy, vz]) {
  const {cat, sim} = l;
  CT.markKnock(cat, sim.cats.find(c => c.team !== cat.team).id);
  Object.assign(cat, {vx, vy, vz, state: 'air', grounded: false, jumpAt: undefined});
}

// ------------------------------------------------------------ harmless flights
const HOPS = {
  'jump': {0: tap('SPACE')},
  'backflip': {0: tap('PERIOD')},
  'jump upgraded to a backflip': {0: tap('SPACE'), 8: tap('SPACE')},
  'running jump with a turn': {0: [['W', true]], 20: tap('SPACE'), 45: [['D', true]], 75: [['W', false], ['D', false]]},
};
for (const [name, keys] of Object.entries(HOPS)) for (const zoom of [false, true])
  test(`level ${name}${zoom ? ' with zoomies' : ''}: same flight as without a chute, nothing spent`, () => {
    const [worn, control] = both(chute => {
      flat();
      equip(lab, chute);
      lab.cat.zoom = zoom;
      const {y} = lab.cat, flight = fly(lab, keys, 140);
      return {...flight, y, end: lab.cat.y, landed: lab.cat.grounded, kept: closed(lab)};
    });
    assert.ok(control.top - control.y > 50 && control.fastest > 200, 'a real jump');
    assert.ok(control.landed && Math.abs(control.end - control.y) < 2, 'back on the same level');
    assert.ok(control.track.every(p => p.at(-1) === HP), 'harmless');
    assert.deepEqual(worn.track, control.track);
    assert.equal(worn.open, null);
    assert.equal(worn.kept, true);
  });

test('a harmless step down does not spend the chute, the next deep fall does', () => {
  const [worn, control] = both(chute => {
    plateau(96, 700);
    equip(lab, chute);
    const {cat} = lab, {y} = cat;
    const flight = fly(lab, {0: tap('SPACE')}, 300, () => cat.grounded && cat.y < y - 48);
    const first = {track: flight.track, hp: cat.hp, down: y - cat.y, kept: closed(lab)};
    lift(cat, 300);
    fly(lab, {}, 500, () => cat.grounded);
    return {first, hp: cat.hp, left: chutes(lab).length};
  });
  assert.ok(Math.abs(control.first.down - 96) < 2 && control.first.hp === HP, 'landed unhurt on the lower level');
  assert.deepEqual(worn.first.track, control.first.track);
  assert.equal(worn.first.kept, true);
  assert.ok(control.hp < HP, 'the second fall hurts without a chute');
  assert.deepEqual([worn.hp, worn.left], [HP, 0]);
});

// ------------------------------------------------------------ two landings in a row
for (const drop of [208, 240, 320]) for (const [name, key] of [['jump', 'SPACE'], ['backflip', 'PERIOD']])
  test(`${name} on the plateau, then a run over its edge, ${drop} deep`, t => {
    const [worn, control] = both(chute => {
      plateau(drop, 400);
      equip(lab, chute);
      const {cat} = lab, {y} = cat, hop = fly(lab, {0: tap(key)}, 120);
      const between = {grounded: cat.grounded, level: Math.abs(cat.y - y) < 2, hp: cat.hp};
      const kept = closed(lab);
      const fall = fly(lab, {0: [['W', true]]}, 900, () => cat.grounded && cat.y < y - drop / 2);
      const down = y - cat.y, {hp} = cat, left = chutes(lab).length;
      lab.match.input({key: 'W', down: false});
      lift(cat, 300);
      fly(lab, {}, 500, () => cat.grounded);
      return {y, hop, between, kept, fall, down, hp, left, again: hp - cat.hp};
    });
    for (const r of [worn, control]) {
      assert.deepEqual(r.between, {grounded: true, level: true, hp: HP}, 'first landing');
      assert.ok(Math.abs(r.down - drop) < 2, 'second landing on the low ground');
    }
    t.diagnostic(`damage ${HP - control.hp} without, ${HP - worn.hp} with chute`);
    assert.deepEqual(worn.hop.track, control.hop.track, 'first flight');
    assert.equal(worn.kept, true, 'still worn after the first landing');
    assert.ok(control.hp < HP, 'the fall hurts without a chute');
    assert.equal(worn.hp, HP);
    assert.ok(worn.fall.open.y - (worn.y - drop) > drop / 2, 'opens well above the ground');
    assert.ok(worn.fall.fastest < control.fall.fastest / 2, 'and brakes the fall');
    assert.equal(worn.left, 0, 'spent by the second landing');
    assert.ok(worn.again > 0, 'and does not work twice');
  });

// ------------------------------------------------------------ straight over the edge
for (const [name, key, x, yaw, zoom] of [
  ['jump', 'SPACE', 700, 0, false], ['backflip', 'PERIOD', 760, Math.PI, false],
  ['jump with zoomies', 'SPACE', 700, 0, true], ['backflip with zoomies', 'PERIOD', 750, Math.PI, true],
]) test(`${name} over a cliff opens below the take-off height and in time`, () => {
  const drop = 240;
  const [worn, control] = both(chute => {
    plateau(drop, x);
    equip(lab, chute);
    const {cat} = lab, {y} = cat;
    Object.assign(cat, {yaw, zoom});
    const flight = fly(lab, {0: tap(key)}, 900, () => cat.grounded && cat.y < y - drop / 2);
    return {...flight, y, down: y - cat.y, hp: cat.hp, left: chutes(lab).length};
  });
  for (const r of [worn, control]) assert.ok(Math.abs(r.down - drop) < 2, 'lands on the low ground');
  assert.ok(control.hp < HP);
  assert.deepEqual([worn.hp, worn.left], [HP, 0]);
  const {tick, y} = worn.open;
  assert.ok(y < worn.y && y > worn.y - drop / 2, `opened at ${(y - worn.y).toFixed(1)}`);
  assert.deepEqual(worn.track.slice(0, tick), control.track.slice(0, tick), 'unchanged up to the opening');
});

test('a flip steered back from the brink keeps the chute, one that misses the ledge is saved', () => {
  // The cat flips towards the edge and pulls back in the second half of the flight.
  const run = (x, chute, steer) => {
    plateau(240, x);
    equip(lab, chute);
    const {cat} = lab, {y} = cat;
    Object.assign(cat, {yaw: Math.PI, zoom: true});
    const {track} = fly(lab, {0: tap('PERIOD'), ...(steer && {74: [['W', true]]})}, 160);
    const back = cat.grounded && Math.abs(cat.y - y) < 2, kept = closed(lab);
    if (!back) fly(lab, {}, 600, () => cat.grounded && cat.y < y - 120);
    return {track, back, kept, hp: cat.hp};
  };
  let rescued = 0;
  for (let x = 698; x <= 718; x += 4) {
    const control = run(x, false, true), worn = run(x, true, true);
    assert.equal(worn.hp, HP, `x ${x}: unhurt`);
    if (!control.back || control.hp < HP) continue;
    assert.deepEqual(worn.track, control.track, `x ${x}: same flight`);
    assert.equal(worn.kept, true, `x ${x}: not spent`);
    if (!run(x, false, false).back) rescued++;
  }
  assert.ok(rescued > 0, 'at least one flight only stays on the ledge because of the steering');
});

test('the jump preview ends where the real jump with a chute lands and spends nothing', () => {
  plateau(208, 700);
  equip(lab, true);
  const {sim, cat} = lab, {y} = cat, before = {...chutes(lab)[0]};
  const end = sim.previewJump(cat, cat.yaw);
  assert.ok(end, 'the preview finds a safe landing');
  assert.deepEqual({...chutes(lab)[0]}, before);
  // The preview steers ahead during the first step, like a short tap on W.
  fly(lab, {0: [...tap('SPACE'), ...tap('W')]}, 400, () => cat.grounded && cat.y < y - 104);
  assert.equal(cat.hp, HP);
  for (const k of ['x', 'y', 'z']) assert.ok(Math.abs(cat[k] - end[k]) < 1e-6, `${k}: ${cat[k]}, preview ${end[k]}`);
});

// ------------------------------------------------------------ knockback
test('the hardest bat hit on level ground neither opens nor spends the chute', () => {
  const [worn, control] = both(chute => {
    flat();
    equip(lab, chute);
    shove(lab, CT.Arsenal.batStrike(0, 1.5, 1).velocity);
    return {...fly(lab, {}, 200), hp: lab.cat.hp, landed: lab.cat.grounded, kept: closed(lab)};
  });
  assert.ok(control.fastest > 300 && control.landed && control.hp === HP, 'a high but harmless arc');
  assert.deepEqual(worn.track, control.track);
  assert.equal(worn.kept, true);
});

test('the same bat hit over a cliff ends without fall damage', () => {
  const [worn, control] = both(chute => {
    plateau(240, 700);
    equip(lab, chute);
    const {cat} = lab, {y} = cat;
    shove(lab, CT.Arsenal.batStrike(0, 1.5, 1).velocity);
    const flight = fly(lab, {}, 900, () => cat.grounded && cat.y < y - 120);
    return {...flight, y, down: y - cat.y, hp: cat.hp, left: chutes(lab).length};
  });
  for (const r of [worn, control]) assert.ok(Math.abs(r.down - 240) < 2);
  assert.ok(control.hp < HP);
  assert.deepEqual([worn.hp, worn.left], [HP, 0]);
  assert.ok(worn.open.y > worn.y - 120, 'opens in the upper half');
});

test('a blast straight up on level ground: the chute takes the fall, not the blast', () => {
  const [worn, control] = both(chute => {
    flat();
    equip(lab, chute);
    const {sim, cat} = lab, foe = sim.cats.find(c => c.team !== cat.team);
    sim.explode(cat.x, cat.y - 20, cat.z, 113, 94, foe.id);
    const {hp, vy} = cat;
    fly(lab, {}, 1200, () => cat.grounded);
    return {vy, landed: cat.grounded, blast: HP - hp, fall: hp - cat.hp, left: chutes(lab).length};
  });
  assert.ok(control.vy > 450 && control.landed && control.fall > 0, 'high enough to get hurt on landing');
  assert.ok(worn.landed);
  assert.equal(worn.blast, control.blast);
  assert.deepEqual([worn.fall, worn.left], [0, 0]);
});

// ------------------------------------------------------------ water and ferries
test('a jump that falls short of the far shore glides across the water', () => {
  const [worn, control] = both(chute => {
    strait(740);
    equip(lab, chute);
    const {cat} = lab;
    fly(lab, {0: tap('SPACE')}, 600, () => !cat.alive || (cat.grounded && cat.y < FLOOR - 20));
    return {alive: cat.alive, hp: cat.hp, x: cat.x, left: chutes(lab).length};
  });
  assert.equal(control.alive, false, 'drowns without a chute');
  assert.deepEqual([worn.alive, worn.hp, worn.left], [true, HP, 0]);
  assert.ok(worn.x > 940, 'on the far shore');
});

// Pirate bay with nothing but open water around the second ferry. Every run starts a new match,
// so that the ferry is at the same place at the same tick.
function bay() {
  const match = new Match({level: 'pirates', seed: 11, scheme: 'mayhem', players: 2, catsPerTeam: 2,
    crateRate: 0, suddenDeath: 999}), {sim} = match;
  Object.assign(sim.level, {props: [], fixtures: []});
  sim.terrain.generate((x, y, z) => (x > 880 && x < 1320 && z > 1190 && z < 1370 ? 0 : FLOOR) - y);
  const l = Object.assign(Object.create(Lab.prototype), {match, sim, floor: sim.terrain.d.slice()});
  l.reset({from: 404});
  return l;
}
const ferry = (l, after = 0) => CT.Levels.ferries(l.sim.level, l.sim.time + after)[1];
// Wait until the ferry will be at the same place at both times, given in seconds from now.
function wait(l, a, b) {
  for (let i = 0; i < 600; i++) {
    if (Math.abs(ferry(l, a).x - ferry(l, b).x) < 4) return;
    l.step();
  }
  assert.fail('the ferry never turns');
}
// Wait until the ferry will cross the middle of its way between both times, at full speed.
function waitMidway(l, a, b) {
  for (let i = 0; i < 600; i++) {
    if (Math.abs(ferry(l, a).x + ferry(l, b).x - 2 * 1095) < 4) return;
    l.step();
  }
  assert.fail('the ferry never crosses');
}

test('a backflip on a moving ferry lands on deck with the chute still worn', () => {
  const [worn, control] = both(chute => {
    const l = bay(), {cat} = l;
    equip(l, chute);
    // The cat keeps the speed of the deck. No turn of the ferry has to bring it back under her.
    waitMidway(l, .17, 1.57);
    const d = ferry(l);
    Object.assign(cat, {x: d.x, y: d.y + 9.5, z: d.z - 40, yaw: -Math.PI / 2, vx: 0, vy: 0, vz: 0,
      state: 'air', grounded: false});
    l.run(10);
    assert.ok(cat.grounded, 'rides the ferry');
    const {y} = cat, flight = fly(l, {0: tap('PERIOD')}, 120);
    return {...flight, aboard: cat.grounded && Math.abs(cat.y - y) < .5, hp: cat.hp, kept: closed(l)};
  });
  assert.ok(control.aboard && control.fastest > 200 && control.hp === HP);
  assert.deepEqual(worn.track, control.track);
  assert.equal(worn.kept, true);
});

test('a deep fall onto a moving ferry is braked and spends the chute', () => {
  const [worn, control] = both(chute => {
    const l = bay(), {cat} = l;
    equip(l, chute);
    // 260 units take about one second in free fall and three and a half with an open chute.
    wait(l, 1.04, 3.5);
    const d = ferry(l, 3.5);
    Object.assign(cat, {x: d.x, y: d.y + 9.5 + 260, z: d.z, vx: 0, vy: 0, vz: 0, state: 'air', grounded: false});
    fly(l, {}, 500, () => cat.grounded || !cat.alive);
    return {aboard: cat.alive && cat.grounded && Math.abs(cat.y - d.y - 9.5) < .5, hp: cat.hp, left: chutes(l).length};
  });
  assert.ok(control.aboard && control.hp < HP, 'hurts without a chute');
  assert.deepEqual(worn, {aboard: true, hp: HP, left: 0});
});

// ------------------------------------------------------------ interruptions and turn changes
test('the clock runs out in mid-air: the chute still opens, once, and is gone in the next turn', () => {
  plateau(240, 700);
  equip(lab, true);
  const {sim, cat} = lab, {y} = cat;
  fly(lab, {0: tap('SPACE')}, 30);
  sim.turn.timer = .01;
  const fall = fly(lab, {}, 900, () => cat.grounded && cat.y < y - 120);
  assert.equal(sim.turn.phase, 'settle');
  assert.ok(fall.open);
  assert.deepEqual([cat.hp, chutes(lab).length], [HP, 0]);
  for (let i = 0; i < 600 && sim.turn.catId === cat.id; i++) lab.step();
  assert.notEqual(sim.turn.catId, cat.id, 'the next cat is up');
  assert.equal(chutes(lab).length, 0);
});

test('worn into the next turn it survives a light shove, and a shove under the open chute costs no second one', () => {
  flat();
  equip(lab, true);
  const {sim, cat, match} = lab, {ammo} = sim.teams[cat.team];
  ammo.parachute = 1; // a second one in stock
  match.input({weapon: 'skip'});
  lab.step();
  match.input({key: 'MOUSE1', down: true});
  lab.step();
  match.input({key: 'MOUSE1', down: false});
  for (let i = 0; i < 600 && sim.turn.catId === cat.id; i++) lab.step();
  assert.notEqual(sim.turn.catId, cat.id, 'the next cat is up');
  assert.equal(closed(lab), true);

  shove(lab, [120, 300, 0]);
  fly(lab, {}, 150);
  assert.ok(cat.grounded);
  assert.equal(closed(lab), true, 'a harmless shove');

  lift(cat, 300);
  assert.ok(fly(lab, {}, 60).open, 'opens in the deep fall');
  const [worn] = chutes(lab), {y} = cat;
  shove(lab, [60, 250, 0]);
  fly(lab, {}, 30);
  assert.ok(cat.y > y + 30, 'thrown up again');
  assert.deepEqual([chutes(lab)[0] === worn, worn.open], [true, true], 'the same chute stays open');
  fly(lab, {}, 900, () => cat.grounded);
  assert.deepEqual([cat.grounded, cat.hp, chutes(lab).length, ammo.parachute], [true, HP, 0, 1]);

  lift(cat, 300);
  fly(lab, {}, 500, () => cat.grounded);
  assert.ok(cat.hp < HP, 'the stock does not open by itself');
});

// ------------------------------------------------------------ cost
test('looking ahead stays within a small budget of collision checks per tick', t => {
  const {terrain} = lab.sim;
  const busiest = (keys, height) => {
    flat();
    equip(lab, true);
    if (height) lift(lab.cat, height);
    let calls = 0, most = 0;
    terrain.sphereHit = function (...a) { calls++; return CT.Terrain.prototype.sphereHit.apply(this, a); };
    try {
      for (let i = 0; i < 160; i++) { calls = 0; fly(lab, i ? {} : keys, 1); most = Math.max(most, calls); }
    } finally { delete terrain.sphereHit; }
    return most;
  };
  const cost = {jump: busiest({0: tap('SPACE')}), backflip: busiest({0: tap('PERIOD')}),
    harmless: busiest({}, 160), deep: busiest({}, 600)};
  t.diagnostic(JSON.stringify(cost));
  assert.ok(cost.jump <= 40 && cost.backflip <= 40, 'a level jump needs next to nothing');
  assert.ok(cost.harmless <= 200 && cost.deep <= 200, 'and a fall no scan of the map');
});

test('a landing rounded to zero damage keeps the chute, the next whole hit point is protected', () => {
  for (const [vy, expected] of [[-413, 0], [-415, 1]]) {
    for (const equipped of [false, true]) {
      flat();
      equip(lab, equipped);
      const c = lab.cat;
      lift(c, 0.5);
      c.vy = vy;
      fly(lab, {}, 10, () => c.grounded);
      assert.ok(c.grounded);
      assert.equal(HP - c.hp, equipped ? 0 : expected);
      assert.equal(closed(lab), equipped && !expected);
    }
  }
});
