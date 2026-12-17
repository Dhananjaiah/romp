// Strike's judging, kept apart from the game so `npm run check` can test it without a GPU.
// Every time here is on the game's own clock, in seconds. A move reaches the game `delay` seconds after the player made
// it: the screen showed them an older picture than the game is drawing (casting to a TV adds a lot), and the tracker
// took a moment to read the camera. So a move is judged at the time the player saw, which is the time it arrived less
// that delay (inputDelay() in pose.ts). A strike thrown right on the beat on a slow screen is still right on the beat.

export const PERFECT = 0.13, GOOD = 0.3, LATE = 0.4; // seconds either side of the beat; LATE = how long a pad waits after it
export type Grade = 'perfect' | 'good' | 'ok';

// A strike that arrived at `now`, against a pad that went up at `shown` and is due at `due`.
// null: it does not count, because the player could not have seen the pad yet, or the pad had already gone.
export function grade(now: number, delay: number, shown: number, due: number): Grade | null {
  const seen = now - delay, off = seen - due;
  if (seen < shown || off > LATE) return null;
  return Math.abs(off) <= PERFECT ? 'perfect' : Math.abs(off) <= GOOD ? 'good' : 'ok';
}
// The pad has gone from the player's screen without being hit.
export const missed = (now: number, delay: number, due: number) => now - delay > due + LATE;

// The first point of a grid (every `step` seconds from `origin`) at or after t: pads land on the music's beat.
export const onGrid = (t: number, origin: number, step: number) => origin + Math.ceil((t - origin) / step - 1e-9) * step;

const segDist = (px: number, py: number, ax: number, ay: number, bx: number, by: number) => {
  const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
};
// A limb's recent path, newest first: [t, x, y] per frame, `count` of them. Did any of its last `steps` moves pass within
// r of (x, y)? A fast kick can cross a pad between two camera frames, so the line between them counts, not just the points.
export function through(path: Float32Array, count: number, x: number, y: number, r: number, steps = 4) {
  if (count < 1) return false;
  if (count === 1) return Math.hypot(path[1] - x, path[2] - y) <= r;
  for (let k = 0; k < Math.min(steps, count - 1); k++) if (segDist(x, y, path[3 * k + 4], path[3 * k + 5], path[3 * k + 1], path[3 * k + 2]) <= r) return true;
  return false;
}

// Ducking: `history` is [t, low (0 or 1)] per frame, newest first. Was the player down at any moment that, as they saw
// it, fell between `before` seconds ahead of the bar reaching them and `after` seconds behind it?
export const DUCK_BEFORE = 0.3, DUCK_AFTER = 0.15;
export function ducked(history: Float32Array, count: number, delay: number, due: number) {
  for (let k = 0; k < count; k++) {
    const seen = history[2 * k] - delay;
    if (seen >= due - DUCK_BEFORE && seen <= due + DUCK_AFTER && history[2 * k + 1] > 0) return true;
  }
  return false;
}
// Long enough after the bar has passed (as the player saw it) to say whether they got under it.
export const duckDone = (now: number, delay: number, due: number) => now - delay > due + DUCK_AFTER;
