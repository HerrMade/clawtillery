'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {Match} = require('../runtime/Match.cjs');

const SEATS = 4, FLOOR = 200, FLOOD = 300;
const BASE = {level: 'backyard', seed: 11, scheme: 'standard', players: SEATS, catsPerTeam: 4, bots: 0, hp: 100,
  turnTime: 1, retreat: 1, crateRate: 0, suddenDeath: 999, tideRule: 'draw', safeStart: false, funLoot: false};

const named = (events, name) => events.filter(e => e.e === name);
const crew = (s, team) => s.cats.filter(c => c.team === team);
const alive = s => s.cats.filter(c => c.alive);

function create(options) {
  const m = new Match({...BASE, ...options}), s = m.sim;
  assert.equal(s.cats.length, 16);
  s.terrain.generate((x, y) => FLOOR - y);
  Object.assign(s.level, {props: [], fixtures: []});
  Object.assign(s, {objs: [], broken: [], pendingBreaks: []});
  Object.assign(s.arena, {effects: [], gates: []});
  s.cats.forEach((c, i) => {
    const x = 410 + i % 4 * 260, z = 410 + Math.floor(i / 4) * 260;
    Object.assign(c, {x, y: FLOOR + 12, z, vx: 0, vy: 0, vz: 0, hp: 100, alive: true, state: 'air', grounded: false,
      yaw: Math.atan2(800 - z, 800 - x), pitch: .35, wedgeT: 0, digT: 0, ice: 0, dizzy: 0, moved: false,
      box: false, charm: false, diving: false, rope: null, ropeHooks: 0});
  });
  s.takeEvents();
  return m;
}

function upcoming(s, {team, round}, first) {
  const place = (round - 1) * SEATS + (team - first + SEATS) % SEATS;
  for (let p = place + 1; p <= place + SEATS; p++) {
    const seat = (first + p) % SEATS;
    if (crew(s, seat).some(c => c.alive)) return {team: seat, round: Math.floor(p / SEATS) + 1};
  }
  return null;
}

function advance(s) {
  s.turn.phase = 'settle';
  s._nextTurn();
  return s.takeEvents();
}

let table = null;
function deal(first) {
  if (!table) {
    const s = create({scheme: 'builders'}).sim;
    table = {s, cats: s.cats.map(c => ({...c}))};
  }
  const {s, cats} = table;
  s.cats.forEach((c, i) => {
    for (const k of Object.keys(c)) if (!(k in cats[i])) delete c[k];
    Object.assign(c, cats[i]);
  });
  s.teams.forEach(t => Object.assign(t, {alive: true, next: 0, lastWeapon: 'yarnRocket'}));
  Object.assign(s.cfg, {suddenDeath: 999, tideRule: 'draw'});
  Object.assign(s.arena, {effects: []});
  Object.assign(s.turn, {team: -1, round: 0, winner: null, waterLevel: s.level.waterLevel,
    tideResume: undefined, tideVerdict: undefined, tideScore: undefined});
  s.rng = () => (first + .5) / SEATS;
  advance(s);
  return s;
}

function until(m, done, limit = 3600) {
  const events = [];
  for (let i = 0; i < limit; i++) {
    if (done()) return events;
    events.push(...m.step());
  }
  assert.fail(`phase ${m.sim.turn.phase} is stuck after ${limit} ticks`);
}

function follow(m, count, limit = 3600, watch = () => {}) {
  const s = m.sim, first = s.turn.firstTeam, seen = [];
  let last = {team: s.turn.team, round: s.turn.round}, ticks = 0;
  while (seen.length < count) {
    assert.ok(ticks++ < limit, `turn ${seen.length + 1} of ${count} never came, phase ${s.turn.phase}`);
    for (const e of m.step()) {
      watch(e);
      if (e.e !== 'turn') continue;
      const cat = s.catById(e.catId);
      assert.deepEqual({team: e.team, round: e.round}, upcoming(s, last, first), `turn ${seen.length + 1}`);
      assert.ok(cat.alive && cat.team === e.team, 'a living cat of the right team is up');
      assert.equal(s.turn.catId, e.catId);
      last = {team: e.team, round: e.round};
      seen.push({...last, cat: e.catId});
      ticks = 0;
    }
  }
  return seen;
}

function sink(s, cats) {
  const level = s.turn.waterLevel;
  s.turn.waterLevel = FLOOD;
  for (const c of cats) s._drown(c, true);
  s.turn.waterLevel = level;
  assert.ok(cats.every(c => !c.alive), 'nobody is rescued without dry land');
}

function conclude(m, winner, limit = 7200) {
  const s = m.sim, events = until(m, () => s.turn.phase === 'over', limit);
  const mark = () => [s.turn.phase, s.turn.winner, s.turn.team, s.turn.round];
  assert.deepEqual(named(events, 'over').map(e => e.winner), [winner], 'exactly one verdict');
  assert.equal(s.turn.winner, winner);
  const before = mark(), late = [];
  for (let i = 0; i < 90; i++) late.push(...m.step());
  assert.deepEqual(late.filter(e => e.e === 'over' || e.e === 'turn'), [], 'the match stays over');
  assert.deepEqual(mark(), before);
  return events;
}

test('every opening seat gives full rounds in seat and cat order', () => {
  for (let first = 0; first < SEATS; first++) {
    const s = deal(first), T = s.turn;
    for (let n = 0; n < 20; n++) {
      const team = (first + n) % SEATS, round = Math.floor(n / SEATS) + 1;
      assert.deepEqual([T.team, T.round, T.catId], [team, round, s.teams[team].catIds[(round - 1) % 4]],
        `opening seat ${first}, turn ${n}`);
      assert.deepEqual([T.phase, T.timer, T.power, T.charging, T.target, T.shots],
        ['start', s.cfg.turnTime, 0, false, null, 0]);
      advance(s);
    }
  }
});

test('losing one or two teams at any point of a round skips nobody and keeps the round boundary', () => {
  const lose = (s, teams) => {
    for (const c of s.cats) if (teams.includes(c.team)) Object.assign(c, {alive: false, hp: 0});
  };
  const s = deal(1), seen = [];
  advance(s);
  lose(s, [1]);
  for (let i = 0; i < 6; i++) { advance(s); seen.push([s.turn.team, s.turn.round]); }
  assert.deepEqual(seen, [[3, 1], [0, 1], [2, 2], [3, 2], [0, 2], [2, 3]]);

  for (let first = 0; first < SEATS; first++) for (let moment = 0; moment < SEATS; moment++)
    for (let mask = 1; mask < 15; mask++) {
      const lost = [0, 1, 2, 3].filter(i => mask >> i & 1);
      if (lost.length > 2) continue;
      deal(first);
      for (let i = 0; i < moment; i++) advance(s);
      lose(s, lost);
      for (let n = 0; n < 7; n++) {
        const want = upcoming(s, s.turn, first);
        advance(s);
        assert.deepEqual({team: s.turn.team, round: s.turn.round}, want,
          `opening seat ${first}, teams ${lost} lost after ${moment} changes, step ${n}`);
        assert.ok(s.catById(s.turn.catId).alive);
      }
    }
});

test('dead cats leave the queue of their team without costing anyone a turn', () => {
  const s = deal(2), queues = s.teams.map(t => [...t.catIds]), lone = [];
  const losses = {3: [[2, 1]], 5: [[3, 0]], 6: [[0, 1], [0, 2], [0, 3]], 9: [[1, 2], [1, 3]]};
  const take = team => {
    const q = queues[team];
    while (!s.catById(q[0]).alive) q.shift();
    q.push(q.shift());
    return q.at(-1);
  };
  for (let n = 0; n < 24; n++) {
    if (n) {
      for (const [team, i] of losses[n] || []) Object.assign(s.catById(s.teams[team].catIds[i]), {alive: false, hp: 0});
      advance(s);
    }
    const team = (2 + n) % SEATS;
    assert.deepEqual([s.turn.team, s.turn.round, s.turn.catId], [team, Math.floor(n / SEATS) + 1, take(team)], `turn ${n}`);
    if (team === 0) lone.push(s.turn.catId);
  }
  assert.deepEqual(lone, Array(6).fill(s.teams[0].catIds[0]), 'a lone cat plays every round');
});

test('builders never open a turn with a locked, empty or skipped weapon', () => {
  const s = deal(0), T = s.turn;
  s.teams[1].lastWeapon = 'milkBomb';
  s.teams[2].lastWeapon = 'skip';
  s.teams[3].lastWeapon = 'thunder';
  s.teams[3].ammo.thunder = 0;
  for (let n = 1; n < 40; n++) {
    advance(s);
    const label = `round ${T.round}, team ${T.team}, ${T.weapon}`;
    assert.ok(s._canUse(T.team, T.weapon), label);
    if (T.team === 1) assert.equal(T.weapon === 'milkBomb', s._canUse(1, 'milkBomb'), label);
    if (T.team === 2) assert.notEqual(T.weapon, 'skip', label);
    if (T.team === 3) assert.notEqual(T.weapon, 'thunder', label);
  }
});

test('a tide that takes the opening team hands the round to the next living seat', () => {
  const s = deal(2), T = s.turn;
  const tide = dry => {
    for (const c of s.cats) if (c.alive) c.y = dry.includes(c) ? 5000 : FLOOR + 12;
    return advance(s);
  };
  const now = () => [T.phase, T.team, T.round, T.catId];
  for (let i = 0; i < 3; i++) advance(s);
  assert.deepEqual([T.team, T.round], [1, 1]);
  s.cfg.suddenDeath = 1;
  T.waterLevel = FLOOD;

  let events = tide([...crew(s, 0), ...crew(s, 1)]);
  assert.equal(named(events, 'waterRise').length, 1);
  assert.equal(named(events, 'turn').length, 1);
  assert.equal(alive(s).length, 8);
  assert.deepEqual(now(), ['start', 0, 2, s.teams[0].catIds[1]]);
  const level = T.waterLevel;
  advance(s);
  assert.deepEqual(now(), ['start', 1, 2, s.teams[1].catIds[1]]);
  assert.equal(T.waterLevel, level, 'the tide rises once per round');

  tide([s.catById(s.teams[0].catIds[0]), ...crew(s, 1)]);
  assert.deepEqual(now(), ['start', 0, 3, s.teams[0].catIds[0]]);
  advance(s);
  assert.deepEqual(now(), ['start', 1, 3, s.teams[1].catIds[2]]);

  events = tide(crew(s, 1));
  assert.deepEqual([T.phase, T.winner, T.round], ['over', 1, 4]);
  assert.deepEqual(named(events, 'turn'), []);
  assert.deepEqual(named(events, 'over').map(e => e.winner), [1]);
});

test('the points rule settles a total flood by cats, then health, and never by seat', () => {
  const brink = prepare => {
    const s = deal(0);
    for (let i = 0; i < 3; i++) advance(s);
    Object.assign(s.cfg, {suddenDeath: 1, tideRule: 'points'});
    s.turn.waterLevel = FLOOD;
    prepare(s);
    const count = alive(s).length, events = advance(s), verdicts = named(events, 'over');
    assert.deepEqual([s.turn.phase, s.turn.round, verdicts.length], ['over', 2, 1]);
    assert.deepEqual(named(events, 'turn'), []);
    const {winner, tideVerdict, tideScore} = verdicts[0];
    return [winner, tideVerdict, tideScore, count - alive(s).length];
  };
  assert.deepEqual(brink(s => {
    for (const c of s.cats) c.hp = 50;
    crew(s, 2)[3].hp = 51;
  }), [2, 'LP', [201, 200], 0]);
  assert.deepEqual(brink(s => {
    for (const team of [0, 1, 2]) Object.assign(crew(s, team)[0], {alive: false, hp: 0});
    for (const c of crew(s, 3)) c.hp = 1;
  }), [3, 'Katzen', [4, 3], 0]);
  assert.deepEqual(brink(() => {}), [-1, undefined, undefined, 16]);
});

test('the duel rule grants one reprieve and cannot stall the match', () => {
  const s = deal(1), T = s.turn;
  for (let i = 0; i < 3; i++) advance(s);
  Object.assign(s.cfg, {suddenDeath: 1, tideRule: 'duel'});
  T.waterLevel = FLOOD;
  advance(s);
  const resume = T.tideResume;
  assert.deepEqual([T.phase, T.team, T.round, resume], ['start', 1, 2, 4]);
  assert.ok(s.cats.every(c => c.alive && c.hp === 1));
  let events = [];
  for (let n = 0; T.phase !== 'over'; n++) {
    assert.ok(n < 16, 'the second flood ends the match');
    events = advance(s);
    if (T.round < resume) {
      assert.equal(T.waterLevel, FLOOD, 'the tide pauses');
      assert.equal(alive(s).length, 16);
    }
  }
  assert.ok(T.round >= resume && T.round <= resume + 1, 'round ' + T.round);
  assert.equal(T.winner, -1);
  assert.equal(alive(s).length, 0);
  assert.equal(named(events, 'over').length, 1);
});

test('four idle teams still reach a fair draw through the tide', () => {
  const m = create({suddenDeath: 1}), s = m.sim, turns = [0, 0, 0, 0];
  s.turn.waterLevel = FLOOR - 10;
  turns[s.turn.team]++;
  const events = conclude(m, -1, 12000);
  for (const e of named(events, 'turn')) turns[e.team]++;
  assert.ok(named(events, 'waterRise').length > 0);
  assert.equal(alive(s).length, 0);
  assert.ok(Math.min(...turns) > 0 && Math.max(...turns) - Math.min(...turns) <= 1, 'turns per team: ' + turns);
});

test('builders: a timeout with held keys leaks nothing, and a full wipe is one draw', () => {
  const m = create({scheme: 'builders'}), s = m.sim, first = s.turn.firstTeam;
  until(m, () => s.turn.phase === 'aim');
  m.input({key: 'W', down: true});
  m.input({key: 'MOUSE1', down: true});
  follow(m, 1);
  assert.deepEqual([s.turn.charging, s.turn.power, s.turn.shots, s.turn.target], [false, 0, 0, null]);
  assert.deepEqual([m.keys.size, m.queue.length, m.firing], [0, 0, false]);
  assert.deepEqual([m.ui.aimMode, m.ui.targetMode, m.ui.menu], [false, false, false]);

  until(m, () => s.turn.phase === 'aim');
  const cat = s.activeCat(), {x, z} = cat;
  for (let i = 0; i < 20; i++) m.step();
  assert.ok(Math.hypot(cat.x - x, cat.z - z) < 2, 'the next cat ignores the old key');
  assert.deepEqual([s.turn.phase, s.turn.charging, s.turn.shots], ['aim', false, 0]);

  const last = follow(m, 3).at(-1);
  assert.deepEqual([last.team, last.round, last.cat], [first, 2, s.teams[first].catIds[1]]);
  until(m, () => s.turn.phase === 'aim');
  sink(s, alive(s));
  assert.deepEqual(named(conclude(m, -1), 'turn'), [], 'no turn for a dead team');
});

test('a team that dies in its own turn passes on, and a waiting team can win', () => {
  const m = create(), s = m.sim, first = s.turn.firstTeam, seat = k => (first + k) % SEATS;
  until(m, () => s.turn.phase === 'aim');
  assert.equal(s.activeCat().team, first);
  sink(s, crew(s, first));
  const seen = follow(m, 4);
  assert.deepEqual(seen.map(t => [t.team, t.round]), [[seat(1), 1], [seat(2), 1], [seat(3), 1], [seat(1), 2]]);
  assert.equal(seen[3].cat, s.teams[seat(1)].catIds[1]);

  until(m, () => s.turn.phase === 'aim');
  const heir = crew(s, seat(3))[2];
  sink(s, alive(s).filter(c => c !== heir));
  assert.deepEqual(named(conclude(m, seat(3)), 'turn'), []);
  assert.deepEqual(alive(s), [heir]);
});

test('four builder bots keep the seat order into the second round without stalling', () => {
  const m = new Match({level: 'backyard', seed: 11, scheme: 'builders', players: SEATS, catsPerTeam: 4,
    bots: SEATS, botLevel: 1, turnTime: 15, retreat: 1, suddenDeath: 999, safeStart: false, funLoot: false});
  let shots = 0;
  m.sim.takeEvents();
  const seen = follow(m, 5, 5400, e => { if (e.e === 'fire') shots++; });
  assert.ok(seen.at(-1).round >= 2);
  assert.equal(m.ai.size, SEATS, 'every seat was played by its bot');
  assert.ok(shots > 0, 'the bots act');
});
