'use strict';
/* The hound's 5.2 s fuse must not depend on when it is fired. The match clock adds up 1/60 steps,
 * so the same 312 ticks used to end just below 5.2 for some start times and cost an extra tick. */
const test = require('node:test');
const assert = require('node:assert/strict');
const {Lab, use} = require('./WeaponAudit.cjs');

const WAITS = [0, 1, 6, 36, 90, 120, 240, 600, 900, 1200, 1680]; // ticks spent aiming before the shot

function shoot(wait, d) {
  const lab = new Lab(), reset = lab.reset.bind(lab);
  lab.reset = options => {
    reset(options);
    lab.run(wait);
    assert.equal(lab.sim.turn.phase, 'aim', `Wartezeit ${wait}: Zug läuft noch`);
  };
  const r = use(lab, 'hound', {from: 82, d, ticks: 400});
  const booms = r.booms.filter(e => e.weapon === 'hound');
  assert.equal(r.fires.length, 1, `Wartezeit ${wait}: ein Schuss`);
  assert.equal(booms.length, 1, `Wartezeit ${wait}: eine Explosion`);
  return {tick: booms[0].tick, x: +(booms[0].x - r.origin.x).toFixed(2),
    left: r.start.x - booms[0].x, loss: r.loss};
}

for (const wait of WAITS) {
  test(`Sprenghund: Zeitzünder nach 5,2 s bei ${wait} Ticks Wartezeit`, () => {
    const {tick, x, loss} = shoot(wait, 780);
    // The dog already runs on the tick of the shot (age 0), so age 5.2 is tick 313.
    assert.deepEqual({tick, x}, {tick: 313, x: 719.9});
    assert.equal(loss.reduce((a, b) => a + b, 0), 0, 'Ziel in 780 Einheiten nimmt keinen Schaden');
  });
}

test('Sprenghund: Nähe löst unabhängig von der Wartezeit sofort aus', () => {
  const shots = WAITS.map(wait => shoot(wait, 150));
  const [{tick, x, left, loss}] = shots;
  assert.ok(tick < 100, `Auslösung lange vor dem Zeitzünder, nicht erst in Tick ${tick}`);
  assert.ok(left < 22 && left > 15, `Auslösung beim Eintritt in den Nahbereich, Restabstand ${left}`);
  assert.ok(loss[0] > 0, 'Gegner wird getroffen');
  for (const [i, shot] of shots.entries())
    assert.deepEqual([shot.tick, shot.x, shot.loss[0]], [tick, x, loss[0]], `Wartezeit ${WAITS[i]}`);
});
