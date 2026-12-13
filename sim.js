// AI-vs-AI balance simulation. Usage: node sim.js [gamesPerMap]
import { simulate, MAPS } from './js/engine.js';

const N = Number(process.argv[2]) || 200;
for (let m = 0; m < MAPS.length; m++) {
  let p = 0, e = 0, d = 0, rounds = 0;
  for (let s = 1; s <= N; s++) {
    const r = simulate(m, s * 7919 + m * 104729);
    if (r.winner === 'player') p++;
    else if (r.winner === 'enemy') e++;
    else d++;
    rounds += r.rounds;
  }
  console.log(
    `${MAPS[m].name.padEnd(16)} player ${p}  enemy ${e}  draw ${d}  ` +
    `avg rounds ${(rounds / N).toFixed(1)}  (n=${N})`);
}
