// Desktop simulator: a small craft-style room, mouse/touch look, WASD + arrows to walk.
// Same game code runs on top of it; the whole room floor counts as "seen floor".
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { M, mesh, canvasTex } from './characters.js';
import { RAYS } from './xr.js';

// Big enough for 5 areas that are >= 2 m outside each other's cleared zone (see area.js).
const ROOM = { x0: -8, x1: 8, z0: -13, z1: 5, h: 2.6 };
const EYE = 1.3; // default phone height above the real floor
const WALK = 1.6; // m/s
const MARGIN = 0.35;

function plankTex() {
  return canvasTex(512, 512, g => {
    g.fillStyle = '#b57c4c'; g.fillRect(0, 0, 512, 512);
    const w = 64;
    for (let i = 0; i < 8; i++) {
      const v = 100 + ((i * 37) % 30);
      g.fillStyle = `rgb(${v + 30},${v - 25},${v - 75})`; g.fillRect(i * w, 0, w, 512);
      g.fillStyle = 'rgba(60,30,10,0.55)'; g.fillRect(i * w, 0, 3, 512);
      const y = (i * 173) % 400 + 40; g.fillRect(i * w, y, w, 2); // plank end joint
      g.fillStyle = 'rgba(255,230,190,0.08)';
      for (let k = 0; k < 14; k++) g.fillRect(i * w + 6 + ((k * 23 + i * 7) % 50), (k * 71 + i * 40) % 512, 2, 40);
    }
  }, [1, 1]);
}

function wallTex() {
  return canvasTex(256, 256, g => {
    g.fillStyle = '#ead9bf'; g.fillRect(0, 0, 256, 256);
    g.fillStyle = 'rgba(160,120,80,0.10)';
    for (let i = 0; i < 40; i++) g.fillRect((i * 97) % 256, (i * 53) % 256, 40 + (i % 3) * 20, 3);
  }, [1, 1]);
}

function scaleUV(geo, k) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * k, uv.getY(i) * k);
  return geo;
}

function addRoom(scene) {
  const g = new THREE.Group();
  g.name = 'sim-room';
  const W = ROOM.x1 - ROOM.x0, D = ROOM.z1 - ROOM.z0, H = ROOM.h, cx = (ROOM.x0 + ROOM.x1) / 2, cz = (ROOM.z0 + ROOM.z1) / 2;

  const floor = mesh(scaleUV(new THREE.PlaneGeometry(W, D), Math.round(W / 2.3)), M(0x927050, { map: plankTex(), roughness: 0.7 }), [cx, 0, cz], [1, 1, 1], [-Math.PI / 2, 0, 0]);
  g.add(floor);
  const wallM = M(0xffffff, { map: wallTex() });
  const wall = (w, p, ry) => g.add(mesh(scaleUV(new THREE.PlaneGeometry(w, H), Math.max(1, Math.round(w / 3.5))), wallM, p, [1, 1, 1], [0, ry, 0]));
  wall(W, [cx, H / 2, ROOM.z0], 0);
  wall(W, [cx, H / 2, ROOM.z1], Math.PI);
  wall(D, [ROOM.x0, H / 2, cz], Math.PI / 2);
  wall(D, [ROOM.x1, H / 2, cz], -Math.PI / 2);
  g.add(mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshBasicMaterial({ color: 0xcbbfae, toneMapped: false }), [cx, H, cz], [1, 1, 1], [Math.PI / 2, 0, 0]));

  // baseboards
  const base = M(0xf6f0e4, { roughness: 0.6 });
  g.add(mesh(new THREE.BoxGeometry(W, 0.12, 0.03), base, [cx, 0.06, ROOM.z0 + 0.015]));
  g.add(mesh(new THREE.BoxGeometry(0.03, 0.12, D), base, [ROOM.x0 + 0.015, 0.06, cz]));
  g.add(mesh(new THREE.BoxGeometry(0.03, 0.12, D), base, [ROOM.x1 - 0.015, 0.06, cz]));

  // door frame on the back wall (dark opening so it reads as a doorway)
  const frame = M(0xfffaf0, { roughness: 0.5 });
  const dx = -1.7, dw = 0.95, dh = 2.05, z = ROOM.z0;
  g.add(mesh(new THREE.PlaneGeometry(dw, dh), M(0x2a2030, { roughness: 0.9 }), [dx, dh / 2, z + 0.005]));
  g.add(mesh(new THREE.BoxGeometry(0.08, dh + 0.08, 0.1), frame, [dx - dw / 2 - 0.04, dh / 2, z + 0.05]));
  g.add(mesh(new THREE.BoxGeometry(0.08, dh + 0.08, 0.1), frame, [dx + dw / 2 + 0.04, dh / 2, z + 0.05]));
  g.add(mesh(new THREE.BoxGeometry(dw + 0.16, 0.08, 0.1), frame, [dx, dh + 0.04, z + 0.05]));

  // window on the right wall: glowing sky + cross bars
  const win = mesh(new THREE.PlaneGeometry(1.4, 1.1), new THREE.MeshBasicMaterial({ color: 0xcfe6ff, toneMapped: false }), [ROOM.x1 - 0.01, 1.5, -1.2], [1, 1, 1], [0, -Math.PI / 2, 0]);
  g.add(win);
  g.add(mesh(new THREE.BoxGeometry(0.05, 1.18, 0.05), frame, [ROOM.x1 - 0.03, 1.5, -1.2]));
  g.add(mesh(new THREE.BoxGeometry(0.05, 0.05, 1.48), frame, [ROOM.x1 - 0.03, 1.5, -1.2]));

  // sofa against the left wall
  const fab = M(0x4fa3a5, { roughness: 0.9 }), cush = M(0x66bcbd, { roughness: 0.9 });
  const sx = ROOM.x0 + 0.55, sz = 0.2;
  g.add(mesh(new RoundedBoxGeometry(0.9, 0.42, 2.0, 4, 0.08), fab, [sx, 0.21, sz]));
  g.add(mesh(new RoundedBoxGeometry(0.22, 0.85, 2.0, 4, 0.09), fab, [sx - 0.34, 0.5, sz]));
  for (const s of [-1, 1]) g.add(mesh(new RoundedBoxGeometry(0.9, 0.62, 0.22, 4, 0.09), fab, [sx, 0.31, sz + s * 1.0]));
  for (const s of [-0.45, 0.45]) g.add(mesh(new RoundedBoxGeometry(0.62, 0.14, 0.78, 4, 0.05), cush, [sx + 0.06, 0.49, sz + s]));

  // rug + small table
  g.add(mesh(new THREE.CircleGeometry(1.3, 40), M(0xb4503f, { roughness: 0.95 }), [0.2, 0.006, -1.2], [1, 1, 1], [-Math.PI / 2, 0, 0]));
  g.add(mesh(new RoundedBoxGeometry(0.7, 0.4, 0.7, 4, 0.04), M(0xd9b27c), [2.3, 0.2, 1.2]));

  scene.add(g);
  return g;
}

export function createSim(world) {
  const { camera, renderer, floor } = world;
  const room = addRoom(world.scene);
  const q = new URLSearchParams(location.search);
  // Phone mimic (see game/README.md): headh = phone height above the real floor; floorofs = how far BELOW the starting phone
  // the AR origin sits (Chrome's local-floor on phones is a guess, so the real floor is NOT at y = 0): real floor y = floorofs - headh.
  const HEAD = parseFloat(q.get('headh') || '') || EYE;
  const FOFS = parseFloat(q.get('floorofs') || '');
  const hasOfs = !Number.isNaN(FOFS);
  const floorY = hasOfs ? FOFS - HEAD : 0; // real floor height in world coordinates
  const headY = hasOfs ? FOFS : HEAD; // phone height in world coordinates
  room.position.y = floorY;
  if (q.get('noroom') === '1') room.visible = false; // perf runs: count only game objects
  room.updateMatrixWorld(true);
  // simfloor=rect (default): the whole room floor counts as seen. rays: floor is collected ONLY from camera rays like xr.js.
  // none: no floor information at all (hit-test never finds anything).
  const simfloor = q.get('simfloor') || 'rect';
  if (simfloor === 'rect') { floor.setLevel(floorY); floor.addRect(ROOM.x0, ROOM.z0, ROOM.x1, ROOM.z1, floorY); }
  renderer.setClearColor(0x15101a, 1);

  // Test aids for the pause guard: ?lift=T raises the head 0.8 m between T and T+6 s (stairs pause),
  // ?trackloss=T fakes lost tracking from T to T+3 s. T counts real simulator seconds (not paused game time).
  const liftAt = parseFloat(q.get('lift') || ''), lossAt = parseFloat(q.get('trackloss') || '');
  let clock = 0;
  const liftOffset = () => { const u = clock - liftAt; return !(u >= 0) ? 0 : u < 2 ? 0.8 * u / 2 : u < 4 ? 0.8 : u < 6 ? 0.8 * (1 - (u - 4) / 2) : 0; };
  if (!Number.isNaN(lossAt)) world.trackingProbe = () => { world.tracking.ok = !(clock >= lossAt && clock < lossAt + 3); };

  const st = { yaw: 0, pitch: -0.3, x: 0, z: 2.0 };
  const keys = Object.create(null);
  camera.position.set(st.x, headY, st.z);

  const el = renderer.domElement;
  el.style.touchAction = 'none';
  let drag = null;
  el.addEventListener('pointerdown', e => { drag = { id: e.pointerId, x: e.clientX, y: e.clientY }; el.setPointerCapture(e.pointerId); });
  el.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    st.yaw -= (e.clientX - drag.x) * 0.005;
    st.pitch = Math.max(-1.3, Math.min(1.3, st.pitch - (e.clientY - drag.y) * 0.005));
    drag.x = e.clientX; drag.y = e.clientY;
  });
  const up = e => { if (drag && e.pointerId === drag.id) drag = null; };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  window.addEventListener('keydown', e => { keys[e.code] = true; });
  window.addEventListener('keyup', e => { keys[e.code] = false; });
  window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

  world.preUpdate = dt => {
    clock += dt;
    const f = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
    const r = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
    if (f || r) {
      const sy = Math.sin(st.yaw), cy = Math.cos(st.yaw), len = Math.hypot(f, r), v = WALK * dt / len;
      st.x += (-sy * f + cy * r) * v;
      st.z += (-cy * f - sy * r) * v;
      st.x = Math.max(ROOM.x0 + MARGIN, Math.min(ROOM.x1 - MARGIN, st.x));
      st.z = Math.max(ROOM.z0 + MARGIN, Math.min(ROOM.z1 - MARGIN, st.z));
    }
    camera.position.set(st.x, headY + (Number.isNaN(liftAt) ? 0 : liftOffset()), st.z);
    camera.rotation.set(st.pitch, st.yaw, 0);
  };

  // Ray floor collection: the same RAYS as xr.js, one cast per ray per logic step, horizontal surfaces only.
  if (simfloor === 'rays') {
    const rc = new THREE.Raycaster(), org = new THREE.Vector3(), dir = new THREE.Vector3(), nrm = new THREE.Vector3();
    rc.far = 6;
    world.onFrame(() => {
      const v = world.getViewer();
      for (let i = 0; i < RAYS.length; i++) {
        const yaw = RAYS[i][0], pitch = RAYS[i][1], c = Math.cos(pitch);
        dir.set(Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c).applyQuaternion(v.quaternion);
        org.copy(v.position);
        rc.set(org, dir);
        const hit = rc.intersectObject(room, true)[0];
        if (!hit || !hit.face) continue;
        nrm.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);
        floor.feedHit(hit.point.x, hit.point.y, hit.point.z, nrm.y, v.position.y);
      }
    });
  }

  return { room, state: st, bounds: ROOM, eyeHeight: HEAD, floorY, headY };
}
