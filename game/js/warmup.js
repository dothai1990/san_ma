// Shader warm-up, run once on the start screen: build every character once (with the same transparent fade materials ghosts / bosses use),
// the gun and a beam, and compile their shaders, so the first spawn in play does not stall.
// The warm-up materials are kept on purpose: three deletes a shader program when the last material using it is disposed
// (ghost.js disposes its materials), and the kept ones keep each program alive for the whole session.
import * as THREE from 'three';
import { CHARS, makeActor, addDefeatProps, makeGun, makeBeam } from './characters.js';
import { makeFader } from './materialize.js';

const KEEP = []; // never freed: see above
const nextTick = () => new Promise(r => setTimeout(r, 0));

function keepMaterials(root) {
  root.traverse(o => {
    const m = o.material;
    if (m) for (const x of (Array.isArray(m) ? m : [m])) KEEP.push(x);
  });
}

export async function warmUp(world) {
  const { renderer, scene, camera } = world;
  const t0 = performance.now();
  const root = new THREE.Group(); // not added to the scene: compile only needs its materials (lights come from `scene`)
  let n = 0;
  for (const def of CHARS) {
    try {
      const a = makeActor(root, def.build, [0, 0, 0]);
      a.scene = a.holder; // addDefeatProps parents its parts here (same as ghost.js)
      addDefeatProps(a, a.c);
      makeFader(a.holder, a.sh); // same set-up as ghost.js / boss.js: transparent materials (a different shader program from opaque ones)
      n++;
    } catch (e) { console.warn('[warmup] skipped', def.id, e); }
    await nextTick(); // keep the start screen responsive
  }
  try {
    const mp = new THREE.SpriteMaterial({ transparent: true, depthWrite: false }); // mist wisp
    const mg = new THREE.SpriteMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }); // soft glow
    KEEP.push(mp, mg);
    root.add(new THREE.Sprite(mp), new THREE.Sprite(mg));
    root.add(makeGun().g);
    root.add(makeBeam(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1)).g);
  } catch (e) { console.warn('[warmup] gun / beam skipped', e); }
  keepMaterials(root);
  try {
    if (renderer.compileAsync) await renderer.compileAsync(root, camera, scene); else renderer.compile(root, camera, scene);
  } catch (e) { console.warn('[warmup] compile failed', e); }
  console.log(`[warmup] ${n} characters compiled in ${(performance.now() - t0).toFixed(0)} ms`);
}
