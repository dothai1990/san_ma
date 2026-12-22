// Step counter: proof that the player really walked (game.js asks for >= 4 steps after GO before a new area opens).
// Sources (since(mark) returns the best of them, so GO can never be unwinnable):
//  1. AR: DeviceMotion peak detection (rhythm of >= 3 footfalls; a lone shake or spinning adds nothing).
//  2. AR fallback: the XR viewer path. 1 step per 0.6 m of horizontal travel, but only while the head bobs vertically
//     (walking bobs, spinning in place does not). Works when DeviceMotion is blocked (permission, TWA) or too weak.
//  3. Safety valve: net displacement >= 3 m from the mark counts as walked even without bob (arm length cannot fake 3 m).
// Simulator: walked distance / 0.6 m.
const STEP_LEN = 0.6; // metres per step (simulator + path fallback)
const MIN_GAP = 0.28; // s between two steps
const THRESH = 1.1; // m/s^2 above the slow gravity average
const BOB_MIN = 0.012; // m of vertical head movement per second that counts as "walking"
const NET_VALVE = 3; // m of net displacement that always counts

export function createSteps(world) {
  const s = {
    total: 0, // DeviceMotion / simulator steps
    pathTotal: 0, // viewer-path steps (fallback)
    motionEvents: 0,
    onFootfall: null, // optional (t) callback for every raw footfall (light mode rhythm check)
    mark() { const p = world.getViewer().position; return { n: s.total, f: s.pathTotal, x: p.x, z: p.z, t: world.time }; },
    since(m) {
      const p = world.getViewer().position;
      const net = Math.hypot(p.x - m.x, p.z - m.z);
      return Math.max(s.total - m.n, s.pathTotal - m.f, net >= NET_VALVE ? Math.floor(net / STEP_LEN) : 0);
    },
    update(dt) {
      if (world.isSim) { simUpdate(); return; }
      if (dt <= 0) return; // paused (tracking lost, stairs)
      pathUpdate(dt);
      if (!warned && s.motionEvents === 0 && world.time > 2 + startedAt) { warned = true; console.log('[steps] no devicemotion events: counting steps from the viewer path'); }
    },
    dispose() { window.removeEventListener('devicemotion', onMotion); },
  };
  let warned = false;
  const startedAt = world.time;

  // ----- simulator: distance walked on the floor plane
  let acc = 0, last = null;
  function simUpdate() {
    const p = world.getViewer().position;
    if (last) {
      const d = Math.hypot(p.x - last.x, p.z - last.z);
      if (d < 1) acc += d; // a jump bigger than 1 m in one frame is a teleport, not walking
    } else last = { x: 0, z: 0 };
    last.x = p.x; last.z = p.z;
    s.total = Math.floor(acc / STEP_LEN);
  }

  // ----- AR fallback: horizontal travel from an anchor, gated by vertical head bob
  let ax = null, az = 0, winMin = 0, winMax = 0, winT = 0, prevAmp = 0;
  function pathUpdate(dt) {
    const p = world.getViewer().position;
    if (ax === null || !world.tracking.ok) { ax = p.x; az = p.z; winMin = winMax = p.y; winT = 0; prevAmp = 0; return; }
    if (p.y < winMin) winMin = p.y;
    if (p.y > winMax) winMax = p.y;
    winT += dt;
    if (winT >= 1) { prevAmp = winMax - winMin; winMin = winMax = p.y; winT = 0; }
    const d = Math.hypot(p.x - ax, p.z - az);
    if (d >= STEP_LEN) {
      if (d < 1 && Math.max(prevAmp, winMax - winMin) >= BOB_MIN) s.pathTotal++;
      ax = p.x; az = p.z; // anchor moves on either way; a jump > 1 m is a tracking jump, not walking
    }
  }

  // ----- AR: accelerometer
  let g = 9.8, sm = 0, prevSm = 0, lastStep = -9;
  let recent = [], walking = false;
  function onMotion(e) {
    if (world.isSim) return;
    const a = e.accelerationIncludingGravity || e.acceleration;
    if (!a || a.x == null) return;
    s.motionEvents++;
    const t = (e.timeStamp || performance.now()) / 1000;
    const m = Math.hypot(a.x, a.y || 0, a.z || 0);
    g += (m - g) * 0.02; // slow average = gravity
    sm = sm * 0.65 + (m - g) * 0.35; // short smoothing of the swing
    // upward crossing of the threshold = one footfall
    if (prevSm < THRESH && sm >= THRESH && t - lastStep > MIN_GAP) {
      lastStep = t;
      if (s.onFootfall) s.onFootfall(t);
      recent.push(t);
      recent = recent.filter(x => t - x < 2);
      if (recent.length >= 3) {
        if (!walking) { walking = true; s.total += recent.length; } else s.total += 1;
      }
    }
    prevSm = sm;
    if (walking && t - lastStep > 1.5) { walking = false; recent = []; }
  }
  window.addEventListener('devicemotion', onMotion);
  return s;
}
