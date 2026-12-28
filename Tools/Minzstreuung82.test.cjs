'use strict';
/* The five bomblets used to land 120 to 330 units away from the burst, far outside their blast. The find from
 * the weapon crate was weaker than the unlimited hairball at every distance. They now come down around the target. */
const test = require('node:test');
const assert = require('node:assert/strict');
const {Lab} = require('./WeaponAudit.cjs');
const {CT} = globalThis;

/* Bursts d units beside a rival on flat ground, average over fixed dice. */
function burst(type, d, runs = 16) {
  const lab = new Lab(), marks = [];
  let loss = 0;
  for (let k = 0; k < runs; k++) {
    lab.reset({d: 200});
    const s = lab.sim, c = lab.cat, v = s.cats.find(q => q.alive && q.team !== c.team), hp = v.hp, x = v.x + d, z = v.z;
    s.rng = CT.rng(k * 7919 + 1);
    s.events.length = 0;
    s.objs.push({id: s.nextId++, kind: 'proj', type, x, y: v.y, z, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, spin: 0,
      age: 0, owner: c.id, team: c.team, fuse: .02, rest: false});
    for (let i = 0; i < 200; i++) {
      s.step(1 / 60);
      for (const e of s.events) if (e.e === 'boom' && e.weapon === 'catnipBomblet') marks.push(Math.hypot(e.x - x, e.z - z));
      s.events.length = 0;
    }
    loss += hp - v.hp;
  }
  return {loss: loss / runs, marks};
}

test('the bomblets come down around the burst', () => {
  const {marks} = burst('catnipCluster', 200);
  assert.equal(marks.length, 16 * CT.PROJ.catnipCluster.cluster);
  assert.ok(Math.max(...marks) < 150, `farthest ${Math.max(...marks)}`);
  assert.ok(marks.filter(d => d > 40).length > marks.length / 2, 'still an area weapon');
});

test('bomblets that go off on the thrown cat do not fling their siblings off the map', () => {
  const {marks} = burst('catnipCluster', 0);
  assert.equal(marks.length, 16 * CT.PROJ.catnipCluster.cluster);
  assert.ok(Math.max(...marks) < 200, `farthest ${Math.max(...marks)}`);
});

test('the find from the crate beats the hairball on a direct hit and in the area, not in between', () => {
  const at = d => [burst('catnipCluster', d).loss, burst('hairball', d).loss];
  const [near, mid, far] = [at(0), at(30), at(60)], text = JSON.stringify([near, mid, far]);
  assert.ok(near[0] > near[1] && near[0] < near[1] * 1.4, text);
  assert.ok(mid[0] < mid[1], text);
  assert.ok(far[0] > far[1] + 3, text);
});

test('the first burst reaches as far as the hairball, so a near miss still hurts', () => {
  assert.deepEqual(CT.WEAPONS.catnipCluster.boom, CT.PROJ.catnipCluster.boom);
  assert.equal(CT.PROJ.catnipCluster.boom[0], CT.PROJ.hairball.boom[0]);
  const at = d => [burst('catnipCluster', d).loss, burst('hairball', d).loss];
  for (const d of [30, 45]) {
    const [mint, ball] = at(d);
    assert.ok(mint > ball * .7, `${d}: ${mint} against ${ball}`);
  }
});
