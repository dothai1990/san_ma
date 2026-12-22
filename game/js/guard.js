// Pause guard: decides when game logic must stand still (dt = 0).
//  1. tracking lost (no viewer pose or emulated position)  -> world.tracking.ok = false (set by xr.js)
//  2. stairs / lift: head height far from the normal standing height for > 0.5 s, or moving up / down
//     -> paused until the height is stable again for ~1 s (GAME-DESIGN section 4)
// Called by world.js every frame with the real (unpaused) dt. Returns true while paused.
const DEV = 0.3; // m from the slow baseline that counts as "not the normal height"
const MOVE_WIN = 0.5, MOVE_DY = 0.15; // moved more than 15 cm in 0.5 s = vertical travel (~0.3 m/s)
const ENTER_S = 0.5, EXIT_S = 1.0, BASE_TC = 6; // s: enter delay, calm time to resume, baseline time constant

export function createGuard(world) {
  const log = (...a) => console.log('[guard] t=' + world.time.toFixed(2), ...a);
  let baseline = null, winY = 0, winT = 0, moving = false, unstable = 0, stable = 0, stairs = false, lostLogged = false;
  const g = {
    stairs: false,
    ext: false, // light mode: fast stepping pause (set by light.js, there is no height sensing)
    paused: false,
    update(dt, y) {
      if (!world.tracking.ok) { // tracking pause: height readings are not trustworthy, restart the stairs logic afterwards
        if (!lostLogged) { lostLogged = true; log('tracking lost'); }
        baseline = null; unstable = stable = 0; stairs = false; g.stairs = false;
        g.paused = true;
        return true;
      }
      if (lostLogged) { lostLogged = false; log('tracking back'); }
      if (baseline === null) { baseline = y; winY = y; winT = 0; moving = false; }
      winT += dt;
      if (winT >= MOVE_WIN) { moving = Math.abs(y - winY) > MOVE_DY; winY = y; winT = 0; }
      const off = Math.abs(y - baseline) > DEV;
      if (moving || off) { unstable += dt; stable = 0; } else { stable += dt; unstable = 0; }
      if (!stairs && unstable > ENTER_S) { stairs = true; log('stairs pause (y', y.toFixed(2), 'base', baseline.toFixed(2) + ')'); }
      else if (stairs && stable > EXIT_S) { stairs = false; baseline = y; log('stairs resume (y', y.toFixed(2) + ')'); }
      if (!stairs && !moving && !off) baseline += (y - baseline) * Math.min(1, dt / BASE_TC); // follow slow drift only
      g.stairs = stairs;
      g.paused = stairs || g.ext;
      return g.paused;
    },
  };
  return g;
}
