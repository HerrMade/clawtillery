'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {Bout, fixture} = require('./League.cjs');

// The first release run gave the aquarium bots two gold attacks and no gold opportunities.
// It was played with the standard kit, which match 7 had while there were seven rule sets.
const RULES = ['standard', 'mayhem', 'artillery', 'brawl', 'builders', 'quick', 'cratechaos'];
function game() {
  const b = new Bout(fixture(7, 42180, undefined, RULES));
  b.sim.turn.phase = 'aim';
  return b;
}
function collect(b, item, catId = b.turn.cat) {
  const team = b.sim.catById(catId).team;
  b.sim.teams[team].ammo[item]++;
  b.event({e: 'pickup', catId, item});
}
test('league: a gold drop becomes an opportunity in this very turn, even if saved', () => {
  const b = game();
  assert.equal(b.offered.nova, undefined);
  collect(b, 'nova');
  assert.equal(b.offered.nova, 1);
  collect(b, 'nova');
  b.fired({weapon: 'nova', catId: b.turn.cat});
  assert.equal(b.weapons.nova.turns, 1);
  assert.equal(b.offered.nova, 1);
  assert.deepEqual(b.faults, []);
});
test('league: locked gear, other teams and retreat loot do not inflate the active turn', () => {
  const b = game(), other = b.sim.cats.find(c => c.team !== b.turn.team);
  collect(b, 'kamikaze');
  collect(b, 'nova', other.id);
  b.sim.turn.phase = 'retreat';
  collect(b, 'royalClaw');
  assert.equal(b.offered.kamikaze, undefined);
  assert.equal(b.offered.nova, undefined);
  assert.equal(b.offered.royalClaw, undefined);
});
test('league: pickups and two shells do not offer the same weapon twice per turn', () => {
  const b = game();
  assert.equal(b.offered.clawShotgun, 1);
  collect(b, 'alleySMG');
  assert.equal(b.offered.alleySMG, 1);
  for (let i = 0; i < 2; i++) b.fired({weapon: 'clawShotgun', catId: b.turn.cat});
  assert.equal(b.weapons.clawShotgun.fired, 2);
  assert.equal(b.weapons.clawShotgun.turns, 1);
  assert.equal(b.offered.clawShotgun, 1);
  assert.deepEqual(b.faults, []);
});
test('league: every map meets every rule set, bot level and play style', () => {
  const maps = new Set(Array.from({length: 40}, (_, i) => fixture(i, 1).level)).size, seen = new Set();
  for (let lap = 0; lap < 96; lap++) {
    const {level, scheme, botLevel, shift} = fixture(lap * maps, 1);
    seen.add([level, scheme, botLevel, shift].join());
  }
  assert.equal(seen.size, 96);
});
test('league: the last tide is judged as in a fresh local game', () => {
  const seen = {};
  for (let i = 0; i < 13; i++) {
    const spec = fixture(i, 42180);
    seen[spec.level] = new Bout(spec).sim.cfg.tideRule;
  }
  assert.equal(seen.bath, 'points');
  assert.equal(seen.harbor, 'draw');
});
