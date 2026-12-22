// Energy gun: 3D gun at the bottom-right of the view, crosshair ray through the screen centre, tap to fire,
// 6 cells, auto recharge (1.1 s, cannot fire meanwhile). Targets are generic (ghosts now, boss parts / projectiles later):
//   target = { hitCenter: Vector3, hitRadius: number, canHit(): bool, onHit(point: Vector3, damage: number), priority?: number }
import * as THREE from 'three';
import { makeGun, makeBeam, popTex } from './characters.js';
import { disposeTree } from './gfx.js';

const MAX_AMMO = 6, RELOAD = 1.1, RATE = 0.18, BEAM_LIFE = 0.16, RANGE = 15;
// USER RULE (2026-12-22): only the FRONT of the gun shows (barrel, 3 rings, crystal tip, front of the energy tube), pushed in from the
// bottom-right edge like a real gun held low and to the right; grip and rear body stay off-screen. The gun is yawed toward the left so
// its rear end sits outside the right edge while the nozzle points to the middle of the view.
// user rule: body + barrel + energy tube visible from the bottom-right, grip hidden below the screen edge
const GUN_POS = [0.05, -0.13, -0.3], GUN_ROT = [0.12, 0.26, 0.03], GUN_SCALE = 0.34;
const RELOAD_TILT = 0.32; // rad the nose dips during a recharge (small: the glow dimming / refilling is what shows it)

export function createGun({ world, hud, audio, getTargets }) {
  const { scene } = world;
  const gun = makeGun(); // full body (barrel, rings, energy tube, side fins)
  if (gun.g.children[1]) gun.g.children[1].visible = false; // child 1 = grip: never shown (looks like holding a real gun)
  const root = new THREE.Group(); // follows the head pose every frame (avoids a one-frame lag in AR)
  root.add(gun.g);
  gun.g.scale.setScalar(GUN_SCALE);
  gun.g.position.set(...GUN_POS);
  gun.g.rotation.set(...GUN_ROT);
  scene.add(root);

  const st = {
    ammo: MAX_AMMO, reload: -1, lastFire: -9, recoil: 0, enabled: true,
    shots: [], pops: [], lastTime: 0,
  };
  const origin = new THREE.Vector3(), dir = new THREE.Vector3(), from = new THREE.Vector3(), to = new THREE.Vector3(), oc = new THREE.Vector3();
  const hitPoint = new THREE.Vector3();

  function pop(pos, big, delay = 0) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: popTex, color: 0x9ff3ff, blending: THREE.AdditiveBlending, transparent: true, depthTest: false, depthWrite: false }));
    sp.position.copy(pos); sp.renderOrder = 9; sp.visible = delay <= 0;
    scene.add(sp);
    st.pops.push({ sp, t0: world.time + delay, big });
  }

  // Closest target on the aim ray (origin + dir*s). Returns {target, point} or null.
  function aim() {
    const v = world.getViewer();
    origin.copy(v.position); dir.copy(v.forward);
    let best = null, bestT = Infinity, bestP = -1;
    for (const t of getTargets()) {
      if (!t.canHit()) continue;
      oc.copy(t.hitCenter).sub(origin);
      const tca = oc.dot(dir);
      if (tca < 0.15) continue;
      const d2 = oc.lengthSq() - tca * tca, r2 = t.hitRadius * t.hitRadius;
      if (d2 > r2 || tca > RANGE) continue;
      const pr = t.priority || 0; // optional: a higher priority wins even when farther (boss: projectile > weak point > body)
      if (pr > bestP || (pr === bestP && tca < bestT)) { bestP = pr; bestT = tca; best = t; }
    }
    if (!best) return null;
    return { target: best, point: hitPoint.copy(origin).addScaledVector(dir, bestT) }; // closest approach = inside the body
  }

  const g = {
    gun, root,
    get ammo() { return st.ammo; },
    get reloading() { return st.reload >= 0; },
    get canFire() { return st.enabled && !world.paused && st.reload < 0 && st.ammo > 0 && world.time - st.lastFire >= RATE; },
    set enabled(v) { st.enabled = v; root.visible = v; },
    get enabled() { return st.enabled; },

    fire() {
      if (!g.canFire) return false;
      const t = world.time;
      st.lastFire = t; st.ammo--; st.recoil = 1;
      hud.setAmmo(st.ammo);
      gun.setCharge(st.ammo / MAX_AMMO);
      audio.fire();
      if (world.logShots) console.log('[gun] fire t=' + t.toFixed(2), 'ammo', st.ammo);

      const res = aim();
      root.updateMatrixWorld(true);
      from.copy(gun.nozzle); gun.g.localToWorld(from);
      if (res) to.copy(res.point); else to.copy(origin).addScaledVector(dir, RANGE);
      const bm = makeBeam(from, to);
      scene.add(bm.g);
      st.shots.push({ bm, t0: t });
      pop(from, 0.05);
      if (res) {
        pop(to, 1, 0.03);
        hud.hitMarker();
        if (res.target.name) hud.showTarget(res.target.name); // projectiles have no `name` on purpose
        res.target.onHit(res.point.clone(), 1);
      }
      if (st.ammo === 0) { st.reload = t; audio.recharge(); hud.setReloading(true); if (world.logShots) console.log('[gun] reload t=' + t.toFixed(2)); }
      return true;
    },

    reset() {
      st.ammo = MAX_AMMO; st.reload = -1; st.lastFire = -9;
      hud.setAmmo(MAX_AMMO); hud.setReloading(false); gun.setCharge(1);
      gun.g.rotation.set(...GUN_ROT);
    },

    update(dt, t) {
      const v = world.getViewer();
      root.position.copy(v.position);
      root.quaternion.copy(v.quaternion);

      // recharge: gun tilts down, coil spins fast, cells refill one by one
      if (st.reload >= 0) {
        const k = (t - st.reload) / RELOAD;
        gun.g.rotation.x = GUN_ROT[0] - Math.sin(Math.min(1, k) * Math.PI) * RELOAD_TILT;
        const fill = Math.min(MAX_AMMO, Math.floor(Math.max(0, k - 0.3) / 0.6 * MAX_AMMO));
        hud.setAmmo(fill);
        gun.setCharge(Math.max(0, Math.min(1, (k - 0.2) / 0.75)));
        if (k >= 1) {
          st.reload = -1; st.ammo = MAX_AMMO;
          hud.setAmmo(MAX_AMMO); hud.setReloading(false);
          gun.g.rotation.x = GUN_ROT[0]; gun.setCharge(1);
        }
      }
      st.recoil = Math.max(0, st.recoil - dt * 8);
      gun.g.position.z = GUN_POS[2] + st.recoil * 0.012;
      gun.g.position.y = GUN_POS[1] + Math.sin(t * 2) * 0.0015;
      gun.coil.rotation.z += dt * (st.reload >= 0 ? 14 : 3);

      for (let i = st.shots.length - 1; i >= 0; i--) {
        const o = st.shots[i], k = (t - o.t0) / BEAM_LIFE;
        if (k >= 1) {
          scene.remove(o.bm.g);
          o.bm.parts.forEach(m => m.material.dispose());
          st.shots.splice(i, 1);
          continue;
        }
        o.bm.parts.forEach(m => {
          m.material.opacity = m.userData.o * (1 - k);
          const w = m.userData.r * (1 + Math.sin(k * 30) * 0.25);
          m.scale.x = m.scale.z = w;
        });
      }
      for (let i = st.pops.length - 1; i >= 0; i--) {
        const o = st.pops[i], k = (t - o.t0) / 0.3;
        if (k < 0) continue;
        o.sp.visible = true;
        if (k >= 1) { scene.remove(o.sp); o.sp.material.dispose(); st.pops.splice(i, 1); continue; }
        const s = (0.15 + k * 0.35) * o.big;
        o.sp.scale.set(s, s, 1);
        o.sp.material.opacity = 1 - k;
      }
    },

    // Tap input. AR: touches on the overlay + XR 'select'. Simulator: a click on the canvas that was not a look-drag, or Space.
    bindInput() {
      const offs = [];
      const on = (el, ev, fn, opt) => { el.addEventListener(ev, fn, opt); offs.push(() => el.removeEventListener(ev, fn, opt)); };
      if (world.isSim) {
        const el = world.renderer.domElement;
        let down = null;
        on(el, 'pointerdown', e => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
        on(el, 'pointerup', e => {
          if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 8 && performance.now() - down.t < 450) g.fire();
          down = null;
        });
        on(window, 'keydown', e => { if (e.code === 'Space') { e.preventDefault(); g.fire(); } });
      } else {
        // One tap = one shot: with dom-overlay the touch reaches our layer (and hud.js cancels the XR 'select' with beforexrselect);
        // XR 'select' is the input only when there is no overlay.
        on(hud.tapLayer, 'pointerdown', e => { e.preventDefault(); g.fire(); });
        const overlay = world.xr && world.xr.features && world.xr.features.domOverlay;
        if (world.xr && world.xr.session && !overlay) on(world.xr.session, 'select', () => g.fire());
      }
      return () => offs.forEach(f => f());
    },

    dispose() {
      scene.remove(root);
      for (const o of st.shots) { scene.remove(o.bm.g); o.bm.parts.forEach(m => m.material.dispose()); }
      for (const o of st.pops) { scene.remove(o.sp); o.sp.material.dispose(); }
      st.shots.length = 0; st.pops.length = 0;
      disposeTree(root); // gun model (popTex / beamGeo are shared and skipped)
    },
  };
  return g;
}
