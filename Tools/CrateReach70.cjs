'use strict';
/* Clawtillery - can a cat walk to the supplies, does a bot want them, and does it get them?
 *
 *   node Tools/CrateReach70.cjs                                 single drops, old and new place side by side
 *   node Tools/CrateReach70.cjs --blasts 40                     the same after forty craters
 *   node Tools/CrateReach70.cjs --bots --matches 4 --turns 40   whole bot matches, once with each placement
 *   Both: --levels rooftops,orbit,tavern,harbor --seed 476
 *
 * DROPS  Every cat of a fresh map gets one drop, twice from the same state and the same random numbers. Old is the
 *   search of core/sim.js alone, new is the one with CT.CrateReach. Nothing else differs.
 *   walkable  a living cat has a way on foot        own      the active cat has one
 *   fetched   that cat really ran there, tick by tick with the run key only, and got the box
 *   A way that needs a jump, a rope or the jet does not count here. Tools/CratePaths.test.cjs tells those apart.
 * BOTS   Trap boxes are left out. Each box ends in exactly one group:
 *   picked       somebody took it
 *   unreachable  no active cat ever had a way on foot at the start of its turn, and none set out
 *   ignored      at least one had a way, but no bot set out
 *   missed       a bot set out, but nobody got it
 *   The matches drift apart after the first moved box. Compare shares over many matches, never single ones.
 * Prints one JSON line per map and placement, writes no files and changes no rule. */
const {parseArgs} = require('node:util');
const {performance: stopwatch} = require('node:perf_hooks');
const {Match} = require('../runtime/Match.cjs');
const {Bout, fixture} = require('./League.cjs');
const {CT} = globalThis;

const LEVELS = ['rooftops', 'orbit', 'tavern', 'harbor'];
// Same options as a local match in runtime/Host.cjs, without bots.
const HOUSE = {scheme: 'standard', players: 4, catsPerTeam: 4, bots: 0, turnTime: 45, hp: 100, retreat: 5,
  suddenDeath: 12, safeStart: false, tideRule: 'draw', funLoot: false, cratesPerRound: 4};
const LEDGER = ['objs', 'events', 'nextId', 'drops', 'gapTurns', 'lastDrop', 'sinceGold', 'goldRound', 'lastGoldTeam',
  'lootRng']; // everything a drop changes in the sim, apart from lastSupply of the crew

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const round = (v, digits = 3) => Math.round(v * 10 ** digits) / 10 ** digits;
const median = list => list.length ? [...list].sort((a, b) => a - b)[list.length >> 1] : null;
const living = s => s.cats.filter(c => c.alive && c.hp > 0);

function patched() {
  if (!CT.CrateReach) throw new Error('runtime/core/rules.js kennt die Kistenwege noch nicht. Zuerst Tools/Sync-Core.cjs ausführen.');
}

/* A match in its first aim phase, all cats on the ground. */
function ready(options) {
  patched();
  const m = new Match({...HOUSE, ...options});
  for (let i = 0; m.sim.turn.phase !== 'aim'; i++) {
    if (i > 600) throw new Error('Der erste Zug beginnt nicht.');
    m.step();
  }
  return m;
}

/* The drop the game would make now for this cat. Afterwards the sim is as before. next shows that the shared random
 * numbers went on by the same amount. */
function drop(s, cat, {seed, turn = 3, place = true}) {
  patched();
  const kept = LEDGER.map(k => s[k]), {team, catId, round: lap} = s.turn, crew = s.teams[cat.team], {lastSupply} = crew;
  Object.assign(s, {objs: [], events: [], lootRng: CT.rng(seed)});
  Object.assign(s.turn, {team: cat.team, catId: cat.id, round: turn});
  const began = stopwatch.now(), box = (place ? s : CT.Sim.prototype)._dropCrate.call(s), ms = stopwatch.now() - began;
  const out = box ? {box, ms, next: s.lootRng(), events: s.events} : null;
  LEDGER.forEach((k, i) => { s[k] = kept[i]; });
  Object.assign(s.turn, {team, catId, round: lap});
  crew.lastSupply = lastSupply;
  return out;
}

/* Real ticks with nothing but the run key. Does the cat get the falling box, or trip the trap? Restores the match. */
function fetch(m, cat, path, box, limit = 900) {
  const s = m.sim, {objs} = s, turn = {...s.turn}, cats = s.cats.map(c => ({...c})), o = {...box};
  const teams = s.teams.map(t => ({...t, ammo: {...t.ammo}, freshLoot: [...t.freshLoot], lootExpiry: {...t.lootExpiry}}));
  s.objs = [o];
  Object.assign(s.turn, {team: cat.team, catId: cat.id, phase: 'aim', timer: 45, shots: 0, charging: false});
  let got = false, next = 0;
  for (let i = 0; i < limit && !got && !o.dead && s.turn.phase === 'aim' && s.turn.catId === cat.id; i++) {
    while (next < path.length - 1 && flat(path[next], cat) < 3) next++;
    const to = path[next];
    const events = m.step({held: {fwd: true, moveYaw: Math.atan2(to.z - cat.z, to.x - cat.x)}});
    got = !!o.trig || events.some(e => e.e === 'pickup' && e.catId === cat.id);
  }
  s.objs = objs;
  Object.assign(s.turn, turn);
  s.cats.forEach((c, i) => Object.assign(c, cats[i]));
  s.teams.forEach((t, i) => Object.assign(t, teams[i]));
  return got;
}

function judge(m, cat, hit) {
  if (!hit) return null;
  const s = m.sim, {box} = hit, way = CT.CrateReach.route(s, box);
  return {type: box.type, x: box.x, z: box.z, ms: hit.ms, next: hit.next, walkable: !!way,
    own: !!CT.CrateReach.route(s, box, [cat]), length: way ? way.length : null,
    nearest: Math.min(...living(s).map(c => flat(c, box))),
    fetched: !!way && fetch(m, s.catById(way.cat), way.path, box)};
}

/* Real blasts without damage, at repeatable places and never close enough to throw a cat. */
function batter(m, seed, blasts) {
  const s = m.sim, roll = CT.rng(seed), {width, depth} = s.level;
  for (let left = blasts, tries = 0; left > 0 && tries < 4000; tries++) {
    const p = {x: 40 + roll() * (width - 80), z: 40 + roll() * (depth - 80)}, top = s.terrain.topAt(p.x, p.z);
    if (top < s.turn.waterLevel + 22 || s.cats.some(c => flat(c, p) < 70)) continue;
    s.explode(p.x, top, p.z, 45, 0);
    left--;
  }
  for (let i = 0; i < 90; i++) m.step(); // chain reactions and falling cats
}

/* One row per cat: the same drop with the old and with the new place, on an intact or a battered map. */
function pairs({level, seed, blasts = 0}) {
  const m = ready({level, seed}), s = m.sim;
  if (blasts) batter(m, seed, blasts);
  return living(s).map(cat => {
    const [old, now] = [false, true].map(place => drop(s, cat, {seed: seed + 7919 * cat.id, place}));
    return {cat: cat.id, team: cat.team, old: judge(m, cat, old), now: judge(m, cat, now)};
  });
}

const count = (rows, side, key) => rows.filter(r => r[side]?.[key]).length;
const moved = r => !!r.old && !!r.now && (r.old.x !== r.now.x || r.old.z !== r.now.z);
function summary(level, rows) {
  return ['old', 'now'].map(side => {
    const boxes = rows.map(r => r[side]).filter(Boolean);
    return {type: 'drops', level, place: side === 'old' ? 'old' : 'new', drops: rows.length, landed: boxes.length,
      walkable: count(rows, side, 'walkable'), fetched: count(rows, side, 'fetched'), own: count(rows, side, 'own'),
      moved: side === 'now' ? rows.filter(moved).length : 0,
      medianWay: round(median(boxes.filter(b => b.walkable).map(b => b.length)) ?? 0, 0),
      nearestCat: round(Math.min(...boxes.map(b => b.nearest)), 0), worstMs: round(Math.max(...boxes.map(b => b.ms)), 1)};
  });
}

// ------------------------------------------------------------ whole matches with bots
class Watch extends Bout {
  constructor(spec, place) {
    super(spec);
    if (!place) delete this.sim._dropCrate; // no box falls before round two, so the old search runs the whole match
    Object.assign(this, {boxes: new Map(), ends: new Map(), tried: new Set()});
  }
  event(e) {
    super.event(e);
    if (this.ends && (e.e === 'pickup' || e.e === 'crateBreak'))
      this.ends.set(e.x + '/' + e.z, e.e === 'pickup' ? 'picked' : 'destroyed');
  }
  tick() {
    const {turn} = this.sim, {phase} = turn;
    this.ends.clear();
    super.tick();
    this.follow(turn.phase === 'aim' && phase !== 'aim');
  }
  // Reads only. The search for ways uses neither dice nor clock, so the match plays on as without this.
  follow(opens) {
    const {sim, boxes, tried} = this, T = sim.turn;
    for (const o of sim.objs) if (o.kind === 'crate' && o.type !== 'fake' && !boxes.has(o.id))
      boxes.set(o.id, {o, offers: 0, tries: 0, end: null});
    if (opens) tried.clear();
    for (const row of boxes.values()) {
      if (row.end) continue;
      const {o} = row;
      if (!sim.objs.includes(o)) row.end = this.ends.get(o.x + '/' + o.z) ?? (o.dead ? 'sunk' : 'expired');
      else if (opens && CT.CrateReach.route(sim, o, [sim.activeCat()])) row.offers++;
    }
    if (T.phase !== 'aim' && T.phase !== 'retreat') return;
    const ai = this.match.ai.get(T.team), id = ai?.move?.crate ?? ai?.ret?.crate;
    if (!boxes.has(id) || tried.has(id)) return;
    tried.add(id);
    boxes.get(id).tries++;
  }
}
const group = ({end, offers, tries}) =>
  end === 'picked' ? 'picked' : tries ? 'missed' : offers ? 'ignored' : 'unreachable';

function bots({level, matches, turns, seed, place}) {
  patched();
  const groups = {picked: 0, unreachable: 0, ignored: 0, missed: 0}, ends = {};
  const total = {boxes: 0, offers: 0, tries: 0, turns: 0, faults: 0};
  for (let i = 0; i < matches; i++) {
    const bout = new Watch({...fixture(i, seed), level, scheme: 'standard', botLevel: 2}, place);
    while (!bout.done && bout.turns <= turns) bout.advance(250, turns);
    for (const row of bout.boxes.values()) {
      const end = row.end ?? 'left';
      groups[group(row)]++;
      ends[end] = (ends[end] || 0) + 1;
      total.boxes++;
      total.offers += row.offers;
      total.tries += row.tries;
    }
    total.turns += bout.closed;
    total.faults += bout.faults.length;
  }
  return {type: 'bots', level, place: place ? 'new' : 'old', matches, turnsPerMatch: turns, seed, ...total, ...groups,
    pickedShare: total.boxes ? round(groups.picked / total.boxes) : null, ends};
}

if (require.main === module) {
  const text = value => ({type: 'string', default: value});
  const {values} = parseArgs({options: {bots: {type: 'boolean', default: false}, levels: text(LEVELS.join()),
    matches: text('2'), turns: text('40'), seed: text('476'), blasts: text('0')}});
  const levels = values.levels.split(',');
  const [matches, turns, seed, blasts] = ['matches', 'turns', 'seed', 'blasts'].map(key => Number(values[key]));
  if (levels.some(id => !CT.Levels.list.some(l => l.id === id)) || ![matches, turns].every(n => Number.isInteger(n) && n > 0) ||
      ![seed, blasts].every(n => Number.isInteger(n) && n >= 0)) {
    process.stderr.write('--levels braucht bekannte Karten, --matches und --turns ganze Zahlen ab 1, --seed und --blasts ab 0.\n');
    process.exitCode = 2;
  } else for (const level of levels) {
    const lines = values.bots ? [false, true].map(place => bots({level, matches, turns, seed, place}))
      : summary(level, Array.from({length: matches}, (_, i) => pairs({level, seed: seed + i, blasts})).flat());
    for (const line of lines) process.stdout.write(JSON.stringify(line) + '\n');
  }
}
module.exports = {HOUSE, LEVELS, bots, count, drop, fetch, moved, pairs, ready, summary};
