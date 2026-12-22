// Game state machine. play (area 1..5) -> clear (CLEAR stamp) -> go (GO blinks until a NEW area) -> next area ... -> boss hook.
// Player HP 0 at any time -> lose card. Owns hud / gun / spawner / area / steps and the ghost list.
// Bosses (boss.js) plug in through: game.addTargetSource, game.damagePlayer, game.hooks.startBoss, game.onReset, game.win. End screens: endscreen.js.
import { createHud } from './hud.js';
import { createGun } from './gun.js';
import { createSpawner, AREA_CFG } from './spawner.js';
import { createArea } from './area.js';
import { createSteps } from './steps.js';
import { createEndScreen } from './endscreen.js';
import { startBoss } from './boss.js';

export const PLAYER_HP = 100, AREAS = 5;
const CLEAR_SECONDS = 1.2, NEED_STEPS = 4, NEW_AREA_DIST = 2;
const TRACK_HINT = 'Cầm máy chậm lại một chút.', STAIRS_HINT = 'Đứng yên một chút.';
const FAST_HINT = 'Đi chậm lại một chút.', WALK_HINT = 'Đi bộ vài bước tới trước.'; // light mode
const NO_POINTS = []; // locate() input outside the play state (no per-frame array)

export function createGame({ world, hudEl, audio, startHp = PLAYER_HP }) {
  const log = (...a) => console.log('[game] t=' + world.time.toFixed(2), ...a); // read by the headless test runs
  const hud = createHud(world, hudEl);
  const endScreen = createEndScreen(hud.root);
  const resetFns = []; // boss cleanup etc.: run on lose and on restart
  const area = createArea();
  const steps = createSteps(world);
  const light = world.mode === 'light' ? world.light : null; // light mode: new areas come from the walk check (walk.js), not from positions
  if (light && light.walk.source !== 'sim') steps.onFootfall = () => light.walk.onStep('web');
  const ghosts = [];
  const sources = [() => ghosts]; // target lists the gun aims at (step 5 adds boss parts + projectiles)
  const targets = [];
  const points = [];
  let firstRun = true, clearUntil = 0, goMark = null, caught = 0, totalCaught = 0, runStart = 0, offInput = null, loseQueued = false;

  const game = {
    world, hud, area, steps, ghosts, audio,
    state: 'idle', // idle | play | clear | go | boss | win | lose
    areaIdx: 0, hp: startHp,
    boss: null, // set by boss.js while a boss fight exists
    hooks: { startBoss }, // after area 5: boss.js picks a boss (?boss=id forces one)
  };

  function getTargets() {
    targets.length = 0;
    for (const s of sources) for (const t of s()) targets.push(t);
    return targets;
  }
  const gun = createGun({ world, hud, audio, getTargets });
  game.gun = gun;

  const ghostCtx = {
    scene: world.scene, world, floor: world.floor, hud, audio,
    hurtPlayer: (n, g) => game.damagePlayer(n, g),
  };
  const spawner = createSpawner({ world, floor: world.floor, hud, audio, ghostCtx, onSpawn: g => { ghosts.push(g); log('spawn', g.name, g.rare ? '(hiem)' : '', 'dist', Math.hypot(g.pos.x - world.getViewer().position.x, g.pos.z - world.getViewer().position.z).toFixed(2)); } });
  game.spawner = spawner;
  game.ghostCtx = ghostCtx; // perf.js (test aid) builds ghosts with it

  // ---- public hooks
  game.addTargetSource = fn => { sources.push(fn); return () => { const i = sources.indexOf(fn); if (i >= 0) sources.splice(i, 1); }; };

  game.damagePlayer = (n) => {
    if (game.state === 'lose' || game.state === 'win' || game.hp <= 0) return;
    game.hp = Math.max(0, game.hp - n);
    hud.setHp(game.hp / PLAYER_HP);
    hud.flash();
    audio.hurt();
    log('hurt', n, 'hp', game.hp);
    // Death is deferred to the end of the game frame: lose() empties `ghosts` and would break the ghost loop that called us.
    if (game.hp <= 0) loseQueued = true;
  };

  game.onReset = fn => { resetFns.push(fn); };
  const runReset = () => { const fns = resetFns.splice(0); for (const f of fns) f(); };

  game.startBoss = () => { game.state = 'boss'; log('boss hook'); game.hooks.startBoss(game); };

  // test aid (?bossnow=1): skip the 5 areas
  game.skipToBoss = () => {
    spawner.clear(); clearGhosts();
    hud.hideStamp();
    game.areaIdx = AREAS;
    game.startBoss();
  };

  const stats = () => [`Bắt được ${totalCaught} ma`, `Thời gian ${fmtTime(world.time - runStart)}`];
  function fmtTime(s) {
    const m = Math.floor(s / 60), r = Math.floor(s % 60);
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  // Headless tests wait for this line (see game/README.md): exactly one per run.
  function runDone(result) { console.log(`RUN DONE frames=${world.frames} t=${world.time.toFixed(1)} result=${result}`); }

  game.lose = () => {
    if (game.state === 'lose') return;
    loseQueued = false;
    game.state = 'lose';
    log('lose');
    spawner.clear();
    clearGhosts();
    runReset();
    hud.hideStamp(); hud.setNotice('');
    gun.enabled = false;
    audio.lose();
    endScreen.show('lose', { stamp: 'GAME OVER', stats: [], button: 'Chơi lại', onButton: () => game.restart() });
    runDone('lose');
  };

  game.win = () => {
    if (game.state === 'win' || game.state === 'lose') return;
    game.state = 'win';
    totalCaught++; // the boss counts too
    log('win', 'caught', totalCaught, 'time', (world.time - runStart).toFixed(1));
    gun.enabled = false;
    hud.hideStamp(); hud.setNotice(''); hud.dim(0); hud.bossCard(null); hud.shake(0);
    world.shakeAmp = 0;
    audio.win();
    endScreen.show('win', { stamp: 'YOU WIN', stats: stats(), button: 'Chơi lại', onButton: () => game.restart() });
    runDone('win');
  };

  game.restart = () => {
    spawner.clear();
    clearGhosts();
    runReset();
    loseQueued = false;
    endScreen.hide();
    hud.clearLayer();
    hud.hideCard(); hud.hideStamp(); hud.setNotice(''); hud.dim(0); hud.bossCard(null); hud.shake(0);
    world.shakeAmp = 0;
    area.reset();
    game.hp = firstRun ? startHp : PLAYER_HP; firstRun = false; hud.setHp(game.hp / PLAYER_HP);
    totalCaught = 0; runStart = world.time;
    gun.enabled = true; gun.reset();
    startArea(1);
  };

  game.start = () => {
    if (!offInput) offInput = gun.bindInput();
    game.restart();
  };

  game.dispose = () => {
    runReset();
    endScreen.dispose();
    if (offInput) offInput();
    spawner.dispose();
    clearGhosts();
    gun.dispose();
    steps.dispose();
    hud.dispose();
    offReset();
    off();
  };

  // ---- flow
  function clearGhosts() { for (const g of ghosts) g.dispose(); ghosts.length = 0; }

  function startArea(i) {
    game.areaIdx = i; game.state = 'play'; caught = 0;
    hud.hideStamp();
    hud.setArea(`Khu ${i} · còn ${AREA_CFG[i].ghosts}`);
    spawner.startArea(world.time, i);
    log('area', i, 'start');
  }

  function areaDone(t) {
    area.commit();
    audio.clear();
    hud.stamp('CLEAR', { ms: CLEAR_SECONDS * 1000 });
    game.state = 'clear'; clearUntil = t + CLEAR_SECONDS;
    log('area', game.areaIdx, 'CLEAR (cleared cells:', area.cleared.size + ')');
  }

  function enterGo() {
    game.state = 'go';
    hud.stamp('GO', { blink: true });
    goMark = steps.mark();
    if (light) light.walk.begin();
    log('GO shown');
  }

  // AR reference space reset: the old coordinates mean nothing. Cleared zones go; the area counter stays (world.js already cleared the floor).
  const offReset = world.onReferenceReset(() => { area.clearZones(); log('reference reset: cleared zones dropped, still area', game.areaIdx); });

  // One short hint line, by priority: tracking lost > stairs pause > "aim at the floor" (spawner / boss).
  function noticeText() {
    if (!world.tracking.ok) return world.tracking.everOk ? TRACK_HINT : '';
    if (world.guard.ext) return FAST_HINT;
    if (world.guard.stairs) return STAIRS_HINT;
    if (light && game.state === 'go') return WALK_HINT;
    if (game.state === 'play' && spawner.hint) return spawner.hint;
    if (game.boss && game.boss.hint) return game.boss.hint;
    return '';
  }

  let nextBeat = world.time + 20;
  const off = world.onFrame((dt, t) => {
    const v = world.getViewer();
    if (t >= nextBeat) { nextBeat += 20; log('beat', game.state, 'area', game.areaIdx, 'hp', game.hp, 'ghosts', ghosts.length); }
    steps.update(dt);
    gun.update(dt, t);
    hud.tick(dt);

    points.length = 0;
    for (let i = ghosts.length - 1; i >= 0; i--) {
      const g = ghosts[i];
      if (!g) continue; // list may shrink inside a callback
      g.update(dt, t);
      if (g.hp <= 0 && !g.counted) {
        g.counted = true; caught++; totalCaught++;
        hud.setArea(`Khu ${game.areaIdx} · còn ${Math.max(0, spawner.total - caught)}`);
        log('caught', g.name, caught + '/' + spawner.total);
      }
      if (g.done) { g.dispose(); ghosts.splice(i, 1); continue; }
      if (g.hp > 0) points.push(g.locatePos);
    }
    hud.setNotice(noticeText());

    switch (game.state) {
      case 'play':
        if (!world.paused && world.tracking.everOk) area.track(v.position, world.floor.level); // only with a valid pose; cells store the FLOOR level
        spawner.update(dt, t, ghosts);
        if (spawner.spawned >= spawner.total && ghosts.every(g => g.vanished)) areaDone(t);
        break;
      case 'clear':
        spawner.update(dt, t, ghosts); // keeps portals animating
        if (t >= clearUntil) { if (game.areaIdx >= AREAS) game.startBoss(); else enterGo(); }
        break;
      case 'go':
        // New area = >= 2 m outside every cleared zone AND real steps since GO appeared
        if (light) { if (!world.paused && light.walk.passed()) { light.walk.end(); startArea(game.areaIdx + 1); } }
        else if (!world.paused && area.isNew(v.position, NEW_AREA_DIST, world.floor.level) && steps.since(goMark) >= NEED_STEPS) startArea(game.areaIdx + 1);
        break;
      default: break;
    }
    hud.locate(game.state === 'play' ? points : NO_POINTS, t, dt);
    if (loseQueued) game.lose();
  });

  return game;
}
