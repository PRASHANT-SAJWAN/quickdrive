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
    curve: 0.8, hills: 0.5, vmax: 72, blurb: 'Four lanes, one way, long sweeping bends. The place to learn the gaps.' },
  { id: 'neon', name: 'Neon Interchange', theme: 'neon', seed: 'neon-1', length: 5500,
    same: 5, onc: 0, laneV: [37, 33, 29, 25, 21], oncV: [], truckLanes: 2, gapMin: 18, gapMax: 85,
    curve: 0.6, hills: 0.3, vmax: 78, blurb: 'Five packed lanes at night. Trucks hide what is behind them.' },
  { id: 'canyon', name: 'Canyon Two-Way', theme: 'canyon', seed: 'canyon-1', length: 5000,
    same: 2, onc: 2, laneV: [27, 21], oncV: [26, 22], truckLanes: 1, gapMin: 24, gapMax: 120,
    curve: 1.2, hills: 1.0, vmax: 70, blurb: 'Two lanes each way through red rock. Overtake into oncoming traffic.' },
  { id: 'underpass', name: 'Concrete Underpass', theme: 'underpass', seed: 'underpass-1', length: 4000,
    same: 3, onc: 0, laneV: [32, 27, 22], oncV: [], truckLanes: 2, gapMin: 20, gapMax: 100,
    curve: 0.5, hills: 0.2, vmax: 76, underpass: true, blurb: 'A city expressway under bridges and through a long tunnel. Fast, tight and loud.' },
  { id: 'pass', name: 'Whiteout Pass', theme: 'alpine', seed: 'pass-1', length: 6000,
    same: 3, onc: 1, laneV: [31, 26, 21], oncV: [25], truckLanes: 2, gapMin: 20, gapMax: 95,
    curve: 1.0, hills: 1.3, vmax: 74, blurb: 'Snowy climbs, blind crests and one lane coming the other way.' },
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
    gapMin: 18 + Math.round(r() * 6), gapMax: 80 + Math.round(r() * 40), curve: 0.5 + r() * 0.7, hills: r() * 1.2,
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

export function buildTrack(def) {
  const rng = mulberry32(hashStr(def.seed));
  const nl = def.same + def.onc, W = nl * LANE_W;
  const L = def.length, sMax = L + RUNOUT, n = Math.ceil((sMax - S_MIN) / STEP) + 1;
  const px = new Float32Array(n), py = new Float32Array(n), pz = new Float32Array(n), hd = new Float32Array(n);
  const rp = () => rng() * Math.PI * 2;
  const bends = [{ a: 0.55, l: 900 + rng() * 700, p: rp() }, { a: 0.3, l: 380 + rng() * 420, p: rp() }, { a: 0.15, l: 200 + rng() * 150, p: rp() }];
  const hills = [{ a: 6, l: 700 + rng() * 600, p: rp() }, { a: 2.5, l: 260 + rng() * 200, p: rp() }];
  const kmax = def.curve / 450;
  const ramp = s => { const u = Math.min(1, Math.max(0, (s - 80) / 350)); return u * u * (3 - 2 * u); };
  const wave = (arr, s) => arr.reduce((acc, w) => acc + w.a * Math.sin((2 * Math.PI * s) / w.l + w.p), 0);
  let x = 0, z = 0, h = 0;
  for (let i = 0; i < n; i++) {
    const s = S_MIN + i * STEP;
    px[i] = x; pz[i] = z; hd[i] = h; py[i] = def.hills * ramp(s) * wave(hills, s);
    x += Math.sin(h) * STEP; z -= Math.cos(h) * STEP;
    h += kmax * ramp(s) * wave(bends, s) * STEP;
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

  const trk = {
    def, L, W, nl, lanes, n, px, py, pz, hd,
    /* Start grid: one slot per same-direction lane per row, rows 9 m apart behind the line. */
    gridSlots(count) {
      const slots = [];
      const want = count * 2 + (nl - def.onc);   // spare slots, at least a row behind, so the shuffle mixes lanes and rows
      for (let row = 0; slots.length < want; row++) for (let i = def.onc; i < nl && slots.length < want; i++) slots.push({ s: -row * 9, x: -W / 2 + LANE_W * (i + 0.5) });
      return slots;
    },
    halfRoad: W / 2 + SHOULDER,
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
    /* Calls cb(lane, index, s) for every vehicle whose centre is within [sLo, sHi] at race time t. */
    forEachNear(t, sLo, sHi, cb) {
      for (const lane of lanes) {
        const off = lane.dir * lane.v * t;
        const arr = lane.s0;
        let k = lowerBound(arr, sLo - off - 8);
        const hi = sHi - off + 8;
        for (; k < arr.length && arr[k] <= hi; k++) cb(lane, k, arr[k] + off);
      }
    },
  };
  return trk;
}
