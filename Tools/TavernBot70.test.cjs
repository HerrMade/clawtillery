'use strict';
/* Bots and "Die Zeche": a debtor weighs handing the bill over against a good shot of its own. Real planner, real
 * sim and fixed dice. Needs the core written by Sync-Core.cjs, the core before this change fails here.
 *   TAVERN_BOT_TURNS=200   longer survey, 24 turns by default
 *   TAVERN_BOT_MATCHES=8   full matches of TurnWait70, first with the bot before the trial walks, then with this one */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {performance: stopwatch} = require('node:perf_hooks');
const {Match} = require('../runtime/Match.cjs');
const {Bout} = require('./League.cjs');
const {CT} = globalThis;
assert.ok(CT.AI.prototype._tabWalk, 'runtime/core/ai.js kennt die Probeläufe noch nicht, zuerst Tools/Sync-Core.cjs ausführen');

const FLOOR = 200, SEED = 70, TURNS = Number(process.env.TAVERN_BOT_TURNS) || 24;
const MATCHES = Math.min(8, Number(process.env.TAVERN_BOT_MATCHES) || 0);
const LAND = {open: (x, y) => FLOOR - y, cliff: (x, y) => Math.min(FLOOR - y, 640 - x), // water beyond 640
  canal: (x, y) => Math.min(FLOOR - y, Math.abs(x - 620) - 30), // water from 590 to 650
  pit: (x, y, z) => Math.min(FLOOR - y, Math.hypot(x - 620, z - 800) - 26), // a round hole down to the water
  ramp: (x, y) => FLOOR - .6 * Math.max(0, x - 560) - y}; // downhill, about as steep as from a stool to the jetty
const FREE = ['yarnRocket', 'hairball', 'clawShotgun', 'pawSwipe', 'skip']; // unlimited in the standard kit
const REST = {vx: 0, vy: 0, vz: 0, hp: 100, alive: true, state: 'idle', grounded: true, moved: false, wedged: false,
  wedgeT: 0, digT: 0, ice: 0, dizzy: 0, zoom: false, box: false, charm: false, diving: false, rope: null,
  ropeHooks: 0, yaw: 0, pitch: .35};
const NEAR = [518, 800], FAR = [1400, 800], CARD = [570, 800]; // the bot stands at 540, 800

/* The active bot against rivals at [x, z, hp] on a level floor, no wind. debt: due now, later, of a rival, or none. */
function scene({at = [540, 800], hp = 100, foes, mate, card, crate, props = [], land = 'open', level = 2, debt = 'due', rule = true}) {
  const m = new Match({botDice:()=>Math.random(),level: 'tavern', seed: 476, scheme: 'standard', players: 2, bots: 2, botLevel: level, startSeat: 0,
    catsPerTeam: Math.max(foes.length, mate ? 2 : 1), crateRate: 0, suddenDeath: 999, tavernBill: rule}), s = m.sim;
  s.terrain.generate(LAND[land]);
  Object.assign(s.level, {props, fixtures: []});
  Object.assign(s, {objs: [], broken: [], pendingBreaks: [], coaster: null});
  Object.assign(s.arena, {effects: [], gates: []});
  s.turn.waterLevel = 100;
  // The due bill in this fixture is a mid-round setup. Both teams have acted.
  for(const team of s.teams)team.played=true;
  for (const t of s.cfg.teams) t.persona = 'sniper';
  const cat = s.activeCat(), own = s.cats.filter(c => c !== cat && c.team === cat.team);
  const rivals = s.cats.filter(c => c.team !== cat.team);
  const put = (c, spot) => Object.assign(c, REST, spot
    ? {x: spot[0], y: FLOOR + 10, z: spot[1], hp: spot[2] ?? 100} : {alive: false, hp: 0, state: 'dead'});
  put(cat, [...at, hp]);
  own.forEach((c, i) => put(c, i ? null : mate));
  rivals.forEach((c, i) => put(c, foes[i]));
  for (const t of s.teams) for (const id of CT.WEAPON_ORDER) t.ammo[id] = FREE.includes(id) ? -1 : 0;
  for (let i = 0; s.turn.phase !== 'aim'; i++) {
    assert.ok(i < 600, 'the first turn opens');
    m.step();
  }
  assert.ok(s.cats.every(c => c.grounded || !c.alive), 'all cats stand');
  Object.assign(s.turn, {round: 4, wind: [0, 0]});
  if (card) assert.ok(CT.Coaster.place(s, ...card), 'the card lies flat');
  // Equipment only, so the find neither heals the debtor nor arms it.
  if (crate) s.objs.push({id: s.nextId++, kind: 'crate', type: 'utility', x: crate[0], y: FLOOR + 1, z: crate[1],
    vx: 0, vy: 0, vz: 0, yaw: 0, spin: 0, landed: true, rest: true, team: -1, round: 4});
  const owner = debt === 'rival' ? rivals[0] : cat;
  if (debt) CT.Bill.restore(s, {serial: 1, passes: 0, owner: owner.id, amount: 20,
    dueRound: debt === 'later' ? 5 : 4, dueTeam: owner.team});
  assert.equal(!!s.bill, !!debt && rule);
  return {m, s, cat, rivals, mate: own[0], bot: m.ai.get(cat.team)};
}

// The bots ration their planning by the wall clock and roll their aiming error. Both are fixed here. Far before zero
// every plan is finished within its tick, and the clock of the League in the last tests still starts a fresh budget.
let clock = -1e9;
function fixed(work) {
  const dice = Math.random, real = Object.getOwnPropertyDescriptor(globalThis, 'performance');
  Math.random = CT.rng(SEED);
  Object.defineProperty(globalThis, 'performance', {value: {now: () => clock}, configurable: true, writable: true});
  try { return work(); }
  finally { Math.random = dice; Object.defineProperty(globalThis, 'performance', real); }
}
const state = s => JSON.stringify([s.time, s.turn, s.cats, s.teams, s.objs, s.broken, s.coaster, s.bill, s.terrain.version]);
/* One complete search: the plan, its slices of work and its dice. It must not touch the match. */
function think({s, cat, bot}) {
  const before = state(s);
  let slices = 1, draws = 0;
  const plan = fixed(() => {
    const roll = Math.random, gen = bot._planner(cat);
    Math.random = () => { draws++; return roll(); };
    let r;
    while (!(r = gen.next()).done) slices++;
    return r.value;
  });
  assert.equal(state(s), before, 'planning changes nothing');
  return {plan, slices, draws};
}
const decide = st => think(st).plan;
const passes = plan => !!(plan.pass || plan.move?.tab);
/* The bot plays its turn to the end by itself. spots: where it stood when it fired. */
function play({m, s, cat}, spots = []) {
  const seen = {weapons: [], bills: []};
  fixed(() => {
    for (let i = 0; i < 3600; i++) {
      clock += 17;
      const batch = m.step();
      for (const e of batch) {
        if (e.e === 'fire') { seen.weapons.push(e.weapon); spots.push([cat.x, cat.z]); }
        if (e.e === 'bill') seen.bills.push([e.action, e.owner]);
      }
      if (batch.some(e => e.e === 'turn' || e.e === 'over')) return;
    }
    assert.fail('the turn never ends, phase ' + s.turn.phase);
  });
  return seen;
}

// ------------------------------------------------------------ hand over or shoot
test('the debtor pats the rival beside it instead of trying a long shot', () => {
  const st = scene({foes: [NEAR, FAR]}), plan = decide(st), [near] = st.rivals;
  assert.deepEqual([plan.weapon, plan.tid, plan.pass], ['pawSwipe', near.id, 1]);
  assert.deepEqual(play(st), {weapons: ['pawSwipe'], bills: [['pass', near.id]]});
  assert.deepEqual([st.cat.hp, near.hp], [100, 99], 'nobody has paid yet');
  assert.notEqual(decide(scene({foes: [NEAR, FAR], debt: null})).weapon, 'pawSwipe', 'without a bill the pat is worth nothing');
});

test('a likely double knockout beats the same hand-over, and the bot pays', () => {
  const st = scene({foes: [NEAR, [700, 720, 30], [716, 732, 30]], level: 3}), {bot} = st, weigh = bot._weigh;
  let offer;
  bot._weigh = function* (ctx, options, best) { offer = options.get('pawSwipe'); return yield* weigh.call(this, ctx, options, best); };
  const plan = decide(st);
  delete bot._weigh;
  assert.equal(offer.pass, 1, 'the hand-over was on the table');
  assert.ok(!passes(plan) && plan.weapon !== 'pawSwipe', plan.weapon);
  const {weapons, bills} = play(st);
  assert.ok(weapons.length && !weapons.includes('pawSwipe'), weapons.join());
  assert.deepEqual(bills, [['pay', st.cat.id]]);
  assert.equal(st.cat.hp, 80);
});

test('same seats, same card: a healthy cat shoots, one that could not pay flicks', () => {
  const place = {foes: [[690, 800]], card: CARD};
  assert.ok(!passes(decide(scene(place))), 'two shells are worth more than 20 LP');
  const st = scene({...place, hp: 15}), [rival] = st.rivals, plan = decide(st);
  assert.deepEqual([plan.weapon, plan.tid, plan.pass, plan.move], ['pawSwipe', rival.id, 1, undefined]);
  assert.deepEqual(play(st), {weapons: ['pawSwipe'], bills: [['pass', rival.id]]});
  assert.equal(st.cat.hp, 15);
});

// ------------------------------------------------------------ reach, chance, team, falls, condition
test('the chance of the card is what six real flicks of a novice achieve', t => {
  const NOVICE = .106, barrel = {kind: 'barrel', x: 770, y: FLOOR, z: 860, r: 25, h: 48};
  const place = {foes: [[830, 800]], card: CARD, props: [barrel], level: 1};
  const {s, cat, bot, rivals: [rival]} = scene(place), offers = [];
  for (const _ of bot._cardPlan({...bot._ctx(cat), bill: bot._tab(cat)}, NOVICE, rival, p => offers.push(p)));
  const real = [-5, -3, -1, 1, 3, 5].filter(v => {
    const st = scene(place);
    st.cat.yaw = offers[0].yaw + v / 6 * NOVICE;
    st.s.turn.weapon = 'pawSwipe';
    st.s._fire(st.cat, 1);
    for (let i = 0; i < 300 && CT.Coaster.moving(st.s); i++) st.s.step(1 / 60, {});
    return st.s.bill.owner === st.rivals[0].id;
  }).length / 6;
  t.diagnostic('chance beside the barrel ' + real.toFixed(2));
  assert.ok(real > 0 && real < 1, 'the barrel stops some of them');
  assert.equal(offers[0].pass, real);
  assert.equal(s.bill.owner, cat.id, 'the forecast itself moves nothing');
});

test('a short dry walk leads to the hand-over, a canal or a better shot does not', () => {
  const st = scene({foes: [[700, 800]], hp: 15}), [rival] = st.rivals, {move} = decide(st);
  assert.ok(move?.tab, 'the bot sets off');
  assert.ok(Math.hypot(rival.x - move.x, rival.z - move.z) + move.stop < 30, 'the walk ends within reach of the paw');
  assert.deepEqual(play(st), {weapons: ['pawSwipe'], bills: [['pass', rival.id]]});
  assert.equal(st.cat.hp, 15);
  assert.ok(!passes(decide(scene({foes: [[700, 800]], hp: 15, land: 'canal'}))), 'no walk through the water');
  assert.ok(!passes(decide(scene({foes: [[700, 800]]}))), 'a healthy cat keeps its shot');
});

test('friends are spared, hidden rivals stay unknown and a knockout hands nothing over', () => {
  assert.ok(!passes(decide(scene({foes: [FAR], mate: NEAR, hp: 15}))), 'no bill for the own crew');
  // The card would brush the friend first. Walking past it reaches only the rival.
  const beside = scene({foes: [[690, 800]], mate: [630, 825], card: CARD, hp: 15});
  assert.ok(decide(beside).move?.tab);
  assert.deepEqual(play(beside).bills, [['pass', beside.rivals[0].id]]);
  assert.equal(beside.mate.hp, 100);
  const barrel = {kind: 'barrel', x: 630, y: FLOOR, z: 800, r: 25, h: 48};
  assert.ok(!passes(decide(scene({foes: [[690, 800]], card: CARD, props: [barrel], hp: 15}))), 'behind cover');

  const offer = box => {
    const {cat, bot, rivals: [rival]} = scene({foes: [[518, 800, 1]]}), list = [];
    rival.box = box;
    for (const _ of bot._pawPlan({...bot._ctx(cat), bill: bot._tab(cat)}, .045, p => list.push(p)));
    return list[0].pass;
  };
  assert.deepEqual([offer(false), offer(true)], [undefined, 1], 'the cardboard fort takes the hit, its owner the bill');
});

test('at the edge the pat sends rival and bill into the water', () => {
  const st = scene({at: [610, 800], foes: [[632, 800]], land: 'cliff'}), [rival] = st.rivals;
  assert.deepEqual(play(st), {weapons: ['pawSwipe'], bills: [['pass', rival.id], ['clear', rival.id]]});
  assert.deepEqual([rival.state, st.cat.hp], ['drown', 100]);
});

// ------------------------------------------------------------ the old path
const RULE = 'ctx.bill=this._tab(cat);', WALKS = 'this.tabTurn=this.turnCat;'; // first entry of the rule, of the trial walks
/* An earlier bot: the current core with every patch entry from this mark to the end of the file taken back. Putting
 * them on again has to give the same core, so none of them is missing and none has slipped. */
function former(mark) {
  const patch = JSON.parse(fs.readFileSync(path.join(__dirname, 'ai.balance.json'), 'utf8'));
  const first = patch.findIndex(p => p.replace.includes(mark));
  assert.ok(first >= 0, 'no patch entry with ' + mark);
  const core = fs.readFileSync(path.join(__dirname, '..', 'runtime', 'core', 'ai.js'), 'utf8').replace(/\r\n/g, '\n');
  let text = core;
  for (const {find, replace} of patch.slice(first).reverse()) {
    assert.equal(text.split(replace).length, 2, 'core and patch belong together: ' + find.trim().slice(0, 60));
    text = text.replace(replace, () => find);
  }
  assert.equal(patch.slice(first).reduce((t, {find, replace}) => t.replace(find, () => replace), text), core);
  // Compare only the bill logic. Apply the same weapon timing and rolling
  // physics on both sides of the comparison, also for the historic bot.
  const pace = patch.findIndex(p => p.replace.includes('Ease onto the last few degrees'));
  assert.ok(pace>first);
  for(const item of patch.slice(pace)){
    // Trim unchanged context, since historical versions have a different
    // planner either side of the same aiming code.
    const a=item.find.split('\n'),b=item.replace.split('\n');
    while(a.length>1&&a.at(-1)===b.at(-1)){a.pop();b.pop();}
    while(a.length>1&&a[0]===b[0]){a.shift();b.shift();}
    const find=a.join('\n'),replace=b.join('\n');
    assert.equal(text.split(find).length,2,'shared AI update missing: '+find.slice(0,55));
    text=text.replace(find,()=>replace);
  }
  const {AI, AIPlanner} = CT;
  try {
    vm.runInThisContext(text, {filename: 'ai.former.js'});
    assert.ok(CT.AI !== AI && !CT.AI.prototype._tabWalk);
    return CT.AI;
  } finally { Object.assign(CT, {AI, AIPlanner}); }
}
const Prior = former(WALKS); // hands bills over already, but walks on trust
/* Bots created in here use this version. */
function as(AI, work) {
  const now = CT.AI;
  CT.AI = AI;
  try { return work(); }
  finally { CT.AI = now; }
}

test('without a bill that is due now the bots plan and play exactly as before', () => {
  const Before = former(RULE), Now = CT.AI;
  assert.ok(!Before.prototype._tab && Prior.prototype._tab);
  const compare = options => {
    const {s, cat} = scene({foes: [NEAR, FAR], card: CARD, ...options});
    return [Now, Before].map(AI => think({s, cat, bot: new AI(s, cat.team)}));
  };
  for (const options of [{rule: false, debt: null}, {debt: null}, {debt: 'rival'}, {debt: 'later'}]) {
    const [now, before] = compare(options);
    assert.deepEqual(now, before, JSON.stringify(options));
  }
  const [now, before] = compare({});
  assert.ok(passes(now.plan) && !passes(before.plan), 'the comparison notices a due bill');

  // Four real turns of four crews. A mug broken here could only be charged in the second round.
  const evening = AI => fixed(() => {
    CT.AI = AI;
    try {
      const m = new Match({botDice:()=>Math.random(),level: 'tavern', seed: 476, scheme: 'standard', players: 4, bots: 4, startSeat: 0, tavernBill: true});
      for (let turns = 0, i = 0; turns < 5; i++) {
        assert.ok(i < 20000, 'the evening is stuck');
        clock += 17;
        turns += m.step().filter(e => e.e === 'turn').length;
      }
      return state(m.sim);
    } finally { CT.AI = Now; }
  });
  assert.equal(evening(Now), evening(Before));
});

// ------------------------------------------------------------ from the choice to the real hand-over
/* The same scene for the bot before the trial walks and for this one, each plays its turn to the end. stops: where the
 * trial walks of this bot ended, spots: where it really stood when it fired. */
function both(options) {
  const [prior, now] = [Prior, CT.AI].map(AI => as(AI, () => {
    const st = scene(options), {bot} = st, walk = bot._tabWalk, stops = [], spots = [];
    assert.ok(bot instanceof AI);
    if (walk) bot._tabWalk = function* (...args) {
      const end = yield* walk.apply(this, args);
      if (end) stops.push([end.cat.x, end.cat.z]);
      return end;
    };
    return {...st, ...play(st, spots), stops, spots};
  }));
  return {prior, now};
}

for (const [name, options] of Object.entries({
  'a single step out of reach': {foes: [[573, 800]]},
  'further than 240 units, on a clear jetty': {foes: [[920, 800]]},
  'around a hole in the straight line': {foes: [[700, 800]], land: 'pit'},
  'down a slope, where stopping early leaves the paw too high': {foes: [[640, 800]], land: 'ramp'},
  'after a run for a crate that brought the rival within reach': {foes: [[970, 800]], crate: [640, 800]},
})) test('the walk ends in a real hand-over: ' + name, () => {
  const {prior, now} = both({...options, hp: 15}), [rival] = now.rivals;
  assert.ok(prior.bills.length > 0 && prior.bills.every(([action, owner]) => action !== 'pass' && owner === prior.cat.id),
    'the earlier bot kept its bill: ' + JSON.stringify(prior.bills));
  assert.deepEqual(now.bills, [['pass', rival.id]]);
  assert.equal(now.weapons.at(-1), 'pawSwipe');
  assert.equal(now.cat.hp, 15, 'the debtor has paid nothing');
  const [x, z] = now.spots.at(-1);
  assert.ok(now.stops.some(p => Math.hypot(p[0] - x, p[1] - z) < .01),
    'the cat stands where a trial walk ended: ' + JSON.stringify({x, z, stops: now.stops}));
});

test('a walk to the brink costs the rival its footing, not the debtor', t => {
  const earlier = {};
  for (const x of [400, 415, 430]) {
    const {prior, now} = both({at: [x, 800], foes: [[632, 800]], land: 'cliff'}), [rival] = now.rivals;
    assert.deepEqual(now.bills, [['pass', rival.id], ['clear', rival.id]], 'from ' + x);
    assert.deepEqual([rival.state, now.cat.hp], ['drown', 100], 'from ' + x);
    earlier[x] = prior.bills.map(([action]) => action);
  }
  t.diagnostic('the earlier bot from the same spots: ' + JSON.stringify(earlier));
});

test('a gap too narrow for a cat is no way to a rival, even in plain sight', () => {
  const cask = z => ({kind: 'barrel', x: 620, y: FLOOR, z, r: 25, h: 90}); // higher than a jump, 10 units between them
  const place = {foes: [[700, 800]], props: [cask(772), cask(828)], hp: 15};
  assert.ok(as(Prior, () => passes(decide(scene(place)))), 'the earlier bot sets off and gets stuck');
  const st = scene(place);
  assert.ok(st.bot._sees(st.cat, st.rivals[0]));
  assert.ok(!passes(decide(st)));
});

// ------------------------------------------------------------ measurements
const middle = list => list.length ? [...list].sort((a, b) => a - b)[list.length >> 1] : null;
const brief = v => v === null ? null : Math.round(v * 10) / 10;

test('all trial walks of a search share 1200 steps, and without a due bill there are none', t => {
  const place = {foes: [[700, 800], [720, 735], [740, 870], [900, 700]], hp: 15};
  const measure = (AI, options) => as(AI, () => {
    const st = scene({...place, ...options}), {bot} = st, step = bot._moveStep;
    let steps = 0;
    bot._moveStep = function (...args) { steps++; return step.apply(this, args); }; // trial walks inherit it
    const from = stopwatch.now(), {slices} = think(st);
    return {steps, slices, ms: brief(stopwatch.now() - from)};
  });
  for (const [name, options] of Object.entries({card: {card: [575, 800]}, canal: {land: 'canal'}, none: {debt: null}})) {
    const prior = measure(Prior, options), now = measure(CT.AI, options);
    t.diagnostic(name + ' ' + JSON.stringify({prior, now}));
    assert.equal(prior.steps, 0);
    if (name === 'none') assert.deepEqual([now.steps, now.slices], [0, prior.slices]);
    else assert.ok(now.steps > 0 && now.steps <= 1200, name + ': ' + now.steps + ' steps');
  }
});

test('a crowded card costs at most 48 slides and the decision can be repeated', t => {
  const place = {foes: [[700, 800], [720, 735], [740, 870], [900, 700]], card: [575, 800], hp: 15};
  const measure = debt => {
    const st = scene({...place, debt}), {bot} = st, slide = bot._slide;
    let slides = 0;
    bot._slide = function* (...args) { slides++; return yield* slide.apply(this, args); };
    const from = stopwatch.now(), {plan, slices} = think(st), ms = brief(stopwatch.now() - from);
    assert.deepEqual(think(st).plan, plan);
    return {plan: plan.move ? 'walk' : plan.weapon, slides: slides / 2, slices, ms};
  };
  const [due, none] = ['due', null].map(measure);
  t.diagnostic(JSON.stringify({due, none}));
  assert.equal(none.slides, 0);
  assert.ok(due.slides > 0 && due.slides <= 48, due.slides + ' slides');
});

/* Counts every plan of all bots until stop() is called. Reads only. More begun than finished (pass, walk, other)
 * means that the bot ran into its own time limit and took the best option so far.
 * Debtors, at the first plan of a turn: nearestCat includes the own crew like TurnWait70, nearestFoe does not, inSight
 * counts turns with a visible rival within 390 units. offers: searches that found any hand-over by card or walk. */
function watch(AI = CT.AI) {
  const {prototype} = AI, real = prototype._planner, offer = prototype._tabPlan;
  const row = () => ({begun: 0, pass: 0, walk: 0, other: 0, slices: [], ms: [], longest: 0}); // longest single slice in ms
  const seen = {debtor: {...row(), offers: 0, inSight: 0, nearestCat: [], nearestFoe: []}, others: row()};
  prototype._tabPlan = function* (...args) {
    const best = yield* offer.apply(this, args);
    if (best) seen.debtor.offers++;
    return best;
  };
  prototype._planner = function* (cat) {
    const book = this._tab(cat) ? seen.debtor : seen.others, gen = real.call(this, cat);
    book.begun++;
    if (book === seen.debtor && !this.moved) {
      const range = c => Math.hypot(c.x - cat.x, c.z - cat.z), foes = this._enemies(cat);
      book.nearestCat.push(Math.min(...this.sim.cats.filter(c => c !== cat && c.alive).map(range)));
      if (foes.length) book.nearestFoe.push(range(foes[0]));
      if (foes.some(c => range(c) <= 390 && this._sees(cat, c))) book.inSight++;
    }
    for (let slices = 1, ms = 0; ; slices++) {
      const from = stopwatch.now(), {done, value} = gen.next(), spent = stopwatch.now() - from;
      ms += spent;
      book.longest = Math.max(book.longest, spent);
      if (!done) { yield; continue; }
      book[value.move?.tab ? 'walk' : value.pass ? 'pass' : 'other']++;
      book.slices.push(slices);
      book.ms.push(ms);
      return value;
    }
  };
  return {seen, stop() { Object.assign(prototype, {_planner: real, _tabPlan: offer}); }};
}
// Lists as [median, highest], distances as medians.
const cost = ({slices, ms, longest, nearestCat, nearestFoe, ...plans}) => ({...plans,
  ...(nearestCat && {nearestCat: brief(middle(nearestCat)), nearestFoe: brief(middle(nearestFoe))}),
  slices: [middle(slices), Math.max(0, ...slices)], ms: [brief(middle(ms)), brief(Math.max(0, ...ms))], longest: brief(longest)});

test('an evening in the real pub: who hands over, who shoots, and what the thinking costs', t => {
  const {seen, stop} = watch(), bills = {issue: 0, pass: 0, pay: 0, clear: 0};
  const bout = new Bout({level: 'tavern', scheme: 'standard', botLevel: 2, shift: 0, seed: 476, noise: SEED}, {tavernBill: true});
  const {sim: s, event} = bout;
  bout.event = function (e) {
    if (e.e === 'bill') {
      bills[e.action]++;
      if (e.action === 'pass') assert.notEqual(s.catById(e.from).team, s.catById(e.owner).team, 'a bill for the own crew');
    }
    event.call(this, e);
  };
  try {
    while (!bout.done && bout.closed < TURNS) {
      bout.advance(0); // one tick
      // Mugs rarely break in so few turns. Whenever nobody owes anything, the last attacker gets a bill.
      if (!s.bill && s.turn.phase === 'settle') CT.Bill.issue(s, s.turn.catId, 0);
    }
  } finally { stop(); }
  t.diagnostic(JSON.stringify({turns: bout.closed, bills, debtor: cost(seen.debtor), others: cost(seen.others)}));
  assert.deepEqual(bout.faults, []);
  assert.ok(seen.debtor.slices.length > 0, 'no debtor had a turn');
  assert.ok(bills.pass + bills.pay + bills.clear > 0, 'no bill was ever settled');
});

// A measurement, no quota: how often a bill is passed on depends on where the cats happen to stand.
test('full matches with the earlier bot and with this one', {skip: !MATCHES && 'TAVERN_BOT_MATCHES=1 bis 8'}, t => {
  const {play: match, summary} = require('./TurnWait70.cjs');
  for (const [bot, AI] of [['earlier', Prior], ['now', CT.AI]]) {
    const {seen, stop} = watch(AI), reports = [];
    try { as(AI, () => { for (let i = 0; i < MATCHES; i++) reports.push(match('zeche', i)); }); }
    finally { stop(); }
    t.diagnostic(JSON.stringify({bot, matches: MATCHES, bill: summary('zeche', reports).sim.bill,
      debtor: cost(seen.debtor), others: cost(seen.others)}));
    for (const {seed, faults, sim} of reports) {
      assert.deepEqual(faults, [], bot + ', seed ' + seed);
      assert.ok(sim.finished, bot + ', seed ' + seed);
      assert.equal(sim.bill.issued, sim.bill.paid + sim.bill.cleared, bot + ', seed ' + seed);
    }
  }
});
