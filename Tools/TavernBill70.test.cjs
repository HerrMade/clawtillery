'use strict';
// "Die Zeche", the optional house rule of the harbour pub. All cases run the real simulation.
const test = require('node:test');
const assert = require('node:assert/strict');
const {Match} = require('../runtime/Match.cjs');
const {CT} = globalThis;
assert.ok(CT.Bill, 'runtime/core ist nicht synchronisiert, zuerst node Tools/Sync-Core.cjs <Web-Quelle> ausführen');

const FLOOR = 200, LANE = 540, SHOT = 'clawShotgun', PAW = 'pawSwipe';
const BASE = {level: 'tavern', seed: 476, scheme: 'mayhem', players: 4, catsPerTeam: 4, bots: 0, hp: 100, retreat: 1,
  crateRate: 0, suddenDeath: 999, safeStart: false, funLoot: false, startSeat: 0, tavernBill: true};

const plain = value => JSON.parse(JSON.stringify(value));
const bills = events => events.filter(e => e.e === 'bill');
const steps = events => bills(events).map(e => e.action);
// The order of the events that matter, bills by their action.
const story = (events, ...names) => events.filter(e => names.includes(e.e)).map(e => e.action || e.e);
const crew = (s, team) => s.teams[team].catIds.map(id => s.catById(id));
const stein = (x, z = LANE) => ({kind: 'stein', x, y: FLOOR, z, r: 32, h: 75});
const state = s => JSON.stringify({time: s.time, nextId: s.nextId, turn: s.turn, cats: s.cats, teams: s.teams,
  objs: s.objs, broken: s.broken, bill: s.bill});

function put(c, x, z, floor = FLOOR) {
  Object.assign(c, {x, y: floor + 12, z, vx: 0, vy: 0, vz: 0, state: 'air', grounded: false});
}
// 260 units apart, so only cats that a case moves can meet.
function seat(s) {
  s.cats.forEach((c, i) => { if (c.alive) put(c, 410 + i % 4 * 260, 410 + Math.floor(i / 4) * 260); });
}
// The rules of the pub on a level floor with hand-placed mugs.
function pub(options, props = []) {
  const m = new Match({...BASE, ...options}), s = m.sim;
  s.terrain.generate((x, y) => FLOOR - y);
  Object.assign(s.level, {props, fixtures: []});
  Object.assign(s, {objs: [], broken: [], pendingBreaks: [], coaster: null});
  Object.assign(s.arena, {effects: [], gates: []});
  seat(s);
  s.takeEvents();
  return m;
}
function until(m, done, limit = 3600) {
  const events = [];
  for (let i = 0; i < limit; i++) {
    if (done()) return events;
    events.push(...m.step());
  }
  assert.fail(`round ${m.sim.turn.round}, phase ${m.sim.turn.phase} is stuck after ${limit} ticks`);
}
const ready = m => until(m, () => m.sim.turn.phase === 'aim' && m.sim.cats.every(c => !c.alive || c.grounded));
// One attack of the active cat, through the same input as a click.
function act(m, w, yaw = 0) {
  const events = ready(m);
  Object.assign(m.sim.activeCat(), {yaw, pitch: 0});
  return events.concat(m.step({actions: [{a: 'select', w}, {a: 'fireDown'}]}));
}
// Ends the current turn. The events reach up to the next turn or the verdict.
function finishTurn(m) {
  const s = m.sim, events = [];
  for (let i = 0; i < 3600; i++) {
    if (s.turn.phase === 'aim' || s.turn.phase === 'retreat') s._endControl();
    const batch = m.step();
    events.push(...batch);
    if (batch.some(e => e.e === 'turn' || e.e === 'over')) return events;
  }
  assert.fail(`the turn never ends, phase ${s.turn.phase}`);
}
const idle = (m, turns) => Array.from({length: turns}, () => finishTurn(m)).flat();
// A debt as a snapshot would bring it, due in this round or later.
const owe = (s, c, later = 0) => assert.ok(CT.Bill.restore(s,
  {serial: 7, passes: 0, owner: c.id, amount: 20, dueRound: s.turn.round + later, dueTeam: c.team}));

test('a chain of mugs makes one bill, charged once after the hits of the next own turn', () => {
  const m = pub({}, [stein(660), stein(750), stein(660, 800)]), s = m.sim, me = s.activeCat();
  put(me, LANE, LANE);
  const blast = act(m, SHOT).concat(until(m, () => s.broken.length === 2));
  const bill = {serial: 1, passes: 0, owner: me.id, amount: 20, dueRound: 2, dueTeam: 0};
  assert.deepEqual(bills(blast), [{e: 'bill', action: 'issue', ...bill, prop: 0}]);
  assert.deepEqual(s.bill, bill);

  assert.deepEqual(steps(idle(m, 4)), [], 'the turn of the blast does not count');
  assert.deepEqual([s.turn.round, s.turn.catId, me.hp], [2, me.id, 100]);
  const rival = crew(s, 1)[3];
  put(me, LANE, 800);
  put(rival, 710, 800);
  const due = act(m, SHOT).concat(finishTurn(m));
  assert.deepEqual(s.broken, [0, 1, 2], 'another mug breaks while the first is still owed');
  assert.deepEqual(bills(due), [{e: 'bill', action: 'pay', ...bill, loss: 20, fatal: false}]);
  const hit = due.findLastIndex(e => e.e === 'dmg' && e.catId === rival.id && e.sourceId === me.id);
  const paid = due.findIndex(e => e.e === 'bill');
  assert.ok(hit >= 0 && hit < paid, 'the hits of the turn come first');
  assert.deepEqual(due.filter(e => e.e === 'dmg' && e.catId === me.id).map(e => [e.loss, e.sourceId]), [[20, undefined]]);

  assert.deepEqual(steps(idle(m, 5)), []);
  assert.deepEqual([me.hp, s.bill, m.snapshot().bill], [80, null, null]);
});

test('the debtor opens the next turn of the crew, the displaced cat stays first in line', () => {
  for (const [size, first] of [[4, 0], [4, 1], [4, 2], [4, 3], [3, 1], [2, 2], [1, 3]]) {
    const label = `${size} cats per team, opening seat ${first}`;
    const m = pub({catsPerTeam: size, startSeat: first}, [stein(660)]), s = m.sim, me = s.activeCat();
    put(me, LANE, LANE);
    const turns = [[s.turn.round, s.turn.team, s.turn.catId]], events = act(m, SHOT);
    while (turns.length < 4 * (size + 2)) {
      events.push(...finishTurn(m));
      turns.push([s.turn.round, s.turn.team, s.turn.catId]);
    }
    // Seats and rounds as always. The debtor plays rounds one and two, then the line goes on behind it.
    assert.deepEqual(turns, turns.map((_, i) => {
      const round = Math.floor(i / 4), team = (first + i) % 4, place = team === first && round ? round - 1 : round;
      return [round + 1, team, s.teams[team].catIds[place % size]];
    }), label);
    assert.deepEqual(steps(events), ['issue', 'pay'], label);
    assert.deepEqual(s.cats.filter(c => c.hp !== 100).map(c => [c.id, c.hp]), [[me.id, 80]], label);
  }
});

for (const scheme of ['mayhem', 'artillery']) test(`a paw hands the bill over, and the new owner plays and pays instead / ${scheme}`, () => {
  const m = pub({scheme}, [stein(660)]), s = m.sim, me = s.activeCat(), target = crew(s, 2)[2];
  put(me, LANE, LANE);
  act(m, SHOT);
  idle(m, 4);
  assert.equal(s.turn.catId, me.id);
  put(target, LANE - 22, LANE);
  assert.deepEqual(bills(act(m, PAW, Math.PI)), [{e: 'bill', action: 'pass', serial: 1, passes: 1, owner: target.id,
    amount: 20, dueRound: 2, dueTeam: 2, from: me.id}]);
  assert.equal(s.teams[0].ammo[PAW], -1, 'the paw is not used up');
  assert.deepEqual(steps(idle(m, 2)), [], 'the former owner pays nothing');
  assert.deepEqual([s.turn.round, s.turn.catId], [2, target.id]);
  assert.deepEqual(steps(idle(m, 1)), ['pay']);
  assert.deepEqual([me.hp, target.hp], [100, 79]);
  assert.deepEqual(steps(idle(m, 3)), []);
  assert.deepEqual([s.turn.round, s.turn.team, s.turn.catId], [3, 2, crew(s, 2)[1].id], 'the displaced cat is next');
});

test('every new owner gets one regular turn of notice, friend or foe', () => {
  const m = pub(), s = m.sim;
  for (const [team, later] of [[0, 1], [1, 1], [2, 0], [3, 0]]) {
    while (s.turn.team !== 1) finishTurn(m);
    seat(s);
    const {round} = s.turn, me = s.activeCat(), target = crew(s, team).find(c => c !== me && c.hp === 100);
    put(me, LANE, LANE);
    put(target, LANE + 22, LANE);
    owe(s, me);
    assert.deepEqual(bills(act(m, PAW)), [{e: 'bill', action: 'pass', serial: 7, passes: 1, owner: target.id,
      amount: 20, dueRound: round + later, dueTeam: team, from: me.id}], 'to team ' + team);
    assert.deepEqual(steps(finishTurn(m)), [], 'the turn of the transfer does not count');
    const rest = [];
    while (s.bill) {
      assert.ok(s.turn.round <= round + 1, 'overdue');
      rest.push(...finishTurn(m));
    }
    assert.deepEqual(bills(rest).map(e => [e.action, e.owner, e.loss]), [['pay', target.id, 20]]);
    assert.equal(target.hp, 79);
  }
});

test('a miss, another weapon or a knockout hands nothing over, and one paw moves the bill once', () => {
  const m = pub(), s = m.sim;
  // Every case starts with a debt that is due in the running turn.
  const attack = (weapon, place) => {
    seat(s);
    const me = s.activeCat(), [a, b] = s.cats.filter(c => c.alive && c.team !== me.team);
    put(me, LANE, LANE);
    place(a, b);
    ready(m);
    a.y = b.y = me.y;
    owe(s, me);
    const events = act(m, weapon);
    return {me, a, b, events, rest: finishTurn(m)};
  };
  const stays = ({me, events, rest}, label) => {
    assert.deepEqual(steps(events), [], label);
    assert.deepEqual(bills(rest).map(e => [e.action, e.owner]), [['pay', me.id]], label);
  };
  stays(attack(PAW, a => put(a, LANE + 45, LANE)), 'miss');
  const shot = attack(SHOT, a => put(a, LANE + 120, LANE));
  assert.ok(shot.events.some(e => e.e === 'dmg' && e.catId === shot.a.id), 'the shot hits');
  stays(shot, 'shot');

  const near = attack(PAW, (a, b) => { put(a, LANE + 20, LANE + 20); put(b, LANE + 22, LANE); });
  assert.deepEqual(bills([...near.events, ...near.rest]).map(e => [e.action, e.owner]), [['pass', near.b.id]], 'nearest');
  const tie = attack(PAW, (a, b) => { put(a, LANE + 18, LANE + 12); put(b, LANE + 18, LANE - 12); });
  assert.ok(tie.a.id < tie.b.id);
  assert.deepEqual(bills([...tie.events, ...tie.rest]).map(e => [e.action, e.owner]), [['pass', tie.a.id]], 'lowest id');

  const fatal = attack(PAW, a => { put(a, LANE + 22, LANE); a.hp = 1; });
  stays(fatal, 'knockout');
  assert.equal(fatal.a.alive, false);
  assert.deepEqual(story(fatal.rest, 'die', 'bill'), ['die', 'pay']);
});

test('only a card flicked by the debtor carries the bill, to its first contact', () => {
  const m = pub(), s = m.sim;
  const flick = place => {
    seat(s);
    const me = s.activeCat(), mate = crew(s, me.team).find(c => c !== me), [a, b] = s.cats.filter(c => c.team !== me.team);
    put(me, LANE, LANE);
    assert.ok(CT.Coaster.place(s, LANE + 30, LANE), 'the card lies in front of the paw');
    const debtor = place(a, b, mate) || me;
    ready(m);
    owe(s, debtor, debtor === me ? 0 : 1);
    const events = act(m, PAW);
    assert.ok(CT.Coaster.moving(s), 'the paw flicks the card');
    events.push(...until(m, () => !CT.Coaster.moving(s)));
    return {me, a, b, mate, hit: s.coaster.hit, passes: bills(events).map(e => [e.action, e.from, e.owner])};
  };
  const both = flick((a, b) => { put(a, LANE + 150, LANE + 14); put(b, LANE + 150, LANE - 14); });
  assert.deepEqual(both.hit, [both.me.id, both.a.id, both.b.id], 'the card touches two cats');
  assert.deepEqual(both.passes, [['pass', both.me.id, both.a.id]]);
  finishTurn(m);

  const none = flick(() => {});
  assert.deepEqual([none.hit, none.passes], [[none.me.id], []]);
  assert.deepEqual(bills(finishTurn(m)).map(e => [e.action, e.owner]), [['pay', none.me.id]]);

  const other = flick((a, b, mate) => { put(a, LANE + 150, LANE + 14); put(mate, LANE + 150, LANE - 14); return mate; });
  assert.equal(other.hit.length, 3);
  assert.deepEqual([other.passes, s.bill.owner], [[], other.mate.id], 'the card of somebody else');
  finishTurn(m);

  const twice = flick((a, b) => { put(a, LANE + 150, LANE); put(b, LANE + 22, LANE); });
  assert.ok(twice.hit.includes(twice.a.id), 'the paw hits one cat, its card another');
  assert.deepEqual([twice.passes, s.bill.owner], [[['pass', twice.me.id, twice.b.id]], twice.b.id]);
});

test('a blast without a living culprit is on the house, a late one finds its real owner', () => {
  const props = [stein(660), stein(660, 800), stein(660, 1060), {...stein(920), kind: 'bottle', r: 19, h: 83}, stein(1180)];
  const m = pub({}, props), s = m.sim, me = s.activeCat(), late = crew(s, 2)[3], gone = crew(s, 3)[3];
  Object.assign(gone, {alive: false, hp: 0, state: 'dead'});
  ready(m);
  const blow = (i, sourceId) => {
    s.explode(props[i].x - props[i].r, FLOOR + 13, props[i].z, 15, 1, sourceId);
    return until(m, () => s.broken.includes(i));
  };
  for (const [i, source] of [undefined, -1, gone.id, me.id].entries()) {
    assert.deepEqual(bills(blow(i, source)), [], `${props[i].kind} ${i}`);
    assert.equal(s.bill, null);
  }
  assert.equal(s.turn.team, 0);
  assert.deepEqual(bills(blow(4, late.id)), [{e: 'bill', action: 'issue', serial: 5, passes: 0, owner: late.id,
    amount: 20, dueRound: 1, dueTeam: 2, prop: 4}]);
  assert.deepEqual(steps(idle(m, 2)), []);
  assert.equal(s.turn.catId, late.id);
  assert.deepEqual(steps(finishTurn(m)), ['pay']);
  assert.deepEqual([late.hp, me.hp], [80, 100]);
});

test('the bill dies with its owner: knocked out, drowned or taken by the tide', () => {
  const debt = () => {
    const m = pub({}, [stein(660)]), s = m.sim, me = s.activeCat();
    put(me, LANE, LANE);
    act(m, SHOT);
    finishTurn(m);
    assert.equal(s.bill.owner, me.id);
    return {m, s, me};
  };
  const {m, s, me} = debt(), open = {...s.bill};
  me.hp = 1;
  put(s.activeCat(), LANE, 800);
  put(me, LANE + 22, 800);
  assert.deepEqual(bills(act(m, PAW)), [{e: 'bill', action: 'clear', ...open, reason: 'death'}]);
  assert.deepEqual(steps(idle(m, 3)), []);
  assert.deepEqual([s.turn.round, s.turn.team, s.turn.catId], [2, 0, crew(s, 0)[1].id], 'the usual order');
  assert.deepEqual(steps(idle(m, 4)), []);

  ready(m);
  owe(s, s.activeCat());
  s._drown(s.activeCat(), false);
  const wet = finishTurn(m);
  assert.deepEqual(story(wet, 'drown', 'bill', 'turn'), ['drown', 'clear', 'turn'], 'drowned in the due turn');
  assert.deepEqual([bills(wet)[0].reason, s.bill], ['death', null]);

  const flood = debt(), sea = flood.s;
  idle(flood.m, 2);
  ready(flood.m);
  for (const c of sea.cats) c.y = c === flood.me ? FLOOR + 5 : FLOOR + 200;
  sea.cfg.suddenDeath = 1;
  Object.assign(sea.turn, {waterLevel: FLOOR + 2, phase: 'settle'});
  sea._nextTurn();
  assert.deepEqual(story(sea.takeEvents(), 'drown', 'bill', 'turn'), ['drown', 'clear', 'turn'], 'taken by the tide');
  assert.deepEqual([sea.turn.round, sea.turn.catId], [2, crew(sea, 0)[1].id]);
});

test('a fatal payment takes the usual way out and can decide the match', () => {
  const table = (catsPerTeam, props) => {
    const m = pub({players: 2, catsPerTeam}, props), s = m.sim, me = s.activeCat();
    ready(m);
    return {m, s, me, rival: crew(s, 1)[0]};
  };
  const all = ['bill', 'dmg', 'die', 'turn', 'over'];

  let {m, s, me, rival} = table(2);
  me.hp = 20;
  owe(s, me);
  let events = finishTurn(m);
  assert.deepEqual(story(events, ...all), ['pay', 'dmg', 'die', 'turn']);
  assert.deepEqual([bills(events)[0].loss, bills(events)[0].fatal, me.alive, s.turn.team], [20, true, false, 1]);

  ({m, s, me, rival} = table(1));
  me.hp = 15;
  owe(s, me);
  events = finishTurn(m);
  assert.deepEqual(story(events, ...all), ['pay', 'dmg', 'die', 'over']);
  assert.deepEqual([bills(events)[0].loss, s.turn.winner, s.bill], [15, 1, null]);

  // The bill is part of the turn, so it still counts before the verdict.
  ({m, s, me, rival} = table(1));
  put(me, LANE, LANE);
  put(rival, LANE + 22, LANE);
  Object.assign(me, {hp: 20});
  Object.assign(rival, {hp: 1});
  ready(m);
  owe(s, me);
  events = act(m, PAW).concat(finishTurn(m));
  assert.deepEqual(story(events, ...all), ['dmg', 'die', 'pay', 'dmg', 'die', 'over']);
  assert.equal(s.turn.winner, -1);

  ({m, s, me, rival} = table(1, [stein(660)]));
  put(me, LANE, LANE);
  events = act(m, SHOT).concat(until(m, () => s.bill));
  s.damage(rival, 999, me.id);
  events.push(...finishTurn(m));
  assert.deepEqual(story(events, 'bill', 'over'), ['issue', 'clear', 'over'], 'an open bill ends with the match');
  assert.deepEqual([bills(events)[1].reason, s.turn.winner, s.bill, m.snapshot().bill], ['over', 0, null, null]);
  assert.equal(pub().sim.bill, null, 'a rematch starts clean');
});

test('pause, snapshots and restoring never repeat a step', () => {
  const m = pub({}, [stein(660)]), s = m.sim, me = s.activeCat(), mirror = new CT.Mirror(plain(s.initInfo()));
  const sync = () => { mirror.applySnapshot(plain(s.snapshot())); return mirror.bill; };
  assert.deepEqual([m.snapshot().bill, sync()], [null, null]);
  put(me, LANE, LANE);
  act(m, SHOT);
  until(m, () => s.bill);
  const before = state(s), copy = plain(s.bill);
  m.input({pause: true});
  for (let i = 0; i < 120; i++) assert.deepEqual(m.step(), []);
  assert.equal(state(s), before);
  m.input({pause: false});

  assert.deepEqual([m.snapshot().bill, sync(), sync()], [copy, copy, copy]);
  assert.equal(CT.Bill.debtor(mirror, 0).id, me.id);
  assert.deepEqual(bills(mirror.takeEvents()), []);
  for (const bad of [undefined, {}, {...copy, owner: 999}, {...copy, dueTeam: 1}, {...copy, amount: 1.5}, {...copy, dueRound: '2'}])
    assert.equal(CT.Bill.restore(mirror, bad), null, JSON.stringify(bad));

  assert.deepEqual(steps(idle(m, 5)), ['pay']);
  assert.deepEqual([sync(), mirror.catById(me.id).hp], [null, 80]);
});

for (const scheme of ['mayhem', 'artillery']) test(`a replaying guest agrees with the host, even after its bill was restored / ${scheme}`, () => {
  const build = () => {
    const m = pub({scheme, turnTime: 2}, [stein(660)]), me = crew(m.sim, 0)[0], target = crew(m.sim, 2)[2];
    put(me, LANE, LANE);
    put(target, LANE - 22, LANE);
    Object.assign(me, {yaw: 0, pitch: 0});
    return {m, s: m.sim, me, target, seen: []};
  };
  const host = build(), guest = build();
  let sent;
  host.m.record = input => { sent = plain(input); return plain(input); };
  const tick = (actions = []) => {
    host.seen.push(...host.m.step({actions}));
    guest.seen.push(...guest.m.replay(plain(sent)));
  };
  const wait = done => { for (let i = 0; !done(); i++) { assert.ok(i < 3600, 'stuck'); tick(); } };
  const up = round => () => host.s.turn.round === round && host.s.turn.catId === host.me.id && host.s.turn.phase === 'aim';
  wait(up(1));
  tick([{a: 'select', w: SHOT}, {a: 'fireDown'}]);
  wait(() => host.s.bill && host.s.turn.team === 1);
  guest.s.bill = null;
  assert.deepEqual(CT.Bill.restore(guest.s, host.m.snapshot().bill), host.s.bill);
  wait(up(2));
  tick([...Array(4).fill({a: 'aim', dyaw: Math.PI / 4}), {a: 'select', w: PAW}, {a: 'fireDown'}]);
  wait(() => !host.s.bill);
  for (let i = 0; i < 120; i++) tick();
  assert.deepEqual(steps(host.seen), ['issue', 'pass', 'pay']);
  assert.deepEqual(plain(guest.seen), plain(host.seen));
  assert.equal(state(guest.s), state(host.s));
  assert.deepEqual([guest.me.hp, guest.target.hp], [100, 79]);
});

test('switched off, on another map or in a mission the match runs as before', () => {
  const evening = options => {
    const m = pub(options, [stein(660)]), s = m.sim, me = s.activeCat();
    put(me, LANE, LANE);
    return {m, s, events: act(m, SHOT).concat(idle(m, 8))};
  };
  const runs = [{tavernBill: undefined}, {tavernBill: false}, {tavernBill: 'true'}, {level: 'backyard'}].map(evening);
  for (const [i, {m, s, events}] of runs.entries()) {
    const label = 'variant ' + i, own = crew(s, 0);
    assert.deepEqual([s.broken, bills(events), s.bill], [[0], [], null], label);
    assert.deepEqual(['bill' in m.snapshot(), 'bill' in s.snapshot(), 'tavernBill' in s.cfg], [false, false, i === 3], label);
    assert.deepEqual(events.filter(e => e.e === 'turn' && e.team === 0).map(e => e.catId), [own[1].id, own[2].id], label);
    assert.ok(s.cats.every(c => c.hp === 100), label);
    assert.equal(CT.Bill.restore(s, {serial: 1, passes: 0, owner: own[0].id, amount: 20, dueRound: 9, dueTeam: 0}), null, label);
  }
  assert.equal(state(runs[1].s), state(runs[0].s));
  assert.equal(state(runs[2].s), state(runs[0].s));

  // Without a broken mug the switch itself changes nothing either.
  const [on, off] = [true, false].map(tavernBill => { const m = pub({tavernBill}); idle(m, 6); return m; });
  assert.equal(state(on.sim), state(off.sim));
  assert.equal(on.snapshot().bill, null);

  assert.equal(CT.Bill.enabled({tavernBill: true, scheme: 'quick'}, 'tavern'), true);
  for (const cfg of [{tavernBill: true, mission: 0}, {tavernBill: true, mode: 'crown'}, {}, undefined])
    assert.equal(CT.Bill.enabled(cfg, 'tavern'), false);
});

// The kits. Artillery is the only rule set without a paw of its own.
const RULES = ['standard', 'mayhem', 'artillery', 'brawl', 'builders', 'quick', 'cratechaos', 'cratecraze'];
const stock = s => s.teams.map(t => plain(t.ammo));
const withPaw = kits => kits.map(kit => ({...kit, [PAW]: -1}));

test('with the rule every crew has the free paw in all eight rule sets, and nothing else changes', () => {
  assert.deepEqual(Object.keys(CT.SCHEMES), RULES);
  for (const scheme of RULES) {
    // The match without the rule comes second, so a changed table of the rule set would show up in it.
    const [on, off] = [true, false].map(tavernBill =>
      new Match({level: 'tavern', seed: 476, scheme, players: 4, catsPerTeam: 4, tavernBill}).sim);
    const usual = scheme === 'artillery' ? 0 : -1;
    assert.deepEqual(off.teams.map((t, i) => [t.ammo[PAW], off._canUse(i, PAW)]), Array(4).fill([usual, usual !== 0]), scheme + ', off');
    assert.deepEqual(on.teams.map((t, i) => [t.ammo[PAW], on._canUse(i, PAW)]), Array(4).fill([-1, true]), scheme + ', on');
    assert.deepEqual(stock(on), withPaw(stock(off)), scheme);
    assert.deepEqual(on.teams.map(t => plain(t.setAmmo)), stock(on), scheme);
    const start = s => plain({cats: s.cats, turn: s.turn, dice: [s.rng, s.lootRng, s.rewardRng].map(draw => draw.state())});
    assert.deepEqual(start(on), start(off), scheme);
  }
});

test('chosen kits, missions, other modes and other maps never get the extra paw', () => {
  const kit = CT.SCHEMES.artillery.ammo, duel = {...BASE, scheme: 'artillery', players: 2, catsPerTeam: 1};
  const check = (label, options, expected) => {
    const {sim: s} = new Match({...duel, ...options});
    assert.deepEqual(s.teams.map((t, i) => [t.ammo[PAW], s._canUse(i, PAW)]), expected.map(n => [n, n !== 0]), label);
  };
  check('free match', {}, [-1, -1]);
  check('no field', {tavernBill: undefined}, [0, 0]);
  check('off', {tavernBill: false}, [0, 0]);
  check('not a boolean', {tavernBill: 'true'}, [0, 0]);
  check('kit of the match', {ammo: kit}, [0, 0]);
  check('kit of one crew', {teams: [{ammo: kit}]}, [0, -1]);
  check('limited paw of one crew', {teams: [{}, {ammo: {...kit, [PAW]: 2}}]}, [-1, 2]);
  check('mission in the pub', {mission: 0}, [0, 0]);
  check('another mode in the pub', {mode: 'crown'}, [0, 0]);
  const maps = CT.Levels.list.map(l => l.id).filter(id => id !== 'tavern');
  assert.deepEqual(new Set(maps), new Set([
    'backyard','kitchen','rooftops','harbor','lounge','market','bath','aquarium','winter','orbit','pirates','abbey',
    'hirnsdorf','graz','schloss','weedshop','casa','hdorf','b54','tankstelle'
  ]));
  assert.equal(maps.length, new Set(maps).size);
  for (const level of maps) check(level, {level}, [0, 0]);

  require('../runtime/core/campaign.js');
  const missions = [...CT.MISSIONS.entries()].filter(([, m]) => m.goal === 'precision');
  assert.ok(missions.length > 0, 'the campaign has artillery missions');
  for (const [mission, m] of missions) check(m.title, {mission, mode: m.goal, level: m.level, seed: m.seed, hp: m.hp,
    catsPerTeam: m.cats, limit: m.limit, bots: 1, botLevel: m.cpu}, [0, 0]);
});

test('artillery: the weapon menu offers the paw only with the rule', () => {
  for (const tavernBill of [true, false]) {
    const m = pub({scheme: 'artillery', tavernBill}), label = 'rule ' + tavernBill;
    ready(m);
    assert.equal(m.input({key: 'TAB', down: true}), true, label);
    const {ui, arsenal} = m.snapshot(), {ammo, enabled} = arsenal.find(e => e.id === PAW);
    assert.deepEqual([ui.menu, ammo, enabled], tavernBill ? [true, -1, true] : [true, 0, false], label);
    assert.equal(m.input({weapon: PAW}), tavernBill, label);
    m.step();
    assert.deepEqual([m.sim.turn.weapon, m.ui.menu], tavernBill ? [PAW, false] : ['yarnRocket', true], label);
  }
});

test('artillery: supplies are the same with and without the rule', () => {
  const both = run => [true, false].map(tavernBill => run({scheme: 'artillery', tavernBill}));
  const [on, off] = both(options => {
    const m = pub(options), s = m.sim, me = s.activeCat(), found = [];
    ready(m);
    s.turn.round = 9; // every weapon is unlocked
    for (const type of ['weapon', 'utility', 'epic', 'gold', 'health']) for (let i = 0; i < 12; i++) {
      s.objs.push({id: s.nextId++, kind: 'crate', type, x: me.x, y: FLOOR, z: me.z, vx: 0, vy: 0, vz: 0, yaw: 0, spin: 0,
        landed: true, rest: false, team: -1, round: s.turn.round});
      found.push(...m.step().filter(e => e.e === 'pickup').map(e => [e.catId, e.kind, e.item]));
    }
    return {found, kits: stock(s), hp: me.hp};
  });
  assert.equal(on.found.length, 60);
  assert.ok(on.found.some(([, , item]) => item), 'the crates refill something');
  assert.deepEqual([on.found, on.hp], [off.found, off.hp]);
  assert.deepEqual(on.kits, withPaw(off.kits));

  // The regular drops of three rounds on the real map.
  const [drops, usual] = both(options => idle(new Match({...BASE, crateRate: undefined, ...options}), 12)
    .filter(e => e.e === 'crate' || e.e === 'pickup'));
  assert.ok(drops.length > 0, 'supplies come down');
  assert.deepEqual(drops, usual);
});

test('artillery: a guest that joins late has the paw before and after the first snapshot', () => {
  const m = pub({scheme: 'artillery'}), s = m.sim, mirror = new CT.Mirror(plain(s.initInfo()));
  assert.deepEqual(stock(mirror), stock(s));
  idle(m, 5);
  ready(m);
  mirror.applySnapshot(plain(s.snapshot()));
  assert.deepEqual(stock(mirror).map(kit => kit[PAW]), [-1, -1, -1, -1]);
  assert.deepEqual(stock(mirror), stock(s));
  assert.equal(CT.previewSetup(mirror, {...mirror.turn}, {a: 'select', w: PAW}), true);
});

for (const scheme of ['standard', 'artillery']) test(`the real pub, seed 476: a mug on the bar and the loose card / ${scheme}`, () => {
  const m = new Match({...BASE, scheme, players: 2, catsPerTeam: 1}), s = m.sim, [me, rival] = s.cats;
  const stand = (c, x, z) => put(c, x, z, s.terrain.topAt(x, z));
  const i = s.level.props.findIndex(p => p.kind === 'stein' && p.x > 800 && Math.abs(p.z - 800) < 100), mug = s.level.props[i];
  assert.ok(mug && s.coaster, 'the bar holds a mug and a card');
  stand(me, mug.x - 130, mug.z);
  stand(rival, 720, 800);
  const blast = act(m, SHOT).concat(until(m, () => s.broken.length > 0));
  assert.deepEqual(s.broken, [i]);
  assert.deepEqual(bills(blast).map(e => [e.action, e.owner, e.prop, e.dueRound]), [['issue', me.id, i, 2]]);

  idle(m, 2);
  assert.deepEqual([s.turn.round, s.turn.catId], [2, me.id]);
  const {x, z} = s.coaster;
  stand(me, x - 30, z);
  stand(rival, x + 90, z);
  const slide = act(m, PAW).concat(until(m, () => !CT.Coaster.moving(s)));
  assert.deepEqual(bills(slide).map(e => [e.action, e.from, e.owner, e.dueRound]), [['pass', me.id, rival.id, 2]]);
  assert.deepEqual(steps(finishTurn(m)), []);
  assert.equal(s.turn.catId, rival.id);
  assert.deepEqual(steps(finishTurn(m)), ['pay']);
  assert.deepEqual([me.hp, rival.hp], [100, 80]);
});
