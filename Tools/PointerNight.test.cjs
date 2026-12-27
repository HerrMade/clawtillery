'use strict';
// Run with: node --test Tools/PointerNight.test.cjs
// A click that closes the arsenal or a menu must never shoot, and a button is hit where it is drawn.
// ClawPointer.cpp needs Unreal. This file therefore reads the functions named below from the real source,
// rewrites only their C++ syntax as JavaScript and lets them decide what reaches the real Host and Match.
// None of their logic is repeated here, and syntax it does not know fails loudly. Slate itself, the
// window geometry, DPI and focus are not covered, they still need a run in Unreal.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const {Host} = require('../runtime/Host.cjs');
const {Match} = require('../runtime/Match.cjs');

const FIRE = 'LeftMouseButton';
const SIZES = [[1024, 768], [1280, 720], [1920, 1080], [1920, 1200], [2560, 1440], [3440, 1440], [5120, 1440],
  [3840, 2160], [1080, 1920]];

// ------------------------------------------------------------ native source
const read = name => fs.readFileSync(path.join(__dirname, '../Source/ClawtilleryUE', name), 'utf8').replace(/\r/g, '');
const POINTER = read('ClawPointer.cpp'), HUD = read('ClawHUD.cpp');
const names = new Proxy({}, {get: (_, name) => name}); // every key and enum value stands for its own name
const ENGINE = {EClawLayer: names, EClawTap: names, EKeys: names, INDEX_NONE: -1, FKey: () => 'None',
  FClawMenuTap: () => ({Type: 'Empty', Index: 0, Step: 0, Wheel: 0, Key: 'None'}),
  FMath: {Abs: Math.abs, Fmod: (a, b) => a % b, Min: Math.min, Max: Math.max, Max3: Math.max, RoundToFloat: Math.round}};
const js = code => code.replace(/\/\/.*/g, '')
  .replace(/(\d|\.)f\b/g, '$1')
  .replace(/->|::/g, '.')
  .replace(/if \(const FClawMenuTap\* Stop=StopAt\(\*H,Fraction.X\)\) Push\(\*Stop\);/g,
    'let Stop=StopAt(H,Fraction.X); if(Stop) Push(Stop);')
  .replace('TNumericLimits<double>.Max()', 'Number.MAX_VALUE').replace('Max3<double>', 'Max3')
  .replace('const FClawMenuTap* Stop=nullptr;', 'let Stop=null;')
  .replace('const FClawMenuHit& R:H.MenuHits', 'const R of H.MenuHits').replace('Stop=&R.Tap','Stop=R.Tap')
  .replace(/\bFClawMenuTap (\w+);/g, 'let $1=FClawMenuTap();')
  .replace(/\b(?:const )?(?:auto|bool|int32|float|double)[*&]? (?=\w+ ?=)/g, 'let ')
  .replace(/\.Num\(\)/g, '.length').replace(/\.Add\(/g, '.push(').replace(/\.Reset\(\)/g, '.length=0');
// Members are found on the object the function is called on, as in C++.
const compile = (params, code) => new Function(...Object.keys(ENGINE),
  `return function (${params}) { with (this) { ${js(code)}\n} }`)(...Object.values(ENGINE));
function native(source, name) {
  const head = new RegExp(`(?:void|bool|int32|FClawMenuTap\\*) (?:AClawHUD::)?${name}\\(([^)]*)\\)(?: const)?\\s*\\{`).exec(source);
  assert.ok(head, name + ' is missing in the source');
  const start = head.index + head[0].length;
  let end = start;
  for (let depth = 1; depth && end < source.length; end++) depth += (source[end] === '{') - (source[end] === '}');
  return compile(head[1].split(',').map(p => p.trim().split(/\W+/).pop()), source.slice(start, end - 1));
}

const LAYOUT = compile('Canvas', /\bUnit = FMath::Min\([\s\S]*?ViewH = [^;]*;/.exec(HUD)[0]);
function screen(width, height) {
  const hud = {Unit: 1, ViewW: 0, ViewH: 0, MenuHits: [], MenuLayer: 'None', bArsenal: false,
    HitAt: native(POINTER, 'HitAt'), Fill: native(HUD, 'Fill'), DrawRect(_, ...box) { this.box = box; }};
  LAYOUT.call(hud, {ClipX: width, ClipY: height});
  return hud;
}

const from = POINTER.indexOf('class FClawPointer'), CLASS = POINTER.slice(from, POINTER.indexOf('\n};', from));
const BLANK = {...ENGINE, TArray: () => [], TWeakObjectPtr: () => ({bPortrait: false})};
function pointer(hud) {
  const slate = {Screen: () => hud};
  for (const [, type, name, value] of CLASS.matchAll(/^ {4}(\w+)(?:<\w+>)? (\w+)(?:=(.+))?;$/gm))
    slate[name] = value ? compile('', `return ${value};`).call({}) : BLANK[type]();
  for (const name of ['Clear', 'SyncLayer', 'Push', 'Key', 'Sliding', 'StopAt', 'Dispatch']) slate[name] = native(CLASS, name);
  return slate;
}

test('a fast drag between two frames ends at the released stop and consumes both clicks', () => {
  for (const [w, h] of SIZES) {
    const hud = screen(w, h), mouse = pointer(hud);
    hud.MenuLayer = 'Mouse';
    const step = hud.ViewW / 40;
    for (let i=0;i<29;i++) hud.MenuHits.push({X:step*(i+6),Y:0,W:step,H:hud.ViewH,
      Tap:{Type:'Mouse',Step:0,Index:i+2}});
    for (const [x, wanted] of [[.5125,16],[.99,30],[.02,2]]) {
      assert.equal(mouse.Dispatch({X:.3,Y:.5}, FIRE, false, 0, false),true);
      assert.equal(mouse.Dispatch({X:x,Y:.45}, FIRE, true, 0, false),true);
      assert.deepEqual(mouse.Queue.splice(0).map(t=>t.Index),[wanted]);
    }
  }
});

// ------------------------------------------------------------ match
// A real match in the aim phase. Whatever the pointer does not take reaches the host, as in the game.
function game() {
  const match = new Match({level: 'backyard', seed: 11, scheme: 'mayhem', players: 2, catsPerTeam: 1, crateRate: 0});
  const {sim} = match, seen = [], hud = screen(1920, 1080), slate = pointer(hud);
  const host = Object.assign(new Host(''), {match, choice: 0, px: .5, py: .5,
    scene: {view: {renderer: {canvas: {width: 1920, height: 1080}, vp: null}}}});
  const tick = n => { while (n--) for (const e of match.step()) if (e.e === 'fire') seen.push(e.weapon); };
  for (let i = 0; sim.turn.phase !== 'aim' || !sim.activeCat().grounded; i++) {
    assert.ok(i < 600, 'the first turn opens');
    tick(1);
  }
  const button = (down, double = false) => {
    if (!slate.Dispatch({X: .5, Y: .5}, FIRE, !down, 0, double)) host.input({key: FIRE, down});
  };
  return {host, match, hud, slate, seen, tick, button,
    show: () => { hud.bArsenal = match.ui.menu; }, // the next frame of the host arrives
    click: double => { button(true, double); tick(10); button(false); tick(5); },
    calm: label => assert.deepEqual([seen, sim.turn.phase, sim.turn.charging], [[], 'aim', false], label)};
}

for (const [weapon, travel, label] of [
  ['yarnRocket', 0, 'only closes it'], ['yarnRocket', 1, 'keeps the rocket'], ['clawShotgun', 124, 'takes the shotgun'],
]) for (const late of [false, true])
  test(`arsenal: a double click that ${label} does not shoot${late ? ', also before the closing is on screen' : ''}`, () => {
    const g = game(), {host, match} = g;
    host.input({key: 'Tab', down: true}); host.input({key: 'Tab', down: false});
    g.show();
    assert.equal(g.hud.bArsenal, true, 'the arsenal is open');
    host.input({dx: travel, dy: 0});
    g.click();
    assert.deepEqual([match.ui.menu, match.sim.turn.weapon], [false, weapon], 'the first half closes the arsenal');
    if (!late) g.show();
    g.click(true);
    g.calm('the second half');
    g.show();
    g.click();
    assert.deepEqual(g.seen, [weapon], 'a fresh click still fires');
  });

for (const way of [['Teams', 'Setup', 'None'], ['Lobby', 'None'], ['Pause', 'None']])
  test(`menus: no click on the way ${way.join(' > ')} reaches the match`, () => {
    const g = game(), {hud, slate} = g;
    const back = {Tap: {...ENGINE.FClawMenuTap(), Type: 'Key', Key: 'Escape'}, X: 860, Y: 500, W: 200, H: 80};
    const open = layer => {
      Object.assign(hud, {MenuLayer: layer, MenuHits: layer === 'None' ? [] : [back]});
      g.host.input({pause: layer !== 'None'});
    };
    open(way[0]);
    for (const next of way.slice(1)) {
      g.click();
      assert.deepEqual(slate.Queue.map(tap => tap.Key), ['Escape'], 'one click, one step back');
      open(next);
      g.click(true);
      assert.equal(slate.Queue.length, 0, 'the second half does nothing on ' + next);
    }
    g.calm('double click');
    // Pressed in the menu, closed with a key, let go in the match.
    open(way[0]); g.button(true); open('None'); g.button(false); g.tick(20);
    g.calm('late release');
    g.click();
    assert.deepEqual(g.seen, ['yarnRocket'], 'a fresh click still fires');
  });

// ------------------------------------------------------------ hit areas
test('a button is hit where it is drawn at every size, the upper one first', () => {
  for (const [width, height] of SIZES) {
    const hud = screen(width, height), {ViewW, ViewH} = hud;
    const at = ([x, y]) => hud.HitAt({X: (x + .5) / width, Y: (y + .5) / height});
    // A row in the centre, a hint in the lower right corner and a small button on top of the row.
    hud.MenuHits = [[ViewW / 2 - 480, ViewH / 2 - 36, 960, 72], [ViewW - 312, ViewH - 66, 300, 38],
      [ViewW / 2 - 30, ViewH / 2 - 30, 60, 60]].map(([X, Y, W, H]) => ({X, Y, W, H}));
    hud.MenuHits.forEach(({X, Y, W, H}, i) => {
      hud.Fill(null, X, Y, W, H);
      const [left, top, wide, high] = hud.box, x = left + (wide >> 2), y = top + (high >> 2);
      const label = `${width}x${height}, button ${i}, pixel `;
      // Drawn edges are rounded to pixels, so the pixel next to an edge may go either way.
      for (const p of [[left + 1, y], [left + wide - 2, y], [x, top + 1], [x, top + high - 2]])
        assert.equal(at(p), i, label + p);
      for (const p of [[left - 2, y], [left + wide + 1, y], [x, top - 2], [x, top + high + 1]])
        assert.notEqual(at(p), i, label + p);
    });
    assert.equal(hud.HitAt({X: -1, Y: -1}), -1, 'a cursor outside of the window hits nothing');
  }
});
