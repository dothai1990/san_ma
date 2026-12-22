// Boss projectiles (step 5): 11 kinds that fly from the boss to the player, are shootable (gun target source) and hurt the player on arrival.
// Speeds are the locked pair: fast ~2.2 m/s, slow ~0.9 m/s. Models use M() from characters.js so they match the craft look.
import * as THREE from 'three';
import { M, GOLD, S, mesh, canvasTex, popTex, DS } from './characters.js';

export const SPEED = { fast: 2.2, slow: 0.9 };
const HIT_PLAYER = 0.45; // metres from the phone = it hits
const LIFE = 14; // s, safety expiry
const UP = new THREE.Vector3(0, 1, 0);
const tri = x => (2 / Math.PI) * Math.asin(Math.sin(x)); // triangle wave -1..1 (zig-zag)

const cache = {};
const memo = (k, f) => cache[k] || (cache[k] = f());

// ---- textures (sprites)
const numTex = n => memo('num' + n, () => canvasTex(128, 128, g => {
  g.fillStyle = '#fff3d6'; g.beginPath(); g.arc(64, 64, 58, 0, 7); g.fill();
  g.lineWidth = 9; g.strokeStyle = '#d8434f'; g.stroke();
  g.fillStyle = '#7a1424';
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; g.fillRect(64 + Math.sin(a) * 47 - 2, 64 - Math.cos(a) * 47 - 2, 4, 4); }
  g.font = 'bold ' + (n > 9 ? 52 : 66) + 'px system-ui,Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#c0392b'; g.fillText(String(n), 64, 68);
}));
const LETTER_INK = ['#2f6fe0', '#d8434f', '#2fa36b', '#8b5cf6'];
const letterTex = (ch, i) => memo('let' + ch + i, () => canvasTex(128, 128, g => {
  g.font = 'bold 100px "Segoe Script","Bradley Hand","Chalkboard SE","Comic Sans MS",cursive';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineJoin = 'round'; g.lineWidth = 16; g.strokeStyle = '#fffaf0'; g.strokeText(ch, 64, 66);
  g.fillStyle = LETTER_INK[i % LETTER_INK.length]; g.fillText(ch, 64, 66);
  g.strokeStyle = 'rgba(60,60,80,.5)'; g.lineWidth = 3; g.beginPath(); g.moveTo(16, 112); g.quadraticCurveTo(64, 104, 112, 113); g.stroke();
}));
const windTex = () => memo('wind', () => canvasTex(128, 128, g => {
  g.lineCap = 'round';
  for (const [w, c, o] of [[16, '#7aa8ee', 0], [9, '#eef7ff', 0]]) {
    g.lineWidth = w; g.strokeStyle = c;
    for (let k = 0; k < 3; k++) {
      g.beginPath();
      for (let t = 0; t < 2.6 * Math.PI; t += 0.15) { const r = 8 + t * 8.2, a = t + k * Math.PI * 2 / 3 + o; g.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r); }
      g.stroke();
    }
  }
}));

// ---- model builders (each returns a fresh Object3D; geometry/material are shared through memo)
function buildFeather() {
  const mats = memo('fe_m', () => ({ vane: M(0xffffff, { roughness: 0.5, side: DS }), quill: M(0xf3ead8) }));
  const g = new THREE.Group();
  g.add(mesh(memo('fe_q', () => new THREE.CylinderGeometry(0.009, 0.013, 0.5, 6)), mats.quill));
  g.add(mesh(memo('fe_v', () => S(0.5, 16, 10)), mats.vane, [0, 0.04, 0], [0.13, 0.44, 0.03]));
  g.add(mesh(memo('fe_v', () => S(0.5, 16, 10)), memo('fe_ol', () => new THREE.MeshBasicMaterial({ color: 0x6a5a8a, side: THREE.BackSide })), [0, 0.04, 0], [0.155, 0.48, 0.05])); // outline: white on a white wall
  return g;
}
function buildCotton() {
  const m = memo('co_m', () => M(0xffffff, { roughness: 0.8, sheen: 1, sheenColor: new THREE.Color(0xdde8ff) }));
  const g = new THREE.Group(), geo = memo('co_g', () => S(1, 16, 12));
  g.add(mesh(geo, m, [0, 0, 0], [0.17, 0.17, 0.17]));
  for (let i = 0; i < 7; i++) {
    const a = i * 2.4, y = Math.sin(i * 1.7) * 0.11;
    g.add(mesh(geo, m, [Math.cos(a) * 0.13, y, Math.sin(a) * 0.13], [0.1, 0.1, 0.1]));
  }
  g.add(mesh(geo, memo('co_ol', () => new THREE.MeshBasicMaterial({ color: 0x6a5a8a, side: THREE.BackSide, transparent: true, opacity: 0.4, depthWrite: false })), [0, 0, 0], [0.27, 0.27, 0.27])); // soft outline
  return g;
}
function buildNumber(spec) {
  const n = spec.n || 1 + Math.floor(Math.random() * 12);
  const sp = new THREE.Sprite(memo('num_m' + n, () => new THREE.SpriteMaterial({ map: numTex(n), transparent: true })));
  sp.scale.set(0.44, 0.44, 1);
  return sp;
}
function buildBell() {
  const gold = memo('be_gold', () => GOLD());
  const dark = memo('be_dark', () => M(0x8a5a1a, { metalness: 0.6, roughness: 0.4 }));
  const g = new THREE.Group();
  g.add(mesh(memo('be_dome', () => new THREE.SphereGeometry(0.15, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55)), memo('be_gs', () => { const m = GOLD(); m.side = DS; return m; }), [0, 0.02, 0]));
  g.add(mesh(memo('be_lip', () => new THREE.TorusGeometry(0.15, 0.022, 8, 24)), gold, [0, -0.1, 0], [1, 1, 1], [Math.PI / 2, 0, 0]));
  g.add(mesh(memo('be_cl', () => S(0.035, 10, 8)), dark, [0, -0.12, 0]));
  g.add(mesh(memo('be_top', () => new THREE.TorusGeometry(0.035, 0.012, 6, 12)), gold, [0, 0.18, 0]));
  return g;
}
class Helix extends THREE.Curve {
  getPoint(t, out = new THREE.Vector3()) { const a = t * Math.PI * 4.4, r = 0.075 * (1 - 0.4 * t); return out.set(Math.cos(a) * r, t * 0.36 - 0.18, Math.sin(a) * r); }
}
function buildCurl() {
  const m = memo('cu_m', () => M(0xf3d49a, { roughness: 0.55, side: DS }));
  const g = new THREE.Group();
  g.add(mesh(memo('cu_g', () => new THREE.TubeGeometry(new Helix(), 40, 0.024, 6)), m));
  g.add(mesh(memo('cu_e', () => S(0.026, 8, 6)), memo('cu_p', () => M(0xff8fb1)), [0.075, -0.18, 0]));
  return g;
}
function buildChop() {
  const wood = memo('ch_w', () => M(0xc8915a, { roughness: 0.5 })), red = memo('ch_r', () => M(0xd8201f, { roughness: 0.3 }));
  const g = new THREE.Group(), geo = memo('ch_g', () => new THREE.CylinderGeometry(0.016, 0.034, 0.9, 8)), tip = memo('ch_t', () => new THREE.CylinderGeometry(0.0175, 0.0225, 0.2, 8));
  for (const [x, rz] of [[-0.05, 0.03], [0.05, -0.03]]) {
    const s = new THREE.Group(); s.position.x = x; s.rotation.z = rz;
    s.add(mesh(geo, wood)); s.add(mesh(tip, red, [0, 0.35, 0]));
    g.add(s);
  }
  return g;
}
const NOTE_COLORS = [0xff8fc0, 0x3fa9f5, 0xffd84d, 0x5fd17a, 0xb07cff];
function buildNote(spec) {
  const col = NOTE_COLORS[(spec.colorIdx || 0) % NOTE_COLORS.length];
  const m = memo('no_m' + col, () => M(col, { roughness: 0.35 }));
  const ex = { depth: 0.05, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 2 };
  const head = memo('no_h', () => { const sh = new THREE.Shape(); sh.absellipse(0, 0, 0.1, 0.07, 0, Math.PI * 2, false, 0); const g = new THREE.ExtrudeGeometry(sh, ex); g.center(); return g; });
  const flag = memo('no_f', () => {
    const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.bezierCurveTo(0.04, -0.06, 0.13, -0.08, 0.11, -0.2); sh.lineTo(0.085, -0.19);
    sh.bezierCurveTo(0.09, -0.12, 0.04, -0.1, 0, -0.1); sh.closePath();
    return new THREE.ExtrudeGeometry(sh, { depth: 0.035, bevelEnabled: false });
  });
  const inner = new THREE.Group();
  inner.add(mesh(head, m, [0, 0, 0], [1, 1, 1], [0, 0, 0.35]));
  inner.add(mesh(memo('no_s', () => new THREE.BoxGeometry(0.03, 0.34, 0.05)), m, [0.088, 0.17, 0]));
  inner.add(mesh(flag, m, [0.088, 0.335, -0.018]));
  inner.position.set(-0.08, -0.16, 0);
  const g = new THREE.Group(); g.add(inner);
  return g;
}
function buildBigNote() {
  const m = memo('bn_m', () => M(0xffb020, { emissive: 0xff7a00, emissiveIntensity: 0.55, roughness: 0.35 }));
  const g = new THREE.Group(), inner = new THREE.Group();
  const head = memo('bn_h', () => { const sh = new THREE.Shape(); sh.absellipse(0, 0, 0.22, 0.15, 0, Math.PI * 2, false, 0); const e = new THREE.ExtrudeGeometry(sh, { depth: 0.1, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.025, bevelSegments: 2 }); e.center(); return e; });
  inner.add(mesh(head, m, [0, 0, 0], [1, 1, 1], [0, 0, 0.35]));
  // zig-zag broken line: stem going up, then the flag
  const pts = [[0.2, 0.06], [0.34, 0.3], [0.14, 0.52], [0.34, 0.76], [0.16, 0.98], [0.5, 0.9], [0.32, 0.74], [0.56, 0.6]];
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1], L = Math.hypot(bx - ax, by - ay);
    const s = mesh(memo('bn_seg' + i, () => new THREE.BoxGeometry(0.09, L + 0.05, 0.09)), m, [(ax + bx) / 2, (ay + by) / 2, 0], [1, 1, 1], [0, 0, -Math.atan2(bx - ax, by - ay)]);
    inner.add(s);
  }
  inner.position.set(-0.28, -0.5, 0);
  g.add(inner);
  return g;
}
function buildCFeather(spec) {
  const pal = [0xc98a4b, 0xf0e6d2, 0xa8642e, 0xe0b070], col = pal[(spec.colorIdx || 0) % pal.length];
  const vane = memo('cf_m' + col, () => M(col, { roughness: 0.6, side: DS })), quill = memo('cf_q', () => M(0xf3ead8));
  const g = new THREE.Group();
  g.add(mesh(memo('fe_q', () => new THREE.CylinderGeometry(0.009, 0.013, 0.5, 6)), quill));
  g.add(mesh(memo('fe_v', () => S(0.5, 16, 10)), vane, [0, 0.05, 0], [0.12, 0.46, 0.03]));
  g.add(mesh(memo('cf_band', () => S(0.5, 12, 8)), memo('cf_bm', () => M(0x3b2410, { roughness: 0.6 })), [0, 0.06, 0.012], [0.07, 0.07, 0.03]));
  return g;
}
function buildWind() {
  const sp = new THREE.Sprite(memo('wind_m', () => new THREE.SpriteMaterial({ map: windTex(), transparent: true, depthWrite: false })));
  sp.scale.set(0.62, 0.62, 1);
  return sp;
}
function buildLetter(spec) {
  const chars = 'ABCĐEGHKLMNOPRSTUVXY123';
  const ch = spec.ch || chars[Math.floor(Math.random() * chars.length)];
  const sp = new THREE.Sprite(memo('let_m' + ch + (spec.colorIdx || 0), () => new THREE.SpriteMaterial({ map: letterTex(ch, spec.colorIdx || 0), transparent: true })));
  sp.scale.set(0.42, 0.42, 1);
  return sp;
}

// mode: orient = long axis along the flight; tumble = free spin; face = turns toward the player; sprite = billboard (no rotation)
export const KINDS = {
  feather: { name: 'lông ngỗng', speed: 1.8, hits: 1, r: 0.24, mode: 'orient', spin: 5, wob: null, build: buildFeather, pop: 0xffffff, size: 1.5 },
  cotton: { name: 'cục bông', speed: SPEED.slow, hits: 2, r: 0.27, mode: 'tumble', spin: 1.2, wob: { a: 0.12, w: 2.5 }, build: buildCotton, pop: 0xe8f0ff, size: 1 },
  number: { name: 'con số', speed: SPEED.slow, hits: 1, r: 0.26, mode: 'sprite', wob: { a: 0.1, w: 2 }, build: buildNumber, pop: 0xffd0a0, size: 1 },
  bell: { name: 'chuông vàng', speed: SPEED.fast, hits: 1, r: 0.22, mode: 'tumble', spin: 3, wob: null, build: buildBell, pop: 0xffe27a, size: 1 },
  curl: { name: 'vụn bút chì', speed: SPEED.fast, hits: 1, r: 0.21, mode: 'tumble', spin: 7, wob: null, build: buildCurl, pop: 0xf3d49a, size: 1.4 },
  letter: { name: 'chữ', speed: SPEED.slow, hits: 1, r: 0.24, mode: 'sprite', wob: { a: 0.55, w: 2.6 }, wobV: { a: 0.22, w: 3.1 }, build: buildLetter, pop: 0xaecbff, size: 1 },
  chop: { name: 'đũa', speed: SPEED.fast, hits: 1, r: 0.23, mode: 'orient', spin: 0, wob: null, build: buildChop, pop: 0xe0a870, size: 1 },
  note: { name: 'nốt nhạc', speed: 1.1, hits: 1, r: 0.25, mode: 'face', wob: { a: 0.5, w: 3.4 }, wobV: { a: 0.22, w: 6.8 }, build: buildNote, pop: 0xffd0f0, size: 1 },
  bignote: { name: 'nốt nhạc to', speed: SPEED.fast, hits: 4, r: 0.5, mode: 'face', zig: { a: 0.55, w: 4.2 }, build: buildBigNote, pop: 0xffc060, size: 1 },
  cfeather: { name: 'lông gà', speed: SPEED.slow, hits: 1, r: 0.28, mode: 'tumble', spin: 1.4, wob: { a: 0.28, w: 2.2 }, wobV: { a: 0.1, w: 3.4 }, build: buildCFeather, pop: 0xffd8a0, size: 1.4 },
  wind: { name: 'gió', speed: SPEED.fast, hits: 1, r: 0.3, mode: 'sprite', spinSprite: 8, wob: { a: 0.18, w: 5 }, build: buildWind, pop: 0xcfe4ff, size: 1 },
};

// opts: { world, audio, hurtPlayer(n) }
export function createProjectiles({ world, audio, hurtPlayer }) {
  const scene = world.scene, viewer = world.getViewer();
  const list = []; // live projectiles = gun targets
  const fx = []; // pop effects
  const target = new THREE.Vector3(), tmp = new THREE.Vector3(), side = new THREE.Vector3(), up2 = new THREE.Vector3(), base = new THREE.Vector3();
  const shardGeo = new THREE.SphereGeometry(0.03, 6, 5);
  let seq = 0;

  function pop(pos, color, big = 1) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: popTex, color, blending: THREE.AdditiveBlending, transparent: true, depthTest: false, depthWrite: false }));
    sp.position.copy(pos); sp.renderOrder = 9; scene.add(sp);
    const sm = new THREE.MeshBasicMaterial({ color, toneMapped: false, transparent: true });
    const shards = [];
    for (let i = 0; i < 7; i++) {
      const m = new THREE.Mesh(shardGeo, sm); m.position.copy(pos); scene.add(m);
      shards.push({ m, d: new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.7, Math.random() - 0.5).normalize().multiplyScalar(0.8 + Math.random() * 0.8) });
    }
    fx.push({ sp, sm, shards, t0: world.time, big });
  }

  // kind: key of KINDS. o = { origin: Vector3, speedMul? (rage), phase?: number (shared by a line of letters), colorIdx?, n?, ch? }
  function launch(kind, o) {
    const k = KINDS[kind];
    const obj = k.build({ n: o.n, ch: o.ch, colorIdx: o.colorIdx });
    const outer = new THREE.Group();
    outer.add(obj);
    scene.add(outer);
    const speed = k.speed * (o.speedMul || 1);
    const origin = o.origin.clone();
    target.copy(viewer.position); target.y -= 0.05;
    const dir = target.clone().sub(origin);
    const total = dir.length();
    dir.divideScalar(total || 1);
    side.crossVectors(dir, UP); if (side.lengthSq() < 1e-4) side.set(1, 0, 0); side.normalize();
    const up = new THREE.Vector3().crossVectors(side, dir).normalize(), sideV = side.clone();
    const ph = o.phase ?? Math.random() * 6.28;
    const p = {
      kind, id: ++seq, label: k.name, hp: k.hits, hpMax: k.hits, age: 0,
      pos: origin.clone(), prev: origin.clone(), vel: new THREE.Vector3(),
      hitCenter: origin.clone(), hitRadius: k.r, priority: 2,
      resolved: false, how: '', pulse: 0,
    };
    outer.position.copy(origin);
    outer.scale.setScalar(0.3);
    let spin = Math.random() * 6.28;

    p.canHit = () => !p.resolved && p.age > 0.12;
    p.onHit = (point, dmg = 1) => {
      if (p.resolved) return;
      p.hp -= dmg;
      audio.hit();
      if (p.hp <= 0) { p.resolved = true; p.how = 'shot'; audio.pop(); pop(p.pos, k.pop, 1 + 0.5 * (k.hits > 1)); }
      else { p.pulse = 1; pop(point, 0xffffff, 0.6); }
    };

    p.update = (dt) => {
      p.age += dt;
      const a = p.age, s = speed * a, rem = Math.max(0, total - s);
      base.copy(origin).addScaledVector(dir, s);
      const taper = Math.min(1, a / 0.6) * Math.min(1, rem / 1.0);
      let lat = 0, vert = 0;
      if (k.wob) lat = k.wob.a * Math.sin(k.wob.w * a + ph) * taper;
      if (k.zig) lat = k.zig.a * tri(k.zig.w * a + ph) * taper;
      if (k.wobV) vert = k.wobV.a * Math.sin(k.wobV.w * a + ph * 1.7) * taper;
      p.prev.copy(p.pos);
      p.pos.copy(base).addScaledVector(sideV, lat).addScaledVector(up, vert);
      if (dt > 0) p.vel.copy(p.pos).sub(p.prev).divideScalar(dt);
      p.hitCenter.copy(p.pos);
      outer.position.copy(p.pos);
      p.pulse = Math.max(0, p.pulse - dt * 6);
      outer.scale.setScalar(k.size * (0.3 + 0.7 * Math.min(1, a / 0.25)) * (1 + 0.28 * p.pulse));
      spin += dt * (k.spin || 0);
      if (k.mode === 'orient') {
        tmp.copy(p.vel); if (tmp.lengthSq() < 1e-6) tmp.copy(dir); tmp.normalize();
        outer.quaternion.setFromUnitVectors(UP, tmp);
        obj.rotation.y = spin;
      } else if (k.mode === 'tumble') {
        obj.rotation.set(spin * 0.7, spin, spin * 0.4);
      } else if (k.mode === 'face') {
        outer.rotation.y = Math.atan2(viewer.position.x - p.pos.x, viewer.position.z - p.pos.z);
        obj.rotation.z = Math.sin(a * 5 + ph) * 0.18;
      } else if (k.spinSprite) {
        obj.material.rotation = world.time * k.spinSprite;
      }
      // arrival: touches the player, or flew past
      tmp.copy(viewer.position).sub(p.pos);
      if (tmp.length() < HIT_PLAYER) { p.resolved = true; p.how = 'hit'; pop(p.pos, 0xff6070, 0.3); hurtPlayer(10); }
      else if (s > total + 0.5 || a > LIFE) { p.resolved = true; p.how = 'gone'; }
    };
    p.dispose = () => scene.remove(outer);
    list.push(p);
    return p;
  }

  return {
    list, launch, pop,
    get active() { return list.length; },
    update(dt) {
      for (let i = list.length - 1; i >= 0; i--) {
        const p = list[i];
        if (!p) continue; // clear() may run mid-loop (player died on arrival)
        if (!p.resolved) p.update(dt);
        if (p.resolved) { p.dispose(); list.splice(i, 1); p.removed = true; }
      }
      const t = world.time;
      for (let i = fx.length - 1; i >= 0; i--) {
        const f = fx[i], k = (t - f.t0) / 0.4;
        if (k >= 1) { scene.remove(f.sp); f.sp.material.dispose(); f.shards.forEach(s => scene.remove(s.m)); f.sm.dispose(); fx.splice(i, 1); continue; }
        const sz = (0.15 + k * 0.5) * f.big;
        f.sp.scale.set(sz, sz, 1); f.sp.material.opacity = 1 - k;
        f.sm.opacity = 1 - k;
        for (const s of f.shards) { s.m.position.addScaledVector(s.d, dt); s.m.scale.setScalar(Math.max(0.01, 1 - k)); }
      }
    },
    clear() {
      for (const p of list) p.dispose();
      list.length = 0;
      for (const f of fx) { scene.remove(f.sp); f.sp.material.dispose(); f.shards.forEach(s => scene.remove(s.m)); f.sm.dispose(); }
      fx.length = 0;
    },
  };
}
