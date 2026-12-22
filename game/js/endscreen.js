// End screens: a game-style stamp (same look as CLEAR / GO, class .stamp from hud.js) on a full-screen backdrop.
// win = "YOU WIN" + play time + ghosts caught + button, with confetti; lose = "GAME OVER" + button, dusk backdrop.
// Pure DOM + CSS animation (no per-frame JS, so it also works while world time is frozen). Lives inside the HUD root.
const CSS = `
#play .endwrap{position:absolute;inset:0;display:none;align-items:center;justify-content:center;pointer-events:auto;overflow:hidden;opacity:0}
#play .endwrap.on{display:flex;animation:endIn .6s ease-out forwards}
@keyframes endIn{from{opacity:0}to{opacity:1}}
#play .endwrap.win{background:radial-gradient(ellipse at 50% 38%,#8b4a86 0,#5a2d62 52%,#2e1a40 100%)}
#play .endwrap.lose{background:radial-gradient(ellipse at 50% 30%,#4a4a7a 0,#2d2a52 55%,#1b1736 100%)}
#play .endwrap .fx{position:absolute;inset:0;pointer-events:none}
#play .endwrap .fx i{position:absolute;display:block;opacity:0}
#play .endwrap.win .fx i{top:-6%;width:var(--s);height:calc(var(--s)*1.6);background:var(--c);border-radius:2px;animation:confetti var(--d) linear var(--w) infinite}
#play .endwrap.win .fx i.round{height:var(--s);border-radius:50%}
@keyframes confetti{0%{transform:translate3d(0,0,0) rotate(0);opacity:1}100%{transform:translate3d(var(--x),112vh,0) rotate(var(--r));opacity:1}}
#play .endwrap.win .fx b{position:absolute;display:block;width:var(--s);height:var(--s);background:#fff8d6;clip-path:polygon(50% 0,62% 38%,100% 50%,62% 62%,50% 100%,38% 62%,0 50%,38% 38%);animation:twinkle var(--d) ease-in-out var(--w) infinite}
@keyframes twinkle{0%,100%{transform:scale(.2) rotate(0);opacity:0}50%{transform:scale(1) rotate(60deg);opacity:1}}
#play .endwrap.lose .fx i{bottom:-4%;width:var(--s);height:var(--s);border-radius:50%;background:#ffe9b0;box-shadow:0 0 10px 3px rgba(255,233,176,.55);animation:drift var(--d) ease-in-out var(--w) infinite}
@keyframes drift{0%{transform:translate3d(0,0,0);opacity:0}15%{opacity:.9}100%{transform:translate3d(var(--x),-108vh,0);opacity:0}}
#play .endbox{position:relative;width:min(88%,380px);display:flex;flex-direction:column;align-items:center;gap:14px;text-align:center}
#play .endbox .stamp{position:relative;top:auto;left:auto;right:auto;display:block;font-size:clamp(46px,15vw,84px);line-height:1.05;text-transform:uppercase}
#play .endbox .stats{display:flex;gap:10px;justify-content:center;flex-wrap:wrap}
#play .endbox .stats:empty{display:none}
#play .endbox .stats span{padding:7px 14px;border-radius:999px;background:rgba(255,255,255,.16);color:#fff4c2;font-size:17px;font-weight:800;text-shadow:0 1px 3px rgba(0,0,0,.5)}
#play .endbox button{appearance:none;border:0;margin-top:10px;border-radius:999px;padding:14px 38px;font:inherit;font-size:20px;font-weight:800;color:#fff;background:#ff5a5f;box-shadow:0 5px 0 #d93f45,0 10px 20px rgba(0,0,0,.3);cursor:pointer;pointer-events:auto}
#play .endwrap.lose .endbox button{background:#6c78d8;box-shadow:0 5px 0 #4d56a8,0 10px 20px rgba(0,0,0,.3)}
#play .endbox button:active{transform:translateY(3px);box-shadow:0 2px 0 #d93f45}
`;

const COLORS = ['#ff5a5f', '#ffd84d', '#3fa9f5', '#5fd17a', '#b07cff', '#ff8fc0', '#ffffff'];
const rnd = (a, b) => a + Math.random() * (b - a);

export function createEndScreen(hudRoot) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  const el = document.createElement('div');
  el.className = 'endwrap';
  el.innerHTML = '<div class="fx"></div><div class="endbox"><div class="stamp"></div><div class="stats"></div><button type="button"></button></div>';
  hudRoot.appendChild(el);
  el.addEventListener('beforexrselect', e => e.preventDefault()); // the button must not also fire the gun
  const fx = el.querySelector('.fx'), stampEl = el.querySelector('.stamp'), stats = el.querySelector('.stats'), btn = el.querySelector('button');

  function fill(kind) {
    fx.textContent = '';
    const add = (tag, css, cls) => { const n = document.createElement(tag); if (cls) n.className = cls; n.style.cssText = css; fx.appendChild(n); };
    if (kind === 'win') {
      for (let i = 0; i < 46; i++) {
        const c = COLORS[i % COLORS.length], round = i % 5 === 0 ? 'round' : '';
        add('i', `left:${rnd(0, 100).toFixed(1)}%;--s:${rnd(7, 13).toFixed(1)}px;--c:${c};--d:${rnd(3.2, 5.6).toFixed(2)}s;--w:${(-rnd(0, 5)).toFixed(2)}s;--x:${rnd(-60, 60).toFixed(0)}px;--r:${rnd(-540, 540).toFixed(0)}deg`, round);
      }
      for (let i = 0; i < 12; i++) add('b', `left:${rnd(4, 92).toFixed(1)}%;top:${rnd(6, 88).toFixed(1)}%;--s:${rnd(16, 34).toFixed(0)}px;--d:${rnd(1.8, 3.2).toFixed(2)}s;--w:${(-rnd(0, 3)).toFixed(2)}s`);
    } else {
      for (let i = 0; i < 16; i++) add('i', `left:${rnd(2, 98).toFixed(1)}%;--s:${rnd(4, 9).toFixed(1)}px;--d:${rnd(7, 12).toFixed(1)}s;--w:${(-rnd(0, 10)).toFixed(1)}s;--x:${rnd(-30, 30).toFixed(0)}px`);
    }
  }

  return {
    // opts: {stamp, stats: [string], button, onButton}
    show(kind, opts) {
      el.className = 'endwrap ' + kind;
      fill(kind);
      stampEl.textContent = opts.stamp || '';
      stampEl.classList.remove('pop');
      stats.textContent = '';
      for (const s of opts.stats || []) { const sp = document.createElement('span'); sp.textContent = s; stats.appendChild(sp); }
      btn.textContent = opts.button || 'Chơi lại';
      btn.onclick = e => { e.stopPropagation(); if (opts.onButton) opts.onButton(); };
      void el.offsetWidth; // restart the CSS animations
      stampEl.classList.add('pop');
      el.classList.add('on');
    },
    hide() { el.className = 'endwrap'; fx.textContent = ''; },
    get visible() { return el.classList.contains('on'); },
    dispose() { el.remove(); style.remove(); },
  };
}
