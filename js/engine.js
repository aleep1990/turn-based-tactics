// Emberfall Tactics — DOM-free game engine.
// Pure logic: grid, terrain, movement, combat, AI, campaign.
// Runs identically in the browser (ES module) and in Node for tests/sims.

// ---------- Seeded RNG (mulberry32) ----------
export function makeRng(seed) {
  let a = (seed >>> 0) || 1;
  return function rng() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- Static data ----------
export const TERRAIN = {
  '.': { name: 'plain', cost: 1, cover: 0 },
  F: { name: 'forest', cost: 2, cover: 2 }, // defender takes 2 less damage; blocks ranged line of sight
  H: { name: 'hill', cost: 2, cover: 0 },   // ranged units standing here get +1 max range
  '~': { name: 'water', cost: Infinity, cover: 0 },
};

export const CLASSES = {
  knight:  { label: 'Knight',  hp: 26, move: 4, minRange: 1, maxRange: 1, dmg: 8, glyph: 'K' },
  archer:  { label: 'Archer',  hp: 16, move: 4, minRange: 2, maxRange: 3, dmg: 6, glyph: 'A' },
  mage:    { label: 'Mage',    hp: 14, move: 3, minRange: 1, maxRange: 2, dmg: 7, glyph: 'M', splash: 3 },
  cleric:  { label: 'Cleric',  hp: 18, move: 4, minRange: 1, maxRange: 1, dmg: 4, glyph: 'C', heal: 8, healRange: 2 },
  brute:   { label: 'Brute',   hp: 26, move: 4, minRange: 1, maxRange: 1, dmg: 8, glyph: 'B' },
  skirmisher: { label: 'Skirmisher', hp: 16, move: 5, minRange: 2, maxRange: 3, dmg: 6, glyph: 'S' },
  hexer:   { label: 'Hexer',   hp: 14, move: 3, minRange: 1, maxRange: 2, dmg: 7, glyph: 'X', splash: 3 },
  acolyte: { label: 'Acolyte', hp: 18, move: 4, minRange: 1, maxRange: 1, dmg: 3, glyph: 'Y', heal: 8, healRange: 2 },
};

export const PLAYER_SQUAD = ['knight', 'archer', 'mage', 'cleric'];

export const MAPS = [
  {
    name: 'River Crossing',
    rows: [
      '....~~....',
      '.FF.~~.FF.',
      '.FF....FF.',
      '....~~....',
      '.H..~~..H.',
      '....~~....',
      '.FF....FF.',
      '....~~....',
    ],
    playerSpawns: [
      { cls: 'knight', x: 1, y: 3 }, { cls: 'archer', x: 0, y: 2 },
      { cls: 'mage', x: 0, y: 5 }, { cls: 'cleric', x: 1, y: 4 },
    ],
    enemySpawns: [
      { cls: 'brute', x: 8, y: 3 }, { cls: 'skirmisher', x: 9, y: 2 },
      { cls: 'hexer', x: 9, y: 5 }, { cls: 'acolyte', x: 8, y: 4 },
    ],
  },
  {
    name: 'Forest Ambush',
    rows: [
      '..F....F..',
      '.FFF..FFF.',
      '.F..HH..F.',
      '....HH....',
      '..F....F..',
      '.FFF..FFF.',
      '..F....F..',
      '..........',
    ],
    playerSpawns: [
      { cls: 'knight', x: 4, y: 7 }, { cls: 'archer', x: 3, y: 7 },
      { cls: 'mage', x: 6, y: 7 }, { cls: 'cleric', x: 5, y: 7 },
    ],
    enemySpawns: [
      { cls: 'brute', x: 4, y: 0 }, { cls: 'hexer', x: 5, y: 1 },
      { cls: 'skirmisher', x: 1, y: 3 }, { cls: 'skirmisher', x: 8, y: 3 },
    ],
  },
  {
    name: 'Hill Fort',
    rows: [
      '....HH....',
      '..F.HH.F..',
      '....~~....',
      '.FF.~~.FF.',
      '....~~....',
      '..H....H..',
      '.FF....FF.',
      '..........',
    ],
    playerSpawns: [
      { cls: 'knight', x: 4, y: 7 }, { cls: 'archer', x: 2, y: 6 },
      { cls: 'mage', x: 7, y: 6 }, { cls: 'cleric', x: 5, y: 7 },
    ],
    enemySpawns: [
      { cls: 'brute', x: 4, y: 1 },
      { cls: 'skirmisher', x: 4, y: 0 }, { cls: 'skirmisher', x: 5, y: 0 },
      { cls: 'hexer', x: 3, y: 1 }, { cls: 'acolyte', x: 6, y: 1 },
    ],
  },
];

const MAX_ROUNDS = 60;
const key = (x, y) => x + ',' + y;
export const manhattan = (ax, ay, bx, by) => Math.abs(ax - bx) + Math.abs(ay - by);

// ---------- Game setup ----------
export function createGame(mapIndex, seed, opts = {}) {
  const map = MAPS[mapIndex];
  if (!map) throw new Error('unknown map ' + mapIndex);
  const height = map.rows.length;
  const width = map.rows[0].length;
  let nextId = 1;
  const mk = (spawn, side) => {
    const c = CLASSES[spawn.cls];
    const carried = opts.playerHp && side === 'player' ? opts.playerHp[spawn.cls] : undefined;
    return {
      id: nextId++, side, cls: spawn.cls, label: c.label, glyph: c.glyph,
      x: spawn.x, y: spawn.y,
      maxHp: c.hp,
      hp: carried === undefined ? c.hp : Math.max(0, Math.min(c.hp, carried)),
      alive: carried === undefined ? true : carried > 0,
      moved: false, acted: false,
    };
  };
  const units = [
    ...map.playerSpawns.map((s) => mk(s, 'player')),
    ...map.enemySpawns.map((s) => mk(s, 'enemy')),
  ];
  return {
    mapIndex, mapName: map.name, width, height,
    tiles: map.rows.map((r) => r.split('')),
    units, turn: 'player', round: 1,
    rng: makeRng(seed), seed,
    winner: null, log: [`Battle ${mapIndex + 1}: ${map.name}`],
  };
}

export const unitAt = (game, x, y) =>
  game.units.find((u) => u.alive && u.x === x && u.y === y) || null;
export const getUnit = (game, id) => game.units.find((u) => u.id === id) || null;
export const livingUnits = (game, side) =>
  game.units.filter((u) => u.alive && (!side || u.side === side));
export const tileAt = (game, x, y) =>
  x < 0 || y < 0 || x >= game.width || y >= game.height ? null : game.tiles[y][x];

// ---------- Movement (Dijkstra over terrain costs) ----------
// Enemies block passage entirely; allies can be passed through but not stopped on.
export function reachableTiles(game, unit) {
  const budget = CLASSES[unit.cls].move;
  const dist = new Map([[key(unit.x, unit.y), 0]]);
  const parent = new Map();
  const pq = [[0, unit.x, unit.y]];
  while (pq.length) {
    let bi = 0;
    for (let i = 1; i < pq.length; i++) if (pq[i][0] < pq[bi][0]) bi = i;
    const [d, x, y] = pq.splice(bi, 1)[0];
    if (d > dist.get(key(x, y))) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      const t = tileAt(game, nx, ny);
      if (t === null) continue;
      const step = TERRAIN[t].cost;
      if (!isFinite(step)) continue;
      const occ = unitAt(game, nx, ny);
      if (occ && occ.side !== unit.side) continue;
      const nd = d + step;
      if (nd > budget) continue;
      if (nd < (dist.get(key(nx, ny)) ?? Infinity)) {
        dist.set(key(nx, ny), nd);
        parent.set(key(nx, ny), key(x, y));
        pq.push([nd, nx, ny]);
      }
    }
  }
  // Stoppable tiles: reachable and not occupied by someone else.
  const stoppable = new Map();
  for (const [k, d] of dist) {
    const [x, y] = k.split(',').map(Number);
    const occ = unitAt(game, x, y);
    if (!occ || occ.id === unit.id) stoppable.set(k, d);
  }
  return { dist: stoppable, parent };
}

export function pathTo(game, unit, tx, ty) {
  const { dist, parent } = reachableTiles(game, unit);
  if (!dist.has(key(tx, ty))) return null;
  const path = [];
  let cur = key(tx, ty);
  while (cur) {
    const [x, y] = cur.split(',').map(Number);
    path.unshift({ x, y });
    cur = parent.get(cur);
  }
  return path;
}

// ---------- Line of sight ----------
// Bresenham between tile centers; forest tiles strictly between block the shot.
export function hasLineOfSight(game, ax, ay, bx, by) {
  let x = ax, y = ay;
  const dx = Math.abs(bx - ax), dy = Math.abs(by - ay);
  const sx = ax < bx ? 1 : -1, sy = ay < by ? 1 : -1;
  let err = dx - dy;
  while (!(x === bx && y === by)) {
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x += sx; }
    if (e2 < dx) { err += dx; y += sy; }
    if (x === bx && y === by) break;
    if (tileAt(game, x, y) === 'F') return false;
  }
  return true;
}

// ---------- Combat ----------
export function maxRangeFrom(game, unit, x, y) {
  const c = CLASSES[unit.cls];
  const hillBonus = c.maxRange > 1 && tileAt(game, x, y) === 'H' ? 1 : 0;
  return c.maxRange + hillBonus;
}

export function canAttackFrom(game, unit, target, fx, fy) {
  if (!target.alive || target.side === unit.side) return false;
  const c = CLASSES[unit.cls];
  const d = manhattan(fx, fy, target.x, target.y);
  if (d < c.minRange || d > maxRangeFrom(game, unit, fx, fy)) return false;
  if (d > 1 && !hasLineOfSight(game, fx, fy, target.x, target.y)) return false;
  return true;
}

export function attackTargetsFrom(game, unit, fx, fy) {
  return livingUnits(game).filter((t) => canAttackFrom(game, unit, t, fx, fy));
}

export function healTargetsFrom(game, unit, fx, fy) {
  const c = CLASSES[unit.cls];
  if (!c.heal) return [];
  return livingUnits(game, unit.side).filter(
    (t) => t.hp < t.maxHp && manhattan(fx, fy, t.x, t.y) <= c.healRange);
}

// Expected damage before the ±1 roll (used by AI scoring and UI preview).
export function expectedDamage(game, attacker, target) {
  const cover = TERRAIN[tileAt(game, target.x, target.y)].cover;
  return Math.max(1, CLASSES[attacker.cls].dmg - cover);
}

function checkWinner(game) {
  const p = livingUnits(game, 'player').length;
  const e = livingUnits(game, 'enemy').length;
  if (p === 0 && e === 0) game.winner = 'draw';
  else if (e === 0) game.winner = 'player';
  else if (p === 0) game.winner = 'enemy';
  if (game.winner) game.log.push(game.winner === 'draw' ? 'Both squads fall — draw.'
    : (game.winner === 'player' ? 'Victory!' : 'Defeat.'));
  return game.winner;
}

function applyDamage(game, target, amount, sourceLabel) {
  target.hp -= amount;
  if (target.hp <= 0) {
    target.hp = 0; target.alive = false;
    game.log.push(`${target.label} (${target.side}) is slain by ${sourceLabel}.`);
  }
}

export function doMove(game, unitId, tx, ty) {
  const unit = getUnit(game, unitId);
  if (!unit || !unit.alive || game.winner) return { ok: false, reason: 'no unit' };
  if (unit.side !== game.turn) return { ok: false, reason: 'not your turn' };
  if (unit.moved) return { ok: false, reason: 'already moved' };
  const { dist } = reachableTiles(game, unit);
  if (!dist.has(key(tx, ty))) return { ok: false, reason: 'unreachable' };
  unit.x = tx; unit.y = ty; unit.moved = true;
  return { ok: true };
}

export function doAttack(game, unitId, targetId) {
  const unit = getUnit(game, unitId);
  const target = getUnit(game, targetId);
  if (!unit || !target || !unit.alive || game.winner) return { ok: false, reason: 'no unit' };
  if (unit.side !== game.turn) return { ok: false, reason: 'not your turn' };
  if (unit.acted) return { ok: false, reason: 'already acted' };
  if (!canAttackFrom(game, unit, target, unit.x, unit.y)) return { ok: false, reason: 'out of range / no line of sight' };
  unit.acted = true;
  const roll = Math.floor(game.rng() * 5) - 2; // -2..+2
  const dmg = Math.max(1, expectedDamage(game, unit, target) + roll);
  game.log.push(`${unit.label} hits ${target.label} for ${dmg}.`);
  applyDamage(game, target, dmg, unit.label);
  const splash = CLASSES[unit.cls].splash;
  if (splash) {
    for (const other of livingUnits(game, target.side)) {
      if (other.id !== target.id && manhattan(other.x, other.y, target.x, target.y) === 1) {
        const sd = Math.max(1, splash - TERRAIN[tileAt(game, other.x, other.y)].cover);
        game.log.push(`Splash hits ${other.label} for ${sd}.`);
        applyDamage(game, other, sd, unit.label + "'s splash");
      }
    }
  }
  checkWinner(game);
  return { ok: true, damage: dmg };
}

export function doHeal(game, unitId, targetId) {
  const unit = getUnit(game, unitId);
  const target = getUnit(game, targetId);
  const c = unit && CLASSES[unit.cls];
  if (!unit || !target || !c || !c.heal || game.winner) return { ok: false, reason: 'cannot heal' };
  if (unit.side !== game.turn) return { ok: false, reason: 'not your turn' };
  if (unit.acted) return { ok: false, reason: 'already acted' };
  if (target.side !== unit.side || !target.alive) return { ok: false, reason: 'bad target' };
  if (manhattan(unit.x, unit.y, target.x, target.y) > c.healRange) return { ok: false, reason: 'out of range' };
  unit.acted = true;
  const amount = Math.min(c.heal, target.maxHp - target.hp);
  target.hp += amount;
  game.log.push(`${unit.label} heals ${target.label} for ${amount}.`);
  return { ok: true, healed: amount };
}

export function endTurn(game) {
  if (game.winner) return game.turn;
  game.turn = game.turn === 'player' ? 'enemy' : 'player';
  if (game.turn === 'player') {
    game.round++;
    if (game.round > MAX_ROUNDS) {
      const frac = (side) => livingUnits(game, side)
        .reduce((s, u) => s + u.hp / u.maxHp, 0);
      const pf = frac('player'), ef = frac('enemy');
      game.winner = pf === ef ? 'draw' : pf > ef ? 'player' : 'enemy';
      game.log.push(`Round limit reached — ${game.winner} wins on remaining strength.`);
    }
  }
  for (const u of game.units) if (u.side === game.turn) { u.moved = false; u.acted = false; }
  return game.turn;
}

// ---------- AI ----------
// Scores every (destination, action) pair: kill > damage (focus weakest)
// > heal > approach/cover positioning. Deterministic given game state.
export function aiPlanUnit(game, unit) {
  const { dist } = reachableTiles(game, unit);
  const destinations = unit.moved
    ? [{ x: unit.x, y: unit.y }]
    : [...dist.keys()].map((k) => { const [x, y] = k.split(',').map(Number); return { x, y }; });
  const enemies = livingUnits(game).filter((u) => u.side !== unit.side);
  let best = null;
  const consider = (score, plan) => { if (!best || score > best.score) best = { score, ...plan }; };

  for (const dest of destinations) {
    const tile = tileAt(game, dest.x, dest.y);
    const coverBonus = TERRAIN[tile].cover * 1.5;
    const hillBonus = tile === 'H' && CLASSES[unit.cls].maxRange > 1 ? 2 : 0;
    const nearest = enemies.length
      ? Math.min(...enemies.map((e) => manhattan(dest.x, dest.y, e.x, e.y))) : 0;
    const movePenalty = manhattan(dest.x, dest.y, unit.x, unit.y) * 0.05;
    // Exposure: standing next to several enemies is dangerous for fragile units.
    const adjacentFoes = enemies.filter((e) => manhattan(dest.x, dest.y, e.x, e.y) === 1).length;
    const exposure = adjacentFoes * (unit.maxHp <= 16 ? 3 : 1);
    const base = coverBonus + hillBonus - nearest * 1.2 - movePenalty - exposure;

    if (!unit.acted) {
      for (const target of attackTargetsFrom(game, unit, dest.x, dest.y)) {
        const dmg = expectedDamage(game, unit, target);
        let score = base + dmg * 4 + (1 - target.hp / target.maxHp) * 10;
        if (dmg >= target.hp) score += 100 + target.maxHp; // take the kill
        const splash = CLASSES[unit.cls].splash;
        if (splash) {
          for (const o of enemies) {
            if (o.id !== target.id && manhattan(o.x, o.y, target.x, target.y) === 1) {
              score += Math.max(1, splash - TERRAIN[tileAt(game, o.x, o.y)].cover) * 3;
              if (splash >= o.hp) score += 60;
            }
          }
        }
        consider(score, { dest, action: 'attack', targetId: target.id });
      }
      for (const target of healTargetsFrom(game, unit, dest.x, dest.y)) {
        const amount = Math.min(CLASSES[unit.cls].heal, target.maxHp - target.hp);
        const urgency = (1 - target.hp / target.maxHp) * 12;
        consider(base + amount * 4 + urgency, { dest, action: 'heal', targetId: target.id });
      }
    }
    consider(base, { dest, action: 'wait' });
  }
  return best;
}

export function aiActUnit(game, unitId) {
  const unit = getUnit(game, unitId);
  if (!unit || !unit.alive || game.winner || unit.side !== game.turn) return null;
  const plan = aiPlanUnit(game, unit);
  if (!plan) return null;
  const performed = [];
  if (!unit.moved && (plan.dest.x !== unit.x || plan.dest.y !== unit.y)) {
    if (doMove(game, unit.id, plan.dest.x, plan.dest.y).ok) performed.push('move');
  }
  if (plan.action === 'attack' && doAttack(game, unit.id, plan.targetId).ok) performed.push('attack');
  else if (plan.action === 'heal' && doHeal(game, unit.id, plan.targetId).ok) performed.push('heal');
  unit.moved = true; unit.acted = true;
  return { unitId, ...plan, performed };
}

// Whole side phase. Healers act after damage dealers so they can patch fresh wounds.
export function aiTakeTurn(game, side) {
  const actions = [];
  const order = livingUnits(game, side)
    .sort((a, b) => (CLASSES[a.cls].heal ? 1 : 0) - (CLASSES[b.cls].heal ? 1 : 0));
  for (const unit of order) {
    if (game.winner) break;
    const a = aiActUnit(game, unit.id);
    if (a) actions.push(a);
  }
  if (!game.winner) endTurn(game);
  return actions;
}

// ---------- Simulation & campaign ----------
export function simulate(mapIndex, seed) {
  const game = createGame(mapIndex, seed);
  let guard = 0;
  while (!game.winner && guard++ < MAX_ROUNDS * 2 + 5) {
    aiTakeTurn(game, game.turn);
  }
  return { winner: game.winner || 'draw', rounds: game.round, game };
}

export function createCampaign(seed) {
  return { seed, mapIndex: 0, playerHp: null, status: 'active' };
}

// Start the next battle of a campaign with carried-over squad health.
export function campaignBattle(campaign) {
  return createGame(campaign.mapIndex, campaign.seed + campaign.mapIndex * 7919,
    { playerHp: campaign.playerHp || undefined });
}

// Record a finished battle: survivors heal half their missing HP; the fallen
// stay fallen. Returns campaign status: 'active' | 'won' | 'lost'.
export function campaignAdvance(campaign, game) {
  if (game.winner !== 'player') { campaign.status = 'lost'; return campaign.status; }
  const carried = {};
  for (const cls of PLAYER_SQUAD) {
    const u = game.units.find((x) => x.side === 'player' && x.cls === cls);
    carried[cls] = u && u.alive ? u.hp + Math.ceil((u.maxHp - u.hp) / 2) : 0;
  }
  campaign.playerHp = carried;
  campaign.mapIndex++;
  campaign.status = campaign.mapIndex >= MAPS.length ? 'won' : 'active';
  return campaign.status;
}
