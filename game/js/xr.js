// Real AR: WebXR immersive-ar session, hit-test rays that feed the floor memory + floor level estimate, tracking-loss probe.

// Rays fanned out from the phone (yaw, pitch in radians; viewer looks down -Z) so the floor is seen faster
// than with one centre ray.
const RAYS = [[0, 0], [-0.5, 0], [0.5, 0], [0, -0.45], [-0.5, -0.45], [0.5, -0.45], [0, -0.9]];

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
  renderer.xr.setFramebufferScaleFactor(0.75); // lighter frames: the camera feed is not sharper than this anyway
  await renderer.xr.setSession(session);

  const enabled = session.enabledFeatures ? Array.from(session.enabledFeatures) : [];
  const features = {
    domOverlay: enabled.includes('dom-overlay') || !!session.domOverlayState,
  };
  world.xr = { session, features };

  // Tracking probe: no viewer pose or an emulated (guessed) position = tracking lost; the game pauses (world.js).
  world.tracking.ok = false; world.tracking.everOk = false;
  world.trackingProbe = frame => {
    const ref = renderer.xr.getReferenceSpace();
    const vp = frame && ref ? frame.getViewerPose(ref) : null;
    world.tracking.ok = !!vp && !vp.emulatedPosition;
  };
  const refSpace = renderer.xr.getReferenceSpace();
  const onReset = () => world.fireReferenceReset();
  if (refSpace && refSpace.addEventListener) refSpace.addEventListener('reset', onReset);

  const viewerSpace = await session.requestReferenceSpace('viewer');
  const sources = [];
  for (const [yaw, pitch] of RAYS) {
    try {
      const c = Math.cos(pitch);
      const ray = new XRRay(new DOMPointReadOnly(0, 0, 0, 1), new DOMPointReadOnly(Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c, 0));
      sources.push(await session.requestHitTestSource({ space: viewerSpace, offsetRay: ray }));
    } catch (e) {
      if (!sources.length) sources.push(await session.requestHitTestSource({ space: viewerSpace })); // centre ray only
      break;
    }
  }

  const floor = world.floor;
  const off = world.onFrame((dt, t, frame) => {
    if (!frame || !world.tracking.ok) return;
    const ref = renderer.xr.getReferenceSpace();
    if (!ref) return;
    const headY = world.getViewer().position.y;
    for (let s = 0; s < sources.length; s++) {
      const res = frame.getHitTestResults(sources[s]);
      for (let i = 0; i < res.length; i++) {
        const pose = res[i].getPose(ref);
        if (!pose) continue;
        const o = pose.transform.orientation, p = pose.transform.position;
        const up = 1 - 2 * (o.x * o.x + o.z * o.z); // y component of the plane normal
        if (up > 0.9) { floor.addHit(p.x, p.y, p.z); floor.observeLevel(p.y, headY); } // horizontal planes only (not walls)
      }
    }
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
