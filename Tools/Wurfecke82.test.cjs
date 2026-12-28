'use strict';
/* A bomb jammed between a wall and the floor touched both in every step. It never came to rest: it stood still while
 * gravity made it faster and faster, and its bounce was heard 60 times a second until it went off. */
const test = require('node:test');
const assert = require('node:assert/strict');
const {Lab, FLOOR, LANE} = require('./WeaponAudit.cjs');

/* Weapon, distance, direction, half height, pitch, turn and lean of the wall, power: found by throwing at random. */
const SCENES = [
  ['milkBomb', 18.427, .543, 32.272, .034, -.24, .167, .337], ['saintBell', 28.822, -.108, 75.491, .596, .215, -.181, .675],
  ['hairball', 22.779, .034, 52.669, -.204, .257, .165, .836], ['milkBomb', 29.919, -.621, 77.78, .487, .472, -.032, .898],
  ['catnipCluster', 27.92, -.448, 44.472, -.405, -.827, .078, .75], ['catnipCluster', 27.812, .788, 31.353, -.4, -.34, .155, .558],
  ['hairball', 28.989, .655, 61.719, .222, -.33, .007, .734], ['milkBomb', 22.599, -.456, 69.405, -.277, .504, .017, .409]];

function toss(lab, [w, far, yaw, half, pitch, turn, lean, power]) {
  lab.reset({d: 900});
  const {sim: s, cat} = lab;
  s.terrain.addBox(cat.x + far * Math.cos(yaw) + 12, FLOOR + half, LANE + far * Math.sin(yaw), 12, half, 60, turn, lean);
  s.teams[cat.team].ammo[w] = 3;
  lab.step({actions: [{a: 'select', w}]});
  Object.assign(cat, {yaw, pitch});
  s._fire(cat, power);
  return s.objs.find(o => o.type === w);
}

test('a bomb in a corner comes to rest instead of gathering speed', () => {
  const lab = new Lab(), seen = [];
  for (const scene of SCENES) {
    const o = toss(lab, scene);
    let still = 0, fastest = 0;
    for (let i = 0; i < 420 && !o.dead; i++) {
      const {x, y, z} = o;
      lab.step();
      still = Math.hypot(o.x - x, o.y - y, o.z - z) < .01 ? still + 1 : 0;
      if (still > 10) fastest = Math.max(fastest, Math.hypot(o.vx, o.vy, o.vz));
    }
    seen.push([scene[0], Math.round(fastest), o.dead]);
  }
  assert.ok(seen.every(([, fastest, dead]) => fastest < 150 && dead), JSON.stringify(seen));
});

test('a bomb dropped straight down still bounces on one spot', () => {
  const lab = new Lab(), {sim: s, cat} = (lab.reset({d: 900}), lab);
  s.teams[cat.team].ammo.hairball = 3;
  lab.step({actions: [{a: 'select', w: 'hairball'}]});
  s._fire(cat, .1);
  const o = s.objs.find(o => o.type === 'hairball');
  Object.assign(o, {x: cat.x + 60, y: FLOOR + 90, z: LANE, vx: 0, vy: 0, vz: 0, restitution: .79});
  let turns = 0, up = false;
  for (let i = 0; i < 150 && !o.dead; i++) { lab.step(); if (o.vy > 40 && !up) turns++; up = o.vy > 40; }
  assert.ok(turns >= 3, `${turns} bounces`);
});
