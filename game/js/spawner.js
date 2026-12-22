// Decides WHEN and WHERE ghosts appear in an area, and draws the spawn portal:
// glowing ring + "!" on the floor (telegraph 1.2 s, giggle from that direction) -> dark rift opens -> ghost rises (ghost.js).
// Rules: AREA_CFG ghosts per area, one at a time (next ~3 s after the previous has emerged), at most maxAlive alive,
// the last 2-3 come together as the small climax. First ghost of an area in front (+-35 deg), the others any direction;
// after NO_POINT_S without any valid point it may come from any direction (1-3 m) and s.hint asks the player to aim at the floor.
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
const NO_POINT_S = 3; // s without a valid spawn point before the front-cone rule is dropped and the hint shows
export const FLOOR_HINT = 'Hướng máy xuống sàn.';
const POOL_NORMAL = CHARS.filter(c => c.kind === 'thuong');
const POOL_RARE = CHARS.filter(c => c.kind === 'hiem');
const TELE_END = 1.2, RIFT_OPEN0 = 1.0, RIFT_OPEN1 = 1.4, RIFT_CLOSE0 = TIMES.taunt1 + 0.7, RIFT_CLOSE1 = RIFT_CLOSE0 + 0.6;
const DS = THREE.DoubleSide;

const rnd = () => Math.random();
const pick = arr => arr[Math.floor(rnd() * arr.length)];
const mat = (color, extra = {}) => new THREE.MeshBasicMaterial(Object.assign({ color, transparent: true, depthWrite: false, side: DS, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }, extra));

function createPortal(scene, hud, pos) {
  const ringM = mat(0xfff0a0), riftM = mat(0x1c0b2a), rimM = mat(0xc58cff);
  const geoRing = new THREE.RingGeometry(0.3, 0.38, 48), geoRift = new THREE.CircleGeometry(0.44, 48), geoRim = new THREE.RingGeometry(0.42, 0.5, 48);
  const place = (g, m, dy, order) => { const o = new THREE.Mesh(g, m); o.rotation.x = -Math.PI / 2; o.position.set(pos.x, pos.y + dy, pos.z); o.renderOrder = order; scene.add(o); return o; };
  const ring = place(geoRing, ringM, 0.012, 2), rift = place(geoRift, riftM, 0.014, 3), rim = place(geoRim, rimM, 0.015, 4);
  rift.scale.setScalar(0.001); rim.scale.setScalar(0.001);
  const mark = hud.makeMarker();
  const top = new THREE.Vector3(pos.x, pos.y + 0.9, pos.z), pr = { x: 0, y: 0, nx: 0, ny: 0, depth: 0, ok: false };
  return {
    update(age) {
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
      for (const o of [ring, rift, rim]) { scene.remove(o); o.geometry.dispose(); o.material.dispose(); }
    },
  };
}

// opts: { world, floor, hud, audio, ghostCtx, onSpawn(ghost) }
export function createSpawner(opts) {
  const { world, floor, hud, audio, ghostCtx, onSpawn } = opts;
  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), p = new THREE.Vector3();
  const portals = []; // { ghost, portal }
  const s = { spawned: 0, active: false, nextAt: 0, total: 5, maxAlive: 2, hint: '' };
  let stuckSince = -1;

  function choose() {
    const rare = rnd() < RARE_CHANCE;
    return { def: pick(rare ? POOL_RARE : POOL_NORMAL), rare };
  }

  function farFromOthers(c, ghosts) {
    for (let i = 0; i < ghosts.length; i++) { const g = ghosts[i]; if (g.hp > 0 && Math.hypot(g.pos.x - c.x, g.pos.z - c.z) <= MIN_APART) return false; }
    return true;
  }

  // stuck = true after NO_POINT_S without a valid point: any direction, 1-3 m
  function findPoint(first, ghosts, stuck) {
    const v = world.getViewer();
    world.flatBasis(fwd, right);
    for (let i = 0; i < 8; i++) {
      // the first ghost starts >= 1.6 m away: closer floor is below the view when the phone points ahead
      const c = (first && !stuck) ? floor.pickSpawnPoint(v.position, 1.6, 3, p, fwd, FRONT_ARC) : floor.pickSpawnPoint(v.position, 1, 3, p);
      if (!c) return null;
      if (farFromOthers(c, ghosts)) return c;
    }
    return null;
  }

  s.startArea = (t, areaIdx = 1) => { const c = AREA_CFG[areaIdx] || AREA_CFG[1]; s.total = c.ghosts; s.maxAlive = c.maxAlive; s.spawned = 0; s.active = true; s.nextAt = t + FIRST_DELAY; s.hint = ''; stuckSince = -1; };
  s.stop = () => { s.active = false; };

  // ghosts = all ghosts currently in the world (including ones playing their defeat)
  s.update = (dt, t, ghosts) => {
    if (s.active && s.spawned < s.total && t >= s.nextAt) {
      let alive = 0;
      for (let i = 0; i < ghosts.length; i++) if (ghosts[i].hp > 0) alive++;
      const cl = s.maxAlive; // size of the final group
      const climax = s.spawned === s.total - cl; // first of the group: wait until the field is empty, so the group arrives together
      if (alive < s.maxAlive && (!climax || alive === 0)) {
        const c = findPoint(s.spawned === 0, ghosts, stuckSince >= 0 && t - stuckSince > NO_POINT_S);
        if (c) {
          stuckSince = -1; s.hint = '';
          const { def, rare } = choose();
          const ghost = createGhost(ghostCtx, def, c, { rare });
          const pos = new THREE.Vector3(c.x, c.y, c.z);
          portals.push({ ghost, portal: createPortal(world.scene, hud, pos), t0: t });
          // giggle from the side where it will appear
          const v = world.getViewer();
          const dx = c.x - v.position.x, dz = c.z - v.position.z, d = Math.hypot(dx, dz) || 1;
          audio.giggle((dx * right.x + dz * right.z) / d);
          s.spawned++;
          s.nextAt = t + (s.spawned > s.total - cl ? PAIR_GAP : TIMES.rise1 + GAP_AFTER_EMERGE);
          onSpawn(ghost);
        } else {
          s.nextAt = t + 0.3; // no safe seen floor yet: try again soon
          if (stuckSince < 0) stuckSince = t;
          else if (t - stuckSince > NO_POINT_S) s.hint = FLOOR_HINT;
        }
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

  s.clear = () => { for (const o of portals) o.portal.dispose(); portals.length = 0; s.active = false; s.hint = ''; stuckSince = -1; };
  s.dispose = s.clear;
  return s;
}
