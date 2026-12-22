// Small three.js helpers shared by ghost / boss / gun / warm-up.
//  - disposeTree: free geometries, materials and textures of a removed object, EXCEPT the shared ones exported by characters.js
//  - clipTree: give every mesh of a ghost its own clipping plane (the part below the floor is hidden while it rises)
import * as THREE from 'three';
import * as CH from './characters.js';

// Shared resources must survive one ghost: every Texture / Material / BufferGeometry exported by characters.js, the craft textures and the iris cache.
function sharedSet() {
  const s = new Set();
  const add = v => { if (v && (v.isTexture || v.isMaterial || v.isBufferGeometry)) s.add(v); };
  for (const k in CH) add(CH[k]);
  if (CH.craftCache) for (const k in CH.craftCache) add(CH.craftCache[k]);
  if (CH.irisCache) for (const k in CH.irisCache) add(CH.irisCache[k]);
  return s;
}

export function disposeTree(root, extraShared = null) {
  const shared = sharedSet();
  if (extraShared) for (const x of extraShared) shared.add(x);
  const seen = new Set();
  root.traverse(o => {
    if (o.geometry && !shared.has(o.geometry) && !seen.has(o.geometry)) { seen.add(o.geometry); o.geometry.dispose(); }
    const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of mats) {
      if (shared.has(m) || seen.has(m)) continue;
      seen.add(m);
      for (const k in m) { // every texture slot (map, bumpMap, ...)
        const t = m[k];
        if (t && t.isTexture && !shared.has(t) && !seen.has(t)) { seen.add(t); t.dispose(); }
      }
      m.dispose();
    }
  });
}

// Constant that puts the plane far below everything: nothing is clipped.
export const CLIP_OFF = 1000;

// Assign `plane` to every Mesh material under root (skipping `skip`, e.g. the shadow). Needs renderer.localClippingEnabled.
// Always assigned (never toggled): toggling would force a shader recompile each time.
export function clipTree(root, plane, skip = null) {
  root.traverse(o => {
    if (!o.isMesh || o === skip) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) m.clippingPlanes = [plane];
  });
}

export function makeClipPlane() { return new THREE.Plane(new THREE.Vector3(0, 1, 0), CLIP_OFF); }
