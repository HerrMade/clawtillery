'use strict';
/* Clawtillery - weapon audit (plan chapters 3 and 9.1).
 *
 *   node Tools/WeaponAudit.cjs            prints the matrix of all weapons as Markdown
 *   node Tools/WeaponAudit.cjs --ki=24    also plays 24 bot turns and counts the weapons they fire
 *
 * Every figure for range, damage, knockback and explosions is measured by firing the weapon in the
 * real simulation on a flat test range. Stock, unlock round and crates come from the live rules.
 * Nothing is copied from the weapon table by hand, so a rebalanced weapon shows its new values.
 * WeaponAll.test.cjs uses the same range and the same scenes. */
const fs = require('node:fs');
const path = require('node:path');
const {Match} = require('../runtime/Match.cjs');
const {CT} = globalThis;

const DT = 1 / 60, HP = 1000;
const FLOOR = 200, LANE = 800; // height of the flat floor, z of the firing lane
const FROM = 404;              // x of the shooter. With a rival 24 units away a wall fits on the voxel grid
const NEAR_EDGE = 60, EDGE = 1480; // long distances are measured across the whole map

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const spot = (x, z) => ({x, y: FLOOR + 12, z, vx: 0, vy: 0, vz: 0, state: 'air', grounded: false});
const motion = c => ({x: c.x, y: c.y, z: c.z, vx: c.vx, vy: c.vy, vz: c.vz, grounded: c.grounded});
const speed = m => Math.hypot(m.vx, m.vy, m.vz);
const sum = list => list.reduce((a, b) => a + b, 0);

/* One reusable match. reset() restores the floor and starts a regular new turn. */
class Lab {
  constructor() {
    this.match = new Match({level: 'backyard', seed: 11, scheme: 'mayhem', players: 2, catsPerTeam: 2,
      crateRate: 0, suddenDeath: 999});
    const s = this.sim = this.match.sim;
    Object.assign(s.level, {props: [], fixtures: []});
    s.terrain.generate((x, y) => FLOOR - y);
    this.floor = s.terrain.d.slice();
  }

  /* d: distance of the victim straight ahead, null parks it out of the way.
   * friendly: the victim is a team mate. mate: place of the second rival relative to the first. */
  reset({from = FROM, d = null, friendly = false, mate = null, pitch = 0} = {}) {
    const s = this.sim, {terrain, turn} = s;
    terrain.d.set(this.floor);
    terrain.carton.clear();
    terrain.version++;
    Object.assign(s, {objs: [], events: [], broken: [], pendingBreaks: [], lastBoom: -10, exchange: null,
      retort: null, _deferBoom: null});
    Object.assign(s.arena, {effects: [], gates: []});
    s.grudges.clear();
    turn.waterLevel = s.level.waterLevel;
    for (const c of s.cats) Object.assign(c, {hp: HP, alive: true, yaw: 0, pitch: 0, fuel: 0, thrust: [0, 0, 0],
      wedgeT: 0, wedged: false, digT: 0, ice: 0, dizzy: 0, scaredT: 0, moved: false, box: false, charm: false,
      zoom: false, diving: false, exitGate: false, mintRound: undefined, swapRound: undefined, jumpAt: undefined,
      flipLaunchY: undefined, lureStep: undefined, knockSource: undefined, rope: null, ropeHooks: 0});
    for (const t of s.teams) { t.ammo = {...t.setAmmo}; t.freshLoot = []; }
    s._nextTurn();
    turn.wind = [0, 0];

    const cat = this.cat = s.activeCat();
    const friend = s.cats.find(c => c.team === cat.team && c !== cat);
    const [foe, spare] = s.cats.filter(c => c.team !== cat.team);
    Object.assign(friend, spot(200, 200));
    Object.assign(foe, spot(1400, 200));
    Object.assign(spare, spot(1400, 1400));
    Object.assign(cat, spot(from, LANE), {pitch});
    this.spare = spare;
    this.victim = friendly ? friend : foe;
    if (d !== null) Object.assign(this.victim, spot(from + d, LANE));
    if (mate) Object.assign(spare, spot(from + d + mate[0], LANE + mate[1]));

    this.begin();
    for (let i = 0; turn.phase !== 'aim'; i++) {
      if (i > 300) throw new Error('Der Zug beginnt nicht');
      this.step();
    }
    this.run(30);
    if (!cat.grounded) throw new Error('Der Schütze steht nicht auf dem Boden');
    this.begin();
  }

  /* Start of a measurement. */
  begin() {
    const {cat, victim} = this;
    Object.assign(this, {log: [], track: [], tick: 0, travel: 0, drift: 0, shift: 0,
      kick: {speed: 0, x: 0, y: 0, z: 0}, origin: motion(cat), start: motion(victim), last: motion(victim)});
  }

  step(input) {
    const events = this.match.step(input), {sim: s, cat, last, origin} = this;
    const now = motion(this.victim);
    this.tick++;
    for (const e of events) this.log.push({...e, tick: this.tick});
    this.track.push(now);
    this.shift = Math.max(this.shift, flat(now, this.start));
    // The strongest single shove. Free fall gains 8 per tick, a landing or a bounce only loses speed.
    const x = now.vx - last.vx, y = now.vy - last.vy, z = now.vz - last.vz, change = Math.hypot(x, y, z);
    if (!now.grounded && change > 12 && speed(now) > speed(last) && change > this.kick.speed)
      this.kick = {speed: change, x, y, z};
    this.last = now;
    this.drift = Math.max(this.drift, flat(cat, origin));
    for (const o of [...s.objs, ...s.arena.effects])
      if (o.owner === cat.id) this.travel = Math.max(this.travel, flat(o, origin));
    return events;
  }

  /* Let time pass, at most until the next cat is up. */
  run(ticks, held) {
    const {turn} = this.sim, id = turn.catId;
    for (let i = 0; i < ticks && turn.catId === id && turn.phase !== 'over'; i++) this.step({held});
  }
}

/* How each weapon is used. The victim stands d units straight ahead.
 * aim: search the pitch of a direct hit. lob: throw first in the preview, the victim waits at the landing spot.
 * target: where to click, otherwise the victim. ticks: observation after the trigger, held: keys meanwhile. */
const ahead = (dx, dz = 0, y = FLOOR + 1) => ({cat}) => [cat.x + dx, y, cat.z + dz];
const LOB = {lob: true, pitch: .5, power: .4, ticks: 420}; // bomblets must not fly off the map
const AWAY = {back: true};
const SCENES = {
  hoover: {d: 120, ticks: 120},
  mintMist: {d: 220},
  wool: {d: 150, ticks: 240},
  hideBox: {},
  dot: {d: 200, target: ahead(100), ticks: 150},
  life: {},
  flap: {target: ahead(300, 200)},
  bigPaw: {d: 200, ticks: 180},
  zoomies: {},
  yarnRocket: {d: 150, aim: true, ticks: 180},
  laserMissile: {d: 300, ticks: 300},
  tomcatAce: {d: 110, ticks: 180},
  fishbone: {d: 150, aim: true, ticks: 240},
  hairball: LOB,
  catnipCluster: LOB,
  saintBell: LOB,
  sardineSwarm: {d: 260, aim: true, ticks: 240},
  milkBomb: LOB,
  clawShotgun: {d: 150, presses: 2, ticks: 120},
  alleySMG: {d: 150, ticks: 150},
  pawSwipe: {d: 24, ticks: 150},
  blowDryer: {d: 60, ticks: 150},
  mouseTrap: {d: 50, held: AWAY, ticks: 240},
  tunaTnt: {d: 50, held: AWAY, ticks: 380},
  roboVac: {d: 120, ticks: 240},
  fishStrike: {d: 300, ticks: 180},
  sunbeam: {d: 300, ticks: 150},
  teleport: {target: ahead(300, 200)},
  yarnSwing: {pitch: -.3, ticks: 5},
  jetpack: {held: {jumpHeld: true}, ticks: 40},
  plank: {target: ahead(120, 0, FLOOR + 30)},
  scratchDig: {pitch: -.5, ticks: 200},
  skip: {ticks: 120},
  slugger: {d: 30, ticks: 150},
  flamethrower: {d: 80, ticks: 90},
  sniper: {d: 500, ticks: 90},
  iceCannon: {d: 200, ticks: 90},
  hound: {d: 150, ticks: 240},
  litter: {d: 150, aim: true, ticks: 240},
  tsunami: {d: 200, water: 150, ticks: 260},
  meteorStorm: {d: 300, ticks: 260},
  trojan: {d: 140, ticks: 240},
  chainTuna: {d: 200, aim: true, ticks: 240},
  deflector: {d: 200, ticks: 10},
  thunder: {d: 200, mate: [0, 100], ticks: 150},
  magnet: {d: 600, target: ahead(300, 80), ticks: 10},
  parachute: {ticks: 10},
  kamikaze: {d: 150, ticks: 150},
  nova: {d: 250, target: ahead(190), ticks: 180},
  royalClaw: {d: 250, ticks: 180},
  ufo: {d: 250, ticks: 420},
  disco: {d: 200, ticks: 270},
  luckyCat: {d: 250, ticks: 360},
  swap: {d: 250, ticks: 60},
  purrwave: {d: 200, ticks: 200},
  mamaHam: {d: 250, ticks: 330},
  midnight: {d: 250, ticks: 200},
};

function directPitch(lab, id, power) {
  const {sim: s, cat: c, victim: v} = lab;
  let best = 0, miss = Infinity;
  for (let pitch = -.1; pitch < .5; pitch += .01) {
    const p = s.traceShot(c, id, c.yaw, pitch, power, s.turn.fuse, null);
    const gap = Math.hypot(p.x - v.x, p.y - v.y, p.z - v.z);
    if (p.result === 'boom' && gap < miss) { miss = gap; best = pitch; }
    if (miss < 12) break; // contact with the cat
  }
  return best;
}

/* Fire a weapon the way a player does: select, aim, click or charge. Options override the scene.
 * wall puts thin cover between shooter and victim, solo removes the victim, stock is the ammo before the shot. */
function use(lab, id, options = {}) {
  const info = CT.WEAPONS[id];
  const o = {ticks: info.utility ? 60 : 360, power: 1, stock: 2, ...SCENES[id], ...options};
  if (o.solo) Object.assign(o, {d: null, mate: null, aim: false, lob: false});
  lab.reset(o);
  const {sim: s, cat, victim} = lab, {turn} = s, {ammo} = s.teams[cat.team];
  ammo[id] = o.stock;
  if (o.water) turn.waterLevel = o.water;
  lab.step({actions: [{a: 'select', w: id}]});
  if (turn.weapon !== id) throw new Error(id + ' lässt sich nicht auswählen');
  // The charge grows by whole ticks. Preview and shot use the same step.
  const hold = Math.round(o.power * CT.CHARGE_SECONDS / DT), power = Math.min(1, hold * DT / CT.CHARGE_SECONDS);
  if (o.lob) {
    const p = s.traceShot(cat, id, cat.yaw, cat.pitch, power, turn.fuse, null);
    Object.assign(victim, spot(p.x, p.z));
    lab.run(30);
  } else if (o.aim) cat.pitch = directPitch(lab, id, power);
  if (o.wall) s.terrain.addBox(Math.round((cat.x + victim.x) / 16) * 8, FLOOR + 48, LANE, 2, 56, 120, 0, 0);

  lab.begin();
  const target = o.target ? o.target(lab) : [victim.x, info.needsTarget ? victim.y : FLOOR + 1, victim.z];
  const press = {actions: [{a: 'fireDown'}]};
  // The range measures a real take-off, including tests which sample the stock on the first tick.
  if (id === 'jetpack') press.held = o.held;
  const fires = () => lab.log.filter(e => e.e === 'fire' && e.weapon === id);
  if (info.kind === 'target' || info.needsTarget)
    lab.step({actions: [{a: 'target', x: target[0], y: target[1], z: target[2]}]});
  if (info.kind === 'instant') for (let i = 0; i < (o.presses || 1); i++) lab.step(press);
  if (info.kind === 'power') {
    lab.step(press);
    // A full charge goes off on its own, everything below needs the release.
    for (let i = 1; i < (o.power < 1 ? hold : hold + 5) && !fires().length; i++) lab.step();
    if (!fires().length) lab.step({actions: [{a: 'fireUp'}]});
  }
  const left = ammo[id], {phase} = turn;
  lab.run(o.ticks, o.held);
  const {log, track, kick, shift, travel, drift, origin, start, spare} = lab;
  return {id, info, cat, victim, spare, target, stock: o.stock, left, phase, log, track, kick, shift, travel, drift,
    origin, start, fires: fires(), booms: log.filter(e => e.e === 'boom' && e.weapon),
    loss: log.filter(e => e.e === 'dmg' && e.catId === victim.id).map(e => e.loss)};
}

// ------------------------------------------------------------ range
const REACH = new Set(['pawSwipe', 'slugger', 'blowDryer', 'flamethrower', 'clawShotgun', 'alleySMG', 'iceCannon',
  'sniper', 'hoover']);
const SELF = new Set(['hideBox', 'life', 'zoomies', 'deflector', 'parachute', 'skip']);
const CARRIED = new Set(['kamikaze', 'jetpack', 'scratchDig']); // the cat itself covers the distance

/* Greatest distance at which a real attack still affects a rival straight ahead, to one unit. */
function measureReach(lab, id) {
  const hits = d => {
    const r = use(lab, id, {from: NEAR_EDGE, d, ticks: 75});
    return r.loss.length > 0 || r.kick.speed > 0;
  };
  let near = 20, far = EDGE;
  if (!hits(near)) return 0;
  if (hits(far)) return EDGE;
  while (far - near > 1) {
    const d = (near + far) / 2;
    if (hits(d)) near = d; else far = d;
  }
  return near;
}

function arcRange(lab, id) {
  lab.reset({from: NEAR_EDGE});
  const {sim: s, cat: c} = lab, info = CT.WEAPONS[id];
  const shoot = (pitch, target) => s.traceShot(c, id, 0, pitch, 1, s.turn.fuse, target);
  if (info.needsTarget) {
    for (let d = EDGE; d > 0; d -= 20) {
      const p = shoot(.3, [c.x + d, FLOOR + 1, LANE]);
      if (p.result === 'boom' && Math.abs(p.x - c.x - d) < info.boom[0]) return d;
    }
    return 0;
  }
  let best = 0;
  for (let pitch = .1; pitch < 1.3; pitch += .05) best = Math.max(best, shoot(pitch, null).x - c.x);
  return Math.min(best, EDGE);
}

function travelRange(lab, id) {
  const jet = id === 'jetpack';
  const r = use(lab, id, {solo: true, from: NEAR_EDGE, pitch: 0, ticks: jet ? 300 : 640,
    held: jet ? {fwd: true, jumpHeld: true} : undefined});
  return Math.min(CARRIED.has(id) ? r.drift : r.travel, EDGE);
}

function ropeRange() {
  const cat = {x: 0, y: 0, z: 0}, size = {W: 1e5, H: 1e5, D: 1e5};
  let best = 0;
  for (let wall = 20; wall < 2000; wall += 5)
    if (CT.ropeAnchor({...size, solid: x => x >= wall}, cat, [1, 0, 0])) best = wall;
  return best;
}

function waveHeight() {
  let y = 0;
  while (y < 1000 && CT.Arsenal.wave.speed({alive: true, hp: 1, y}, 0) > 0) y++;
  return y - 1;
}

function rangeText(lab, id) {
  const {kind} = CT.WEAPONS[id], units = d => d >= EDGE ? `≥ ${EDGE} (Kartenrand)` : '≈ ' + Math.round(d);
  if (SELF.has(id)) return 'selbst';
  if (id === 'yarnSwing') return 'Seil ' + units(ropeRange());
  if (id === 'tsunami') return `ganze Karte, bis ${waveHeight()} über Wasser`;
  if (kind === 'target') return 'ganze Karte (Zielklick)';
  if (REACH.has(id)) return 'Treffer ' + units(measureReach(lab, id));
  if (kind === 'power') return 'Flug ' + units(arcRange(lab, id));
  return 'Weg ' + units(travelRange(lab, id));
}

// ------------------------------------------------------------ rules and AI
const amount = n => n < 0 ? '∞' : String(n);
const crateOf = id => Object.keys(CT.SUPPLIES).find(type => CT.SUPPLIES[type].items.includes(id));
const unlockRound = id => CT.unlockRound({scheme: CT.SCHEMES.standard,
  cfg: {scheme: 'standard', mode: 'classic', catsPerTeam: 4}}, id);

// The bot keeps its rating of crates and its weapon choice inside the planner, so read the source.
const aiSource = fs.readFileSync(path.join(__dirname, '../runtime/core/ai.js'), 'utf8').replace(/^\s*\/\/.*$/gm, '');
const crateWorth = type => aiSource.match(/worth\s*=\s*\{([^}]*)\}/)?.[1].match(new RegExp(type + '\\s*:\\s*(\\d+)'))?.[1];
const aiMentions = id => (aiSource.match(new RegExp(`(['"\`])${id}\\1`, 'g')) || []).length;

function crateText(id) {
  const type = crateOf(id);
  if (!type) return 'keine Kiste';
  const {name, items} = CT.SUPPLIES[type];
  return `${name}, KI-Wert ${crateWorth(type) ?? 'unbekannt'}, 1 von ${items.length}`;
}

function aiText(id, played) {
  const n = aiMentions(id), signed = v => (v > 0 ? '+' : '') + v;
  const taste = Object.entries(CT.AI.PERSONAS).filter(([, p]) => p.pref?.[id])
    .map(([name, p]) => name + ' ' + signed(p.pref[id]));
  return [n ? `ja (${n} Codestellen)` : 'nein', ...(taste.length ? ['Vorliebe ' + taste.join(', ')] : []),
    ...(played ? [`Botspiel ${played[id] || 0}×`] : [])].join('; ');
}

/* Weapons that bots really fire in a match of their own. */
function botUse(turns) {
  const m = new Match({level: 'backyard', seed: 11, scheme: 'mayhem', players: 2, catsPerTeam: 4, bots: 2});
  const used = {};
  for (let n = 0, i = 0; n <= turns && i < turns * 5400 && m.sim.turn.phase !== 'over'; i++)
    for (const e of m.step()) {
      if (e.e === 'turn') n++;
      if (e.e === 'fire') used[e.weapon] = (used[e.weapon] || 0) + 1;
    }
  return used;
}

// ------------------------------------------------------------ matrix
const COLUMNS = ['#', 'ID', 'Waffe', 'Reichweite', 'Schaden', 'Rückstoß', 'Explosion', 'Munition', 'Freischaltrunde',
  'Kistenwert', 'KI-Nutzung', 'Freundtreffer', 'Deckung'];

function damageText({loss}) {
  if (!loss.length) return 'keiner';
  return loss.length === 1 ? String(loss[0]) : loss.join('+') + ' = ' + sum(loss);
}

function boomText({booms, info}) {
  const groups = new Map();
  for (const b of booms) {
    const key = (b.weapon in CT.WEAPONS ? '' : b.weapon + ' ') + 'r' + b.r;
    groups.set(key, (groups.get(key) || 0) + 1);
  }
  if (!groups.size) return 'keine';
  return [...groups].map(([key, n]) => `${n}× ${key}`).join(', ') + (info.boom ? `, max. ${info.boom[1]}` : '');
}

function coverText(open, covered) {
  const [a, b] = [open, covered].map(r => sum(r.loss));
  if (!a) return '–';
  return !b ? 'schützt' : b < a ? `dämpft (${b} statt ${a})` : 'schützt nicht';
}

function row(lab, id, i, played, problems) {
  const info = CT.WEAPONS[id], open = use(lab, id);
  if (!open.fires.length) problems.push(id + ': hat nicht gefeuert');
  const spent = open.stock - open.left;
  if (spent !== (id === 'skip' ? 0 : 1)) problems.push(`${id}: Verbrauch ${spent}`);
  const harmful = open.loss.length > 0;
  const friend = harmful && sum(use(lab, id, {friendly: true}).loss);
  const covered = harmful && use(lab, id, {wall: true});
  const start = scheme => amount(CT.startAmmo({scheme})[id]);
  return [i + 1, id, info.name, rangeText(lab, id), damageText(open),
    open.kick.speed ? `${Math.round(open.kick.speed)}/s, ${Math.round(open.shift)} weit` : 'keiner',
    boomText(open), `Standard ${start('standard')}, Chaos ${start('mayhem')}, Verbrauch ${spent}`,
    unlockRound(id) + (info.goldOnly ? ' (nur Goldkiste)' : ''), crateText(id), aiText(id, played),
    !harmful ? '–' : friend ? `ja (${friend})` : 'nein', harmful ? coverText(open, covered) : '–'].map(String);
}

function audit(lab = new Lab(), played = null) {
  const problems = [];
  const rows = CT.WEAPON_ORDER.map((id, i) => {
    try {
      return row(lab, id, i, played, problems);
    } catch (error) {
      problems.push(`${id}: ${error.message}`);
      return [String(i + 1), id, CT.WEAPONS[id].name, ...COLUMNS.slice(3).map(() => 'FEHLER')];
    }
  });
  return {rows, problems, idle: CT.WEAPON_ORDER.filter(id => !aiMentions(id))};
}

function render({rows, problems, idle}) {
  const line = cells => '| ' + cells.map(c => String(c).replace(/\|/g, '/')).join(' | ') + ' |';
  return ['# Clawtillery: Waffenmatrix', '',
    `${rows.length} Waffen, jede in der echten Simulation auf ebenem Boden abgefeuert.`, '',
    line(COLUMNS), line(COLUMNS.map(() => '---')), ...rows.map(line), '',
    '- **Reichweite** in Spieleinheiten. Treffer: größter Abstand mit Wirkung. Flug: weitester Wurf bei voller Kraft. Weg: Strecke des Geräts oder der Katze ohne Gegner.',
    '- **Schaden**: gemessene Lebenspunkte des Ziels in der Testszene, einschließlich Mehrfachtreffer und Sturz.',
    '- **Rückstoß**: stärkster einzelner Stoß auf das Ziel und dessen größte waagrechte Entfernung vom Startpunkt.',
    '- **Freischaltrunde** gilt für das Standardset, im Totalen Chaos ist alles ab Runde 1 frei.',
    '- **Kistenwert**: Kistenart, Bewertung durch die KI und Zahl der möglichen Inhalte.',
    '- **KI-Nutzung**: Codestellen in ai.js, die diese Waffe nennen. Echte Bot-Einsätze zählt `--ki=24`.',
    '- **Deckung**: dieselbe Szene mit einer dünnen Wand zwischen Schütze und Ziel.', '',
    '## Auffälligkeiten', '',
    `- Von der KI nicht genutzt (${idle.length}): ${idle.join(', ') || 'keine'}`,
    ...(problems.length ? problems.map(p => '- **Fehler** ' + p) : ['- Alle Waffen haben gefeuert und Munition wie vorgesehen verbraucht.']),
  ].join('\n');
}

module.exports = {CT, Lab, SCENES, COLUMNS, FLOOR, LANE, flat, spot, use, measureReach, audit, render, botUse};

if (require.main === module) {
  const flag = process.argv.find(a => /^--ki(=\d+)?$/.test(a));
  const turns = flag ? Number(flag.split('=')[1] || 24) : 0;
  const result = audit(new Lab(), turns ? botUse(turns) : null);
  process.stdout.write(render(result) + '\n');
  if (result.problems.length) process.exitCode = 1;
}
