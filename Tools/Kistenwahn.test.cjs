'use strict';
/* "Kistenwahn" (cratecraze): one rocket to start with, everything else falls from the sky after the turns.
 * "Seltene Kisten" (rareCrates) decides whether the "Glückskatzen-Kiste" (lucky) is among it. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const {Host} = require('../runtime/Host.cjs');
const {Match} = require('../runtime/Match.cjs');
const {CT} = globalThis;

const NAME = 'cratecraze', RAIN = CT.SCHEMES[NAME].rain, MAPS = CT.Levels.list.map(l => l.id);
const plain = value => JSON.parse(JSON.stringify(value));
const game = options => new Match({level: 'backyard', seed: 11, scheme: NAME, players: 4, catsPerTeam: 4, ...options});
const crates = s => s.objs.filter(o => o.kind === 'crate' && !o.dead);
const known = type => CT.SUPPLIES[type].items.filter(w => CT.WEAPONS[w]);

function open(s, cat, type) {
  s.takeEvents();
  s._pickup(cat, {kind: 'crate', type, x: cat.x, y: cat.y, z: cat.z});
  return s.takeEvents().find(e => e.e === 'pickup').item;
}
// Idle turns, the shortest way through a match. Tells after every turn what has fallen since the one before.
function idle(m, turns) {
  const s = m.sim, falls = [];
  let fell = [], ticks = 0;
  while (falls.length < turns && s.turn.phase !== 'over') {
    assert.ok(ticks++ < turns * 3600, 'the turns go by');
    if (s.turn.phase === 'aim') s._endControl();
    for (const e of m.step()) {
      if (e.e === 'crate') fell.push(e.kind);
      if (e.e === 'turn') { falls.push(fell); fell = []; }
    }
  }
  return falls;
}

test('the kit is a rocket, a paw and a pass, and no other rule set has the rain', () => {
  const kit = CT.startAmmo({scheme: NAME});
  assert.deepEqual(Object.keys(kit).filter(w => kit[w] !== 0).sort(), ['pawSwipe', 'skip', 'yarnRocket']);
  assert.ok(['pawSwipe', 'skip', 'yarnRocket'].every(w => kit[w] === -1));
  assert.deepEqual(Object.keys(CT.SCHEMES).filter(id => CT.SCHEMES[id].rain), [NAME]);
  for (const id of Object.keys(CT.SCHEMES).filter(id => id !== NAME)) {
    const s = game({scheme: id, rareCrates: true}).sim;
    assert.equal(s.rain, null, id);
    assert.equal(crates(s).length, 0, id + ': nothing lies there at the start');
    assert.equal(CT.rareCrates({scheme: id, rareCrates: true}), false, id);
    for (const type of ['weapon', 'utility', 'epic', 'gold']) assert.equal(CT.supplyItems(s, type), CT.SUPPLIES[type].items, id);
  }
});

test('two crates lie ready on every map: dry, clear of cats and hardly ever both beside one crew', t => {
  let shared = 0, games = 0;
  for (const level of MAPS) for (const [seed, players] of [[11, 4], [7930, 4], [15849, 2]]) {
    const what = `${level}/${seed}/${players}`, s = game({level, seed, players}).sim, found = crates(s);
    assert.deepEqual(found.map(o => o.type), ['weapon', 'weapon'], what);
    const nearest = found.map(o => {
      assert.ok(o.y > s.turn.waterLevel + 20, what + ': dry');
      const cats = s.cats.map(c => ({team: c.team, way: Math.hypot(c.x - o.x, c.y - o.y, c.z - o.z)})).sort((a, b) => a.way - b.way);
      assert.ok(cats[0].way > 90, `${what}: ${cats[0].way} from a cat`);
      return cats[0].team;
    });
    games++;
    if (nearest[0] === nearest[1]) shared++;
    if (players > 2) assert.ok(!nearest.includes(s.turn.team), what + ': the first crew has no head start');
  }
  t.diagnostic(`${shared} of ${games} games with both crates nearest to the same crew`);
  assert.ok(shared <= games * .15);
});

test('mostly one or two crates after a turn, sometimes none, and never too many at once', () => {
  assert.ok(Math.abs(RAIN.chance.reduce((a, b) => a + b) - 1) < 1e-9);
  const tally = [0, 0, 0], s = game().sim;
  for (let i = 0; i < 1500; i++) {
    s.objs = [];
    s._crateRain(false);
    tally[crates(s).length]++;
  }
  const [none, one, two] = tally.map(n => n / 1500);
  assert.ok(none > .05 && none < .25, 'none ' + none);
  assert.ok(one > .3 && two > .3, `one ${one}, two ${two}`);

  for (let i = 0; i < 60; i++) { s._crateRain(false); assert.ok(crates(s).length <= RAIN.most, 'cap'); }
  assert.ok(crates(s).length >= RAIN.most - 1, 'the cap is reached');
  const old = crates(s).map(o => o.id);
  s.turn.round += 4;
  s._crateRain(false);
  assert.ok(crates(s).every(o => !old.includes(o.id)), 'crates nobody wants make room after four rounds');
});

test('normal crates are common, epic ones rarer, lucky ones rare and gold is the rarest', () => {
  const s = game().sim, tally = {};
  const roll = (n, live = []) => {
    const seen = {};
    for (let i = 0; i < n; i++) { const kind = s._rainKind(live); seen[kind] = (seen[kind] || 0) + 1; }
    return seen;
  };
  assert.equal(roll(4000).gold, undefined, 'no gold before round three');
  s.turn.round = 6;
  Object.assign(tally, roll(12000));
  assert.ok(tally.weapon > 6000 && tally.weapon > tally.utility && tally.utility > tally.epic, JSON.stringify(tally));
  assert.ok(tally.epic > tally.lucky && tally.lucky > tally.gold && tally.gold > 0, JSON.stringify(tally));
  assert.equal(roll(4000, [{type: 'lucky'}, {type: 'gold'}]).lucky, undefined, 'one lucky crate at a time');
  assert.equal(roll(4000, [{type: 'gold'}]).gold, undefined, 'one gold crate at a time');
});

test('a lucky crate always holds something good', () => {
  const s = game().sim, me = s.activeCat();
  s.turn.round = 20;
  const best = new Set(known('epic'));
  for (let i = 0; i < best.size; i++) assert.ok(best.has(open(s, me, 'lucky')), 'epic finds first');
  const spare = open(s, me, 'lucky');
  assert.ok(CT.supplyItems(s, 'weapon').includes(spare), 'then a weapon, never a mere bandage');
});

test('the everyday guns outside the kit come in weapon crates, and the menu says so', t => {
  const s = game().sim, extra = CT.supplyItems(s, 'weapon').filter(w => !CT.SUPPLIES.weapon.items.includes(w));
  assert.ok(extra.length > 0);
  for (const w of extra) assert.ok(CT.WEAPONS[w].ammo < 0 && s.teams[0].ammo[w] === 0, w);

  // In round one already, because crates lie ready.
  const {host, sim} = launch(t, {players: 2, bots: 0});
  host.menuAll = true;
  const {arsenalView: {why}} = host.menuView(host.match.snapshot().arsenal);
  for (const w of extra) assert.equal(why[CT.WEAPON_ORDER.indexOf(w)], 'Kiste', w);
  host.choice = CT.WEAPON_ORDER.indexOf(extra[0]);
  assert.equal(sim.turn.round, 1);
  assert.equal(host.menuView(host.match.snapshot().arsenal).weaponWhy, `Nachschub: ${CT.SUPPLIES.weapon.name}`);
});

test('the switch keeps the lucky crate out and touches nothing else', () => {
  const count = rareCrates => {
    const s = game({rareCrates}).sim, seen = {};
    s.turn.round = 6;
    for (let i = 0; i < 6000; i++) { const kind = s._rainKind([]); seen[kind] = (seen[kind] || 0) + 1; }
    return seen;
  };
  const on = count(undefined), off = count(false);
  assert.ok(on.lucky > 60);
  assert.equal(off.lucky, undefined);
  assert.deepEqual(Object.keys(off).sort(), Object.keys(on).filter(kind => kind !== 'lucky').sort());
  assert.deepEqual(count(true), on, 'on is the default');
  assert.ok(!idle(game({rareCrates: false}), 40).flat().includes('lucky'));
});

test('a number chosen by the player beats the rain, and zero means no crates at all', () => {
  const none = game({cratesPerRound: 0});
  assert.equal(crates(none.sim).length, 0);
  assert.deepEqual(idle(none, 12).flat(), []);
  const falls = idle(game({cratesPerRound: 1}), 12).flat().length - RAIN.open;
  assert.ok(falls >= 2 && falls <= 3, `one per round, not ${falls} in three rounds`);
  assert.ok(idle(game({cratesPerRound: -1}), 12).flat().length - RAIN.open > 6, 'automatic rains');
});

test('the same seed gives the same rain', () => {
  const run = () => { const m = game({level: 'harbor', seed: 90210}), falls = idle(m, 16); return plain([falls, m.sim.objs, m.sim.teams]); };
  assert.deepEqual(run(), run());
});

test('bots walk to crates and use what they find', {timeout: 120000}, () => {
  const m = game({bots: 4, seed: 4711}), s = m.sim, used = new Set();
  let picked = 0, turns = 0;
  for (let i = 0; turns < 16 && s.turn.phase !== 'over'; i++) {
    assert.ok(i < 16 * 4200, 'no bot gets stuck');
    for (const e of m.step()) {
      if (e.e === 'turn') turns++;
      if (e.e === 'pickup') picked++;
      if (e.e === 'fire') used.add(e.weapon);
    }
  }
  assert.ok(picked >= 6, picked + ' crates in 16 turns');
  assert.ok([...used].some(w => !['yarnRocket', 'pawSwipe', 'skip'].includes(w)), [...used].join());
});

test('the lucky crate has a look of its own', () => {
  const {Art} = globalThis, kinds = ['weapon', 'utility', 'health', 'epic', 'gold', 'lucky'];
  const shapes = kinds.map(kind => { let n = 0; Art.createCrate(kind).traverse(part => { n += part.mesh?.count || 0; }); return n; });
  assert.ok(shapes.every(n => n > 0));
  assert.ok(!shapes.slice(0, -1).includes(shapes.at(-1)), 'not one of the known shapes');
  const lucky = Art.createCrate('lucky');
  assert.ok(lucky.find('wave') && lucky.find('parachute'), 'a waving paw under the parachute');
});

// The way the game itself starts a match.
function launch(t, init) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claw-craze-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const host = new Host(dir);
  const first = host.frame({width: 640, height: 360, inputs: [], steps: 0, quality: 'low',
    init: {voice: 'off', level: 'backyard', seed: 11, catsPerTeam: 2, scheme: NAME, cratesPerRound: -1, ...init}});
  return {first, host, sim: host.match.sim};
}

test('the game start hands the switch through', t => {
  assert.equal(CT.rareCrates(launch(t, {players: 2, bots: 0}).sim.cfg), true);
  assert.equal(CT.rareCrates(launch(t, {players: 2, bots: 0, rareCrates: false}).sim.cfg), false);
});

test('online the host decides, and only this rule set mentions the switch', {timeout: 60000}, async t => {
  const {Room} = require('../runtime/Room.cjs');
  const room = (net, init) => { const r = new Room(net, init, {loopback: true}); t.after(() => r.close()); return r; };
  const until = async (what, done) => {
    for (const end = Date.now() + 15000; !done();) {
      assert.ok(Date.now() < end, 'Timeout, ' + what);
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  };
  for (const [scheme, host, guest, off] of [[NAME, false, true, true], [NAME, undefined, false, false], ['standard', false, false, false]]) {
    const what = `${scheme} ${host}`, note = off ? {rareCrates: false} : {};
    const told = r => { const {rareCrates} = r.status(); return rareCrates === undefined ? {} : {rareCrates}; };
    const a = room({role: 'host'}, {players: 2, catsPerTeam: 1, level: 'backyard', seed: 11, scheme, rareCrates: host});
    await until('open ' + what, () => a.state === 'lobby' && a.status().code);
    const b = room({role: 'join', code: a.status().code}, {scheme: NAME, rareCrates: guest});
    await until('full ' + what, () => a.status().ready && b.state === 'lobby');
    assert.deepEqual([told(a), told(b)], [note, note], what + ': lobby');
    assert.equal(a.start(), true, what);
    await until('started ' + what, () => a.state === 'play' && b.state === 'play');
    assert.deepEqual(plain(a.config), plain(b.config), what);
    assert.equal('rareCrates' in a.config, off, what);
    assert.deepEqual([told(a), told(b)], [note, note], what + ': match');
    a.close(); b.close();
  }
});
