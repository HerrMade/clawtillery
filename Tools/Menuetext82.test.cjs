'use strict';
/* The setup said "Das Regelwerk gilt für alle Teams." for five of seven rule sets and never what they change.
 * The lobby counted "1 Katzen pro Team". The manual linked to files that were never in the repository. */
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
  const en = table(hud, 'RuleNotesEnglish');
  assert.equal(en.length, notes.length);
  notes.forEach((german, i) => { assert.ok(en[i] && en[i] !== german); });
  assert.match(en[rules.indexOf('cratechaos')/2], /four.*crates/i);
  const hint = hud.split('FString FClawSetup::Hint() const')[1].split('case Bill:')[0];
  assert.match(hint, /case Rules:[^]*return FString\(ClawUi::English\(\) \? ClawSetupData::RuleNotesEnglish\[Value\[Rules\]\] : ClawSetupData::RuleNotes\[Value\[Rules\]\]\);/);
});

// A link in the manual has to lead to a file of the repository, and a jump within a page to one of its headings.
test('every local link in the manual leads somewhere',()=>{
  const {execFileSync}=require('node:child_process'),root=path.join(__dirname,'..');
  let files;
  try{files=execFileSync('git',['ls-files'],{cwd:root,encoding:'utf8',stdio:['ignore','pipe','ignore']}).split('\n');}catch{}
  // Without git, for example in an unpacked source archive, the folder itself has to do.
  const known=files?.length>1?new Set(files):null,exists=file=>known?known.has(file):fs.existsSync(path.join(root,file));
  const slug=text=>text.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu,'').trim().replace(/\s/g,'-');
  const pages = ['README.md','CHANGELOG.md','Tools/Versionen.md','Tools/Freigabe77.md','Tools/Redaktion77.md','Tools/Spieltest70.md','Tools/CatArt/README.md'];
  for(const page of pages.flatMap(file => [file, file.replace(/\.md$/, '.en.md')])) {
    const read=file=>fs.readFileSync(path.join(root,file),'utf8');
    for(const [,link] of read(page).matchAll(/\]\((?!https?:|mailto:)([^)\s]+)\)/g)) {
      const [to,jump]=link.split('#'),file=to?path.posix.join(path.posix.dirname(page),decodeURI(to)):page;
      assert.ok(exists(file),`${page}: ${link}`);
      if(jump)assert.ok([...read(file).matchAll(/^#+ (.+)$/gm)].some(([,title])=>slug(title)===decodeURI(jump)),`${page}: ${link} has no heading`);
    }
  }
});

test('German and English guides point to the same Windows releases and working feedback forms', () => {
  const root = path.join(__dirname, '..');
  const doc = file => fs.readFileSync(path.join(root, file), 'utf8');
  const versions = file => [...doc(file).matchAll(/^### \[(v[^\]]+)\]\(https:\/\/github\.com\/demarc7\/clawtillery\/releases\/tag\/\1\)/gm)].map(m => m[1]);
  const tags = versions('CHANGELOG.md');
  assert.ok(tags.length > 0);
  assert.deepEqual(tags, versions('CHANGELOG.en.md'));
  assert.equal(new Set(tags).size, tags.length);
  for (const [file, forms] of [['README.md', ['fehler', 'wunsch']], ['README.en.md', ['bug', 'feature']]]) {
    const page = doc(file);
    assert.ok(page.includes('/releases/download/' + tags[0] + '/Clawtillery-Win64.zip'), file);
    for (const form of forms) {
      assert.ok(page.includes('/issues/new?template=' + form + '.yml'), file);
      assert.match(doc('.github/ISSUE_TEMPLATE/' + form + '.yml'), /^body:/m);
    }
  }
});
