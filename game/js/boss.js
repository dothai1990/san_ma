// Boss fight (step 5). startBoss(game) replaces the placeholder hook in game.js.
// Flow: place (name card until a spot is found) -> intro (dark mist gathers, boss fades in from transparent, dim + shake + name card) -> [volley -> expose window] x N -> defeat act -> poof -> game.win().
// Rules (GAME-DESIGN section 7): only the weak point (ring) costs boss HP and only while exposed; body hits just make it flinch;
// projectiles are shootable and cost the player 10 HP when they arrive. Multi-phase bosses morph at HP thresholds.
import * as THREE from 'three';
import {
  CHARS, ACTS, DEF, DEFB, makeActor, applyVar, applyPose, addDefeatProps, defeatProps,
  bodyUpdate, rigUpdate, clamp01, springIn, auraTex, ringTex, basic,
} from './characters.js';
import { disposeTree } from './gfx.js';
import { makeFader, createMist } from './materialize.js';
import { createProjectiles } from './projectiles.js';

// Weak-point hits needed (locked): one-phase bosses 12, Ma Bai Tap 8+8, Vua Dua Dai 7+7+7. One plain bar, no segments.
const HP_TOTAL = { goi: 12, dongho: 12, choi: 12, baitap: 16, dua: 21 };
const PHASE_HITS = { baitap: [8], dua: [7, 14] }; // hits taken when the next phase (morph) starts
const RAGE_RED = 0xd01818; // aura colour at full rage
const RAGE_STEP = 0.2; // each rage step: projectiles +20% faster and +20% denser
const WEAK_R = 0.2; // m, hit radius of the weak point while exposed
const PING_EVERY = 1.0, PING_LIFE = 0.6; // s, weak-point red ping cadence while exposed
const EXPOSE_S = 3.0, INTRO_S = 2.8, INTRO_MIST = 0.9, INTRO_FADE0 = 0.8, INTRO_FADE1 = 2.5, MORPH_S = 1.7, VOLLEY_SPAN = 3.6;
const BOSS_H = 1.8; // m, body height after scaling (ghosts are ~0.7 m)
const BODY_H = { goi: 2.6, dongho: 2.2, baitap: 2.2, dua: 2.4, choi: 2.4 }; // unscaled body height, without floating decorations
const DEFEAT_ACTS = ['choang', 'ngat', 'khoc', 'dauhang']; // each chains into poof (DEF[k].then)
const VOLLEY_ACTS = ['gam', 'dam', 'cuoiac'];
const IDS = ['goi', 'dongho', 'baitap', 'dua', 'choi'];
const RED = new THREE.Color(RAGE_RED), RED2 = new THREE.Color(0xff5030);
const rnd = () => Math.random();

function chooseId() {
  const forced = new URLSearchParams(location.search).get('boss');
  return IDS.includes(forced) ? forced : IDS[Math.floor(rnd() * IDS.length)];
}

// Volley = list of {at (s after volley start), kind, opts}. Later phases / lower HP = slightly denser (4..6).
function makePlan(id, phase, frac, rage) {
  const n = Math.min(8, Math.round((4 + (frac < 0.7 ? 1 : 0) + (frac < 0.35 ? 1 : 0)) * (1 + RAGE_STEP * rage)));
  const at = i => 0.3 + i * (VOLLEY_SPAN / (n - 1)) + (rnd() - 0.5) * 0.3;
  const plan = [];
  const add = (a, kind, opts = {}) => plan.push({ at: a, kind, opts });
  if (id === 'goi') {
    let cotton = 0;
    for (let i = 0; i < n; i++) {
      const c = i > 0 && cotton < 2 && rnd() < 0.4;
      if (c) cotton++;
      add(at(i), c ? 'cotton' : 'feather');
    }
  } else if (id === 'dongho') {
    const nums = Array.from({ length: 12 }, (_, i) => i + 1).sort(() => rnd() - 0.5);
    const flip = rnd() < 0.5;
    for (let i = 0; i < n; i++) (((i % 2) === 0) === flip) ? add(at(i), 'number', { n: nums[i] }) : add(at(i), 'bell');
  } else if (id === 'baitap') {
    if (phase === 0) for (let i = 0; i < n; i++) add(at(i), 'curl');
    else { // handwritten line wriggling in; later a second, shorter line
      const word = 'BÀI TẬP'.replace(' ', '');
      const line = (start, len, ph) => { for (let i = 0; i < len; i++) add(start + i * 0.4, 'letter', { phase: ph, ch: word[i % word.length], colorIdx: i }); };
      line(0.3, 6, rnd() * 6.28);
      if (rage > 0 || frac < 0.45) line(2.7, 3, rnd() * 6.28);
    }
  } else if (id === 'dua') {
    if (phase === 0) for (let i = 0; i < n; i++) add(at(i), 'chop');
    else if (phase === 1) { const ph = rnd() * 6.28; for (let i = 0; i < n; i++) add(at(i), 'note', { phase: ph + i * 0.7, colorIdx: i }); }
    else add(0.4, 'bignote');
  } else { // choi
    const pat = ['cfeather', 'cfeather', 'wind', 'cfeather', 'wind', 'cfeather', 'wind', 'cfeather'];
    for (let i = 0; i < n; i++) add(at(i), pat[i], { colorIdx: i });
  }
  return plan.sort((x, y) => x.at - y.at);
}

export function startBoss(game) {
  const id = chooseId();
  const def = CHARS.find(c => c.id === id);
  const fight = createFight(game, def, id);
  game.boss = fight;
  game.onReset(() => { fight.dispose(); if (game.boss === fight) game.boss = null; });
  return fight;
}

function createFight(game, def, id) {
  const { world, hud, audio } = game;
  const scene = world.scene, floor = world.floor, viewer = world.getViewer();
  const log = (...a) => console.log('[game] t=' + world.time.toFixed(2), ...a);
  const NAME = def.name.toUpperCase();

  // ---- the actor (same pipeline as ghost.js)
  const a = makeActor(scene, def.build, [0, 0, 0]);
  a.scene = a.holder;
  const c = a.c;
  c.auto = false; // phases are driven here, not by the design page's 7 s timer
  if (def.vars && def.vars.length) applyVar(c, def.vars[Math.floor(rnd() * def.vars.length)]);
  a.actor.position.y = a.pivot;
  a.holder.updateMatrixWorld(true);
  addDefeatProps(a, c);
  const fader = makeFader(a.holder, a.sh); // materials go transparent once; the intro ramps their opacity (no shader recompile later)
  let mist = null;
  a.holder.rotation.order = 'YXZ';
  const sc = BOSS_H / BODY_H[id];
  a.holder.scale.setScalar(0.001);
  const centerY = BODY_H[id] * 0.5 * sc;
  const bodyR = Math.max(0.6, 0.5 * BODY_H[id] * 0.8 * sc);
  const acts = VOLLEY_ACTS.map(k => ACTS[k]);

  // ---- placement (chot 2026-12-22: no floor needed, ALWAYS in front, 5-6 m away): seen safe floor there when there is one, otherwise 5-6 m
  // straight ahead on the estimated floor level (or ~1.3 m below the head when even that is unknown): "floating". The intro never waits.
  const pos = new THREE.Vector3(), home = new THREE.Vector3();
  let floorY = 0, placed = false, floating = false;
  function tryPlace() {
    const spot = place();
    if (!spot) return false;
    pos.set(spot.x, spot.y, spot.z); home.copy(pos); floorY = spot.y; floating = !!spot.floating; placed = true;
    a.holder.position.copy(pos);
    return true;
  }

  // ---- effects (aura, glow, embers, stomp ring) live in the holder like on the design page
  const B = c.boss;
  const fxAura = new THREE.Sprite(new THREE.SpriteMaterial({ map: auraTex, color: B.aura, transparent: true, depthWrite: false, opacity: 0.6 }));
  fxAura.position.set(0, 1.35, -1.2); fxAura.scale.set(6, 6, 1); a.holder.add(fxAura);
  const fxGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: auraTex, color: B.ember, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.3 }));
  fxGlow.position.set(0, 1.35, -1.1); fxGlow.scale.set(4.2, 4.2, 1); a.holder.add(fxGlow);
  const embers = [];
  const full = world.quality === 'full';
  const emberG = new THREE.SphereGeometry(0.035, full ? 8 : 6, full ? 6 : 4), emberM = basic(B.ember); // one geometry + material for all (fewer on mobile)
  for (let i = 0; i < (full ? 18 : 8); i++) {
    const m = new THREE.Mesh(emberG, emberM);
    a.holder.add(m); embers.push({ m, x: (rnd() - 0.5) * 3.4, z: -0.8 + rnd() * 1.2, o: rnd(), k: 0.7 + rnd() * 0.6 });
  }
  const ringM = new THREE.MeshBasicMaterial({ color: B.ember, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const stompRing = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.05, 64), ringM);
  stompRing.rotation.x = -Math.PI / 2; stompRing.position.y = 0.01; a.holder.add(stompRing);
  const weakRing = new THREE.Sprite(new THREE.SpriteMaterial({ map: ringTex, transparent: true, depthTest: false, depthWrite: false }));
  weakRing.renderOrder = 20; weakRing.visible = false; scene.add(weakRing);

  const base = { aura: B.aura, glow: B.ember };
  // ---- state
  const proj = createProjectiles({ world, audio, hurtPlayer: n => game.damagePlayer(n) });
  const S_ = { // state
    rage: 0, redK: 0, redNow: 0,
    state: 'place', t0: world.time, hp: HP_TOTAL[id], phase: 0, round: 0,
    vt0: 0, pending: [], actI: 0, actAt: 0, curAct: ACTS.gam, flinch: 0, ringKick: 0,
    def2: null, done: false, lastStomp: -9, shake: 0, introShake: 1, cardShown: false,
  };
  // test aid: ?phase=N starts in phase N (HP, rage and form as if the earlier phases were done)
  const sp = parseInt(new URLSearchParams(location.search).get('phase') || '0', 10);
  if (PHASE_HITS[id] && sp > 0 && sp <= PHASE_HITS[id].length) {
    S_.phase = sp; S_.rage = sp; S_.hp = HP_TOTAL[id] - PHASE_HITS[id][sp - 1]; S_.redK = S_.redNow = 0.8 * sp / PHASE_HITS[id].length;
    c.setPhase(sp);
    if (c.auraNow) { base.aura = c.auraNow[0]; base.glow = c.auraNow[1]; embers.forEach(e => e.m.material.color.setHex(c.auraNow[1])); }
  }
  const wp = new THREE.Vector3(), bc = new THREE.Vector3(), tmp = new THREE.Vector3();
  const exposed = () => S_.state === 'expose' && (c.ek || 0) > 0.5 && world.time - S_.t0 > 0.25;

  const weak = {
    name: def.name, hitCenter: wp, hitRadius: WEAK_R, priority: 1,
    canHit: () => exposed(),
    onHit: (point) => weakHit(point),
  };
  const body = {
    name: def.name, hitCenter: bc, hitRadius: bodyR, priority: 0,
    canHit: () => S_.state === 'volley' || S_.state === 'expose' || S_.state === 'morph',
    onHit: (point) => { S_.flinch = Math.max(S_.flinch, 0.6); audio.hit(); proj.pop(point, 0xffffff, 0.5); },
  };
  const out = [];
  const offSource = game.addTargetSource(() => { out.length = 0; for (const p of proj.list) out.push(p); out.push(weak, body); return out; });

  const fight = {
    id, name: def.name, def, actor: a, weak, body, proj,
    get projectiles() { return proj.list; },
    get state() { return S_.state; },
    get hp() { return S_.hp; }, hpMax: HP_TOTAL[id],
    get phase() { return S_.phase; }, get rage() { return S_.rage; },
    get exposed() { return exposed(); },
    get hint() { return ''; }, // no floor needed any more; game.js still reads it as a notice line
    get floating() { return floating; },
    get bodyCenter() { return bc; },
    dispose,
  };

  hud.setArea('');
  hud.dim(0.7);
  a.holder.visible = false; // until placed
  weakRing.visible = false;

  function around(x, z, r) {
    for (let k = 0; k < 8; k++) if (!floor.isSafeXZ(x + Math.cos(k * Math.PI / 4) * r, z + Math.sin(k * Math.PI / 4) * r)) return false;
    return true;
  }

  function place() {
    const fwd = new THREE.Vector3(), right = new THREE.Vector3();
    world.flatBasis(fwd, right);
    const a0 = Math.atan2(fwd.x, -fwd.z), D = Math.PI / 180;
    // front arc first, with room around the feet; then wider / without margin
    for (const [arc, margin] of [[35, true], [70, true], [35, false], [75, false]]) {
      for (let i = 0; i < 40; i++) {
        const ang = a0 + (rnd() * 2 - 1) * arc * D, d = 5 + rnd();
        const x = viewer.position.x + Math.sin(ang) * d, z = viewer.position.z - Math.cos(ang) * d;
        if (!floor.isSafeXZ(x, z) || !floor.pathIsSafe(viewer.position.x, viewer.position.z, x, z)) continue;
        if (margin && !around(x, z, 0.9)) continue;
        return { x, y: floor.heightAt(x, z), z };
      }
    }
    for (const arc of [40 * D, 75 * D]) { // little floor seen yet: still 5-6 m in front
      const p = floor.pickSpawnPoint(viewer.position, 5, 6, new THREE.Vector3(), fwd, arc);
      if (p) return p;
    }
    // no seen safe floor: float 5-6 m ahead (slightly random sideways), standing height above the estimated floor
    const d = 5 + rnd(), ang = a0 + (rnd() * 2 - 1) * 12 * D;
    const y = floor.levelKnown ? floor.level : viewer.position.y - 1.3;
    return { x: viewer.position.x + Math.sin(ang) * d, y, z: viewer.position.z - Math.cos(ang) * d, floating: true };
  }

  // ---- fight logic
  function setAct(k) { S_.curAct = ACTS[k]; a.side = -a.side; }

  function startVolley(t) {
    S_.state = 'volley'; S_.vt0 = t; S_.round++;
    S_.pending = makePlan(id, S_.phase, S_.hp / HP_TOTAL[id], S_.rage);
    S_.actI = 0; S_.actAt = t;
    log('volley', S_.round, 'phase', S_.phase, 'projectiles', S_.pending.length);
  }

  function startExpose(t) {
    S_.state = 'expose'; S_.t0 = t;
    setAct('lo');
    log('expose', 'hp', S_.hp);
  }

  function originFor(kind) {
    const f = faceDirs();
    const o = new THREE.Vector3(pos.x + f.ux * 0.35 * sc, floorY + centerY + (rnd() - 0.5) * 0.5 * sc, pos.z + f.uz * 0.35 * sc);
    o.x += -f.uz * (rnd() - 0.5) * 0.9 * sc; o.z += f.ux * (rnd() - 0.5) * 0.9 * sc;
    if (kind === 'cfeather') o.y = floorY + BOSS_H * (0.85 + rnd() * 0.25);
    return o;
  }

  function weakHit(point) {
    S_.hp = Math.max(0, S_.hp - 1);
    S_.flinch = 1; S_.ringKick = 1;
    audio.hit();
    proj.pop(point, 0xff6a6a, 1);
    log('weak hit', 'hp', S_.hp + '/' + HP_TOTAL[id], 'phase', S_.phase);
    if (S_.hp <= 0) { startDefeat(world.time); return; }
    const th = PHASE_HITS[id], taken = HP_TOTAL[id] - S_.hp;
    if (th) { // multi-phase: morph into the next form (which also raises the rage step)
      const want = th.filter(x => taken >= x).length;
      if (want > S_.phase) startMorph(world.time, want);
    } else if (S_.rage === 0 && S_.hp / HP_TOTAL[id] < 0.5) { // one-phase: enrage below half HP, no morph, no text
      S_.rage = 1; S_.redK = 0.8; S_.shake = 1;
      audio.roar();
      log('rage', 1);
    }
  }

  function startMorph(t, ph) {
    S_.state = 'morph'; S_.t0 = t; S_.phase = ph;
    S_.rage = ph; S_.redK = 0.8 * ph / (PHASE_HITS[id].length);
    proj.clear();
    c.setPhase(ph, t + a.ph);
    if (c.auraNow) { base.aura = c.auraNow[0]; base.glow = c.auraNow[1]; embers.forEach(e => e.m.material.color.setHex(c.auraNow[1])); }
    setAct('gam'); audio.roar();
    log('phase', ph, 'rage', ph, Array.isArray(c.weakName) ? c.weakName[ph] : (c.phases ? c.phases[ph] : ''));
  }

  function startDefeat(t) {
    const k = DEFEAT_ACTS[Math.floor(rnd() * DEFEAT_ACTS.length)];
    S_.def2 = { k, t0: t, burst: false };
    for (const n in a.w) a.w[n] = 0;
    S_.state = 'defeat'; S_.t0 = t;
    proj.clear();
    log('boss defeated, act', k);
  }

  const fd = { dx: 0, dz: 0, dist: 1, ux: 0, uz: 0 }; // reused every frame
  function faceDirs() {
    fd.dx = viewer.position.x - pos.x; fd.dz = viewer.position.z - pos.z; fd.dist = Math.hypot(fd.dx, fd.dz) || 1e-6;
    fd.ux = fd.dx / fd.dist; fd.uz = fd.dz / fd.dist;
    return fd;
  }

  // same per-frame body/face logic as ghost.js animate (defeat chaining included)
  const ret = { tt: 0, act: null, D: null }; // reused result of animate()
  function animate(t, dt, act0) {
    const tt = t + a.ph, d2 = S_.def2;
    if (d2) {
      const Dk = DEF[d2.k], end = Dk.dur * (Dk.then ? Dk.cut : 1);
      if (t - d2.t0 >= end) {
        if (Dk.then) S_.def2 = { k: Dk.then, t0: t, burst: false, from: d2.k };
        else S_.done = true;
      }
    }
    const e = S_.def2, D = e ? DEF[e.k] : null, dp = D ? clamp01((t - e.t0) / D.dur) : 0;
    const act = D || act0;
    if (!c.noBob) c.root.position.y = (c.base || 0) + Math.sin(tt * (c.speed || 1.6)) * (c.amp ?? 0.04);
    if (!c.noSway) c.root.rotation.y = (c.rotY || 0) + Math.sin(tt * 0.5) * 0.12;
    if (c.update) c.update(tt);
    if (c.expose) { const tg = (!D && act.expose) ? 1 : 0; c.ek = (c.ek || 0) + (tg - (c.ek || 0)) * (1 - Math.pow(0.005, dt)); c.expose(c.ek); }
    if (D) {
      let po = DEFB[e.k](dp, tt, a);
      if (e.from && dp < 0.68) {
        const F = DEF[e.from], b = DEFB[e.from](F.cut, tt, a);
        po = {
          rx: (b.rx || 0) + (po.rx || 0), ry: (b.ry || 0) + (po.ry || 0), rz: (b.rz || 0) + (po.rz || 0),
          px: (b.px || 0) + (po.px || 0), py: (b.py || 0) + (po.py || 0),
          sx: (b.sx ?? 1) * (po.sx ?? 1), sy: (b.sy ?? 1) * (po.sy ?? 1), vis: po.vis,
        };
      }
      applyPose(a, po);
      if (D.burst && !e.burst && dp >= D.burst) {
        e.burst = true; a.burstT = t; a.burstO.set(a.actor.position.x, a.pivot + a.cy, 0);
        audio.poof();
        S_.shake = Math.max(S_.shake, 1);
      }
      if (e.k === 'poof' && dp >= 0.52) S_.done = true;
    } else bodyUpdate(a, act, tt, dt);
    const PD = (e && e.from && dp < 0.22) ? DEF[e.from] : D;
    defeatProps(a, PD, PD === D ? dp : PD.cut, tt, t);
    rigUpdate(c.rig, act, tt, dt, !D && (tt % 3.7) < 0.11 && act.mouth !== 'grin');
    const k = 1 - Math.min(0.5, Math.max(0, c.root.position.y + a.actor.position.y - a.pivot) * 0.4);
    a.sh.scale.setScalar(Math.max(0.01, k * a.vis));
    a.sh.material.opacity = (c.shadowOp ?? 1) * k * Math.min(1, a.vis);
    ret.tt = tt; ret.act = act; ret.D = D;
    return ret;
  }

  function update(dt, t) {
    if (S_.state === 'gone') return;
    if (S_.state === 'place') {
      // name card + dim stay up while we wait for a seen safe spot (floor hint comes from fight.hint)
      if (!S_.cardShown && t - S_.t0 > 0.35) { S_.cardShown = true; hud.bossCard(NAME); }
      if (!tryPlace()) return;
      S_.state = 'intro'; S_.t0 = t; a.holder.visible = false; audio.roar(); // visible once it starts to fade in
      mist = createMist(scene, { x: pos.x, y: floorY + BOSS_H * 0.45, z: pos.z, size: BOSS_H * 1.1, count: world.quality === 'full' ? 14 : 9, color: 0x8a93a8, glow: 0x9fb4d6, dark: true });
      log('boss', id, def.name, 'at', pos.x.toFixed(2), pos.z.toFixed(2), 'dist', Math.hypot(pos.x - viewer.position.x, pos.z - viewer.position.z).toFixed(2), 'scale', sc.toFixed(2));
    }
    const f = faceDirs();
    const age = t - S_.t0;

    // ---- state machine
    switch (S_.state) {
      case 'intro': {
        const ia = t - S_.t0;
        S_.curAct = ACTS.gam;
        hud.dim(ia < INTRO_S - 0.5 ? 0.75 : 0.75 * (INTRO_S - ia) / 0.5);
        if (!S_.cardShown) { S_.cardShown = true; hud.bossCard(NAME); }
        S_.introShake = ia < 1.9 ? 1 : Math.max(0, 1 - (ia - 1.9) / 0.9);
        if (ia >= INTRO_S) {
          hud.dim(0); hud.bossCard(null);
          startVolley(t);
        }
        break;
      }
      case 'volley': {
        if (t - S_.actAt > 1.3) { S_.actAt = t; S_.actI = (S_.actI + 1) % VOLLEY_ACTS.length; }
        S_.curAct = acts[S_.actI];
        while (S_.pending.length && t - S_.vt0 >= S_.pending[0].at) {
          const e = S_.pending.shift();
          proj.launch(e.kind, Object.assign({ origin: originFor(e.kind), speedMul: 1 + RAGE_STEP * S_.rage }, e.opts));
        }
        if (!S_.pending.length && proj.list.length === 0) startExpose(t);
        break;
      }
      case 'expose':
        S_.curAct = ACTS.lo;
        if (age >= EXPOSE_S) startVolley(t);
        break;
      case 'morph':
        S_.curAct = ACTS.gam;
        if (age >= MORPH_S) startVolley(t);
        break;
      case 'defeat':
        if (S_.done) { S_.state = 'gone'; a.holder.visible = false; weakRing.visible = false; fxAura.visible = fxGlow.visible = false; embers.forEach(e => { e.m.visible = false; }); log('boss gone -> win'); game.win(); return; }
        break;
      default: break;
    }

    // ---- slow shuffle sideways (zombie pace, never toward the player), only on seen safe floor
    if (S_.state !== 'intro' && S_.state !== 'defeat') {
      const sx = home.x + (-f.uz) * Math.sin(t * 0.33) * 0.45, sz = home.z + f.ux * Math.sin(t * 0.33) * 0.45;
      if (floating || floor.isSafeFloor({ x: sx, z: sz })) { pos.x = sx; pos.z = sz; }
    }
    if (!floating) {
      const h = floor.heightAt(pos.x, pos.z);
      if (!Number.isNaN(h)) floorY += (h - floorY) * Math.min(1, dt * 8);
    }

    // ---- pose
    S_.flinch = Math.max(0, S_.flinch - dt * 3);
    const intro = S_.state === 'intro';
    // materialize: mist first, then the boss fades in from transparent (wobble + breathing die out), no scale-up
    const ik = intro ? clamp01(((t - S_.t0) - INTRO_FADE0) / (INTRO_FADE1 - INTRO_FADE0)) : 1;
    const ifade = intro ? ik * ik * (3 - 2 * ik) * (0.92 + 0.08 * Math.sin(t * 17)) : 1;
    fader.set(ifade);
    if (intro) a.holder.visible = ifade > 0.005;
    if (mist) { mist.update(t - S_.t0, INTRO_MIST, INTRO_FADE1 - INTRO_MIST + 0.4); if (!mist.alive) mist = null; }
    const grow = intro ? 1 + 0.03 * Math.sin(t * 8) * (1 - ik) : 1;
    a.holder.scale.setScalar(sc * grow);
    const lean = -0.16 * S_.flinch * S_.flinch;
    const back = 0.18 * S_.flinch;
    a.holder.position.set(pos.x - f.ux * back, floorY, pos.z - f.uz * back);
    a.holder.rotation.set(lean, Math.atan2(f.dx, f.dz), 0);
    const { tt, act } = animate(t, dt, S_.curAct);

    // ---- shake: design page rules (roar = steady, stomp = spike after each footfall) + intro / phase change / burst
    let shake = c.shake || 0;
    let since = 9;
    if (!S_.def2 && act.body === 'stomp') {
      const q = (tt * 3.5) % (Math.PI * 2);
      if (q > Math.PI) since = (q - Math.PI) / 3.5;
      if (since < 0.05 && t - S_.lastStomp > 1) { S_.lastStomp = t; audio.stomp(); }
      shake += 0.045 * Math.exp(-since * 10);
    }
    if (!S_.def2 && act.body === 'roar') shake += 0.014;
    stompRing.scale.setScalar(1 + since * 5);
    ringM.opacity = Math.max(0, 0.55 - since * 1.1);
    let px = shake * 160;
    if (intro) px += 7 * S_.introShake;
    if (S_.state === 'morph') px += 5 * Math.max(0, 1 - age / MORPH_S);
    if (S_.shake > 0) { px += 6 * S_.shake; S_.shake = Math.max(0, S_.shake - dt * 1.5); }
    hud.shake(px);
    world.shakeAmp = px * 0.0011;

    // ---- aura, glow, embers
    const pulse = 0.85 + Math.sin(tt * 2) * 0.08 + (act.body === 'roar' ? 0.1 : 0);
    const fade = S_.def2 ? Math.max(0, 1 - (t - S_.def2.t0) / 2.2) : 1;
    S_.redNow += (S_.redK - S_.redNow) * Math.min(1, dt * 1.5); // aura turns red as the boss gets angrier
    fxAura.material.color.setHex(base.aura).lerp(RED, S_.redNow);
    fxGlow.material.color.setHex(base.glow).lerp(RED2, S_.redNow);
    fxAura.material.opacity = 0.62 * pulse * fade * ifade;
    fxGlow.material.opacity = (0.3 + Math.sin(tt * 3) * 0.08) * fade * ifade;
    for (const e of embers) { const q = (tt * 0.25 + e.o) % 1; e.m.position.set(e.x + Math.sin(tt + e.o * 9) * 0.1, q * 3, e.z); e.m.scale.setScalar(Math.max(0.01, 1 - q) * fade * e.k); }

    // ---- weak point + body hit spheres, red ring
    if (c.weak) c.weak.getWorldPosition(wp);
    bc.set(pos.x, floorY + centerY, pos.z);
    weak.hitRadius = WEAK_R;
    const e = c.ek || 0;
    S_.ringKick = Math.max(0, S_.ringKick - dt * 4);
    // user rule: no permanent circle; only a red radar-style ping every ~1 s while exposed (first ping at expose start)
    const exposing = !S_.def2 && S_.state === 'expose';
    if (exposing && !S_.wasExp) S_.pingT = 0;
    S_.wasExp = exposing;
    if (exposing) S_.pingT = (S_.pingT || 0) + dt;
    const ph = exposing ? S_.pingT % PING_EVERY : 9;
    const show = ph < PING_LIFE;
    weakRing.visible = show;
    if (show) {
      const k = ph / PING_LIFE;
      weakRing.position.copy(wp);
      const sz = 0.25 + 0.65 * k;
      weakRing.scale.set(sz, sz, 1);
      weakRing.material.opacity = 0.9 * (1 - k);
    }

    proj.update(dt);
  }

  const off = world.onFrame(update);

  function dispose() {
    off(); offSource();
    proj.clear();
    if (mist) { mist.dispose(); mist = null; }
    scene.remove(a.holder, weakRing);
    weakRing.material.dispose();
    disposeTree(a.holder); // geometries, materials, own textures (shared ones from characters.js are skipped)
    hud.dim(0); hud.bossCard(null); hud.shake(0);
    world.shakeAmp = 0;
    S_.state = 'gone';
  }
  return fight;
}
