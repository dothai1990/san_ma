// Light mode: "did the player really walk somewhere new?" (no positions, so steps + rhythm + a cheap look at the camera image).
// New area after GO needs ALL of: (1) enough steps since GO, (2) a steady rhythm for a few seconds, (3) the camera sees forward motion.
// Exception (favour the player): a long steady walk passes when the camera cannot judge (dark / plain image), or after a very long one.
// Also decides the "fast stepping" pause (replaces the stairs pause: there is no height sensing here).
// Every number is in WALK_CFG. Time = own clock fed with RAW frame time (still runs while the game is paused).
export const WALK_CFG = {
  needSteps: 6,        // (1) steps since GO
  rhythmSecs: 3,       // (2) steady stepping for this long ...
  rateMin: 1.3, rateMax: 2.6, // ... at this many steps per second
  maxGap: 0.9,         // s: a longer pause between steps ends the steady run
  minGap: 0.25,        // s: closer than this = double detection, ignored
  luckySteps: 12,      // exception: steady steps that pass when the camera cannot judge (poor texture)
  luckyHard: 24,       // exception: steady steps that pass whatever the camera says
  fastRate: 2.6, fastWindow: 2, fastResume: 1, // pause while > fastRate steps/s lasts about fastWindow s; resume after fastResume s calm
  vis: {
    w: 64, h: 48,      // downscaled gray frame
    every: 3,          // analyse every Nth update (frame)
    expandMin: 0.10,   // expansion per second (relative scale change) that counts as "moving forward"
    passSecs: 2.0,     // seconds of forward expansion needed (leaky integrator, wrong frames drain it at half speed)
    texMin: 1,         // mean gradient energy below this = the image has nothing to track (frame skipped)
    poorFrac: 0.5,     // share of skipped frames from which the camera "cannot judge"
    outlier: 1.5,      // |expansion| per second above this is thrown away (jerk, scene cut)
    ema: 0.35,         // smoothing of the expansion estimate
  },
};

const C = WALK_CFG;

// getFrame(): returns something drawImage accepts (video or canvas) or null. bridge = window.SanMaApp or null.
export function createWalk({ world, bridge, getFrame }) {
  const w = {
    clock: 0, active: false,
    source: 'none', // 'android' | 'web' | 'sim'
    stepsSince: 0, runSteps: 0, runDur: 0, runRate: 0, rhythmOk: false,
    visScore: 0, visRate: 0, visOk: false, texFrac: 0, poor: false,
    fast: false, total: 0,
  };
  let lastStep = -9, runStart = -9;
  const recent = []; // step times of the last fastWindow seconds
  let calm = 0;

  function restartRun(t) { runStart = t; w.runSteps = 1; w.runDur = 0; w.runRate = 0; }

  // One step event (Android detector, DeviceMotion footfall or simulator). src decides if it is used at all.
  w.onStep = src => {
    if (src !== w.source) return; // only the chosen source counts (no double counting)
    const t = w.clock;
    if (t - lastStep < C.minGap) return;
    const gap = t - lastStep;
    lastStep = t; w.total++;
    recent.push(t);
    if (w.active) w.stepsSince++;
    if (gap > C.maxGap || runStart < 0) restartRun(t);
    else { w.runSteps++; w.runDur = t - runStart; w.runRate = w.runDur > 0 ? (w.runSteps - 1) / w.runDur : 0; }
  };

  // Called at every GO. Chooses the step source: the Android detector when the app has it, else DeviceMotion footfalls.
  w.begin = () => {
    const androidOk = !!(bridge && typeof bridge.stepsAvailable === 'function' && bridge.stepsAvailable());
    if (w.source !== 'sim') w.source = androidOk ? 'android' : 'web';
    w.active = true; w.stepsSince = 0; runStart = -9; w.runSteps = 0; w.runDur = 0; w.runRate = 0;
    w.visScore = 0; w.visRate = 0; w.visOk = false; w.texFrac = 0; w.poor = false;
    prev = null; nSamples = 0; nPoor = 0; frameNo = 0;
  };
  w.end = () => { w.active = false; };

  // ----- (3) visual forward-motion check: Lucas-Kanade fit of  u = a + s*x, v = b + s*y  (translation + expansion) on 64x48 gray frames.
  // Turning the phone = translation (a, b), bouncing = vertical translation: neither gives s > 0. Walking forward gives s > 0.
  const V = C.vis, N = V.w * V.h;
  let cv = null, cx2 = null, prev = null, cur = null, frameNo = 0, lastSampleT = 0, nSamples = 0, nPoor = 0;
  function ensureCanvas() {
    if (cv) return true;
    try {
      cv = document.createElement('canvas'); cv.width = V.w; cv.height = V.h;
      cx2 = cv.getContext('2d', { willReadFrequently: true });
      cx2.imageSmoothingQuality = 'medium';
      cur = new Float32Array(N);
      return true;
    } catch { return false; }
  }

  function sample(dtS) {
    const src = getFrame();
    if (!src || !ensureCanvas()) return;
    if (src.videoWidth === 0 || src.readyState === 0) return; // video not ready (canvas has no readyState: undefined passes)
    try { cx2.drawImage(src, 0, 0, V.w, V.h); } catch { return; }
    const d = cx2.getImageData(0, 0, V.w, V.h).data;
    if (!cur) cur = new Float32Array(N);
    for (let i = 0, j = 0; i < N; i++, j += 4) cur[i] = (d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) / 256;
    blur3();
    const h = halve();
    if (prev) estimate(dtS, h);
    if (!prev) prev = new Float32Array(h.length);
    prev.set(h);
  }

  // 3x3 box blur in place (before halving): smooth images keep the linear flow model valid for larger motion
  let tmpB = null;
  function blur3() {
    const W = V.w, H = V.h;
    if (!tmpB) tmpB = new Float32Array(N);
    for (let y = 0; y < H; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; tmpB[i] = (cur[i - 1] + cur[i] + cur[i + 1]) / 3; }
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; cur[i] = (tmpB[i - W] + tmpB[i] + tmpB[i + W]) / 3; }
  }

  // Estimate on a 2x2-averaged copy (32x24): the expansion is a ratio, so it does not change with resolution, but the pixel
  // motion halves and the linear flow model stays valid for faster walking / sharper scenes.
  let half = null;
  function halve() {
    const W = V.w, H = V.h, w2 = W >> 1, h2 = H >> 1;
    if (!half) half = new Float32Array(w2 * h2);
    for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) { const i = (y * 2) * W + x * 2; half[y * w2 + x] = (cur[i] + cur[i + 1] + cur[i + W] + cur[i + W + 1]) / 4; }
    return half;
  }

  // One Lucas-Kanade step between frames A and B (same size): fills out = [da, db, ds, energy] (flow u = da + ds*x, v = db + ds*y).
  const sol = [0, 0, 0, 0];
  function lk(A, B, W, H) {
    const cx = W / 2, cy = H / 2;
    let sxx = 0, sxy = 0, sxe = 0, syy = 0, sye = 0, see = 0, sxt = 0, syt = 0, set = 0, energy = 0, n = 0;
    for (let y = 2; y < H - 2; y++) {
      for (let x = 2; x < W - 2; x++) {
        const i = y * W + x;
        const ix = (A[i + 1] - A[i - 1] + B[i + 1] - B[i - 1]) * 0.25, iy = (A[i + W] - A[i - W] + B[i + W] - B[i - W]) * 0.25;
        const it = B[i] - A[i];
        const fe = ix * (x - cx) + iy * (y - cy);
        sxx += ix * ix; sxy += ix * iy; sxe += ix * fe; syy += iy * iy; sye += iy * fe; see += fe * fe;
        sxt += ix * it; syt += iy * it; set += fe * it; energy += ix * ix + iy * iy; n++;
      }
    }
    sol[3] = energy / n;
    // M p = -[sxt syt set], M symmetric 3x3 [sxx sxy sxe; sxy syy sye; sxe sye see]
    const a = sxx, b = sxy, c = sxe, d = syy, e = sye, f = see;
    const det = a * (d * f - e * e) - b * (b * f - e * c) + c * (b * e - d * c);
    if (Math.abs(det) < 1e-6) return false;
    const r0 = -sxt, r1 = -syt, r2 = -set;
    sol[0] = (r0 * (d * f - e * e) - b * (r1 * f - e * r2) + c * (r1 * e - d * r2)) / det;
    sol[1] = (a * (r1 * f - e * r2) - r0 * (b * f - e * c) + c * (b * r2 - r1 * c)) / det;
    sol[2] = (a * (d * r2 - r1 * e) - b * (b * r2 - r1 * c) + r0 * (b * e - d * c)) / det;
    return true;
  }

  // prev warped by the flow found so far (bilinear), so the next LK step only has to find the small remainder
  let warped = null;
  function warp(P, W, H, a, b, s) {
    if (!warped) warped = new Float32Array(P.length);
    const cx = W / 2, cy = H / 2;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let sx = x - (a + s * (x - cx)), sy = y - (b + s * (y - cy));
      sx = sx < 0 ? 0 : sx > W - 1.001 ? W - 1.001 : sx; sy = sy < 0 ? 0 : sy > H - 1.001 ? H - 1.001 : sy;
      const x0 = sx | 0, y0 = sy | 0, fx = sx - x0, fy = sy - y0, i = y0 * W + x0;
      warped[y * W + x] = (P[i] * (1 - fx) + P[i + 1] * fx) * (1 - fy) + (P[i + W] * (1 - fx) + P[i + W + 1] * fx) * fy;
    }
    return warped;
  }

  function estimate(dtS, curH) {
    const W = V.w >> 1, H = V.h >> 1;
    nSamples++;
    let a = 0, b = 0, s = 0, A = prev;
    for (let it = 0; it < 3; it++) {
      const ok = lk(A, curH, W, H);
      if (it === 0 && sol[3] < V.texMin) { nPoor++; w.texFrac = nPoor / nSamples; w.poor = w.texFrac >= V.poorFrac; return; } // nothing to track
      if (!ok) return;
      a += sol[0]; b += sol[1]; s += sol[2];
      if (it < 2) A = warp(prev, W, H, a, b, s);
    }
    w.texFrac = nPoor / nSamples; w.poor = w.texFrac >= V.poorFrac;
    const rate = s / Math.max(dtS, 1e-3); // per second
    if (Math.abs(rate) > V.outlier) return; // a hand jerk / a cut in the picture is not a measurement
    w.visRate += (rate - w.visRate) * V.ema;
    const fwd = w.visRate >= V.expandMin;
    w.visScore = Math.max(0, Math.min(V.passSecs * 3, w.visScore + (fwd ? dtS : -dtS * 0.5)));
    w.visOk = w.visScore >= V.passSecs;
  }

  // Per logic step with the raw dt (preUpdate in world.js).
  w.update = dt => {
    w.clock += dt;
    // steady-run bookkeeping goes stale when steps stop
    const stale = w.clock - lastStep > C.maxGap;
    w.rhythmOk = !stale && w.runDur >= C.rhythmSecs && w.runRate >= C.rateMin && w.runRate <= C.rateMax;
    if (stale && w.runSteps) { w.runSteps = 0; w.runDur = 0; w.runRate = 0; runStart = -9; }
    // fast stepping pause
    while (recent.length && recent[0] < w.clock - C.fastWindow) recent.shift();
    if (recent.length > C.fastRate * C.fastWindow) { w.fast = true; calm = 0; }
    else if (w.fast) { calm += dt; if (calm >= C.fastResume) w.fast = false; }
    if (w.active && ++frameNo % V.every === 0) { const dtS = w.clock - lastSampleT; lastSampleT = w.clock; if (dtS > 0 && dtS < 0.5) sample(dtS); else if (!prev) sample(0.1); }
  };

  w.passed = () => {
    if (!w.active || w.stepsSince < C.needSteps || !w.rhythmOk) return false;
    if (w.visOk) return true;
    if (w.poor && w.runSteps >= C.luckySteps) return true;
    return w.runSteps >= C.luckyHard;
  };

  w.reset = () => { w.fast = false; recent.length = 0; calm = 0; };
  return w;
}
