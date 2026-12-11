/* Gapline · js/knocks.js
   Traffic that has been hit. Normal traffic runs on fixed lanes as a function of race time.
   A hit knocks a vehicle off its lane. From then on it slides, spins and brakes to a stop, and its path is
   a pure function of the knock: { t0, s, x, psi, vs, vx, r }. Only that event is sent over the network,
   so every player sees the same wreck without streaming positions. A later knock on the same car replaces it.
   Keys match track lanes: lane * 100000 + index. */
import { VEHICLES } from './track.js';

const FRICTION = 7;      // m/s² the car brakes and slides to a stop with
const SPIN_DECAY = 1.4;  // how fast the spin dies away (1/s)
const LINGER = 14;       // seconds a stopped wreck stays on the road before it is cleared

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
    out.gone = dt > tStop + LINGER;
    out.sink = Math.max(0, dt - tStop - LINGER + 1.5) / 1.5;   // sinks out of sight just before it is cleared
    return out;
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
