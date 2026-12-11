/* Gapline · js/player.js
   Your car, in track space: s (metres along the road), x (metres right of centre).
   The car has a heading (psi, relative to the road), a yaw rate (r) and a velocity (vs, vx) that need not point
   where the car is facing. Tyres pull the velocity toward the heading up to a grip limit, so hard steering,
   impacts and PIT hits make the car slide and spin. Nothing lines you up with a lane.

   Collisions are impulses between bodies with mass: rail traffic, knocked traffic and other players.
   - Rail traffic you hit is knocked off its lane (an event the caller shares with everyone, see knocks.js).
   - Other players are resolved on each player's own machine: you only change your own car.
   Modes: 'classic' (touching traffic ends the run), 'damage' (health), 'bumper' (never ends). */
import { VEHICLES, PLAYER_BOX } from './track.js';

export const MAX_HP = 100;
export const MAJOR_IMPACT = 17;   // closing speed (m/s) that wrecks the car in one hit in Damage mode (about 60 km/h)
const WHEELBASE = 2.6;
const GRIP = 22;                  // tyre grip: maximum sideways acceleration (m/s²)
const ACCEL = 18;
const RESTITUTION = 0.3;
const REVERSE_MAX = 12.5, REVERSE_ACCEL = 7;   // m/s, m/s²
const DRAFT_RANGE = 32;           // metres behind a vehicle where its wake helps
const DRAFT_TOP = 0.13;           // full slipstream raises top speed by 13%
const DRAFT_PULL = 0.6;           // and acceleration by 60%
const WAKE = [1, 1.15, 1.5];      // how big a hole each vehicle type punches in the air: car, van, truck
/* Drifting. In a drift the car holds a slip angle you steer (full lock about 45°, counter-steer to straighten),
   the tyres grip less so the car arcs round, and speed bleeds off slowly. Two ways in:
   - the handbrake (rear wheels lock: the tail steps out, and the car slows),
   - "turn then gas": steer hard at speed, lift off (or tap the brake), then get back on the gas.
   A drift ends when you straighten up, lift off for long, or slow right down. Hold one long enough and you
   get a short burst of speed as it ends. */
const DRIFT_GRIP = 0.45;          // share of normal grip left while drifting
const HB_GRIP = 0.3;              // and with the handbrake held
const DRIFT_ANGLE = 0.8;          // slip angle (rad) at full steering lock
const HB_DECEL = 7;               // handbrake slowing (m/s²)
const DRIFT_MIN_V = 14;           // below this a drift dies away (m/s)
const MASS = { player: 1.4, 0: 1.3, 1: 2.0, 2: 8.0 };   // tonnes: player, car, van, truck
const HL = PLAYER_BOX.len / 2, HW = PLAYER_BOX.wid / 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

export function newPlayer(trk, spawn) {
  return { s: spawn ? spawn.s : 0, x: spawn ? spawn.x : trk.startX, vs: 0, vx: 0, vf: 0, v: 0, psi: 0, r: 0, yaw: 0, steer: 0, slip: 0,
    alive: true, finished: false, ft: 0, crashT: 0, scrape: 0, nearMisses: 0, close: new Map(), passing: new Map(), topSpeed: 0,
    hp: MAX_HP, lastHit: -9, hitPower: 0, contacts: new Map(), hits: 0, wreck: '', stun: 0, draft: 0, braking: false, reversing: false, ghostUntil: -9,
    drift: 0, beta: 0, liftT: 9, lastGas: 0, driftT: 0, driftScore: 0, boost: 0, handbrake: false };
}

function damageFor(impact, repeat) {
  if (impact < 0.8) return repeat ? 0 : 0.5;
  return (repeat ? 0 : 1.5) + impact * impact * 0.28;
}
/* Apply the result of an impact according to the mode. kind: 'traffic' | 'player' | 'rail'. */
function impactResult(p, mode, kind, impact, what, t, ev, repeat, side) {
  p.lastHit = t; p.hitPower = Math.min(1, 0.25 + impact / 14);
  if (!repeat) p.hits++;
  let dmg = 0, wreck = false;
  if (mode === 'classic') wreck = kind === 'traffic' && impact > 0.6;
  else if (mode === 'damage') {
    dmg = kind === 'player' ? damageFor(impact, repeat) * 0.5 : kind === 'rail' ? (impact > 3 ? Math.min(35, (impact - 3) ** 2 * 0.25) : 0) : damageFor(impact, repeat);
    if (what === 'rear') dmg *= 0.5;   // traffic running into you: it is not your fault, so it costs less and never wrecks outright
    p.hp -= dmg;
    wreck = p.hp <= 0 || (kind === 'traffic' && what !== 'rear' && impact >= MAJOR_IMPACT);
  }
  if (wreck) {
    p.hp = Math.max(0, p.hp); p.alive = false; p.crashT = t; p.crashV = p.v; p.r += (side || (Math.random() - 0.5)) * 1.5;
    p.wreck = mode === 'damage' && p.hp <= 0 && impact < MAJOR_IMPACT ? 'damage' : what;
    ev.push({ type: 'wreck', impact, what: p.wreck, t, side });
  } else if (!repeat || impact > 2) ev.push({ type: 'hit', dmg, impact, what, side, mode });
}

/* Reset: put the car back on the road, straight, in the lane with the most room around it, keeping its forward speed
   (never more than that lane's traffic). For a couple of seconds traffic and players pass through it. */
export const RESET_GHOST = 2.5;
export function resetCar(p, trk, t, knocks) {
  const vf = Math.max(0, p.vf || 0);
  let best = null;
  for (const lane of trk.lanes) {
    if (lane.dir < 0) continue;
    let ahead = 200, behind = 200;
    const look = (s, x) => {
      if (Math.abs(x - lane.x) > 2.6) return;
      const d = s - p.s;
      if (d >= 0) ahead = Math.min(ahead, d); else behind = Math.min(behind, -d);
    };
    trk.forEachNear(t, p.s - 60, p.s + 120, (l, k, s, q) => { if (!(knocks && knocks.has(l.i * 100000 + k))) look(s, q.x); });
    if (knocks) knocks.forEachNear(t, p.s - 60, p.s + 120, trk, (e, q) => look(q.s, q.x));
    const score = Math.min(ahead, behind * 0.7) - Math.abs(lane.x - p.x) * 0.5;
    if (!best || score > best.score) best = { lane, score };
  }
  const lane = best.lane;
  p.x = lane.x; p.psi = 0; p.r = 0; p.yaw = 0;
  p.vs = Math.min(vf, lane.v); p.vx = 0; p.vf = p.vs; p.v = p.vs;
  p.drift = 0; p.beta = 0; p.stun = 0; p.slip = 0; p.driftT = 0; p.driftScore = 0;
  p.contacts.clear(); p.close.clear(); p.passing.clear();
  p.ghostUntil = t + RESET_GHOST;
}

/* A wrecked car slides and spins to a stop. */
function coastWreck(p, trk, dt) {
  const sp = Math.hypot(p.vs, p.vx);
  if (sp > 0.01) { const k = Math.max(0, sp - 9 * dt) / sp; p.vs *= k; p.vx *= k; }
  p.r *= Math.exp(-dt * 1.5);
  p.psi = wrap(p.psi + p.r * dt);
  p.s += p.vs * dt; p.x += p.vx * dt;
  const edge = trk.halfRoad - 1;
  if (Math.abs(p.x) > edge) { p.x = Math.sign(p.x) * edge; p.vx = 0; }
  p.v = Math.hypot(p.vs, p.vx); p.vf = p.v; p.yaw = p.psi; p.scrape = 0;
}

/* Footprint half-extents in track space for a box of half-length hl and half-width hw at heading psi. */
function extents(hl, hw, psi) {
  const c = Math.abs(Math.cos(psi)), s = Math.abs(Math.sin(psi));
  return [hl * c + hw * s, hl * s + hw * c];
}

/* Advance the player by dt seconds; t is race time after the step.
   ctx: { mode, knocks, others: [{ key, s, x, psi, vs, vx }] }. Pushes events into `ev`. */
export function stepPlayer(p, inp, trk, t, dt, ev, ctx = {}) {
  if (!p.alive) { coastWreck(p, trk, dt); return; }
  const mode = ctx.mode || 'damage', vmax = trk.def.vmax;
  let gas = inp.gas, brake = inp.brake, steer = inp.steer, hb = !!inp.handbrake;
  if (p.finished) { gas = 0; brake = 0; hb = false; steer = clamp(-p.x * 0.08 - p.psi * 4, -1, 1); }

  // Split velocity into forward and sideways parts relative to the car.
  const c = Math.cos(p.psi), sn = Math.sin(p.psi);
  let vf = p.vs * c + p.vx * sn, vl = -p.vs * sn + p.vx * c;

  // Engine and brakes act along the car.
  // Brake slows you down; keep holding it once stopped and the car reverses (up to 45 km/h).
  // Gas while rolling backwards brakes first, then drives forward.
  // Slipstream (p.draft, 0..1) cuts drag: more pull and a higher top speed while tucked in behind traffic or players.
  // A finished drift leaves a short boost (p.boost) on top of any slipstream.
  p.boost = Math.max(0, p.boost - dt * 0.45);
  const vTop = vmax * (1 + DRAFT_TOP * p.draft + 0.07 * p.boost), pull = ACCEL * (1 + DRAFT_PULL * p.draft + 0.8 * p.boost);
  if (gas > 0 && vf < -0.3) vf += Math.min(-vf, gas * 26 * dt);
  else if (gas > 0 && vf < vTop) vf += gas * pull * (1 - Math.max(0, vf / vTop) ** 2) * dt;
  else if (!(brake > 0 && vf <= 0.3)) vf -= Math.sign(vf) * Math.min(Math.abs(vf), (1.5 + Math.abs(vf) * 0.02) * dt);
  if (brake > 0) {
    if (vf > 0.3) vf -= Math.min(vf, brake * 26 * dt);
    else if (!(gas > 0)) vf = Math.max(-REVERSE_MAX, vf - brake * REVERSE_ACCEL * (1 - Math.max(0, -vf / REVERSE_MAX) ** 2) * dt);
  }
  if (hb && vf > 0.3) vf -= Math.min(vf, HB_DECEL * dt);
  p.reversing = vf < -0.3;
  p.braking = brake > 0 && vf > 0.3;
  p.handbrake = hb;

  // Drift entry and upkeep.
  const fwd = Math.abs(vf);
  if (gas > 0 && p.lastGas <= 0 && p.liftT < 1.2 && Math.abs(steer) > 0.55 && vf > 20 && p.drift < 0.5) {
    p.drift = 1; p.r += Math.sign(steer) * 0.9;                       // turn, lift, gas: the tail steps out
  }
  if (hb && vf > 8) { if (p.drift < 0.5) p.r += Math.sign(steer || p.r || 1) * 0.5; p.drift = 1; }
  if (gas > 0) p.liftT = 0; else p.liftT += dt;
  if (brake > 0 && gas <= 0) p.liftT = Math.min(p.liftT, 0.2);         // a brake tap counts as a lift
  p.lastGas = gas;
  if (p.drift > 0 && !hb) {
    let decay = 0;
    if (gas <= 0) decay += 0.9;                                         // off the gas: grip comes back
    if (Math.abs(steer) < 0.15) decay += 0.7;                           // straightened up
    if (fwd < DRIFT_MIN_V) decay += 2.5;
    if (Math.abs(p.beta) < 0.06 && Math.abs(steer) < 0.3) decay += 3;
    p.drift = Math.max(0, p.drift - decay * dt);
  }
  const drift = p.drift;
  if (p.finished) vf = Math.max(vf, 18);

  // Steering: the wheel angle shrinks with speed; grip caps the turn rate. Yaw follows quickly unless sliding.
  p.steer = steer;
  const delta = steer * 0.62 / (1 + Math.abs(vf) / 20);
  const cap = GRIP / Math.max(Math.abs(vf), 1);
  const rDes = clamp(vf * Math.tan(delta) / WHEELBASE, -cap, cap);
  // After an impact the tyres lose grip for a moment ("stun"), so hits turn into slides and spins.
  p.stun = Math.max(0, p.stun - dt * 1.4);
  const sliding = Math.abs(vl) > 3;
  const follow = sliding ? 2.5 : 10 * (1 - p.stun) + 1.2 * p.stun;
  // beta: how far the nose points away from where the car is going (positive = nose to the right).
  const beta = fwd > 1 ? -Math.atan2(vl, vf) : 0;
  p.beta = beta;
  const gripMul = (1 - 0.75 * p.stun) * (1 - (1 - (hb ? HB_GRIP : DRIFT_GRIP)) * drift);
  if (drift > 0.02) {
    // Drift yaw: the travel direction swings toward the nose (reduced grip), and the nose chases the angle you steer.
    const betaT = clamp(steer * (hb ? 1.05 : DRIFT_ANGLE), -1.2, 1.2);
    const turnV = Math.sign(beta) * Math.min(Math.abs(beta) * 8, 1) * GRIP * gripMul / Math.max(p.v, 4);
    const rDrift = clamp(turnV + (betaT - beta) * 3.2, -3, 3);
    const rN = p.r + (rDes - p.r) * Math.min(1, dt * follow);
    const rD = p.r + (rDrift - p.r) * Math.min(1, dt * 7);
    p.r = rN + (rD - rN) * drift;
  } else p.r += (rDes - p.r) * Math.min(1, dt * follow);

  // Tyres: kill sideways speed up to the grip limit. What is left is a slide.
  const g = GRIP * gripMul * dt;
  vl = Math.abs(vl) <= g ? 0 : vl - Math.sign(vl) * g;
  vf -= Math.abs(vl) * (0.12 - 0.08 * drift) * dt * Math.sign(vf);

  // Drift time and score; a drift worth the name pays out a boost when it ends.
  if (drift > 0.3 && Math.abs(beta) > 0.18 && fwd > DRIFT_MIN_V) { p.driftT += dt; p.driftScore += Math.abs(beta) * p.v * dt * 4; }
  else if (drift < 0.05 && p.driftT > 0) {
    if (p.driftT > 0.8) { p.boost = Math.min(1, Math.max(p.boost, p.driftT / 3)); ev.push({ type: 'drift', score: Math.round(p.driftScore), secs: p.driftT }); }
    p.driftT = 0; p.driftScore = 0;
  }
  p.slip = Math.min(1, Math.abs(vl) / 8);

  p.vs = vf * c - vl * sn; p.vx = vf * sn + vl * c;
  // The road bends under the car: rotate velocity and heading into the new road direction.
  const k = trk.sample(p.s).k, ang = k * p.vs * dt;
  const ca = Math.cos(ang), sa = Math.sin(ang), vs0 = p.vs;
  p.vs = vs0 * ca + p.vx * sa; p.vx = -vs0 * sa + p.vx * ca;
  p.psi = wrap(p.psi + p.r * dt - ang);
  p.s += p.vs * dt; p.x += p.vx * dt;
  p.vf = vf; p.v = Math.hypot(p.vs, p.vx); p.yaw = p.psi;
  p.topSpeed = Math.max(p.topSpeed, p.v);

  // Guard rails: bounce off.
  const [hlS, hwX] = extents(HL, HW, p.psi);
  const edge = trk.halfRoad - hwX - 0.15;
  p.scrape = 0;
  if (Math.abs(p.x) > edge) {
    const side = Math.sign(p.x), into = p.vx * side;
    p.x = side * edge;
    if (into > 0) {
      p.vx = -p.vx * 0.3;
      p.r += -side * Math.sign(p.vs) * Math.min(1.2, into * 0.06);
      p.vs *= 1 - Math.min(0.3, into * 0.02);
      if (into > 2) impactResult(p, mode, 'rail', into, 'rail', t, ev, false, side);
    }
    p.scrape = Math.min(1, p.v / 40);
    p.vs *= 1 - 0.5 * dt;
    if (!p.alive) return;
  }

  if (!p.finished && p.s >= trk.L) { p.finished = true; p.ft = t; ev.push({ type: 'finish', t }); }
  if (p.finished) return;

  // Every body that could touch us this step.
  const bodies = [];
  trk.forEachNear(t, p.s - 25, p.s + DRAFT_RANGE + 8, (lane, idx, cs, q) => {
    const key = lane.i * 100000 + idx;
    if (ctx.knocks && ctx.knocks.has(key)) return;
    const ty = lane.type[idx], veh = VEHICLES[ty];
    bodies.push({ kind: 'traffic', key, lane, idx, type: ty, col: lane.col[idx], s: cs, x: q.x, psi: q.psi,
      vs: q.vs, vx: q.vx, r: 0, hl: veh.len / 2 * 0.97, hw: veh.wid / 2 * 0.95, m: MASS[ty], dir: lane.dir, wake: WAKE[ty] });
  });
  if (ctx.knocks) ctx.knocks.forEachNear(t, p.s - 25, p.s + 25, trk, (e, q) => {
    const veh = VEHICLES[e.type];
    bodies.push({ kind: 'knocked', key: e.key, type: e.type, col: e.col, s: q.s, x: q.x, psi: q.psi, vs: q.vs, vx: q.vx, r: q.r, sink: q.sink,
      hl: veh.len / 2 * 0.97, hw: veh.wid / 2 * 0.95, m: MASS[e.type], dir: e.dir });
  });
  for (const o of ctx.others || []) {
    if (o.s - p.s > DRAFT_RANGE + 8 || p.s - o.s > 25) continue;
    bodies.push({ kind: 'player', key: 'p:' + o.key, s: o.s, x: o.x, psi: o.psi || 0, vs: o.vs || 0, vx: o.vx || 0, r: 0, hl: HL, hw: HW, m: MASS.player, wake: 1 });
  }

  const seen = new Set();
  let draft = 0;
  const ghost = t < p.ghostUntil;    // just reset: nothing can hit you yet
  for (const b of bodies) {
    if (!p.alive) break;
    const [bS, bX] = extents(b.hl, b.hw, b.psi);
    const ds = b.s - p.s, dx = b.x - p.x;
    // Slipstream: close behind something moving the same way, roughly in line with it.
    if (b.wake && b.vs > 8 && p.vs > 8) {
      const gapAhead = ds - bS - hlS;
      if (gapAhead > 0 && gapAhead < DRAFT_RANGE && Math.abs(dx) < (bX + hwX) * 0.85)
        draft = Math.max(draft, Math.pow(1 - gapAhead / DRAFT_RANGE, 0.7) * b.wake * Math.min(1, b.vs / 25));
    }
    const penS = hlS + bS - Math.abs(ds), penX = hwX + bX - Math.abs(dx);
    if (penS <= 0 || ghost) continue;
    if (b.sink > 0.3) continue;      // a wreck fading away
    if (penX <= 0) {
      // Alongside without touching: near misses and pass-by sounds (rail traffic only).
      if (b.kind !== 'traffic') continue;
      const gap = -penX;
      if (gap < 0.75) { seen.add(b.key); const prev = p.close.get(b.key); p.close.set(b.key, prev === undefined ? gap : Math.min(prev, gap)); }
      else if (gap < 3.5) { seen.add(b.key); p.passing.set(b.key, { gap, side: Math.sign(dx), rel: Math.abs(p.vs - b.vs) }); }
      continue;
    }
    // Contact normal: along the road (front/rear) or across it (side), from us toward them.
    const alongRoad = penS < penX;
    const nS = alongRoad ? Math.sign(ds) || 1 : 0, nX = alongRoad ? 0 : Math.sign(dx) || 1;
    const pen = alongRoad ? penS : penX;
    const closing = (p.vs - b.vs) * nS + (p.vx - b.vx) * nX;
    const repeat = t - (p.contacts.get(b.key) || -9) < 0.35;
    p.contacts.set(b.key, t);
    p.close.delete(b.key); p.passing.delete(b.key);
    // Separate: we take our share of the overlap (all of it against rail traffic, which only moves once knocked).
    const share = b.kind === 'player' ? 0.5 : b.kind === 'traffic' ? 1 : b.m / (b.m + MASS.player);
    p.s -= nS * (pen * share + 0.01); p.x -= nX * (pen * share + 0.01);
    if (closing <= 0) continue;
    const J = (1 + RESTITUTION) * closing / (1 / MASS.player + 1 / b.m);
    const jS = J * nS, jX = J * nX;
    p.vs -= jS / MASS.player; p.vx -= jX / MASS.player;
    // Spin from where the hit lands: a rear-quarter hit from the side turns the car round (a PIT).
    const cpS = ds / 2, cpX = dx / 2;
    const torque = (cpS * -jX - cpX * -jS) / MASS.player;
    p.r = clamp(p.r + torque * 0.35, -3.5, 3.5);
    p.stun = Math.max(p.stun, Math.min(1, closing / 7));
    // The other vehicle gets the opposite impulse: traffic leaves its lane.
    if (b.kind === 'traffic' || b.kind === 'knocked') {
      const kick = J / b.m;
      if ((!repeat && kick > 0.6) || kick > 2) {
        const tq = ((-cpS) * jX - (-cpX) * jS) / b.m;
        ev.push({ type: 'knock', knock: { key: b.key, t0: t, type: b.type, col: b.col, dir: b.dir,
          s: b.s, x: b.x, psi: b.psi, vs: b.vs + jS / b.m, vx: b.vx + jX / b.m, r: clamp(b.r + tq * 0.25, -4, 4) } });
      }
    }
    const what = b.kind === 'player' ? 'player' : !alongRoad ? (b.dir < 0 ? 'oncoming' : 'side') : b.dir < 0 ? 'head-on' : nS > 0 ? 'rear-end' : 'rear';
    impactResult(p, mode, b.kind === 'player' ? 'player' : 'traffic', closing, what, t, ev, repeat, nX || 0);
  }
  if (!p.alive) return;
  draft = Math.min(1, draft);
  p.draft += (draft - p.draft) * Math.min(1, dt * (draft > p.draft ? 2.5 : 0.8));   // builds quickly, fades slowly (a slingshot)
  for (const [key, gap] of p.close) if (!seen.has(key)) { p.close.delete(key); p.nearMisses++; ev.push({ type: 'near', gap }); }
  for (const [key, ps] of p.passing) if (!seen.has(key)) { p.passing.delete(key); ev.push({ type: 'pass', gap: ps.gap, side: ps.side, rel: ps.rel }); }
  if (p.contacts.size > 40) for (const [key, at] of p.contacts) if (t - at > 1) p.contacts.delete(key);
}
