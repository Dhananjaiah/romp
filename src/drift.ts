// How a bubble moves, as plain maths, so a game can ask where a bubble was at any moment (no history kept) and the
// check can test it without a renderer. Used by Bubble Pop (src/games/bubbles.ts).
//
// A bubble rises at a steady speed and sways from side to side. A bubble flung out of a bigger one also starts with a
// push (vx0, vy0) that the air takes away (DRAG per second), so the little ones spray out, slow down and float up.
export type Drift = { x0: number; y0: number; vy: number; vx0: number; vy0: number; sway: number; w: number; ph: number };
export const DRAG = 3;

// Where the bubble is `age` seconds after it was made. Written into `out` (no allocation per frame).
export function driftAt(d: Drift, age: number, out: [number, number]) {
  const a = Math.max(0, age), push = (1 - Math.exp(-DRAG * a)) / DRAG;
  out[0] = d.x0 + d.vx0 * push + d.sway * (Math.sin(d.w * a + d.ph) - Math.sin(d.ph));
  out[1] = d.y0 + d.vy * a + d.vy0 * push;
  return out;
}

// The age to judge a touch against. A child reaches for the bubble they see, and what they see is `back` seconds old
// (the casting delay plus the tracker's). So a touch is judged against where the bubble was that long ago. A bubble
// that had not reached their screen yet cannot be touched: that answers -1.
export const judgedAge = (age: number, back: number) => (age < back ? -1 : age - back);
