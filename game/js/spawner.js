// Decides WHEN and WHERE ghosts appear in an area, and shows the "!" marker while the mist gathers (ghost.js draws the mist + fade-in;
// chot 2026-12-22: NO portal, NO floor rift).
// Distance (chot 2026-12-22): 3-5 m from the player, the first ghost of an area 3.5-4.5 m in front (+-35 deg). Direction of the others
// follows DIR_BANDS (relative to where the player looks). Floor-type ghosts (FLOOR_IDS) appear on a SEEN safe floor spot when there is
// one, otherwise in the air - same look either way.
// Rules: AREA_CFG ghosts per area, one at a time (next ~3 s after the previous has emerged), at most maxAlive alive,
// the last 2-3 come together as the small climax.
import * as THREE from 'three';
import { CHARS } from './characters.js';
import { createGhost, TIMES } from './ghost.js';

// Tuning table (one run = 7-10 min): ghosts per area + how many may be alive at once. Index = area number (1..5).
// The last `climax` ghosts of an area come together as a small climax (2 when 2 may be alive, 3 when 3 may).
export const AREA_CFG = [null, { ghosts: 5, maxAlive: 2 }, { ghosts: 6, maxAlive: 2 }, { ghosts: 7, maxAlive: 3 }, { ghosts: 7, maxAlive: 3 }, { ghosts: 8, maxAlive: 3 }];
export const RARE_CHANCE = 0.2;
// Spawn direction weights (USER RULE 2026-12-22), angle = |yaw| away from where the player looks. Weights sum to 1; each band starts where
// the previous one ends. The first ghost of an area ignores this table (FIRST_ARC).
export const DIR_BANDS = [{ maxDeg: 60, weight: 0.70 }, { maxDeg: 90, weight: 0.25 }, { maxDeg: 180, weight: 0.05 }];
export const DIST = { min: 3, max: 5, firstMin: 3.5, firstMax: 4.5 }; // m from the player
const FIRST_DELAY = 1.5, GAP_AFTER_EMERGE = 3.0, PAIR_GAP = 1.2;
const FIRST_ARC = 35 * Math.PI / 180;
const MIN_APART = 0.9;
// Ghosts that look ground-bound: they appear on seen safe floor when there is some, else in the air.
const FLOOR_IDS = new Set(['nam', 'bi', 'tat', 'dep', 'chan', 'keo', 'hop', 'remote', 'sac']);
const AIR_CENTER = 0.35; // m, height of a ghost's centre above its feet
const POOL_NORMAL = CHARS.filter(c => c.kind === 'thuong');
const POOL_RARE = CHARS.filter(c => c.kind === 'hiem');
const D2R = Math.PI / 180;

const rnd = () => Math.random();
const pick = arr => arr[Math.floor(rnd() * arr.length)];

// Signed angle (radians) away from the view direction, drawn from DIR_BANDS; first = inside FIRST_ARC.
export function pickAngle(first) {
  if (first) return (rnd() * 2 - 1) * FIRST_ARC;
  let r = rnd(), lo = 0;
  for (const b of DIR_BANDS) {
    if (r < b.weight || b === DIR_BANDS[DIR_BANDS.length - 1]) return (rnd() < 0.5 ? -1 : 1) * (lo + rnd() * (b.maxDeg - lo)) * D2R;
    r -= b.weight; lo = b.maxDeg;
  }
  return 0;
}

// The "!" bouncing above the spot while the mist gathers (DOM marker from hud.js).
function createMarker(hud, pos, top0) {
  const mark = hud.makeMarker();
  const top = new THREE.Vector3(pos.x, pos.y + top0, pos.z), pr = { x: 0, y: 0, nx: 0, ny: 0, depth: 0, ok: false };
  return {
    update(age) {
      if (age < TIMES.rise0) { hud.project(top, pr); mark.place(pr.x, pr.y - Math.abs(Math.sin(age * 6)) * 8, pr.ok); } else mark.place(0, 0, false);
    },
    dispose() { mark.remove(); },
  };
}

// opts: { world, floor, hud, audio, ghostCtx, onSpawn(ghost) }
export function createSpawner(opts) {
  const { world, floor, hud, audio, ghostCtx, onSpawn } = opts;
  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), p = new THREE.Vector3();
  const markers = []; // { ghost, marker }
  // hint stays '' (kept for game.js): ghosts no longer need seen floor, so there is nothing to ask the player to look for.
  const s = { spawned: 0, active: false, nextAt: 0, total: 5, maxAlive: 2, hint: '' };
  // Counters for the debug panel: where ghosts came from and why floor spots were rejected.
  s.stats = { floor: 0, air: 0, last: '-', rej: { distance: 0, cone: 0 } };
  const angFirst = () => pickAngle(true), angAny = () => pickAngle(false);

  function choose() {
    const rare = rnd() < RARE_CHANCE;
    return { def: pick(rare ? POOL_RARE : POOL_NORMAL), rare };
  }

  function farFromOthers(x, z, ghosts) {
    for (let i = 0; i < ghosts.length; i++) { const g = ghosts[i]; if (g.hp > 0 && Math.hypot(g.pos.x - x, g.pos.z - z) <= MIN_APART) return false; }
    return true;
  }

  // Safe SEEN floor point (floor-type ghosts only), distance and direction as in the header comment.
  function findFloorPoint(first, ghosts) {
    const v = world.getViewer();
    world.flatBasis(fwd, right);
    for (let i = 0; i < 8; i++) {
      const c = floor.pickSpawnPoint(v.position, first ? DIST.firstMin : DIST.min, first ? DIST.firstMax : DIST.max, p, fwd, Math.PI, first ? angFirst : angAny);
      if (!c) { if (first) s.stats.rej.cone++; return null; }
      if (farFromOthers(c.x, c.z, ghosts)) return c;
      s.stats.rej.distance++;
    }
    return null;
  }

  // Free air point: returns {x, y (feet), z}, DIST away from the player, direction from pickAngle. The first ghost is around head height
  // (inside the view); later ones 0.4-2.0 m above the estimated floor (or head-relative when the floor is unknown).
  function findAirPoint(first, ghosts) {
    const v = world.getViewer();
    world.flatBasis(fwd, right);
    const a0 = Math.atan2(fwd.x, -fwd.z), hy = v.position.y;
    let x = 0, z = 0, cy = hy;
    for (let i = 0; i < 12; i++) {
      const a = a0 + pickAngle(first), d = first ? DIST.firstMin + rnd() * (DIST.firstMax - DIST.firstMin) : DIST.min + rnd() * (DIST.max - DIST.min);
      x = v.position.x + Math.sin(a) * d; z = v.position.z - Math.cos(a) * d;
      if (farFromOthers(x, z, ghosts)) break;
    }
    if (first) cy = hy - 0.7 + rnd() * 0.8;
    else if (floor.levelKnown) cy = floor.level + 0.4 + rnd() * 1.6;
    else cy = hy - 0.9 + rnd() * 1.6;
    return { x, y: cy - AIR_CENTER, z };
  }

  s.startArea = (t, areaIdx = 1) => { const c = AREA_CFG[areaIdx] || AREA_CFG[1]; s.total = c.ghosts; s.maxAlive = c.maxAlive; s.spawned = 0; s.active = true; s.nextAt = t + FIRST_DELAY; s.hint = ''; };
  s.stop = () => { s.active = false; };

  // ghosts = all ghosts currently in the world (including ones playing their defeat)
  s.update = (dt, t, ghosts) => {
    if (s.active && s.spawned < s.total && t >= s.nextAt) {
      let alive = 0;
      for (let i = 0; i < ghosts.length; i++) if (ghosts[i].hp > 0) alive++;
      const cl = s.maxAlive; // size of the final group
      const climax = s.spawned === s.total - cl; // first of the group: wait until the field is empty, so the group arrives together
      if (alive < s.maxAlive && (!climax || alive === 0)) {
        const first = s.spawned === 0;
        const { def, rare } = choose();
        let c = null, air = true;
        if (FLOOR_IDS.has(def.id)) { c = findFloorPoint(first, ghosts); air = !c; }
        if (!c) c = findAirPoint(first, ghosts);
        const ghost = createGhost(ghostCtx, def, c, { rare, air });
        const pos = new THREE.Vector3(c.x, air ? c.y + AIR_CENTER : c.y, c.z);
        markers.push({ ghost, marker: createMarker(hud, pos, air ? 0.75 : 0.9) });
        // giggle from the side where it will appear
        const v = world.getViewer();
        const dx = c.x - v.position.x, dz = c.z - v.position.z, d = Math.hypot(dx, dz) || 1;
        world.flatBasis(fwd, right);
        audio.giggle((dx * right.x + dz * right.z) / d);
        s.spawned++;
        if (air) s.stats.air++; else s.stats.floor++;
        s.stats.last = (air ? 'air ' : 'floor ') + def.id + ' d=' + d.toFixed(1) + ' y=' + c.y.toFixed(2);
        s.nextAt = t + (s.spawned > s.total - cl ? PAIR_GAP : TIMES.rise1 + GAP_AFTER_EMERGE);
        onSpawn(ghost);
      }
    }
    for (let i = markers.length - 1; i >= 0; i--) {
      const o = markers[i], age = o.ghost.age;
      if (age >= TIMES.rise0 || o.ghost.done) { o.marker.dispose(); markers.splice(i, 1); continue; }
      o.marker.update(age);
    }
  };

  s.clear = () => { for (const o of markers) o.marker.dispose(); markers.length = 0; s.active = false; s.hint = ''; };
  s.dispose = s.clear;
  return s;
}
