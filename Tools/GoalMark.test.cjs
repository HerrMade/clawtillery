'use strict';
// Run with: node --test Tools/GoalMark.test.cjs
// The goal of a mission is marked in the picture. Unreal draws in call order, so the panels have to come later.
const fs = require('node:fs'), path = require('node:path');
const {test} = require('node:test'), assert = require('node:assert/strict');
const read = name => fs.readFileSync(path.join(__dirname, '../Source/ClawtilleryUE', name), 'utf8').replace(/\r\n/g, '\n');
const body = (code, name) => code.match(new RegExp(`void AClawHUD::${name}\\(\\)\\n\\{\\n[\\s\\S]*?\\n\\}\\n`))[0];

test('the panels cover the mark of the goal', () => {
  const draw = body(read('ClawHUD.cpp'), 'DrawHUD'), at = call => {
    const i = draw.indexOf(`${call}();`);
    assert.ok(i >= 0, call + ' is called');
    return i;
  };
  for (const panel of ['DrawTopBar', 'DrawWind', 'DrawTeams', 'DrawMinimap', 'DrawWeapon', 'DrawGuide', 'DrawMission'])
    assert.ok(at('DrawGoal') < draw.lastIndexOf(`${panel}();`) && at(panel) >= 0, `${panel} comes after the mark`);
  assert.equal(draw.split('DrawGoal();').length, 2, 'drawn once');
});

test('the mark is drawn in one place only', () => {
  const story = read('ClawStory.cpp');
  assert.match(body(story, 'DrawGoal'), /Project\(Spot\)[\s\S]*TEXT\("Ziel"\)/);
  assert.doesNotMatch(body(story, 'DrawMission'), /MissionGoal|Project\(/);
});

// Small screens draw larger letters. "Die feine Gesellschaft" then needs more than its 160 units.
test('a long chapter gets the room beside the title of the mission', () => {
  const box = body(read('ClawStory.cpp'), 'DrawMission');
  assert.match(box, /ChapterMax = FMath::Max\(160\.f, L \+ InW - 10\.f - TitleX - TextWidth\(Page\.Title, 28\.f\)\);/);
  assert.match(box, /Label\(Page\.Chapter, [^;]*, ChapterMax\);/);
});
