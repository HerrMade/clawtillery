'use strict';
// How a match with four crews ends under every rule set: the tide, the last cat, a shared knockout, a draw,
// and the first legal shot of the game after it. Rotation.test.cjs covers turn order and the tide rules as such.
// The test marked [patch] needs the duck change for Tools/sim.balance.json and fails without it.
const test = require('node:test');
const assert = require('node:assert/strict');
const {Match} = require('../runtime/Match.cjs');
const {CT} = globalThis;

const SEATS = 4, FLOOR = 200, STAND = 212, SKY = 5000;
// Last dry round of each rule set, as promised in its description.
const DRY = {standard: 12, mayhem: 12, artillery: 12, brawl: 12, builders: 12, quick: 6, cratechaos: 12, cratecraze: 12};
const RULES = {players: SEATS, catsPerTeam: 4, bots: 0, crateRate: 0, tideRule: 'draw', safeStart: false, funLoot: false};

const named = (events, name) => events.filter(e => e.e === name);
const winners = events => named(events, 'over').map(e => e.winner);
const crew = (s, team) => s.cats.filter(c => c.team === team);
const retire = cats => cats.forEach(c => Object.assign(c, {alive: false, hp: 0, state: 'dead'}));

// Flat ground with the cats far apart. Health, stock, turn and tide stay as the game itself dealt them.
function arena(scheme, options) {
  const m = new Match({...RULES, level: 'backyard', seed: 11, scheme, ...options}), s = m.sim;
  s.terrain.generate((x, y) => FLOOR - y);
  Object.assign(s.level, {props: [], fixtures: []});
  s.cats.forEach((c, i) => Object.assign(c, {x: 410 + i % 4 * 260, y: STAND, z: 410 + Math.floor(i / 4) * 260}));
  s.takeEvents();
  return m;
}
// The end of a turn without its idle seconds.
function handover(s) {
  s.activeTeam().played = true;
  s.turn.phase = 'settle';
  s._nextTurn();
  return s.takeEvents();
}
// Jump to the last turn of the last dry round, with the sea already above the ground.
function brink(s, round) {
  s.teams.forEach(t => { t.played = true; });
  Object.assign(s.turn, {round, team: (s.turn.firstTeam + SEATS - 1) % SEATS, waterLevel: FLOOR + 100});
}
// Real ticks. Returns the events of each tick.
function play(m, done, limit = 12000) {
  const ticks = [];
  while (!done()) {
    assert.ok(ticks.length < limit, `phase ${m.sim.turn.phase} is stuck after ${limit} ticks`);
    ticks.push(m.step());
  }
  return ticks;
}
// The shortest click that charges and releases.
function click(m) {
  m.input({key: 'MOUSE1', down: true});
  const first = m.step();
  m.input({key: 'MOUSE1', down: false});
  return [first, m.step()];
}
// Only the first cat of every crew is left. They stand together and a real grenade goes off between them.
function lastStand(m, heir) {
  const s = m.sim, T = s.turn, last = s.teams.map(t => s.catById(t.catIds[0])), me = s.activeCat();
  retire(s.cats.filter(c => !last.includes(c)));
  last.forEach((c, i) => Object.assign(c, {x: 800 + [-12, 12, 12, -12][i], z: 800 + [-12, -12, 12, 12][i],
    hp: i === heir ? 100 : 1}));
  play(m, () => T.phase === 'aim');
  s.teams.forEach(t => { t.played = true; }); // nobody is under the guard for the first turn any more
  Object.assign(me, {yaw: Math.atan2(800 - me.z, 800 - me.x), pitch: 1.2});
  s.teams[me.team].ammo.hairball ||= 1; // "Kistenwahn" only finds it in crates
  m.input({weapon: 'hairball'});
  m.input({key: '1', down: true});
  const ticks = [...click(m), ...play(m, () => T.phase === 'over')], events = ticks.flat();
  assert.deepEqual(named(events, 'fire').map(e => [e.weapon, e.catId]), [['hairball', me.id]]);
  const blast = ticks.find(tick => tick.some(e => e.e === 'boom' && e.weapon === 'hairball'));
  assert.equal(named(blast, 'dmg').filter(e => e.fatal).length, heir === undefined ? 4 : 3, 'knocked out in one tick');
  assert.deepEqual(named(events, 'turn'), [], 'no turn between the knockout and the verdict');
  return events;
}

test('every rule set is covered', () => assert.deepEqual(Object.keys(DRY).sort(), Object.keys(CT.SCHEMES).sort()));

Object.entries(DRY).forEach(([scheme, dry], index) => {
  test(`${scheme}: ${dry} dry rounds, then a rising tide and one draw after equal turns`, () => {
    const s = arena(scheme).sim, T = s.turn, turns = [0, 0, 0, 0], events = [];
    T.waterLevel = FLOOR - 12;
    turns[T.team]++;
    while (T.phase !== 'over') {
      assert.ok(T.round < dry + 4, `round ${T.round} without a verdict`);
      events.push(...handover(s));
    }
    for (const e of named(events, 'turn')) turns[e.team]++;
    assert.deepEqual(named(events, 'waterRise').map(e => [e.round, e.rise, e.level]),
      [[dry + 1, 12, FLOOR], [dry + 2, 12, FLOOR + 12], [dry + 3, 12, FLOOR + 24]]);
    assert.deepEqual(turns, Array(SEATS).fill(dry + 2));
    assert.deepEqual([winners(events), T.winner, T.round], [[-1], -1, dry + 3]);
    assert.equal(named(events, 'drown').filter(e => e.tide).length, 16);
    for (const text of ['Letzte trockene Runde', 'Hochwasser!'])
      assert.equal(named(events, 'msg').filter(e => e.text.startsWith(text)).length, 1, text);
  });

  test(`${scheme}: the last cat above the water wins, although a rival was next`, () => {
    const s = arena(scheme).sim, T = s.turn, [a, b] = [2, 3].map(k => (T.firstTeam + k) % SEATS);
    const loner = crew(s, a)[2], heir = crew(s, b)[1];
    brink(s, dry);
    loner.y = heir.y = SKY;
    const up = () => named(handover(s), 'turn').map(e => [e.team, e.catId, e.round]);
    assert.deepEqual(up(), [[a, loner.id, dry + 1]], 'the drowned opening seats are skipped');
    assert.deepEqual(up(), [[b, heir.id, dry + 1]]);
    loner.y = STAND;
    const events = handover(s);
    assert.deepEqual([winners(events), T.winner, T.round], [[b], b, dry + 2]);
    assert.deepEqual(named(events, 'turn'), []);
    assert.deepEqual(s.cats.filter(c => c.alive), [heir]);
  });

  test(`${scheme}: one grenade for the last four is a draw, and the next game opens cleanly`, () => {
    const old = arena(scheme), first = old.sim.turn.firstTeam;
    assert.deepEqual(winners(lastStand(old)), [-1]);
    assert.equal(old.snapshot().turn.winner, -1);
    assert.ok(old.sim.cats.every(c => !c.alive));
    assert.deepEqual([old.input({key: 'MOUSE1', down: true}), old.step(), old.sim.turn.phase], [false, [], 'over']);

    // The room hands the opening on to the next seat.
    const seat = (first + 1) % SEATS, m = arena(scheme, {startSeat: seat}), s = m.sim, T = s.turn, {id} = s.activeCat();
    assert.deepEqual([T.phase, T.round, T.firstTeam, T.team, T.catId, T.winner],
      ['start', 1, seat, seat, s.teams[seat].catIds[0], null]);
    assert.equal(T.waterLevel, s.level.waterLevel);
    assert.ok(s.cats.every(c => c.alive && c.hp === s.cfg.hp));
    const {weapon} = T, stock = s.teams[seat].ammo[weapon];
    assert.ok(s._canUse(seat, weapon) && CT.WEAPONS[weapon].kind === 'power', weapon);

    const early = [...click(m), ...play(m, () => T.phase !== 'start')].flat();
    assert.deepEqual([named(early, 'fire'), T.phase, T.charging], [[], 'aim', false], 'a click before the turn is no shot');
    const shots = [...click(m), ...click(m)].flat();
    assert.deepEqual(named(shots, 'fire').map(e => [e.weapon, e.catId]), [[weapon, id]], 'exactly one shot');
    assert.equal(s.teams[seat].ammo[weapon], stock < 0 ? stock : stock - 1);
    play(m, () => T.team !== seat);
    assert.deepEqual([T.phase, T.team, T.round], ['start', (seat + 1) % SEATS, 1]);
  });

  test(`${scheme}: the only survivor of a shared knockout wins from any seat`, () => {
    const m = arena(scheme), heir = (m.sim.turn.firstTeam + index) % SEATS;
    assert.deepEqual(winners(lastStand(m, heir)), [heir]);
    assert.deepEqual(m.sim.cats.filter(c => c.alive).map(c => c.team), [heir]);
  });
});

test('points rule: two cats beat one, exact HP breaks a tie and a rescue is tried before counting',()=>{
 for(const mode of ['cats','hp','rescue']){
  const s=arena('standard',{tideRule:'points'}).sim;
  brink(s,DRY.standard);
  retire(crew(s,0).slice(2));retire(crew(s,1).slice(mode==='hp'?2:1));
  retire(crew(s,2));retire(crew(s,3));
  for(const c of crew(s,0).filter(c=>c.alive))c.hp=2;
  for(const c of crew(s,1).filter(c=>c.alive))c.hp=8;
  if(mode==='rescue'){
    const c=crew(s,1)[0];
    c.charm=true;c.spawn={x:1200,z:1000};
    s.terrain.generate((x,y,z)=>(Math.hypot(x-1200,z-1000)<150?410:FLOOR)-y);
    assert.ok(s._tideRescue(320));
  }
  const events=handover(s),v=named(events,'over');
  if(mode==='rescue'){
    assert.equal(s.turn.tideVerdict,undefined);
    assert.ok(crew(s,1)[0].alive);assert.equal(crew(s,1)[0].charm,false);
    assert.deepEqual(winners(events),[1]);
  }else{
    assert.equal(v.length,1);
    assert.deepEqual([v[0].winner,v[0].tideVerdict,v[0].tideScore],
      mode==='hp'?[1,'LP',[16,4]]:[0,'Katzen',[2,1]]);
  }
 }
});

test('points rule: two equal leaders share a draw, a single healthy cat does not overtake them', () => {
  const s = arena('standard', {tideRule: 'points'}).sim;
  brink(s, DRY.standard);
  [2, 1, 2, 1].forEach((left, team) => {
    retire(crew(s, team).slice(left));
    for (const c of crew(s, team).slice(0, left)) c.hp = left === 2 ? 50 : 900;
  });
  const events = handover(s), [verdict] = named(events, 'over');
  assert.deepEqual([winners(events), verdict.tideVerdict], [[-1], undefined]);
  assert.equal(named(events, 'drown').length, 6);
});

test('a raised bath duck breaks at the waterline in both the prediction and the real shot', () => {
  const m=new Match({...RULES,level:'bath',scheme:'standard',seed:476}),s=m.sim;
  const i=s.level.props.findIndex(p=>p.kind==='duck'),p=s.level.props[i],anchor=p.y;
  s.turn.waterLevel=264;
  const y=s.turn.waterLevel+p.h*.5;
  assert.ok(CT.Levels.contact(s,p.x,y,p.z,0,null,i),'duck still has collision at the new height');
  assert.equal(CT.breakChain(s,p.x,anchor+10,p.z,15).some(q=>q.kind==='duck'),false);
  assert.equal(CT.breakChain(s,p.x,y,p.z,15).some(q=>q.kind==='duck'),true);
  CT.Arcade.blast(s,p.x,y,p.z,15,22,s.activeCat().id);
  assert.equal(s.pendingBreaks.filter(b=>b.i===i).length,1);
  const hits=[];
  for(let n=0;n<40;n++)hits.push(...named(m.step(),'boom'));
  assert.ok(hits.some(e=>e.x===p.x&&e.z===p.z&&e.y===274),'blast must originate from the floating duck');
  assert.equal(s.broken.filter(n=>n===i).length,1);
  assert.equal(p.y,anchor,'the support under the duck is never moved');
});

test('[patch] bath: four idle crews on the floating ducks do not keep the match open for ever', t => {
  const m = new Match({...RULES, level: 'bath', seed: 476, scheme: 'standard', catsPerTeam: 1, turnTime: 1, retreat: 1});
  const s = m.sim, T = s.turn, {height} = s.level, ducks = s.level.props.filter(p => p.kind === 'duck');
  assert.equal(ducks.length, SEATS, 'one duck for each crew');
  s.cats.forEach((c, i) => Object.assign(c, {x: ducks[i].x, y: ducks[i].y + ducks[i].h + 9.3, z: ducks[i].z,
    vx: 0, vy: 0, vz: 0, state: 'idle', grounded: true}));
  // The mounts of the taps are the highest ground of this map.
  const peak = Math.max(...s.level.fixtures.map(f => f.y));
  for (let ticks = 0; T.phase !== 'over'; ticks++) {
    const standing = s.cats.filter(c => c.alive).length;
    assert.ok(ticks < 60000, `phase ${T.phase} is stuck`);
    if (T.waterLevel < peak - 16) assert.equal(standing, SEATS, `round ${T.round}: ducks carry while there is land`);
    assert.ok(T.waterLevel <= height,
      `round ${T.round}: the sea at ${T.waterLevel} covers the whole map (${height}), ${standing} crews still take turns`);
    m.step();
  }
  t.diagnostic(`verdict in round ${T.round}, sea at ${T.waterLevel}, highest ground ${peak}`);
  assert.equal(T.winner, -1);
});
