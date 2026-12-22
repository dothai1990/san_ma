// Decides WHEN and WHERE ghosts appear in an area, and draws the spawn portal (chot 2026-12-22: ghosts appear FREELY).
// Default = AIR: a glowing portal disc floats 1.5-3 m from the player facing them (telegraph 1.2 s: disc + "!" + giggle from
// that direction), the ghost pushes out of it and drifts toward the player. Floor-type ghosts (FLOOR_IDS) PREFER rising from a
// floor rift (ring + dark rift) when a safe SEEN floor point exists, otherwise they use the air portal too.
// Rules: AREA_CFG ghosts per area, one at a time (next ~3 s after the previous has emerged), at most maxAlive alive,
// the last 2-3 come together as the small climax. First ghost of an area in front (+-35 deg), the others any direction.
import * as THREE from 'three';
import { CHARS } from './characters.js';
import { createGhost, TIMES } from './ghost.js';

// Tuning table (one run = 7-10 min): ghosts per area + how many may be alive at once. Index = area number (1..5).
// The last `climax` ghosts of an area come together as a small climax (2 when 2 may be alive, 3 when 3 may).
export const AREA_CFG = [null, { ghosts: 5, maxAlive: 2 }, { ghosts: 6, maxAlive: 2 }, { ghosts: 7, maxAlive: 3 }, { ghosts: 7, maxAlive: 3 }, { ghosts: 8, maxAlive: 3 }];
export const RARE_CHANCE = 0.2;
const FIRST_DELAY = 1.5, GAP_AFTER_EMERGE = 3.0, PAIR_GAP = 1.2;
const FRONT_ARC = 35 * Math.PI / 180;
const MIN_APART = 0.9;
// Ghosts that look ground-bound: they rise from the floor when safe floor is seen, else from an air portal.
const FLOOR_IDS = new Set(['nam', 'bi', 'tat', 'dep', 'chan', 'keo', 'hop', 'remote', 'sac']);
const AIR_MIN = 1.5, AIR_MAX = 3; // m, horizontal distance of an air portal from the player
const AIR_CENTER = 0.35; // m, height of a ghost's centre above its feet
const POOL_NORMAL = CHARS.filter(c => c.kind === 'thuong');
const POOL_RARE = CHARS.filter(c => c.kind === 'hiem');
const TELE_END = 1.2, RIFT_OPEN0 = 1.0, RIFT_OPEN1 = 1.4, RIFT_CLOSE0 = TIMES.taunt1 + 0.7, RIFT_CLOSE1 = RIFT_CLOSE0 + 0.6;
const DS = THREE.DoubleSide;

const rnd = () => Math.random();
const pick = arr => arr[Math.floor(rnd() * arr.length)];
const mat = (color, extra = {}) => new THREE.MeshBasicMaterial(Object.assign({ color, transparent: true, depthWrite: false, side: DS, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }, extra));

// air = true: the portal is a vertical disc (group) centred at pos that keeps facing the player; else flat on the floor at pos.
function createPortal(scene, hud, pos, air, world) {
  const ringM = mat(0xfff0a0), riftM = mat(0x1c0b2a), rimM = mat(0xc58cff);
  const geoRing = new THREE.RingGeometry(0.3, 0.38, 48), geoRift = new THREE.CircleGeometry(0.44, 48), geoRim = new THREE.RingGeometry(0.42, 0.5, 48);
  const grp = new THREE.Group();
  grp.position.copy(pos);
  if (air) grp.scale.setScalar(1.2); // the ghost is ~0.7 m tall: a slightly bigger disc
  scene.add(grp);
  const place = (g, m, dy, order) => {
    const o = new THREE.Mesh(g, m);
    if (air) o.position.z = dy; else { o.rotation.x = -Math.PI / 2; o.position.y = dy; }
    o.renderOrder = order; grp.add(o); return o;
  };
  const ring = place(geoRing, ringM, 0.012, 2), rift = place(geoRift, riftM, 0.014, 3), rim = place(geoRim, rimM, 0.015, 4);
  rift.scale.setScalar(0.001); rim.scale.setScalar(0.001);
  const mark = hud.makeMarker();
  const top = new THREE.Vector3(pos.x, pos.y + (air ? 0.75 : 0.9), pos.z), pr = { x: 0, y: 0, nx: 0, ny: 0, depth: 0, ok: false };
  return {
    update(age) {
      if (air) { const v = world.getViewer().position; grp.rotation.y = Math.atan2(v.x - pos.x, v.z - pos.z); }
      const tele = age < TELE_END;
      ring.visible = tele;
      ringM.opacity = 0.5 + 0.5 * Math.sin(age * 12);
      ring.scale.setScalar(1 + 0.15 * Math.sin(age * 8));
      let ro = age >= RIFT_OPEN0 ? Math.min(1, (age - RIFT_OPEN0) / (RIFT_OPEN1 - RIFT_OPEN0)) : 0;
      if (age > RIFT_CLOSE0) ro *= Math.max(0, (RIFT_CLOSE1 - age) / (RIFT_CLOSE1 - RIFT_CLOSE0));
      rift.scale.setScalar(ro * 1.05 + 0.001); rim.scale.setScalar(ro + 0.001);
      rimM.opacity = ro; riftM.opacity = 0.9 * ro;
      if (tele) { hud.project(top, pr); mark.place(pr.x, pr.y - Math.abs(Math.sin(age * 6)) * 8, pr.ok); } else mark.place(0, 0, false);
    },
    dispose() {
      mark.remove();
      scene.remove(grp);
      for (const o of [ring, rift, rim]) { o.geometry.dispose(); o.material.dispose(); }
    },
  };
}

// opts: { world, floor, hud, audio, ghostCtx, onSpawn(ghost) }
export function createSpawner(opts) {
  const { world, floor, hud, audio, ghostCtx, onSpawn } = opts;
  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), p = new THREE.Vector3();
  const portals = []; // { ghost, portal }
  // hint stays '' (kept for game.js): ghosts no longer need seen floor, so there is nothing to ask the player to look for.
  const s = { spawned: 0, active: false, nextAt: 0, total: 5, maxAlive: 2, hint: '' };
  // Counters for the debug panel: where ghosts came from and why floor spots were rejected.
  s.stats = { floor: 0, air: 0, last: '-', rej: { distance: 0, cone: 0 } };

  function choose() {
    const rare = rnd() < RARE_CHANCE;
    return { def: pick(rare ? POOL_RARE : POOL_NORMAL), rare };
  }

  function farFromOthers(x, z, ghosts) {
    for (let i = 0; i < ghosts.length; i++) { const g = ghosts[i]; if (g.hp > 0 && Math.hypot(g.pos.x - x, g.pos.z - z) <= MIN_APART) return false; }
    return true;
  }

  // Safe SEEN floor point (floor-type ghosts only). The first ghost starts >= 1.6 m away: closer floor is below the view.
  function findFloorPoint(first, ghosts) {
    const v = world.getViewer();
    world.flatBasis(fwd, right);
    for (let i = 0; i < 8; i++) {
      const c = first ? floor.pickSpawnPoint(v.position, 1.6, 3, p, fwd, FRONT_ARC) : floor.pickSpawnPoint(v.position, 1, 3, p);
      if (!c) { if (first) s.stats.rej.cone++; return null; }
      if (farFromOthers(c.x, c.z, ghosts)) return c;
      s.stats.rej.distance++;
    }
    return null;
  }

  // Free air point: returns {x, y (feet), z} 1.5-3 m from the player. The first ghost is in front and around head height
  // (inside the view); later ones any direction, 0.4-2.0 m above the estimated floor (or head-relative when the floor is unknown).
  function findAirPoint(first, ghosts) {
    const v = world.getViewer();
    world.flatBasis(fwd, right);
    const a0 = Math.atan2(fwd.x, -fwd.z), hy = v.position.y;
    let x = 0, z = 0, cy = hy;
    for (let i = 0; i < 12; i++) {
      const a = a0 + (rnd() * 2 - 1) * (first ? FRONT_ARC : Math.PI), d = AIR_MIN + rnd() * (AIR_MAX - AIR_MIN);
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
        portals.push({ ghost, portal: createPortal(world.scene, hud, pos, air, world), t0: t });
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
    for (let i = portals.length - 1; i >= 0; i--) {
      const o = portals[i], age = o.ghost.age;
      // a ghost caught during the rise: drop the portal at once
      const gone = o.ghost.state === 'defeat' || o.ghost.done;
      if (age > RIFT_CLOSE1 || (gone && age > RIFT_OPEN1)) { o.portal.dispose(); portals.splice(i, 1); continue; }
      o.portal.update(age);
    }
  };

  s.clear = () => { for (const o of portals) o.portal.dispose(); portals.length = 0; s.active = false; s.hint = ''; };
  s.dispose = s.clear;
  return s;
}
