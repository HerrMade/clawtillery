'use strict';
/* The strong bot put the laser dot right on the rival. That hit throws a cat up, not away, so the wider scatter of the
 * medium bot pushed twice as many cats into the water. At an edge the strong bot now marks a spot on the landward side. */
const test = require('node:test');
const assert = require('node:assert/strict');
const {Match} = require('../runtime/Match.cjs');
const {FLOOR, LANE} = require('./WeaponAudit.cjs');

/* Bots plan within a time budget. A fixed clock and fixed dice repeat every duel exactly. */
function steady(seed, run) {
  const dice = Math.random, real = Object.getOwnPropertyDescriptor(globalThis, 'performance');
  let clock = 0;
  Math.random = globalThis.CT.rng(seed);
  Object.defineProperty(globalThis, 'performance', {value: {now: () => clock += .25}, configurable: true, writable: true});
  try { return run(); }
  finally { Math.random = dice; Object.defineProperty(globalThis, 'performance', real); }
}

/* A bot with nothing but the laser missile, a rival 300 units ahead. edge: where the land ends. */
function duel(seed, botLevel, edge) {
  const m = new Match({level: 'backyard', seed, botSeed: seed, scheme: 'mayhem', players: 2, catsPerTeam: 1,
    bots: 2, botLevel, crateRate: 0, suddenDeath: 999, startSeat: 0}), s = m.sim, first = s.turn.catId;
  Object.assign(s.level, {props: [], fixtures: []});
  s.terrain.generate((x, y) => Math.min(FLOOR - y, edge - x));
  const me = s.catById(first), foe = s.cats.find(c => c !== me);
  const place = (c, x) => Object.assign(c, {x, y: FLOOR + 12, z: LANE, vx: 0, vy: 0, vz: 0, state: 'air', grounded: false});
  place(me, 500); place(foe, 800);
  s.turn.wind = [0, 0];
  for (const t of s.teams) for (const id in t.ammo) t.ammo[id] = id === 'laserMissile' ? 1 : id === 'skip' ? -1 : 0;
  const log = [];
  for (let i = 0; i < 60 * 90 && s.turn.catId === first && s.turn.phase !== 'over'; i++) log.push(...m.step());
  const boom = log.find(e => e.e === 'boom' && e.weapon === 'laserMissile');
  return {side: boom && Math.round(boom.x - 800), wet: !foe.alive || log.some(e => e.e === 'drown' && e.catId === foe.id),
    loss: log.filter(e => e.e === 'dmg' && e.catId === foe.id).reduce((n, e) => n + e.loss, 0)};
}
const round = (level, edge) => [1, 2, 3, 4, 5, 6, 7, 8].map(k => steady(k, () => duel(k, level, edge)));
const show = all => all.map(r => [r.side, r.loss, r.wet]).join(' | ');

test('at the edge the strong bot pushes the rival into the water', () => {
  const all = round(3, 830);
  assert.ok(all.filter(r => r.wet).length >= 6, show(all));
});

test('far from the water it still aims at the middle', () => {
  const all = round(3, 1500);
  assert.ok(all.filter(r => Math.abs(r.side) < 14 && r.loss >= 40).length >= 7, show(all));
});
