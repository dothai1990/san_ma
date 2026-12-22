// Areas: 1 m floor cells. A "cleared zone" = cells the player stood on while fighting an area + one ring around them.
// A new area opens only when the player is >= 2 m outside the zones that still block (steps.js checks the real walking).
// Rule (GAME-DESIGN section 4, chot 2026-12-22): only the BLOCKING_ZONES most recent zones block; older ones are released,
// so a small home never runs out of room.
const BLOCKING_ZONES = 2;
const CELL = 1;
const SAME_FLOOR = 1.2; // metres of floor-level difference that still counts as the same floor
const OFF = 4096;
const keyOf = (ix, iz) => (ix + OFF) * 16384 + (iz + OFF);

export function createArea() {
  const visited = new Map(); // cells of the area being fought
  const zones = []; // committed zones of earlier areas (oldest first), each a Map of cells
  const cleared = new Map(); // union of the blocking zones (rebuilt on commit; read by logs / the test bot)

  function add(map, ix, iz, y) { const k = keyOf(ix, iz); if (!map.has(k)) map.set(k, { ix, iz, y }); }
  function rebuild() {
    cleared.clear();
    for (const z of zones.slice(-BLOCKING_ZONES)) for (const [k, c] of z) if (!cleared.has(k)) cleared.set(k, c);
  }

  const a = {
    cleared, visited, version: 0,

    // Call every frame while an area is being fought and a valid pose exists. level = FLOOR height under the player
    // (not the head height), so stairs / floors separate cleanly.
    track(pos, level) { add(visited, Math.floor(pos.x / CELL), Math.floor(pos.z / CELL), level); },

    // Area finished: its visited cells + a one-cell ring become a cleared zone.
    commit() {
      const zone = new Map();
      for (const c of visited.values())
        for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) add(zone, c.ix + dx, c.iz + dz, c.y);
      if (zone.size) zones.push(zone);
      visited.clear();
      rebuild();
      a.version++;
    },

    // Distance (m) from pos to the nearest blocking cleared cell on the same floor (level = player's floor height); Infinity when none.
    distanceToCleared(pos, level) {
      let best = Infinity;
      for (const c of cleared.values()) {
        if (Math.abs(c.y - level) > SAME_FLOOR) continue;
        const dx = Math.max(c.ix * CELL - pos.x, 0, pos.x - (c.ix + 1) * CELL);
        const dz = Math.max(c.iz * CELL - pos.z, 0, pos.z - (c.iz + 1) * CELL);
        const d = Math.hypot(dx, dz);
        if (d < best) best = d;
      }
      return best;
    },

    isNew(pos, minDist = 2, level = 0) { return a.distanceToCleared(pos, level) >= minDist; },

    // AR reference space reset: old coordinates mean nothing now. The area count lives in game.js and is kept.
    clearZones() { visited.clear(); zones.length = 0; cleared.clear(); a.version++; },

    reset() { a.clearZones(); },
  };
  return a;
}
