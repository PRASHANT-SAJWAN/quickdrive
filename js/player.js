/* Gapline · js/player.js
   Your car, in track space: s (metres along the road), x (metres right of centre), psi (heading relative to the road).
   Free steering: you turn the wheel, the car turns at a rate limited by grip, and nothing pulls you back to a lane.
   The road bending under you is part of it: hold the wheel straight in a curve and you drift toward the outside.

   Contact with traffic does not end the run by itself:
   - side swipes and light bumps push you apart and cost health,
   - a hard impact (rear-ending at a big speed difference, a head-on) wrecks the car outright,
   - at 0 health the car is wrecked. A wrecked car ends your run.
   Traffic is never pushed: it stays on its fixed path so every player sees the same road. */
import { VEHICLES, PLAYER_BOX } from './track.js';

export const MAX_HP = 100;
export const MAJOR_IMPACT = 17;   // closing speed (m/s) that wrecks the car in one hit (about 60 km/h)
const WHEELBASE = 2.6;
const GRIP = 17;                  // maximum cornering acceleration (m/s²)
const HL = PLAYER_BOX.len / 2, HW = PLAYER_BOX.wid / 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function newPlayer(trk) {
  return { s: 0, x: trk.startX, v: 0, psi: 0, yaw: 0, steer: 0, alive: true, finished: false, ft: 0,
    crashT: 0, scrape: 0, nearMisses: 0, close: new Map(), topSpeed: 0,
    hp: MAX_HP, lastHit: -9, hitPower: 0, contacts: new Map(), hits: 0, wreck: '' };
}

/* Light contacts cost a little; damage rises with the square of the impact speed. */
function damageFor(impact, repeat) {
  if (impact < 0.8) return repeat ? 0 : 0.5;
  return (repeat ? 0 : 1.5) + impact * impact * 0.28;
}
function hurt(p, dmg, impact, what, t, ev) {
  if (dmg <= 0) return;
  p.hp -= dmg; p.lastHit = t; p.hitPower = Math.min(1, 0.25 + impact / 14); p.hits++;
  if (p.hp <= 0 || impact >= MAJOR_IMPACT) {
    p.hp = Math.max(0, p.hp); p.alive = false; p.crashT = t; p.crashV = p.v; p.v = 0;
    p.wreck = impact >= MAJOR_IMPACT ? what : 'damage';
    ev.push({ type: 'wreck', impact, what: p.wreck, t });
  } else ev.push({ type: 'hit', dmg, impact, what });
}

/* Advance the player by dt seconds; t is race time after the step. Pushes events into `ev`. */
export function stepPlayer(p, inp, trk, t, dt, ev) {
  if (!p.alive) return;
  const vmax = trk.def.vmax;
  let gas = inp.gas, brake = inp.brake, steer = inp.steer;
  if (p.finished) { gas = 0; brake = 0; steer = clamp(-p.x * 0.08 - p.psi * 4, -1, 1); }   // past the line: coast to the middle

  // Engine and brakes.
  if (gas > 0) p.v += gas * 17 * (1 - (p.v / vmax) ** 2) * dt;
  else p.v -= (1.5 + p.v * 0.02) * dt;
  if (brake > 0) p.v -= brake * 26 * dt;
  if (p.finished) p.v = Math.max(p.v, 18);
  p.v = clamp(p.v, 0, vmax);
  p.topSpeed = Math.max(p.topSpeed, p.v);

  // Steering: the wheel angle shrinks with speed, and grip caps how fast the car can turn.
  p.steer = steer;
  const delta = steer * 0.55 / (1 + p.v / 14);
  const cap = GRIP / Math.max(p.v, 1);
  const yawRate = clamp(p.v * Math.tan(delta) / WHEELBASE, -cap, cap);
  const k = trk.sample(p.s).k;
  p.psi = clamp(p.psi + (yawRate - k * p.v * Math.cos(p.psi)) * dt, -1.2, 1.2);
  p.v -= Math.abs(Math.sin(p.psi)) * p.v * 0.35 * dt;            // tyres scrub speed when you are sideways
  p.s += p.v * Math.cos(p.psi) * dt;
  p.x += p.v * Math.sin(p.psi) * dt;
  p.yaw = p.psi;

  // The car's footprint in track space, widened when it is at an angle.
  const c = Math.cos(p.psi), sn = Math.abs(Math.sin(p.psi));
  const hl = HL * c + HW * sn, hw = HW * c + HL * sn;

  // Guard rails: bounce off; a hard hit does damage.
  const edge = trk.halfRoad - hw - 0.15;
  p.scrape = 0;
  if (Math.abs(p.x) > edge) {
    const side = Math.sign(p.x), into = p.v * Math.sin(p.psi) * side;
    p.x = side * edge;
    if (into > 0) {
      p.psi = -p.psi * 0.3;
      p.v *= 1 - Math.min(0.5, into * 0.03);
      if (into > 3) hurt(p, (into - 3) ** 2 * 0.25, into * 0.6, 'rail', t, ev);
    }
    p.scrape = Math.min(1, p.v / 40);
    p.v *= 1 - 0.6 * dt;
    if (!p.alive) return;
  }

  if (!p.finished && p.s >= trk.L) { p.finished = true; p.ft = t; ev.push({ type: 'finish', t }); }
  if (p.finished) return;

  // Traffic.
  const seen = new Set();
  trk.forEachNear(t, p.s - 20, p.s + 20, (lane, idx, cs) => {
    if (!p.alive) return;
    const veh = VEHICLES[lane.type[idx]];
    const ds = cs - p.s, dx = lane.x - p.x;
    const penS = hl + veh.len / 2 * 0.97 - Math.abs(ds), penX = hw + veh.wid / 2 * 0.95 - Math.abs(dx);
    const key = lane.i * 100000 + idx;
    if (penS <= 0) return;
    if (penX <= 0) {                                     // alongside, not touching: near-miss tracking
      const gap = -penX;
      if (gap < 0.75) { seen.add(key); const prev = p.close.get(key); p.close.set(key, prev === undefined ? gap : Math.min(prev, gap)); }
      return;
    }
    const u = lane.dir * lane.v, vs = p.v * Math.cos(p.psi);
    const repeat = t - (p.contacts.get(key) || -9) < 0.4;
    p.contacts.set(key, t);
    p.close.delete(key);
    if (penX < penS) {
      // Side contact: push apart, glance off, lose some speed to friction.
      const side = Math.sign(dx) || 1;
      const lateral = Math.max(0, p.v * Math.sin(p.psi) * side);
      const along = vs - u;                              // speed difference along the road (huge against oncoming cars)
      p.x -= side * (penX + 0.02);
      p.psi = -p.psi * 0.3 - side * 0.015;
      p.v = Math.max(0, p.v - clamp(along, -6, 6) * 0.12 - Math.abs(along) * 0.02);
      const impact = lateral + Math.abs(along) * 0.08;
      hurt(p, damageFor(impact, repeat), impact, lane.dir < 0 ? 'oncoming' : 'side', t, ev);
    } else {
      // Front or rear contact: the closing speed is the impact.
      const ahead = ds > 0;
      const closing = ahead ? vs - u : u - vs;
      p.s -= (ahead ? 1 : -1) * (penS + 0.02);
      if (closing > 0) {
        const newVs = u - (ahead ? 1 : -1) * closing * 0.25;
        p.v = Math.max(0, newVs / Math.max(0.3, Math.cos(p.psi)));
        hurt(p, damageFor(closing, repeat), closing, lane.dir < 0 ? 'head-on' : ahead ? 'rear-end' : 'rear', t, ev);
      }
    }
  });
  if (!p.alive) return;
  for (const [key, gap] of p.close) {
    if (!seen.has(key)) { p.close.delete(key); p.nearMisses++; ev.push({ type: 'near', gap }); }
  }
  if (p.contacts.size > 40) for (const [key, at] of p.contacts) if (t - at > 1) p.contacts.delete(key);
}
