/* Gapline · js/net.js
   Online races over WebRTC with PeerJS, the same set-up as Foul Play FC:
   - The room code becomes the host's peer id on the public PeerJS server (0.peerjs.com), which only introduces browsers.
   - The host's browser runs the race: the roster, the start signal, standings and points.
   - Traffic is never sent. Every browser builds it from the track's seed, and it moves with race time.
   - Each player drives their own car locally and sends { s, x, v, steer, phase } 20 times a second.
     The host merges everyone's state and sends it back out. Cars are ghosts to each other, so only traffic ends a run. */
const PREFIX = 'gapline-v1-';
const CODE_CH = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const MAX_PLAYERS = 12;
const POINTS = [10, 7, 5, 4, 3, 2, 1];
const ACTS = ['honk', 'flash', 'spray'];
const START_DELAY = 4000;      // ms from "start" to green light
const AFTER_FIRST = 12000;     // ms the others get after the winner crosses the line
const SEND_MS = 33;      // ~30 updates a second, so player-vs-player contact feels immediate

let peerLoading = null;
function loadPeerJs() {
  if (window.Peer) return Promise.resolve();
  if (peerLoading) return peerLoading;
  peerLoading = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';
    s.onload = () => res();
    s.onerror = () => { peerLoading = null; s.remove(); rej(new Error('Could not load PeerJS. Check your internet connection.')); };
    document.head.appendChild(s);
  });
  return peerLoading;
}
function openPeer(id) {
  return new Promise((res, rej) => {
    const p = id ? new Peer(id, { debug: 1 }) : new Peer({ debug: 1 });
    const timer = setTimeout(() => { p.destroy(); rej(Object.assign(new Error('Timed out reaching the matchmaking server.'), { type: 'network' })); }, 12000);
    p.once('open', () => { clearTimeout(timer); res(p); });
    p.once('error', e => { clearTimeout(timer); p.destroy(); rej(e); });
  });
}
const randomCode = () => Array.from({ length: 5 }, () => CODE_CH[Math.floor(Math.random() * CODE_CH.length)]).join('');
export function describeError(e) {
  const t = e && e.type, m = String((e && e.message) || e);
  if (t === 'peer-unavailable') return 'No room with that code. Check it with the host, who must keep the game tab open.';
  if (m === 'TIMEOUT') return 'Found the room but could not connect to the host. A strict firewall or mobile network may block direct connections; try another network, such as a phone hotspot.';
  if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(t)) return 'Could not reach the matchmaking server (0.peerjs.com). Check your internet connection and try again.';
  if (t === 'browser-incompatible') return 'This browser does not support WebRTC. Use a current Chrome, Firefox, Edge or Safari.';
  return 'Could not connect: ' + m;
}

/* h: { onLobby(net), onStart({ r, def, startAt, racing }), onStates(list), onEnd(standings), onAct(fromId, kind, carId), onKnock(knock), onClosed(reason) } */
export class Net {
  constructor(h) {
    this.h = h; this.isHost = false; this.peer = null; this.id = ''; this.code = '';
    this.players = new Map();     // id -> { id, name, color, pts, st }
    this.conns = new Map();       // host only: id -> DataConnection
    this.conn = null;             // guest only: connection to the host
    this.status = 'lobby'; this.race = null; this.raceNo = 0; this.trackId = 'causeway';
    this.rtt = 120; this.lastSend = 0; this.lastPing = 0; this.left = false;
    this.opts = { mode: 'damage', density: 'normal', pvp: true };
  }

  /* ---------- host ---------- */
  async host(name, color) {
    await loadPeerJs();
    for (let i = 0; i < 4 && !this.peer; i++) {
      const code = randomCode();
      try { this.peer = await openPeer(PREFIX + code); this.code = code; }
      catch (e) { if (e.type !== 'unavailable-id') throw e; }
    }
    if (!this.peer) throw new Error('Could not get a free room code. Try again.');
    this.isHost = true; this.id = this.peer.id;
    this.players.set(this.id, { id: this.id, name, color, pts: 0, st: null });
    this.peer.on('connection', c => this.accept(c));
    this.peer.on('disconnected', () => { if (!this.left && !this.peer.destroyed) this.peer.reconnect(); });
    this.peer.on('error', e => console.warn('peer', e));
    this.h.onLobby(this);
  }
  accept(c) {
    c.on('data', m => this.hostMsg(c, m));
    c.on('close', () => this.dropPlayer(c.peer));
    c.on('error', () => this.dropPlayer(c.peer));
  }
  hostMsg(c, m) {
    if (!m || typeof m !== 'object') return;
    const id = c.peer, p = this.players.get(id);
    if (m.t === 'hello') {
      if (this.players.size >= MAX_PLAYERS) { c.send({ t: 'full' }); setTimeout(() => c.close(), 300); return; }
      this.conns.set(id, c);
      this.players.set(id, { id, name: String(m.name || 'Player').slice(0, 14), color: String(m.color || '#ffffff').slice(0, 7), pts: 0, st: null, passenger: !!m.passenger });
      this.sendLobby();
      if (this.race && !this.race.ended) c.send({ t: 'start', r: this.race.r, def: this.race.def, delay: this.race.startAt - performance.now(), racers: [...this.race.racers], spawns: this.race.spawns });
    } else if (m.t === 'st' && p && this.race && m.r === this.race.r && this.race.racers.has(id)) {
      p.st = { s: +m.s || 0, x: +m.x || 0, v: +m.v || 0, steer: +m.steer || 0, h: +m.h || 0, hp: +m.hp || 0, ph: m.ph | 0, ft: +m.ft || 0, vs: +m.vs || 0, vx: +m.vx || 0, at: performance.now() };
    } else if (m.t === 'act' && p && ACTS.includes(m.k)) {
      this.broadcast({ t: 'act', from: id, k: m.k, car: String(m.car || '') });
      this.h.onAct(id, m.k, String(m.car || ''));
    } else if (m.t === 'knock' && p && this.race && m.r === this.race.r && validKnock(m.k)) {
      this.broadcast({ t: 'knock', r: m.r, k: m.k }, id);
      this.h.onKnock(m.k);
    } else if (m.t === 'role' && p) {
      p.passenger = !!m.passenger; this.sendLobby();
    } else if (m.t === 'ping') c.send({ t: 'pong', c: m.c });
  }
  dropPlayer(id) {
    if (!this.players.has(id) || id === this.id) return;
    this.players.delete(id); this.conns.delete(id);
    if (this.race) this.race.racers.delete(id);
    this.sendLobby();
  }
  roster() { return [...this.players.values()].map(p => ({ id: p.id, name: p.name, color: p.color, pts: p.pts, passenger: !!p.passenger })); }
  sendLobby() {
    this.broadcast({ t: 'lobby', players: this.roster(), status: this.status, trackId: this.trackId, host: this.id, opts: this.opts });
    this.h.onLobby(this);
  }
  setTrack(id) { this.trackId = id; if (this.isHost) this.sendLobby(); }
  setOpts(o) { Object.assign(this.opts, o); if (this.isHost) this.sendLobby(); }
  broadcast(m, except) { for (const [id, c] of this.conns) if (c.open && id !== except) c.send(m); }

  /* def: the road plus mode, density and pvp. grid: start slots from the track; players get random ones. */
  startRace(def, grid) {
    const r = ++this.raceNo, startAt = performance.now() + START_DELAY;
    const racers = [...this.players.values()].filter(p => !p.passenger).map(p => p.id);
    if (!racers.length) return false;
    this.race = { r, def, startAt, racers: new Set(racers), firstFinish: 0, ended: false };
    const slots = grid.slice().sort(() => Math.random() - 0.5), spawns = {};
    racers.forEach((id, i) => { spawns[id] = slots[i % slots.length]; });
    this.race.spawns = spawns;
    for (const p of this.players.values()) p.st = this.race.racers.has(p.id) ? { s: spawns[p.id].s, x: spawns[p.id].x, v: 0, steer: 0, h: 0, hp: 100, ph: 0, ft: 0, vs: 0, vx: 0 } : null;
    this.status = 'race';
    this.sendLobby();
    this.broadcast({ t: 'start', r, def, delay: START_DELAY, racers, spawns });
    this.h.onStart({ r, def, startAt, racing: this.race.racers.has(this.id), spawn: spawns[this.id] });
    return true;
  }

  /* ---------- guest ---------- */
  async join(code, name, color) {
    await loadPeerJs();
    this.peer = await openPeer();
    this.id = this.peer.id; this.code = code;
    const conn = this.peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
    await new Promise((res, rej) => {
      const timer = setTimeout(() => rej(new Error('TIMEOUT')), 12000);
      conn.on('open', () => { clearTimeout(timer); res(); });
      this.peer.once('error', e => { clearTimeout(timer); rej(e); });
    });
    this.conn = conn;
    conn.on('data', m => this.guestMsg(m));
    conn.on('close', () => { if (!this.left) this.h.onClosed('The host closed the room.'); });
    conn.send({ t: 'hello', name, color, passenger: !!this.passenger });
    this.ping();
  }
  ping() { if (this.conn && this.conn.open) this.conn.send({ t: 'ping', c: performance.now() }); this.lastPing = performance.now(); }
  guestMsg(m) {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'lobby') {
      this.players = new Map(m.players.map(p => [p.id, { ...p, st: (this.players.get(p.id) || {}).st || null }]));
      this.status = m.status; this.trackId = m.trackId; this.hostId = m.host; if (m.opts) this.opts = m.opts;
      this.h.onLobby(this);
    } else if (m.t === 'start') {
      // The message spent about half a round trip on the wire.
      const startAt = performance.now() + m.delay - this.rtt / 2;
      this.race = { r: m.r, def: m.def, startAt, ended: false };
      for (const p of this.players.values()) p.st = null;
      this.h.onStart({ r: m.r, def: m.def, startAt, racing: (m.racers || []).includes(this.id), spawn: (m.spawns || {})[this.id] });
    } else if (m.t === 'ps') {
      if (!this.race || m.r !== this.race.r) return;
      for (const [id, s, x, v, steer, ph, ft, h, hp, vs, vx] of m.p) {
        const p = this.players.get(id);
        if (p && id !== this.id) p.st = { s, x, v, steer, ph, ft, h, hp, vs, vx, at: performance.now() };
        else if (p) p.st = { s, x, v, steer, ph, ft, h, hp, vs, vx, at: performance.now() };
      }
      this.h.onStates(this);
    } else if (m.t === 'end') {
      if (this.race) this.race.ended = true;
      this.status = 'lobby';
      this.h.onEnd(m.standings);
    } else if (m.t === 'act') this.h.onAct(m.from, m.k, m.car);
    else if (m.t === 'knock') { if (this.race && m.r === this.race.r && validKnock(m.k)) this.h.onKnock(m.k); }
    else if (m.t === 'pong') { const rtt = performance.now() - m.c; this.rtt = this.rtt * 0.7 + rtt * 0.3; }
    else if (m.t === 'full') this.h.onClosed('That room is full (12 players).');
  }

  /* ---------- every frame, host and guests ---------- */
  /* me: { s, x, v, steer, ph (0 driving, 1 crashed, 2 finished), ft } or null when not racing. */
  tick(me) {
    const now = performance.now();
    if (!this.isHost) {
      if (now - this.lastPing > 2000) this.ping();
      if (me && this.race && !this.race.ended && now - this.lastSend > SEND_MS && this.conn && this.conn.open) {
        this.lastSend = now;
        this.conn.send({ t: 'st', r: this.race.r, s: r2(me.s), x: r2(me.x), v: r2(me.v), steer: r2(me.steer), h: r3(me.h), hp: Math.round(me.hp), ph: me.ph, ft: r2(me.ft), vs: r2(me.vs), vx: r2(me.vx) });
      }
      return;
    }
    const race = this.race;
    if (!race || race.ended) return;
    const self = this.players.get(this.id);
    if (me && self) self.st = { ...me, at: now };
    if (now - this.lastSend < SEND_MS) return;
    this.lastSend = now;
    const list = [];
    for (const p of this.players.values()) if (p.st && race.racers.has(p.id)) list.push([p.id, r2(p.st.s), r2(p.st.x), r2(p.st.v), r2(p.st.steer), p.st.ph, r2(p.st.ft), r3(p.st.h || 0), Math.round(p.st.hp ?? 100), r2(p.st.vs || 0), r2(p.st.vx || 0)]);
    this.broadcast({ t: 'ps', r: race.r, p: list });
    this.h.onStates(this);

    // End of race: everyone done, or the winner's grace period ran out, or the time limit.
    const racers = [...race.racers].map(id => this.players.get(id)).filter(Boolean);
    if (!race.firstFinish && racers.some(p => p.st && p.st.ph === 2)) race.firstFinish = now;
    const allDone = racers.every(p => p.st && p.st.ph !== 0);
    const limit = (race.def.length / 15 + 30) * 1000;
    if (now > race.startAt && (allDone || (race.firstFinish && now - race.firstFinish > AFTER_FIRST) || now - race.startAt > limit)) this.endRace();
  }
  endRace() {
    const race = this.race; race.ended = true;
    const racers = [...race.racers].map(id => this.players.get(id)).filter(p => p && p.st);
    racers.sort((a, b) => {
      const fa = a.st.ph === 2, fb = b.st.ph === 2;
      if (fa !== fb) return fa ? -1 : 1;
      return fa ? a.st.ft - b.st.ft : b.st.s - a.st.s;
    });
    const standings = racers.map((p, i) => {
      const pts = POINTS[i] || 0; p.pts += pts;
      return { id: p.id, name: p.name, color: p.color, place: i + 1, finished: p.st.ph === 2, ft: p.st.ft, dist: Math.min(p.st.s, race.def.length), crashed: p.st.ph === 1, pts, total: p.pts };
    });
    this.status = 'lobby';
    this.broadcast({ t: 'end', r: race.r, standings });
    this.sendLobby();
    this.h.onEnd(standings);
  }
  /* Passenger and driver actions: 'honk', 'flash' (headlights), 'spray' (washer fluid at the car behind). car: the car it comes from. */
  act(k, car) {
    if (this.isHost) { this.broadcast({ t: 'act', from: this.id, k, car }); this.h.onAct(this.id, k, car); }
    else if (this.conn && this.conn.open) this.conn.send({ t: 'act', k, car });
  }
  /* A traffic vehicle was knocked off its lane (see knocks.js). Everyone simulates it from this one event. */
  knock(k) {
    if (!this.race) return;
    if (this.isHost) this.broadcast({ t: 'knock', r: this.race.r, k });
    else if (this.conn && this.conn.open) this.conn.send({ t: 'knock', r: this.race.r, k });
  }
  setPassenger(on) {
    this.passenger = on;
    if (this.isHost) { const me = this.players.get(this.id); if (me) me.passenger = on; this.sendLobby(); }
    else if (this.conn && this.conn.open) this.conn.send({ t: 'role', passenger: on });
  }
  leave() {
    this.left = true;
    try { if (this.conn) this.conn.close(); for (const c of this.conns.values()) c.close(); } catch (_) { /* closing anyway */ }
    if (this.peer) this.peer.destroy();
  }
}
const r2 = v => Math.round(v * 100) / 100, r3 = v => Math.round(v * 1000) / 1000;
function validKnock(k) {
  return k && typeof k === 'object' && ['key', 't0', 'type', 'col', 'dir', 's', 'x', 'psi', 'vs', 'vx', 'r'].every(f => Number.isFinite(k[f])) && k.type >= 0 && k.type <= 2;
}
