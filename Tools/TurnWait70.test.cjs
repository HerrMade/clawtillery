'use strict';
/* Waiting time, first crew out and bill chances. Real Match, real rules, scripted players on a level pub floor.
 * The script notes the ticks of its own inputs and of the events it receives. The probe has to agree with them. */
const test = require('node:test');
const assert = require('node:assert/strict');
const {Match} = require('../runtime/Match.cjs');
const {Bout} = require('./League.cjs');
const {Meter, MODES, SEEDS, spec, play, summary} = require('./TurnWait70.cjs');
const {CT} = globalThis;

const FLOOR = 200, CORNERS = [[410, 410], [1190, 410], [1190, 1190], [410, 1190]]; // 780 units apart
const CONTROL = ['start', 'aim', 'retreat'];
const use = w => [{a: 'select', w}, {a: 'fireDown'}];
const SKIP = use('skip'), GLANCE = [{a: 'aim', dyaw: .1, dpitch: 0}];
const ticks = seconds => seconds === null ? null : Math.round(seconds * 60);

const put = (c, x, z) => Object.assign(c, {x, y: FLOOR + 12, z, vx: 0, vy: 0, vz: 0, state: 'air', grounded: false});
const spreadOut = s => s.cats.forEach((c, i) => { if (c.alive) put(c, ...CORNERS[i]); });

// Four people with one cat each, seat 0 opens. ticks counts what the sim really played.
function table(options = {}, {props = [], now} = {}) {
  const m = new Match({level: 'tavern', seed: 476, scheme: 'mayhem', players: 4, catsPerTeam: 1, bots: 0, turnTime: 4,
    retreat: 1, crateRate: 0, suddenDeath: 999, safeStart: false, funLoot: false, startSeat: 0, ...options});
  const s = m.sim, meter = new Meter(now);
  s.terrain.generate((x, y) => FLOOR - y);
  Object.assign(s.level, {props, fixtures: []});
  Object.assign(s, {objs: [], broken: [], pendingBreaks: [], coaster: null});
  Object.assign(s.arena, {effects: [], gates: []});
  spreadOut(s);
  s.takeEvents();
  meter.open(s);
  m.record = input => meter.input(input);
  const t = {m, s, meter, ticks: 0, log: [], at: name => t.log.filter(([, e]) => e.e === name).map(([tick]) => tick),
    step(input) {
      const {paused} = m, events = m.step(input);
      meter.tick(events);
      if (!paused) t.ticks++;
      for (const e of events) t.log.push([t.ticks, e]);
    }};
  return t;
}

/* Plays the running turn to its end. The player waits think ticks in the aim phase and then makes one move per tick,
 * null means that nobody touches the controls. Returns the ticks of the first input, the end of control and the handover. */
function turn(t, {think = 0, moves = [SKIP], place, after} = {}) {
  const {s} = t, from = t.log.length, marks = {team: s.turn.team, acted: null, ended: null, next: null};
  const until = done => {
    for (let i = 0; !done(); i++) { assert.ok(i < 3600, 'stuck in phase ' + s.turn.phase); t.step(); }
  };
  place?.();
  until(() => s.turn.phase === 'aim');
  if (think !== null) {
    for (let i = 0; i < think; i++) t.step();
    Object.assign(s.activeCat(), {yaw: 0, pitch: 0});
    marks.acted = t.ticks;
    for (const actions of moves) t.step({actions});
  }
  until(() => !CONTROL.includes(s.turn.phase));
  marks.ended = t.ticks;
  after?.();
  until(() => t.log.slice(from).some(([, e]) => e.e === 'turn' || e.e === 'over'));
  marks.next = t.ticks;
  return marks;
}

test('a wait runs from the end of the own turn to the next own input, an unused turn stays apart', () => {
  const t = table(), think = [5, 40, 17, 90], turns = [];
  for (let i = 0; i < 9; i++) turns.push(turn(t, {think: i === 6 ? null : think[i % 4], moves: [GLANCE, SKIP]}));
  const {sim} = t.meter.report(), lists = rows => rows.map(r => [r.team, r.alive, r.others, ticks(r.ready), ticks(r.input)]);

  const expected = turns.slice(4).map((now, i) => {
    const {ended} = turns[i];
    assert.equal(now.team, turns[i].team);
    return [now.team, 4, 3, turns[i + 3].next - ended, now.acted === null ? null : now.acted - ended];
  });
  assert.equal(expected[2][4], null);
  assert.ok(expected[0][4] > expected[0][3] + think[0], 'the opening countdown is part of the wait for the input');
  assert.deepEqual(lists(sim.waits), expected);
  assert.deepEqual(lists(sim.openings), turns.slice(0, 4).map((now, i) => [i, 4, i, i ? turns[i - 1].next : 0, now.acted]));
  assert.equal(ticks(sim.seconds), t.ticks);
  assert.deepEqual([sim.finished, sim.winner, sim.out, sim.bill], [false, null, [], null]);
  assert.deepEqual(sim.open.map(o => o.team), [0, 1, 2, 3], 'waits in progress are listed, not averaged');

  const all = summary('test', [t.meter.report()]).sim, inputs = expected.map(row => row[4]).filter(v => v !== null);
  assert.deepEqual([all.waits[4].n, all.waits[4].unused, all.waits[4].input.n], [5, 1, 4]);
  assert.equal(ticks(all.waits[4].input.longest), Math.max(...inputs));
  assert.deepEqual(Object.keys(all.waits), ['4']);
});

test('a pause costs time on the wall, never in the sim, and is no input', () => {
  const evening = pause => {
    let now = 0;
    const t = table({}, {now: () => now}), {step} = t;
    t.step = input => { now += 10; step(input); }; // 10 ms on the wall per frame, a tick of the sim is 16.7 ms
    for (let i = 0; i < 5; i++) {
      if (pause && i === 2) {
        t.m.input({pause: true});
        for (let k = 0; k < 100; k++) t.step();
        t.m.input({pause: false}); // Match queues a cancelCharge for the player who has not touched anything yet
      }
      turn(t, {think: 12});
    }
    return t.meter.report();
  };
  const plain = evening(false), paused = evening(true), cents = (a, b) => Math.round((a - b) * 100);
  assert.deepEqual(paused.sim, plain.sim);
  assert.equal(plain.sim.waits.length, 1);
  assert.equal(cents(paused.wall.seconds, plain.wall.seconds), 100);
  assert.equal(cents(paused.wall.waits.longest, plain.wall.waits.longest), 100);
});

test('the first crew out and its time as a spectator never mix with the waits of the others', () => {
  const t = table(), {s} = t, turns = [], knock = i => () => s.damage(s.cats[i], 999);
  for (const after of [null, null, null, null, null, knock(3), knock(0), knock(2)]) turns.push(turn(t, {after}));
  const {sim} = t.meter.report(), falls = t.at('die'), [end] = t.at('over');
  assert.deepEqual([falls.length, end, sim.finished, sim.winner], [3, t.ticks, true, 1]);

  assert.deepEqual(sim.waits.map(w => [w.team, w.alive, w.others]), [[0, 4, 3], [1, 4, 3], [2, 3, 3], [1, 2, 1]]);
  assert.deepEqual(sim.out.map(o => [o.team, o.slot, o.first, o.round, o.turn, o.own, o.turnsLeft]),
    [[3, 3, true, 2, 6, 1, 2], [0, 0, false, 2, 7, 2, 1], [2, 2, false, 3, 8, 2, 0]]);
  assert.deepEqual(sim.out.map(o => ticks(o.at)), falls);
  assert.deepEqual(sim.out.map(o => ticks(o.watched)), falls.map(tick => end - tick));
  assert.deepEqual(sim.out.map(o => ticks(o.waited)), [3, 4, 6].map((own, i) => falls[i] - turns[own].ended));
  assert.deepEqual(sim.open.map(o => o.team), [1], 'only the winner still waits');

  const all = summary('test', [t.meter.report()]).sim;
  assert.deepEqual(Object.entries(all.waits).map(([alive, w]) => [alive, w.n]), [['2', 1], ['3', 1], ['4', 2]]);
  assert.deepEqual([all.firstOut.matches, all.firstOut.slots, all.firstOut.turnsLeft.median, all.watched.n], [1, {3: 1}, 2, 3]);
});

test('two crews that go under in the same tick are both the first', () => {
  const t = table(), {s} = t;
  turn(t, {after: () => { for (const i of [1, 2]) s._drown(s.cats[i], true); }});
  const {sim} = t.meter.report(), {firstOut} = summary('test', [t.meter.report()]).sim;
  assert.equal(s.turn.team, 3);
  assert.deepEqual(sim.out.map(o => [o.team, o.first, o.own, o.watched]), [[1, true, 0, null], [2, true, 0, null]]);
  assert.deepEqual([firstOut.matches, firstOut.slots, firstOut.watched.n], [1, {1: 1, 2: 1}, 0], 'unfinished, no spectator time yet');
});

test('Zeche: a chance needs the debtor and a cat in reach, a transfer is what the rules really did', () => {
  const t = table({tavernBill: true}, {props: [{kind: 'stein', x: 660, y: FLOOR, z: 540, r: 32, h: 75}]}), {s} = t, z = 1000;
  const scene = (spots, more) => () => {
    s.coaster = null;
    spreadOut(s);
    for (const [i, x, depth = z] of spots) put(s.cats[i], x, depth);
    more?.();
  };
  // Round one: seat 0 blows up the mug. The second shell of that turn is no chance.
  turn(t, {place: scene([[0, 540, 540]]), moves: [use('clawShotgun')]});
  assert.equal(s.bill?.owner, s.cats[0].id);
  for (let i = 0; i < 3; i++) turn(t);
  // Round two: paw to seat 2, card to seat 3, then nobody is near and seat 3 pays.
  turn(t, {place: scene([[0, 540], [2, 562]]), moves: [use('pawSwipe')]});
  turn(t);
  turn(t, {place: scene([[2, 540], [3, 690]], () => assert.ok(CT.Coaster.place(s, 570, z))), moves: [use('pawSwipe')]});
  turn(t, {place: scene([])});
  // Round three: the chance is there, but the player naps.
  turn(t, {place: scene([[0, 540], [1, 562]], () => assert.ok(CT.Bill.restore(s,
    {serial: 9, passes: 0, owner: s.cats[0].id, amount: 20, dueRound: s.turn.round, dueTeam: 0})))});

  assert.deepEqual(t.log.filter(([, e]) => e.e === 'bill').map(([, e]) => e.action), ['issue', 'pass', 'pass', 'pay', 'pay']);
  const {chances, ...totals} = t.meter.report().sim.bill;
  assert.deepEqual(totals, {issued: 1, passed: 2, paid: 2, cleared: 0, ways: {paw: 1, card: 1}});
  assert.deepEqual(chances.map(c => [c.round, c.team, c.reach, c.paw, c.card, c.passed]), [
    [2, 0, true, true, false, 'paw'], [2, 2, true, false, true, 'card'],
    [2, 3, false, false, false, null], [3, 0, true, true, false, null]]);
  const {nearest, rival, ...counts} = summary('zeche', [t.meter.report()]).sim.bill.chances;
  assert.deepEqual(rival,{reach:3,paw:2,nearest});
  assert.deepEqual(counts, {turns: 4, reach: 3, paw: 2, card: 1, passed: 2});
  assert.equal(nearest.longest, 780);
});

test('a teammate can take the slip without offering a pass to an opponent',()=>{
  const {m,s}=table({tavernBill:true});
  // On the level floor, put only a teammate within reach while the instrument samples.
  while(s.turn.phase==='start')m.step();
  const cat=s.activeCat(),ally=s.cats.find(c=>c!==cat);
  Object.assign(cat,{x:410,y:FLOOR+9,z:410,grounded:true,state:'idle'});
  Object.assign(ally,{x:432,y:cat.y,z:410,team:cat.team,grounded:true,state:'idle'});
  assert.ok(CT.Bill.restore(s,{serial:3,passes:0,owner:cat.id,amount:20,dueRound:s.turn.round,dueTeam:cat.team}));
  const probe=new Meter();probe.open(s);probe.look();
  assert.equal(probe.debt.nearest,22);
  assert.ok(probe.debt.paw&&probe.debt.reach);
  assert.ok(probe.debt.rivalNear>500);
  assert.ok(!probe.debt.rivalPaw&&!probe.debt.rivalReach);
});

test('the probe changes neither a bot match of the league nor its digest', () => {
  const plain = new Bout(spec('zeche', 0), MODES.zeche.rules), report = play('zeche', 0, 2);
  while (!plain.done && plain.turns <= 2) plain.advance(250, 2);
  assert.equal(report.digest, plain.seal());
  assert.deepEqual([ticks(report.sim.seconds), report.sim.turns, report.faults], [plain.ticks, plain.turns, plain.faults]);
  assert.deepEqual(report.sim.openings.map(o => o.slot), [0, 1]);
  for (const {ready, input} of report.sim.openings) assert.ok(input > ready, 'a bot plans before it moves');
});

test('fixed seeds: Standard and Zeche start alike, Schnelle Runde brings its own limits', () => {
  const start = mode => {
    const {sim} = new Bout(spec(mode, 1), MODES[mode].rules), {hp, turnTime, suddenDeath, seed} = sim.cfg;
    return {rules: [hp, turnTime, suddenDeath, CT.Bill.enabled(sim.cfg, sim.level.id)], seed, first: sim.turn.firstTeam,
      cats: sim.cats.map(c => [c.x, c.y, c.z])};
  };
  const [standard, quick, zeche] = ['standard', 'quick', 'zeche'].map(start);
  assert.deepEqual([standard.rules, quick.rules, zeche.rules], [[100, 45, 12, false], [60, 30, 6, false], [100, 45, 12, true]]);
  assert.deepEqual({...zeche, rules: null}, {...standard, rules: null});
  assert.equal(quick.seed, SEEDS[1]);
  assert.equal(new Set(SEEDS).size, SEEDS.length);
  assert.throws(() => spec('standard', SEEDS.length), RangeError);
});
