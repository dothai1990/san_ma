// One ghost: wait (mist gathers at the spot + "!" marker) -> fade in from transparent to solid -> one taunt -> slow shambling approach -> touch = hurt + knock-back.
// Hit = stagger; HP 0 = random defeat from DEF chained into "poof" exactly like the design page, then gone.
import * as THREE from 'three';
import {
  ACTS, DEF, DEF_ORDER, DEFB, makeActor, applyVar, applyPose, addDefeatProps, defeatProps,
  bodyUpdate, rigUpdate, clamp01, easeOut,
} from './characters.js';
import { disposeTree } from './gfx.js';
import { makeFader, createMist } from './materialize.js';

// Timeline (seconds after spawn). The "!" marker in spawner.js uses the same numbers.
// 0..rise0 mist gathers (ghost invisible) | rise0..rise1 ghost fades in (cannot be hit yet) | rise1..taunt1 taunt | then walks.
export const TIMES = { rise0: 1.2, rise1: 2.6, taunt1: 3.6 };
const MIST_FADE = 1.0; // s the mist takes to thin out after the ghost starts to appear
const TARGET_HEIGHT = 0.7; // normal / rare ghosts are ~0.7 m tall in the real world
const TOUCH_DIST = 0.6; // horizontal distance that counts as "touching the player"
const TOUCH_DAMAGE = 15;
const KNOCK_BACK = 1.0; // metres
const SPEED_MIN = 0.4, SPEED_MAX = 0.7; // m/s effective speed, always inside the locked 0.4-0.7 range

const tmpBox = new THREE.Box3(), tmpSize = new THREE.Vector3(), tmpCenter = new THREE.Vector3();

// ctx = { scene, world, floor, hud, audio, hurtPlayer(n, ghost) }
// opts = { rare, speed, air } ; air = true: floats in mid-air (no floor under it) and drifts toward the player
export function createGhost(ctx, def, spawn, opts = {}) {
  const { scene, world, floor, hud, audio } = ctx;
  const rare = !!opts.rare;
  const air = !!opts.air;
  const hpMax = rare ? 4 : 3;

  const a = makeActor(scene, def.build, [0, 0, 0]);
  a.scene = a.holder; // defeat particles live in the holder so they scale / turn with the ghost
  if (def.vars && def.vars.length) applyVar(a.c, def.vars[Math.floor(Math.random() * def.vars.length)]);
  a.actor.position.y = a.pivot; // same state as the design page when it measures the body
  a.holder.updateMatrixWorld(true);
  addDefeatProps(a, a.c);
  tmpBox.setFromObject(a.c.root);
  tmpBox.getSize(tmpSize); tmpBox.getCenter(tmpCenter);
  const height = Math.max(0.3, tmpBox.max.y);
  const scale = Math.max(0.4, Math.min(0.8, TARGET_HEIGHT / height));
  a.holder.scale.setScalar(scale);
  a.holder.visible = false;
  const fader = makeFader(a.holder, a.sh); // materials go transparent once here; opacity is ramped while it appears
  const bodyR = Math.max(0.24, 0.5 * Math.max(tmpSize.x, tmpSize.y, tmpSize.z) * scale * 1.05);
  const centerY = tmpCenter.y * scale;
  const acts = a.c.acts.map(k => ACTS[k]);

  const g = {
    def, rare, hp: hpMax, hpMax, name: def.name,
    state: 'wait', age: 0, floorY: spawn.y, air, // floorY = height of the feet (air ghosts: wherever they float)
    pos: new THREE.Vector3(spawn.x, spawn.y, spawn.z),
    scale, height: height * scale,
    speed: opts.speed ?? 0.45 + Math.random() * 0.2, // base m/s; the lurch factor (around 1) is applied and the result clamped to 0.4-0.7
    hitCenter: new THREE.Vector3(), hitRadius: bodyR,
    locatePos: new THREE.Vector3(),
    fade: 0, // 0 = invisible .. 1 = solid (hit only when solid)
    vanished: false, // burst happened: counts as caught for the area
    done: false, // animation over: remove it
    actor: a,
  };

  // Mist at the spot (centre of the body). Floor ghosts get a low, wide mist; air ghosts a round one around the body.
  let mist = createMist(scene, {
    x: spawn.x, y: spawn.y + (air ? centerY : 0.15), z: spawn.z, size: Math.max(0.6, g.height * 1.1), count: 7, onFloor: !air,
  });
  let def2 = null, curAct = acts[0], nextAct = 0, actIdx = 0;
  let phase = Math.random() * 6, stagger = 0, kv = 0, knock = null, cool = 0;
  let spawnedAt = world.time - (opts.age0 || 0), doneAt = 0; // age0: test aid (perf.js) starts the ghost already this old
  const f = { dx: 0, dz: 0, dist: 1, ux: 0, uz: 0 }; // reused every frame

  function faceAndDirs() {
    const P = world.getViewer().position;
    f.dx = P.x - g.pos.x; f.dz = P.z - g.pos.z; f.dist = Math.hypot(f.dx, f.dz) || 1e-6;
    f.ux = f.dx / f.dist; f.uz = f.dz / f.dist;
    return f;
  }

  // Floor ghosts: never onto a SEEN cell at another height (drop / obstacle); unseen floor is fine (the floor right around
  // the player is never seen). Air ghosts: free.
  function step(mx, mz) {
    const nx = g.pos.x + mx, nz = g.pos.z + mz;
    if (air || !floor.isBlockedXZ(nx, nz)) { g.pos.x = nx; g.pos.z = nz; return true; }
    return false;
  }

  function startDefeat(t) {
    const k = DEF_ORDER[Math.floor(Math.random() * DEF_ORDER.length)];
    def2 = { k, t0: t, burst: false };
    for (const n in a.w) a.w[n] = 0;
    a.side = -a.side;
    g.state = 'defeat';
  }

  // not hittable until fully solid (state 'rise' = still fading in)
  g.canHit = () => g.hp > 0 && (g.state === 'taunt' || g.state === 'walk' || g.state === 'knock');

  g.onHit = (point, dmg = 1) => {
    if (!g.canHit()) return;
    const t = world.time;
    g.hp = Math.max(0, g.hp - dmg);
    stagger = 0.45; kv = 1.1;
    audio.hit();
    if (g.hp <= 0) startDefeat(t);
  };

  g.update = (dt, t) => {
    g.age = t - spawnedAt;
    faceAndDirs();
    let offset = 0, bob = 0, lean = 0, grow = 1;
    let wob = 0;

    if (g.state === 'wait' && g.age >= TIMES.rise0) { g.state = 'rise'; a.holder.visible = true; }
    if (g.state === 'rise') {
      const k = clamp01((g.age - TIMES.rise0) / (TIMES.rise1 - TIMES.rise0));
      g.fade = k * k * (3 - 2 * k) * (0.9 + 0.1 * Math.sin(g.age * 21)); // smoothstep + a faint flicker
      // heat-haze wobble + slow breathing that die out as it becomes solid
      wob = (1 - k);
      grow = 1 + 0.05 * Math.sin(g.age * 9) * wob;
      lean = Math.sin(g.age * 7.5) * 0.06 * wob;
      curAct = ACTS.ngac;
      if (g.age >= TIMES.rise1) { g.state = 'taunt'; g.fade = 1; curAct = acts[Math.floor(Math.random() * acts.length)]; }
    } else if (g.state === 'taunt') {
      if (g.age >= TIMES.taunt1) { g.state = 'walk'; nextAct = t + 2.6 + Math.random() * 1.2; }
    }

    if (g.state === 'walk' || g.state === 'knock') {
      if (t > nextAct) { actIdx = (actIdx + 1) % acts.length; curAct = acts[actIdx]; nextAct = t + 2.6 + Math.random() * 1.2; a.side = -a.side; }
    }

    if (g.state === 'walk') {
      phase += dt * 2.8;
      cool -= dt;
      if (stagger <= 0) {
        const lurch = 1 + 0.18 * Math.sin(phase * 2); // slow, uneven zombie steps, normalised around 1
        const sp = Math.max(SPEED_MIN, Math.min(SPEED_MAX, g.speed * lurch)) * dt;
        if (f.dist > TOUCH_DIST) {
          // forward + side-to-side sway (perpendicular)
          const sway = Math.cos(phase) * 0.14 * 2.8 * dt;
          step(f.ux * sp - f.uz * sway, f.uz * sp + f.ux * sway);
        } else if (cool <= 0) {
          ctx.hurtPlayer(TOUCH_DAMAGE, g);
          g.state = 'knock';
          knock = { t0: t, x0: g.pos.x, z0: g.pos.z, ux: -f.ux, uz: -f.uz, moved: 0 };
          cool = 0.8;
        }
      }
      bob = air ? Math.sin(phase * 0.6) * 0.05 : Math.abs(Math.sin(phase)) * 0.035 * g.scale;
      lean = Math.sin(phase) * 0.09;
    } else if (g.state === 'knock') {
      const k = clamp01((t - knock.t0) / 0.5), want = KNOCK_BACK * easeOut(k);
      const d = want - knock.moved;
      if (d > 0 && step(knock.ux * d, knock.uz * d)) knock.moved = want;
      curAct = ACTS.ngac;
      lean = -0.12 * (1 - k);
      if (k >= 1) { g.state = 'walk'; curAct = acts[actIdx]; }
    }

    // hit stagger: stop, small push back, surprised face
    if (stagger > 0 && g.state !== 'defeat') {
      stagger -= dt;
      if (kv > 0) { step(-f.ux * kv * dt, -f.uz * kv * dt); kv = Math.max(0, kv - dt * 5); }
      lean += 0.12 * Math.min(1, stagger / 0.2);
    }

    if (air) {
      // keep roughly the spawn height, but drift into the band where the ghost can reach the player (centre 0.15-0.85 m below the head)
      if (g.state !== 'wait' && g.state !== 'rise' && g.state !== 'defeat') {
        const hy = world.getViewer().position.y, lo = hy - 0.85 - centerY, hi = hy - 0.15 - centerY;
        const want = Math.max(lo, Math.min(hi, g.floorY));
        g.floorY += Math.max(-0.2 * dt, Math.min(0.2 * dt, want - g.floorY));
      }
    } else {
      // floor height under the ghost
      const h = floor.heightAt(g.pos.x, g.pos.z);
      if (!Number.isNaN(h)) g.floorY += (h - g.floorY) * Math.min(1, dt * 8);
    }

    if (g.state === 'wait') g.fade = 0; else if (g.state !== 'rise') g.fade = 1;
    fader.set(g.fade);
    if (mist) { mist.update(g.age, TIMES.rise0, MIST_FADE + (TIMES.rise1 - TIMES.rise0)); if (!mist.alive) mist = null; }
    a.holder.scale.setScalar(scale * grow);
    a.holder.position.set(g.pos.x + Math.sin(g.age * 13) * 0.012 * wob, g.floorY + offset + bob, g.pos.z);
    a.holder.rotation.set(0, Math.atan2(f.dx, f.dz), lean);
    a.sh.position.y = -(offset + bob) / g.scale + 0.003;
    if (air) a.sh.visible = false; // no floor to cast a shadow on

    animate(t, dt, (stagger > 0 && g.state !== 'defeat') ? ACTS.ngac : curAct);

    g.hitCenter.set(g.pos.x, g.floorY + centerY * grow + offset + bob, g.pos.z);
    g.locatePos.set(g.pos.x, g.floorY + 0.3, g.pos.z);
  };

  // Same per-frame body/face logic as the design page (makeActor.tick + defeat chaining).
  function animate(t, dt, act0) {
    const c = a.c, tt = t + a.ph;
    if (def2) {
      const Dk = DEF[def2.k], end = Dk.dur * (Dk.then ? Dk.cut : 1);
      if (t - def2.t0 >= end) {
        if (Dk.then) def2 = { k: Dk.then, t0: t, burst: false, from: def2.k };
        else { g.done = true; g.vanished = true; }
      }
    }
    const D = def2 ? DEF[def2.k] : null, dp = D ? clamp01((t - def2.t0) / D.dur) : 0;
    const act = D || act0;
    if (!c.noBob) c.root.position.y = (c.base || 0) + Math.sin(tt * (c.speed || 1.6)) * (c.amp ?? 0.04);
    if (!c.noSway) c.root.rotation.y = (c.rotY || 0) + Math.sin(tt * 0.5) * 0.12;
    if (c.update) c.update(tt);
    if (c.expose) { const tg = (!D && act.expose) ? 1 : 0; c.ek = (c.ek || 0) + (tg - (c.ek || 0)) * (1 - Math.pow(0.005, dt)); c.expose(c.ek); }
    if (D) {
      let po = DEFB[def2.k](dp, tt, a);
      if (def2.from && dp < 0.68) {
        const F = DEF[def2.from], b = DEFB[def2.from](F.cut, tt, a);
        po = {
          rx: (b.rx || 0) + (po.rx || 0), ry: (b.ry || 0) + (po.ry || 0), rz: (b.rz || 0) + (po.rz || 0),
          px: (b.px || 0) + (po.px || 0), py: (b.py || 0) + (po.py || 0),
          sx: (b.sx ?? 1) * (po.sx ?? 1), sy: (b.sy ?? 1) * (po.sy ?? 1), vis: po.vis,
        };
      }
      applyPose(a, po);
      if (D.burst && !def2.burst && dp >= D.burst) {
        def2.burst = true; a.burstT = t; a.burstO.set(a.actor.position.x, a.pivot + a.cy, 0);
        g.vanished = true;
        audio.poof();
      }
      // poof would re-appear the ghost at dp 0.68 (design loop); in the game it is gone once the sparkles end
      if (def2.k === 'poof' && dp >= 0.52) g.done = true;
    } else bodyUpdate(a, act, tt, dt);
    const PD = (def2 && def2.from && dp < 0.22) ? DEF[def2.from] : D;
    defeatProps(a, PD, PD === D ? dp : PD.cut, tt, t);
    rigUpdate(c.rig, act, tt, dt, !D && (tt % 3.7) < 0.11 && act.mouth !== 'grin');
    const k = 1 - Math.min(0.5, Math.max(0, c.root.position.y + a.actor.position.y - a.pivot) * 0.4);
    a.sh.scale.setScalar(Math.max(0.01, k * a.vis));
    a.sh.material.opacity = (c.shadowOp ?? 1) * k * Math.min(1, a.vis) * g.fade;
  }

  g.dispose = () => {
    if (mist) { mist.dispose(); mist = null; }
    scene.remove(a.holder);
    disposeTree(a.holder); // geometries, materials, per-ghost textures (shared ones from characters.js are skipped)
  };

  g.update(0, world.time); // settle the first pose
  return g;
}
