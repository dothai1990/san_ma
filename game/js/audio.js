// Tiny Web Audio synth for the MVP sounds. Every call is safe when audio is blocked or missing (never throws).
export function createAudio() {
  let ctx = null, master = null, dead = false;
  let lastGiggle = -9;

  // Needs a user gesture on most browsers; call unlock() from a tap / button, later calls just resume.
  function ensure() {
    if (dead) return null;
    try {
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) { dead = true; return null; }
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = 0.55;
        master.connect(ctx.destination);
      }
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      return ctx;
    } catch (e) { dead = true; return null; }
  }

  function out(pan) {
    if (pan && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      p.connect(master);
      return p;
    }
    return master;
  }

  // Frequency sweep f0 -> f1 with a quick attack and exponential decay.
  function tone(o) {
    const c = ensure(); if (!c) return;
    try {
      const t0 = c.currentTime + (o.delay || 0), dur = o.dur || 0.15, vol = o.vol ?? 0.25;
      const osc = c.createOscillator(), g = c.createGain();
      osc.type = o.type || 'sine';
      osc.frequency.setValueAtTime(o.f0, t0);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.f1 || o.f0), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol, t0 + Math.min(0.01, dur / 4));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g); g.connect(out(o.pan));
      osc.start(t0); osc.stop(t0 + dur + 0.03);
    } catch (e) { /* ignore */ }
  }

  // One shared 2 s white-noise buffer (built on first use); every noise() plays a slice of it.
  let noiseBuf = null;
  function noiseBuffer(c) {
    if (noiseBuf && noiseBuf.sampleRate === c.sampleRate) return noiseBuf;
    const n = Math.floor(c.sampleRate * 2);
    noiseBuf = c.createBuffer(1, n, c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    return noiseBuf;
  }

  // Filtered noise. o: dur, vol, filter (lowpass | bandpass | highpass), f0 -> f1 (filter sweep), q, attack (s; swell), delay, pan.
  // Envelope: attack (quick by default), then a linear fade to silence at the end.
  function noise(o) {
    const c = ensure(); if (!c) return;
    try {
      const t0 = c.currentTime + (o.delay || 0), dur = o.dur || 0.2, vol = o.vol ?? 0.2, att = Math.min(o.attack ?? 0.004, dur * 0.8);
      const src = c.createBufferSource(); src.buffer = noiseBuffer(c); src.loop = true;
      const f = c.createBiquadFilter(); f.type = o.filter || 'lowpass';
      if (o.q) f.Q.value = o.q;
      f.frequency.setValueAtTime(o.f0 || 2000, t0);
      f.frequency.exponentialRampToValueAtTime(Math.max(40, o.f1 || o.f0 || 2000), t0 + dur);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(vol, t0 + att);
      g.gain.linearRampToValueAtTime(0.0001, t0 + dur);
      src.connect(f); f.connect(g); g.connect(out(o.pan));
      src.start(t0, Math.random() * 1.5); src.stop(t0 + dur + 0.03);
    } catch (e) { /* ignore */ }
  }

  // YOU WIN: short brass fanfare, then ~3 s of applause (random claps), crowd "yay" swells and a few whistles. ~4 s in all.
  function winSound() {
    const horn = (f, at, d, v = 0.11) => { tone({ f0: f, f1: f * 1.004, dur: d, delay: at, type: 'sawtooth', vol: v }); tone({ f0: f * 2, f1: f * 2, dur: d, delay: at, type: 'square', vol: v * 0.3 }); };
    horn(392, 0, 0.13); horn(392, 0.16, 0.13); horn(392, 0.32, 0.13); horn(523, 0.5, 0.55, 0.14);
    horn(440, 1.1, 0.16); horn(523, 1.3, 0.16); horn(659, 1.5, 0.7, 0.14); horn(784, 1.5, 0.7, 0.1);
    // applause: many short bandpassed clicks at random times, busiest in the middle
    for (let i = 0; i < 90; i++) {
      const at = 0.7 + 3.2 * (Math.random() + Math.random()) / 2; // 0.7..3.9 s, busiest in the middle
      noise({ dur: 0.05 + Math.random() * 0.04, vol: 0.05 + Math.random() * 0.08, filter: 'bandpass', f0: 1200 + Math.random() * 2600, f1: 900 + Math.random() * 1500, q: 0.8, delay: at, pan: (Math.random() - 0.5) * 1.2 });
    }
    // crowd "yay": noise through a bandpass whose pitch rises, swelling in then out
    [[0.9, 1.3, 420, 1000], [1.5, 1.2, 520, 1250], [2.2, 1.4, 460, 1150]].forEach(([at, d, a, b]) => noise({ dur: d, vol: 0.17, filter: 'bandpass', f0: a, f1: b, q: 2.2, attack: d * 0.35, delay: at }));
    // whistles
    [[1.4, 1900, 2700], [2.4, 2100, 3000], [3.1, 1800, 2500]].forEach(([at, a, b]) => tone({ f0: a, f1: b, dur: 0.32, delay: at, type: 'sine', vol: 0.06 }));
  }

  // GAME OVER: slow descending minor phrase, soft sine / triangle with a small sag on the last note. ~2.6 s.
  function loseSound() {
    const note = (f, at, d, sag = 1) => { tone({ f0: f, f1: f * sag, dur: d, delay: at, type: 'triangle', vol: 0.14 }); tone({ f0: f / 2, f1: f / 2 * sag, dur: d, delay: at, type: 'sine', vol: 0.08 }); };
    note(523, 0, 0.42); note(494, 0.5, 0.42); note(466, 1.0, 0.42); note(440, 1.5, 1.1, 0.93);
  }

  return {
    unlock: ensure,
    fire() { tone({ f0: 1100, f1: 260, dur: 0.12, type: 'sawtooth', vol: 0.12 }); tone({ f0: 1800, f1: 600, dur: 0.07, type: 'sine', vol: 0.12 }); },
    hit() { tone({ f0: 420, f1: 140, dur: 0.1, type: 'square', vol: 0.1 }); noise({ dur: 0.08, vol: 0.12, f0: 3000, f1: 800 }); },
    poof() { noise({ dur: 0.55, vol: 0.3, f0: 2600, f1: 120 }); tone({ f0: 520, f1: 70, dur: 0.4, type: 'sine', vol: 0.3 }); tone({ f0: 900, f1: 1500, dur: 0.12, delay: 0.02, type: 'triangle', vol: 0.12 }); },
    hurt() { tone({ f0: 200, f1: 60, dur: 0.3, type: 'square', vol: 0.22 }); noise({ dur: 0.25, vol: 0.18, f0: 900, f1: 200 }); },
    // pan = -1 (left) .. 1 (right): the giggle comes from where the ghost will appear
    giggle(pan) {
      const now = performance.now() / 1000;
      if (now - lastGiggle < 0.4) return;
      lastGiggle = now;
      const seq = [780, 980, 820, 1040, 900];
      seq.forEach((f, i) => tone({ f0: f, f1: f * (i % 2 ? 0.9 : 1.12), dur: 0.09, delay: i * 0.1, type: 'triangle', vol: 0.14, pan }));
    },
    clear() { [523, 659, 784, 1047].forEach((f, i) => tone({ f0: f, f1: f * 1.01, dur: 0.22, delay: i * 0.1, type: 'triangle', vol: 0.2 })); },
    recharge() { tone({ f0: 260, f1: 1300, dur: 0.95, type: 'sine', vol: 0.07 }); },
    click() { tone({ f0: 300, f1: 200, dur: 0.04, type: 'square', vol: 0.05 }); },
    roar() { tone({ f0: 140, f1: 55, dur: 0.7, type: 'sawtooth', vol: 0.25 }); noise({ dur: 0.6, vol: 0.2, f0: 700, f1: 90 }); },
    stomp() { tone({ f0: 90, f1: 40, dur: 0.3, type: 'sine', vol: 0.35 }); noise({ dur: 0.2, vol: 0.18, f0: 400, f1: 60 }); },
    pop() { tone({ f0: 900, f1: 1700, dur: 0.07, type: 'triangle', vol: 0.1 }); },
    win: winSound,
    lose: loseSound,
  };
}
