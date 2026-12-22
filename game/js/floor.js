// "Seen floor" memory: a 0.5 m grid of heights collected from AR hit-tests (or filled by the simulator).
import * as THREE from 'three';

const OFF = 2048; // cell index offset so keys stay positive
const keyOf = (ix, iz) => (ix + OFF) * 8192 + (iz + OFF);

// Floor level estimate: hit-test planes 1.0-1.8 m below the head vote for the floor height (5 cm bins, densest bin wins).
const BELOW_MIN = 1.0, BELOW_MAX = 1.8, BIN = 0.05;
const STOREY = 1.8; // head height change (m) that means "another storey": estimate again
const MIN_VOTES = 15, EVERY = 10; // votes before the first estimate, and re-estimate every N votes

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

    levelKnown: false, // true once the estimator has chosen a level (otherwise 0 = the AR origin floor)

    setLevel(y) { f.level = y; f.version++; },

    // Forget everything (AR reference space reset): cells, level estimate.
    clear() { cells.clear(); f.count = 0; f.version++; bins = new Map(); votes = 0; estHeadY = null; f.level = 0; f.levelKnown = false; },

    // Level estimator: call for every horizontal hit with the current head height. Hits 1.0-1.8 m below the head vote;
    // the densest 5 cm bin (with its neighbours) becomes f.level. A head height change > 1.8 m (another storey) restarts the vote.
    observeLevel(y, headY) {
      const d = headY - y;
      if (d < BELOW_MIN || d > BELOW_MAX) return;
      if (estHeadY !== null && Math.abs(headY - estHeadY) > STOREY) { bins = new Map(); votes = 0; f.levelKnown = false; }
      if (estHeadY === null || votes === 0) estHeadY = headY; else estHeadY += (headY - estHeadY) * 0.02;
      const k = Math.round(y / BIN);
      const b = bins.get(k);
      if (b) { b.n++; b.sum += y; } else bins.set(k, { n: 1, sum: y });
      votes++;
      if (votes >= MIN_VOTES && (votes % EVERY === 0 || !f.levelKnown)) {
        let best = null, bn = 0;
        for (const key of bins.keys()) {
          let n = 0;
          for (let o = -1; o <= 1; o++) { const q = bins.get(key + o); if (q) n += q.n; }
          if (n > bn) { bn = n; best = key; }
        }
        let n = 0, sum = 0;
        for (let o = -1; o <= 1; o++) { const q = bins.get(best + o); if (q) { n += q.n; sum += q.sum; } }
        const lv = sum / n;
        if (!f.levelKnown || Math.abs(lv - f.level) > 0.02) { f.level = lv; f.levelKnown = true; f.version++; }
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

    // Walking path check: every sample between a and b must be safe floor. A SEEN cell at another height is a drop / obstacle:
    // reject at once. Only cells never seen may be skipped, and only when they touch a safe cell.
    pathIsSafe(ax, az, bx, bz) {
      const dx = bx - ax, dz = bz - az, n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / cell));
      for (let i = 1; i < n; i++) {
        const x = ax + dx * i / n, z = az + dz * i / n;
        const c = cells.get(keyOf(Math.floor(x / cell), Math.floor(z / cell)));
        if (c) { if (Math.abs(c.y - f.level) <= maxStep) continue; return false; }
        if (nearSafe(x, z)) continue;
        return false;
      }
      return true;
    },

    // Random safe spot 1-3 m from the player. facing (xz direction) + arc (radians) limit it to the view cone.
    // Returns `out` (y = floor height there) or null when nothing safe is known yet.
    pickSpawnPoint(playerPos, minDist = 1, maxDist = 3, out = new THREE.Vector3(), facing = null, arc = Math.PI) {
      const a0 = facing ? Math.atan2(facing.x, -facing.z) : 0;
      const range = facing ? arc : Math.PI;
      for (let i = 0; i < 40; i++) {
        const a = a0 + (Math.random() * 2 - 1) * range;
        const d = minDist + Math.random() * (maxDist - minDist);
        const x = playerPos.x + Math.sin(a) * d, z = playerPos.z - Math.cos(a) * d;
        if (!f.isSafeXZ(x, z)) continue;
        if (!f.pathIsSafe(playerPos.x, playerPos.z, x, z)) continue;
        return out.set(x, f.heightAt(x, z), z);
      }
      return null;
    },
  };

  function nearSafe(x, z) {
    const s = cell;
    return f.isSafeXZ(x + s, z) || f.isSafeXZ(x - s, z) || f.isSafeXZ(x, z + s) || f.isSafeXZ(x, z - s);
  }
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
