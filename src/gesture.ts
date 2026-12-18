// Pausing without touching anything. The phone is across the room and the game is played by moving, so a round has to
// be stoppable by a pose: wrists crossed in an X over the head, held still for a moment — the referee's "stop". No game
// asks for it: jumping jacks pass through it in a blink, and arms crossed over the chest (a common way to hold them in
// a squat) stay well below the head. It reads the same whoever stands where.
// Pure functions on a player's rig (pose.ts: shoulder-widths from the middle of the shoulders, x toward screen-right,
// y up, each joint [x, y, visibility, vx, vy]), so `npm run check` can test them without a camera.

export const CROSS_HOLD = 1.2; // seconds the X has to be held
const WRIST = { left: 15, right: 16 } as const; // screen-left and screen-right wrists (MediaPipe numbering)

export function armsCrossed(rig: number[][]): boolean {
  const l = rig[WRIST.left], r = rig[WRIST.right], head = rig[0];
  if (!l || !r || l.length < 5 || r.length < 5) return false;
  if (l[2] < 0.5 || r[2] < 0.5) return false; // both wrists clearly seen
  const top = head && head[2] >= 0.5 ? head[1] : 0.7; // the nose; about here when the face is not seen
  const crossed = l[0] - r[0] > 0.1; // the left wrist has gone past the right one
  const over = Math.abs(l[0]) < 1.2 && Math.abs(r[0]) < 1.2; // above the body, not a reach out to one side
  const high = l[1] > top && r[1] > top; // both wrists above the nose
  const level = Math.abs(l[1] - r[1]) < 0.9; // one X, not one hand high and one low
  const still = [l, r].every((w) => Math.hypot(w[3], w[4]) < 3); // held, not a swing on its way through
  return crossed && over && high && level && still;
}

// Feed it every frame; it answers how far along the hold is (0..1), and 1 exactly once per hold. After it fires the
// arms have to come apart before it can fire again, so a resumed round does not pause itself straight away.
export function holdTimer(hold = CROSS_HOLD) {
  let held = 0, armed = true;
  const step = (on: boolean, dt: number) => {
    if (!on) { held = 0; armed = true; return 0; }
    if (!armed) return 0;
    held += Math.min(dt, 0.1);
    if (held < hold) return held / hold;
    held = 0; armed = false;
    return 1;
  };
  return Object.assign(step, { disarm: () => { held = 0; armed = false; } });
}
