// Real AR: WebXR immersive-ar session, hit-test rays that feed the floor memory + floor level estimate, tracking-loss probe.

// Rays fanned out from the phone (yaw, pitch in radians; viewer looks down -Z) so the floor is seen faster than with one
// centre ray. Phone held upright at ~1.3 m: pitch -0.9 hits the floor ~1.0 m ahead, -1.2 about 0.5 m ahead, so the ray
// fan also covers the floor close to the feet.
// Only 6 rays (pitch down is where the floor is) and polled every 3rd frame: hit-test results cost CPU on the phone.
export const RAYS = [[0, -0.45], [-0.5, -0.45], [0.5, -0.45], [0, -0.9], [0, -1.2], [0, 0]];
const HIT_EVERY = 3;            // poll every Nth frame
const HIT_DONE_CELLS = 20;      // stop polling once the level is known and this many safe cells exist
const HIT_RESUME_CELLS = 8;     // resume if safe cells fall back below this (floor memory cleared by a reference reset / storey change)
const EMU_OK_AFTER = 8; // s of continuous emulatedPosition after which it is trusted anyway (log once)

export async function arSupported() {
  if (!navigator.xr) return false;
  // Some desktop builds never answer; treat a silent browser as "not supported".
  const answer = navigator.xr.isSessionSupported('immersive-ar').catch(() => false);
  const timeout = new Promise(r => setTimeout(() => r(false), 2000));
  return !!(await Promise.race([answer, timeout]));
}

// Must be called from a user gesture. Throws when the session cannot start (main.js then shows the start button again
// as "Thử lại": a retry needs a NEW tap, so there is no automatic second requestSession here).
// onEnd() runs once when the player leaves AR.
export async function startAR(world, hudEl, onEnd) {
  const session = await navigator.xr.requestSession('immersive-ar', {
    requiredFeatures: ['hit-test', 'local-floor'],
    optionalFeatures: ['dom-overlay'], // depth-sensing / anchors are not used: asking for them only costs start-up time
    domOverlay: { root: hudEl },
  });

  const renderer = world.renderer;
  renderer.xr.setReferenceSpaceType('local-floor');
  renderer.xr.setFramebufferScaleFactor(0.65); // lighter frames (fill rate): the camera feed is not sharper than this anyway
  await renderer.xr.setSession(session);

  const enabled = session.enabledFeatures ? Array.from(session.enabledFeatures) : [];
  const features = {
    domOverlay: enabled.includes('dom-overlay') || !!session.domOverlayState,
  };
  world.xr = { session, features };

  // Diagnostics for the on-device debug panel (debug.js) and the console.
  const diag = world.diag = {
    mode: 'immersive-ar', refType: 'local-floor', features: enabled.join(','), sources: 0, rays: RAYS.length,
    emulated: false, emulatedStuck: false, emulatedFrames: 0, noPoseFrames: 0, frames: 0, headY0: NaN, hitFrames: 0,
  };

  // Tracking probe: no viewer pose or an emulated (guessed) position = tracking lost; the game pauses (world.js).
  // emulatedPosition that never goes away (8 s) is trusted anyway, so a device that always reports it is not paused forever.
  world.tracking.ok = false; world.tracking.everOk = false;
  let emuSince = -1;
  world.trackingProbe = frame => {
    const ref = renderer.xr.getReferenceSpace();
    const vp = frame && ref ? frame.getViewerPose(ref) : null;
    diag.frames++;
    if (!vp) diag.noPoseFrames++;
    diag.emulated = !!vp && !!vp.emulatedPosition;
    if (diag.emulated) {
      diag.emulatedFrames++;
      if (emuSince < 0) emuSince = performance.now();
      if (!diag.emulatedStuck && performance.now() - emuSince > EMU_OK_AFTER * 1000) { diag.emulatedStuck = true; console.warn('[xr] emulatedPosition for', EMU_OK_AFTER, 's: trusting the pose anyway'); }
    } else emuSince = -1;
    if (vp && Number.isNaN(diag.headY0) && !vp.emulatedPosition) diag.headY0 = vp.transform.position.y;
    world.tracking.ok = !!vp && (!vp.emulatedPosition || diag.emulatedStuck);
  };
  let frameNo = 0, hitDone = false; // hit-test throttle state (declared before the reset listener uses it)
  const refSpace = renderer.xr.getReferenceSpace();
  const onReset = () => { hitDone = false; diag.hitStopped = false; world.fireReferenceReset(); }; // floor memory is cleared: scan again
  if (refSpace && refSpace.addEventListener) refSpace.addEventListener('reset', onReset);

  const viewerSpace = await session.requestReferenceSpace('viewer');
  const sources = [];
  for (const [yaw, pitch] of RAYS) {
    try {
      const c = Math.cos(pitch);
      const ray = new XRRay(new DOMPointReadOnly(0, 0, 0, 1), new DOMPointReadOnly(Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c, 0));
      sources.push(await session.requestHitTestSource({ space: viewerSpace, offsetRay: ray }));
    } catch (e) {
      console.warn('[xr] hit-test source failed for ray', yaw, pitch, e && e.message || e);
    }
  }
  if (!sources.length) sources.push(await session.requestHitTestSource({ space: viewerSpace })); // centre ray only
  diag.sources = sources.length;
  console.log('[xr] hit-test sources', sources.length, 'of', RAYS.length, 'features', diag.features);

  const floor = world.floor;
  const off = world.onFrame((dt, t, frame) => {
    if (!frame || !world.tracking.ok) return;
    if (++frameNo % HIT_EVERY !== 0) return;
    if (hitDone) {
      // Re-check cheaply (every 3rd polled frame is plenty): the floor memory may have been cleared by a reset.
      if (frameNo % (HIT_EVERY * 3) === 0 && (!floor.levelKnown || floor.safeCount() < HIT_RESUME_CELLS)) { hitDone = false; diag.hitStopped = false; }
      return;
    }
    const ref = renderer.xr.getReferenceSpace();
    if (!ref) return;
    const headY = world.getViewer().position.y;
    let any = false;
    for (let s = 0; s < sources.length; s++) {
      const res = frame.getHitTestResults(sources[s]);
      for (let i = 0; i < res.length; i++) {
        any = true;
        const pose = res[i].getPose(ref);
        if (!pose) continue;
        const o = pose.transform.orientation, p = pose.transform.position;
        const up = 1 - 2 * (o.x * o.x + o.z * o.z); // y component of the plane normal
        floor.feedHit(p.x, p.y, p.z, up, headY); // horizontal planes only (not walls)
      }
    }
    if (any) diag.hitFrames++;
    if (floor.levelKnown && floor.safeCount() >= HIT_DONE_CELLS) { hitDone = true; diag.hitStopped = true; }
  });

  session.addEventListener('end', () => {
    off();
    if (refSpace && refSpace.removeEventListener) refSpace.removeEventListener('reset', onReset);
    world.trackingProbe = null; world.tracking.ok = true;
    for (const s of sources) { try { s.cancel(); } catch { /* already gone */ } }
    world.xr = null;
    if (onEnd) onEnd();
  });
  return world.xr;
}
