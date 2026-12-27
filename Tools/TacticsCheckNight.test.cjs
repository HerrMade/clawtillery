'use strict';
/* Cross-check of the bot in five tight spots: hardly any stock, friends in the way, cover that vanishes while it
 * aims, water, and several special crates. Real Match, real planner, fixed seeds, small bare maps.
 * Every press of the bot is checked against the rules before the sim sees it, and most scenes are also played
 * by hand the wrong way, to show that the danger is real. */
const test = require('node:test');
const assert = require('node:assert/strict');
const {Match} = require('../runtime/Match.cjs');
const {CT} = globalThis;

const SEED = 11, DICE = 70, FLOOR = 200, SEA = 100;
const FREE = {yarnRocket: -1, hairball: -1, clawShotgun: -1, pawSwipe: -1}; // unlimited in the standard kit
const REST = {vx: 0, vy: 0, vz: 0, hp: 100, alive: true, state: 'idle', grounded: true, moved: false, wedged: false,
  wedgeT: 0, digT: 0, ice: 0, dizzy: 0, zoom: false, box: false, charm: false, diving: false, rope: null,
  ropeHooks: 0, yaw: 0, pitch: .35};

// Land is a list of boxes [x0, x1, z0, z1, top, bottom] in the sea, all on the 8 unit grid of the terrain.
// Nobody can walk on a pillar, so the bot shoots from a known place.
const pillar = (x, z = 800) => [x - 16, x + 16, z - 16, z + 16];
const DECK = [600, 904, 736, 864], ISLAND = [8, 1592, 8, 1592];

/* The bot of crew 0 at [x, z, changes] with this kit and the nap, no wind. Rivals have nothing but the nap. */
function scene({land, at = [400, 800], friend, foes, kit, level = 3, round = 4, suddenDeath = 999, props = [], crates = []}) {
  const m = new Match({botDice:()=>Math.random(),level: 'backyard', seed: SEED, scheme: 'standard', players: 2, bots: 2, botLevel: level,
    catsPerTeam: Math.max(foes.length, friend ? 2 : 1), startSeat: 0, crateRate: 0, suddenDeath}), s = m.sim;
  s.terrain.generate(() => -9);
  for (const [x0, x1, z0, z1, top = FLOOR, low = 0] of land)
    s.terrain.addBox((x0 + x1) / 2, (low + top) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (top - low) / 2, (z1 - z0) / 2, 0, 0);
  Object.assign(s.level, {props, fixtures: []});
  Object.assign(s, {broken: [], pendingBreaks: [], objs: crates.map(([type, x, z]) => ({id: s.nextId++, kind: 'crate',
    type, x, y: FLOOR + 1, z, vx: 0, vy: 0, vz: 0, yaw: 0, spin: 0, landed: true, rest: true, team: -1, round}))});
  Object.assign(s.arena, {effects: [], gates: []});
  s.turn.waterLevel = SEA;
  for (const t of s.cfg.teams) t.persona = 'sniper';
  const cat = s.activeCat(), mates = s.cats.filter(c => c !== cat && c.team === cat.team);
  const rivals = s.cats.filter(c => c.team !== cat.team);
  const put = (c, spot) => Object.assign(c, REST, spot
    ? {x: spot[0], y: FLOOR + 10, z: spot[1], ...spot[2]} : {alive: false, hp: 0, state: 'dead'});
  put(cat, at);
  mates.forEach((c, i) => put(c, i ? null : friend));
  rivals.forEach((c, i) => put(c, foes[i]));
  for (const t of s.teams) for (const id of CT.WEAPON_ORDER) t.ammo[id] = id === 'skip' ? -1 : 0;
  const {ammo} = s.teams[cat.team];
  Object.assign(ammo, kit);
  for (let i = 0; s.turn.phase !== 'aim'; i++) {
    assert.ok(i < 600, 'the first turn opens');
    m.step();
  }
  assert.ok(s.cats.every(c => c.grounded || !c.alive), 'all cats stand');
  Object.assign(s.turn, {round, wind: [0, 0]});
  return {m, s, cat, friend: mates[0], rivals, ammo};
}

// The bots ration their planning by the wall clock and roll their aiming error. Both are fixed here.
let clock = 0;
function fixed(work) {
  const dice = Math.random, real = Object.getOwnPropertyDescriptor(globalThis, 'performance');
  Math.random = CT.rng(DICE);
  Object.defineProperty(globalThis, 'performance', {value: {now: () => clock}, configurable: true, writable: true});
  try { return work(); }
  finally { Math.random = dice; Object.defineProperty(globalThis, 'performance', real); }
}

/* The running bot turn up to the handover, before() runs ahead of every tick. In every scene the bot may only
 * press what the rules allow, has to end the turn itself, and its stock has to match our own book. */
function play({m, s}, before = () => {}) {
  const cat = s.activeCat(), {team} = cat, {ammo} = s.teams[team], stock = {...ammo};
  const log = {ticks: 0, fires: [], finds: [], beeps: 0, drowned: []};
  const usable = w => s._canUse(team, w) || (w === 'clawShotgun' && s.turn.shots === 1); // shell two is paid for
  let ended = false;
  m.record = input => {
    let {weapon} = s.turn;
    if (s.turn.phase === 'aim') for (const {a, w} of input.actions) {
      if (a === 'select') weapon = w;
      if (['select', 'target', 'fireDown'].includes(a)) assert.ok(usable(weapon), `${a} ${weapon} is not allowed`);
    }
    return input;
  };
  fixed(() => {
    while (!ended) {
      assert.ok(log.ticks++ < 3600, 'the turn is stuck in phase ' + s.turn.phase);
      before(m.ai.get(team));
      clock += 17;
      for (const e of m.step()) {
        if (e.e === 'fire') {
          assert.equal(e.catId, cat.id, 'only the active cat fires');
          if (stock[e.weapon] > 0 && !(e.weapon === 'clawShotgun' && s.turn.shots === 2)) stock[e.weapon]--;
          log.fires.push(e.weapon);
        } else if (e.e === 'pickup') {
          assert.equal(e.catId, cat.id);
          if (e.item) stock[e.item]++;
          log.finds.push(e.kind);
        } else if (e.e === 'mineBeep') log.beeps++;
        else if (e.e === 'drown') log.drowned.push([e.catId, !!e.tide]);
        else if (e.e === 'msg') assert.ok(!['Zeit abgelaufen!', 'Keine Munition!'].includes(e.text), e.text);
        else if (e.e === 'turn' || e.e === 'over') ended = true;
      }
    }
  });
  m.record = null;
  assert.deepEqual(ammo, stock, 'the stock matches shots and finds');
  return log;
}
// Runs once, as soon as the bot has made its plan and starts to aim. The shot follows more than a second later.
const whileAiming = act => {
  let done = false;
  return bot => { if (!done && bot.stage === 'prep') { done = true; act(); } };
};

/* The rejected alternative: the same scene without the bot, one input held until something happens. */
function hand({s}, input, until = () => true) {
  const seen = [];
  for (let i = 0; i < 1800; i++) {
    s.step(1 / 60, input);
    seen.push(...s.takeEvents());
    if (until(seen)) return seen;
  }
  assert.fail('nothing happens');
}
const has = name => seen => seen.some(e => e.e === name);
const use = w => ({held: {}, actions: [{a: 'select', w}, {a: 'fireDown'}]});
const EAST = {held: {fwd: true, moveYaw: 0}, actions: []}, WAIT = {held: {}, actions: []};
function shootAt(st, {x, y, z}) {
  const {cat} = st, dx = x - cat.x, dz = z - cat.z;
  Object.assign(cat, {yaw: Math.atan2(dz, dx), pitch: Math.atan2(y - cat.y - 4, Math.hypot(dx, dz))});
  return hand(st, use('clawShotgun'));
}

// ------------------------------------------------------------ 1. hardly any stock
test('stock: the bot uses its last piece once, naps without any and never asks for more', () => {
  const duel = {land: [pillar(400), DECK], foes: [[620, 800]]};
  for (const level of [1, 2, 3]) assert.deepEqual(play(scene({...duel, level, kit: {}})).fires, ['skip'], 'level ' + level);
  for (const [weapon, fires] of [['clawShotgun', ['clawShotgun', 'clawShotgun']], ['yarnRocket', ['yarnRocket']]]) {
    const st = scene({...duel, kit: {[weapon]: 1}});
    assert.deepEqual(play(st).fires, fires);
    assert.equal(st.ammo[weapon], 0);
  }
  // Only the paw, and the rival stands at the rim.
  const rim = scene({land: [[8, 640, 8, 1592]], at: [610, 800], foes: [[632, 800]], level: 2, kit: {pawSwipe: -1}});
  rim.s.teams[rim.rivals[0].team].played=true; // finishing blow after the opening
  const {fires, drowned} = play(rim);
  assert.deepEqual([fires, drowned], [['pawSwipe'], [[rim.rivals[0].id, false]]]);

  const greedy = scene({...duel, kit: {}}), seen = hand(greedy, use('yarnRocket'));
  assert.ok(seen.some(e => e.text === 'Keine Munition!'), 'a rocket without stock is refused');
  assert.deepEqual([has('fire')(seen), greedy.s.turn.phase], [false, 'aim'], 'and the turn would just go on');
});

// ------------------------------------------------------------ 2. friends in danger
test('friend in the lane: no shot with the shotgun, over its head with the rocket', () => {
  const lane = {land: [pillar(400), pillar(520), DECK], friend: [520, 800], foes: [[664, 800]]};
  for (const [kit, fires] of [[{clawShotgun: -1}, ['skip']], [{clawShotgun: -1, yarnRocket: -1}, ['yarnRocket']]]) {
    const st = scene({...lane, kit});
    assert.deepEqual(play(st).fires, fires);
    assert.deepEqual([st.friend.hp, st.friend.x], [100, 520], 'the friend is not touched');
  }
  const rash = scene({...lane, kit: {clawShotgun: -1}});
  shootAt(rash, rash.rivals[0]);
  assert.ok(rash.friend.hp < 100, 'the direct shot hits the friend');
});

/* Finding D1. After a knockout with shell one and no other rival in range, _reaim() fires shell two at a fixed
 * pitch of 1.2 without looking. The friend stands on a ledge exactly there. */
test('D1: the spare second shell must not hit a friend on a ledge above', () => {
  const ledge = hp => scene({land: [pillar(400), DECK, pillar(1200, 1200), [440, 480, 776, 824, 296, 272]],
    friend: [444, 800, {y: 306}], foes: [[620, 800, {hp}], [1200, 1200]], kit: {clawShotgun: -1}});
  const control = ledge(100);
  assert.deepEqual(play(control).fires, ['clawShotgun', 'clawShotgun']);
  assert.equal(control.friend.hp, 100, 'as long as the rival stands, shell two goes to the rival');

  const st = ledge(1);
  assert.equal(play(st).fires[0], 'clawShotgun');
  assert.equal(st.rivals[0].alive, false, 'shell one is the knockout');
  assert.equal(st.friend.hp, 100, 'shell two hit the friend');
});

// ------------------------------------------------------------ 3. cover that is suddenly gone
const WALL = [504, 552, 704, 896, 320], razeWall = ({s}) => s.explode(528, 214, 800, 60, 0);

test('wall gone while aiming: the shot at the wall turns into a hit, a friend behind it was never at risk', () => {
  const siege = {land: [pillar(400), WALL, DECK], foes: [[620, 800]], kit: {clawShotgun: -1}};
  const closed = scene(siege);
  assert.deepEqual(play(closed).fires, ['clawShotgun', 'clawShotgun']);
  assert.equal(closed.rivals[0].hp, 100, 'the wall holds two shells');
  const open = scene(siege);
  assert.deepEqual(play(open, whileAiming(() => razeWall(open))).fires, ['clawShotgun', 'clawShotgun']);
  assert.ok(open.rivals[0].hp < 100, 'without the wall the same plan hits the rival');

  const hidden = {land: [pillar(400), WALL, pillar(640), [744, 904, 736, 864]], friend: [640, 800], foes: [[760, 800]],
    kit: {clawShotgun: -1}};
  const st = scene(hidden);
  assert.deepEqual(play(st, whileAiming(() => razeWall(st))).fires, ['skip']);
  assert.equal(st.friend.hp, 100);
  const rash = scene(hidden);
  razeWall(rash);
  shootAt(rash, rash.rivals[0]);
  assert.ok(rash.friend.hp < 100, 'a shot at the wall would have hit the friend');
});

/* Finding D2. The planner checks the lane only up to the barrel it wants to clear, and nobody looks again before
 * the trigger. If the barrel goes off while the bot aims, shell one flies on to the friend behind it. */
test('D2: a barrel gone while aiming must not expose the friend behind it', () => {
  const yard = {land: [pillar(400), pillar(520), pillar(656), [784, 1104, 736, 864]], friend: [656, 800],
    foes: [[800, 800]], kit: {clawShotgun: -1}, props: [{kind: 'barrel', x: 520, y: FLOOR, z: 800, r: 25, h: 48}]};
  const control = scene(yard);
  play(control);
  assert.equal(control.friend.hp, 100, 'as long as the barrel stands, the friend is safe');

  const st = scene(yard), {s} = st;
  play(st, whileAiming(() => s.explode(520, FLOOR + 24, 800, 10, 0)));
  assert.deepEqual(s.broken, [0], 'the barrel is gone');
  assert.equal(st.friend.hp, 100, 'shell one hit the friend behind the barrel');
});

// ------------------------------------------------------------ 4. water
test('crate across the water: the bot tries the shore, stays dry and attacks', () => {
  const canal = {land: [[8, 424, 8, 1592], [624, 1592, 8, 1592]], foes: [[200, 800]], kit: FREE, crates: [['epic', 636, 800]]};
  const st = scene(canal), {cat} = st;
  let far = 0;
  const log = play(st, () => { far = Math.max(far, Math.abs(cat.z - 800)); });
  assert.ok(far > 16, 'it looks for a way along the shore');
  assert.deepEqual([cat.alive, log.drowned, log.finds], [true, [], []]);
  assert.ok(log.fires.some(w => w !== 'skip'), 'the turn is not wasted');

  const rash = scene(canal);
  hand(rash, EAST, has('drown'));
  assert.equal(rash.cat.alive, false, 'the straight way ends in the canal');
});

test('rising tide: the only teleporter saves the cat, without it the next round drowns it', () => {
  const tide = kit => scene({land: [[384, 416, 784, 816, 96], [720, 1400, 616, 984]], at: [400, 800, {y: 106}],
    foes: [[900, 800]], kit, round: 1, suddenDeath: 1});
  const st = tide({teleport: 1}), {cat, s} = st;
  assert.deepEqual(play(st).fires, ['teleport', 'skip']);
  assert.deepEqual(play(st).fires, ['skip'], 'the rival has nothing to shoot with');
  assert.deepEqual([s.turn.round, s.turn.waterLevel, cat.alive], [2, SEA + 12, true]);

  const stuck = tide({});
  assert.deepEqual(play(stuck).fires, ['skip'], 'nothing left to do, but the turn still ends');
  assert.deepEqual(play(stuck).drowned, [[stuck.cat.id, true]]);
});

// ------------------------------------------------------------ 5. several special crates
test('gold, epic and a decoy: the bot takes the best safe box, never springs the trap and still attacks', () => {
  const boxes = (x, z) => scene({land: [ISLAND], foes: [[1000, 800]], kit: FREE,
    crates: [['gold', 660, 800], ['epic', 400, 650], ['fake', x, z]]});
  const turn = (x, z) => {
    const st = boxes(x, z), log = play(st);
    assert.deepEqual([log.beeps, st.cat.hp], [0, 100], 'the decoy stays quiet');
    assert.ok(log.fires.some(w => w !== 'skip'), 'the attack is not lost');
    return {log, cats: st.s.cats};
  };
  const beside = turn(500, 870);
  assert.equal(beside.log.finds[0], 'gold', 'gold is worth the longer way');
  assert.deepEqual(turn(500, 870), beside, 'the same seeds give the same turn');
  turn(540, 800); // right on the way to the gold

  const rash = boxes(540, 800);
  hand(rash, EAST, has('mineBeep'));
  const seen = hand(rash, WAIT, has('turn'));
  assert.ok(rash.cat.hp < 100, 'the nearest box is the trap');
  assert.equal(has('fire')(seen), false, 'and it costs the attack');
});
