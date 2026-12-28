'use strict';
// Run with: node --test Tools/AimCue70.test.cjs
// Aiming help for the own cat: what aimState in runtime/Host.cjs reports, checked against the real shot.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const {test} = require('node:test'), assert = require('node:assert/strict');
const {Match} = require('../runtime/Match.cjs');
const {Host, encodeLine} = require('../runtime/Host.cjs');
const {CT} = globalThis;

const FLOOR = 200, OFF = {aim: false, charge: false, target: false, dot: false};
const help = (press, more) => ({...OFF, aim: true, press, ...more});
const rocket = more => help('hold', {drift: true, ...more});
const down = (m, key) => m.input({key, down: true}), up = (m, key) => m.input({key, down: false});
const run = (m, ticks) => {
  const events = [];
  for (let i = 0; i < ticks; i++) events.push(...m.step());
  return events;
};
const plain = (state, label) =>
  assert.deepEqual(Object.keys(state).sort(), ['aim', 'charge', 'dot', 'target'], label + ': no aiming help');
const frozen = s => JSON.stringify([s.time, s.nextId, s.turn, s.cats, s.objs, s.teams, s.arena, s.events, s.broken,
  s.pendingBreaks, s.terrain.version]);

// ------------------------------------------------------------ fixture
// Flat floor at y=200, no wind. The shooter stands at x=400 and looks along +x, everybody else is far away.
function field() {
  const m = new Match({level: 'backyard', seed: 11, scheme: 'mayhem', players: 2, catsPerTeam: 2,
    crateRate: 0, suddenDeath: 999}), s = m.sim, me = s.activeCat();
  const mate = s.cats.find(c => c !== me && c.team === me.team), rivals = s.cats.filter(c => c.team !== me.team);
  const seats = [[me, 400, 800], [mate, 400, 1200], [rivals[0], 1200, 400], [rivals[1], 1200, 1200]];
  Object.assign(s.level, {props: [], fixtures: []});
  Object.assign(s, {objs: [], broken: [], pendingBreaks: []});
  Object.assign(s.arena, {effects: [], gates: []});
  s.terrain.generate((x, y) => FLOOR - y);
  for (const [c, x, z] of seats) Object.assign(c, {x, y: FLOOR + 12, z, vx: 0, vy: 0, vz: 0, hp: 100, alive: true,
    yaw: 0, pitch: 0, state: 'air', grounded: false, wedgeT: 0, digT: 0, ice: 0, dizzy: 0, moved: false, box: false,
    charm: false, diving: false, rope: null, ropeHooks: 0});
  for (let i = 0; s.turn.phase !== 'aim'; i++) { assert.ok(i < 200, 'the turn opens'); m.step(); }
  run(m, 20);
  assert.ok(me.grounded && me.x === 400 && me.z === 800, 'the shooter stands on the flat floor');
  s.turn.wind = [0, 0];
  // Only what aimState itself reads. The drawing side has its own test at the end.
  const host = Object.assign(Object.create(Host.prototype), {match: m, tick: 0, calmAt: 0});
  return {m, s, me, mate, rival: rivals[0], seats, host, now: () => host.aimState(m.ui, [])};
}

const stein = (f, ahead) => ({kind: 'stein', x: f.me.x + ahead, y: FLOOR, z: f.me.z, r: 32, h: 75});

// Picks the weapon and holds Q through the normal input, then sets up the scene in front of the barrel.
// wall: 40 units thick from the given gap on. mate, rival: distance ahead, 45 units beside the firing line.
function cue(f, weapon, {krug, wall, mate, rival, pitch = 0, target} = {}) {
  const {m, s, me} = f;
  s.level.props = [];
  if (f.walled) { s.terrain.generate((x, y) => FLOOR - y); f.walled = false; }
  for (const [c, x, z] of f.seats) if (c !== me) Object.assign(c, {x, z});
  up(m, 'Q');
  assert.ok(m.input({weapon}), weapon + ' is available');
  m.step();
  down(m, 'Q');
  m.step();
  if (target) { assert.ok(m.input({target}), 'the target is accepted'); m.step(); }
  assert.deepEqual([s.turn.weapon, s.turn.phase, m.ui.aimMode], [weapon, 'aim', true]);

  if (krug) s.level.props = [stein(f, krug)];
  if (wall) {
    const {gap, top = FLOOR + 90} = wall;
    s.terrain.generate((x, y) => Math.max(FLOOR - y, Math.min(x - me.x - gap, gap + 40 - x + me.x, top - y)));
    f.walled = true;
  }
  if (mate) Object.assign(f.mate, {x: me.x + mate, z: me.z + 45});
  if (rival) Object.assign(f.rival, {x: me.x + rival, z: me.z + 45});
  Object.assign(me, {yaw: 0, pitch});
  const before = frozen(s), state = f.now();
  assert.equal(frozen(s), before, weapon + ': looking changes nothing in the match');
  return state;
}

let shared = null;
const range = () => shared ??= field();

// ------------------------------------------------------------ explosive cover
test('a stein right ahead endangers the shooter, with every weapon that can set it off', () => {
  const f = range(), self = {warn: 'self', cover: 'stein'};
  for (const gun of ['clawShotgun', 'alleySMG', 'sniper'])
    assert.deepEqual(cue(f, gun, {krug: 64}), help('tap', self), gun);
  assert.deepEqual(cue(f, 'yarnRocket', {krug: 64}), rocket(self));
  assert.deepEqual(cue(f, 'yarnRocket', {krug: 80}), rocket({warn: 'blocked'}), 'in the way, but out of its reach');
});

test('the warning separates shooter, team and both', () => {
  const f = range();
  assert.deepEqual(cue(f, 'clawShotgun', {krug: 120}), help('tap'));
  assert.deepEqual(cue(f, 'clawShotgun', {krug: 120, mate: 120}), help('tap', {warn: 'team', cover: 'stein'}));
  assert.deepEqual(cue(f, 'clawShotgun', {krug: 64, mate: 64}), help('tap', {warn: 'both', cover: 'stein'}));
});

test('rivals never change the help', () => {
  const f = range();
  assert.deepEqual(cue(f, 'clawShotgun', {krug: 120, rival: 120}), help('tap'));
  assert.deepEqual(cue(f, 'clawShotgun', {krug: 64, rival: 64}), help('tap', {warn: 'self', cover: 'stein'}));
});

test('the real shot at the stein hurts exactly those the warning names', () => {
  for (const [scene, warn] of [[{krug: 64}, 'self'], [{krug: 78}, 'self'], [{krug: 80}, undefined],
    [{krug: 120, mate: 120}, 'team']]) {
    const f = field(), {m, me, mate} = f, label = JSON.stringify(scene);
    assert.equal(cue(f, 'clawShotgun', scene).warn, warn, label);
    down(m, 'MOUSE1');
    const events = run(m, 30), burst = events.findIndex(e => e.e === 'boom' && e.weapon === 'stein');
    assert.ok(burst > 0, label + ': the shot sets off the stein');
    const hurt = c => events.findIndex(e => e.e === 'dmg' && e.catId === c.id && e.sourceId === me.id);
    assert.equal(hurt(me) > burst, warn === 'self', label + ': shooter');
    assert.equal(hurt(mate) > burst, warn === 'team', label + ': team');
    if (warn !== 'self') assert.equal(hurt(me), -1, label + ': the shooter stays unharmed');
  }
});

// ------------------------------------------------------------ walls and the barrel
test('a wall counts only within the stretch the core tests at the muzzle', () => {
  const f = range();
  assert.deepEqual(cue(f, 'yarnRocket', {wall: {gap: 52}}), rocket({warn: 'blocked'}));
  assert.deepEqual(cue(f, 'yarnRocket', {wall: {gap: 56}}), rocket());
  assert.deepEqual(cue(f, 'clawShotgun', {wall: {gap: 16}}), help('tap', {warn: 'blocked'}), 'at the barrel');
  assert.deepEqual(cue(f, 'clawShotgun', {wall: {gap: 22}}), help('tap'), 'a gun may shoot at a wall');
});

test('a ledge just below the muzzle lets the real rocket pass, a slightly higher one does not', () => {
  for (const [top, warn] of [[210, undefined], [217, 'blocked']]) {
    const f = field(), {m, me} = f, label = 'ledge up to ' + top, more = warn ? {warn} : {};
    assert.deepEqual(cue(f, 'yarnRocket', {wall: {gap: 20, top}}), rocket(more), label);
    down(m, 'MOUSE1');
    run(m, 20);
    assert.deepEqual(f.now(), {...rocket(more), charge: true}, label + ': same answer while charging');
    // Nobody lets go. A full charge goes off by itself, just as the help line says.
    const events = [], find = kind => events.find(e => e.e === kind && e.weapon === 'yarnRocket');
    for (let i = 0; !find('fire'); i++) { assert.ok(i < 80, label + ': full power fires'); events.push(...m.step()); }
    assert.equal(find('fire').power, 1);
    plain(f.now(), label + ': after the shot');
    for (let i = 0; !find('boom'); i++) { assert.ok(i < 120, label + ': the rocket lands'); events.push(...m.step()); }
    const boom = find('boom'), away = Math.hypot(boom.x - 400, boom.z - 800);
    const hurt = events.some(e => e.e === 'dmg' && e.catId === me.id);
    if (warn) assert.ok(away < 54 && hurt, `${label}: bursts at the muzzle, ${away.toFixed(1)} units away`);
    else assert.ok(away > 150 && !hurt, `${label}: flies on, ${away.toFixed(1)} units`);
  }
});

// ------------------------------------------------------------ throws, marker, plane
test('a harmless grenade gets no warning', () => {
  const f = range();
  assert.deepEqual(cue(f, 'hairball'), help('hold'), 'open ground, and no wind for a grenade');
  assert.deepEqual(cue(f, 'hairball', {krug: 100, mate: 100}), help('hold'), 'coverBlast does not know grenades');
  assert.equal(cue(f, 'clawShotgun', {krug: 100, mate: 100}).warn, 'team', 'the same stein matters to a gun');
  assert.deepEqual(cue(f, 'hairball', {wall: {gap: 30}}), help('hold', {warn: 'blocked'}));
  assert.deepEqual(cue(f, 'hairball', {wall: {gap: 30}, pitch: 1.2}), help('hold'), 'lobbed over the wall');
});

test('the laser rocket asks for its marker first', () => {
  const f = range(), wall = {gap: 40};
  assert.deepEqual(cue(f, 'laserMissile', {wall}), help('mark'));
  assert.deepEqual(cue(f, 'laserMissile', {wall, target: [900, FLOOR + 1, 800]}), help('hold', {warn: 'blocked'}));
});

test('the Tomcat Ace starts level, so looking down is no obstacle', () => {
  const f = range(), {s, me} = f, pitch = -.8;
  assert.deepEqual(cue(f, 'tomcatAce', {pitch}), help('tap'));
  assert.equal(CT.castHint(CT.aimSurface(s), me, 'tomcatAce'), 'blocked', 'the bare hint sees the floor');
  assert.equal(CT.aceLaunchRisk(s, me), false);
  assert.deepEqual(cue(f, 'tomcatAce', {pitch, wall: {gap: 40}}), help('tap', {warn: 'blocked'}));
  assert.equal(CT.aceLaunchRisk(s, me), true);
});

test('the vacuum warns if it cannot get away from its owner', () => {
  const f = range(), top = FLOOR + 180;
  assert.deepEqual(cue(f, 'roboVac'), help('tap'), 'open floor');
  assert.deepEqual(cue(f, 'roboVac', {wall: {gap: 30, top}}), help('tap', {warn: 'blocked'}));
  assert.deepEqual(cue(f, 'roboVac', {wall: {gap: 55, top}}), help('tap', {warn: 'blocked'}), 'still inside its own blast');
  assert.deepEqual(cue(f, 'roboVac', {wall: {gap: 90, top}}), help('tap'), 'the wall is far enough away');
  assert.deepEqual(cue(f, 'roboVac', {wall: {gap: 30, top: FLOOR + 40}}), help('tap'), 'it hops over a low one');
});

// ------------------------------------------------------------ when to stay silent
test('no help in other phases, for bots, on the map, in the menu and after a pause', () => {
  const f = field(), {m, s} = f, warned = help('tap', {warn: 'blocked'});
  assert.deepEqual(cue(f, 'clawShotgun', {wall: {gap: 14}}), warned);
  for (const phase of ['start', 'retreat', 'settle', 'over']) {
    s.turn.phase = phase;
    plain(f.now(), phase);
  }
  s.turn.phase = 'aim';
  const team = s.activeTeam(), {cpu, owner} = team;
  Object.assign(team, {cpu: 2, owner: null});
  plain(f.now(), 'bot');
  Object.assign(team, {cpu, owner});
  assert.deepEqual(f.now(), warned);

  down(m, 'E');
  assert.equal(f.now().target, true);
  plain(f.now(), 'map');
  up(m, 'E');
  assert.deepEqual(f.now(), warned, 'Q is still held after the map');

  down(m, 'TAB'); up(m, 'TAB');
  assert.equal(m.ui.menu, true);
  assert.deepEqual(f.now(), OFF, 'menu');
  down(m, 'TAB'); up(m, 'TAB');
  assert.deepEqual(f.now(), warned, 'Q is still held after the menu');

  m.input({pause: true});
  assert.deepEqual(f.now(), OFF, 'pause');
  m.input({pause: false});
  plain(f.now(), 'after the pause');
  run(m, 1);
  plain(f.now(), 'one tick later');
  down(m, 'Q');
  assert.deepEqual(f.now(), warned, 'a fresh Q brings it back');

  cue(f, 'yarnRocket');
  down(m, 'MOUSE1');
  run(m, 5);
  assert.deepEqual(f.now(), {...rocket(), charge: true});
  m.input({pause: true}); m.input({pause: false});
  assert.equal(s.turn.charging, true, 'the charge is only taken back with the next tick');
  plain(f.now(), 'a charge that is about to be cancelled');
  run(m, 1);
  assert.equal(s.turn.charging, false);
});

// ------------------------------------------------------------ the whole frame
test('the warning reaches the native client from a real map', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claw-aim-cue-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true, maxRetries: 3}));
  const h = new Host(dir), play = (inputs = [], steps = 0, more) => h.frame({width: 1280, height: 720, steps, inputs, ...more});
  play([], 0, {quality: 'low', init: {level: 'tavern', seed: 476, players: 2, catsPerTeam: 1}});
  const {sim} = h.match, c = sim.activeCat();
  for (let i = 0; sim.turn.phase !== 'aim'; i++) { assert.ok(i < 30, 'the turn opens'); play([], 8); }
  play([{weapon: 'clawShotgun'}], 1);
  // The stein on the table at (1248, 1218), seen from 64 units away on the side of the table's centre.
  const p = sim.level.props.find(({kind, x, z}) => kind === 'stein' && x > 1200 && z > 1200), yaw = Math.atan2(34, 81);
  Object.assign(c, {x: p.x - 64 * Math.cos(yaw), y: p.y + 9.6, z: p.z - 64 * Math.sin(yaw), yaw, pitch: 0,
    vx: 0, vy: 0, vz: 0, grounded: true, state: 'idle'});
  const {reticle} = JSON.parse(encodeLine(play([{key: 'Q', down: true}])));
  assert.deepEqual(reticle, help('tap', {warn: 'self', cover: 'stein'}));
  assert.deepEqual(play([{pause: true}]).reticle, OFF);
});

// ------------------------------------------------------------ the paw
const PAW = 'pawSwipe', IDLE = {...OFF, dot: true};
// Takes the paw through cue() and sets its scene. Cats and card lie at [ahead, beside] of the shooter, who
// looks along yaw. wall: six units thick, 12 to 18 units ahead.
function paw(f, {rival, mate, card, wall, yaw = 0} = {}) {
  const {s, me} = f;
  cue(f, PAW);
  s.coaster = null;
  for (const [c, at] of [[f.rival, rival], [f.mate, mate]])
    if (at) Object.assign(c, {x: me.x + at[0], y: me.y, z: me.z + at[1]});
  if (card) assert.ok(CT.Coaster.place(s, me.x + card[0], me.z + card[1]), 'the card lies flat');
  if (wall) { s.terrain.addBox(me.x + 14, FLOOR + 48, me.z, 4, 48, 64, 0, 0); f.walled = true; }
  me.yaw = yaw;
}
// The help with a clear view. hidden: what this screen does not see.
const meets = (f, hidden = () => false) => f.host.aimState(f.m.ui, [], hidden);

test('the paw names the nearest cat in front, otherwise the card, and nothing by distance alone', () => {
  const f = range(), {s} = f;
  for (const [scene, met] of [
    [{}],
    [{card: [30, 0]}, 'card'], [{card: [60, 0]}, 'card'], [{card: [64, 0]}],
    [{card: [-30, 0]}], [{card: [-30, 0], yaw: Math.PI}, 'card'], [{card: [60, 0], wall: true}],
    [{rival: [22, 0]}, 'rival'], [{rival: [32, 0]}], [{rival: [0, 22]}], [{rival: [28, 0], wall: true}],
    [{rival: [-22, 0]}], [{rival: [-22, 0], yaw: Math.PI}, 'rival'],
    [{mate: [22, 0]}, 'friend'], [{mate: [20, 0], rival: [24, 0]}, 'friend'], [{mate: [24, 0], rival: [20, 0]}, 'rival'],
    [{rival: [22, 0], card: [30, 0]}, 'rival'], [{mate: [22, 0], card: [30, 0]}, 'friend'],
    [{rival: [-22, 0], card: [30, 0]}, 'card'],
  ]) {
    paw(f, scene);
    const before = frozen(s) + JSON.stringify(s.coaster), label = JSON.stringify(scene);
    assert.deepEqual(meets(f), help('tap', met && {paw: met}), label);
    assert.equal(frozen(s) + JSON.stringify(s.coaster), before, label + ': looking changes nothing in the match');
  }
});

test('the real stroke meets what the help has named', () => {
  for (const [scene, met, slides] of [
    [{card: [60, 0]}, 'card', true], [{card: [64, 0]}, undefined, false],
    [{card: [60, 0], rival: [28, 0], wall: true}, undefined, false],
    [{card: [30, 0], rival: [-22, 0]}, 'card', true], [{card: [30, 0], rival: [22, 0]}, 'rival', true],
    [{mate: [20, 0], rival: [24, 0]}, 'friend', false],
  ]) {
    const f = field(), {m, s, me} = f, label = JSON.stringify(scene);
    paw(f, scene);
    assert.equal(meets(f).paw, met, label);
    down(m, 'MOUSE1');
    const events = run(m, 1), hurt = events.filter(e => e.e === 'dmg' && e.sourceId === me.id).map(e => e.catId);
    assert.ok(events.some(e => e.e === 'swipe' && e.catId === me.id), label + ': the paw strikes');
    assert.deepEqual(hurt, met === 'rival' ? [f.rival.id] : met === 'friend' ? [f.mate.id] : [], label + ': the cat');
    assert.equal(CT.Coaster.moving(s), slides, label + ': the card');
    assert.equal(meets(f).paw, undefined, label + ': after the stroke');
  }
});

test('the direction of the stroke counts: the cat without Q, and with Q the turn that is about to happen', () => {
  for (const q of [false, true]) {
    const f = field(), {m, s, me} = f;
    paw(f, {card: [-30, 0]});
    up(m, 'Q');
    assert.ok(m.input({dx: Math.PI / .004}), 'the camera goes half way round');
    assert.ok(Math.cos(m.ui.cameraYaw) < -.999);
    assert.deepEqual(meets(f), IDLE, 'the camera faces the card, the cat does not');
    if (q) {
      down(m, 'Q');
      assert.equal(me.yaw, 0, 'the turn still waits for its tick');
      assert.deepEqual(meets(f), help('tap', {paw: 'card'}));
    }
    down(m, 'MOUSE1');
    run(m, 1);
    assert.equal(CT.Coaster.moving(s), q, q ? 'the click takes the turn along' : 'the paw goes the other way');
  }
});

test('a hidden cat leaves no trace in the help of the paw', () => {
  const f = range(), unseen = o => o === f.rival;
  for (const [scene, met] of [[{}], [{card: [30, 0]}, 'card'], [{mate: [24, 0]}, 'friend']]) {
    paw(f, scene);
    const without = meets(f), label = JSON.stringify(scene);
    assert.equal(without.paw, met, label);
    paw(f, {...scene, rival: [20, 0]});
    assert.equal(CT.pawTarget(f.s, f.me), f.rival, label + ': the stroke itself would find the rival');
    assert.equal(meets(f).paw, 'rival', label + ': in plain view');
    assert.deepEqual(meets(f, unseen), without, label + ': hidden');
  }
  paw(f, {card: [30, 0]});
  assert.deepEqual(meets(f, o => o.id === undefined), help('tap'), 'a card out of sight');
  assert.deepEqual(f.now(), help('tap'), 'nothing is claimed without an answer about the view');
});

test('the paw keeps its hint without Q and stays silent outside the own aiming', () => {
  const f = field(), {m, s} = f, near = help('tap', {paw: 'card'}), walking = {...IDLE, paw: 'card'};
  const silent = label => assert.equal(meets(f).paw, undefined, label);
  paw(f, {card: [30, 0]});
  for (const phase of ['start', 'retreat', 'settle', 'over']) { s.turn.phase = phase; silent(phase); }
  s.turn.phase = 'aim';
  const team = s.activeTeam(), {cpu, owner} = team;
  Object.assign(team, {cpu: 2, owner: null});
  silent('bot');
  Object.assign(team, {cpu, owner});
  assert.deepEqual(meets(f), near);

  down(m, 'E');
  assert.equal(meets(f).target, true);
  silent('map');
  up(m, 'E');
  assert.deepEqual(meets(f), near, 'after the map');
  down(m, 'TAB'); up(m, 'TAB');
  assert.equal(m.ui.menu, true);
  assert.deepEqual(meets(f), OFF, 'arsenal');
  down(m, 'TAB'); up(m, 'TAB');
  assert.deepEqual(meets(f), near, 'after the arsenal');

  up(m, 'Q');
  assert.deepEqual(meets(f), walking, 'without Q');
  m.input({pause: true});
  assert.deepEqual(meets(f), OFF, 'pause');
  m.input({pause: false});
  assert.deepEqual(meets(f), walking, 'the card is still near after the pause');
  cue(f, 'yarnRocket');
  assert.deepEqual(meets(f), rocket(), 'only the paw talks about the card');
});

for (const tavernBill of [false, true]) test('the real pub names its card / ' + (tavernBill ? 'with the bill' : 'usual rules'), t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claw-aim-paw-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true, maxRetries: 3}));
  const h = new Host(dir), play = (inputs = [], steps = 0, more) => {
    const {inline, ...frame} = h.frame({width: 1280, height: 720, steps, inputs, ...more});
    return JSON.parse(encodeLine(frame));
  };
  const settle = ticks => { for (let i = 0; i < ticks; i += 4) play([], 4); return play(); };
  play([], 0, {quality: 'low', init: {level: 'tavern', seed: 476, players: 2, catsPerTeam: 1, crateRate: 0, tavernBill}});
  const {match: {sim}, scene: {view}} = h, me = sim.activeCat(), rival = sim.cats.find(c => c !== me), card = sim.coaster;
  assert.ok(card, 'seed 476 has its card on the bar');
  for (let i = 0; sim.turn.phase !== 'aim'; i++) { assert.ok(i < 30, 'the turn opens'); play([], 8); }
  play([{weapon: PAW}], 1);
  // East of the card the bar is free, so nothing stands between it and the camera behind the cat.
  Object.assign(me, {x: card.x + 30, y: card.y + 12, z: card.z, yaw: Math.PI, pitch: 0, vx: 0, vy: 0, vz: 0,
    grounded: false, state: 'air'});
  const walking = settle(120).reticle, near = help('tap', {paw: 'card'});
  assert.deepEqual([me.grounded, walking.aim, walking.paw], [true, false, 'card'], 'without Q');
  play([{key: 'Q', down: true}], 1);
  assert.deepEqual(settle(40).reticle, near, 'with Q');

  const spot = {x: rival.x, y: rival.y, z: rival.z}, {covered} = view;
  const look = () => { const {cats, reticle} = play(); return [cats.find(c => c.id === rival.id).covered, reticle.paw]; };
  Object.assign(rival, {x: me.x - 22, y: me.y, z: me.z});
  assert.deepEqual(look(), [false, 'rival'], 'the cat in between takes the hit');
  // Only the answer of the sight line is replaced, everything that uses it stays real.
  view.covered = (o, ...eye) => o.id === rival.id || covered(o, ...eye);
  assert.deepEqual(look(), [true, 'card'], 'a hidden rival is not given away');
  view.covered = () => true;
  assert.deepEqual(look(), [true, undefined], 'a hidden card is not promised');
  view.covered = covered;
  Object.assign(rival, spot);

  if (tavernBill) {
    assert.ok(CT.Bill.restore(sim, {serial: 1, passes: 0, owner: me.id, amount: 20, dueRound: sim.turn.round, dueTeam: me.team}));
    assert.equal(play().bill.hand, true, 'the bill has its own hint');
  }
  assert.deepEqual(play().reticle, near);
  assert.deepEqual(play([{pause: true}]).reticle, OFF);
  assert.equal(play([{pause: false}]).reticle.paw, 'card');
  play([{key: 'LeftMouseButton', down: true}], 1);
  assert.ok(CT.Coaster.moving(sim), 'the real stroke flicks the card');
});
