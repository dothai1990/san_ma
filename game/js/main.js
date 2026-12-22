// Entry: start screen -> AR session (or simulator) -> shared world + game. URL params (see game/README.md):
// ?sim=1 simulator, &autostart=1 skip the button (sim only), &debug=1 draw seen floor, &auto=1 test bot (sim only),
// &seed=N deterministic Math.random, &boss=goi|dongho|baitap|dua|choi force a boss, &bossnow=1 start at the boss, &hp=N start HP, &nofire=1 bot never shoots (lose run), &speed=K time scale, &ff=N logic steps per frame (fast headless runs), &freeze=T stop time at T seconds (screenshots), &lift=T / &trackloss=T fake stairs / lost tracking in the simulator (pause guard tests), &warmup=0 skip the shader warm-up, &simfloor=rect|rays|none &floorofs=H &headh=H phone mimic (sim.js), &debug=1 also shows the debug panel (long press on the HP bar toggles it on the phone).
import { createWorld } from './world.js';
import { arSupported, startAR } from './xr.js';
import { createSim } from './sim.js';
import { createFloorDebug } from './floor.js';
import { createAudio } from './audio.js';
import { createGame } from './game.js';
import { createAutopilot } from './autopilot.js';
import { warmUp } from './warmup.js';
import { createDebugPanel, perfLines } from './debug.js';
import { setQuality } from './characters.js';

const q = new URLSearchParams(location.search);
const $ = id => document.getElementById(id);
// ?seed=N: replace Math.random with a small seeded generator (mulberry32) so test runs repeat.
const seed = parseInt(q.get('seed') || '', 10);
if (!Number.isNaN(seed)) {
  let a = seed >>> 0;
  Math.random = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const startEl = $('start'), hudEl = $('hud'), goBtn = $('go'), simBtn = $('sim'), noteEl = $('note'), hintEl = $('hint');

const audio = createAudio();
let world = null, game = null, sim = null, running = false, dbgPanel = null;

function ensureWorld(isSim) {
  if (!world) {
    world = createWorld({ container: $('stage'), isSim }); // isSim picks antialias / pixel ratio at renderer creation
    window.world = world; // handy in the console / for later modules
    world.timeScale = Math.max(0.1, parseFloat(q.get('speed') || '1') || 1);
    world.logShots = q.get('logshots') === '1';
    world.ff = parseInt(q.get('ff') || '0', 10) || 0;
    world.freezeAt = parseFloat(q.get('freeze') || '0') || 0;
    // ?perflog=1: one [perf] console line every 2 s (headless measuring: calls / triangles / programs are exact, fps is relative)
    if (q.get('perflog') === '1') world.perfLog = () => console.log('[perf] t=' + world.time.toFixed(0) + ' ' + perfLines(world, window.game).join(' | '));
    if (q.get('debug') === '1') {
      const dbg = createFloorDebug(world.scene, world.floor);
      world.onFrame(() => dbg.update());
    }
  }
  return world;
}

function setHint(text) { hintEl.textContent = text; hintEl.classList.toggle('off', !text); }

function enterGame() {
  startEl.hidden = true;
  hudEl.hidden = false;
  running = true;
}

function leaveGame() {
  running = false;
  if (dbgPanel) { dbgPanel.dispose(); dbgPanel = null; }
  if (game) { game.dispose(); game = null; }
  world.floor.clear();
  hudEl.hidden = true;
  startEl.hidden = false;
  goBtn.disabled = false;
}

// Measuring aids (perf.js): only loaded when a param asks for them.
function testAids(w) {
  if (q.get('perfghosts')) import('./perf.js').then(m => m.perfGhosts(w, game, q.get('perfghosts').split(',')));
  if (q.get('perfsweep') === '1') import('./perf.js').then(m => m.perfSweep(w));
}

async function runSim() {
  const w = ensureWorld(true);
  w.isSim = true;
  if (!sim) sim = createSim(w);
  enterGame();
  const touch = matchMedia('(pointer: coarse)').matches;
  setHint(touch ? 'Kéo để nhìn quanh. Chạm để bắn.' : 'Kéo chuột để nhìn, W A S D để đi, bấm để bắn.');
  setTimeout(() => setHint(''), 7000);
  const hp = parseInt(q.get('hp') || '', 10);
  game = createGame({ world: w, hudEl, audio, startHp: hp > 0 ? Math.min(100, hp) : 100 });
  window.game = game;
  dbgPanel = createDebugPanel({ world: w, game, visible: q.get('debug') === '1' });
  game.start();
  testAids(w);
  if (q.get('bossnow') === '1') game.skipToBoss();
  if (q.get('auto') === '1') {
    const bot = createAutopilot({ world: w, sim, game, nofire: q.get('nofire') === '1' });
    w.onFrame(dt => { if (game) bot.update(dt); });
  }
}

async function runAR() {
  const w = ensureWorld(false);
  w.isSim = false;
  hudEl.hidden = false; // the overlay root has to be visible when the session starts
  try {
    await startAR(w, hudEl, leaveGame);
  } catch (e) {
    console.warn('AR failed', e);
    hudEl.hidden = true;
    throw e;
  }
  enterGame();
  setHint('Cầm máy nhìn quanh. Ma sắp hiện ra.');
  game = createGame({ world: w, hudEl, audio });
  window.game = game;
  dbgPanel = createDebugPanel({ world: w, game, visible: q.get('debug') === '1' }); // long press on the HP bar toggles it
  game.start();
  setTimeout(() => { setHint('Chạm để bắn.'); setTimeout(() => setHint(''), 5000); }, 4000);
}

async function run(mode) {
  audio.unlock(); // browsers allow audio only after a tap
  goBtn.disabled = true;
  simBtn.disabled = true;
  try {
    if (mode === 'ar') await runAR(); else await runSim();
  } catch (e) {
    noteEl.textContent = 'Không mở được AR. Bật quyền camera rồi thử lại.';
    simBtn.hidden = false;
    goBtn.textContent = 'Thử lại';
    goBtn.disabled = false;
  }
  simBtn.disabled = false;
}

async function init() {
  const forceSim = q.get('sim') === '1';
  ensureWorld(); // the renderer exists from the start screen on, so the shaders can be compiled while the player reads it
  const ar = !forceSim && await arSupported();
  // Quality profile (characters.setQuality): 'mobile' is the default in AR, 'full' (design look) in the simulator; ?q=mobile|mobilebump|full overrides.
  // It must be decided before anything is built, so the warm-up compiles the same materials the game will use.
  const want = q.get('q'), quality = want === 'mobile' || want === 'mobilebump' || want === 'full' ? want : (ar ? 'mobile' : 'full');
  setQuality(quality);
  world.quality = quality;
  // Warm-up draws Math.random, so seeded / autostart test runs skip it (keeps them repeatable); ?warmup=1 forces it.
  const isTest = !Number.isNaN(seed) || q.get('autostart') === '1';
  if (q.get('warmup') === '1' || (!isTest && q.get('warmup') !== '0')) warmUp(world).catch(e => console.warn('[warmup] failed', e));
  if (!ar && !forceSim) {
    noteEl.textContent = 'Máy này chưa hỗ trợ AR.';
    goBtn.textContent = 'Chơi thử';
  }
  goBtn.onclick = () => run(ar ? 'ar' : 'sim');
  simBtn.onclick = () => run('sim');
  if (q.get('autostart') === '1' && !ar) run('sim');
}

init();
