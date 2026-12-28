'use strict';
/* Between two close walls every step pushed a falling cat a little to and fro. That counted as progress, so it hung there
 * for minutes. Its fall speed grew without limit and broke loose in one leap. It now finds a foothold after a moment. */
const test = require('node:test');
const assert = require('node:assert/strict');
const {Lab, FLOOR, LANE} = require('./WeaponAudit.cjs');

/* Half gap, angle between the walls, direction, start along the gap, speed: found by dropping cats at random. */
const SCENES = [
  [8.1162, -.1641, -.1906, 2.138, -.796, 16.398], [8.9802, -.0455, .2739, 2.875, -5.559, 1.346],
  [8.871, -.063, .2757, 8.61, -17.491, 12.042], [9.1764, .1264, -.378, 3.308, 1.96, -15.812],
  [8.3853, -.2257, -.2075, 8.493, 9.569, -9.782], [8.3748, -.1271, -.1986, 8.968, 5.791, -8.881],
  [8.1077, -.216, -.1869, 14.957, 11.171, -16.963], [8.3907, -.0909, -.1871, 6.932, 2.019, -9.01]];

test('a cat between two walls finds a foothold instead of hanging there', () => {
  const lab = new Lab(), seen = [];
  for (const [gap, tilt, yaw, z, vx, vz] of SCENES) {
    lab.reset({d: 200});
    const {sim: s, cat} = lab, x = cat.x;
    s.terrain.addBox(x - gap - 10, FLOOR + 60, LANE, 10, 60, 60, yaw, 0);
    s.terrain.addBox(x + gap + 10, FLOOR + 60, LANE, 10, 60, 60, yaw + tilt, 0);
    Object.assign(cat, {x, y: FLOOR + 150, z: LANE + z, vx, vy: -50, vz, state: 'air', grounded: false});
    let air = 0, longest = 0, speed = 0;
    for (let i = 0; i < 240; i++) {
      s.step(1 / 60);
      air = cat.grounded ? 0 : air + 1;
      longest = Math.max(longest, air);
      speed = Math.max(speed, -cat.vy);
    }
    seen.push([cat.grounded, longest, Math.round(speed), cat.hp]);
  }
  const text = JSON.stringify(seen);
  assert.ok(seen.every(([grounded]) => grounded), text);
  assert.ok(seen.every(([, longest, speed]) => longest < 120 && speed < 700), text);
});

test('a jump is never cut short at its highest point', () => {
  const lab = new Lab();
  lab.reset({d: 200});
  const {cat} = lab;
  lab.step({actions: [{a: 'jump'}]});
  let ticks = 0, top = cat.y;
  while (!cat.grounded && ticks < 200) { lab.step(); ticks++; top = Math.max(top, cat.y); }
  assert.ok(ticks > 20 && top > FLOOR + 30 && Math.abs(cat.y - FLOOR) < 14, `${ticks} ticks, ${top - FLOOR} high`);
});
