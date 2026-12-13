import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createGame, reachableTiles, pathTo, hasLineOfSight, canAttackFrom,
  expectedDamage, doMove, doAttack, doHeal, endTurn, aiActUnit, aiTakeTurn,
  simulate, createCampaign, campaignBattle, campaignAdvance,
  livingUnits, getUnit, MAPS,
} from '../js/engine.js';

// Build a bare game on map 0 then reposition units for focused checks.
function sandbox() {
  const g = createGame(0, 42);
  for (const u of g.units) { u.alive = false; }
  return g;
}
function place(g, side, cls, x, y, hp) {
  const u = g.units.find((v) => v.side === side && v.cls === cls);
  u.x = x; u.y = y; u.alive = true; u.moved = false; u.acted = false;
  if (hp !== undefined) u.hp = hp;
  return u;
}

test('movement: terrain costs — forest costs 2, water impassable', () => {
  const g = sandbox();
  const knight = place(g, 'player', 'knight', 0, 1); // move 4; forest at (1,1),(2,1)
  const { dist } = reachableTiles(g, knight);
  assert.equal(dist.get('1,1'), 2, 'entering forest costs 2');
  assert.equal(dist.get('2,1'), 4, 'second forest tile costs 4 total');
  assert.equal(dist.has('3,1'), false, 'cannot afford plain beyond two forests (would be 5)');
  assert.equal(dist.get('0,0'), 1);
  // Water column x=4..5 on row 0: knight at (3,0) cannot cross or enter.
  const k2 = place(g, 'player', 'knight', 3, 0);
  const d2 = reachableTiles(g, k2).dist;
  assert.equal(d2.has('4,0'), false, 'water tile not enterable');
  assert.equal(d2.has('6,0'), false, 'cannot cross the river on row 0');
  // Bridge row 2 is open all the way: (3,2)->(6,2) costs 3.
  const k3 = place(g, 'player', 'knight', 3, 2);
  assert.equal(reachableTiles(g, k3).dist.get('6,2'), 3);
});

test('movement: enemies block passage, allies can be passed but not stopped on', () => {
  const g = sandbox();
  const knight = place(g, 'player', 'knight', 3, 2);
  place(g, 'enemy', 'brute', 5, 2); // sits on the bridge
  let dist = reachableTiles(g, knight).dist;
  assert.equal(dist.has('5,2'), false, 'cannot stop on enemy');
  assert.equal(dist.has('6,2'), false, 'enemy blocks the bridge chokepoint within move budget');
  // Replace blocker with an ally: pass-through allowed, stop not allowed.
  const brute = g.units.find((u) => u.cls === 'brute'); brute.alive = false;
  place(g, 'player', 'archer', 5, 2);
  dist = reachableTiles(g, knight).dist;
  assert.equal(dist.has('5,2'), false, 'cannot stop on ally');
  assert.equal(dist.get('6,2'), 3, 'can pass through ally');
});

test('pathTo returns a contiguous path within budget', () => {
  const g = createGame(0, 7);
  const knight = g.units.find((u) => u.cls === 'knight');
  const path = pathTo(g, knight, 3, 2);
  assert.ok(path && path.length >= 2);
  assert.deepEqual(path[0], { x: knight.x, y: knight.y });
  assert.deepEqual(path[path.length - 1], { x: 3, y: 2 });
  for (let i = 1; i < path.length; i++) {
    assert.equal(Math.abs(path[i].x - path[i - 1].x) + Math.abs(path[i].y - path[i - 1].y), 1);
  }
  assert.equal(pathTo(g, knight, 9, 0), null, 'far tile unreachable in one move');
});

test('line of sight: forest between blocks, target in forest is visible', () => {
  const g = sandbox();
  // Row 1: . F F . ~ ~ . F F .   forest at x=1,2 and x=7,8
  assert.equal(hasLineOfSight(g, 0, 1, 3, 1), false, 'forest at x=1,2 blocks');
  assert.equal(hasLineOfSight(g, 0, 1, 1, 1), true, 'adjacent forest tile itself is visible');
  assert.equal(hasLineOfSight(g, 0, 0, 3, 0), true, 'open row is clear');
  assert.equal(hasLineOfSight(g, 3, 3, 6, 3), true, 'water does not block sight');
});

test('combat: forest cover reduces damage, hill extends ranged reach', () => {
  const g = sandbox();
  const archer = place(g, 'player', 'archer', 0, 2);
  const bruteInForest = place(g, 'enemy', 'brute', 7, 1); // forest tile
  assert.equal(expectedDamage(g, archer, bruteInForest), 4, 'archer 6 - forest cover 2');
  const bruteOpen = place(g, 'enemy', 'brute', 6, 2);
  assert.equal(expectedDamage(g, archer, bruteOpen), 6, 'no cover on plain');
  // Archer max range 3; from hill (1,4) reach becomes 4.
  const a2 = place(g, 'player', 'archer', 1, 4);
  const far = place(g, 'enemy', 'brute', 5, 4); // distance 4, water between (no LoS block)
  assert.equal(canAttackFrom(g, a2, far, 1, 4), true, 'hill grants +1 range');
  assert.equal(canAttackFrom(g, a2, far, 1, 5), false, 'same shot from plain is out of range');
  // Archer minimum range 2: adjacent enemy cannot be shot.
  const adj = place(g, 'enemy', 'brute', 2, 4);
  assert.equal(canAttackFrom(g, a2, adj, 1, 4), false, 'archer cannot shoot adjacent');
});

test('combat: attack applies rolled damage, mage splash hits neighbours', () => {
  const g = sandbox();
  g.turn = 'player';
  const mage = place(g, 'player', 'mage', 3, 3);
  const brute = place(g, 'enemy', 'brute', 3, 4, 24);
  const skirm = place(g, 'enemy', 'skirmisher', 4, 4, 15);
  const far = place(g, 'enemy', 'hexer', 6, 4, 13);
  const res = doAttack(g, mage.id, brute.id);
  assert.equal(res.ok, true);
  assert.ok(res.damage >= 5 && res.damage <= 9, 'mage 7 ±2');
  assert.equal(brute.hp, 24 - res.damage);
  assert.equal(skirm.hp, 12, 'splash 3 on adjacent enemy');
  assert.equal(far.hp, 13, 'non-adjacent enemy untouched');
  assert.equal(doAttack(g, mage.id, brute.id).ok, false, 'cannot act twice');
});

test('heal: cleric restores HP within range, capped at max', () => {
  const g = sandbox();
  g.turn = 'player';
  const cleric = place(g, 'player', 'cleric', 1, 4);
  const knight = place(g, 'player', 'knight', 2, 4, 22);
  const res = doHeal(g, cleric.id, knight.id);
  assert.equal(res.ok, true);
  assert.equal(res.healed, 4, 'heal capped at missing HP');
  assert.equal(knight.hp, 26);
  const mage = place(g, 'player', 'mage', 1, 7, 5);
  assert.equal(doHeal(g, cleric.id, mage.id).ok, false, 'already acted / out of range');
});

test('turn flow: move+act once per phase, flags reset on own turn', () => {
  const g = createGame(0, 3);
  const knight = g.units.find((u) => u.cls === 'knight');
  assert.equal(doMove(g, knight.id, 2, 3).ok, true);
  assert.equal(doMove(g, knight.id, 3, 3).ok, false, 'second move refused');
  const brute = g.units.find((u) => u.cls === 'brute');
  assert.equal(doMove(g, brute.id, 7, 3).ok, false, 'enemy cannot move on player turn');
  endTurn(g);
  assert.equal(g.turn, 'enemy');
  assert.equal(doMove(g, brute.id, 7, 3).ok, true);
  endTurn(g);
  assert.equal(g.turn, 'player');
  assert.equal(g.round, 2);
  assert.equal(knight.moved, false, 'flags reset');
});

test('AI takes a kill when one is available', () => {
  const g = sandbox();
  g.turn = 'enemy';
  const brute = place(g, 'enemy', 'brute', 5, 3);
  const mage = place(g, 'player', 'mage', 5, 4, 5); // brute dmg 7 >= 5 hp
  const knight = place(g, 'player', 'knight', 5, 2, 26);
  const plan = aiActUnit(g, brute.id);
  assert.equal(plan.action, 'attack');
  assert.equal(plan.targetId, mage.id, 'AI finishes the wounded mage, not the full knight');
  assert.equal(mage.alive, false);
  assert.equal(knight.hp, 26);
});

test('AI healer patches the most wounded ally', () => {
  const g = sandbox();
  g.turn = 'enemy';
  const acolyte = place(g, 'enemy', 'acolyte', 8, 4);
  const brute = place(g, 'enemy', 'brute', 8, 3, 6);
  place(g, 'player', 'knight', 0, 0);
  const plan = aiActUnit(g, acolyte.id);
  assert.equal(plan.action, 'heal');
  assert.equal(plan.targetId, brute.id);
  assert.equal(brute.hp, 14, 'healed 8');
});

test('full-game simulation terminates with a winner on every map', () => {
  for (let m = 0; m < MAPS.length; m++) {
    for (let seed = 1; seed <= 12; seed++) {
      const { winner, rounds } = simulate(m, seed * 101 + m);
      assert.ok(['player', 'enemy', 'draw'].includes(winner), `map ${m} seed ${seed}`);
      assert.ok(rounds <= 61, 'terminates within round cap');
    }
  }
});

test('determinism: same seed, same outcome and final state', () => {
  const a = simulate(1, 12345);
  const b = simulate(1, 12345);
  assert.equal(a.winner, b.winner);
  assert.equal(a.rounds, b.rounds);
  const snap = (g) => g.units.map((u) => [u.cls, u.x, u.y, u.hp, u.alive].join(':')).join('|');
  assert.equal(snap(a.game), snap(b.game));
  const c = simulate(1, 999);
  assert.ok(c.winner); // different seed still completes
});

test('campaign: survivors heal half their missing HP, fallen stay fallen', () => {
  const campaign = createCampaign(555);
  const g = campaignBattle(campaign);
  // Force a player win with known damage: knight at 10/26, mage dead.
  for (const u of g.units) if (u.side === 'enemy') { u.alive = false; u.hp = 0; }
  const knight = g.units.find((u) => u.cls === 'knight'); knight.hp = 10;
  const mage = g.units.find((u) => u.cls === 'mage'); mage.hp = 0; mage.alive = false;
  g.winner = 'player';
  assert.equal(campaignAdvance(campaign, g), 'active');
  assert.equal(campaign.mapIndex, 1);
  assert.equal(campaign.playerHp.knight, 18, '10 + ceil(16/2)');
  assert.equal(campaign.playerHp.mage, 0);
  const g2 = campaignBattle(campaign);
  const k2 = g2.units.find((u) => u.cls === 'knight');
  const m2 = g2.units.find((u) => u.cls === 'mage');
  assert.equal(k2.hp, 18, 'carried HP into next battle');
  assert.equal(m2.alive, false, 'fallen unit absent from next battle');
  assert.equal(livingUnits(g2, 'player').length, 3);
});

test('campaign: defeat ends the campaign', () => {
  const campaign = createCampaign(1);
  const g = campaignBattle(campaign);
  g.winner = 'enemy';
  assert.equal(campaignAdvance(campaign, g), 'lost');
});

test('AI turn moves every living unit of the side exactly once', () => {
  const g = createGame(2, 77);
  endTurn(g); // enemy phase
  const before = livingUnits(g, 'enemy').length;
  const actions = aiTakeTurn(g, 'enemy');
  assert.equal(actions.length, before);
  assert.equal(g.turn, 'player', 'turn handed back');
  assert.equal(getUnit(g, actions[0].unitId).side, 'enemy');
});
