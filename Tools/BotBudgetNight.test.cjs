'use strict';
/* What a bot decision costs, counted in work and never in milliseconds. A slice is one next() of the planner, the
 * smallest piece between two looks at the clock. A sample is one read of the terrain density, which every flight,
 * sight line and footing check is made of. Real matches, real planner, fixed seeds.
 * The limits follow from the shape of the search, they are no measurements. The diagnostics print the real numbers.
 *   BOT_BUDGET_TICKS=6500   replays the League match up to its late slow tick, 840 ticks by default */
const test = require('node:test');
const assert = require('node:assert/strict');
const {Match} = require('../runtime/Match.cjs');
const {Bout, fixture} = require('./League.cjs');
const {CT} = globalThis;

// Replays must use the 13-map rotation from the original capture. The live
// League still uses the entire current catalogue, including new maps.
const CAPTURE = ['backyard','kitchen','rooftops','harbor','lounge','market','bath',
  'aquarium','winter','orbit','pirates','tavern','abbey'];
// The same goes for the seven rule sets of that time.
const RULES = ['standard','mayhem','artillery','brawl','builders','quick','cratechaos'];
const SPEC = fixture(18, 42180, CAPTURE, RULES), TICKS = Number(process.env.BOT_BUDGET_TICKS) || 840;
const SLOW = [808, 822, 6430]; // ticks of this match that took more than 16 ms again and again
const LEAGUE_SLICES = 16;      // the clock of the League grants .25 ms per slice, whatever the slice costs
const BUDGET_MS = 4, RATE = 200_000; // budget of core/ai.js, and samples per millisecond of the work clock below
// The longest slice checks a finished hairball for friends: three flights of at most 4 seconds, 27 samples per step.
const SLICE = 250_000;
// One weapon against one target: 16 angles with one full shot and twice six bisections, then 3 finalists on 3 ticks.
const ANGLES = 16 * (1 + 2 * 6), PAIR = ANGLES + 3 * 3, TARGETS = 3;
const EXTRAS = 400; // everything without an arc, the bone and the last comparison add up to 366 at most
const DICE = 70;

const sum = list => list.reduce((a, b) => a + b, 0);

function meter({terrain}) {
  const {density} = terrain, work = {samples: 0};
  terrain.density = function (x, y, z) { work.samples++; return density.call(this, x, y, z); };
  return work;
}
/* The planner itself, only watched. note() receives the samples of every slice. */
const sliced = (planner, work, note) => function* (cat) {
  const search = planner.call(this, cat);
  for (;;) {
    const from = work.samples, {done, value} = search.next();
    note(work.samples - from);
    if (done) return value;
    yield;
  }
};
// The bots ration their planning by the wall clock and roll their aiming error. Both are fixed here.
function fixed(now, work) {
  const dice = Math.random, real = Object.getOwnPropertyDescriptor(globalThis, 'performance');
  Math.random = CT.rng(DICE);
  Object.defineProperty(globalThis, 'performance', {value: {now}, configurable: true, writable: true});
  try { return work(); }
  finally { Math.random = dice; Object.defineProperty(globalThis, 'performance', real); }
}

// ------------------------------------------------------------ the League match with the slow ticks
function replay() {
  const bout = new Bout(SPEC), work = meter(bout.sim), {prototype} = CT.AI, {_planner} = prototype, rows = [];
  prototype._planner = sliced(_planner, work, n => rows.at(-1).slices.push(n));
  try {
    while (!bout.done && bout.ticks < TICKS) {
      const from = work.samples;
      rows.push({tick: bout.ticks + 1, phase: bout.sim.turn.phase, slices: [], samples: 0});
      bout.advance(0); // one tick
      rows.at(-1).samples = work.samples - from;
    }
  } finally { prototype._planner = _planner; }
  return {rows, seal: bout.seal()};
}

test('League 42180, match 18: a tick is always 16 slices at most, with the same work in every replay', t => {
  assert.deepEqual([SPEC.level, SPEC.scheme, SPEC.seed, SPEC.botLevel], ['market', 'cratechaos', 2911478760, 1]);
  const first = replay(), {rows} = first;
  const brief = ({tick, phase, slices, samples}) => ({tick, phase, slices: slices.length, samples, longest: Math.max(0, ...slices)});
  t.diagnostic('heaviest: ' + JSON.stringify([...rows].sort((a, b) => b.samples - a.samples).slice(0, 5).map(brief)));
  t.diagnostic('slow: ' + JSON.stringify(rows.filter(r => SLOW.includes(r.tick)).map(brief)));

  assert.equal(Math.max(...rows.map(r => r.slices.length)), LEAGUE_SLICES, 'slices in one tick');
  for (const {tick, slices} of rows) for (const n of slices) assert.ok(n <= SLICE, `tick ${tick}: ${n} samples in one slice`);
  // A tick that is slow only once did not search any longer than in this second run.
  assert.deepEqual(replay(), first);
});

// ------------------------------------------------------------ the longest search
const FINDS = ['catnipCluster', 'saintBell', 'milkBomb']; // bounce for seconds, and as fresh finds they are tried on every target

/* The same map and starts in round four with up to six real crates. The turn goes to the cat that sees the fewest
 * rivals, and its crew has just found three bombs. */
function siege(botLevel) {
  const bout = new Bout({...SPEC, botLevel}), s = bout.sim;
  for (let i = 0; s.turn.phase !== 'aim'; i++) {
    assert.ok(i < 600, 'the first turn opens');
    bout.advance(0);
  }
  const sees = (a, b) => {
    const x = b.x - a.x, y = b.y - a.y - 4, z = b.z - a.z, d = Math.hypot(x, y, z);
    return CT.shotTrace(s, a, [x / d, y / d, z / d], d).hitCat === b;
  };
  const seen = c => s.cats.filter(e => e.team !== c.team && sees(c, e)).length;
  const cat = s.cats.reduce((a, b) => seen(b) < seen(a) ? b : a), crew = s.teams[cat.team];
  Object.assign(s.turn, {team: cat.team, catId: cat.id, round: 4});
  for (const id of FINDS) crew.ammo[id] = 1;
  crew.freshLoot = [...FINDS];
  const crates = () => s.objs.filter(o => o.kind === 'crate');
  for (let i = 0; i < 24 && crates().length < 6; i++) s._dropCrate();
  assert.equal(s.cats.filter(c => c.alive).length, 16);
  assert.ok(crates().length >= 4, crates().length + ' crates');
  return {s, cat, crates: crates(), rivals: seen(cat)};
}
const state = s => JSON.stringify([s.time, s.turn, s.cats, s.teams, s.objs, s.broken, s.terrain.version]);
const bare = ({sight, ...plan}) => plan; // the second look of a novice depends on the time spent thinking

for (const level of [1, 2, 3]) test(`level ${level}, 16 cats behind cover, crates and three finds: bounded search, same decision on any clock`, t => {
  const {s, cat, crates, rivals} = siege(level), work = meter(s), before = state(s);
  // The search after a walk is the long one. Before it the bot may leave for a crate at once.
  const helper = () => Object.assign(new CT.AI(s, cat.team), {turnCat: cat.id + ':' + s.turn.round, moved: true});

  // Every crate costs one straight look and at most nine headings around an obstacle.
  const scout = helper(), look = scout._safeSteps;
  let looks = 0;
  scout._safeSteps = function (...args) { looks++; return look.apply(this, args); };
  const walk = scout._crateMove(cat, scout._ctx(cat));
  assert.ok(looks <= 10 * crates.length, `${looks} looks for ${crates.length} crates`);
  if (walk) assert.ok(crates.some(o => o.id === walk.crate && !o.dead && !o.trig), 'the walk leads to a crate that exists');

  // 1. The whole search in one go.
  const whole = [], flights = {}, {trace} = s, bot = helper();
  s.trace = function (type, ...args) { flights[type] = (flights[type] || 0) + 1; return trace.call(this, type, ...args); };
  bot._planner = sliced(bot._planner, work, n => whole.push(n));
  const plan = fixed(() => 0, () => {
    const search = bot._planner(cat);
    let r;
    do r = search.next(); while (!r.done);
    return r.value;
  });
  delete s.trace;
  delete flights.catnipBomblet; // eight per finalist, inside its slice
  const arcs = Object.keys(flights);
  for (const w of arcs) // three more rockets for the plain fallback
    assert.ok(flights[w] <= TARGETS * ANGLES + 3, `${flights[w]} search flights with ${w}`);
  assert.ok(whole.length > LEAGUE_SLICES && whole.length <= arcs.length * TARGETS * PAIR + EXTRAS, whole.length + ' slices');
  assert.ok(Math.max(...whole) <= SLICE, Math.max(...whole) + ' samples in one slice');

  // 2. The same search through input(), on a clock that runs with the work like a real one.
  const paced = helper(), ticks = [];
  let own, commit;
  paced._planner = sliced(paced._planner, work, n => ticks.at(-1).push(n));
  paced._commit = function (p, c) {
    delete this._commit; // everything that follows is the original again
    own = p;
    const from = work.samples;
    this._commit(p, c);
    commit = work.samples - from;
  };
  fixed(() => ticks.length * 1000 / 60 + work.samples / RATE, () => {
    while (commit === undefined) { ticks.push([]); paced.input(1 / 60); } // ends by itself after six seconds of thinking
  });
  assert.deepEqual(ticks.flat(), whole, 'the search is finished in time, slice by slice the same');
  assert.deepEqual(bare(own), bare(plan), 'the clock does not change the decision');
  assert.ok(ticks.length > 1, 'the budget was never used up');
  // Nothing starts once four milliseconds are gone, so a tick ends one slice later at most.
  ticks.forEach((list, i) => assert.ok(sum(list.slice(0, -1)) <= BUDGET_MS * RATE, `tick ${i + 1} went on after its budget`));
  assert.ok(commit <= SLICE, commit + ' samples after the search');
  assert.equal(state(s), before, 'planning changes nothing');

  const league = whole.map((_, i) => i % LEAGUE_SLICES ? 0 : sum(whole.slice(i, i + LEAGUE_SLICES)));
  t.diagnostic(JSON.stringify({rivals, crates: crates.length, looks, weapon: plan.weapon, slices: whole.length, flights,
    samples: sum(whole), longest: Math.max(...whole), commit, ticks: ticks.length,
    worstTick: {league: Math.max(...league), budget: Math.max(...ticks.map(sum))}}));
});

// ------------------------------------------------------------ crates worth walking to
const FLOOR = 200, SEA = 100, CANAL = [616, 744, 8, 1592, FLOOR];
const LAND = [[8, 616, 8, 1592, FLOOR], [744, 1592, 8, 1592, FLOOR], [840, 872, 640, 960, 320]]; // two shores and a wall
const CRATES = [['gold', 780, 800], ['weapon', 400, 820], ['epic', 500, 560], ['utility', 380, 700], ['health', 580, 870],
  ['fake', 430, 880]];
const REST = {vx: 0, vy: 0, vz: 0, hp: 100, alive: true, state: 'idle', grounded: true, moved: false, wedged: false,
  wedgeT: 0, digT: 0, ice: 0, dizzy: 0, zoom: false, box: false, charm: false, diving: false, rope: null,
  ropeHooks: 0, yaw: 0, pitch: .35};

/* 16 cats on level ground. The gold lies across the canal, everything else on the shore of the active cat. */
function shore(botLevel, land = LAND) {
  const m = new Match({level: 'backyard', seed: 11, scheme: 'cratechaos', players: 4, catsPerTeam: 4, bots: 4, botLevel,
    startSeat: 0, crateRate: 0}), s = m.sim;
  s.terrain.generate(() => -9);
  for (const [x0, x1, z0, z1, top] of land)
    s.terrain.addBox((x0 + x1) / 2, top / 2, (z0 + z1) / 2, (x1 - x0) / 2, top / 2, (z1 - z0) / 2, 0, 0);
  Object.assign(s.level, {props: [], fixtures: []});
  Object.assign(s, {broken: [], pendingBreaks: [], objs: CRATES.map(([type, x, z]) => ({id: s.nextId++, kind: 'crate', type,
    x, y: FLOOR + 1, z, vx: 0, vy: 0, vz: 0, yaw: 0, spin: 0, landed: true, rest: true, team: -1, round: 1}))});
  Object.assign(s.arena, {effects: [], gates: []});
  s.turn.waterLevel = SEA;
  for (const t of s.cfg.teams) t.persona = 'sniper';
  const cat = s.activeCat(), put = (c, x, z) => Object.assign(c, REST, {x, y: FLOOR + 10, z});
  put(cat, 500, 800);
  s.cats.filter(c => c !== cat && c.team === cat.team).forEach((c, i) => put(c, 120, 700 + 100 * i));
  s.cats.filter(c => c.team !== cat.team).forEach((c, i) => put(c, 960 + 100 * (i % 4), 700 + 100 * Math.floor(i / 4)));
  for (let i = 0; s.turn.phase !== 'aim'; i++) {
    assert.ok(i < 600, 'the first turn opens');
    m.step();
  }
  assert.ok(s.cats.every(c => c.alive && c.grounded), 'all 16 cats stand');
  return {m, s, cat, bot: m.ai.get(cat.team)};
}

test('six crates: every level picks the best one within reach at once, few looks, and really gets there', () => {
  let now = 0;
  const tick = m => { now += 17; return m.step(); };
  const box = (s, type) => s.objs.find(o => o.type === type);
  for (const level of [1, 2, 3]) fixed(() => now, () => {
    const {m, s, cat, bot} = shore(level), {id} = box(s, 'epic'), look = bot._safeSteps;
    let looks = 0;
    bot._safeSteps = function (...args) { looks++; return look.apply(this, args); };
    tick(m);
    assert.deepEqual([bot.stage, bot.move?.crate], ['move', id], `level ${level}: first the epic crate`);
    assert.ok(looks > 0 && looks <= 10 * CRATES.length, `level ${level}: ${looks} looks`);
    const limit = Math.ceil(bot.move.max * 60);
    let find;
    for (let i = 0; i < limit && !find; i++) find = tick(m).find(e => e.e === 'pickup');
    assert.deepEqual([find?.catId, find?.kind], [cat.id, 'epic'], `level ${level}: the cat gets there`);
    assert.ok(box(s, 'gold') && !box(s, 'epic') && cat.alive, `level ${level}: the gold stays across the water`);
  });
  // The control: with the canal filled in, the same bot goes for the gold.
  fixed(() => now, () => {
    const {m, s, bot} = shore(3, [...LAND, CANAL]);
    tick(m);
    assert.equal(bot.move?.crate, box(s, 'gold').id);
  });
});
