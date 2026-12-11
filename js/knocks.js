/* Gapline · js/knocks.js
   Traffic that has been hit. Normal traffic runs on fixed lanes as a function of race time.
   A hit knocks a vehicle off its lane. From then on it slides, spins and brakes to a stop, and its path is
   a pure function of the knock: { t0, s, x, psi, vs, vx, r }. Only that event is sent over the network,
   so every player sees the same wreck without streaming positions. A later knock on the same car replaces it.
   Keys match track lanes: lane * 100000 + index. */
import { VEHICLES, PLAYER_BOX } from './track.js';

const FRICTION = 7;      // m/s² the car brakes and slides to a stop with
const SPIN_DECAY = 1.4;  // how fast the spin dies away (1/s)
const LINGER = 14;       // seconds a stopped wreck stays on the road before it is cleared
const FADE = 1.2;        // seconds a blocking pile takes to fade away
const NEED_GAP = PLAYER_BOX.wid + 0.9;   // a road is blocked when no gap this wide is left across it

export class Knocks {
  constructor() { this.map = new Map(); }
  clear() { this.map.clear(); }
  has(key) { return this.map.has(key); }
  add(ev) {
    const cur = this.map.get(ev.key);
    if (cur && cur.t0 > ev.t0) return false;
    this.map.set(ev.key, ev);
    return true;
  }
  /* Where a knocked vehicle is at race time t. */
  pose(ev, t, trk, out = {}) {
    const dt = Math.max(0, t - ev.t0), sp0 = Math.hypot(ev.vs, ev.vx);
    const tStop = sp0 / FRICTION, tt = Math.min(dt, tStop);
    const d = sp0 * tt - FRICTION * tt * tt / 2;
    const ds = sp0 > 0.01 ? ev.vs / sp0 : 0, dx = sp0 > 0.01 ? ev.vx / sp0 : 0;
    const veh = VEHICLES[ev.type];
    const edge = trk.halfRoad - veh.wid / 2 - 0.1;
    out.s = ev.s + ds * d;
    out.x = Math.max(-edge, Math.min(edge, ev.x + dx * d));
    out.psi = ev.psi + ev.r * (1 - Math.exp(-dt * SPIN_DECAY)) / SPIN_DECAY;
    const sp = Math.max(0, sp0 - FRICTION * dt);
    out.vs = ds * sp; out.vx = Math.abs(out.x) >= edge ? 0 : dx * sp;
    out.r = ev.r * Math.exp(-dt * SPIN_DECAY);
    out.gone = dt > tStop + LINGER || (ev.despawnAt !== undefined && t > ev.despawnAt + FADE);
    out.sink = Math.max(0, dt - tStop - LINGER + 1.5) / 1.5;   // sinks out of sight just before it is cleared
    if (ev.despawnAt !== undefined) out.sink = Math.max(out.sink, Math.min(1, (t - ev.despawnAt) / FADE));
    return out;
  }
  /* Clear piles that block the whole road. Wrecks that have (nearly) stopped are grouped by distance along the road;
     if a group leaves no car-sized gap anywhere across the road, every wreck in it fades out together.
     All machines see the same wrecks, so they clear the same piles. Returns how many started to clear. */
  clearBlockers(t, trk) {
    const still = [];
    for (const ev of this.map.values()) {
      if (ev.despawnAt !== undefined) continue;
      const q = this.pose(ev, t, trk);
      if (q.gone || Math.hypot(q.vs, q.vx) > 3) continue;
      const veh = VEHICLES[ev.type], c = Math.abs(Math.cos(q.psi)), s = Math.abs(Math.sin(q.psi));
      still.push({ ev, s: q.s, half: (veh.len / 2) * c + (veh.wid / 2) * s, lo: q.x - ((veh.len / 2) * s + (veh.wid / 2) * c), hi: q.x + ((veh.len / 2) * s + (veh.wid / 2) * c) });
    }
    if (still.length < 2) return 0;
    still.sort((a, b) => a.s - b.s);
    let cleared = 0;
    for (let i = 0; i < still.length; i++) {
      // Wrecks overlapping along the road with wreck i (within a car length or so) block together.
      const group = still.filter(w => Math.abs(w.s - still[i].s) < w.half + still[i].half + 4);
      if (group.length < 2) continue;
      const iv = group.map(w => [w.lo, w.hi]).sort((a, b) => a[0] - b[0]);
      let edge = -trk.halfRoad, widest = 0;
      for (const [lo, hi] of iv) { widest = Math.max(widest, lo - edge); edge = Math.max(edge, hi); }
      widest = Math.max(widest, trk.halfRoad - edge);
      if (widest >= NEED_GAP) continue;
      for (const w of group) if (w.ev.despawnAt === undefined) { w.ev.despawnAt = t; cleared++; }
    }
    return cleared;
  }

  /* cb(ev, pose) for knocked vehicles near [sLo, sHi]. */
  forEachNear(t, sLo, sHi, trk, cb) {
    for (const [key, ev] of this.map) {
      const p = this.pose(ev, t, trk);
      if (p.gone) { this.map.delete(key); continue; }
      if (p.s >= sLo - 10 && p.s <= sHi + 10) cb(ev, p);
    }
  }
}
