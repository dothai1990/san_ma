// "Ghostly" appearance (chot 2026-12-22): NO portal, NO floor rift. A faint swirl of mist forms at the spot, then the ghost fades in from
// transparent to solid with a gentle wobble. Two small helpers used by ghost.js and boss.js:
//   makeFader(root, skip)  - turns every material under root transparent ONCE (no shader recompile later) and ramps their opacity
//   createMist(scene, o)   - a few soft sprites that spiral up and in, plus one glow sprite; dispose() frees them
import * as THREE from 'three';

// ---- fade --------------------------------------------------------------------------------------------------------------
// transparent is switched on at build time and stays on (flipping it later would recompile the shader mid-game). While k < 1 the
// parts do not write depth (they blend over each other); at k = 1 every opacity / depthWrite goes back to what the builder set.
export function makeFader(root, skip = null) {
  const list = [], seen = new Set();
  root.traverse(o => {
    if (!o.isMesh || o === skip) return;
    for (const m of (Array.isArray(o.material) ? o.material : [o.material])) {
      if (seen.has(m)) continue;
      seen.add(m);
      list.push({ m, op: m.opacity, dw: m.depthWrite });
      m.transparent = true;
    }
  });
  let solid = false;
  return {
    count: list.length,
    set(k) {
      if (k >= 0.999) {
        if (solid) return;
        solid = true;
        for (let i = 0; i < list.length; i++) { const e = list[i]; e.m.opacity = e.op; e.m.depthWrite = e.dw; }
        return;
      }
      solid = false;
      const kk = k < 0 ? 0 : k;
      for (let i = 0; i < list.length; i++) { const e = list[i]; e.m.opacity = e.op * kk; e.m.depthWrite = false; }
    },
  };
}

// ---- mist --------------------------------------------------------------------------------------------------------------
let puffTex = null; // one soft cloud texture for every wisp (never disposed: shared)
function cloudTexture() {
  if (puffTex) return puffTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  let s = 7;
  const r = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  for (let i = 0; i < 9; i++) { // overlapping soft blobs = a cloud, not a perfect disc
    const x = 64 + (r() - 0.5) * 44, y = 64 + (r() - 0.5) * 44, rad = 22 + r() * 24;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  }
  puffTex = new THREE.CanvasTexture(c);
  puffTex.colorSpace = THREE.SRGBColorSpace;
  return puffTex;
}

// o = { x, y, z (centre of the body), size (m, about the body height), count, color, glow (colour of the soft light), onFloor, dark }
// update(age, build, fade): age = seconds since the mist started, build = seconds the mist grows, fade = seconds after build until gone.
export function createMist(scene, o) {
  const { x, y, z, size = 0.7, count = 7, color = 0xdfe6f3, glow = 0xcfe8ff, onFloor = false, dark = false } = o;
  const tex = cloudTexture();
  const wisps = [];
  for (let i = 0; i < count; i++) {
    const m = new THREE.SpriteMaterial({ map: tex, color, transparent: true, depthWrite: false, opacity: 0, rotation: Math.random() * 6.28 });
    const sp = new THREE.Sprite(m);
    sp.visible = false;
    scene.add(sp);
    wisps.push({
      sp, m, a0: (i / count) * Math.PI * 2 + Math.random() * 0.6, r0: size * (0.35 + Math.random() * 0.3),
      h0: (onFloor ? 0.05 : -0.35) * size + Math.random() * size * (onFloor ? 0.5 : 0.7), spin: (Math.random() < 0.5 ? -1 : 1) * (0.8 + Math.random() * 0.8),
      s0: size * (0.55 + Math.random() * 0.45), ph: Math.random() * 6.28, rot: (Math.random() - 0.5) * 0.8,
    });
  }
  const gm = new THREE.SpriteMaterial({ map: tex, color: glow, transparent: true, depthWrite: false, opacity: 0, blending: THREE.AdditiveBlending });
  const gl = new THREE.Sprite(gm);
  gl.position.set(x, y, z); gl.scale.setScalar(size * 1.8); gl.visible = false;
  scene.add(gl);
  const peak = dark ? 0.62 : 0.5;
  let alive = true;

  return {
    get alive() { return alive; },
    update(age, build, fade) {
      if (!alive) return;
      const u = Math.min(1, age / build); // 0 -> 1 while the mist gathers
      const v = age <= build ? 0 : Math.min(1, (age - build) / fade); // 0 -> 1 while it thins out
      for (let i = 0; i < wisps.length; i++) {
        const w = wisps[i];
        const env = Math.min(1, age / 0.5) * (1 - v) * (0.75 + 0.25 * Math.sin(age * 7 + w.ph)); // soft shimmer
        // spiral: starts wide and low, turns around the body, drifts inward and up as the ghost becomes solid
        const ang = w.a0 + w.spin * age * 1.6, rad = w.r0 * (1.15 - 0.35 * u) * (1 + 0.4 * v);
        w.sp.position.set(x + Math.cos(ang) * rad, y + w.h0 + (onFloor ? 0.25 : 0.4) * size * (u * 0.5 + v), z + Math.sin(ang) * rad);
        w.sp.scale.setScalar(w.s0 * (0.7 + 0.5 * u + 0.5 * v));
        w.m.opacity = peak * env;
        w.m.rotation += w.rot * 0.016;
        w.sp.visible = env > 0.01;
      }
      // soft light: swells while the ghost fades in, then dies away
      const gk = Math.sin(Math.min(1, age / (build + fade * 0.6)) * Math.PI);
      gm.opacity = (dark ? 0.22 : 0.4) * gk * (0.85 + 0.15 * Math.sin(age * 13));
      gl.visible = gm.opacity > 0.01;
      if (v >= 1) this.dispose();
    },
    dispose() {
      if (!alive) return;
      alive = false;
      for (const w of wisps) { scene.remove(w.sp); w.m.dispose(); }
      scene.remove(gl); gm.dispose();
    },
  };
}
