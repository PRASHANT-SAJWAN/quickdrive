/* Gapline · js/main.js
   Menus, the game loop, solo time trials (with a ghost of your best run) and online races. */
import { World, THEMES } from './world.js';
import { trackList, trackById, buildTrack, MODES, DENSITY, S_MIN, STEP } from './track.js';
import { Knocks } from './knocks.js';
import { newPlayer, stepPlayer, resetCar, MAX_HP, RESET_GHOST } from './player.js';
import { readInput, wasPressed, endFrame, ACTIONS, keyFor, keyName, setKey, resetKeys, captureKey, actionPressed } from './input.js';
import * as audio from './audio.js';
import { Net, describeError } from './net.js';

const $ = id => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (_) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* storage full or blocked */ } },
};
const COLORS = ['#ff4f6d', '#ffcf5a', '#4fd1ff', '#7dff8a', '#c07dff', '#ff8a3d', '#ffffff', '#ff7de0', '#3dffd8', '#9aa5ff', '#e8ff5a', '#2d6bff'];
const settings = Object.assign({ steerSpeed: 1, pedals: 'triggers', mode: 'damage', density: 'normal', fov: 75, sfx: 0.8, music: 0.6, ghost: true, name: '', color: COLORS[Math.floor(Math.random() * COLORS.length)] },
  store.get('gapline-settings', {}));
const saveSettings = () => store.set('gapline-settings', settings);
const applyVolumes = () => audio.setVolumes(settings.sfx, settings.music);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = t => { t = Math.max(0, t); const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s < 10 ? '0' : ''}${s.toFixed(2)}`; };
const km = s => (Math.max(0, s) / 1000).toFixed(2) + ' km';
const bestKey = def => `gapline-best-v3-${def.seed}-${def.mode || 'damage'}-${def.density || 'normal'}`;
const knocks = new Knocks();

const world = new World($('view'));
world.baseFov = settings.fov;

const G = {
  mode: 'menu',            // 'menu' (backdrop cruise), 'solo', 'online'
  trk: null, def: null, p: null, startAt: 0,
  paused: false, pausedAt: 0, lastCount: 99, goShown: false,
  rec: [], recNext: 0, best: null, saved: false,
  net: null, r: 0, racingSelf: false, riding: null, raceOver: false, disp: new Map(),
  idleT: 0, steerShown: 0,
  // Effects: washer smear on your glass, wipers, headlight flashes and sprays from other cars, mirror glare.
  fx: { smear: 0, wipe: -1, wipeAt: 0, flashes: new Map(), sprays: new Map(), glareUntil: 0, armUntil: 0, cool: {}, rideCleared: false },
};
const nowS = () => performance.now() / 1000;
function resetFx() {
  const f = G.fx; f.smear = 0; f.wipe = -1; f.flashes.clear(); f.sprays.clear(); f.glareUntil = 0; f.armUntil = 0; f.rideCleared = false;
  f.nextBird = nowS() + 14 + Math.random() * 30;
  world.rig.clearGlass();
}
/* State of any car in the race, yours included: { s, x, ph }. */
function carState(id) {
  if (!G.net) return null;
  if (id === G.net.id) return G.racingSelf ? { s: G.p.s, x: G.p.x, ph: G.p.finished ? 2 : G.p.alive ? 0 : 1 } : null;
  const o = G.net.players.get(id); return o && o.st;
}
/* The car your camera is in: your own while driving, the one you ride in otherwise. */
function myCar() { return G.mode === 'online' && G.net && !(G.racingSelf && G.p.alive) ? G.riding : G.net ? G.net.id : 'me'; }

/* ---------------- screens ---------------- */
function show(id) {
  document.querySelectorAll('.screen').forEach(s => { s.hidden = s.id !== id; });
  $('menu').classList.toggle('clear', !id);
  if (!id && document.activeElement) document.activeElement.blur();
  if (id === 's-solo') renderSoloTracks();
  if (id === 's-lobby') renderLobby();
  if (id === 's-settings') loadSettingsUi();
}
document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => { audio.initAudio(); applyVolumes(); show(b.dataset.go); }));

function loadTrack(def) {
  if (G.def && G.def.seed === def.seed && G.def.length === def.length && G.def.density === def.density && G.trk) { G.def = def; return; }
  G.def = def; G.trk = buildTrack(def); world.load(G.trk);
}

/* ---------------- HUD helpers ---------------- */
function center(text, sub = '', pop = true) {
  const c = $('hud-center');
  c.textContent = text; $('hud-sub').innerHTML = sub;
  if (pop) { c.classList.remove('pop'); void c.offsetWidth; c.classList.add('pop'); }
}
function feed(text, cls = '') {
  const d = document.createElement('div'); d.textContent = text; if (cls) d.className = cls;
  $('hud-feed').appendChild(d); setTimeout(() => d.remove(), 1100);
}
function flash(a = 0.45) { const f = $('flash'); f.style.setProperty('--a', a); f.classList.add('on'); requestAnimationFrame(() => requestAnimationFrame(() => f.classList.remove('on'))); }
function enterRaceUi() {
  show(null); $('hud').hidden = false; document.body.classList.add('racing');
  center('', ''); $('hud-delta').textContent = ''; $('hud-spec').textContent = ''; $('hud-pos').textContent = ''; $('hud-near').textContent = '';
  audio.initAudio(); applyVolumes(); audio.startEngine(); audio.startMusic();
}
function leaveRaceUi() {
  $('hud').hidden = true; document.body.classList.remove('racing');
  audio.stopEngine(); audio.stopMusic();
}

/* ---------------- solo ---------------- */
function renderSoloTracks() {
  const box = $('solo-tracks'); box.innerHTML = '';
  $('solo-mode').value = settings.mode; $('solo-density').value = settings.density;
  $('solo-mode-blurb').textContent = MODES[settings.mode].blurb;
  for (const base of trackList()) {
    const def = { ...base, mode: settings.mode, density: settings.density };
    const best = store.get(bestKey(def), null), th = THEMES[def.theme];
    const el = document.createElement('div'); el.className = 'card';
    const lanes = def.onc ? `${def.same} + ${def.onc} oncoming` : `${def.same} lanes`;
    el.innerHTML = `<div class="stripe" style="background:#${th.skyBot.toString(16).padStart(6, '0')}"></div><h3>${esc(def.name)}</h3><p>${esc(def.blurb)}</p>
      <div class="meta"><span>${(def.length / 1000).toFixed(1)} km · ${lanes}</span><span class="best">${best ? 'Best ' + fmt(best.t) : 'No time yet'}</span></div>`;
    el.addEventListener('click', () => startSolo(def, true));
    box.appendChild(el);
  }
}
function startSolo(def, countdown) {
  loadTrack(def);
  const front = G.trk.gridSlots(1).filter(q => q.s === 0);
  G.mode = 'solo'; G.p = newPlayer(G.trk, front[Math.floor(Math.random() * front.length)]); knocks.clear(); G.paused = false; G.lastCount = 99; G.goShown = false;
  G.startAt = performance.now() + (countdown ? 3000 : 500);
  G.rec = []; G.recNext = 0; G.saved = false; G.best = store.get(bestKey(def), null); resetFx();
  enterRaceUi();
  if (!countdown) center('GO', '', true);
}
function pauseSolo(on) {
  if (on === G.paused) return;
  G.paused = on;
  if (on) { G.pausedAt = performance.now(); show('s-pause'); document.body.classList.remove('racing'); audio.stopMusic(); audio.updateEngine(0, 0, 0); }
  else { G.startAt += performance.now() - G.pausedAt; show(null); document.body.classList.add('racing'); audio.startMusic(); }
}
$('ps-resume').onclick = () => pauseSolo(false);
$('ps-restart').onclick = () => { G.paused = false; startSolo(G.def, false); };
$('ps-quit').onclick = () => { G.paused = false; toMenu(); };
function toMenu() { leaveRaceUi(); G.mode = 'menu'; G.p = null; show('s-title'); }

/* Ghost of the best run: positions every 0.1 s. */
function ghostAt(best, t) {
  const g = best.g, n = g.length / 2;
  if (!n) return null;
  const f = t / 0.1, i = Math.floor(f), u = f - i;
  if (i >= n - 1) return { s: g[(n - 1) * 2], x: g[(n - 1) * 2 + 1], done: true };
  if (i < 0) return { s: g[0], x: g[1] };
  return { s: g[i * 2] + (g[i * 2 + 2] - g[i * 2]) * u, x: g[i * 2 + 1] + (g[i * 2 + 3] - g[i * 2 + 1]) * u };
}
/* Time the best run reached distance s. */
function bestTimeAt(best, s) {
  const g = best.g, n = g.length / 2;
  let lo = 0, hi = n - 1;
  if (!n || s > g[hi * 2]) return null;
  while (lo < hi) { const m = (lo + hi) >> 1; if (g[m * 2] < s) lo = m + 1; else hi = m; }
  if (lo === 0) return 0;
  const s0 = g[(lo - 1) * 2], s1 = g[lo * 2];
  return (lo - 1 + (s1 > s0 ? (s - s0) / (s1 - s0) : 0)) * 0.1;
}

/* ---------------- online ---------------- */
function swatches() {
  const box = $('on-colors'); box.innerHTML = '';
  for (const c of COLORS) {
    const b = document.createElement('button'); b.style.background = c; b.title = c;
    if (c === settings.color) b.classList.add('on');
    b.onclick = () => { settings.color = c; saveSettings(); swatches(); };
    box.appendChild(b);
  }
}
const myName = () => { const n = ($('on-name').value || '').trim().slice(0, 14) || 'Player'; settings.name = n; saveSettings(); return n; };
const onStatus = t => { $('on-status').textContent = t || ''; };

const handlers = {
  onLobby() { if (!$('s-lobby').hidden) renderLobby(); },
  onStart({ r, def, startAt, racing, spawn }) {
    loadTrack(def);
    G.mode = 'online'; G.r = r; G.startAt = startAt; G.racingSelf = racing; G.raceOver = false;
    G.p = newPlayer(G.trk, spawn); knocks.clear(); G.disp.clear(); G.riding = null; G.lastCount = 99; G.goShown = false; resetFx();
    if (!racing) { G.p.alive = false; G.p.crashT = -99; }
    enterRaceUi();
    if (!racing) center('', G.net.passenger ? 'You are riding as a passenger. <b>H</b> horn · <b>F</b> flash lights · <b>G</b> washer spray' : 'Race in progress. You are riding along until the next one.');
  },
  onStates() { /* read from net.players each frame */ },
  onEnd(standings) {
    G.raceOver = true;
    const me = standings.find(s => s.id === G.net.id);
    center(me ? (me.place === 1 ? 'YOU WIN' : `P${me.place}`) : 'RACE OVER', '');
    renderResults(standings);
    setTimeout(() => { if (G.raceOver && G.mode === 'online') { leaveRaceUi(); G.mode = 'menu'; show('s-results'); } }, 2200);
  },
  onAct(from, kind, car) { onAct(from, kind, car); },
  onKnock(k) { if (G.mode === 'online') knocks.add(k); },
  onClosed(reason) {
    if (G.net) G.net.leave();
    G.net = null; leaveRaceUi(); G.mode = 'menu'; show('s-online'); onStatus(reason);
  },
};
async function createRoom() {
  audio.initAudio(); applyVolumes();
  const name = myName(); onStatus('Creating room…');
  G.net = new Net(handlers);
  try { await G.net.host(name, settings.color); show('s-lobby'); }
  catch (e) { G.net = null; onStatus(describeError(e)); }
}
async function joinRoom() {
  audio.initAudio(); applyVolumes();
  const code = ($('on-code').value || '').trim().toUpperCase();
  if (code.length !== 5) { onStatus('Room codes have 5 letters.'); return; }
  const name = myName(); onStatus('Joining ' + code + '…');
  G.net = new Net(handlers);
  try { await G.net.join(code, name, settings.color); show('s-lobby'); }
  catch (e) { if (G.net) G.net.leave(); G.net = null; onStatus(describeError(e)); }
}
$('on-create').onclick = createRoom;
$('on-join').onclick = joinRoom;
$('on-code').addEventListener('keydown', e => { if (e.key === 'Enter') joinRoom(); });
$('lb-leave').onclick = () => leaveRoom();
$('np-leave').onclick = () => leaveRoom();
$('np-resume').onclick = () => { show(null); document.body.classList.add('racing'); };
function leaveRoom() { if (G.net) G.net.leave(); G.net = null; leaveRaceUi(); G.mode = 'menu'; show('s-online'); onStatus('You left the room.'); }
$('lb-copy').onclick = async () => {
  const link = `${location.origin}${location.pathname}?room=${G.net.code}`;
  try { await navigator.clipboard.writeText(link); $('lb-copied').textContent = 'Copied: ' + link; }
  catch (_) { $('lb-copied').textContent = link; }
};
$('lb-track').onchange = () => { if (G.net && G.net.isHost) G.net.setTrack($('lb-track').value); renderLobby(); };
function hostStart() {
  if (!G.net || !G.net.isHost) return;
  const def = { ...trackById(G.net.trackId), mode: G.net.opts.mode, density: G.net.opts.density, pvp: G.net.opts.pvp };
  loadTrack(def);
  if (!G.net.startRace(def, G.trk.gridSlots(G.net.players.size))) { show('s-lobby'); $('lb-status').textContent = 'Everyone is a passenger. At least one player has to drive.'; }
}
$('lb-passenger').onchange = () => { if (G.net) G.net.setPassenger($('lb-passenger').checked); };
$('lb-start').onclick = hostStart;
$('rs-next').onclick = hostStart;
$('rs-lobby').onclick = () => show('s-lobby');

function renderLobby() {
  const net = G.net; if (!net) return;
  $('lb-code').textContent = net.code;
  const ul = $('lb-roster'); ul.innerHTML = '';
  const hostId = net.isHost ? net.id : net.hostId;
  for (const p of [...net.players.values()].sort((a, b) => b.pts - a.pts)) {
    const li = document.createElement('li');
    li.innerHTML = `<span class="dot" style="background:${esc(p.color)}"></span><span>${p.id === hostId ? '★ ' : ''}${esc(p.name)}</span>${p.id === net.id ? '<span class="you">(you)</span>' : ''}${p.passenger ? '<span class="you">passenger</span>' : ''}<span class="pts">${p.pts} pts</span>`;
    ul.appendChild(li);
  }
  const sel = $('lb-track');
  if (!sel.options.length) for (const d of trackList()) sel.add(new Option(d.name, d.id));
  sel.value = net.trackId; sel.disabled = !net.isHost;
  $('lb-blurb').textContent = trackById(net.trackId).blurb;
  for (const [id, key] of [['lb-mode', 'mode'], ['lb-density', 'density']]) { $(id).value = net.opts[key]; $(id).disabled = !net.isHost; }
  $('lb-pvp').checked = !!net.opts.pvp; $('lb-pvp').disabled = !net.isHost;
  $('lb-mode-blurb').textContent = MODES[net.opts.mode].blurb;
  $('lb-start').hidden = !net.isHost; $('lb-wait').hidden = net.isHost;
  $('lb-passenger').checked = !!net.passenger;
  $('lb-status').textContent = net.status === 'race' ? 'A race is running. You will join it as a passenger.' : `${net.players.size} of 12 players`;
}
function renderResults(standings) {
  $('rs-track').textContent = G.def ? G.def.name : '';
  const rows = standings.map(s => {
    const res = s.finished ? fmt(s.ft) : s.crashed ? `wrecked at ${km(s.dist)}` : km(s.dist);
    return `<tr class="${G.net && s.id === G.net.id ? 'me' : ''}"><td class="place">${s.place}</td><td><span class="dot" style="display:inline-block;width:12px;height:12px;border-radius:50%;background:${esc(s.color)};margin-right:8px"></span>${esc(s.name)}</td><td>${res}</td><td>+${s.pts}</td><td><b>${s.total}</b></td></tr>`;
  }).join('');
  $('rs-table').innerHTML = `<tr><th></th><th>Driver</th><th>Result</th><th>Points</th><th>Total</th></tr>${rows}`;
  $('rs-next').hidden = !(G.net && G.net.isHost);
}

/* Which car the camera is in: your own, or another player's when you have crashed or are spectating. */
function racers() {
  if (!G.net) return [];
  return [...G.net.players.values()].filter(p => p.st && p.id !== G.net.id);
}
function chooseRide(stepDir = 0) {
  const list = racers().filter(p => p.st.ph === 0).sort((a, b) => b.st.s - a.st.s);
  const pool = list.length ? list : racers().filter(p => p.st.ph === 2);
  if (!pool.length) { G.riding = null; return; }
  let i = pool.findIndex(p => p.id === G.riding);
  if (i < 0) i = 0; else i = (i + stepDir + pool.length) % pool.length;
  if (stepDir || !G.riding || !pool.some(p => p.id === G.riding)) G.riding = pool[i].id;
}
function smoothed(p, now, dt) {
  const st = p.st;
  let d = G.disp.get(p.id);
  const age = Math.min(0.3, (now - (st.at || now)) / 1000);
  const ts = st.ph === 0 ? st.s + (st.vs ?? st.v) * age : st.s, tx = st.ph === 0 ? st.x + (st.vx || 0) * age : st.x;
  if (!d) { d = { s: ts, x: st.x }; G.disp.set(p.id, d); }
  if (Math.abs(ts - d.s) > 40) d.s = ts; else d.s += (ts - d.s) * Math.min(1, dt * 12);
  d.x += (tx - d.x) * Math.min(1, dt * 12); d.vs = st.vs ?? st.v; d.vx = st.vx || 0;
  d.v = st.v; d.steer = st.steer;
  d.yaw = st.h || 0;
  return d;
}
let lastView = null;
const viewPose = () => lastView;

/* ---------------- settings ---------------- */
function loadSettingsUi() {
  $('set-steerspeed').value = settings.steerSpeed; $('set-pedals').value = settings.pedals; $('set-fov').value = settings.fov;
  $('set-sfx').value = settings.sfx; $('set-music').value = settings.music; $('set-ghost').checked = settings.ghost;
}
for (const [id, key, conv] of [['set-steerspeed', 'steerSpeed', Number], ['set-pedals', 'pedals', String], ['set-fov', 'fov', Number], ['set-sfx', 'sfx', Number], ['set-music', 'music', Number]]) {
  $(id).addEventListener('input', () => { settings[key] = conv($(id).value); world.baseFov = settings.fov; applyVolumes(); saveSettings(); });
}
$('set-ghost').addEventListener('change', () => { settings.ghost = $('set-ghost').checked; saveSettings(); });

/* ---------------- game loop ---------------- */
let last = performance.now();
world.renderer.setAnimationLoop(frame);

function frame() {
  const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (G.mode === 'menu' || !G.trk) idle(dt);
  else if (G.mode === 'solo' && G.paused) drawRace(now, dt, (G.pausedAt - G.startAt) / 1000, { gas: 0, brake: 0, steer: 0 });
  else race(now, dt);
  endFrame();
}

/* Menu backdrop: cruise down the road with the traffic. */
function idle(dt) {
  if (!G.trk) loadTrack(trackList()[0]);
  G.idleT += dt;
  // Ride in the fast lane, in its widest gap: cars in a lane share one speed, so the gap never closes.
  const trk = G.trk, lane = trk.lanes[trk.def.onc];
  if (!G.idleGap || G.idleGap.trk !== trk) {
    let best = 0, mid = 200;
    for (let k = 1; k < lane.s0.length && lane.s0[k] < trk.L * 0.5; k++) {
      const gap = lane.s0[k] - lane.s0[k - 1];
      if (gap > best && lane.s0[k - 1] > 100) { best = gap; mid = (lane.s0[k] + lane.s0[k - 1]) / 2; }
    }
    G.idleGap = { trk, mid };
  }
  const loop = (trk.L - G.idleGap.mid - 200) / lane.v, it = G.idleT % loop, s = G.idleGap.mid + it * lane.v;
  const x = lane.x;
  lastView = { s, x };
  world.render({ t: it, cam: { s, x, yaw: 0, steer: 0, v: lane.v, seat: 'driver', color: settings.color, wipe: -1 }, others: [], vmax: trk.def.vmax,
    info: { kmh: 144, rpm: 0.62, gear: 'G4', hp: 1, track: trk.def.name, pos: '', time: '', progress: s / trk.L, music: 0.3, accent: settings.color } }, dt);
  $('wind').style.opacity = 0;
}

function race(now, dt) {
  const trk = G.trk, p = G.p, t = (now - G.startAt) / 1000;
  const menuOpen = !$('menu').classList.contains('clear');
  const inp = menuOpen ? { gas: 0, brake: 0, steer: 0 } : readInput(settings, dt);

  // Keys
  if (wasPressed('Escape')) {
    if (G.mode === 'solo') pauseSolo(true);
    else if (!menuOpen) { show('s-netpause'); document.body.classList.remove('racing'); }
    else { show(null); document.body.classList.add('racing'); }
  }
  if (G.mode === 'solo' && (actionPressed('retry') || (wasPressed('Enter') && (p.finished || !p.alive)))) { startSolo(G.def, false); return; }
  const riding = G.mode === 'online' && (!G.racingSelf || (!p.alive && t - p.crashT > 1.8));
  // Horn and headlights work for drivers and passengers; the washer spray needs a passenger's arm out of the window.
  const cool = (k, s) => { const n = nowS(); if ((G.fx.cool[k] || 0) > n) return false; G.fx.cool[k] = n + s; return true; };
  const canAct = !menuOpen && (riding ? !!G.riding : p.alive);
  if (canAct && actionPressed('honk') && cool('honk', 0.35)) { audio.horn(0.8); if (G.net) G.net.act('honk', myCar()); }
  if (canAct && actionPressed('flash') && cool('flash', 0.8)) { G.fx.flashes.set(myCar(), nowS() + 0.45); if (G.net) G.net.act('flash', myCar()); }
  // Reset: back on the road, straight, in the clearest lane; a short ghost period so nothing hits you straight away.
  if (!menuOpen && !riding && p.alive && !p.finished && t > 0 && actionPressed('reset') && cool('reset', 3)) {
    resetCar(p, G.trk, t, knocks); audio.whoosh(0.5); feed('CAR RESET');
  }
  // Wipers on demand, with a squirt of washer fluid: clears your own glass (bird droppings smear first).
  if (!menuOpen && !riding && p.alive && actionPressed('wipe') && cool('wipe', 0.5)) {
    G.fx.smear = Math.min(1, G.fx.smear + 0.18); world.rig.setSmear(G.fx.smear); G.fx.wipeAt = 0; if (G.fx.wipe < 0) G.fx.wipe = 0;
  }
  // Birds: now and then one flies over and leaves its mark on your windscreen.
  if (!menuOpen && !riding && p.alive && t > 4 && !p.finished && nowS() > G.fx.nextBird) {
    G.fx.nextBird = nowS() + 22 + Math.random() * 45;
    birdPass();
  }
  if (canAct && riding && actionPressed('spray') && cool('spray', 3)) { G.fx.armUntil = nowS() + 1.4; G.fx.sprays.set(G.riding, nowS() + 1.2); G.net.act('spray', G.riding); }
  if (riding && (wasPressed('Tab') || actionPressed('right'))) chooseRide(1);
  if (riding && actionPressed('left')) chooseRide(-1);

  // Countdown
  if (t < 0) {
    const n = Math.ceil(-t);
    if (n !== G.lastCount && n <= 3) { G.lastCount = n; audio.beep(false); center(String(n)); }
  } else if (!G.goShown) {
    G.goShown = true; if (G.lastCount !== 99) { audio.beep(true); center('GO'); }
    setTimeout(() => { if ($('hud-center').textContent === 'GO') center('', '', false); }, 700);
  }

  // Wrecks piled across the whole road fade away (same on every machine).
  if (t > 0 && knocks.clearBlockers(t, G.trk) && (G.mode === 'solo' || G.racingSelf)) feed('ROAD CLEARED');

  // Physics, in small steps so nothing is skipped at speed.
  const ev = [];
  if (t >= 0 && p.alive && (G.mode === 'solo' || G.racingSelf) && !G.raceOver) {
    const sub = Math.max(1, Math.ceil(dt * 120)), h = dt / sub;
    const ctx = { mode: G.def.mode || 'damage', knocks, others: G.mode === 'online' && G.def.pvp !== false ? pvpBodies(now) : [] };
    for (let i = 1; i <= sub && p.alive; i++) stepPlayer(p, inp, trk, Math.max(0, t - dt + h * i), h, ev, ctx);
  } else if (t >= 0 && !p.alive && (G.mode === 'solo' || G.racingSelf)) {
    stepPlayer(p, inp, trk, t, dt, ev, {});   // a wreck slides to a stop
  }
  for (const e of ev) onEvent(e, t);

  // Ghost recording (solo).
  if (G.mode === 'solo' && t >= 0 && p.alive && !p.finished) {
    while (t >= G.recNext) { G.rec.push(Math.round(p.s * 10) / 10, Math.round(p.x * 100) / 100); G.recNext += 0.1; }
  }

  drawRace(now, dt, t, inp);
  if (G.net) G.net.tick(G.racingSelf ? { s: p.s, x: p.x, v: p.v, steer: p.steer, h: p.psi, hp: p.hp, ph: p.finished ? 2 : p.alive ? 0 : 1, ft: p.ft, vs: p.vs, vx: p.vx, br: (p.reversing ? 2 : p.braking ? 1 : 0) | (t < p.ghostUntil ? 4 : 0) } : null);
}

const WHAT = { player: 'PLAYER CONTACT', side: 'SIDESWIPE', rail: 'RAIL', 'rear-end': 'REAR-END', rear: 'HIT FROM BEHIND', 'head-on': 'HEAD-ON', oncoming: 'ONCOMING SWIPE' };
function onEvent(e, t) {
  const p = G.p;
  if (e.type === 'knock') {
    if (knocks.add(e.knock) && G.net) G.net.knock(e.knock);
    return;
  }
  if (e.type === 'pass') { audio.passBy(e.gap, e.side, e.rel); return; }
  if (e.type === 'drift') { feed(`DRIFT ${e.secs.toFixed(1)} s · +${e.score} · BOOST`); audio.whoosh(0.7); G.driftBest = Math.max(G.driftBest || 0, e.score); return; }
  if (e.type === 'near') {
    audio.whoosh(e.gap < 0.3 ? 1 : 0.6);
    if (e.gap < 0.35 && Math.random() < 0.45) audio.trafficHorn((Math.random() - 0.5) * 2);
    feed(e.gap < 0.3 ? `RAZOR · ${e.gap.toFixed(2)} m` : `CLOSE · ${e.gap.toFixed(2)} m`);
  } else if (e.type === 'hit') {
    if (e.dmg >= 6) world.rig.addCrack(Math.min(1, e.dmg / 40));
    audio.impact(Math.min(1, e.impact / 14), e.side || 0); flash(Math.min(0.4, 0.06 + e.impact / 50));
    feed(e.mode === 'damage' && e.dmg >= 1 ? `${WHAT[e.what] || 'HIT'} · −${Math.round(e.dmg)} HP` : `${WHAT[e.what] || 'HIT'} · ${Math.round(e.impact * 3.6)} km/h`, 'hit');
  } else if (e.type === 'wreck') {
    world.rig.addCrack(1); world.rig.addCrack(0.8);
    audio.impact(1, e.side || 0); flash(0.5);
    const why = e.what === 'damage' ? 'Too much damage.' : `${WHAT[e.what] || 'Impact'} at ${Math.round(e.impact * 3.6)} km/h.`;
    if (G.mode === 'solo') center('WRECKED', `${why} ${km(p.s)} of ${km(G.trk.L)} (${Math.round(p.s / G.trk.L * 100)}%)<br><b>R</b> to retry · <b>Esc</b> for the menu`);
    else center('WRECKED', `${why} You are out of this race. Riding along with another driver in a moment…`);
  } else if (e.type === 'finish') {
    audio.chime();
    if (G.mode === 'solo') {
      const prev = G.best, rec = G.rec.concat([Math.round(p.s * 10) / 10, Math.round(p.x * 100) / 100]);
      let sub = `Time <b>${fmt(e.t)}</b>`;
      if (!prev || e.t < prev.t) {
        store.set(bestKey(G.def), { t: e.t, g: rec });
        sub += prev ? ` · new best by <b>${(prev.t - e.t).toFixed(2)} s</b>` : ' · first time set';
      } else sub += ` · best ${fmt(prev.t)} (+${(e.t - prev.t).toFixed(2)} s)`;
      sub += `<br>${p.nearMisses} near misses · top speed ${Math.round(p.topSpeed * 3.6)} km/h<br><b>R</b> to race again · <b>Esc</b> for the menu`;
      center('FINISH', sub);
    } else center('FINISHED', `Time <b>${fmt(e.t)}</b>. Waiting for the others…`);
  }
}

function drawRace(now, dt, t, inp) {
  const trk = G.trk, p = G.p, L = trk.L;
  const others = [], marks = [];
  let cam;
  const crashAge = p.alive ? undefined : t - p.crashT;

  if (G.mode === 'online' && G.net) {
    for (const o of racers()) {
      const d = smoothed(o, now, dt);
      others.push({ key: o.id, s: d.s, x: d.x, yaw: d.yaw, color: o.color, name: o.name, crashed: o.st.ph === 1, ref: o, d, flash: flashAmount(o.id), spray: sprayAmount(o.id), brake: (o.st.br & 3) === 1, reverse: (o.st.br & 3) === 2, ghosted: !!(o.st.br & 4) });
      marks.push({ s: d.s, color: o.color, dead: o.st.ph === 1 });
    }
    const ridingNow = !G.racingSelf || (!p.alive && crashAge > 1.8);
    if (ridingNow) {
      chooseRide(0);
      const host = others.find(o => o.key === G.riding);
      if (host) {
        host.hidden = true;
        cam = { s: host.s, x: host.x, yaw: host.yaw, steer: host.d.steer, v: host.d.v, seat: 'passenger', color: host.color, wipe: -1,
          arm: armAmount(), flash: flashAmount(host.key), hp: (host.ref.st.hp ?? MAX_HP) / MAX_HP };
        if (!G.fx.rideCleared) { G.fx.rideCleared = true; G.fx.smear = 0; world.rig.clearGlass(); }
        $('hud-spec').innerHTML = `Riding with <b style="color:${esc(host.color)}">${esc(host.name)}</b> · <b>H</b> horn · <b>F</b> flash lights · <b>G</b> spray the car behind · <b>Tab</b> switch car`;
      } else $('hud-spec').textContent = 'Nobody left on the road.';
    } else $('hud-spec').textContent = '';
    // Position among racers.
    if (G.racingSelf) {
      const all = [...G.net.players.values()].filter(o => o.st || o.id === G.net.id).map(o => o.id === G.net.id ? { id: o.id, s: p.s, ph: p.finished ? 2 : p.alive ? 0 : 1, ft: p.ft } : { id: o.id, s: o.st.s, ph: o.st.ph, ft: o.st.ft });
      all.sort((a, b) => (a.ph === 2) !== (b.ph === 2) ? (a.ph === 2 ? -1 : 1) : a.ph === 2 ? a.ft - b.ft : b.s - a.s);
      $('hud-pos').textContent = `P${all.findIndex(o => o.id === G.net.id) + 1}/${all.length}`;
    }
  } else if (G.mode === 'solo' && G.best && settings.ghost && t >= 0) {
    const g = ghostAt(G.best, t);
    if (g && !g.done) { others.push({ key: 'best', s: g.s, x: g.x, yaw: 0, color: '#ffffff', name: 'Best ' + fmt(G.best.t) }); marks.push({ s: g.s, color: '#ffffff' }); }
  }
  if (!cam) cam = { s: p.s, x: p.x, yaw: p.yaw, steer: p.steer, v: p.v, reversing: p.reversing && p.alive, look: p.alive ? -p.beta * 0.4 * Math.min(1, p.drift * 2) : 0, seat: 'driver', color: settings.color, crashAge, scrape: p.scrape, hit: p.alive ? Math.max(0, 1 - (t - p.lastHit) / 0.45) * p.hitPower : 0, hp: p.hp / MAX_HP,
    wipe: G.fx.wipe, arm: 0, flash: flashAmount(myCar()), glare: Math.max(0, (G.fx.glareUntil - nowS()) / 0.5) };
  if (G.racingSelf || G.mode === 'solo') marks.push({ s: p.s, color: settings.color, dead: !p.alive, me: true });
  lastView = cam;

  updateWipers(dt);
  const v01i = Math.min(1, cam.v / trk.def.vmax), gearF = Math.min(4.999, v01i * 5);
  const info = { kmh: cam.v * 3.6, rpm: cam.v < 0.5 ? 0.12 : cam.reversing ? 0.25 + v01i * 2.5 : 0.25 + (gearF % 1) * 0.7, gear: cam.reversing ? 'R' : cam.v < 0.5 ? 'N' : 'G' + (Math.floor(gearF) + 1),
    hp: cam.hp ?? 1, track: G.def.name, pos: $('hud-pos').textContent || (G.mode === 'solo' ? 'SOLO' : ''), time: $('hud-time').textContent,
    progress: cam.s / L, music: G.musicI || 0, accent: cam.color };
  world.render({ t: Math.max(t, 0), cam, others, vmax: trk.def.vmax, info, knocks }, dt);
  // Wind at the screen edges.
  const windEl = $('wind'), wv = Math.max(0, (v01i - 0.45) * 1.6);
  windEl.style.opacity = Math.min(0.9, wv);
  if (wv > 0) windEl.style.transform = `rotate(${(Math.random() - 0.5) * 4}deg) scale(${1 + Math.random() * 0.04})`;
  $('glare').style.opacity = Math.max(0, (G.fx.glareUntil - nowS()) / 0.5);

  // HUD
  const shownT = p.finished ? p.ft : !p.alive && (G.mode === 'solo' || G.racingSelf) ? p.crashT : t;
  $('hud-time').textContent = fmt(shownT);
  $('hud-kmh').textContent = Math.round(cam.v * 3.6);
  $('hud-bar-fill').style.width = Math.min(100, cam.s / L * 100) + '%';
  $('hud-marks').innerHTML = marks.map(m => `<i class="${m.dead ? 'dead' : ''}" style="left:${Math.min(100, Math.max(0, m.s / L * 100))}%;background:${esc(m.color)}${m.me ? ';height:22px;top:-7px' : ''}"></i>`).join('');
  G.steerShown += (inp.steer - G.steerShown) * Math.min(1, dt * 20);
  $('hud-steer').querySelector('i').style.left = `calc(${50 + G.steerShown * 50}%)`;
  $('hud-near').textContent = p.nearMisses ? `${p.nearMisses} near misses` : '';
  const hpShown = cam.seat === 'passenger' ? (others.find(o => o.key === G.riding)?.ref.st.hp ?? MAX_HP) / MAX_HP : p.hp / MAX_HP;
  $('hud-hp').style.visibility = (G.def.mode || 'damage') === 'damage' ? 'visible' : 'hidden';
  $('hud-hp-fill').style.width = Math.max(0, hpShown * 100) + '%';
  $('hud-hp-fill').style.background = hpShown > 0.6 ? '#6ff2a0' : hpShown > 0.3 ? '#ffcf5a' : '#ff4f6d';
  $('hud-hp-num').textContent = Math.max(0, Math.round(hpShown * MAX_HP));
  $('damage').style.opacity = Math.min(0.85, (1 - hpShown) * 0.9);
  if (G.mode === 'solo' && G.best && p.alive && !p.finished && t > 1) {
    const bt = bestTimeAt(G.best, p.s);
    const el = $('hud-delta');
    if (bt !== null) { const d = t - bt; el.textContent = (d < 0 ? '−' : '+') + Math.abs(d).toFixed(2); el.className = d < 0 ? 'ahead' : 'behind'; }
  } else if (G.mode !== 'solo') $('hud-delta').textContent = '';

  // Slipstream meter.
  const dr = p.alive && !isPassengerView(cam) ? p.draft || 0 : 0;
  $('hud-draft').style.opacity = dr > 0.08 ? Math.min(1, dr * 2) : 0;
  $('hud-draft-fill').style.width = Math.round(dr * 100) + '%';
  // Drift counter while sliding.
  const drifting = p.alive && !isPassengerView(cam) && p.driftT > 0.25;
  $('hud-drift').style.opacity = drifting ? 1 : 0;
  if (drifting) $('hud-drift').innerHTML = `DRIFT <b>${Math.round(Math.abs(p.beta) * 57.3)}°</b> <span>+${Math.round(p.driftScore)}</span>`;
  drawMiniMap(t, cam, others);

  // Sound
  const drivingSelf = p.alive && (G.mode === 'solo' || G.racingSelf);
  const v01 = Math.min(1, cam.v / trk.def.vmax);
  audio.updateEngine(v01, drivingSelf ? (p.reversing ? inp.brake : inp.gas) : 0.3, drivingSelf ? p.scrape : 0, drivingSelf ? p.slip : 0);
  // The music builds over the run: progress unlocks layers, and speed pushes them further.
  G.musicI = t < 0 ? 0.1 : Math.min(1, 0.12 + (cam.s / L) * 0.6 + v01 * 0.38);
  audio.setIntensity(G.musicI);
}

const isPassengerView = cam => cam.seat === 'passenger';

/* A bird crosses the top of the view; a moment later something lands on the glass. */
function birdPass() {
  const el = $('bird'), fromLeft = Math.random() < 0.5, top = 6 + Math.random() * 16;
  el.style.transition = 'none'; el.style.top = top + '%'; el.style.left = fromLeft ? '-8%' : '108%'; el.style.transform = `scaleX(${fromLeft ? 1 : -1})`; el.hidden = false;
  void el.offsetWidth;
  el.style.transition = 'left 0.9s linear, top 0.9s ease-in'; el.style.left = fromLeft ? '108%' : '-8%'; el.style.top = (top - 4) + '%';
  setTimeout(() => { el.hidden = true; }, 950);
  setTimeout(() => {
    if (!G.p || !G.p.alive) return;
    world.rig.addSplat(); if (Math.random() < 0.35) world.rig.addSplat();
    audio.splat(); feed('BIRD! · V for wipers');
  }, 420);
}

/* Mini map: heading-up, about 380 m around you. The road (all of it, so switchbacks show), road works,
   traffic near you, other players and the finish. */
const mapCv = $('hud-map'), mapCx = mapCv.getContext('2d'), MAP_R = 380;
const mapTmp = {};
function drawMiniMap(t, cam, others) {
  const trk = G.trk, W = mapCv.width, H = mapCv.height, cx = W / 2, cy = H * 0.6, sc = (W / 2) / MAP_R;
  const x = mapCx;
  x.clearRect(0, 0, W, H);
  x.save();
  x.beginPath(); x.arc(W / 2, H / 2, W / 2 - 2, 0, Math.PI * 2); x.clip();
  x.fillStyle = 'rgba(10,12,20,0.55)'; x.fillRect(0, 0, W, H);
  const me = trk.world(cam.s, cam.x, {}), h = me.h + (cam.yaw || 0), ch = Math.cos(h), sh = Math.sin(h);
  const toMap = (wx, wz) => { const dx = wx - me.x, dz = wz - me.z; return [cx + (dx * ch + dz * sh) * sc, cy - (dx * sh - dz * ch) * sc]; };
  // Road
  const lim = MAP_R * 1.6;
  const path = (from, to, step) => {
    let pen = false;
    for (let i = Math.max(0, from); i < Math.min(trk.n, to); i += step) {
      const dx = trk.px[i] - me.x, dz = trk.pz[i] - me.z;
      if (Math.abs(dx) > lim || Math.abs(dz) > lim) { pen = false; continue; }
      const [mx, my] = toMap(trk.px[i], trk.pz[i]);
      if (pen) x.lineTo(mx, my); else { x.moveTo(mx, my); pen = true; }
    }
  };
  const idx = s => Math.round((s - S_MIN) / STEP);
  x.lineCap = 'round'; x.lineJoin = 'round';
  x.strokeStyle = 'rgba(255,255,255,0.22)'; x.lineWidth = Math.max(4, trk.W * sc + 2);
  x.beginPath(); path(0, trk.n, 3); x.stroke();
  x.strokeStyle = 'rgba(255,255,255,0.6)'; x.lineWidth = Math.max(2.5, trk.W * sc);
  x.beginPath(); path(idx(cam.s), idx(trk.L), 3); x.stroke();
  // Road works
  x.strokeStyle = '#ff8a00'; x.lineWidth = Math.max(3, trk.W * sc);
  for (const w of trk.works) { x.beginPath(); path(idx(w.s0), idx(w.s1), 3); x.stroke(); }
  // Finish
  const f = trk.world(trk.L, 0, mapTmp), [fx, fy] = toMap(f.x, f.z);
  x.fillStyle = '#fff'; x.fillRect(fx - 4, fy - 4, 8, 8); x.fillStyle = '#111'; x.fillRect(fx - 4, fy - 4, 4, 4); x.fillRect(fx, fy, 4, 4);
  // Traffic near you
  x.fillStyle = 'rgba(255,214,120,0.9)';
  trk.forEachNear(t, cam.s - MAP_R, cam.s + MAP_R, (lane, k, s, q) => {
    if (knocks.has(lane.i * 100000 + k)) return;
    const w = trk.world(s, q.x, mapTmp), [mx, my] = toMap(w.x, w.z);
    x.fillRect(mx - 1.5, my - 1.5, 3, 3);
  });
  x.fillStyle = 'rgba(255,120,90,0.9)';
  knocks.forEachNear(t, cam.s - MAP_R, cam.s + MAP_R, trk, (e, q) => { const w = trk.world(q.s, q.x, mapTmp), [mx, my] = toMap(w.x, w.z); x.fillRect(mx - 1.5, my - 1.5, 3, 3); });
  // Players
  for (const o of others) {
    if (o.hidden) continue;
    const w = trk.world(o.s, o.x, mapTmp), [mx, my] = toMap(w.x, w.z);
    x.fillStyle = o.color; x.strokeStyle = '#000'; x.lineWidth = 1.5;
    x.beginPath(); x.arc(mx, my, 4.5, 0, Math.PI * 2); x.fill(); x.stroke();
  }
  // You
  x.fillStyle = cam.color || '#fff'; x.strokeStyle = '#000'; x.lineWidth = 1.5;
  x.beginPath(); x.moveTo(cx, cy - 8); x.lineTo(cx + 5.5, cy + 6); x.lineTo(cx, cy + 3); x.lineTo(cx - 5.5, cy + 6); x.closePath(); x.fill(); x.stroke();
  x.restore();
  x.strokeStyle = 'rgba(255,255,255,0.35)'; x.lineWidth = 2; x.beginPath(); x.arc(W / 2, H / 2, W / 2 - 2, 0, Math.PI * 2); x.stroke();
}

/* Other players' cars as bodies you can hit (player collisions on). Each player only moves their own car. */
function pvpBodies(now) {
  const out = [];
  for (const o of racers()) {
    if (o.st.ph !== 0 || (o.st.br & 4)) continue;     // a car that just reset can't be hit
    const d = G.disp.get(o.id); if (!d) continue;
    out.push({ key: o.id, s: d.s, x: d.x, psi: o.st.h || 0, vs: d.vs || 0, vx: d.vx || 0 });
  }
  return out;
}
/* Controls screen: click an action, then press the key for it. Stored in localStorage. */
function renderKeys() {
  const box = $('set-keys'); box.innerHTML = '';
  for (const a in ACTIONS) {
    const row = document.createElement('label'); row.className = 'field';
    row.textContent = ACTIONS[a].label + ' ';
    const b = document.createElement('button'); b.className = 'keybtn';
    const extra = ACTIONS[a].extra.map(keyName).join(' ');
    b.textContent = keyName(keyFor(a)) + (extra ? '  ·  ' + extra : '');
    b.onclick = ev => {
      ev.preventDefault(); b.textContent = 'Press a key… (Esc cancels)';
      captureKey(code => { if (code) setKey(a, code); renderKeys(); });
    };
    row.appendChild(b); box.appendChild(row);
  }
}
$('set-keys-reset').onclick = () => { resetKeys(); renderKeys(); };
renderKeys();
/* Mode and traffic pickers. */
$('solo-mode').onchange = () => { settings.mode = $('solo-mode').value; saveSettings(); renderSoloTracks(); };
$('solo-density').onchange = () => { settings.density = $('solo-density').value; saveSettings(); renderSoloTracks(); };
$('lb-mode').onchange = () => { if (G.net && G.net.isHost) G.net.setOpts({ mode: $('lb-mode').value }); };
$('lb-density').onchange = () => { if (G.net && G.net.isHost) G.net.setOpts({ density: $('lb-density').value }); };
$('lb-pvp').onchange = () => { if (G.net && G.net.isHost) G.net.setOpts({ pvp: $('lb-pvp').checked }); };

/* ---------------- passenger actions and glass effects ---------------- */
const flashAmount = id => Math.max(0, ((G.fx.flashes.get(id) || 0) - nowS()) / 0.45);
const sprayAmount = id => Math.max(0, ((G.fx.sprays.get(id) || 0) - nowS()) / 1.2);
function armAmount() { const left = G.fx.armUntil - nowS(); return left <= 0 ? 0 : Math.min(1, Math.min(left, 1.4 - left) / 0.25); }

function onAct(from, kind, car) {
  if (!G.net || G.mode !== 'online') return;
  const me = G.net.id, who = G.net.players.get(from), name = who ? who.name : 'Someone';
  const mine = G.racingSelf && G.p.alive ? me : null;       // the car you are driving, if any
  const src = carState(car), view = viewPose();
  if (kind === 'honk') {
    if (from === me) return;                                  // you already heard your own horn
    if (car === mine) { audio.horn(1); feed(`📣 ${name} honks from your back seat!`, 'honk'); return; }
    if (src && view) { const vol = Math.max(0, 1 - Math.abs(src.s - view.s) / 220) * 0.7; audio.horn(vol); if (vol > 0.2) feed(`📣 ${name}`, 'honk'); }
  } else if (kind === 'flash') {
    G.fx.flashes.set(car, nowS() + 0.45);
    // A driver up to 90 m ahead sees the lights in their mirror.
    if (mine && car !== mine && src && G.p.s - src.s > 0 && G.p.s - src.s < 90) { G.fx.glareUntil = nowS() + 0.5; if (from !== me) feed(`💡 ${name} flashes you from behind`, 'honk'); }
  } else if (kind === 'spray') {
    G.fx.sprays.set(car, nowS() + 1.2);
    // The washer fluid lands on the nearest car still driving behind, within 45 m.
    if (!src) return;
    let target = null, best = 45;
    for (const id of [...G.net.players.keys()]) {
      if (id === car) continue;
      const st = carState(id);
      if (!st || st.ph !== 0) continue;
      const gap = src.s - st.s;
      if (gap > 0 && gap < best) { best = gap; target = id; }
    }
    if (target && target === mine) {
      G.fx.smear = Math.min(1, G.fx.smear + 0.85); G.fx.wipeAt = nowS() + 0.7;
      world.rig.setSmear(G.fx.smear); audio.whoosh(0.8);
      feed(`💦 ${name} sprayed washer fluid on your windscreen!`, 'honk');
    } else if (from === me) feed(target ? `💦 Sprayed ${G.net.players.get(target)?.name || 'them'}!` : '💦 Nobody close behind', 'honk');
  }
}
/* Wipers run automatically when the glass is smeared; each sweep clears about half of it. */
function updateWipers(dt) {
  const f = G.fx;
  if (f.wipe < 0) { if (f.smear > 0.03 && nowS() > f.wipeAt) f.wipe = 0; return; }
  f.wipe += dt / 0.8;
  if (f.wipe >= 1) {
    f.smear *= 0.45; if (f.smear < 0.04) f.smear = 0;
    world.rig.setSmear(f.smear); world.rig.wipeSplats();
    f.wipe = f.smear > 0 ? 0 : -1;
  }
}

/* ---------------- start up ---------------- */
$('on-name').value = settings.name || '';
swatches();
const room = new URLSearchParams(location.search).get('room');
if (room) { $('on-code').value = room.toUpperCase().slice(0, 5); show('s-online'); onStatus('Enter your name and press Join.'); }
else show('s-title');
if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) {
  $('on-create').addEventListener('click', () => setTimeout(() => {
    if (G.net && G.net.isHost) $('lb-copied').textContent = 'You are on localhost: friends cannot open your invite link, but they can join with the room code from the same game hosted anywhere (for example GitHub Pages).';
  }, 50));
}
addEventListener('pointerdown', () => { audio.initAudio(); applyVolumes(); }, { once: true });
/* Browsers pause animation frames in background tabs. Keep the room alive (relaying states, ending races) when the tab is hidden. */
setInterval(() => {
  if (!document.hidden || !G.net) return;
  const p = G.p, t = (performance.now() - G.startAt) / 1000;
  G.net.tick(G.mode === 'online' && G.racingSelf && p ? { s: p.s, x: p.x, v: p.v, steer: p.steer, h: p.psi, hp: p.hp, ph: p.finished ? 2 : p.alive ? 0 : 1, ft: p.ft, vs: p.vs, vx: p.vx, br: (p.reversing ? 2 : p.braking ? 1 : 0) | (t < p.ghostUntil ? 4 : 0) } : null);
}, 100);
window.__gapline = { G, world, knocks };   // for debugging from the browser console
