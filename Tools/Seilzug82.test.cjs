'use strict';
/* The yarn swing kept shortening the rope while rock held the cat back. As soon as there was room on the far side, the
 * cat was moved there in a single step, right through the wall. */
const test = require('node:test');
const assert = require('node:assert/strict');
const {Lab, FLOOR, LANE} = require('./WeaponAudit.cjs');

/* A cat hangs beside a wall. The yarn is tied to a beam on the other side and gets pulled in. */
function pull(thick, seconds) {
  const lab = new Lab();
  lab.reset({d: 900});
  const {sim: s, cat} = lab, top = FLOOR + 260;
  s.terrain.addBox(560, FLOOR + 120, LANE, thick, 120, 90, 0, 0);
  s.terrain.addBox(640, top, LANE, 24, 16, 40, 0, 0);
  const rope = [640, top - 10, LANE];
  Object.assign(cat, {x: 560 - thick - 14, y: FLOOR + 60, z: LANE, vx: 0, vy: 0, vz: 0, state: 'swing', grounded: false, rope, swingIn: [0, 0]});
  cat.ropeLen = Math.hypot(cat.x - rope[0], cat.y - rope[1], cat.z - rope[2]);
  let leap = 0, at = [cat.x, cat.y, cat.z];
  for (let i = 0; i < seconds * 60 && cat.state === 'swing'; i++) {
    lab.step({held: {fwd: true}});
    leap = Math.max(leap, Math.hypot(cat.x - at[0], cat.y - at[1], cat.z - at[2]));
    at = [cat.x, cat.y, cat.z];
  }
  return {leap, cat, lab};
}

for (const thick of [4, 8, 16]) test(`the yarn does not pull a cat through a wall, half width ${thick}`, () => {
  const {leap, cat} = pull(thick, 6);
  assert.ok(leap < 14, `moved ${leap.toFixed(1)} units in one step, now at ${cat.x.toFixed(0)}, ${(cat.y - FLOOR).toFixed(0)}`);
});

test('without a wall the cat still climbs up the yarn', () => {
  const lab = new Lab();
  lab.reset({d: 900});
  const {sim: s, cat} = lab, top = FLOOR + 260;
  s.terrain.addBox(560, top, LANE, 24, 16, 40, 0, 0);
  Object.assign(cat, {x: 560, y: FLOOR + 40, z: LANE, vx: 0, vy: 0, vz: 0, state: 'swing', grounded: false, rope: [560, top - 10, LANE], ropeLen: 210, swingIn: [0, 0]});
  lab.run(180, {fwd: true});
  assert.ok(cat.y > FLOOR + 140, `only ${(cat.y - FLOOR).toFixed(0)} units up`);
});
