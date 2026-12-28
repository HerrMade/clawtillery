'use strict';
/* The setup said "Das Regelwerk gilt für alle Teams." for five of seven rule sets and never what they change.
 * The lobby counted "1 Katzen pro Team". */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
require('../runtime/Match.cjs');
const {CT} = globalThis;

const read = name => fs.readFileSync(path.join(__dirname, '../Source/ClawtilleryUE', name), 'utf8');
/* The strings of one C++ table, with \\uXXXX read as the letter. */
function table(source, name) {
  const from = source.indexOf(name + '[] = {');
  assert.ok(from > 0, name);
  return [...source.slice(from, source.indexOf('};', from)).matchAll(/TEXT\("([^"]*)"\)/g)]
    .map(m => m[1].replace(/\\u([0-9A-Fa-f]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16))));
}

test('the setup says what every rule set changes, in the words of the simulation', () => {
  const hud = read('ClawHUD.cpp'), rules = table(hud, 'RuleTable'), notes = table(hud, 'RuleNotes');
  assert.equal(rules.length, notes.length * 2);
  assert.deepEqual(rules.filter((_, i) => i % 2 === 0).sort(), Object.keys(CT.SCHEMES).sort());
  notes.forEach((note, i) => {
    const key = rules[i * 2], scheme = CT.SCHEMES[key];
    assert.equal(rules[i * 2 + 1], scheme.name);
    // The number of crates in the setup beats the one of this rule set, so its note differs.
    if (key === 'cratechaos') assert.match(note, /vier Kisten.*eigene Zahl/);
    else assert.equal(note, scheme.desc, key);
  });
  assert.match(hud, /case Rules:[^]{0,600}return FString\(ClawSetupData::RuleNotes\[Value\[Rules\]\]\);/);
});

test('the lobby knows a single cat', () => {
  const lobby = read('ClawLobby.cpp');
  assert.equal(lobby.split('%d Katzen pro Team').length, 2, 'only one place counts the cats');
  assert.match(lobby, /PerTeam == 1 \? FString\(TEXT\("1 Katze pro Team"\)\)/);
});
