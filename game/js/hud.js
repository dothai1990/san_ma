// HUD (DOM) per GAME-DESIGN section 9. Lives inside the dom-overlay root (#hud) so it shows in AR and in the simulator.
// Pure presentation: game.js tells it what to show. Indicators = "turn around" cues, never "walk there".
import * as THREE from 'three';

const CSS = `
#play{position:absolute;inset:0;pointer-events:none;overflow:hidden;user-select:none;-webkit-user-select:none}
#play .tap{position:absolute;inset:0;pointer-events:auto;touch-action:none}
#play.sim .tap{display:none}
#play .edge{position:absolute;opacity:0}
#play .edge.l{left:0;top:0;bottom:0;width:84px;background:linear-gradient(90deg,rgba(255,50,60,.7),rgba(255,50,60,0))}
#play .edge.r{right:0;top:0;bottom:0;width:84px;background:linear-gradient(270deg,rgba(255,50,60,.7),rgba(255,50,60,0))}
#play .edge.t{left:0;right:0;top:0;height:84px;background:linear-gradient(180deg,rgba(255,50,60,.7),rgba(255,50,60,0))}
#play .edge.b{left:0;right:0;bottom:0;height:96px;background:linear-gradient(0deg,rgba(255,50,60,.7),rgba(255,50,60,0))}
#play .arr{position:absolute;width:34px;height:34px;margin:-17px;display:none;background:#fff;filter:drop-shadow(0 0 6px rgba(255,40,60,.95)) drop-shadow(0 2px 3px rgba(0,0,0,.5));clip-path:polygon(50% 4%,96% 92%,50% 70%,4% 92%)}
#play .arr.turn{clip-path:none;background:none;color:#fff;font-size:38px;line-height:34px;text-align:center;font-weight:900;text-shadow:0 0 8px rgba(255,40,60,.95),0 2px 4px rgba(0,0,0,.6);filter:none}
#play .flash{position:absolute;inset:0;box-shadow:inset 0 0 90px 28px rgba(255,40,60,.9);opacity:0}
#play .hp{position:absolute;left:max(14px,env(safe-area-inset-left));top:max(14px,env(safe-area-inset-top));width:132px;height:14px;border-radius:8px;background:rgba(0,0,0,.4);border:2px solid rgba(255,255,255,.85)}
#play .hp i{display:block;height:100%;width:100%;border-radius:6px;background:linear-gradient(#9cf0a6,#2fa36b);transition:width .2s}
#play .hp.low i{background:linear-gradient(#ffb0a8,#e0403a)}
#play .areat{position:absolute;left:max(14px,env(safe-area-inset-left));top:calc(max(14px,env(safe-area-inset-top)) + 24px);font-size:14px;text-shadow:0 1px 3px rgba(0,0,0,.7)}
#play .xh{position:absolute;left:50%;top:50%;width:28px;height:28px;margin:-14px 0 0 -14px;border:2px solid rgba(255,255,255,.9);border-radius:50%;box-shadow:0 0 4px rgba(0,0,0,.5);transition:transform .08s,border-color .08s}
#play .xh::after{content:"";position:absolute;left:50%;top:50%;width:4px;height:4px;margin:-2px;border-radius:50%;background:#fff}
#play .xh.hit{transform:scale(1.35);border-color:#ff5a5f}
#play .ammo{position:absolute;left:max(14px,env(safe-area-inset-left));bottom:max(18px,env(safe-area-inset-bottom));display:flex;gap:4px}
#play .ammo span{width:9px;height:20px;border-radius:3px;background:linear-gradient(#effdff,#38e1ff 55%,#1f7dff);border:1px solid rgba(255,255,255,.9);box-shadow:0 0 6px rgba(56,225,255,.85)}
#play .ammo span.off{opacity:.22}
#play .ammo.reload span{animation:pip .5s infinite alternate}
@keyframes pip{from{filter:brightness(.7)}to{filter:brightness(1.6)}}
#play .radar{position:absolute;right:max(14px,env(safe-area-inset-right));top:max(14px,env(safe-area-inset-top));width:70px;height:70px;border-radius:50%;background:rgba(20,16,30,.5);border:2px solid rgba(255,255,255,.75);overflow:hidden}
#play .radar .cone{position:absolute;inset:0}
#play .radar .me{position:absolute;left:50%;top:50%;width:8px;height:8px;margin:-4px;border-radius:50%;background:#fff}
#play .radar .dot{position:absolute;width:8px;height:8px;margin:-4px;border-radius:50%;background:#ff4058;box-shadow:0 0 6px #ff4058;display:none}
#play .layer{position:absolute;inset:0}
#play .notice{position:absolute;left:50%;top:16%;transform:translateX(-50%);max-width:88%;padding:8px 16px;border-radius:999px;background:rgba(30,20,38,.7);font-size:16px;font-weight:600;text-align:center;text-shadow:0 1px 3px rgba(0,0,0,.6);display:none}
#play .tname{position:absolute;right:max(8px,env(safe-area-inset-right));top:50%;transform:translateY(-50%);writing-mode:vertical-rl;text-orientation:upright;font-size:20px;font-weight:800;letter-spacing:.06em;line-height:1.05;color:#fff;-webkit-text-stroke:4px rgba(20,8,30,.75);paint-order:stroke fill;text-shadow:0 2px 4px rgba(0,0,0,.5);display:none;white-space:nowrap}
#play .mark{position:absolute;left:0;top:0;width:30px;height:30px;margin:-15px;border-radius:50%;background:#ffd84d;color:#5a2a00;font-weight:900;font-size:20px;display:none;align-items:center;justify-content:center;box-shadow:0 2px 6px rgba(0,0,0,.35)}
#play .stamp{position:absolute;left:0;right:0;top:36%;text-align:center;font-weight:900;letter-spacing:.06em;font-size:clamp(48px,16vw,96px);color:#fff4c2;-webkit-text-stroke:3px #7a3a00;paint-order:stroke fill;text-shadow:0 6px 0 rgba(90,40,0,.55),0 0 24px rgba(255,200,80,.8);display:none}
#play .stamp.pop{animation:stampPop .4s cubic-bezier(.2,1.6,.4,1) forwards}
#play .stamp.blink{animation:stampBlink .9s steps(1) infinite}
@keyframes stampPop{from{transform:scale(2.2) rotate(-6deg);opacity:0}to{transform:scale(1) rotate(-3deg);opacity:1}}
@keyframes stampBlink{0%{opacity:1}50%{opacity:.15}}
#play .cardwrap{position:absolute;inset:0;display:none;align-items:center;justify-content:center;background:rgba(18,10,26,.62);pointer-events:auto}
#play .card{min-width:230px;max-width:80%;padding:26px 28px;border-radius:22px;background:#fff7ea;color:#2b1b14;text-align:center;box-shadow:0 10px 30px rgba(0,0,0,.45)}
#play .card h2{margin:0 0 6px;font-size:28px;line-height:1.1}
#play .card p{margin:0 0 18px;font-size:17px;font-weight:500;opacity:.8}
#play .card p:empty{display:none}
#play .card .btn{pointer-events:auto}
#play .dim{position:absolute;inset:0;background:rgba(20,8,30,.62);opacity:0;pointer-events:none}
#play .bosscard{position:absolute;left:10%;right:10%;top:52%;padding:14px 10px;background:#f4e3c8;border:3px dashed #8a5a3a;outline:6px solid #c0392b;border-radius:14px;text-align:center;font-weight:900;font-size:clamp(22px,7vw,34px);letter-spacing:1px;color:#4a2410;transform:rotate(-3deg);box-shadow:0 8px 20px rgba(0,0,0,.4);display:none;background-image:repeating-linear-gradient(0deg,rgba(138,90,58,.07) 0 2px,transparent 2px 5px)}
#play .bosscard.pop{animation:cardPop .5s cubic-bezier(.2,1.5,.4,1) forwards}
@keyframes cardPop{from{transform:scale(1.8) rotate(-9deg);opacity:0}to{transform:scale(1) rotate(-3deg);opacity:1}}
`;

const MAX_ARROWS = 6, MAX_DOTS = 8;
const BEHIND = 110 * Math.PI / 180;

export function createHud(world, hudEl) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.id = 'play';
  if (world.isSim) root.classList.add('sim');
  root.innerHTML = `
    <div class="tap"></div>
    <div class="edge l"></div><div class="edge r"></div><div class="edge t"></div><div class="edge b"></div>
    <div class="radar"><div class="cone"></div><div class="me"></div></div>
    <div class="layer"></div>
    <div class="tname"></div>
    <div class="dim"></div>
    <div class="flash"></div>
    <div class="hp"><i></i></div><div class="areat"></div>
    <div class="notice"></div>
    <div class="xh"></div>
    <div class="ammo">${'<span></span>'.repeat(6)}</div>
    <div class="stamp"></div>
    <div class="bosscard"></div>
    <div class="cardwrap"><div class="card"><h2></h2><p></p><button class="btn" type="button"></button></div></div>`;
  hudEl.insertBefore(root, hudEl.firstChild);
  const $ = s => root.querySelector(s);
  const hpEl = $('.hp'), hpFill = $('.hp i'), areaEl = $('.areat'), xh = $('.xh'), ammoEl = $('.ammo');
  const ammoCells = Array.from(ammoEl.children), flashEl = $('.flash'), layer = $('.layer');
  const noticeEl = $('.notice');
  const nameEl = $('.tname');
  let nameT = 99;
  const dimEl = $('.dim'), bossCardEl = $('.bosscard');
  const stampEl = $('.stamp'), cardWrap = $('.cardwrap'), cardEl = $('.card'), radar = $('.radar'), cone = $('.cone');
  const edges = { l: $('.edge.l'), r: $('.edge.r'), t: $('.edge.t'), b: $('.edge.b') };
  const eo = { l: 0, r: 0, t: 0, b: 0 };

  const arrows = [];
  for (let i = 0; i < MAX_ARROWS; i++) { const a = document.createElement('div'); a.className = 'arr'; root.insertBefore(a, $('.flash')); arrows.push(a); }
  const dots = [];
  for (let i = 0; i < MAX_DOTS; i++) { const d = document.createElement('div'); d.className = 'dot'; radar.appendChild(d); dots.push(d); }

  // The card buttons must not also fire the gun through an XR 'select'.
  // One tap = one shot: a touch on the HUD must not ALSO reach the XR 'select' (gun.js listens to the touch layer).
  root.addEventListener('beforexrselect', e => e.preventDefault());
  cardWrap.addEventListener('beforexrselect', e => e.preventDefault());

  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), pr = { nx: 0, ny: 0, depth: 0, ok: false };
  let coneHf = 0, stampTimer = 0, hitTimer = 0, cardCb = null, noticeText = '', nameOp = '';
  // Size is cached (reading clientWidth every frame forces a layout).
  let cw = 0, chh = 0;
  const measure = () => { cw = root.clientWidth || window.innerWidth; chh = root.clientHeight || window.innerHeight; };
  measure();
  const ro = window.ResizeObserver ? new ResizeObserver(measure) : null;
  if (ro) ro.observe(root);
  window.addEventListener('resize', measure);
  const W = () => cw, H = () => chh;
  // Write a style value only when it changed (c = per-element cache object).
  const put = (el, c, k, v) => { if (c[k] !== v) { c[k] = v; el.style[k] = v; } };
  const tgt = { l: 0, r: 0, t: 0, b: 0 };
  const arrC = Array.from({ length: MAX_ARROWS }, () => ({ cls: 'arr', txt: '' })), dotC = Array.from({ length: MAX_DOTS }, () => ({})), edgeC = { l: {}, r: {}, t: {}, b: {} };

  function setArrow(a, c, cls, txt) {
    if (c.cls !== cls) { c.cls = cls; a.className = cls; }
    if (c.txt !== txt) { c.txt = txt; a.textContent = txt; }
  }

  let dimOp = '', shakeOn = false;
  const hud = {
    root, tapLayer: $('.tap'),
    show(on) { root.style.display = on ? '' : 'none'; },

    setHp(frac) {
      hpFill.style.width = Math.max(0, Math.min(1, frac)) * 100 + '%';
      hpEl.classList.toggle('low', frac <= 0.3);
    },
    setAmmo(n) { ammoCells.forEach((c, i) => c.classList.toggle('off', i >= n)); },
    setReloading(on) { ammoEl.classList.toggle('reload', on); },
    setArea(text) { areaEl.textContent = text; },
    // One short hint line (tracking lost, look at the floor, ...). null / '' hides it. Writes the DOM only on change.
    setNotice(text) {
      text = text || '';
      if (text === noticeText) return;
      noticeText = text;
      noticeEl.textContent = text;
      noticeEl.style.display = text ? 'block' : 'none';
    },
    // Screen dim for the boss intro (0..1), name card (null hides), and a pixel shake of the whole HUD (AR cannot shake the camera feed).
    dim(k) { const o = Math.max(0, Math.min(1, k)).toFixed(3); if (o !== dimOp) { dimOp = o; dimEl.style.opacity = o; } }, // write only on change
    bossCard(name) {
      bossCardEl.classList.remove('pop');
      if (!name) { bossCardEl.style.display = 'none'; return; }
      bossCardEl.textContent = name;
      bossCardEl.style.display = 'block';
      void bossCardEl.offsetWidth;
      bossCardEl.classList.add('pop');
    },
    shake(px) { const v = px > 0.05 ? `translate(${((Math.random() - 0.5) * px).toFixed(1)}px,${((Math.random() - 0.5) * px).toFixed(1)}px)` : ''; if (v !== '' || shakeOn) { shakeOn = v !== ''; root.style.transform = v; } },
    // Name of the target that was just hit: vertical text on the right edge, 1.5 s after the last hit, then 0.3 s fade. null clears it.
    showTarget(name) {
      if (!name) { nameEl.style.display = 'none'; nameT = 99; return; }
      if (nameEl.textContent !== name) nameEl.textContent = name;
      nameEl.style.display = 'block'; nameEl.style.opacity = 1; nameOp = '1.00'; nameT = 0;
    },
    flash() { flashEl.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 480 }); },
    hitMarker() { xh.classList.add('hit'); hitTimer = 0.1; },

    // Big centre stamp (CLEAR / GO). opts: {ms: auto hide after, blink: true for GO}
    stamp(text, opts = {}) {
      stampEl.textContent = text;
      stampEl.style.display = 'block';
      stampEl.classList.remove('pop', 'blink');
      void stampEl.offsetWidth; // restart the animation
      stampEl.classList.add(opts.blink ? 'blink' : 'pop');
      stampTimer = opts.ms ? opts.ms / 1000 : 0;
    },
    hideStamp() { stampEl.style.display = 'none'; stampEl.classList.remove('pop', 'blink'); stampTimer = 0; },

    // End / name cards. opts: {title, text, button, onButton}
    card(opts) {
      cardEl.querySelector('h2').textContent = opts.title || '';
      cardEl.querySelector('p').textContent = opts.text || '';
      const b = cardEl.querySelector('button');
      b.textContent = opts.button || '';
      b.style.display = opts.button ? '' : 'none';
      cardCb = opts.onButton || null;
      b.onclick = e => { e.stopPropagation(); if (cardCb) cardCb(); };
      cardWrap.style.display = 'flex';
    },
    hideCard() { cardWrap.style.display = 'none'; cardCb = null; },

    // Screen position of a world point: {x, y (px), nx, ny (ndc), depth, ok}
    project(p, out = { x: 0, y: 0, nx: 0, ny: 0, depth: 0, ok: false }) {
      world.project(p, out);
      out.x = (out.nx + 1) / 2 * W();
      out.y = (1 - out.ny) / 2 * H();
      return out;
    },

    // The "!" over a ghost that is about to appear.
    makeMarker() {
      const el = document.createElement('div');
      el.className = 'mark';
      el.textContent = '!';
      layer.appendChild(el);
      const c = {};
      return {
        place(x, y, visible) {
          put(el, c, 'display', visible ? 'flex' : 'none');
          if (visible) put(el, c, 'transform', `translate(${x.toFixed(0)}px,${y.toFixed(0)}px)`);
        },
        remove() { el.remove(); },
      };
    },

    // Edge glows + arrows for ghosts outside the view, radar for all. points = [{x,y,z}] world positions (ghost centres).
    // Arrows only mean "turn in place".
    locate(points, t, dt) {
      const v = world.getViewer();
      world.flatBasis(fwd, right);
      tgt.l = tgt.r = tgt.t = tgt.b = 0;
      const w = W(), h = H();
      let na = 0, nd = 0;

      const hf = 2 * Math.atan(1 / world.camera.projectionMatrix.elements[0]) * 180 / Math.PI;
      if (Math.abs(hf - coneHf) > 1) {
        coneHf = hf;
        cone.style.background = `conic-gradient(from ${-hf / 2}deg at 50% 50%, rgba(255,255,255,.3) 0 ${hf}deg, transparent ${hf}deg)`;
      }

      for (let pi = 0; pi < points.length; pi++) {
        const p = points[pi];
        const dx = p.x - v.position.x, dz = p.z - v.position.z, dist = Math.hypot(dx, dz);
        const yaw = Math.atan2(dx * right.x + dz * right.z, dx * fwd.x + dz * fwd.z); // + = to the right
        if (nd < MAX_DOTS) { // radar: heading up, range 6 m (ghosts spawn 3-5 m away, boss 5-6 m)
          const rd = Math.min(1, dist / 6) * 0.46 * 100, d = dots[nd], c = dotC[nd];
          nd++;
          put(d, c, 'display', 'block');
          put(d, c, 'left', (50 + Math.sin(yaw) * rd).toFixed(1) + '%');
          put(d, c, 'top', (50 - Math.cos(yaw) * rd).toFixed(1) + '%');
        }
        world.project(p, pr);
        if (pr.ok && Math.abs(pr.nx) < 0.93 && Math.abs(pr.ny) < 0.93) continue; // on screen
        if (na >= MAX_ARROWS) continue;
        const a = arrows[na], c = arrC[na];
        na++;
        put(a, c, 'display', 'block');
        const pulse = (1 + 0.12 * Math.sin(t * 6 + na)).toFixed(2);
        if (Math.abs(yaw) > BEHIND) { // behind: bottom glow + turn-around arrow
          tgt.b = 1;
          setArrow(a, c, 'arr turn', '↻');
          put(a, c, 'left', '50%'); put(a, c, 'top', (h - 120) + 'px');
          put(a, c, 'transform', `scale(${pulse})`);
          continue;
        }
        setArrow(a, c, 'arr', '');
        let side, f;
        if (pr.ok) {
          if (Math.abs(pr.nx) >= Math.abs(pr.ny)) { side = pr.nx < 0 ? 'l' : 'r'; f = 0.5 - pr.ny / 2; }
          else { side = pr.ny > 0 ? 't' : 'b'; f = 0.5 + pr.nx / 2; }
        } else { side = yaw < 0 ? 'l' : 'r'; f = 0.5; }
        f = Math.max(0.14, Math.min(0.86, f));
        tgt[side] = 1;
        const nudge = Math.round(Math.sin(t * 6) * 4);
        if (side === 'l') { put(a, c, 'left', (20 + nudge) + 'px'); put(a, c, 'top', (f * h).toFixed(0) + 'px'); put(a, c, 'transform', `rotate(-90deg) scale(${pulse})`); }
        else if (side === 'r') { put(a, c, 'left', (w - 20 - nudge) + 'px'); put(a, c, 'top', (f * h).toFixed(0) + 'px'); put(a, c, 'transform', `rotate(90deg) scale(${pulse})`); }
        else if (side === 't') { put(a, c, 'left', (f * w).toFixed(0) + 'px'); put(a, c, 'top', (60 + nudge) + 'px'); put(a, c, 'transform', `scale(${pulse})`); }
        else { put(a, c, 'left', (f * w).toFixed(0) + 'px'); put(a, c, 'top', (h - 120 - nudge) + 'px'); put(a, c, 'transform', `rotate(180deg) scale(${pulse})`); }
      }
      for (let i = na; i < MAX_ARROWS; i++) put(arrows[i], arrC[i], 'display', 'none');
      for (let i = nd; i < MAX_DOTS; i++) put(dots[i], dotC[i], 'display', 'none');

      const pulseE = 0.55 + 0.45 * Math.sin(t * 5), k = Math.min(1, dt * 10);
      for (const s in edges) {
        eo[s] += (tgt[s] - eo[s]) * k;
        put(edges[s], edgeC[s], 'opacity', (eo[s] * pulseE).toFixed(2));
      }
    },

    // Per-frame bits that are not tied to a game event (stamp timeout, crosshair reset).
    tick(dt) {
      if (nameT < 1.8) {
        nameT += dt;
        if (nameT >= 1.8) nameEl.style.display = 'none';
        else { const o = (nameT < 1.5 ? 1 : 1 - (nameT - 1.5) / 0.3).toFixed(2); if (o !== nameOp) { nameOp = o; nameEl.style.opacity = o; } }
      }
      if (stampTimer > 0) { stampTimer -= dt; if (stampTimer <= 0) hud.hideStamp(); }
      if (hitTimer > 0) { hitTimer -= dt; if (hitTimer <= 0) xh.classList.remove('hit'); }
    },

    // Clear everything per-run (tags, markers) when the game restarts.
    clearLayer() { layer.textContent = ''; hud.showTarget(null); },

    dispose() { if (ro) ro.disconnect(); window.removeEventListener('resize', measure); root.remove(); style.remove(); },
  };
  hud.setAmmo(6);
  return hud;
}
