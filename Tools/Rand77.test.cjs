'use strict';
/* Kante, Hang und Deckung: Pfotenhieb, Wollrakete, Laserpunkt-Rakete, Streubombe und Fluchtwerkzeuge.
 * Jeder Fall ist ein echtes Duell in der ausgelieferten Simulation. Nur Gelände, Startplätze, Blickrichtung
 * und Windstille sind gestellt, alles Weitere läuft über die Eingaben eines Spielers. Geprüft werden
 * Wirkungen und Vergleiche statt fester Zahlen, damit der native Port dieselben Fälle bestehen kann. */
const test = require('node:test');
const assert = require('node:assert/strict');
const {Match} = require('../runtime/Match.cjs');
const {CT} = globalThis;

const FLOOR = 200, EDGE = 640, LANE = 800; // Bodenhöhe, x der Klippe, z der Schussbahn
const STEEP = .25, TOP = FLOOR + 64;       // Steigung des Hangs, Oberkante der Mauer
const MOUTH = 560;                         // hier beginnt die Böschung für den Tunnel

// Positiv ist fest. Alle senkrechten Flächen liegen auf dem 8er-Raster des Geländes.
const LAND = {
  open: (x, y) => FLOOR - y,
  cliff: (x, y) => Math.min(FLOOR - y, EDGE - x),
  railing: (x, y) => Math.max(LAND.cliff(x, y), Math.min(x - EDGE, EDGE + 16 - x, FLOOR + 40 - y)),
  chasm: (x, y) => Math.min(FLOOR - y, Math.max(EDGE - x, x - EDGE - 120)),
  hill: (x, y) => FLOOR + (x - 800) * STEEP - y,
  wall: (x, y) => Math.max(FLOOR - y, Math.min(x - 488, 504 - x, TOP - y)),
  bank: (x, y) => FLOOR + CT.clamp(x - MOUTH, 0, 200) * .6 - y,
};

const place = (s, c, x) => Object.assign(c, {x, y: s.terrain.topAt(x, LANE) + 12, z: LANE, vx: 0, vy: 0, vz: 0,
  state: 'air', grounded: false});

/* Zwei Katzen sehen sich auf der Bahn an, die Katze am Zug steht bei at. */
function stage(land, at, to, pitch = 0) {
  const m = new Match({level: 'backyard', seed: 11, scheme: 'mayhem', players: 2, catsPerTeam: 1, crateRate: 0,
    suddenDeath: 999}), s = m.sim;
  s.terrain.generate(LAND[land]);
  Object.assign(s.level, {props: [], fixtures: []});
  Object.assign(s.arena, {effects: [], gates: []});
  const cat = s.activeCat(), rival = s.cats.find(c => c !== cat), east = to > at;
  Object.assign(place(s, cat, at), {yaw: east ? 0 : Math.PI, pitch});
  Object.assign(place(s, rival, to), {yaw: east ? Math.PI : 0, pitch});
  const st = {m, s, cat, rival, log: []};
  ready(st, cat);
  return st;
}

function run(st, ticks, held) {
  for (let i = 0; i < ticks; i++) st.log.push(...st.m.step({held}));
}
const act = (st, action) => st.log.push(...st.m.step({actions: [action]}));

/* Bis zum Zug dieser Katze warten, dann ist es windstill. */
function ready(st, cat) {
  const {turn} = st.s;
  for (let i = 0; turn.phase !== 'aim' || turn.catId !== cat.id; i++) {
    assert.ok(i < 1200 && turn.phase !== 'over', 'der Zug beginnt');
    run(st, 1);
  }
  turn.wind = [0, 0];
  for (const c of st.s.cats) stands(c);
}

const hold = power => Math.round(power * CT.CHARGE_SECONDS * 60); // Ladezeit in ganzen Ticks

/* Wie am Spieltisch: auswählen, Ziel markieren, drücken, loslassen. */
function use(st, id, {power = 1, target} = {}) {
  const {kind} = CT.WEAPONS[id], from = st.log.length;
  act(st, {a: 'select', w: id});
  assert.equal(st.s.turn.weapon, id, id + ' ist ausgewählt');
  if (target) act(st, {a: 'target', x: target[0], y: target[1], z: target[2]});
  if (kind !== 'target') act(st, {a: 'fireDown'});
  if (kind === 'power') {
    run(st, hold(power) - 1);
    act(st, {a: 'fireUp'}); // volle Ladung löst schon von selbst aus
  }
  assert.ok(st.log.slice(from).some(e => e.e === 'fire' && e.weapon === id), id + ' löst aus');
}

const preview = ({s, cat}, id, power) =>
  s.traceShot(cat, id, cat.yaw, cat.pitch, hold(power) / (60 * CT.CHARGE_SECONDS), s.turn.fuse, null);
const events = (st, name, match) =>
  st.log.filter(e => e.e === name && Object.entries(match).every(([k, v]) => e[k] === v));
const loss = (st, c) => events(st, 'dmg', {catId: c.id}).reduce((sum, e) => sum + e.loss, 0);

function stands(c) {
  assert.ok(c.alive && c.grounded, c.name + ' steht auf festem Boden');
}
function drowned(st, c, by) {
  const falls = events(st, 'drown', {catId: c.id});
  assert.equal(falls.length, 1, c.name + ' fällt genau einmal ins Wasser');
  assert.equal(c.alive, false);
  assert.equal(falls[0].sourceId, by?.id, by ? 'der Sturz zählt für ' + by.name : 'ein Sturz ohne fremde Hilfe');
}
function boom(st, weapon) {
  const booms = events(st, 'boom', {weapon});
  assert.equal(booms.length, 1, weapon + ' explodiert genau einmal');
  return booms[0];
}

// ------------------------------------------------------------ Pfotenhieb
function swipe(land, at, to) {
  const st = stage(land, at, to), {x} = st.cat;
  use(st, 'pawSwipe');
  run(st, 150);
  const hit = loss(st, st.rival);
  assert.ok(hit > 0 && hit <= 3, `nur ein Stups, ${hit} LP`);
  assert.equal(st.cat.x, x, 'der Angreifer bleibt stehen');
  return {...st, shift: Math.abs(st.rival.x - to)};
}

test('Pfotenhieb an der Kante: wirft ins Wasser und entscheidet das Duell, weiter innen nicht', () => {
  const brink = swipe('cliff', EDGE - 36, EDGE - 12);
  drowned(brink, brink.rival, brink.cat);
  run(brink, 450);
  assert.deepEqual([brink.s.turn.phase, brink.s.turn.winner], ['over', brink.cat.team]);

  const inland = swipe('cliff', EDGE - 69, EDGE - 45);
  stands(inland.rival);
  assert.ok(inland.shift > 5 && inland.rival.x < EDGE, `verschoben um ${inland.shift.toFixed(1)}`);
});

test('Pfotenhieb am Hang: bergab weiter als eben, bergauf kürzer, überall sanft', t => {
  const [up, level, down] = [['hill', 824], ['open', 824], ['hill', 776]].map(([land, to]) => {
    const st = swipe(land, 800, to);
    stands(st.rival);
    return st.shift;
  });
  t.diagnostic(`bergauf ${up.toFixed(1)}, eben ${level.toFixed(1)}, bergab ${down.toFixed(1)}`);
  assert.ok(up > 3 && level > up + 2 && down > level + 2, 'die Neigung bestimmt die Weite');
  assert.ok(down < 60, 'auch bergab kein Katapult');
});

test('Pfotenhieb mit Deckung: ein Geländer hält die Katze am selben Platz auf der Insel', () => {
  const {rival} = swipe('railing', EDGE - 36, EDGE - 12);
  stands(rival);
  assert.ok(rival.x < EDGE, 'vor dem Geländer');
});

// ------------------------------------------------------------ Wollrakete
test('Wollrakete an der Kante: Direkttreffer schadet und schleudert ins Wasser', () => {
  const st = stage('cliff', EDGE - 162, EDGE - 12);
  use(st, 'yarnRocket');
  run(st, 240);
  boom(st, 'yarnRocket');
  assert.ok(loss(st, st.rival) > 10);
  assert.equal(loss(st, st.cat), 0, 'der Schütze steht weit genug weg');
  drowned(st, st.rival, st.cat);
});

test('Wollrakete am Hang: trifft in beide Richtungen, bergab fliegt das Ziel weiter', t => {
  const [up, down] = [1, -1].map(side => {
    const to = 800 + side * 150, st = stage('hill', 800, to, side * Math.atan(STEEP));
    use(st, 'yarnRocket');
    run(st, 240);
    assert.ok(Math.abs(boom(st, 'yarnRocket').x - to) < 20, 'explodiert an der Katze');
    assert.ok(loss(st, st.rival) >= CT.WEAPONS.yarnRocket.boom[1] / 2, 'voller Treffer');
    stands(st.rival);
    return side * (st.rival.x - to);
  });
  t.diagnostic(`bergauf ${up.toFixed(1)}, bergab ${down.toFixed(1)}`);
  assert.ok(up > 20 && down > up);
});

test('Wollrakete gegen Deckung: die Mauer schützt einmal, durch das Loch trifft der nächste Schuss', () => {
  const st = stage('wall', 400, 600, .03), {cat, rival} = st;
  use(st, 'yarnRocket');
  run(st, 60);
  assert.ok(Math.abs(boom(st, 'yarnRocket').x - 488) < 8, 'Einschlag an der Mauer');
  assert.deepEqual([loss(st, rival), loss(st, cat)], [0, 0]);
  ready(st, rival);
  use(st, 'skip');
  ready(st, cat);
  use(st, 'yarnRocket');
  run(st, 60);
  assert.ok(loss(st, rival) > 10, 'die Deckung ist verbraucht');
});

// ------------------------------------------------------------ Laserpunkt-Rakete
test('Lenkwaffe an der Kante: die Seite des Laserpunkts entscheidet über Land oder Wasser', () => {
  const [inner, outer] = [-20, 20].map(offset => {
    const to = EDGE - 32, st = stage('cliff', to - 300, to), dot = to + offset;
    use(st, 'laserMissile', {target: [dot, FLOOR + 1, LANE]});
    run(st, 240);
    assert.ok(Math.abs(boom(st, 'laserMissile').x - dot) < 10, 'explodiert am Laserpunkt');
    assert.ok(loss(st, st.rival) > 0);
    return st;
  });
  drowned(inner, inner.rival, inner.cat);
  stands(outer.rival);
  assert.ok(outer.rival.x < EDGE - 32, 'nach innen geschoben');
});

test('Lenkwaffe am Hang: findet den Punkt bergauf und bergab, wo der gerade Schuss verfehlt', () => {
  for (const to of [1050, 550]) {
    const st = stage('hill', 800, to), {x, y, z} = st.rival;
    use(st, 'laserMissile', {target: [x, y, z]});
    run(st, 120);
    const hit = boom(st, 'laserMissile');
    assert.ok(Math.hypot(hit.x - x, hit.y - y, hit.z - z) < 20, 'explodiert am Ziel');
    assert.ok(loss(st, st.rival) > 0);

    const plain = stage('hill', 800, to);
    use(plain, 'yarnRocket');
    run(plain, 120);
    assert.equal(loss(plain, plain.rival), 0, 'gleiche Haltung ohne Lenkung');
  }
});

test('Lenkwaffe gegen Deckung: flach hält die Mauer, der hohe Bogen kommt darüber', () => {
  const [low, high] = [0, 1.1].map(pitch => {
    const st = stage('wall', 400, 600, pitch), {x, y, z} = st.rival;
    use(st, 'laserMissile', {target: [x, y, z]});
    run(st, 120);
    return {x: boom(st, 'laserMissile').x, loss: loss(st, st.rival)};
  });
  assert.ok(low.x < 504 && low.loss === 0, 'flach: Einschlag vor oder in der Mauer');
  assert.ok(high.x > 504 && high.loss > 0, 'hoch: Treffer dahinter');
});

// ------------------------------------------------------------ Streubombe
/* Jede Minibombe endet in genau einer Explosion oder im Wasser. Ihre Richtung ist gewürfelt und bleibt offen. */
function scatter(st, power) {
  use(st, 'catnipCluster', {power});
  run(st, 480);
  const main = boom(st, 'catnipCluster'), weapon = 'catnipBomblet';
  const ashore = events(st, 'boom', {weapon}).length, sunk = events(st, 'splash', {weapon}).length;
  assert.equal(ashore + sunk, CT.PROJ.catnipCluster.cluster, `${ashore} an Land, ${sunk} im Wasser`);
  return main;
}

test('Streubombe an der Kante: die Hauptladung landseitig schiebt ins Wasser', () => {
  const st = stage('cliff', 200, EDGE - 12, .5), {cat, rival} = st, end = preview(st, 'catnipCluster', .25);
  assert.ok(end.result === 'boom' && end.x < EDGE - 10, 'der Probewurf bleibt auf der Ebene');
  cat.x += rival.x - 20 - end.x; // gleicher Wurf, Ende 20 Einheiten vor dem Ziel
  assert.ok(scatter(st, .25).x < rival.x, 'explodiert auf der Landseite');
  assert.ok(loss(st, rival) > 0);
  drowned(st, rival, cat);
});

test('Streubombe am Hang: bergab rollt derselbe Wurf deutlich weiter', t => {
  const [up, down] = [1300, 300].map(to => Math.abs(scatter(stage('hill', 800, to, .5), .25).x - 800));
  t.diagnostic(`bergauf ${up.toFixed(1)}, bergab ${down.toFixed(1)}`);
  assert.ok(up > 40 && down > up * 1.3);
});

test('Streubombe gegen Deckung: trifft hinter der Mauer, wo keine Schusslinie hinführt', () => {
  const st = stage('wall', 400, 1000, 1.1), {s, cat, rival} = st, end = preview(st, 'catnipCluster', .3);
  assert.equal(end.result, 'boom');
  place(s, rival, end.x);
  run(st, 30);
  stands(rival);
  const block = s.terrain.rayCast([cat.x, cat.y + 4, LANE], [1, 0, 0], rival.x - cat.x);
  assert.ok(block && block.x < 504, 'die Mauer verdeckt das Ziel');
  assert.ok(scatter(st, .3).x > 504, 'über die Mauer');
  assert.ok(loss(st, rival) > 0);
});

// ------------------------------------------------------------ Flucht
const stock = ({s, cat}, id) => s.teams[cat.team].ammo[id];

test('Flucht an der Kante: der Fauch-Jet überquert die Schlucht, in der derselbe Lauf endet', () => {
  const walk = stage('chasm', EDGE - 50, 1200);
  run(walk, 180, {fwd: true});
  drowned(walk, walk.cat);

  const st = stage('chasm', EDGE - 50, 1200), {s, cat} = st, {hp} = cat, before = stock(st, 'jetpack');
  act(st, {a: 'select', w: 'jetpack'});
  assert.equal(s.turn.weapon, 'jetpack');
  act(st, {a: 'fireDown'});
  const jets = () => st.log.filter(e => e.e === 'fire' && e.weapon === 'jetpack').length;
  assert.deepEqual([st.m.snapshot().turn.jetReady, jets(), stock(st, 'jetpack')], [true, 0, before]);
  run(st, 1, {fwd: true, jumpHeld: true});
  assert.deepEqual([jets(), stock(st, 'jetpack')], [1, before - 1], 'erster Schub startet den Jet');
  run(st, 23, {fwd: true, jumpHeld: true});
  run(st, 150, {fwd: true});
  stands(cat);
  assert.ok(cat.x > EDGE + 120, 'drüben gelandet');
  assert.equal(jets(), 1, 'kein zweiter Start');
  assert.deepEqual([cat.hp, stock(st, 'jetpack')], [hp, before - 1]);
  assert.equal(s.turn.phase, 'aim', 'der Zug geht weiter');
});

test('Flucht in Deckung: hinter die Mauer teleportiert verfehlt die Rakete, die sonst trifft', () => {
  const underFire = escape => {
    const st = stage('wall', 560, 760, .03);
    escape?.(st);
    use(st, 'skip');
    ready(st, st.rival);
    use(st, 'yarnRocket');
    run(st, 60);
    return {x: boom(st, 'yarnRocket').x, loss: loss(st, st.cat)};
  };
  assert.ok(underFire().loss > 10, 'ohne Flucht getroffen');
  const safe = underFire(st => {
    const before = stock(st, 'teleport');
    use(st, 'teleport', {target: [420, FLOOR + 1, LANE]});
    run(st, 30);
    stands(st.cat);
    assert.ok(Math.abs(st.cat.x - 420) < 3, 'steht am markierten Platz');
    assert.equal(stock(st, 'teleport'), before - 1);
    assert.equal(st.s.turn.phase, 'aim', 'der Zug geht weiter');
  });
  assert.ok(safe.x > 488 && safe.loss === 0, 'die Mauer fängt den Schuss ab');
});

test('Flucht am Hang: der Kratztunnel führt unverletzt unter ein festes Dach', () => {
  const st = stage('bank', MOUTH - 30, 1000), {s, cat} = st, {x, hp} = cat, {terrain} = s;
  assert.ok(terrain.solid(MOUTH + 40, FLOOR + 9, LANE), 'vorher massiv');
  use(st, 'scratchDig');
  run(st, 246);
  stands(cat);
  assert.ok(cat.x > x + 100, 'tief im Hang');
  assert.equal(cat.hp, hp);
  assert.ok(!terrain.solid(MOUTH + 40, FLOOR + 9, LANE), 'der Gang ist offen');
  assert.ok(terrain.topAt(cat.x, LANE) > cat.y + 30, 'mit Erde darüber');
});
