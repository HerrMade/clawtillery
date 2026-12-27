'use strict';
// Run with: node --test Tools/NameField80.test.cjs
// The name fields of the team editor sit in rows of 35.5 units. While typing, a veil covers everything outside
// the row, so text, selection and caret have to stay inside it. The numbers come straight from the source.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const code=fs.readFileSync(path.join(__dirname,'../Source/ClawtilleryUE/ClawTeamEditor.cpp'),'utf8').replace(/\r\n/g,'\n');
const RowH=+code.match(/\bRowH=([\d.]+)f;/)[1],LINE=1.172; // line height of the interface font per unit of size
const start=code.indexOf('const bool bType=bPick && Ed.bTyping;');
const field=code.slice(start,code.indexOf('else if (i==FEd::TeamColor)',start));
const pick=(what,re)=>{const m=field.match(re);assert.ok(m,what);return m.slice(1);};
const value=(term,Size=28)=>Function('RowY','RowH','Size','return '+term.replace(/([\d.])f\b/g,'$1'))(0,RowH,Size);

test('the name and its counter stay inside the row, also when a long name shrinks',()=>{
  const [top]=pick('the name',/Label\(Words,ValueL,([^,]+),Size,Tone\)/);
  for(const size of [28,26,20,14]){
    const y=value(top,size);
    assert.ok(y>=0 && y+size*LINE<=RowH,`size ${size}: ${y} to ${y+size*LINE} of ${RowH}`);
    assert.ok(Math.abs(y+size*.5-15)<1e-9,`size ${size} shares the middle of the other rows`);
  }
  const [y,size]=pick('the counter',/TEXT\("%d\/%d"\)[^;]*?,ValueR,([^,]+),([\d.]+)f,Muted/);
  assert.ok(value(y)>=0 && value(y)+size*LINE<=RowH);
});

test('selection and caret are as high as the letters and stay inside the frame',()=>{
  for(const [what,re] of [['selection',/bAll\) Fill\(DeepTeal,ValueL-3\.f,([^,]+),.*?,([^,]+)\);/],
      ['caret',/Fill\(Gold,ValueL\+.*?\+1\.f,([^,]+),3\.f,([^,]+)\);/]]){
    const [top,high]=pick(what,re).map(term=>value(term));
    assert.ok(top>=7 && top+high<=RowH-7,`${what} clear of the frame: ${top} to ${top+high}`);
    assert.ok(high>=20,`${what} is only ${high} high`);
  }
});
