/* Gapline · js/track.js
   Track definitions, the road's centre line and the traffic.
   Everything here is a pure function of the track definition: the same seed gives the same bends,
   hills and cars on every machine, and a car's position is a function of race time only.
   Track space: s = metres along the road, x = metres to the right of the centre line. */
import { mulberry32, hashStr } from './rng.js';

export const LANE_W = 3.6;      // lane width (m)
export const SHOULDER = 0.9;    // strip between the outer lane and the rail (m): too narrow to squeeze a car past traffic
export const STEP = 2;          // centre-line sample spacing (m)
export const S_MIN = -200;      // road starts this far behind the start line
export const RUNOUT = 900;      // road continues this far past the finish
export const TMAX = 420;        // longest race (s): oncoming traffic is generated to cover it
const LC_TIME = 3.2;            // seconds a traffic lane change takes
const LC_BLINK = 2.2;           // indicators come on this long before the car starts to move over

export const VEHICLES = [
  { id: 'car', len: 4.4, wid: 1.85, hgt: 1.45 },
  { id: 'van', len: 5.4, wid: 2.0, hgt: 2.25 },
  { id: 'truck', len: 12, wid: 2.5, hgt: 3.8 },
];
export const PLAYER_BOX = { len: 4.3, wid: 1.8 };

export const PALETTE = [0xe63946, 0xf1faee, 0x457b9d, 0x1d3557, 0xffb703, 0x2a9d8f, 0x8d99ae,
  0xe76f51, 0x6a4c93, 0x2b2d42, 0xbfc0c0, 0x90be6d, 0xf4a261, 0x3a86ff];

/* laneV: speeds (m/s) of the same-direction lanes, left to right. oncV: oncoming lanes, left to right.
   gapMin/gapMax: metres between bumpers. curve/hills: 0 = straight and flat. vmax: your top speed (m/s). */
const BASE_TRACKS = [
  { id: 'causeway', name: 'Sunset Causeway', theme: 'sunset', seed: 'causeway-1', length: 4500,
    same: 4, onc: 0, laneV: [33, 29, 25, 21], oncV: [], truckLanes: 2, gapMin: 22, gapMax: 120,
    curve: 1.1, hills: 0.5, switchbacks: 1, vmax: 72, blurb: 'Four lanes, one way, long sweeping bends. The place to learn the gaps.' },
  { id: 'neon', name: 'Neon Interchange', theme: 'neon', seed: 'neon-1', length: 5500,
    same: 5, onc: 0, laneV: [37, 33, 29, 25, 21], oncV: [], truckLanes: 2, gapMin: 18, gapMax: 85,
    curve: 0.9, hills: 0.3, switchbacks: 1, vmax: 78, blurb: 'Five packed lanes at night. Trucks hide what is behind them.' },
  { id: 'canyon', name: 'Canyon Two-Way', theme: 'canyon', seed: 'canyon-1', length: 5000,
    same: 2, onc: 2, laneV: [27, 21], oncV: [26, 22], truckLanes: 1, gapMin: 24, gapMax: 120,
    curve: 1.5, hills: 1.0, switchbacks: 2, vmax: 70, blurb: 'Two lanes each way through red rock. Overtake into oncoming traffic.' },
  { id: 'underpass', name: 'Concrete Underpass', theme: 'underpass', seed: 'underpass-1', length: 4000,
    same: 3, onc: 0, laneV: [32, 27, 22], oncV: [], truckLanes: 2, gapMin: 20, gapMax: 100,
    curve: 0.8, hills: 0.2, switchbacks: 1, vmax: 76, underpass: true, blurb: 'A city expressway under bridges and through a long tunnel. Fast, tight and loud.' },
  { id: 'pass', name: 'Whiteout Pass', theme: 'alpine', seed: 'pass-1', length: 6000,
    same: 3, onc: 1, laneV: [31, 26, 21], oncV: [25], truckLanes: 2, gapMin: 20, gapMax: 95,
    curve: 1.4, hills: 1.3, switchbacks: 3, vmax: 74, blurb: 'Snowy climbs, blind crests and one lane coming the other way.' },
];

function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
/* A new road every day, the same for everyone who plays it that day. */
function dailyTrack() {
  const key = todayKey(), r = mulberry32(hashStr('daily' + key));
  const themes = ['sunset', 'neon', 'canyon', 'alpine', 'underpass'];
  const layouts = [[4, 0], [3, 1], [2, 2], [5, 0], [3, 2]];
  const [same, onc] = layouts[Math.floor(r() * layouts.length)];
  const fast = 30 + Math.round(r() * 8);
  const laneV = Array.from({ length: same }, (_, i) => fast - i * 4);
  const oncV = Array.from({ length: onc }, (_, i) => 22 + i * 4 + Math.round(r() * 3));
  return { id: 'daily', name: `Daily Road ${key}`, theme: themes[Math.floor(r() * themes.length)], seed: 'daily-' + key,
    length: 4500 + Math.round(r() * 3) * 500, same, onc, laneV, oncV, truckLanes: Math.min(2, same),
    gapMin: 18 + Math.round(r() * 6), gapMax: 80 + Math.round(r() * 40), curve: 0.6 + r() * 0.8, hills: r() * 1.2, switchbacks: 1 + Math.floor(r() * 2),
    vmax: 70 + Math.round(r() * 8), blurb: 'A new road every day. Same traffic for everyone, until midnight.' };
}
/* Traffic density: the gaps between cars are divided by this. 'heavy' is the original spacing. */
/* Gaps between packs are stretched by this, so packs do not add cars overall. */
const SPREAD = 1.9;
export const DENSITY = { light: 0.5, normal: 0.7, heavy: 1 };
export const MODES = {
  classic: { name: 'Crash & stop', blurb: 'Touch any vehicle and your run is over.' },
  damage: { name: 'Damage', blurb: 'Bumps and swipes cost health; a hard hit or no health ends the run.' },
  bumper: { name: 'Bumper', blurb: 'Hit anything you like. Impacts slow and spin you, but the run never ends.' },
};
export function trackList() { return [...BASE_TRACKS, dailyTrack()]; }
export function trackById(id) { return trackList().find(t => t.id === id) || BASE_TRACKS[0]; }

function lowerBound(arr, v) {
  let lo = 0, hi = arr.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] < v) lo = m + 1; else hi = m; }
  return lo;
}

/* The road's curvature, sample by sample, from a list of seeded pieces: straights, bends and switchbacks
   (a U-turn one way, a short leg back, a U-turn the other way). Bends ease in and out so the wheel never jerks.
   def.curve scales how tight the bends are; def.switchbacks is how many pairs of U-turns the road has. */
function curvature(def, r, n) {
  const k = new Float32Array(n), L = def.length;
  const idx = s => Math.round((s - S_MIN) / STEP);
  let s = 260, h = 0;
  const turn = (angle, R, rampLen = 50) => {
    const kc = Math.sign(angle) / R, arc = Math.abs(angle) * R, len = arc + rampLen;
    for (let i = idx(s), e = idx(s + len); i <= e && i < n; i++) {
      const u = (S_MIN + i * STEP - s);
      const w = u < rampLen ? u / rampLen : u > len - rampLen ? (len - u) / rampLen : 1;
      k[i] += kc * Math.max(0, w);
    }
    s += len; h += angle;
  };
  const straight = len => { s += len; };
  const count = def.switchbacks || 0;
  const switchAt = Array.from({ length: count }, (_, j) => 400 + (L - 1500) * (j + 0.3 + r() * 0.4) / count);
  let side = r() < 0.5 ? -1 : 1;
  while (s < L - 350) {
    if (switchAt.length && s + 300 > switchAt[0]) {
      switchAt.shift();
      if (s + 1000 > L - 100) continue;
      if (Math.abs(h) > 0.05) turn(-h, 320);                        // line up with the road's main direction first
      straight(60 + r() * 80);
      const R = 62 + r() * 22;
      turn(side * Math.PI, R, 40);
      straight(140 + r() * 180);
      turn(-side * Math.PI, R + r() * 10, 40);
      straight(120 + r() * 100);
      side = -side;
      continue;
    }
    const roll = r();
    if (roll < 0.3) { straight(80 + r() * 240); continue; }
    const tight = Math.max(0.35, def.curve);
    let a = (0.35 + r() * 0.95) * Math.min(1.3, tight);
    let sign = Math.abs(h) > 0.55 ? -Math.sign(h) : r() < 0.5 ? -1 : 1;
    if (roll > 0.85) a *= 1.5;                                         // the odd big sweeper
    a = Math.min(a, 1.9);
    turn(sign * a, (150 + r() * 380) / tight);
  }
  return k;
}

/* Spatial grid over centre-line points, for "is another part of the road near here" questions. */
function roadGrid(px, pz, n) {
  const CELL = 50, map = new Map();
  for (let i = 0; i < n; i += 2) {
    const key = Math.floor(px[i] / CELL) * 100003 + Math.floor(pz[i] / CELL);
    let a = map.get(key); if (!a) map.set(key, a = []); a.push(i);
  }
  return {
    /* Calls cb(i, d2) for centre-line points within r metres of (x, z). */
    near(x, z, r, cb) {
      const c0 = Math.floor((x - r) / CELL), c1 = Math.floor((x + r) / CELL), d0 = Math.floor((z - r) / CELL), d1 = Math.floor((z + r) / CELL);
      for (let cx = c0; cx <= c1; cx++) for (let cz = d0; cz <= d1; cz++) {
        const a = map.get(cx * 100003 + cz); if (!a) continue;
        for (const i of a) { const dx = px[i] - x, dz = pz[i] - z, d2 = dx * dx + dz * dz; if (d2 < r * r) cb(i, d2); }
      }
    },
  };
}

export function buildTrack(def) {
  const rng = mulberry32(hashStr(def.seed));
  const nl = def.same + def.onc, W = nl * LANE_W;
  const L = def.length, sMax = L + RUNOUT, n = Math.ceil((sMax - S_MIN) / STEP) + 1;
  const px = new Float32Array(n), py = new Float32Array(n), pz = new Float32Array(n), hd = new Float32Array(n);
  const halfRoad = W / 2 + SHOULDER;
  // Lay the road out; if it would pass too close to itself, try the next layout from the same seed.
  let grid = null, layout = 0;
  for (let attempt = 0; attempt < 40; attempt++) {
    layout = attempt;
    const r = mulberry32(hashStr(def.seed + ':road:' + attempt));
    const k = curvature(def, r, n);
    const rp = () => r() * Math.PI * 2;
    const hills = [{ a: 6, l: 700 + r() * 600, p: rp() }, { a: 2.5, l: 260 + r() * 200, p: rp() }];
    const ramp = s => { const u = Math.min(1, Math.max(0, (s - 80) / 350)); return u * u * (3 - 2 * u); };
    const wave = (arr, s) => arr.reduce((acc, w) => acc + w.a * Math.sin((2 * Math.PI * s) / w.l + w.p), 0);
    let x = 0, z = 0, h = 0;
    for (let i = 0; i < n; i++) {
      const s = S_MIN + i * STEP;
      px[i] = x; pz[i] = z; hd[i] = h; py[i] = def.hills * ramp(s) * wave(hills, s);
      x += Math.sin(h) * STEP; z -= Math.cos(h) * STEP;
      h += k[i] * STEP;
    }
    grid = roadGrid(px, pz, n);
    const minSep = 2 * halfRoad + 40;
    let ok = true;
    for (let i = 0; i < n && ok; i += 4) grid.near(px[i], pz[i], minSep, j => { if (Math.abs(i - j) * STEP > 400) ok = false; });
    if (ok) break;
  }

  /* How far the verge can reach on each side before it meets the inside of a bend or another leg of the road. */
  const clearL = new Float32Array(n).fill(170), clearR = new Float32Array(n).fill(170);
  for (let i = 0; i < n; i++) {
    const kk = i < n - 1 ? (hd[i + 1] - hd[i]) / STEP : 0;
    if (kk > 1e-4) clearR[i] = Math.min(clearR[i], 0.8 / kk); else if (kk < -1e-4) clearL[i] = Math.min(clearL[i], 0.8 / -kk);
    const rx = Math.cos(hd[i]), rz = Math.sin(hd[i]);
    grid.near(px[i], pz[i], 360, (j, d2) => {
      if (Math.abs(i - j) * STEP < 300) return;
      const lat = (px[j] - px[i]) * rx + (pz[j] - pz[i]) * rz, d = Math.sqrt(d2) / 2 - 3;
      if (lat > 0) clearR[i] = Math.min(clearR[i], d); else clearL[i] = Math.min(clearL[i], d);
    });
  }
  for (const c of [clearL, clearR]) {                // widen the limit to its neighbourhood so the verge edge stays smooth
    const src = Float32Array.from(c);
    for (let i = 0; i < n; i++) { let m = 1e9; for (let j = Math.max(0, i - 25); j < Math.min(n, i + 25); j++) m = Math.min(m, src[j]); c[i] = Math.max(halfRoad + 2, m); }
  }

  /* Traffic: each lane runs at one speed, so cars in a lane never catch each other.
     A car's position at race time t is s0 + dir * v * t. */
  const lanes = [];
  for (let i = 0; i < nl; i++) {
    const onc = i < def.onc, dir = onc ? -1 : 1;
    const v = onc ? def.oncV[i] : def.laneV[i - def.onc];
    const allowTruck = onc || i >= nl - def.truckLanes;
    const dens = DENSITY[def.density] || DENSITY.normal;
    const gmin = def.gapMin * (onc ? 1.5 : 1) / dens, gmax = def.gapMax * (onc ? 1.7 : 1) / dens;
    const sEnd = onc ? L + v * TMAX + 200 : L + 300;
    // Edge lanes (next to a rail) get more cars, so the sides of the road are not an easy way through.
    const edgeLane = i === 0 || i === nl - 1, outward = i === 0 ? -1 : i === nl - 1 ? 1 : 0;
    const laneGap = edgeLane ? 0.75 : 1;
    const s0 = [], type = [], col = [], off = [];
    let cursor = 60 + rng() * gmin, pack = 0;   // traffic holds still during the countdown (see main.js)
    while (cursor < sEnd) {
      const r = rng();
      const t = allowTruck && r < 0.14 ? 2 : r < 0.32 ? 1 : 0;
      const veh = VEHICLES[t], half = veh.len / 2;
      // Where in the lane the car sits: a little random drift, and edge-lane cars hug the rail side.
      const room = LANE_W / 2 - veh.wid / 2 - 0.12;
      off.push(Math.max(-room, Math.min(room, (rng() - 0.5) * 0.8 + outward * 0.35)));
      s0.push(cursor + half); type.push(t); col.push(Math.floor(rng() * PALETTE.length));
      // Random spacing: sometimes a pack of 2-4 cars close together, sometimes a lone car, now and then a long gap.
      let gap;
      if (pack > 0) { pack--; gap = gmin * (0.45 + rng() * 0.5); }
      else {
        const roll = rng();
        if (roll < 0.28) { pack = 1 + Math.floor(rng() * 3); gap = gmin * (0.5 + rng() * 0.5); }
        else if (roll < 0.36) gap = gmax * (1 + rng() * 0.8) * SPREAD;
        else gap = (gmin + Math.pow(rng(), 1.6) * (gmax - gmin)) * SPREAD;
      }
      cursor += half * 2 + gap * laneGap;
    }
    lanes.push({ i, x: -W / 2 + LANE_W * (i + 0.5), dir, v, s0: Float32Array.from(s0), type: Uint8Array.from(type), col: Uint8Array.from(col), off: Float32Array.from(off) });
  }

  /* Lane changes. Some cars signal and move into the next lane, usually a few seconds before you reach them,
     so you cannot read the gaps from lane speeds alone. Each change is fixed when the track is built:
     the car picks a time and a gap in the target lane that is still free when it gets there, then takes that
     lane's speed. Every machine computes the same changes, so nothing is sent over the network. */
  const changers = [];
  {
    const cr = mulberry32(hashStr(def.seed + ':changes'));
    const P_CHANGE = 0.4, vRef = 0.8 * def.vmax;
    const merged = lanes.map(() => []);         // cars that moved into each lane: their position in that lane's frame
    for (const A of lanes) {
      A.tc = new Float32Array(A.s0.length).fill(Infinity);
      A.to = new Int8Array(A.s0.length).fill(-1);
    }
    for (const A of lanes) {
      const dir = A.dir, arr = A.s0;
      for (let k = 0; k < arr.length; k++) {
        const meetAt = dir > 0 ? arr[k] / Math.max(6, vRef - A.v) * vRef : arr[k] / (vRef + A.v) * vRef;
        if (meetAt > L + 100) continue;                // you never reach this car
        if (cr() > P_CHANGE) continue;
        const opts = [A.i - 1, A.i + 1].filter(j => j >= 0 && j < nl && lanes[j].dir === dir);
        if (!opts.length) continue;
        tries: for (let attempt = 0; attempt < 5; attempt++) {
          const B = lanes[opts[Math.floor(cr() * opts.length)]];
          const vA = A.v, vB = B.v, T = LC_TIME;
          const tMeet = dir > 0 ? arr[k] / Math.max(6, vRef - vA) : arr[k] / (vRef + vA);
          const tc = tMeet - (dir > 0 ? 1.5 + cr() * 6 : 2 + cr() * 4);
          if (tc < 3 || tc > TMAX) continue tries;
          const sAt = arr[k] + dir * vA * tc;
          if (sAt < 150 || sAt > L - 60) continue tries;
          const len = VEHICLES[A.type[k]].len;
          // Room ahead and behind in its own lane while it speeds up or slows down to the new lane's speed.
          const ahead = k + dir, behind = k - dir, need = Math.abs(vB - vA) * T / 2 + 6;
          const roomTo = j => (j >= 0 && j < arr.length ? Math.abs(arr[j] - arr[k]) - (VEHICLES[A.type[j]].len + len) / 2 : 1e9);
          if (vB > vA && roomTo(ahead) < need) continue tries;
          if (vB < vA && roomTo(behind) < need) continue tries;
          // A free slot in the target lane, from the moment it starts moving over until for ever.
          const fB = sAt + dir * ((vA + vB) / 2 * T - vB * (tc + T));
          const clr = Math.abs(vA - vB) * T / 2 + 9;
          let free = true;
          for (let j = Math.max(0, lowerBound(B.s0, fB - 40)); j < B.s0.length && B.s0[j] < fB + 40; j++)
            if (Math.abs(B.s0[j] - fB) < (VEHICLES[B.type[j]].len + len) / 2 + clr) { free = false; break; }
          if (free) for (const m of merged[B.i]) if (Math.abs(m.f - fB) < (m.len + len) / 2 + clr) { free = false; break; }
          if (!free) continue tries;
          A.tc[k] = tc; A.to[k] = B.i;
          merged[B.i].push({ f: fB, len });
          changers.push({ lane: A, k, tc, B, sAt });
          break;
        }
      }
    }
    changers.sort((a, b) => a.tc - b.tc);
  }
  const pose = { s: 0, x: 0, vs: 0, vx: 0, psi: 0, blink: 0, brake: false };
  const basePose = (lane, k, t) => {
    pose.s = lane.s0[k] + lane.dir * lane.v * t; pose.x = lane.x + lane.off[k];
    pose.vs = lane.dir * lane.v; pose.vx = 0; pose.psi = lane.dir > 0 ? 0 : Math.PI; pose.brake = false;
    const tc = lane.tc[k];
    pose.blink = t > tc - LC_BLINK ? Math.sign(lanes[lane.to[k]].x - lane.x) : 0;
    return pose;
  };
  const changePose = (c, t) => {
    const A = c.lane, B = c.B, k = c.k, dir = A.dir, vA = A.v, vB = B.v, T = LC_TIME, u = t - c.tc;
    const xA = A.x + A.off[k], xB = B.x + A.off[k] * 0.5;
    if (u < T) {
      const e = u / T, sm = e * e * (3 - 2 * e);
      pose.s = c.sAt + dir * (vA * u + (vB - vA) * u * u / (2 * T));
      pose.vs = dir * (vA + (vB - vA) * e);
      pose.x = xA + (xB - xA) * sm; pose.vx = (xB - xA) * 6 * e * (1 - e) / T;
      pose.blink = Math.sign(xB - xA); pose.brake = vB < vA - 0.5;
    } else {
      pose.s = c.sAt + dir * ((vA + vB) / 2 * T + vB * (u - T));
      pose.vs = dir * vB; pose.x = xB; pose.vx = 0; pose.blink = 0; pose.brake = false;
    }
    pose.psi = Math.atan2(pose.vx, pose.vs);
    return pose;
  };

  /* Road works: a few stretches with cones, barriers and warning signs at the edge (or on the centre line of a two-way road). */
  const works = [];
  {
    const wr = mulberry32(hashStr(def.seed + ':works'));
    const count = 2 + Math.floor(wr() * 3);
    for (let j = 0; j < count; j++) {
      const s0 = 500 + (L - 900) * (j + wr() * 0.6) / count, len = 160 + wr() * 220;
      const where = def.onc && wr() < 0.5 ? 'centre' : wr() < 0.5 ? 'left' : 'right';
      works.push({ s0, s1: s0 + len, where });
    }
  }

  const trk = {
    def, L, W, nl, lanes, n, px, py, pz, hd, layout, clearL, clearR, works, changers,
    /* True if world point (x, z) is within `margin` metres of the road surface anywhere along the track. */
    nearRoad(x, z, margin) { let hit = false; grid.near(x, z, halfRoad + margin, () => { hit = true; }); return hit; },
    /* Start grid: one slot per same-direction lane per row, rows 9 m apart behind the line. */
    gridSlots(count) {
      const slots = [];
      const want = count * 2 + (nl - def.onc);   // spare slots, at least a row behind, so the shuffle mixes lanes and rows
      for (let row = 0; slots.length < want; row++) for (let i = def.onc; i < nl && slots.length < want; i++) slots.push({ s: -row * 9, x: -W / 2 + LANE_W * (i + 0.5) });
      return slots;
    },
    halfRoad,
    startX: -W / 2 + LANE_W * (def.onc + Math.floor(def.same / 2) + 0.5),
    laneX: i => -W / 2 + LANE_W * (i + 0.5),
    /* Interpolated centre-line sample at distance s. */
    sample(s, out = {}) {
      let f = (s - S_MIN) / STEP;
      if (f < 0) f = 0; else if (f > n - 1.001) f = n - 1.001;
      const i = Math.floor(f), u = f - i;
      out.x = px[i] + (px[i + 1] - px[i]) * u;
      out.y = py[i] + (py[i + 1] - py[i]) * u;
      out.z = pz[i] + (pz[i + 1] - pz[i]) * u;
      out.h = hd[i] + (hd[i + 1] - hd[i]) * u;
      out.slope = (py[i + 1] - py[i]) / STEP;
      out.k = (hd[i + 1] - hd[i]) / STEP;
      return out;
    },
    /* World position of track point (s, lateral). Heading h: forward = (sin h, 0, -cos h), right = (cos h, 0, sin h). */
    world(s, lat, out = {}) {
      this.sample(s, out);
      out.x += Math.cos(out.h) * lat; out.z += Math.sin(out.h) * lat;
      return out;
    },
    /* Calls cb(lane, index, s, pose) for every vehicle whose centre is within [sLo, sHi] at race time t.
       pose = { s, x, vs, vx, psi, blink (-1 left, 1 right, 0 off), brake }; it is reused, so copy what you keep. */
    forEachNear(t, sLo, sHi, cb) {
      for (const lane of lanes) {
        const off = lane.dir * lane.v * t;
        const arr = lane.s0;
        let k = lowerBound(arr, sLo - off - 8);
        const hi = sHi - off + 8;
        for (; k < arr.length && arr[k] <= hi; k++) if (t < lane.tc[k]) cb(lane, k, arr[k] + off, basePose(lane, k, t));
      }
      for (const c of changers) {
        if (c.tc > t) break;
        const q = changePose(c, t);
        if (q.s >= sLo - 8 && q.s <= sHi + 8) cb(c.lane, c.k, q.s, q);
      }
    },
  };
  return trk;
}
