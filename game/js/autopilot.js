// Test bot (?auto=1, simulator only): turns toward the nearest ghost and shoots; when GO shows it walks to open floor
// that is >= 2 m outside every cleared zone. Lets a whole run (area 1 -> 5 -> boss hook) go unattended.
import * as THREE from 'three';

const TURN = 3.6; // rad/s
const WALK = 1.6; // m/s (same as the simulator keys)
const REACT = 0.3; // s between a ghost becoming shootable and the first shot
const AIM_OK = 0.045; // rad
const AIM_WEAK = 0.03; // the weak point is small
const LEAD = 0.12; // s: aim a little ahead of a flying projectile

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

// light (light mode test): sim = {state, bounds} from light.js; while GO shows the bot does what ?walkmode says (forward|bounce|spin|fast|still).
export function createAutopilot({ world, sim, game, nofire = false, light = null }) {
  const st = sim.state, R = sim.bounds;
  const eye = new THREE.Vector3(), probe = { x: 0, y: 0, z: 0 };
  let target = null, ready = 0, dest = null;

  function nearest() {
    let best = null, bd = Infinity;
    for (const g of game.ghosts) {
      if (g.hp <= 0) continue;
      const d = Math.hypot(g.pos.x - st.x, g.pos.z - st.z);
      if (d < bd) { bd = d; best = g; }
    }
    return best;
  }

  // Closest open spot outside the cleared zones, preferring ones away from walls so later areas still have room.
  function pickDest() {
    const lv = world.floor.level;
    let best = null, bs = Infinity;
    for (let x = R.x0 + 1; x <= R.x1 - 1; x += 0.5) {
      for (let z = R.z0 + 1; z <= R.z1 - 1; z += 0.5) {
        probe.x = x; probe.y = 0; probe.z = z;
        if (!game.area.isNew(probe, 2.4, lv)) continue;
        const wall = Math.min(x - R.x0, R.x1 - x, z - R.z0, R.z1 - z);
        const score = Math.hypot(x - st.x, z - st.z) + 1.2 * Math.max(0, 3 - wall);
        if (score < bs) { bs = score; best = { x, z }; }
      }
    }
    return best;
  }

  function turnTo(yaw, pitch, dt) {
    const dy = wrap(yaw - st.yaw), dp = pitch - st.pitch;
    st.yaw += Math.max(-TURN * dt, Math.min(TURN * dt, dy));
    st.pitch += Math.max(-TURN * dt, Math.min(TURN * dt, dp));
    return Math.hypot(dy, dp);
  }

  // Boss fight: shoot projectiles first (closest to the player first), then the weak point while it is exposed; else just face the boss.
  function bossStep(dt) {
    const b = game.boss;
    if (!b) return;
    const v = world.getViewer();
    let tg = null, bd = Infinity;
    for (const p of b.projectiles) {
      if (!p.canHit()) continue;
      const d = p.hitCenter.distanceTo(v.position);
      if (d < bd) { bd = d; tg = p; }
    }
    let px, py, pz, tol = AIM_OK, want = false;
    if (tg) { px = tg.hitCenter.x + tg.vel.x * LEAD; py = tg.hitCenter.y + tg.vel.y * LEAD; pz = tg.hitCenter.z + tg.vel.z * LEAD; want = true; }
    else if (b.exposed) { const w = b.weak.hitCenter; px = w.x; py = w.y; pz = w.z; tol = AIM_WEAK; want = true; tg = b.weak; }
    else { const w = b.bodyCenter; px = w.x; py = w.y + 0.2; pz = w.z; }
    const dx = px - v.position.x, dz = pz - v.position.z, dy = py - v.position.y;
    const err = turnTo(Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz)), dt);
    if (target !== tg) { target = tg; ready = REACT; }
    if (want && !nofire) {
      ready -= dt;
      if (ready <= 0 && err < tol) game.gun.fire();
    }
  }

  return {
    update(dt) {
      if (light) light.simSet(game.state === 'go' ? light.walkMode : 'still');
      if (light && game.state === 'go') return;
      if (game.state === 'boss') { dest = null; bossStep(dt); return; }
      if (game.state === 'play' || game.state === 'clear') {
        dest = null;
        const g = nearest();
        if (!g) {
          // Like a player who waits for a ghost: slow turn, phone pointed down while the "aim at the floor" hint shows.
          const wantPitch = game.spawner.hint ? -0.7 : -0.3;
          st.pitch += Math.max(-1.2 * dt, Math.min(1.2 * dt, wantPitch - st.pitch));
          st.yaw += 0.35 * dt;
          target = null; return;
        }
        const v = world.getViewer();
        eye.copy(v.position);
        const dx = g.hitCenter.x - eye.x, dz = g.hitCenter.z - eye.z, dy = g.hitCenter.y - eye.y;
        const err = turnTo(Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz)), dt);
        if (target !== g) { target = g; ready = REACT; }
        if (g.canHit()) {
          ready -= dt;
          if (ready <= 0 && err < AIM_OK && !nofire) game.gun.fire();
        }
      } else if (game.state === 'go') {
        if (!dest) dest = pickDest();
        if (!dest) { st.yaw += dt * 0.8; return; } // nowhere to go: spin (the test will show it)
        const dx = dest.x - st.x, dz = dest.z - st.z, d = Math.hypot(dx, dz);
        turnTo(Math.atan2(-dx, -dz), -0.1, dt);
        if (d > 0.05) {
          const m = Math.min(d, WALK * dt);
          st.x += dx / d * m; st.z += dz / d * m;
        } else dest = null; // arrived but GO still shows: choose again
      }
    },
  };
}
