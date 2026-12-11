/* Gapline · js/audio.js
   All sound is synthesised with Web Audio: no files to load.
   Engine and wind follow your speed; the music adds layers as you go faster (kick, bass, hats, claps, arpeggio). */
let ctx = null, master, sfx, musicBus, engine = null, noiseBuf = null;
let musicOn = false, step = 0, nextTime = 0, intensity = 0, timer = 0;

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain(); master.connect(ctx.destination);
  const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
  comp.connect(master);
  sfx = ctx.createGain(); sfx.connect(comp);
  musicBus = ctx.createGain(); musicBus.connect(comp);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  timer = setInterval(scheduleMusic, 25);
}
export function setVolumes(sfxVol, musicVol) {
  if (!ctx) return;
  sfx.gain.value = sfxVol; musicBus.gain.value = musicVol * 0.55;
}
function noise() { const n = ctx.createBufferSource(); n.buffer = noiseBuf; n.loop = true; return n; }

/* ---------- car: engine, tyres, road, wind and rail scrape, driven every frame ----------
   Engine: three detuned oscillators (fundamental, sub-octave, second harmonic) through a soft-clip waveshaper
   and a throttle-controlled low-pass. RPM follows a six-speed gearbox; each upshift dips the revs,
   and lifting off at high revs gives a turbo blow-off and a few exhaust crackles. */
const GEARS = [0, 0.16, 0.3, 0.45, 0.6, 0.78, 1.01];   // top of each gear as a fraction of top speed
let gearNow = 1, lastGas = 0, crackleUntil = 0;
function softClip(amount) {
  const n = 1024, curve = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; curve[i] = Math.tanh(x * amount) / Math.tanh(amount); }
  return curve;
}
export function startEngine() {
  if (!ctx || engine) return;
  const t = ctx.currentTime;
  const mk = (type, det) => { const o = ctx.createOscillator(); o.type = type; o.detune.value = det; o.start(t); return o; };
  const o1 = mk('sawtooth', 0), o2 = mk('square', -1200 + 6), o3 = mk('sawtooth', 1200 - 8);
  const g1 = ctx.createGain(), g2 = ctx.createGain(), g3 = ctx.createGain();
  g1.gain.value = 0.5; g2.gain.value = 0.45; g3.gain.value = 0.18;
  const shaper = ctx.createWaveShaper(); shaper.curve = softClip(2.5); shaper.oversample = '2x';
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 2.5;
  const body = ctx.createBiquadFilter(); body.type = 'peaking'; body.frequency.value = 180; body.gain.value = 6; body.Q.value = 1;
  const g = ctx.createGain(); g.gain.value = 0;
  o1.connect(g1); o2.connect(g2); o3.connect(g3);
  for (const x of [g1, g2, g3]) x.connect(shaper);
  shaper.connect(lp); lp.connect(body); body.connect(g); g.connect(sfx);
  const loop = (freq, q, type = 'bandpass') => { const n = noise(), f = ctx.createBiquadFilter(), gg = ctx.createGain(); f.type = type; f.frequency.value = freq; f.Q.value = q; gg.gain.value = 0; n.connect(f); f.connect(gg); gg.connect(sfx); n.start(t); return { f, g: gg, n }; };
  const windN = loop(800, 0.6), scrapeN = loop(2600, 2), tyre = loop(1700, 9), roar = loop(220, 0.8, 'lowpass');
  engine = { o: [o1, o2, o3], lp, g, wind: windN, scrape: scrapeN, tyre, roar };
}
export function stopEngine() {
  if (!engine) return;
  const t = ctx.currentTime, e = engine; engine = null;
  for (const p of [e.g.gain, e.wind.g.gain, e.scrape.g.gain, e.tyre.g.gain, e.roar.g.gain]) p.setTargetAtTime(0, t, 0.05);
  setTimeout(() => { try { e.o.forEach(o => o.stop()); [e.wind, e.scrape, e.tyre, e.roar].forEach(x => x.n.stop()); } catch (_) { /* already stopped */ } }, 400);
}
/* speed01: 0..1 of top speed; gas 0..1; scrape 0..1; slip 0..1 (tyres sliding) */
export function updateEngine(speed01, gas, scrape, slip = 0) {
  if (!engine) return;
  const t = ctx.currentTime;
  let g = 1; while (g < GEARS.length - 1 && speed01 > GEARS[g]) g++;
  if (g > gearNow && gas > 0.3) { engine.g.gain.setTargetAtTime(0.03, t, 0.01); engine.g.gain.setTargetAtTime(0.1, t + 0.09, 0.05); }   // shift cut
  gearNow = g;
  const lo = GEARS[g - 1], hi = GEARS[g], inGear = Math.max(0, Math.min(1, (speed01 - lo) / (hi - lo)));
  const rpm = 0.28 + inGear * 0.68 + (gas > 0 ? 0.04 : 0);                    // 0..1 of the rev range
  const f = 38 + rpm * 120;
  engine.o.forEach(o => o.frequency.setTargetAtTime(f, t, 0.025));
  engine.lp.frequency.setTargetAtTime(350 + gas * 1600 + rpm * 1400, t, 0.04);
  engine.g.gain.setTargetAtTime(0.055 + gas * 0.06 + rpm * 0.02, t, 0.05);
  // Lift-off at high revs: blow-off and crackles.
  if (lastGas > 0.5 && gas < 0.2 && rpm > 0.6) { blowOff(); crackleUntil = t + 0.9; }
  if (t < crackleUntil && Math.random() < 0.18) crackle();
  lastGas = gas;
  engine.wind.g.gain.setTargetAtTime(speed01 * speed01 * 0.22, t, 0.1);
  engine.wind.f.frequency.setTargetAtTime(500 + speed01 * 1500, t, 0.1);
  engine.roar.g.gain.setTargetAtTime(speed01 * 0.16, t, 0.1);
  engine.roar.f.frequency.setTargetAtTime(120 + speed01 * 380, t, 0.1);
  engine.scrape.g.gain.setTargetAtTime(scrape * 0.35, t, 0.02);
  engine.tyre.g.gain.setTargetAtTime(Math.min(0.3, slip * slip * 0.35), t, 0.03);
  engine.tyre.f.frequency.setTargetAtTime(1500 + slip * 600 + Math.random() * 80, t, 0.02);
}
export function gear() { return gearNow; }
function blowOff() {
  const t = ctx.currentTime, n = noise(), hp = ctx.createBiquadFilter(), g = ctx.createGain();
  hp.type = 'bandpass'; hp.Q.value = 1.2; hp.frequency.setValueAtTime(3500, t); hp.frequency.exponentialRampToValueAtTime(1200, t + 0.35);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
  n.connect(hp); hp.connect(g); g.connect(sfx); n.start(t); n.stop(t + 0.4);
}
function crackle() {
  const t = ctx.currentTime, n = noise(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
  bp.type = 'bandpass'; bp.frequency.value = 400 + Math.random() * 900; bp.Q.value = 3;
  g.gain.setValueAtTime(0.25 + Math.random() * 0.2, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
  n.connect(bp); bp.connect(g); g.connect(sfx); n.start(t); n.stop(t + 0.05);
}
function panned(pan) { const p = ctx.createStereoPanner ? ctx.createStereoPanner() : null; if (p) { p.pan.value = Math.max(-1, Math.min(1, pan)); p.connect(sfx); return p; } return sfx; }

/* ---------- impacts ---------- */
/* Metal impact, scaled by strength (0..1). side: -1 left, 1 right, 0 centre. Big hits add breaking glass. */
export function impact(strength = 0.5, side = 0) {
  if (!ctx) return;
  const t = ctx.currentTime, out = panned(side * 0.6), st = Math.max(0.1, Math.min(1, strength));
  // low thump
  const o = ctx.createOscillator(), og = ctx.createGain();
  o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(32, t + 0.25);
  og.gain.setValueAtTime(0.4 + st * 0.6, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
  o.connect(og); og.connect(out); o.start(t); o.stop(t + 0.32);
  // crunch
  const n = noise(), bp = ctx.createBiquadFilter(), ng = ctx.createGain();
  bp.type = 'bandpass'; bp.Q.value = 0.9; bp.frequency.setValueAtTime(2200, t); bp.frequency.exponentialRampToValueAtTime(500, t + 0.3 + st * 0.4);
  ng.gain.setValueAtTime(0.3 + st * 0.6, t); ng.gain.exponentialRampToValueAtTime(0.001, t + 0.25 + st * 0.5);
  n.connect(bp); bp.connect(ng); ng.connect(out); n.start(t); n.stop(t + 0.8);
  // panel ring: inharmonic partials of a struck sheet of metal
  for (const [f, a] of [[233, 1], [347, 0.7], [521, 0.5], [796, 0.35]]) {
    const m = ctx.createOscillator(), mg = ctx.createGain();
    m.type = 'triangle'; m.frequency.value = f * (0.9 + Math.random() * 0.2);
    mg.gain.setValueAtTime(0.05 * a * (0.4 + st), t); mg.gain.exponentialRampToValueAtTime(0.0001, t + 0.3 + st * 0.6);
    m.connect(mg); mg.connect(out); m.start(t); m.stop(t + 1);
  }
  // breaking glass on big hits
  if (st > 0.6) for (let i = 0; i < 9; i++) {
    const at = t + 0.03 + Math.random() * 0.35, m = ctx.createOscillator(), mg = ctx.createGain();
    m.type = 'sine'; m.frequency.value = 2500 + Math.random() * 4500;
    mg.gain.setValueAtTime(0.0001, at); mg.gain.exponentialRampToValueAtTime(0.05, at + 0.003); mg.gain.exponentialRampToValueAtTime(0.0001, at + 0.12);
    m.connect(mg); mg.connect(out); m.start(at); m.stop(at + 0.15);
  }
}
export function crash() { impact(1, 0); }
/* Something soft landing on the windscreen. */
export function splat() {
  if (!ctx) return;
  const t = ctx.currentTime, n = noise(), lp = ctx.createBiquadFilter(), g = ctx.createGain();
  lp.type = 'lowpass'; lp.frequency.setValueAtTime(1400, t); lp.frequency.exponentialRampToValueAtTime(200, t + 0.12);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
  n.connect(lp); lp.connect(g); g.connect(sfx); n.start(t); n.stop(t + 0.2);
  const o = ctx.createOscillator(), og = ctx.createGain();
  o.frequency.setValueAtTime(180, t); o.frequency.exponentialRampToValueAtTime(70, t + 0.08);
  og.gain.setValueAtTime(0.25, t); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
  o.connect(og); og.connect(sfx); o.start(t); o.stop(t + 0.12);
}
export function bump(strength = 0.5, side = 0) { impact(strength * 0.7, side); }
/* A vehicle rushing past. gap: metres of clearance; side: -1/1; rel: relative speed (m/s). Pitch drops as it passes. */
export function passBy(gap, side, rel) {
  if (!ctx) return;
  const t = ctx.currentTime, vol = Math.min(0.4, (rel / 40) * (1 - gap / 4)) ;
  if (vol < 0.02) return;
  const n = noise(), bp = ctx.createBiquadFilter(), g = ctx.createGain(), out = panned(side * 0.85);
  bp.type = 'bandpass'; bp.Q.value = 2;
  bp.frequency.setValueAtTime(900 + rel * 25, t); bp.frequency.exponentialRampToValueAtTime(250 + rel * 6, t + 0.45);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.06); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
  n.connect(bp); bp.connect(g); g.connect(out); n.start(t); n.stop(t + 0.55);
}
/* Traffic leaning on the horn as you squeeze past: falls in pitch like it is going by. */
export function trafficHorn(side = 0) {
  if (!ctx) return;
  const t = ctx.currentTime, g = ctx.createGain(), out = panned(side * 0.7), base = 300 + Math.random() * 120;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.09, t + 0.02); g.gain.setValueAtTime(0.09, t + 0.35); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
  g.connect(out);
  for (const k of [1, 1.26]) { const o = ctx.createOscillator(); o.type = 'square'; o.frequency.setValueAtTime(base * k * 1.06, t); o.frequency.linearRampToValueAtTime(base * k * 0.92, t + 0.6); o.connect(g); o.start(t); o.stop(t + 0.62); }
}
export function whoosh(strength = 1) {
  if (!ctx) return;
  const t = ctx.currentTime, n = noise(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
  bp.type = 'bandpass'; bp.Q.value = 1.5;
  bp.frequency.setValueAtTime(2500, t); bp.frequency.exponentialRampToValueAtTime(400, t + 0.35);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35 * strength, t + 0.05);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
  n.connect(bp); bp.connect(g); g.connect(sfx); n.start(t); n.stop(t + 0.45);
}
export function beep(high) {
  if (!ctx) return;
  const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'square'; o.frequency.value = high ? 880 : 440;
  g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + (high ? 0.5 : 0.2));
  o.connect(g); g.connect(sfx); o.start(t); o.stop(t + 0.55);
}
export function horn(vol = 1) {
  if (!ctx || vol <= 0.01) return;
  const t = ctx.currentTime, g = ctx.createGain(), lp = ctx.createBiquadFilter();
  lp.type = 'lowpass'; lp.frequency.value = 1800;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18 * vol, t + 0.02);
  g.gain.setValueAtTime(0.18 * vol, t + 0.32); g.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
  lp.connect(g); g.connect(sfx);
  for (const f of [370, 466]) { const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = f; o.connect(lp); o.start(t); o.stop(t + 0.45); }
}
export function chime() {
  if (!ctx) return;
  const t = ctx.currentTime;
  [523, 659, 784, 1046].forEach((f, i) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'triangle'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t + i * 0.09); g.gain.exponentialRampToValueAtTime(0.2, t + i * 0.09 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.09 + 0.6);
    o.connect(g); g.connect(sfx); o.start(t + i * 0.09); o.stop(t + i * 0.09 + 0.65);
  });
}

/* ---------- music: 128 BPM, A minor / F / C / G, layers unlocked by intensity ---------- */
const BPM = 128, SIXTEENTH = 60 / BPM / 4;
const ROOTS = [110, 87.31, 130.81, 98];         // A2 F2 C3 G2
const CHORDS = [[0, 3, 7], [0, 4, 7], [0, 4, 7], [0, 4, 7]];
const ARP = [0, 1, 2, 1, 2, 0, 1, 2];
export function startMusic() { if (!ctx) return; musicOn = true; step = 0; nextTime = ctx.currentTime + 0.08; }
export function stopMusic() { musicOn = false; }
export function setIntensity(v) { intensity = intensity + (v - intensity) * 0.08; }
function scheduleMusic() {
  if (!ctx || !musicOn) return;
  while (nextTime < ctx.currentTime + 0.12) { playStep(step, nextTime); nextTime += SIXTEENTH; step++; }
}
function playStep(st, t) {
  const s = st % 16, bar = Math.floor(st / 16) % 4, root = ROOTS[bar], I = intensity;
  if (s % 4 === 0) kick(t);
  if (I > 0.2 && s % 4 === 2) bass(t, root);
  if (I > 0.2 && I > 0.55 && s % 4 === 3) bass(t, root * 2);
  if (I > 0.42 && s % 2 === 1) hat(t, s % 4 === 3 ? 0.06 : 0.035);
  if (I > 0.62 && (s === 4 || s === 12)) clap(t);
  if (I > 0.78) { const c = CHORDS[bar], n = c[ARP[s % 8]] + (s >= 8 ? 12 : 0); lead(t, root * 4 * Math.pow(2, n / 12)); }
  if (s === 0) pad(t, root, CHORDS[bar], 0.04 + I * 0.03);
}
function env(g, t, peak, dur) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); }
function kick(t) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
  env(g, t, 0.9, 0.28); o.connect(g); g.connect(musicBus); o.start(t); o.stop(t + 0.3);
}
function bass(t, f) {
  const o = ctx.createOscillator(), lp = ctx.createBiquadFilter(), g = ctx.createGain();
  o.type = 'sawtooth'; o.frequency.value = f; lp.type = 'lowpass'; lp.Q.value = 6;
  lp.frequency.setValueAtTime(1400, t); lp.frequency.exponentialRampToValueAtTime(180, t + 0.12);
  env(g, t, 0.32, 0.14); o.connect(lp); lp.connect(g); g.connect(musicBus); o.start(t); o.stop(t + 0.16);
}
function hat(t, v) {
  const n = noise(), hp = ctx.createBiquadFilter(), g = ctx.createGain();
  hp.type = 'highpass'; hp.frequency.value = 8000; env(g, t, v * 3, 0.04);
  n.connect(hp); hp.connect(g); g.connect(musicBus); n.start(t); n.stop(t + 0.06);
}
function clap(t) {
  const n = noise(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
  bp.type = 'bandpass'; bp.frequency.value = 1500; bp.Q.value = 0.8; env(g, t, 0.35, 0.16);
  n.connect(bp); bp.connect(g); g.connect(musicBus); n.start(t); n.stop(t + 0.2);
}
function lead(t, f) {
  const o = ctx.createOscillator(), g = ctx.createGain(), lp = ctx.createBiquadFilter();
  o.type = 'square'; o.frequency.value = f; lp.type = 'lowpass'; lp.frequency.value = 2400;
  env(g, t, 0.07, 0.1); o.connect(lp); lp.connect(g); g.connect(musicBus); o.start(t); o.stop(t + 0.12);
}
function pad(t, root, chord, v) {
  const dur = SIXTEENTH * 16;
  for (const n of chord) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'triangle'; o.frequency.value = root * 2 * Math.pow(2, n / 12);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.3);
    g.gain.setValueAtTime(v, t + dur - 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(musicBus); o.start(t); o.stop(t + dur + 0.05);
  }
}
