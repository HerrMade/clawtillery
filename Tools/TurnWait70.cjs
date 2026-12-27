'use strict';
/* Clawtillery - how long does each of four players wait, and who has to stop first?
 *
 *   node Tools/TurnWait70.cjs                           Standard, Schnelle Runde and Zeche, four fixed seeds each
 *   node Tools/TurnWait70.cjs --mode zeche --matches 1
 *   node Tools/TurnWait70.cjs --turns 12                stops early, such matches count as unfinished
 *
 * Real bot matches in the pub, driven by Bout of League.cjs. One JSON line per match, one summary per mode.
 *
 * WAIT     Starts when a crew loses control (retreat over, turn skipped, active cat down).
 *   ready    until its next turn opens. The turn accepts looking around and weapon choice from there on.
 *   input    until its first real input in that turn. With bots this includes their planning. null: turn unused.
 *   alive    crews still in the match when the wait ends. 4 is the full table, 3 and 2 come after a knockout.
 *   others   turns of other crews in between.
 * openings Same numbers from the start of the match to the first turn, kept apart.
 * open     Waits that the end of the measurement cut off. They are in no average.
 * out      Crews without a living cat. Their time never counts as waiting: waited is the wait broken off by the
 *          knockout, watched the rest of the match. first marks the first crew out, or several in the same tick.
 * bill     Die Zeche. A chance is a turn in which the debtor can still attack while owing.
 *   reach    a straight dry run of at most 390 units leads to another cat (test of the crate drops), or paw applies
 *   paw      at some moment a prod in the right direction would have handed the bill over at once
 *   card     the loose card was within reach of the paw. Whether it finds a cat is open, so it is no sure chance.
 *   passed   how the bill really went on in that turn, paw or card
 *   rival    the same measurements for opposing teams only. A handoff to a teammate is legal too.
 *   Bots weigh safe chances to hand a bill on. These figures are not a forecast for people.
 *
 * TIME     "sim" counts ticks of the simulation and is repeatable. "wall" is the clock on the wall: in a bot match
 *          only the speed of this machine, never the wait of a person. Percentiles are nearest ranks. */
const {parseArgs} = require('node:util');
const {performance: stopwatch} = require('node:perf_hooks'); // League.cjs replaces only the global one
const {Bout} = require('./League.cjs');
const {CT} = globalThis;

const SEATS = 4, FEET = 9; // centre of a cat above its paws
const CONTROL = new Set(['start', 'aim', 'retreat']);
const SEEDS = [476, 1216, 2024, 4711, 5150, 7007, 8128, 9001];
// Same map, same seeds. Standard and Zeche are pairs that differ in the house rule only.
const MODES = {
  standard: {scheme: 'standard', rules: {}},
  quick: {scheme: 'quick', rules: {}},
  zeche: {scheme: 'standard', rules: {tavernBill: true}},
};

const hundredths = v => Math.round(v * 100) / 100;
const sec = ticks => ticks === null ? null : hundredths(ticks / 60);

// SHIFT alone moves nothing, and Match queues cancelCharge by itself after a pause or a lost focus.
const acts = input => Object.entries(input?.held || {}).some(([key, on]) => on === true && key !== 'precise') ||
  !!input?.actions?.some(a => a && a.a !== 'cancelCharge');
// Would this cat survive the prod and take the bill?
const takes = c => !!c && c.alive && c.hp > 0 && (c.hp > 1 || !!c.box);

/* Watches one match. open(sim) once, input(inp) from Match.record, tick(events) after every Match.step.
 * It reads the sim and never writes to it. A paused step reaches no record and therefore costs no simulated time. */
class Meter {
  constructor(now = () => stopwatch.now()) { this.now = now; }

  open(sim) {
    const at = this.now();
    Object.assign(this, {sim, step: null, ticks: 0, turns: 0, over: null, began: at, seen: at, rows: [], out: [],
      bills: {issue: 0, pass: 0, pay: 0, clear: 0}, ways: {paw: 0, card: 0}, debt: null, debts: []});
    this.own = sim.teams.map(() => 0);
    this.gaps = sim.teams.map((_, team) => this.gap(team, true));
    this.enter(sim.turn.team);
  }
  gap(team, opening = false) {
    return {team, opening, from: this.ticks, since: this.now(), turns: this.turns,
      alive: null, others: null, ready: null, input: null, wall: null};
  }

  input(input) {
    const {phase, team} = this.sim.turn;
    this.step = {team, control: CONTROL.has(phase), acts: acts(input), at: this.now()};
    this.look();
    return input;
  }
  tick(events) {
    const {step} = this;
    this.step = null;
    if (!step || this.over) return;
    this.ticks++;
    this.seen = this.now();
    const gap = this.gaps[step.team];
    if (gap && step.control) {
      if (step.acts && gap.input === null) {
        gap.input = this.ticks - 1 - gap.from; // the input came at the start of this tick
        gap.wall = step.at - gap.since;
        this.rows.push(gap);
      }
      if (!CONTROL.has(this.sim.turn.phase)) {
        if (gap.input === null) this.rows.push(gap);
        this.gaps[step.team] = this.gap(step.team);
      }
    }
    for (const e of events) switch (e.e) {
      case 'die': case 'drown': this.fall(); break;
      case 'turn': this.enter(e.team); break;
      case 'bill': this.bill(e, events); break;
      case 'over': this.over = {winner: e.winner}; break;
    }
  }

  enter(team) {
    const gap = this.gaps[team];
    this.turns++;
    this.own[team]++;
    this.debt = null;
    gap.ready = this.ticks - gap.from;
    gap.others = this.turns - 1 - gap.turns;
    gap.alive = this.gaps.filter(Boolean).length;
  }
  fall() {
    this.gaps.forEach((gap, team) => {
      if (!gap || this.sim._teamAlive(team)) return;
      this.out.push({team, tick: this.ticks, round: this.sim.turn.round, turn: this.turns, own: this.own[team],
        waited: this.ticks - gap.from});
      this.gaps[team] = null;
    });
  }

  // ---------------------------------------------------------- Die Zeche
  bill({action, from, owner}, events) {
    this.bills[action]++;
    if (action !== 'pass') return;
    const card = this.sim.coaster, slid = card?.owner === from && !!card.hit?.includes(owner);
    const way = !slid && events.some(e => e.e === 'swipe' && e.catId === from) ? 'paw' : 'card';
    this.ways[way]++;
    if (this.debt) this.debt.passed = way;
  }
  // Before the tick, so an attack in this very tick starts from the same spot.
  look() {
    const {sim} = this, {phase, shots, timer, team, round} = sim.turn, cat = sim.activeCat();
    if (phase !== 'aim' || shots || !(timer > 0) || !sim.bill || sim.bill.owner !== cat?.id || !(cat.hp > 0) ||
        cat.state === 'jet' || cat.digT > 0 || !sim._canUse(team, 'pawSwipe')) return;
    const others = sim.cats.filter(c => c !== cat && takes(c));
    const range = o => Math.hypot(o.x - cat.x, o.z - cat.z), yaw = o => Math.atan2(o.z - cat.z, o.x - cat.x);
    if (!this.debt) {
      const enemies=others.filter(c=>c.team!==team);
      this.debt = {round, team, rivalNear: enemies.length?Math.round(Math.min(...enemies.map(range))):null,
        rivalReach: enemies.some(c=>sim._crateApproach(cat,c.x,c.z,c.y-FEET,range(c))), rivalPaw: false, nearest: others.length ? Math.round(Math.min(...others.map(range))) : null,
        reach: others.some(c => sim._crateApproach(cat, c.x, c.z, c.y - FEET, range(c))), paw: false, card: false, passed: null};
      this.debts.push(this.debt);
    }
    const {debt} = this;
    debt.paw ||= others.some(c => takes(CT.pawTarget(sim, cat, yaw(c))));
    debt.reach ||= debt.paw;
    if(debt.paw&&!debt.rivalPaw) debt.rivalPaw=others.some(c=>{
      const hit=CT.pawTarget(sim,cat,yaw(c));
      return takes(hit)&&hit.team!==team;
    });
    debt.rivalReach ||= debt.rivalPaw;
    debt.card ||= !!sim.coaster && CT.Coaster.reach(sim, cat, yaw(sim.coaster));
  }

  // ---------------------------------------------------------- result
  report() {
    const {sim, over, rows, out, bills, ways} = this, n = sim.teams.length;
    const slot = team => (team - sim.turn.firstTeam + n) % n;
    const show = opening => rows.filter(r => r.opening === opening).map(({team, alive, others, ready, input}) =>
      ({team, slot: slot(team), alive, others, ready: sec(ready), input: sec(input)}));
    return {
      sim: {
        seconds: sec(this.ticks), rounds: sim.turn.round, turns: this.turns, finished: !!over, winner: over?.winner ?? null,
        waits: show(false), openings: show(true),
        open: this.gaps.filter(g => g && g.input === null).map(({team, from}) => ({team, waited: sec(this.ticks - from)})),
        out: out.map(({team, tick, round, turn, own, waited}) => ({team, slot: slot(team), first: tick === out[0].tick, round,
          turn, own, at: sec(tick), waited: sec(waited), turnsLeft: over ? this.turns - turn : null,
          watched: over ? sec(this.ticks - tick) : null})),
        bill: CT.Bill?.enabled(sim.cfg, sim.level.id) ? {issued: bills.issue, passed: bills.pass, paid: bills.pay,
          cleared: bills.clear, ways: {...ways}, chances: this.debts.map(d => ({...d}))} : null,
      },
      wall: {
        seconds: hundredths((this.seen - this.began) / 1000),
        waits: spread(rows.filter(r => !r.opening && r.wall !== null).map(r => hundredths(r.wall / 1000))),
      },
    };
  }
}

// ------------------------------------------------------------ totals, fed by reports only
function spread(list) {
  const v = list.filter(x => x !== null).sort((a, b) => a - b), at = q => v[Math.max(0, Math.ceil(q * v.length) - 1)] ?? null;
  return {n: v.length, median: at(.5), p90: at(.9), longest: v.at(-1) ?? null};
}
function tables(rows, key) {
  const book = {};
  for (const r of rows) (book[r[key]] ??= []).push(r);
  return Object.fromEntries(Object.entries(book).map(([k, list]) => [k, {n: list.length,
    unused: list.filter(r => r.input === null).length, ready: spread(list.map(r => r.ready)), input: spread(list.map(r => r.input))}]));
}
function summary(mode, reports) {
  const sims = reports.map(r => r.sim), all = key => sims.flatMap(s => s[key]), waits = all('waits'), out = all('out');
  const first = sims.flatMap(s => s.out[0] ?? []), slots = {};
  for (const o of out) if (o.first) slots[o.slot] = (slots[o.slot] || 0) + 1;
  const bills = sims.map(s => s.bill).filter(Boolean), chances = bills.flatMap(b => b.chances);
  const sum = read => bills.reduce((n, b) => n + read(b), 0), having = key => chances.filter(c => c[key]).length;
  return {
    type: 'summary', mode, matches: sims.length, finished: sims.filter(s => s.finished).length,
    sim: {
      seconds: spread(sims.map(s => s.seconds)), turns: spread(sims.map(s => s.turns)),
      waits: tables(waits, 'alive'),
      fullTableBySlot: tables(waits.filter(w => w.alive === SEATS), 'slot'),
      openingsBySlot: tables(all('openings'), 'slot'), open: all('open').length,
      firstOut: {matches: first.length, slots, round: spread(first.map(o => o.round)), at: spread(first.map(o => o.at)),
        turnsLeft: spread(first.map(o => o.turnsLeft)), watched: spread(first.map(o => o.watched))},
      watched: spread(out.map(o => o.watched)), // all crews that dropped out
      bill: bills.length ? {issued: sum(b => b.issued), passed: sum(b => b.passed), paid: sum(b => b.paid),
        cleared: sum(b => b.cleared), ways: {paw: sum(b => b.ways.paw), card: sum(b => b.ways.card)},
        chances: {turns: chances.length, reach: having('reach'), paw: having('paw'), card: having('card'),
          rival: {reach: having('rivalReach'), paw: having('rivalPaw'), nearest: spread(chances.map(c=>c.rivalNear))},
          passed: having('passed'), nearest: spread(chances.map(c => c.nearest))}} : null,
    },
    wall: {seconds: hundredths(reports.reduce((n, r) => n + r.wall.seconds, 0))},
  };
}

// ------------------------------------------------------------ fixed matches
function spec(mode, index) {
  if (!Object.hasOwn(MODES, mode)) throw new RangeError('Unbekannter Modus: ' + mode);
  const seed = SEEDS[index];
  if (seed === undefined) throw new RangeError('Es gibt ' + SEEDS.length + ' feste Seeds.');
  // shift lets every play style of the bots open once within four matches.
  return {match: index, level: 'tavern', scheme: MODES[mode].scheme, botLevel: 2, shift: index % SEATS, seed,
    noise: (seed ^ 0x5EED70) >>> 0};
}
function play(mode, index, turns = Infinity) {
  const fixed = spec(mode, index), meter = new Meter(), bout = new Bout(fixed, MODES[mode].rules, meter);
  while (!bout.done && bout.turns <= turns) bout.advance(250, turns);
  return {type: 'match', mode, ...fixed, faults: bout.faults, digest: bout.seal(), ...meter.report()};
}

function read(argv) {
  const text = {type: 'string'}, {values} = parseArgs({args: argv, options: {mode: text, matches: text, turns: text}});
  const whole = (name, fallback, high) => {
    if (values[name] === undefined) return fallback;
    const n = Number(values[name]);
    if (!Number.isInteger(n) || n < 1 || n > high) throw new RangeError(`--${name} braucht eine ganze Zahl von 1 bis ${high}.`);
    return n;
  };
  if (values.mode !== undefined && !Object.hasOwn(MODES, values.mode))
    throw new RangeError('--mode kennt ' + Object.keys(MODES).join(', ') + '.');
  return {modes: values.mode ? [values.mode] : Object.keys(MODES), matches: whole('matches', 4, SEEDS.length),
    turns: whole('turns', Infinity, 1e6)};
}
// Exit code 0 clean, 1 invalid states or a match without a verdict, 2 wrong options.
async function main(argv) {
  let options;
  try { options = read(argv); }
  catch (error) { process.stderr.write(error.message + '\n'); process.exitCode = 2; return; }
  const say = record => process.stdout.write(JSON.stringify(record) + '\n');
  let ok = true;
  for (const mode of options.modes) {
    const reports = [];
    for (let index = 0; index < options.matches; index++) {
      const report = play(mode, index, options.turns);
      if (report.faults.length || (!report.sim.finished && options.turns === Infinity)) ok = false;
      reports.push(report);
      say(report);
      await new Promise(setImmediate); // lets the line out before the next match
    }
    say(summary(mode, reports));
  }
  process.exitCode = ok ? 0 : 1;
}

if (require.main === module) main(process.argv.slice(2));
module.exports = {Meter, MODES, SEEDS, spec, play, summary};
