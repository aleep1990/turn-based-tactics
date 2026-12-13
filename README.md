# Emberfall Tactics

A small turn-based grid tactics game in vanilla JavaScript — no dependencies,
no build step. Lead a squad of four through three battles against an AI that
focuses wounded targets, takes kills when they are offered, heals its own, and
uses terrain.

## Play

Serve the folder with any static server (ES modules need http, not `file://`):

```sh
npx serve .        # or: python3 -m http.server
```

Then open the printed URL.

**Your squad:** Knight (tanky melee), Archer (range 2–3, cannot shoot adjacent),
Mage (range 1–2, splash damage to enemies next to the target), Cleric (heals
allies within 2 tiles). Each unit may move once and act once per turn, in
either order. Click a unit, then a highlighted tile / red-outlined enemy /
green-outlined ally. **End turn** hands over to the enemy.

**Terrain:** forest gives cover (−2 damage taken), blocks ranged line of
sight, and costs 2 movement to enter; hills give ranged units +1 range;
water is impassable. Enemies block movement; allies can be passed through
but not stopped on.

**Campaign:** three hand-designed maps — River Crossing, Forest Ambush,
Hill Fort. Survivors heal half their missing HP between battles; the fallen
stay fallen, so a Pyrrhic win on map 1 makes map 3 very hard.

## Architecture

The rules live in a DOM-free engine, so the exact code the browser runs is
what the tests and the balance simulation exercise:

- `js/engine.js` — grid/terrain, Dijkstra movement with terrain costs,
  Bresenham line of sight, combat (damage ±2, cover, splash, heal), turn
  flow, the scoring AI, campaign progression, and a seeded RNG (mulberry32)
  so every game is reproducible from its seed.
- `js/ui.js` — rendering and click handling only; no game rules.
- `index.html` — page shell and styles.
- `test/engine.test.js` — headless tests (`node --test`).
- `sim.js` — AI-vs-AI balance simulation (`node sim.js [gamesPerMap]`).

The AI scores every (destination, action) pair for the acting unit:
kill ≫ damage with a focus-weakest bonus ≫ healing by urgency ≫
approach/cover/hill positioning, minus exposure for fragile units standing
next to several enemies. Healers act last in the phase so they can patch
fresh wounds.

## Tests

```sh
node --test
```

15 tests: movement terrain costs and blocking rules, path contiguity,
line-of-sight blocking, cover/hill range effects, splash, heal capping,
turn-flag flow, AI taking an available kill, AI healer targeting,
full-game termination on all maps across seeds, seed determinism, and
campaign carry-over rules.

## Balance (AI vs AI, honest numbers)

Both sides played by the same AI, fresh squads each battle, 200 games per
map (`node sim.js 200`):

| Map | Player wins | Enemy wins | Draws | Avg rounds |
| --- | ---: | ---: | ---: | ---: |
| River Crossing | 162 | 37 | 1 | 11.5 |
| Forest Ambush | 118 | 82 | 0 | 7.3 |
| Hill Fort | 23 | 177 | 0 | 14.0 |

Reading: the opener favours the player (first move plus a slightly stronger
squad), the ambush is close to even, and the finale is deliberately uphill —
the enemy holds the fort with five units against your four, and in a real
campaign your squad also arrives carrying damage. A human who uses cover,
keeps the archer at range, and protects the cleric should do far better than
the 11.5% the AI manages on Hill Fort; the AI's known weakness is walking
fragile units into focus fire to land one more hit.

## License

MIT
