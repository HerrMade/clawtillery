'use strict';
// Optional rule sets "Schnelle Runde" (quick), "Kistenchaos" (cratechaos) and "Kistenwahn" (cratecraze).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const {Host} = require('../runtime/Host.cjs');
const {Match} = require('../runtime/Match.cjs');
const {CT} = globalThis;

const KITS = CT.SCHEMES, OLD = ['standard', 'mayhem', 'artillery', 'brawl', 'builders'], EXTRA = ['quick', 'cratechaos', 'cratecraze'];
const items = type => CT.SUPPLIES[type].items.filter(w => CT.WEAPONS[w]);
const sorted = list => [...list].sort();
const plain = value => JSON.parse(JSON.stringify(value));
const game = options => new Match({level: 'backyard', seed: 11, players: 4, catsPerTeam: 4, ...options});

// Flat floor with the cats far apart, so neither slopes nor scenery decide a result.
function flat(options) {
  const m = game(options), s = m.sim;
  s.terrain.generate((x, y) => 200 - y);
  Object.assign(s.level, {props: [], fixtures: []});
  Object.assign(s, {objs: [], broken: [], pendingBreaks: []});
  Object.assign(s.arena, {effects: [], gates: []});
  s.cats.forEach((c, i) => Object.assign(c, {x: 410 + i % 4 * 260, y: 212, z: 410 + Math.floor(i / 4) * 260,
    vx: 0, vy: 0, vz: 0, state: 'air', grounded: false}));
  return m;
}

// The way the game itself starts a match.
function launch(t, init) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claw-modes-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const host = new Host(dir);
  const first = host.frame({width: 640, height: 360, inputs: [], steps: 0, quality: 'low', init: {voice: 'off', ...init}});
  return {first, match: host.match, sim: host.match.sim};
}

// Opens one crate at the feet of a cat. Returns the weapon, or null if it only healed.
function find(s, cat, type) {
  s.takeEvents();
  s._pickup(cat, {kind: 'crate', type, x: cat.x, y: cat.y, z: cat.z});
  return s.takeEvents().find(e => e.e === 'pickup').item;
}
function drain(s, cat, type) {
  const found = [];
  for (let item = find(s, cat, type); item; item = find(s, cat, type)) {
    found.push(item);
    assert.ok(found.length < 120, type + ' crates never run dry');
  }
  return found;
}

test('the new rule sets come last and leave the old ones alone', () => {
  assert.deepEqual(Object.keys(KITS), [...OLD, ...EXTRA]);
  assert.deepEqual([KITS.standard.crateRate, KITS.standard.cratesPerRound], [.44, 2]);
  for (const id of OLD) {
    const s = game({scheme: id}).sim;
    assert.deepEqual([s.cfg.hp, s.cfg.turnTime], [100, 45], id);
    assert.ok(s.teams.every(t => t.finds === false), id);
  }
});

test('the setup menu lists the same keys, names and numbers', () => {
  const hud = fs.readFileSync(path.join(__dirname, '..', 'Source', 'ClawtilleryUE', 'ClawHUD.cpp'), 'utf8');
  const table = /RuleTable\[\] = \{([\s\S]*?)\};/.exec(hud);
  assert.ok(table, 'rule table found');
  const rows = [...table[1].matchAll(/TEXT\("([^"]*)"\), TEXT\("([^"]*)"\)/g)];
  assert.deepEqual(rows.map(row => [row[1], JSON.parse(`"${row[2]}"`)]), Object.entries(KITS).map(([id, kit]) => [id, kit.name]));
  const {hp, turnTime} = KITS.quick.match;
  assert.ok(hud.includes(`${hp} LP pro Katze und ${turnTime} Sekunden pro Zug`), 'hint for quick');
  assert.equal(KITS.cratechaos.cratesPerRound, 4);
  assert.ok(hud.includes('Automatisch vier Kisten'), 'hint for cratechaos');
});

test('Schnelle Runde: 60 HP and 30 seconds, explicit settings still win', () => {
  const m = flat({scheme: 'quick'}), s = m.sim;
  assert.deepEqual([s.cfg.hp, s.cfg.turnTime, s.cratesPerRound], [60, 30, 2]);
  assert.ok(s.cats.every(c => c.hp === 60));
  assert.equal(s.turn.timer, 30);
  assert.deepEqual({...CT.startAmmo({scheme: 'quick'})}, {...CT.startAmmo({scheme: 'standard'})}, 'same starter kit');

  let ticks = 0;
  for (; s.turn.phase === 'start'; ticks++) { assert.ok(ticks < 600, 'the turn opens'); m.step(); }
  for (ticks = 0; s.turn.phase === 'aim'; ticks++) { assert.ok(ticks < 2400, 'the turn ends'); m.step(); }
  assert.ok(Math.abs(ticks - 1800) <= 2, `an idle turn lasts 30 seconds, not ${ticks} ticks`);

  assert.equal(s.cfg.suddenDeath, 6);
  const own = game({scheme: 'quick', hp: 120, turnTime: 20, suddenDeath: 18}).sim;
  assert.equal(own.cfg.suddenDeath, 18);
  assert.deepEqual([own.cfg.hp, own.cfg.turnTime, own.cats[0].hp, own.turn.timer], [120, 20, 120, 20]);
});

test('the game start hands the rule set through', t => {
  const base = {level: 'backyard', seed: 11, players: 4, catsPerTeam: 1, bots: 0, cratesPerRound: -1};
  for (const [scheme, hp, limit, crates] of [['standard', 100, 45, 2], ['quick', 60, 30, 2], ['cratechaos', 100, 45, 4]]) {
    const {first, sim} = launch(t, {...base, scheme});
    assert.equal(first.turnLimit, limit, scheme);
    assert.equal(sim.cfg.suddenDeath, scheme === 'quick' ? 6 : 12, scheme);
    assert.deepEqual(first.cats.map(c => c.hp), [hp, hp, hp, hp], scheme);
    assert.equal(sim.cratesPerRound, crates, scheme);
  }
});

test('Kistenchaos: automatic means four crates per round, a chosen number always wins', () => {
  const dropped = cratesPerRound => {
    const m = flat({scheme: 'cratechaos', cratesPerRound}), s = m.sim;
    let count = 0;
    for (let i = 0; s.turn.round < 3; i++) {
      assert.ok(i < 36000, 'two rounds pass');
      if (s.turn.phase === 'aim') s._endControl();
      for (const e of m.step()) if (e.e === 'crate' && s.turn.round === 2) count++;
    }
    return count;
  };
  for (const auto of [undefined, -1]) assert.equal(dropped(auto), 4, 'automatic');
  for (const n of [0, 1, 2, 3, 4]) assert.equal(dropped(n), n, n + ' crates per round');
});

test('crates hold gear outside the starter kit, but never before its round', () => {
  for (const id of EXTRA) {
    const s = game({scheme: id}).sim, me = s.activeCat(), kit = CT.startAmmo({scheme: id});
    assert.equal(s.turn.round, 1);
    const early = drain(s, me, 'epic');
    assert.deepEqual(sorted(early), sorted(items('epic').filter(w => CT.unlockRound(s, w) === 1)), id + ': round one');
    assert.ok(!early.includes('milkBomb'));
    s.turn.round = 20;
    assert.deepEqual(sorted([...early, ...drain(s, me, 'epic')]), sorted(items('epic')), id + ': every epic item once');

    const special = CT.supplyItems(s, 'weapon').filter(w => CT.WEAPONS[w]).filter(w => kit[w] === 0), found = drain(s, me, 'weapon');
    assert.ok(special.length > 0);
    assert.deepEqual(sorted(found.slice(0, special.length)), sorted(special), id + ': special weapons come first');
    assert.ok(s.teams[me.team].freshLoot.includes(special[0]), id + ': U selects the find');
  }
});

test('a custom kit stays a ban beside a crew with the new rule set', () => {
  const s = game({scheme: 'cratechaos', teams: [{ammo: KITS.artillery.ammo}]}).sim;
  const [custom, regular] = [0, 1].map(team => s.cats.find(c => c.team === team));
  assert.equal(find(s, custom, 'utility'), null);
  assert.ok(find(s, regular, 'utility'));
});

test('no crew is knocked out before its first turn', () => {
  for (const id of EXTRA) {
    const s = game({scheme: id, catsPerTeam: 1}).sim, other = s.cats.find(c => c.team !== s.turn.team);
    s.damage(other, 999);
    assert.equal(other.hp, 1, id);
  }
});

test('online: host and guest agree on rules, crate count and every tick', {timeout: 120000}, async t => {
  const {Room} = require('../runtime/Room.cjs');
  const room = (net, init) => {
    const r = new Room(net, init, {loopback: true});
    t.after(() => r.close());
    return r;
  };
  const until = async (what, done) => {
    for (const end = Date.now() + 15000; !done();) {
      assert.ok(Date.now() < end, 'Timeout, ' + what);
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  };
  const state = s => JSON.stringify({time: s.time, nextId: s.nextId, turn: s.turn, cats: s.cats, teams: s.teams, objs: s.objs});

  for (const [scheme, asked, crates, hp, limit] of [
    ['quick', -1, 2, 60, 30], ['cratechaos', -1, 4, 100, 45], ['cratechaos', 1, 1, 100, 45],
  ]) {
    const what = `${scheme} ${asked}`;
    const host = room({role: 'host'}, {players: 2, catsPerTeam: 2, level: 'backyard', seed: 11, scheme, cratesPerRound: asked});
    await until('open room, ' + what, () => host.state === 'lobby' && host.status().code);
    // The rules of the guest must not count.
    const guest = room({role: 'join', code: host.status().code}, {scheme: 'standard', cratesPerRound: 3});
    await until('full room, ' + what, () => host.status().ready && guest.state === 'lobby');
    assert.equal(host.start(), true, what);
    await until('started room, ' + what, () => host.state === 'play' && guest.state === 'play');
    const configs = [plain(host.config), plain(guest.config)];
    guest.close(); host.close();
    assert.deepEqual(configs[1], configs[0], what);
    assert.equal(configs[1].scheme, scheme);

    const [a, b] = configs.map(({sensitivities, ...init}) => launch(t, {...init, bots: 0}).match);
    for (const {sim} of [a, b])
      assert.deepEqual([sim.cfg.hp, sim.cfg.turnTime, sim.cratesPerRound], [hp, limit, crates], what);
    let sent;
    a.record = input => { sent = plain(input); return plain(input); };
    for (let i = 0; i < 3600; i++) {
      // Shorten idle turns on both sides in the same tick.
      if (a.sim.turn.phase === 'aim' && a.sim.turn.timer < limit - 1) for (const m of [a, b]) m.sim._endControl();
      a.step();
      b.replay(plain(sent));
    }
    assert.ok(a.sim.turn.round > 2 && a.sim.drops > 0, what + ': crates came down');
    assert.equal(state(b.sim), state(a.sim), what);
  }

  const wrong = room({role: 'host'}, {players: 2, level: 'backyard', scheme: 'nirgendwo'});
  assert.equal(wrong.state, 'error');
  assert.match(wrong.status().message, /Regelwerk/);
});
