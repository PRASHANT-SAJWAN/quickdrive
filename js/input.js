/* Gapline · js/input.js
   Keyboard and gamepad, merged into { gas, brake, steer } each frame. There is no mouse steering.
   steer is the steering wheel position (-1 full left, 1 full right). Keys turn the wheel gradually and it
   recentres when you let go; the car itself keeps whatever heading it has (see player.js). */
const keys = new Set();
const pressed = new Set();   // keys that went down since the last frame
let kbSteer = 0, lastDevice = 'keys';

addEventListener('keydown', e => {
  if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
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
  if (pedals === 'axes12') return { steer, gas: pedal(gp, 1), brake: pedal(gp, 2) };
  if (pedals === 'axes25') return { steer, gas: pedal(gp, 2), brake: pedal(gp, 5) };
  if (pedals === 'axis1split') { const y = gp.axes[1] || 0; return { steer, gas: Math.max(0, -y), brake: Math.max(0, y) }; }
  return { steer, gas: Math.max(rt, a ? 1 : 0), brake: lt };
}

/* settings.steerSpeed: how fast the keys turn the wheel (0.5 to 2). */
export function readInput(settings, dt) {
  const left = down('KeyA', 'ArrowLeft'), right = down('KeyD', 'ArrowRight');
  const target = (right ? 1 : 0) - (left ? 1 : 0);
  const sp = settings.steerSpeed || 1;
  const rate = target === 0 ? 4.5 : (kbSteer !== 0 && Math.sign(target) !== Math.sign(kbSteer) ? 6 : 2.2 * sp);
  kbSteer += Math.max(-rate * dt, Math.min(rate * dt, target - kbSteer));
  if (left || right) lastDevice = 'keys';

  let gas = down('KeyW', 'ArrowUp', 'Space') ? 1 : 0, brake = down('KeyS', 'ArrowDown') ? 1 : 0;
  const pad = padState(settings.pedals);
  if (pad) {
    if (pad.steer) lastDevice = 'pad';
    gas = Math.max(gas, pad.gas); brake = Math.max(brake, pad.brake);
  }
  const steer = lastDevice === 'pad' && pad ? pad.steer : kbSteer;
  return { gas, brake, steer: Math.max(-1, Math.min(1, steer)), source: lastDevice };
}
export function isDown(code) { return keys.has(code); }
