// Light mode backend (?mode=light, default inside the Android app): rear camera <video> behind a transparent canvas,
// camera direction from DeviceOrientation (3 DoF, no position), plus the walk check (walk.js) for new areas.
// ?sim=1 with mode=light = test mode: a generated video + simulated orientation / steps (see game/README.md).
import * as THREE from 'three';
import { createWalk } from './walk.js';

export const LIGHT_CFG = {
  fov: 63,         // vertical degrees, roughly a phone camera in portrait
  headY: 1.3,      // fixed head height (m)
  smooth: 22,      // orientation smoothing (1/s): higher = snappier
  absWait: 1.5,    // s to wait for relative orientation events before using the absolute ones
  maxDpr: 1.5,
};

// The Android app injects window.SanMaApp (JS bridge). Absent in a normal browser.
export const getBridge = () => (typeof window !== 'undefined' && window.SanMaApp) || null;
export function inApp() {
  const b = getBridge();
  try { return !!b && (typeof b.isApp !== 'function' || !!b.isApp()); } catch { return !!b; }
}

// Standard DeviceOrientation -> quaternion (what three's old DeviceOrientationControls did). Angles in radians.
const ZEE = new THREE.Vector3(0, 0, 1), Q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5)); // camera looks out of the back of the phone
const EUL = new THREE.Euler(), Q0 = new THREE.Quaternion();
export function deviceQuaternion(out, alpha, beta, gamma, orient) {
  EUL.set(beta, alpha, -gamma, 'YXZ');
  out.setFromEuler(EUL);
  out.multiply(Q1);
  out.multiply(Q0.setFromAxisAngle(ZEE, -orient));
  return out;
}

const D2R = Math.PI / 180;

export function createLight(world, { video, simOn = false, q = new URLSearchParams() }) {
  const camera = world.camera;
  const bridge = getBridge();
  const state = { yaw: 0, pitch: -0.3, x: 0, z: 0 }; // sim orientation (the autopilot drives it); x / z stay 0 (no position)
  const diag = world.diag = { mode: 'light', orientSrc: 'none', orientEvents: 0, absEvents: 0, stepSrc: 'none' };

  // ---------- fake video + sim walking (test mode only)
  const sim = { mode: 'still', req: 'still', t0: 0, forAt: parseFloat(q.get('walkfor') || '') || Infinity, cad: parseFloat(q.get('cad') || '') || 1.8, scene: q.get('scene') || 'tex', phase: 0, zoom: 1, bobT: 0 };
  const walkMode = q.get('walkmode') || 'forward'; // what the autopilot "does" while GO shows: forward | bounce | spin | fast | still
  sim.walkMode = walkMode;
  let fake = null, fctx = null, patt = null;
  if (simOn) {
    fake = document.createElement('canvas'); fake.width = 128; fake.height = 96;
    fctx = fake.getContext('2d');
    // Own LCG: never touches Math.random (seeded test runs must stay repeatable)
    let s = 12345; const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    const tile = document.createElement('canvas'); tile.width = 128; tile.height = 96;
    const t = tile.getContext('2d');
    t.fillStyle = '#7a8a7a'; t.fillRect(0, 0, 128, 96);
    for (let i = 0; i < 70; i++) { t.fillStyle = `hsl(${Math.floor(r() * 360)},45%,${25 + Math.floor(r() * 50)}%)`; t.beginPath(); t.arc(r() * 128, r() * 96, 2 + r() * 9, 0, 6.3); t.fill(); }
    for (let i = 0; i < 25; i++) { t.fillStyle = `rgb(${Math.floor(r() * 255)},${Math.floor(r() * 255)},${Math.floor(r() * 255)})`; t.fillRect(r() * 128, r() * 96, 3 + r() * 18, 2 + r() * 4); }
    patt = fctx.createPattern(tile, 'repeat');
  }
  const simSet = m => { if (sim.req !== m) { sim.req = m; sim.t0 = walk.clock; } };
  function simMode() { return walk.clock - sim.t0 > sim.forAt ? 'still' : sim.req; }
  // Fake frame: static pattern; turning = translation, forward = growing zoom, bounce = vertical shake only.
  function drawFake(mode) {
    const g = fctx;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#808080'; g.fillRect(0, 0, 128, 96);
    if (sim.scene === 'blank') return;
    const bob = mode === 'bounce' ? 1.4 * Math.sin(sim.phase * Math.PI * 2) : mode === 'forward' || mode === 'fast' ? 0.5 * Math.sin(sim.phase * Math.PI * 2) : 0;
    const z = sim.zoom, tx = state.yaw * 140, ty = state.pitch * 140 + bob;
    g.setTransform(z, 0, 0, z, 64 - z * 64 + tx, 48 - z * 48 + ty);
    g.fillStyle = patt; g.fillRect(-2000, -2000, 4000, 4000);
  }
  function simUpdate(dt) {
    const mode = simMode();
    const cad = mode === 'fast' ? Math.max(sim.cad, 3.4) : sim.cad;
    const stepping = mode === 'forward' || mode === 'bounce' || mode === 'fast';
    if (stepping) {
      sim.phase += cad * dt;
      if (sim.phase >= 1) { sim.phase -= 1; walk.onStep('sim'); }
    }
    if (mode === 'forward' || mode === 'fast') { sim.zoom *= Math.exp(0.35 * dt); if (sim.zoom > 2) sim.zoom = 1; }
    if (mode === 'spin') state.yaw += 1.6 * dt;
    drawFake(mode);
  }

  const walk = createWalk({ world, bridge, getFrame: () => (simOn ? fake : video) });
  if (simOn) walk.source = 'sim';
  window.__sanmaStep = () => walk.onStep('android'); // pushed by the app on every Android step detector event

  // ---------- real orientation
  const rel = { a: 0, b: 0, g: 0, n: 0 }, abs = { a: 0, b: 0, g: 0, n: 0 };
  const onRel = e => { if (e.alpha == null) return; rel.a = e.alpha; rel.b = e.beta; rel.g = e.gamma; rel.n++; };
  const onAbs = e => { if (e.alpha == null) return; abs.a = e.alpha; abs.b = e.beta; abs.g = e.gamma; abs.n++; };
  const target = new THREE.Quaternion(), tmp = new THREE.Vector3(), offQ = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0);
  let logT = 0; // test log (every 2 s while a new area is awaited)
  let haveOrient = false, needCenter = true, started = false;

  function orientationStart() {
    // iOS needs a permission call from a tap; Android does not. Guarded so it never throws.
    try { if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') DeviceOrientationEvent.requestPermission().catch(() => {}); } catch { /* not iOS */ }
    window.addEventListener('deviceorientation', onRel);
    window.addEventListener('deviceorientationabsolute', onAbs);
  }

  function applyReal(dt) {
    let src = null, o = null;
    if (rel.n > 0) { src = 'relative'; o = rel; } else if (abs.n > 0 && walk.clock > LIGHT_CFG.absWait) { src = 'absolute'; o = abs; }
    diag.orientEvents = rel.n; diag.absEvents = abs.n;
    if (!o) { diag.orientSrc = 'none'; return; }
    diag.orientSrc = src;
    const orient = ((screen.orientation && screen.orientation.angle) || window.orientation || 0) * D2R;
    deviceQuaternion(target, o.a * D2R, o.b * D2R, o.g * D2R, orient);
    if (needCenter) { // "forward" = where the phone points at game start
      tmp.set(0, 0, -1).applyQuaternion(target);
      offQ.setFromAxisAngle(Y, -Math.atan2(-tmp.x, -tmp.z));
      needCenter = false;
    }
    target.premultiply(offQ);
    if (!haveOrient) { camera.quaternion.copy(target); haveOrient = true; }
    else camera.quaternion.slerp(target, 1 - Math.exp(-dt * LIGHT_CFG.smooth));
  }

  // Back from the background (the app pauses its WebView): wake the camera again
  function onVis() {
    if (document.hidden || simOn || !video) return;
    const tr = video.srcObject && video.srcObject.getVideoTracks ? video.srcObject.getVideoTracks()[0] : null;
    if (!tr || tr.readyState === 'ended') light.startCamera().catch(() => {});
    else video.play().catch(() => {});
  }

  const light = {
    state, sim, walk, video, bridge, diag,
    inApp: inApp(),
    simSet,
    walkMode,
    recenter() { needCenter = true; },

    // Rear camera behind the canvas. Rejects when the camera is not allowed / missing (main.js shows one plain line).
    async startCamera() {
      if (video) video.hidden = false;
      if (simOn) { // play() is not awaited: headless may never resolve it
        try { if (video && fake.captureStream) { video.srcObject = fake.captureStream(10); video.muted = true; video.play().catch(() => {}); } } catch { /* the generated frames still feed the walk check */ }
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', frameRate: { ideal: 30 } }, audio: false });
      video.srcObject = stream; video.muted = true; video.setAttribute('playsinline', '');
      await Promise.race([video.play(), new Promise(r => setTimeout(r, 4000))]); // a slow first frame must not block the game
    },
    stopCamera() {
      const s = video && video.srcObject;
      if (s && s.getTracks) for (const t of s.getTracks()) t.stop();
      if (video) video.srcObject = null;
    },

    start() {
      if (started) return;
      started = true;
      camera.fov = LIGHT_CFG.fov; camera.updateProjectionMatrix();
      camera.position.set(0, LIGHT_CFG.headY, 0);
      if (!simOn) orientationStart();
      document.addEventListener('visibilitychange', onVis);
      world.preUpdate = dt => light.update(dt);
      world.light = light;
      diag.stepSrc = walk.source;
    },

    // Runs before the viewer pose is read (world.js preUpdate), with the raw frame dt.
    update(dt) {
      camera.position.set(0, LIGHT_CFG.headY, 0);
      if (simOn) { simUpdate(dt); camera.rotation.set(state.pitch, state.yaw, 0); diag.orientSrc = 'sim'; }
      else applyReal(dt);
      walk.update(dt);
      if (walk.active && (logT += dt) >= 2) { logT = 0; console.log('[walk] t=' + walk.clock.toFixed(1) + ' src=' + walk.source + ' steps=' + walk.stepsSince + ' run=' + walk.runSteps + '/' + walk.runDur.toFixed(1) + 's rate=' + walk.runRate.toFixed(2) + ' rhythm=' + +walk.rhythmOk + ' vis=' + walk.visRate.toFixed(2) + '/' + walk.visScore.toFixed(1) + ' poor=' + +walk.poor + ' pass=' + +walk.passed()); }
      world.guard.ext = walk.fast; // fast stepping pause (replaces the stairs pause)
      diag.stepSrc = walk.source;
    },

    dispose() {
      window.removeEventListener('deviceorientation', onRel);
      window.removeEventListener('deviceorientationabsolute', onAbs);
      document.removeEventListener('visibilitychange', onVis);
      delete window.__sanmaStep;
      world.guard.ext = false;
      world.preUpdate = null;
      light.stopCamera();
    },
  };
  return light;
}
