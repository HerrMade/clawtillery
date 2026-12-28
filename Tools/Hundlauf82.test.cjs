'use strict';
/* A bot chose the hound by distance alone. Two of five dogs drowned between the islands and only one in three
 * reached a rival. The bot now follows the run first. The forecast has to match the real dog. */
const test = require('node:test');
const assert = require('node:assert/strict');
const {Match} = require('../runtime/Match.cjs');
const {Lab, FLOOR, LANE, use} = require('./WeaponAudit.cjs');
const {CT} = globalThis;

function forecast(s, c) {
  const run = CT.Arsenal.runHound(s, c);
  let step, pauses = -1;
  do { step = run.next(); pauses++; } while (!step.done);
  return {blast: step.value, pauses};
}

test('the forecast of the hound is the run of the real one', () => {
  const wall = s => s.terrain.addBox(500, FLOOR + 20, LANE, 6, 24, 40, 0, 0);       // must be jumped or ends the run
  const step = s => s.terrain.addBox(560, FLOOR + 2, LANE, 60, 8, 60, 0, 0);
  for (const [name, build, d] of [['flat', () => {}, 150], ['far', () => {}, 760], ['wall', wall, 200], ['step', step, 260]]) {
    const lab = new Lab(), reset = lab.reset.bind(lab);
    let seen;
    lab.reset = o => { reset(o); build(lab.sim); seen = forecast(lab.sim, lab.cat).blast; };
    const r = use(lab, 'hound', {from: 404, d, ticks: 400}), boom = r.booms.find(e => e.weapon === 'hound');
    assert.ok(seen && boom, name + ': both explode');
    for (const k of ['x', 'y', 'z']) assert.ok(Math.abs(seen[k] - boom[k]) < 1.5, `${name}: ${k} ${seen[k]} / ${boom[k]}`);
  }
});

/* Bots plan within a time budget. A fixed clock and fixed dice repeat every duel exactly. */
function steady(seed, run) {
  const dice = Math.random, real = Object.getOwnPropertyDescriptor(globalThis, 'performance');
  let clock = 0;
  Math.random = globalThis.CT.rng(seed);
  Object.defineProperty(globalThis, 'performance', {value: {now: () => clock += .25}, configurable: true, writable: true});
  try { return run(); }
  finally { Math.random = dice; Object.defineProperty(globalThis, 'performance', real); }
}

/* Two cats on a flat floor, optionally with a channel between them. The bot owns nothing but the hound. */
function duel(channel) {
  const m = new Match({level: 'backyard', seed: 11, scheme: 'mayhem', players: 2, catsPerTeam: 1, bots: 2, botLevel: 3,
    crateRate: 0, suddenDeath: 999, startSeat: 0}), s = m.sim, water = s.turn.waterLevel;
  Object.assign(s.level, {props: [], fixtures: []});
  s.terrain.generate((x, y) => (channel && Math.abs(x - 700) < 70 ? water - 30 : FLOOR) - y);
  s.cats.forEach((c, i) => Object.assign(c, {x: i ? 860 : 540, y: FLOOR + 12, z: LANE, vx: 0, vy: 0, vz: 0,
    state: 'air', grounded: false}));
  for (const t of s.teams) for (const id in t.ammo) t.ammo[id] = id === 'hound' ? 1 : id === 'skip' ? -1 : 0;
  const log = [], first = s.turn.catId;
  for (let i = 0; i < 60 * 90 && s.turn.catId === first && s.turn.phase !== 'over'; i++) log.push(...m.step());
  return {fired: log.some(e => e.e === 'fire' && e.weapon === 'hound'),
    hit: log.some(e => e.e === 'dmg' && e.catId !== first && e.loss > 20), s, first};
}

test('a bot sends the hound over land and it arrives', () => {
  const {fired, hit} = steady(1, () => duel(false));
  assert.deepEqual([fired, hit], [true, true]);
});

test('a bot keeps the hound when water lies in between', () => {
  const {fired, s} = steady(1, () => duel(true));
  assert.equal(fired, false);
  const c = s.cats[0];
  assert.equal(forecast(s, {...c, x: 540, y: FLOOR + 10, z: LANE, yaw: 0}).blast, null, 'the dog would drown');
});

test('the forecast pauses for the frame budget and changes nothing', () => {
  const lab = new Lab();
  lab.reset({d: 760});
  const {sim: s, cat} = lab, before = JSON.stringify([s.cats, s.objs, s.arena.effects, s.time]);
  s.events.length = 0;
  assert.ok(forecast(s, cat).pauses >= 10);
  assert.equal(JSON.stringify([s.cats, s.objs, s.arena.effects, s.time]), before);
  assert.equal(s.events.length, 0);
});
