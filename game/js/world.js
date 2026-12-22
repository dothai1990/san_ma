// Shared game world: renderer, scene, camera, floor memory, per-frame callbacks and the viewer pose.
// Both AR (xr.js) and the desktop simulator (sim.js) plug into this same object.
import * as THREE from 'three';
import { initShared, addLights } from './characters.js';
import { createFloor } from './floor.js';
import { createGuard } from './guard.js';

export function createWorld({ container, isSim = false, mode = null }) {
  // mode: 'light' = camera video + orientation (light.js); anything else = AR / simulator as before
  const light = mode === 'light';
  // AR (phone): no MSAA and pixel ratio 1 (the XR framebuffer is scaled by xr.js; MSAA on the camera-feed overlay costs fill rate for little gain).
  const renderer = new THREE.WebGLRenderer({ antialias: isSim && !light, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, light ? 1.5 : isSim ? 1.5 : 1)); // light: transparent canvas over the camera video, no MSAA
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.xr.enabled = !light;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.environment = initShared(renderer);
  addLights(scene);

  const camera = new THREE.PerspectiveCamera(62, 1, 0.05, 60);
  camera.rotation.order = 'YXZ';
  scene.add(camera);

  const viewer = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), forward: new THREE.Vector3(0, 0, -1) };
  const callbacks = [], cbCopy = [], failed = new WeakSet(), resetCbs = [];
  const clock = { last: 0 };
  let W = 1, H = 1; // cached drawing size (resize event only)

  const world = {
    renderer, scene, camera, isSim,
    mode: light ? 'light' : isSim ? 'sim' : 'ar',
    light: null, // set by light.js
    floor: createFloor(),
    time: 0, // seconds since start (advances every frame)
    frame: null, // current XRFrame in AR, null in the simulator
    xr: null, // set by xr.js: {session, features}
    diag: { mode: 'sim' }, // xr.js replaces it with live AR counters (debug panel, debug.js)
    preUpdate: null, // optional (dt) hook that runs before the viewer pose is read
    timeScale: 1, // test aid (?speed=N): multiplies dt after the 0.1 s clamp
    frames: 0, // rendered frames (headless test log "RUN DONE")
    // Pause state: tracking.ok = false while the viewer pose is missing / emulated (xr.js sets it through trackingProbe; the simulator is always ok).
    // paused = tracking lost OR stairs guard: every onFrame callback then gets dt = 0 and world.time stands still.
    tracking: { ok: true, everOk: false }, // xr.js sets ok = false when the session starts
    paused: false,
    trackingProbe: null, // optional (xrFrame) hook that sets world.tracking.ok before the frame runs
    guard: null,
    ff: 0, // test aid (?ff=N): N fixed logic steps (1/30 s) per rendered frame
    shakeAmp: 0, // radians of camera jitter in the simulator (boss intro / stomps); AR cannot move the camera, hud.shake covers it
    freezeAt: 0, // test aid (?freeze=T): dt becomes 0 once world.time reaches T (screenshots)
    // Frame statistics for the debug panel / ?perflog=1, refreshed every 2 s of real time (see the loop below).
    quality: 'full', // 'full' (design look) or 'mobile' (AR default; main.js decides, characters.setQuality)
    perf: { fps: 0, worst: 0, avgMs: 0, calls: 0, tris: 0, programs: 0, geos: 0, texs: 0, windows: 0 },

    // Head pose in world coordinates (AR local-floor origin = floor under the start point; simulator: y = eye height).
    getViewer() { return viewer; },

    // Horizontal forward / right unit vectors of the phone (right is stable even when looking straight down).
    flatBasis(fwd, right) {
      right.set(1, 0, 0).applyQuaternion(viewer.quaternion);
      right.y = 0;
      if (right.lengthSq() < 1e-6) right.set(1, 0, 0); else right.normalize();
      fwd.set(right.z, 0, -right.x); // right rotated -90 degrees about Y
      return fwd;
    },

    // World point -> normalised device coords out.nx/ny (-1..1), out.depth (metres along view axis), out.ok (in front).
    project(p, out) {
      const inv = world._inv, t = world._tmp;
      inv.copy(viewer.quaternion).invert();
      t.copy(p).sub(viewer.position).applyQuaternion(inv);
      out.depth = -t.z;
      out.ok = out.depth > 0.05;
      t.applyMatrix4(camera.projectionMatrix);
      out.nx = t.x; out.ny = t.y;
      return out;
    },

    // cb(dt, time, xrFrame); returns an unsubscribe function.
    onFrame(cb) {
      callbacks.push(cb);
      return () => { const i = callbacks.indexOf(cb); if (i >= 0) callbacks.splice(i, 1); };
    },

    // The AR reference space was reset (tracking jumped): forget the seen floor, then tell listeners (game.js drops cleared zones).
    onReferenceReset(cb) {
      resetCbs.push(cb);
      return () => { const i = resetCbs.indexOf(cb); if (i >= 0) resetCbs.splice(i, 1); };
    },
    fireReferenceReset() {
      console.log('[world] reference space reset: floor memory cleared');
      world.floor.clear();
      for (const cb of resetCbs.slice()) { try { cb(); } catch (e) { console.error('[world] reset callback failed', e); } }
    },
    get width() { return W; },
    get height() { return H; },
  };
  world.guard = createGuard(world);

  function updateViewer() {
    const cam = renderer.xr.isPresenting ? renderer.xr.getCamera() : camera;
    viewer.position.copy(cam.position);
    viewer.quaternion.copy(cam.quaternion);
    viewer.forward.set(0, 0, -1).applyQuaternion(viewer.quaternion);
  }

  function resize() {
    if (renderer.xr.isPresenting) return;
    const w = window.innerWidth, h = window.innerHeight;
    W = w; H = h;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  // One logic step. The sim / camera move with the real dt; game logic gets dt = 0 while paused (tracking lost, stairs).
  // Every callback runs in its own try/catch: one bug is logged once and the loop (and three's animation loop) keeps alive.
  function stepOnce(rawDt) {
    rawDt *= world.timeScale;
    if (world.freezeAt && world.time >= world.freezeAt) rawDt = 0;
    if (world.preUpdate) world.preUpdate(rawDt); // simulator moves the camera here
    if (world.shakeAmp > 0 && !renderer.xr.isPresenting) { camera.rotation.x += (Math.random() - 0.5) * world.shakeAmp; camera.rotation.y += (Math.random() - 0.5) * world.shakeAmp; }
    updateViewer();
    if (world.trackingProbe) world.trackingProbe(world.frame);
    if (world.tracking.ok) world.tracking.everOk = true;
    world.paused = world.guard.update(rawDt, viewer.position.y);
    const dt = world.paused ? 0 : rawDt;
    world.time += dt;
    cbCopy.length = 0;
    for (let i = 0; i < callbacks.length; i++) cbCopy.push(callbacks[i]);
    for (let i = 0; i < cbCopy.length; i++) {
      const cb = cbCopy[i];
      if (callbacks.indexOf(cb) < 0) continue; // unsubscribed earlier in this frame (e.g. boss removed by a lose)
      try { cb(dt, world.time, world.frame); } catch (e) {
        if (!failed.has(cb)) { failed.add(cb); console.error('[world] frame callback failed (logged once)', e && e.stack || e); }
      }
    }
  }

  // Perf window: counters only (no allocation per frame). worst = slowest frame gap in the window, calls/tris = the last frame's render.
  const pw = { t0: 0, n: 0, worst: 0, last: 0 };
  function perfFrame(now) {
    const P = world.perf, info = renderer.info;
    if (pw.last) { const gap = now - pw.last; if (gap > pw.worst) pw.worst = gap; }
    pw.last = now; pw.n++;
    if (!pw.t0) pw.t0 = now;
    if (now - pw.t0 >= 2000) {
      P.fps = pw.n * 1000 / (now - pw.t0); P.avgMs = (now - pw.t0) / pw.n; P.worst = pw.worst; P.windows++;
      P.calls = info.render.calls; P.tris = info.render.triangles; P.programs = info.programs ? info.programs.length : 0;
      P.geos = info.memory.geometries; P.texs = info.memory.textures;
      pw.t0 = now; pw.n = 0; pw.worst = 0;
      if (world.perfLog) world.perfLog(P);
    }
  }

  let loopFailed = false;
  renderer.setAnimationLoop((now, frame) => {
    try {
      perfFrame(now);
      const dt = clock.last ? Math.min(0.1, (now - clock.last) / 1000) : 0;
      clock.last = now;
      world.frame = frame || null;
      // ?ff=N (tests): N fixed 1/30 s logic steps per rendered frame, so slow headless rendering still plays fast
      if (world.ff > 1) for (let i = 0; i < world.ff; i++) stepOnce(1 / 30);
      else stepOnce(dt);
      world.frames++;
      renderer.render(scene, camera);
    } catch (e) {
      if (!loopFailed) { loopFailed = true; console.error('[world] frame failed (logged once)', e && e.stack || e); }
    }
  });

  world._inv = new THREE.Quaternion();
  world._tmp = new THREE.Vector3();
  world.resize = resize;
  return world;
}
