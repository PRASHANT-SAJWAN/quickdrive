/* Gapline · js/audio.js
   All sound is synthesised with Web Audio: no files to load.
   Engine and wind follow your speed; the music adds layers as you go faster (kick, bass, hats, claps, arpeggio). */
let ctx = null, master, sfx, musicBus, engine = null, wind = null, noiseBuf = null, scrapeNode = null;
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

/* ---------- engine, wind and rail scrape: continuous, driven every frame ---------- */
export function startEngine() {
  if (!ctx || engine) return;
  const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), lp = ctx.createBiquadFilter(), g = ctx.createGain();
  o1.type = 'sawtooth'; o2.type = 'square'; o2.detune.value = -1200 + 7;
  lp.type = 'lowpass'; lp.frequency.value = 600; lp.Q.value = 3;
  g.gain.value = 0;
  o1.connect(lp); o2.connect(lp); lp.connect(g); g.connect(sfx);
  o1.start(); o2.start();
  const n = noise(), bp = ctx.createBiquadFilter(), wg = ctx.createGain();
  bp.type = 'bandpass'; bp.frequency.value = 800; bp.Q.value = 0.6; wg.gain.value = 0;
  n.connect(bp); bp.connect(wg); wg.connect(sfx); n.start();
  const sn = noise(), sbp = ctx.createBiquadFilter(), sg = ctx.createGain();
  sbp.type = 'bandpass'; sbp.frequency.value = 2600; sbp.Q.value = 2; sg.gain.value = 0;
  sn.connect(sbp); sbp.connect(sg); sg.connect(sfx); sn.start();
  engine = { o1, o2, lp, g }; wind = { bp, wg }; scrapeNode = { sg };
}
export function stopEngine() {
  if (!engine) return;
  const t = ctx.currentTime;
  for (const p of [engine.g.gain, wind.wg.gain, scrapeNode.sg.gain]) p.setTargetAtTime(0, t, 0.05);
  const e = engine; engine = null;
  setTimeout(() => { try { e.o1.stop(); e.o2.stop(); } catch (_) { /* already stopped */ } }, 400);
}
/* speed01: 0..1 of top speed; gas: 0..1; scrape: 0..1 */
export function updateEngine(speed01, gas, scrape) {
  if (!engine) return;
  const t = ctx.currentTime;
  // Fake gear changes: pitch climbs within each of five bands.
  const gear = Math.min(4, Math.floor(speed01 * 5)), inGear = speed01 * 5 - gear;
  const f = 55 + gear * 9 + inGear * 70;
  engine.o1.frequency.setTargetAtTime(f, t, 0.03);
  engine.o2.frequency.setTargetAtTime(f, t, 0.03);
  engine.lp.frequency.setTargetAtTime(400 + gas * 900 + speed01 * 900, t, 0.05);
  engine.g.gain.setTargetAtTime(0.06 + gas * 0.07, t, 0.05);
  wind.wg.gain.setTargetAtTime(speed01 * speed01 * 0.25, t, 0.1);
  wind.bp.frequency.setTargetAtTime(500 + speed01 * 1500, t, 0.1);
  scrapeNode.sg.gain.setTargetAtTime(scrape * 0.35, t, 0.02);
}

/* ---------- one-shots ---------- */
export function crash() {
  if (!ctx) return;
  const t = ctx.currentTime, n = noise(), lp = ctx.createBiquadFilter(), g = ctx.createGain();
  lp.type = 'lowpass'; lp.frequency.setValueAtTime(5000, t); lp.frequency.exponentialRampToValueAtTime(200, t + 0.9);
  g.gain.setValueAtTime(0.9, t); g.gain.exponentialRampToValueAtTime(0.001, t + 1.1);
  n.connect(lp); lp.connect(g); g.connect(sfx); n.start(t); n.stop(t + 1.2);
  const o = ctx.createOscillator(), og = ctx.createGain();
  o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(30, t + 0.4);
  og.gain.setValueAtTime(0.9, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
  o.connect(og); og.connect(sfx); o.start(t); o.stop(t + 0.5);
}
export function bump(strength = 0.5) {
  if (!ctx) return;
  const t = ctx.currentTime, n = noise(), lp = ctx.createBiquadFilter(), g = ctx.createGain();
  lp.type = 'lowpass'; lp.frequency.setValueAtTime(900 + strength * 2500, t); lp.frequency.exponentialRampToValueAtTime(150, t + 0.25);
  g.gain.setValueAtTime(0.25 + strength * 0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
  n.connect(lp); lp.connect(g); g.connect(sfx); n.start(t); n.stop(t + 0.32);
  const o = ctx.createOscillator(), og = ctx.createGain();
  o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.15);
  og.gain.setValueAtTime(0.3 + strength * 0.4, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
  o.connect(og); og.connect(sfx); o.start(t); o.stop(t + 0.2);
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
