// Test aids for measuring (headless Edge, see game/README.md). Loaded only when a URL param asks for it.
//   ?perfghosts=nam,sua,oc  : stop the spawner and put exactly these ghosts 4 m in front (combine with &freeze=T&ff=N to hold the scene)
//   ?perfsweep=1            : build every character alone, render once, log draw calls / triangles / meshes per character
// Fps from a software renderer (swiftshader) is only good for before/after comparisons; calls / tris / programs are exact.
import * as THREE from 'three';
import { CHARS, makeActor, applyVar, addDefeatProps } from './characters.js';
import { createGhost } from './ghost.js';
import { disposeTree } from './gfx.js';

export function perfGhosts(world, game, ids) {
  game.spawner.stop();
  const v = world.getViewer().position;
  ids.forEach((id, i) => {
    const def = CHARS.find(c => c.id === id);
    if (!def) { console.warn('[perf] unknown ghost', id); return; }
    const x = v.x + (i - (ids.length - 1) / 2) * 1.0, z = v.z - 4;
    const g = createGhost(game.ghostCtx, def, { x, y: world.floor.level || 0, z }, { air: false, age0: parseFloat(new URLSearchParams(location.search).get('perfage') || '6') });
    game.ghosts.push(g);
  });
  console.log('[perf] scene ghosts', ids.join(','));
}

export function perfSweep(world) {
  const { renderer, scene, camera } = world;
  const out = [];
  for (const def of CHARS) {
    const holder = new THREE.Group();
    scene.add(holder);
    const a = makeActor(holder, def.build, [0, 0, -4]);
    a.scene = a.holder;
    if (def.vars && def.vars.length) applyVar(a.c, def.vars[0]);
    addDefeatProps(a, a.c);
    let meshes = 0, tris = 0;
    holder.traverse(o => { if (o.isMesh && o.visible) { meshes++; const g = o.geometry; tris += (g.index ? g.index.count : g.attributes.position.count) / 3; } });
    renderer.render(scene, camera);
    const r = renderer.info.render;
    out.push(`${def.id}(${def.kind[0]}) calls=${r.calls} tris=${r.triangles} meshes=${meshes}`);
    scene.remove(holder);
    disposeTree(holder);
  }
  console.log('[sweep] quality=' + world.quality + '\n' + out.join('\n'));
}
