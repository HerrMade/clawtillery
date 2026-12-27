'use strict';
/* Clawtillery - which attacks did the bots really have, and which did they take?
 *
 *   node Tools/ArsenalChoice70.cjs --matches 13 --turns 24 --seed 476
 *
 * League.cjs counts a weapon as offered as soon as it is in stock. Here a chance needs a finished, safe plan
 * in the final comparison of the bot. Turns without that comparison (walking, mint, naps) are not counted.
 *   chances  decisions with such a plan
 *   leads    decisions this weapon would have won on its search score alone
 *   taken    decisions it won in the end
 * Reads only, plays the repeatable fixtures of League.cjs and prints one JSON line. */
const {parseArgs} = require('node:util');
const {Bout, fixture} = require('./League.cjs');
const {CT} = globalThis;

/* Counts every final comparison of all bots until stop() is called. The decision itself stays untouched. */
function watch() {
  const {prototype} = CT.AI, real = prototype._weigh;
  if (!real) throw new Error('runtime/core/ai.js kennt den Waffenvergleich noch nicht. Zuerst Tools/Sync-Core.cjs ausführen.');
  const seen = {decisions: 0, changed: 0, weapons: {}};
  prototype._weigh = function* (ctx, options, best) {
    const pick = yield* real.call(this, ctx, options, best);
    seen.decisions++;
    if (pick !== best) seen.changed++;
    for (const p of options.values()) {
      const row = seen.weapons[p.weapon] ??= {chances: 0, leads: 0, taken: 0};
      if (p === pick || (!p.clear && !(p.loss > 0) && p.score >= 15)) row.chances++;
      if (p === best) row.leads++;
      if (p === pick) row.taken++;
    }
    return pick;
  };
  return {seen, stop() { prototype._weigh = real; }};
}

function survey({matches, turns, seed}) {
  const {seen, stop} = watch();
  let played = 0, faults = 0;
  try {
    for (let i = 0; i < matches; i++) {
      const bout = new Bout(fixture(i, seed));
      while (!bout.done && bout.turns <= turns) bout.advance(250, turns);
      played += bout.closed;
      faults += bout.faults.length;
    }
  } finally { stop(); }
  const weapons = Object.fromEntries(Object.entries(seen.weapons).sort(([, a], [, b]) => b.taken - a.taken)
    .map(([id, row]) => [id, {...row, usage: row.chances ? Math.round(row.taken / row.chances * 1000) / 1000 : null}]));
  return {type: 'arsenal', matches, turnsPerMatch: turns, seed, turns: played, faults, ...seen, weapons};
}

if (require.main === module) {
  const text = value => ({type: 'string', default: value});
  const {values} = parseArgs({options: {matches: text('13'), turns: text('24'), seed: text('476')}});
  const options = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, Number(value)]));
  if (Object.entries(options).some(([key, n]) => !Number.isInteger(n) || n < (key === 'seed' ? 0 : 1))) {
    process.stderr.write('--matches und --turns brauchen ganze Zahlen ab 1, --seed ab 0.\n');
    process.exitCode = 2;
  } else process.stdout.write(JSON.stringify(survey(options)) + '\n');
}
module.exports = {watch, survey};
