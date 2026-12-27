'use strict';
// Run with: node --test Tools/HintRows.test.cjs
// The key hints below the picture: on the map, in flight and between two turns they name only keys that work there.
const fs = require('node:fs'), path = require('node:path');
const {test} = require('node:test'), assert = require('node:assert/strict');
const {Match} = require('../runtime/Match.cjs');
const {Host} = require('../runtime/Host.cjs');
const {CT} = globalThis;

const press = (m, key) => { m.input({key, down: true}); m.input({key, down: false}); };
function turn() {
  const m = new Match({level: 'backyard', seed: 11, scheme: 'mayhem', players: 2, catsPerTeam: 2, crateRate: 0});
  const host = Object.assign(Object.create(Host.prototype), {match: m});
  for (let i = 0; m.sim.turn.phase !== 'aim'; i++) { assert.ok(i < 200, 'the turn opens'); m.step(); }
  // This is about the hint. Stock and unlock rounds have their own tests.
  m.sim.turn.round = 30;
  for (const w in CT.WEAPONS) m.sim.activeTeam().ammo[w] = -1;
  m.step(); // the round belongs to the turn key, so the ui starts afresh here
  return {m, host, marks: () => host.marksMap(m.ui)};
}

test('a click on the map is only announced for weapons that take a target there', () => {
  for (const [w, info] of Object.entries(CT.WEAPONS)) {
    const {m, marks} = turn();
    m.input({weapon: w});
    m.step();
    assert.equal(m.sim.turn.weapon, w, w + ' is in hand');
    const aims = info.kind === 'target' || !!info.needsTarget;
    assert.equal(m.ui.targetMode, aims, w + ': only target weapons open the map by themselves');
    assert.equal(marks(), aims, w);
    if (!aims) {
      press(m, 'T');
      assert.equal(m.ui.targetMode, true, w + ': T opens the map');
      assert.equal(marks(), false, w + ': a click on the map does nothing');
      m.input({key: 'LeftMouseButton', down: true, target: [400, 200, 400]});
      m.step();
      assert.equal(m.sim.turn.phase, 'aim', w + ': nothing was fired');
      assert.equal(m.sim.turn.charging, false, w + ': nothing is charged');
    }
    press(m, 'T');
    assert.equal(m.ui.targetMode, false, w + ': T closes the map');
    assert.equal(marks(), false, w + ': no map, no mark');
  }
});

test('WASD moves the map and leaves the cat alone', () => {
  const {m} = turn(), c = m.sim.activeCat(), {x, z} = c;
  press(m, 'T');
  m.input({key: 'D', down: true});
  for (let i = 0; i < 30; i++) m.step();
  assert.ok(m.ui.panX > 200, 'the map moved');
  assert.ok(Math.hypot(c.x - x, c.z - z) < 1, 'the cat stayed');
});

test('nothing is announced while paused or after the attack', () => {
  const {m, marks} = turn();
  m.input({weapon: 'bigPaw'});
  m.step();
  assert.equal(marks(), true);
  m.input({pause: true});
  assert.equal(marks(), false, 'paused');
  m.input({pause: false});
  m.ui.targetMode = true;
  m.sim.turn.phase = 'retreat';
  assert.equal(marks(), false, 'retreat');
});

test('the trigger of the vacuum is announced exactly as long as it works', () => {
  for (const phase of ['retreat', 'settle']) {
    const {m, host} = turn(), s = m.sim, vac = () => s.objs.find(o => o.type === 'roboVac');
    m.input({weapon: 'roboVac'});
    m.step();
    assert.equal(host.triggersVac(), false, 'nothing is under way yet');
    press(m, 'LeftMouseButton');
    for (let i = 0; !vac(); i++) { assert.ok(i < 60, 'the vacuum starts'); m.step(); }
    s.turn.phase = phase;
    assert.equal(host.triggersVac(), true, phase);
    press(m, 'BackSpace');
    m.step();
    assert.ok(!vac(), phase + ': the key set it off');
    assert.equal(host.triggersVac(), false, phase + ': gone');
  }
});

test('the rope is announced while the cat hangs on it, with the hook as long as a throw is free', () => {
  const {m, host} = turn(), s = m.sim, c = s.activeCat();
  m.input({weapon: 'yarnSwing'});
  m.step();
  assert.equal(host.onRope(), null, 'on the ground');
  s.terrain.addBox(c.x, c.y + 130, c.z, 60, 14, 60, 0, 0); // a ceiling to throw at
  c.pitch = 1.4;
  press(m, 'LeftMouseButton');
  m.step();
  assert.equal(c.state, 'swing', 'the hook holds');
  assert.deepEqual(host.onRope(), {roped: true, hooks: 4});
  c.ropeHooks = 5;
  assert.deepEqual(host.onRope(), {roped: true}, 'no throw is left');
  const before = c.ropeLen;
  m.input({key: 'W', down: true});
  for (let i = 0; i < 20; i++) m.step();
  assert.ok(c.ropeLen < before - 5, 'W climbs');
  m.input({key: 'W', down: false});
  press(m, 'SpaceBar');
  m.step();
  assert.notEqual(c.state, 'swing', 'the jump lets go');
  assert.equal(host.onRope(), null);
});

test('ClawHUD.cpp has rows of its own for the map, the flight, both remotes and the change of turns', () => {
  const code = fs.readFileSync(path.join(__dirname, '../Source/ClawtilleryUE/ClawHUD.cpp'), 'utf8').replace(/\r\n/g, '\n');
  const guide = code.slice(code.indexOf('void AClawHUD::DrawGuide()'), code.indexOf('void AClawHUD::DrawMouse()'));
  const row = name => guide.match(new RegExp(`const FHint ${name}\\[\\] = \\{([\\s\\S]*?)\\};`))?.[1] ?? '';
  assert.match(row('Survey'), /"Maus links"[^{]*"Ziel setzen"[\s\S]*"WASD"[^{]*"Karte verschieben"[\s\S]*"Mausrad"[\s\S]*TEXT\("T"\)/);
  assert.match(guide, /SurveySkip = GetFlag\(Frame, TEXT\("mapMark"\), false\) \? 0u : 1u/);
  assert.match(row('Fly'), /"W \/ S"[\s\S]*"A \/ D"[\s\S]*"Leertaste"/);
  assert.match(row('Remote'), /^\{TEXT\("R\\u00FCcktaste"\)[\s\S]*"WASD"/, 'the trigger comes first and is all that stays');
  assert.match(row('Pilot'), /"WASD"[^{]*"Lenken"[\s\S]*"Maus links"/);
  assert.doesNotMatch(row('Fly') + row('Pass') + row('Pilot') + row('Remote'), /Feuern|Zielen|Arsenal/);
  // The rows and their lengths have to be picked by the same conditions in the same order.
  const order = name => guide.match(new RegExp(`const (?:FHint\\*|int32) ${name} = ([^\\n]*);`))[1];
  const picks = text => [...text.matchAll(/\b(bBotTurn|bWatch|bMap|bAce|bVac|bSettle|bRope|bRun|bOwn|bSetup|bOver|bArsenal)\b(?= \?)/g)].map(m => m[1]);
  assert.deepEqual(picks(order('Hints')), picks(order('Count')));
  assert.deepEqual(picks(order('Hints')).slice(0, 8), ['bBotTurn', 'bWatch', 'bMap', 'bAce', 'bVac', 'bSettle', 'bRope', 'bRun']);
  assert.match(row('Rope'), /"W \/ S"[^{]*"Klettern"[\s\S]*"A \/ D"[^{]*"Schwingen"[\s\S]*"Leertaste"[^{]*"Loslassen"[\s\S]*"Maus links"[^{]*$/, 'the hook comes last');
  // Every row gives way before it runs out of the window, the long one of the setup too.
  assert.match(guide, /while \(Total > Right - Left && Last - First > 1\)/);
});
