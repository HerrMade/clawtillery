'use strict';
/* The tuna chain sets off three more blasts behind its impact, in the direction of the shot. The bots rated it like a
 * round blast and aimed at the middle of a rival, where most of the chain runs past. They now judge every blast. */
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

/* A bot, a rival 300 units ahead on a flat floor and a friend 75 units behind the rival. */
function duel(seed) {
  const m = new Match({level: 'backyard', seed, botSeed: seed, scheme: 'mayhem', players: 2, catsPerTeam: 2,
    bots: 2, botLevel: 3, crateRate: 0, suddenDeath: 999, startSeat: 0}), s = m.sim, first = s.turn.catId;
  Object.assign(s.level, {props: [], fixtures: []});
  s.terrain.generate((x, y) => FLOOR - y);
  const me = s.catById(first), mate = s.cats.find(c => c.team === me.team && c !== me), foes = s.cats.filter(c => c.team !== me.team);
  const place = (c, x, z = LANE) => Object.assign(c, {x, y: FLOOR + 12, z, vx: 0, vy: 0, vz: 0, state: 'air', grounded: false});
  place(me, 500); place(foes[0], 800); place(mate, 875);
  place(foes[1], 500, LANE + 700);
  s.turn.wind = [0, 0];
  for (const t of s.teams) for (const id in t.ammo) t.ammo[id] = id === 'chainTuna' ? 1 : id === 'skip' ? -1 : 0;
  const log = [];
  for (let i = 0; i < 60 * 90 && s.turn.catId === first && s.turn.phase !== 'over'; i++) log.push(...m.step());
  const hurt = c => log.filter(e => e.e === 'dmg' && e.catId === c?.id).reduce((n, e) => n + e.loss, 0);
  return {boom: log.find(e => e.e === 'boom' && e.weapon === 'chainTuna'), foe: hurt(foes[0]), mate: hurt(mate)};
}

test('a bot keeps the chain away from a friend behind the rival', () => {
  const all = [1, 2, 3, 4, 5, 6, 7, 8].map(k => steady(k, () => duel(k)));
  const text = all.map(r => [r.boom && Math.round(r.boom.x), r.foe, r.mate]).join(' | ');
  assert.ok(all.every(r => r.mate < 6), text);
  assert.ok(all.filter(r => r.foe > 20).length >= 3, 'the rival is still hit: ' + text);
});
