'use strict';
// "Die Zeche" and "Schnelle Runde" from the setup menu to the running match, with the real host, rules and room.
// The menu and the profile are native code. Their cases run in Unreal: -ClawProbe -ClawProfileTest, exit code 42.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const {Host} = require('../runtime/Host.cjs');
const {CT} = globalThis;
assert.ok(CT.Bill, 'runtime/core ist nicht synchronisiert, zuerst node Tools/Sync-Core.cjs <Web-Quelle> ausführen');

// The fields the client sends for a free match in the pub.
const PUB = {level: 'tavern', scheme: 'standard', players: 2, catsPerTeam: 1, bots: 0, botLevel: 2, cratesPerRound: -1,
  seed: 476, mixVoices: false, onlyMyLanguage: false, tipsy: false};
const plain = value => JSON.parse(JSON.stringify(value));

// The numbers the menu prints. They only serve as the expectation for real matches.
const MENU = ['ClawHUD.h', 'ClawHUD.cpp'].map(file =>
  fs.readFileSync(path.join(__dirname, '..', 'Source', 'ClawtilleryUE', file), 'utf8')).join('\n');
function shown(name) {
  const found = new RegExp(`constexpr int32 [^;]*\\b${name} = (\\d+)`).exec(MENU);
  assert.ok(found, name + ' is missing in the menu');
  return Number(found[1]);
}

// The way the game itself starts a match.
function launch(t, init) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claw-tavern-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const host = new Host(dir);
  const first = host.frame({width: 640, height: 360, inputs: [], steps: 0, quality: 'low', init: {voice: 'off', ...init}});
  return {first, match: host.match, sim: host.match.sim};
}
// Whether the rule is active. Rules and snapshot have to agree.
function active({match, sim}, label) {
  const on = CT.Bill.enabled(sim.cfg, sim.level.id);
  assert.equal('bill' in match.snapshot(), on, label);
  return on;
}

// One cat shoots a mug on the bar. Then both teams pass until its next own turn is over.
function evening(t, init) {
  const {first, match: m, sim: s} = launch(t, {...PUB, cratesPerRound: 0, startSeat: 0, ...init});
  const me = s.activeCat(), rival = s.cats.find(c => c !== me), events = [];
  const stand = (c, x, z) => Object.assign(c, {x, y: s.terrain.topAt(x, z) + 12, z, vx: 0, vy: 0, vz: 0, state: 'air', grounded: false});
  const until = (what, done) => {
    for (let i = 0; !done(); i++) {
      assert.ok(i < 3600, `${what}, phase ${s.turn.phase} is stuck`);
      events.push(...m.step());
    }
  };
  const prop = s.level.props.findIndex(p => p.kind === 'stein' && p.x > 800 && Math.abs(p.z - 800) < 100);
  assert.ok(prop >= 0, 'a mug stands on the bar');
  const mug = s.level.props[prop];
  stand(me, mug.x - 130, mug.z);
  stand(rival, 720, 800);
  until('landing', () => s.turn.phase === 'aim' && me.grounded && rival.grounded);
  Object.assign(me, {yaw: 0, pitch: 0});
  events.push(...m.step({actions: [{a: 'select', w: 'clawShotgun'}, {a: 'fireDown'}]}));
  until('blast', () => s.broken.length > 0);
  assert.deepEqual(s.broken, [prop]);
  for (let turn = 0; turn < 3; turn++) {
    const {round, team} = s.turn;
    until('end of turn', () => {
      if (s.turn.round !== round || s.turn.team !== team) return true;
      if (s.turn.phase === 'aim' || s.turn.phase === 'retreat') s._endControl();
      return false;
    });
  }
  return {full: first.cats.map(c => c.hp), hp: [me.hp, rival.hp], owner: me.id,
    bills: events.filter(e => e.e === 'bill').map(e => [e.action, e.owner, e.amount])};
}

test('the amount in the menu is what a mug really costs, and only with the switch on', t => {
  const price = shown('BillHp');
  for (const [scheme, full] of [['standard', 100], ['quick', shown('QuickHp')]]) {
    const on = evening(t, {scheme, tavernBill: true}), off = evening(t, {scheme});
    assert.deepEqual(on.bills, [['issue', on.owner, price], ['pay', on.owner, price]], scheme);
    assert.deepEqual([on.full, on.hp], [[full, full], [full - price, full]], scheme);
    assert.deepEqual([off.bills, off.full, off.hp], [[], [full, full], [full, full]], scheme + ', switched off');
  }
});

test('the switch counts for a free match in the pub and nowhere else', t => {
  const pubSeed = CT.Levels.list.findIndex(l => l.id === 'tavern');
  for (const [label, init, expected] of [
    ['no field', {}, false],
    ['off', {tavernBill: false}, false],
    ['on', {tavernBill: true}, true],
    ['on, quick', {tavernBill: true, scheme: 'quick'}, true],
    ['tipsy alone', {tipsy: true}, false],
    ['on, tipsy', {tavernBill: true, tipsy: true}, true],
    ['another map', {tavernBill: true, level: 'harbor'}, false],
    ['the pub drawn at random', {level: 'random', seed: pubSeed}, false],
  ]) {
    const game = launch(t, {...PUB, ...init});
    assert.equal(game.sim.cfg.level, init.level === 'harbor' ? 'harbor' : 'tavern', label);
    assert.equal(active(game, label), expected, label);
  }
  const mission = launch(t, {...PUB, tavernBill: true, story: 1});
  assert.equal(active(mission, 'mission'), false);
  assert.equal('tavernBill' in mission.sim.cfg, false, 'a mission drops the wish');
});

test('Schnelle Runde plays with the numbers of its button, Standard stays the default', t => {
  const {scheme, ...untouched} = PUB;
  for (const [label, init, limit, hp] of [
    ['quick', {...PUB, scheme: 'quick'}, shown('QuickSeconds'), shown('QuickHp')], ['default', untouched, 45, 100],
  ]) {
    const game = launch(t, init);
    assert.deepEqual([game.first.turnLimit, game.sim.turn.timer], [limit, limit], label);
    assert.deepEqual(game.first.cats.map(c => c.hp), [hp, hp], label);
    assert.equal(active(game, label), false, label);
  }
});

// Host and guest meet in a real room on this computer. Returns the shared start packet as both hold it.
async function meet(t, hostInit, guestInit) {
  const {Room} = require('../runtime/Room.cjs');
  const enter = (net, init) => {
    const room = new Room(net, init, {loopback: true});
    t.after(() => room.close());
    return room;
  };
  const until = async (what, done) => {
    for (const end = Date.now() + 15000; !done();) {
      assert.ok(Date.now() < end, 'Timeout, ' + what);
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  };
  const host = enter({role: 'host'}, {...PUB, ...hostInit});
  await until('open room', () => host.state === 'lobby' && host.status().code);
  const guest = enter({role: 'join', code: host.status().code}, {...PUB, ...guestInit});
  await until('full room', () => host.status().ready && guest.state === 'lobby');
  assert.equal(host.start(), true);
  await until('started room', () => host.state === 'play' && guest.state === 'play');
  const configs = [host.config, guest.config].map(plain);
  guest.close(); host.close();
  assert.deepEqual(configs[1], configs[0], 'one start packet for both');
  return configs;
}

test('online: the choice of the host reaches both sides', {timeout: 60000}, async t => {
  for (const {sensitivities, ...init} of await meet(t, {scheme: 'quick', tavernBill: true}, {})) {
    assert.equal(init.tavernBill, true, 'the start packet carries the choice');
    const game = launch(t, init);
    assert.equal(active(game, 'online'), true);
    assert.deepEqual([game.first.turnLimit, game.first.cats.map(c => c.hp)], [30, [60, 60]]);
  }
});

test('online: neither a guest nor another map switches the rule on', {timeout: 60000}, async t => {
  for (const [label, hostInit, guestInit] of [
    ['only the guest wants it', {}, {tavernBill: true}],
    ['another map', {level: 'harbor', tavernBill: true}, {}],
  ]) {
    for (const {sensitivities, ...init} of await meet(t, hostInit, guestInit))
      assert.equal(active(launch(t, init), label), false, label);
  }
});
