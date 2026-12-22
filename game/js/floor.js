// "Seen floor" memory: a 0.5 m grid of heights collected from AR hit-tests (or filled by the simulator).
import * as THREE from 'three';

const OFF = 2048; // cell index offset so keys stay positive
const keyOf = (ix, iz) => (ix + OFF) * 8192 + (iz + OFF);

// Floor level estimate: hit-test planes 0.5-2.0 m below the head vote for the floor height (5 cm bins, densest bin wins).
// The band is wide on purpose: a child (or an adult holding the phone low) is only ~0.7-1.0 m above the floor.
const BELOW_MIN = 0.5, BELOW_MAX = 2.0, BIN = 0.05;
const STOREY = 1.8; // head height change (m) that means "another storey": estimate again
const MIN_VOTES = 8, EVERY = 10; // votes before levelKnown, and re-estimate every N votes
const NEAR_FEET = 1.0; // m around the player's feet that the camera almost never sees: pathIsSafe ignores them
const LOOSE_AFTER = 40; // hits without ANY horizontal one before "loose" mode (trust position only, not the plane normal)

export function createFloor(opts = {}) {
  const cell = opts.cell ?? 0.5;
  const maxStep = opts.maxStep ?? 0.2; // allowed height difference from the player's floor level
  const cells = new Map();
  let bins = new Map(), votes = 0, estHeadY = null; // level estimator state

  const f = {
    cell,
    level: opts.level ?? 0, // player's floor height (local-floor origin = 0)
    count: 0,
    version: 0, // bumps whenever a cell is added (for debug drawing)
    cells,

    levelKnown: false, // true once the estimator has enough votes (before that level is a guess, or 0 = the AR origin)
    votes: 0,

    setLevel(y) { f.level = y; f.version++; },

    // Forget everything (AR reference space reset): cells, level estimate.
    clear() { cells.clear(); f.count = 0; f.version++; bins = new Map(); votes = 0; f.votes = 0; estHeadY = null; f.level = 0; f.levelKnown = false; },

    // Level estimator: call for every horizontal hit with the current head height. Hits 0.5-2.0 m below the head vote;
    // the densest 5 cm bin (with its neighbours) becomes f.level. level is a best guess from the first vote on
    // (so safety checks do not compare against a wrong 0), levelKnown turns true after MIN_VOTES.
    // A head height change > 1.8 m (another storey) restarts the vote.
    observeLevel(y, headY) {
      const d = headY - y;
      if (d < BELOW_MIN || d > BELOW_MAX) return;
      if (estHeadY !== null && Math.abs(headY - estHeadY) > STOREY) { bins = new Map(); votes = 0; f.levelKnown = false; }
      if (estHeadY === null || votes === 0) estHeadY = headY; else estHeadY += (headY - estHeadY) * 0.02;
      const k = Math.round(y / BIN);
      const b = bins.get(k);
      if (b) { b.n++; b.sum += y; } else bins.set(k, { n: 1, sum: y });
      votes++;
      f.votes = votes;
      if (!f.levelKnown || votes % EVERY === 0) {
        let best = null, bn = 0;
        for (const key of bins.keys()) {
          let n = 0;
          for (let o = -1; o <= 1; o++) { const q = bins.get(key + o); if (q) n += q.n; }
          if (n > bn) { bn = n; best = key; }
        }
        let n = 0, sum = 0;
        for (let o = -1; o <= 1; o++) { const q = bins.get(best + o); if (q) { n += q.n; sum += q.sum; } }
        const lv = sum / n;
        const known = votes >= MIN_VOTES;
        if (known !== f.levelKnown || Math.abs(lv - f.level) > 0.02) { f.level = lv; f.levelKnown = known; f.version++; }
      }
    },

    // One hit-test point on a horizontal plane. Keeps, per cell, the height closest to the floor level
    // so a table top seen first does not hide the floor under it.
    addHit(x, y, z) {
      const ix = Math.floor(x / cell), iz = Math.floor(z / cell), k = keyOf(ix, iz);
      const c = cells.get(k);
      if (!c) { cells.set(k, { y, n: 1, ix, iz }); f.count++; f.version++; return; }
      c.n++;
      if (Math.abs(y - f.level) < Math.abs(c.y - f.level)) c.y = y;
    },

    // Hit counters for the debug panel (hit-test results are fed through feedHit).
    hits: { total: 0, horiz: 0, lastY: NaN, loose: false },

    // One hit-test result: up = y component of the plane normal (> 0.9 = horizontal; walls are ignored).
    // Loose mode (some browsers report odd plane orientations): after LOOSE_AFTER hits with none horizontal,
    // any hit 0.5-2.0 m below the head counts as floor.
    feedHit(x, y, z, up, headY) {
      const h = f.hits;
      h.total++;
      if (!h.loose && h.horiz === 0 && h.total >= LOOSE_AFTER) { h.loose = true; console.warn('[floor] no horizontal hit in', h.total, 'results: loose mode (plane normal ignored)'); }
      if (up > 0.9 || (h.loose && headY - y >= BELOW_MIN && headY - y <= BELOW_MAX)) {
        h.horiz++; h.lastY = y;
        f.addHit(x, y, z); f.observeLevel(y, headY);
      }
    },

    // Mark a whole rectangle as seen (simulator room).
    addRect(x0, z0, x1, z1, y = 0) {
      for (let ix = Math.floor(x0 / cell); ix * cell < x1; ix++)
        for (let iz = Math.floor(z0 / cell); iz * cell < z1; iz++) {
          const k = keyOf(ix, iz);
          if (!cells.has(k)) { cells.set(k, { y, n: 1, ix, iz }); f.count++; }
        }
      f.version++;
    },

    isSeen(x, z) { return cells.has(keyOf(Math.floor(x / cell), Math.floor(z / cell))); },

    // Floor height at x,z or NaN when never seen.
    heightAt(x, z) {
      const c = cells.get(keyOf(Math.floor(x / cell), Math.floor(z / cell)));
      return c ? c.y : NaN;
    },

    // Seen, and the floor there is within maxStep of the player's floor level. Only point.x / point.z are used.
    isSafeFloor(p) { return f.isSafeXZ(p.x, p.z); },
    isSafeXZ(x, z) {
      const c = cells.get(keyOf(Math.floor(x / cell), Math.floor(z / cell)));
      return !!c && Math.abs(c.y - f.level) <= maxStep;
    },

    // A SEEN cell at another height (drop / obstacle). Unseen cells are not blocked: only walking-ghost movement uses this.
    isBlockedXZ(x, z) {
      const c = cells.get(keyOf(Math.floor(x / cell), Math.floor(z / cell)));
      return !!c && Math.abs(c.y - f.level) > maxStep;
    },

    // Walking path check from a (the player) to b. The first NEAR_FEET m are skipped (the camera never sees the floor
    // right around the player's feet); after that a SEEN cell at another height (drop / obstacle) rejects at once,
    // and cells never seen are fine (the end point itself must be seen safe floor, see pickSpawnPoint).
    pathIsSafe(ax, az, bx, bz) {
      const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz), n = Math.max(1, Math.ceil(len / cell));
      for (let i = 1; i < n; i++) {
        if (len * i / n < NEAR_FEET) continue;
        const x = ax + dx * i / n, z = az + dz * i / n;
        const c = cells.get(keyOf(Math.floor(x / cell), Math.floor(z / cell)));
        if (c && Math.abs(c.y - f.level) > maxStep) return false;
      }
      return true;
    },

    // Reject counters of pickSpawnPoint (debug panel): seen / height / path.
    reject: { unseen: 0, height: 0, path: 0 },

    // Number of seen cells within maxStep of the floor level (debug panel).
    safeCount() { let n = 0; for (const c of cells.values()) if (Math.abs(c.y - f.level) <= maxStep) n++; return n; },

    // Random safe spot minDist-maxDist m from the player. facing (xz direction) + arc (radians) limit it to the view cone.
    // Returns `out` (y = floor height there) or null when nothing safe is known yet.
    // angleFn (optional) returns a signed angle in radians away from `facing` and replaces the uniform +-arc draw (spawner direction weights).
    pickSpawnPoint(playerPos, minDist = 1, maxDist = 3, out = new THREE.Vector3(), facing = null, arc = Math.PI, angleFn = null) {
      const a0 = facing ? Math.atan2(facing.x, -facing.z) : 0;
      const range = facing ? arc : Math.PI;
      for (let i = 0; i < 40; i++) {
        const a = a0 + (angleFn && facing ? angleFn() : (Math.random() * 2 - 1) * range);
        const d = minDist + Math.random() * (maxDist - minDist);
        const x = playerPos.x + Math.sin(a) * d, z = playerPos.z - Math.cos(a) * d;
        const c = cells.get(keyOf(Math.floor(x / cell), Math.floor(z / cell)));
        if (!c) { f.reject.unseen++; continue; }
        if (Math.abs(c.y - f.level) > maxStep) { f.reject.height++; continue; }
        if (!f.pathIsSafe(playerPos.x, playerPos.z, x, z)) { f.reject.path++; continue; }
        return out.set(x, c.y, z);
      }
      return null;
    },
  };

  return f;
}

// Optional overlay (?debug=1): small tiles on every seen cell, cyan = safe, orange = too high/low.
export function createFloorDebug(scene, floor, max = 2000) {
  const geo = new THREE.PlaneGeometry(floor.cell * 0.9, floor.cell * 0.9);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false, toneMapped: false });
  const im = new THREE.InstancedMesh(geo, mat, max);
  im.frustumCulled = false;
  im.count = 0;
  scene.add(im);
  const m = new THREE.Matrix4(), col = new THREE.Color();
  let seen = -1;
  return {
    mesh: im,
    update() {
      if (floor.version === seen) return;
      seen = floor.version;
      let i = 0;
      for (const c of floor.cells.values()) {
        if (i >= max) break;
        m.makeTranslation((c.ix + 0.5) * floor.cell, c.y + 0.01, (c.iz + 0.5) * floor.cell);
        im.setMatrixAt(i, m);
        im.setColorAt(i, col.set(Math.abs(c.y - floor.level) <= 0.2 ? 0x38e1ff : 0xff8a1f));
        i++;
      }
      im.count = i;
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    },
  };
}
