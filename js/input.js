/* Gapline · js/input.js
   Keyboard and gamepad, merged into { gas, brake, steer } each frame. There is no mouse steering.
   steer is the steering wheel position (-1 full left, 1 full right). Keys turn the wheel gradually and it
   recentres when you let go; the car itself keeps whatever heading it has (see player.js). */
const keys = new Set();
const pressed = new Set();   // keys that went down since the last frame
let kbSteer = 0, lastDevice = 'keys';

/* Key bindings: each action has a main key (rebindable, kept in localStorage) plus fixed extras such as the arrows. */
export const ACTIONS = {
  gas: { label: 'Accelerate', def: 'KeyW', extra: ['ArrowUp'] },
  brake: { label: 'Brake / reverse', def: 'KeyS', extra: ['ArrowDown'] },
  handbrake: { label: 'Handbrake (hard stop)', def: 'Space', extra: [] },
  left: { label: 'Steer left', def: 'KeyA', extra: ['ArrowLeft'] },
  right: { label: 'Steer right', def: 'KeyD', extra: ['ArrowRight'] },
  honk: { label: 'Horn', def: 'KeyH', extra: [] },
  flash: { label: 'Flash headlights', def: 'KeyF', extra: [] },
  spray: { label: 'Washer spray (passenger)', def: 'KeyG', extra: [] },
  wipe: { label: 'Wipers and washer', def: 'KeyV', extra: [] },
  reset: { label: 'Reset car (back on the road)', def: 'KeyT', extra: [] },
  retry: { label: 'Retry (solo)', def: 'KeyR', extra: [] },
};
const BIND_KEY = 'gapline-keys';
let binds = {};
try { binds = JSON.parse(localStorage.getItem(BIND_KEY) || '{}') || {}; } catch (_) { binds = {}; }
export function keyFor(action) { return binds[action] || ACTIONS[action].def; }
export function setKey(action, code) {
  for (const a in ACTIONS) if (a !== action && keyFor(a) === code) binds[a] = keyFor(action);   // swap on conflict
  binds[action] = code;
  try { localStorage.setItem(BIND_KEY, JSON.stringify(binds)); } catch (_) { /* private mode */ }
}
export function resetKeys() { binds = {}; try { localStorage.removeItem(BIND_KEY); } catch (_) { /* private mode */ } }
const codesFor = a => [keyFor(a), ...ACTIONS[a].extra];
export function actionDown(a) { return codesFor(a).some(c => keys.has(c)); }
export function actionPressed(a) { return codesFor(a).some(c => pressed.has(c)); }
const ARROWS = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };
export function keyName(code) { return ARROWS[code] || code.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Numpad/, 'Num ') || code; }
/* While set, the next key press goes to this callback instead of the game (used by the rebinding screen). */
let capture = null;
export function captureKey(cb) { capture = cb; }

addEventListener('keydown', e => {
  if (capture) { e.preventDefault(); const cb = capture; capture = null; cb(e.code === 'Escape' ? null : e.code); return; }
  // Typing into a visible text field or dropdown is not driving. A hidden one that kept focus after its menu
  // closed must not swallow keys (that is what made W seem dead after using the lobby or settings).
  const el = e.target;
  if (el && /INPUT|SELECT|TEXTAREA/.test(el.tagName) && el.offsetParent !== null && !(el.type === 'checkbox' || el.type === 'range')) return;
  if (el && el.blur && el !== document.body && el.offsetParent === null) el.blur();
  if (!keys.has(e.code)) pressed.add(e.code);
  keys.add(e.code);
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

const down = (...codes) => codes.some(c => keys.has(c));
export function wasPressed(code) { return pressed.has(code); }
export function endFrame() { pressed.clear(); }

/* Wheel pedals report on axes, and the resting value differs by model (-1, 0 or 1).
   The first reading is taken as "released" and the pedal is how far it has moved from there. */
const rest = {};
function pedal(gp, i) {
  const v = gp.axes[i];
  if (v === undefined) return 0;
  const key = gp.index + ':' + i;
  if (!(key in rest)) rest[key] = v;
  const r = rest[key], span = r <= -0.5 ? 2 : r >= 0.5 ? -2 : 1;
  return Math.max(0, Math.min(1, (v - r) / span));
}
function padState(pedals) {
  const gp = navigator.getGamepads ? [...navigator.getGamepads()].find(Boolean) : null;
  if (!gp) return null;
  const ax = gp.axes[0] || 0;
  const steer = Math.abs(ax) > 0.08 ? Math.sign(ax) * ((Math.abs(ax) - 0.08) / 0.92) ** 1.4 : 0;
  const rt = gp.buttons[7] ? gp.buttons[7].value : 0, lt = gp.buttons[6] ? gp.buttons[6].value : 0;
  const a = gp.buttons[0] && gp.buttons[0].pressed;
  const hb = !!((gp.buttons[1] && gp.buttons[1].pressed) || (gp.buttons[5] && gp.buttons[5].pressed));
  if (pedals === 'axes12') return { steer, gas: pedal(gp, 1), brake: pedal(gp, 2), handbrake: hb };
  if (pedals === 'axes25') return { steer, gas: pedal(gp, 2), brake: pedal(gp, 5), handbrake: hb };
  if (pedals === 'axis1split') { const y = gp.axes[1] || 0; return { steer, gas: Math.max(0, -y), brake: Math.max(0, y), handbrake: hb }; }
  return { steer, gas: Math.max(rt, a ? 1 : 0), brake: lt, handbrake: hb };
}

/* settings.steerSpeed: how fast the keys turn the wheel (0.5 to 2). */
export function readInput(settings, dt) {
  const left = actionDown('left'), right = actionDown('right');
  const target = (right ? 1 : 0) - (left ? 1 : 0);
  const sp = settings.steerSpeed || 1;
  // A quick wheel: about 0.2 s to full lock, quicker still back to centre and when switching sides.
  const rate = target === 0 ? 8 : (kbSteer !== 0 && Math.sign(target) !== Math.sign(kbSteer) ? 11 : 4.6 * sp);
  kbSteer += Math.max(-rate * dt, Math.min(rate * dt, target - kbSteer));
  if (left || right) lastDevice = 'keys';

  let gas = actionDown('gas') ? 1 : 0, brake = actionDown('brake') ? 1 : 0, handbrake = actionDown('handbrake');
  const pad = padState(settings.pedals);
  if (pad) {
    if (pad.steer) lastDevice = 'pad';
    gas = Math.max(gas, pad.gas); brake = Math.max(brake, pad.brake); handbrake = handbrake || pad.handbrake;
  }
  const steer = lastDevice === 'pad' && pad ? pad.steer : kbSteer;
  return { gas, brake, handbrake, steer: Math.max(-1, Math.min(1, steer)), source: lastDevice };
}
export function isDown(code) { return keys.has(code); }
