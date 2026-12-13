// Browser UI for Emberfall Tactics. All rules live in engine.js;
// this file only renders state and translates clicks into engine calls.
import {
  createCampaign, campaignBattle, campaignAdvance, reachableTiles,
  attackTargetsFrom, healTargetsFrom, expectedDamage, doMove, doAttack,
  doHeal, endTurn, aiActUnit, livingUnits, unitAt, getUnit, CLASSES, MAPS,
} from './engine.js';

const boardEl = document.getElementById('board');
const statusEl = document.getElementById('status');
const panelEl = document.getElementById('panel');
const logEl = document.getElementById('log');
const endTurnBtn = document.getElementById('endTurn');
const restartBtn = document.getElementById('restart');

const TERRAIN_CLASS = { '.': 'plain', F: 'forest', H: 'hill', '~': 'water' };
const TERRAIN_MARK = { '.': '', F: '♣', H: '▲', '~': '≈' };

let campaign, game, selectedId = null, busy = false, logShown = 0;

function newCampaign() {
  const seed = (Date.now() % 2147483647) || 1;
  campaign = createCampaign(seed);
  startBattle();
}

function startBattle() {
  game = campaignBattle(campaign);
  selectedId = null;
  logShown = 0;
  logEl.innerHTML = '';
  render();
}

function selected() { return selectedId ? getUnit(game, selectedId) : null; }

function render() {
  statusEl.textContent =
    `Battle ${campaign.mapIndex + 1}/${MAPS.length} — ${game.mapName} · Round ${game.round} · ` +
    (game.winner ? 'Battle over' : game.turn === 'player' ? 'Your turn' : 'Enemy turn');
  boardEl.style.gridTemplateColumns = `repeat(${game.width}, 52px)`;

  const unit = selected();
  const reach = unit && !unit.moved ? reachableTiles(game, unit).dist : new Map();
  const targets = unit && !unit.acted
    ? new Set(attackTargetsFrom(game, unit, unit.x, unit.y).map((t) => t.id)) : new Set();
  const heals = unit && !unit.acted
    ? new Set(healTargetsFrom(game, unit, unit.x, unit.y).map((t) => t.id)) : new Set();

  boardEl.innerHTML = '';
  for (let y = 0; y < game.height; y++) {
    for (let x = 0; x < game.width; x++) {
      const tile = document.createElement('div');
      const t = game.tiles[y][x];
      tile.className = 'tile ' + TERRAIN_CLASS[t];
      tile.textContent = TERRAIN_MARK[t];
      if (reach.has(x + ',' + y)) tile.classList.add('reachable');
      const occ = unitAt(game, x, y);
      if (occ) {
        if (targets.has(occ.id)) tile.classList.add('targetable');
        if (heals.has(occ.id)) tile.classList.add('healable');
        if (occ.id === selectedId) tile.classList.add('selected');
        const el = document.createElement('div');
        el.className = 'unit ' + occ.side +
          (occ.side === 'player' && occ.moved && occ.acted ? ' spent' : '');
        el.innerHTML = `${occ.glyph}<small>${occ.hp}/${occ.maxHp}</small>`;
        tile.appendChild(el);
      }
      tile.addEventListener('click', () => onTileClick(x, y));
      boardEl.appendChild(tile);
    }
  }

  // Append any new log lines.
  for (; logShown < game.log.length; logShown++) {
    const line = document.createElement('div');
    line.textContent = game.log[logShown];
    logEl.appendChild(line);
  }
  logEl.scrollTop = logEl.scrollHeight;
  endTurnBtn.disabled = busy || !!game.winner || game.turn !== 'player';
  describe(unit);
}

function describe(unit) {
  if (game.winner) {
    panelEl.textContent = game.winner === 'player'
      ? (campaign.mapIndex + 1 >= MAPS.length
          ? 'Campaign won! Restart to play again.'
          : 'Battle won — advancing to the next map…')
      : 'Your squad has fallen. Restart the campaign to try again.';
    return;
  }
  if (!unit) {
    panelEl.textContent = 'Select one of your units (blue). Each unit may move once and act once per turn, in either order.';
    return;
  }
  const c = CLASSES[unit.cls];
  const bits = [`${unit.label} — HP ${unit.hp}/${unit.maxHp}, move ${c.move}, ` +
    `range ${c.minRange}–${c.maxRange}, damage ${c.dmg}±2`];
  if (c.splash) bits.push(`splash ${c.splash} to enemies adjacent to the target`);
  if (c.heal) bits.push(`heal ${c.heal} within ${c.healRange} tiles (click a green-outlined ally)`);
  bits.push(unit.moved ? 'moved ✓' : 'can move', unit.acted ? 'acted ✓' : 'can act');
  panelEl.textContent = bits.join(' · ');
}

function onTileClick(x, y) {
  if (busy || game.winner || game.turn !== 'player') return;
  const occ = unitAt(game, x, y);
  const unit = selected();

  if (unit && occ && occ.side === 'enemy' && !unit.acted) {
    if (doAttack(game, unit.id, occ.id).ok) { afterPlayerAction(); return; }
  }
  if (unit && occ && occ.side === 'player' && occ.id !== unit.id && !unit.acted) {
    if (doHeal(game, unit.id, occ.id).ok) { afterPlayerAction(); return; }
    selectedId = occ.id; render(); return;
  }
  if (occ && occ.side === 'player') { selectedId = occ.id; render(); return; }
  if (unit && !unit.moved && doMove(game, unit.id, x, y).ok) { afterPlayerAction(); return; }
  selectedId = null;
  render();
}

function afterPlayerAction() {
  const unit = selected();
  if (unit && (!unit.alive || (unit.moved && unit.acted))) selectedId = null;
  render();
  maybeFinishBattle();
}

function maybeFinishBattle() {
  if (!game.winner) return;
  if (game.winner === 'player') {
    const status = campaignAdvance(campaign, game);
    render();
    if (status === 'active') setTimeout(startBattle, 1600);
  } else {
    campaignAdvance(campaign, game);
    render();
  }
}

endTurnBtn.addEventListener('click', () => {
  if (busy || game.winner || game.turn !== 'player') return;
  selectedId = null;
  endTurn(game);
  busy = true;
  render();
  // Enemy phase, one unit at a time so the player can follow the action.
  const queue = livingUnits(game, 'enemy')
    .sort((a, b) => (CLASSES[a.cls].heal ? 1 : 0) - (CLASSES[b.cls].heal ? 1 : 0))
    .map((u) => u.id);
  const step = () => {
    if (game.winner || queue.length === 0) {
      if (!game.winner) endTurn(game);
      busy = false;
      render();
      maybeFinishBattle();
      return;
    }
    aiActUnit(game, queue.shift());
    render();
    setTimeout(step, 550);
  };
  setTimeout(step, 400);
});

restartBtn.addEventListener('click', () => { busy = false; newCampaign(); });

newCampaign();
