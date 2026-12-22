// On-device debug panel. The APK opens a fixed URL (no ?debug=1), so a long press (~1.5 s) on the HP bar area toggles it.
// Shows the numbers that explain "no ghost appears": session / tracking flags, hit-test rates, floor level, seen cells,
// spawn counters (air / floor) and why floor spots were rejected. Also starts visible with ?debug=1.

const HOLD_MS = 1500, REFRESH_MS = 300;

const CSS = `
#play .dbgzone{position:absolute;left:0;top:0;width:max(160px,calc(env(safe-area-inset-left) + 160px));height:max(46px,calc(env(safe-area-inset-top) + 46px));pointer-events:auto;touch-action:none;z-index:30}
#play .dbgpanel{position:absolute;left:max(8px,env(safe-area-inset-left));top:max(52px,calc(env(safe-area-inset-top) + 40px));max-width:calc(100% - 16px);margin:0;padding:6px 8px;border-radius:8px;background:rgba(0,0,0,.72);color:#d8ffd8;font:11px/1.35 ui-monospace,Menlo,Consolas,monospace;white-space:pre-wrap;pointer-events:none;z-index:29;display:none}
`;

const n2 = v => (Number.isFinite(v) ? v.toFixed(2) : '-');

// Two short lines: speed (fps avg + worst frame over the last 2 s) and load (draw calls, triangles, programs, live ghosts / projectiles).
export function perfLines(world, game) {
  const P = world.perf;
  let ghosts = 0;
  if (game) for (const g of game.ghosts) if (g.hp > 0) ghosts++;
  const proj = game && game.boss ? game.boss.projectiles.length : 0;
  return [
    `FPS ${P.fps.toFixed(0)} avg ${P.avgMs.toFixed(1)}ms worst ${P.worst.toFixed(0)}ms q=${world.quality}`,
    `calls ${P.calls} tris ${(P.tris / 1000).toFixed(1)}k prog ${P.programs} geo ${P.geos} tex ${P.texs} ghosts ${ghosts} proj ${proj}`,
  ];
}

export function createDebugPanel({ world, game, visible = false }) {
  const root = game.hud.root;
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  const zone = document.createElement('div');
  zone.className = 'dbgzone';
  const panel = document.createElement('pre');
  panel.className = 'dbgpanel';
  root.appendChild(zone);
  root.appendChild(panel);

  let on = false, timer = 0, tick = 0;
  let prev = { t: performance.now(), total: 0, horiz: 0 }, rate = { total: 0, horiz: 0 };

  function render() {
    const f = world.floor, d = world.diag || {}, h = f.hits, sp = game.spawner.stats, now = performance.now();
    if (now - prev.t >= 900) {
      const dt = (now - prev.t) / 1000;
      rate = { total: (h.total - prev.total) / dt, horiz: (h.horiz - prev.horiz) / dt };
      prev = { t: now, total: h.total, horiz: h.horiz };
    }
    const v = world.getViewer().position, fr = f.reject, b = game.boss;
    const lines = [
      ...perfLines(world, game),
      `xr ${d.mode || '?'} / ${d.refType || '-'}  t=${world.time.toFixed(0)}s`,
      `feat ${d.features || '-'}`,
      `track ok=${+world.tracking.ok} emu=${+!!d.emulated} stuck=${+!!d.emulatedStuck} nopose=${d.noPoseFrames || 0}/${d.frames || 0}`,
      `hit-src ${d.sources ?? "-"}/${d.rays ?? "-"}${d.hitStopped ? " STOP(floor ok)" : ""}  hit/s ${rate.total.toFixed(0)} horiz/s ${rate.horiz.toFixed(0)}${h.loose ? ' LOOSE' : ''}`,
      `hits ${h.total} horiz ${h.horiz} lastY ${n2(h.lastY)}`,
      `head y ${n2(v.y)} (start ${n2(d.headY0)})`,
      `floor lvl ${n2(f.level)} known=${+f.levelKnown} votes=${f.votes}`,
      `cells seen=${f.count} safe=${f.safeCount()}`,
      `spawn air=${sp.air} floor=${sp.floor}  ${game.state} a${game.areaIdx}`,
      `last ${sp.last}`,
      `floor rej unseen=${fr.unseen} h=${fr.height} path=${fr.path}`,
      `       dist=${sp.rej.distance} cone=${sp.rej.cone}`,
    ];
    if (world.mode === 'light' && world.light) {
      const L = world.light, wk = L.walk, V = L.diag;
      lines.length = 0;
      lines.push(...perfLines(world, game),
        `mode=light t=${world.time.toFixed(0)}s  ${game.state} a${game.areaIdx}`,
        `orient ${V.orientSrc} ev=${V.orientEvents}/${V.absEvents}`,
        `steps src=${wk.source} since GO=${wk.stepsSince} total=${wk.total}`,
        `rhythm ok=${+wk.rhythmOk} run=${wk.runSteps} ${wk.runDur.toFixed(1)}s ${wk.runRate.toFixed(2)}/s fast=${+wk.fast}`,
        `visual fwd=${wk.visRate.toFixed(2)}/s score=${wk.visScore.toFixed(1)} ok=${+wk.visOk} poor=${+wk.poor} tex=${(1 - wk.texFrac).toFixed(2)}`,
        `pass=${+wk.passed()}  spawn air=${sp.air}`);
    }
    if (b) lines.push(`boss ${b.state} floating=${+!!b.floating}`);
    panel.textContent = lines.join('\n');
  }

  function set(v) {
    on = v;
    panel.style.display = on ? 'block' : 'none';
    clearInterval(tick);
    if (on) { render(); tick = setInterval(render, REFRESH_MS); }
  }

  // Long press on the HP bar area. The zone also swallows the XR 'select' so a press there never fires the gun.
  const stop = () => { clearTimeout(timer); timer = 0; };
  const down = e => { e.preventDefault(); stop(); timer = setTimeout(() => { timer = 0; set(!on); }, HOLD_MS); };
  zone.addEventListener('beforexrselect', e => e.preventDefault());
  zone.addEventListener('pointerdown', down);
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) zone.addEventListener(ev, stop);
  zone.addEventListener('contextmenu', e => e.preventDefault());

  if (visible) set(true);
  return {
    toggle: () => set(!on),
    get visible() { return on; },
    dispose() { stop(); clearInterval(tick); zone.remove(); panel.remove(); style.remove(); },
  };
}
