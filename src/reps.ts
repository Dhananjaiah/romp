// HIIT's rep counters, kept apart from the game so `npm run check` can test them without a camera or a GPU.
//
// Every counter reads the player's whole body as pose.ts gives it: `rig` is each landmark as [x, y, visibility, vx, vy]
// in shoulder-widths from the middle of the shoulders, x toward screen-right, y up. `lift` is how far the shoulders sit
// above (>0) or below (<0) the player's own standing height, and `steer` is -1..1 for a lean or a side-step. All three
// are measured against the player's own body, so how far they stand from the camera does not matter.
//
// A rep is a there-and-back: a signal has to reach one line, then come back past a second line before the next rep can
// count. The gap between the two lines is what stops tracker jitter at one edge from counting as many reps. A rep is
// counted the moment the far line is reached, so the count ticks up while the player is still in the move.
// The lines are guesses until they are tuned on a real phone at playing distance: TUNE below holds them all.

export type Body = { rig: number[][]; lift: number; steer: number };
export type Move = 'jacks' | 'squats' | 'knees' | 'punches' | 'shuffle' | 'reach' | 'march' | 'lifts' | 'bends' | 'breathe';
// step() answers 1 when a rep counted this frame, -1 when the player just did part of a rep (see `cue`), 0 otherwise.
export type Counter = { reps: number; good: number; cue: string; need: string; step: (b: Body) => 0 | 1 | -1 };

const J = { head: 0, wrists: [15, 16], hips: [23, 24], knees: [25, 26] } as const;
export const SEEN = 0.5; // landmark visibility below this = not seen

// Where each line sits. Squat depth is a shoulder drop in shoulder-widths; a deep squat drops them about one.
export const TUNE = {
  jacks: { up: 0.7, down: -0.1, half: 0.25 }, // both wrists above the head, then back below the shoulders
  squats: { count: 0.5, reset: 0.2, half: 0.3, deep: 0.8 }, // shoulder drop: counts at 0.5, back up past 0.2, "good depth" at 0.8
  knees: { up: -0.55, down: -0.9, half: -0.75 }, // knee height measured from the hip: a high knee comes up level with it
  march: { up: -0.85, down: -1.05 },
  punches: { up: 1.1, down: 0.5, half: 0.75 }, // a wrist straight up over the head, then back to the guard
  lifts: { up: 0.9, down: 0.4 },
  shuffle: { side: 0.6 }, // a step (or a lean) far enough to one side, then to the other
  reach: { low: 0.35, lowBlind: -2.3, high: 0.7, drop: 0.3 }, // hands down by the knees, then both up over the head
} as const;

const y = (b: Body, k: number) => (b.rig.length === 33 && b.rig[k][2] >= SEEN ? b.rig[k][1] : null);

// A signal that goes out to `on` and back to `off` (on > off). `half`: the player went past `half` but turned back before
// `on`: a part rep, worth a cue. `deep`: a counted rep that also went past `deep` is a good one (squat depth).
function cycle(on: number, off: number, half = Infinity, deep = Infinity) {
  const s = { armed: true, peak: -Infinity, good: false, cued: false };
  return (v: number | null): 0 | 1 | -1 | 2 => { // 2 = the rep that just finished went past `deep`
    if (v === null) return 0;
    s.peak = Math.max(s.peak, v);
    if (s.armed && v >= on) { s.armed = false; s.peak = v; return 1; }
    if (!s.armed && v >= deep && !s.good) { s.good = true; return 2; }
    if (v <= off) {
      const part = s.armed && s.peak >= half && s.peak < on && !s.cued;
      s.armed = true; s.peak = v; s.good = false; s.cued = false;
      if (part) return -1;
    }
    return 0;
  };
}

export function counter(move: Move): Counter {
  const c: Counter = { reps: 0, good: 0, cue: '', need: '', step: () => 0 };
  const tally = (r: 0 | 1 | -1 | 2, cue = ''): 0 | 1 | -1 => {
    if (r === 1) { c.reps++; return 1; }
    if (r === 2) { c.good++; return 0; }
    if (r === -1 && cue) { c.cue = cue; return -1; }
    return 0;
  };
  // One counter per side, for moves done one side at a time: each side's rep counts.
  const sides = (on: number, off: number, half: number, get: (b: Body, side: number) => number | null, need: string, cue = '') => {
    const both = [cycle(on, off, half), cycle(on, off, half)];
    return (b: Body) => {
      let out: 0 | 1 | -1 = 0, miss = false;
      for (const side of [0, 1]) {
        const v = get(b, side);
        if (v === null) { miss = true; continue; }
        const r = tally(both[side](v), cue);
        if (r && out !== 1) out = r;
      }
      c.need = miss ? need : '';
      return out;
    };
  };
  const both = (get: (b: Body) => number | null, need: string, on: number, off: number, half: number, cue = '', deep = Infinity) => {
    const one = cycle(on, off, half, deep);
    return (b: Body) => { const v = get(b); c.need = v === null ? need : ''; return tally(one(v), cue); };
  };
  const wrists = (b: Body) => { const l = y(b, J.wrists[0]), r = y(b, J.wrists[1]); return l === null || r === null ? null : [l, r]; };
  const kneeOverHip = (b: Body, side: number) => { const k = y(b, J.knees[side]), h = y(b, J.hips[side]); return k === null || h === null ? null : k - h; };

  switch (move) {
    case 'jacks': // arms decide: feet are often out of the picture on a phone, and the arms are the bigger, surer signal
      c.step = both((b) => { const w = wrists(b); return w && Math.min(w[0], w[1]); }, 'hands', TUNE.jacks.up, TUNE.jacks.down, TUNE.jacks.half, 'Arms all the way up');
      break;
    case 'squats': // the shoulders' drop below standing height: no need to see the knees, and it reads the depth
      c.step = both((b) => (b.rig.length === 33 ? -b.lift : null), 'body', TUNE.squats.count, TUNE.squats.reset, TUNE.squats.half, 'Sit a little lower', TUNE.squats.deep);
      break;
    case 'knees':
      c.step = sides(TUNE.knees.up, TUNE.knees.down, TUNE.knees.half, kneeOverHip, 'knees', 'Knees up to hip height');
      break;
    case 'march':
      c.step = sides(TUNE.march.up, TUNE.march.down, Infinity, kneeOverHip, 'knees');
      break;
    case 'punches':
      c.step = sides(TUNE.punches.up, TUNE.punches.down, TUNE.punches.half, (b, side) => y(b, J.wrists[side]), 'hands', 'Reach all the way up');
      break;
    case 'lifts':
      c.step = sides(TUNE.lifts.up, TUNE.lifts.down, Infinity, (b, side) => y(b, J.wrists[side]), 'hands');
      break;
    case 'shuffle': { // a touch on each side counts; the same side twice in a row does not
      let last = 0;
      c.step = (b) => {
        if (b.rig.length !== 33) { c.need = 'body'; return 0; }
        c.need = '';
        const at = b.steer >= TUNE.shuffle.side ? 1 : b.steer <= -TUNE.shuffle.side ? -1 : 0;
        if (!at || at === last) return 0;
        last = at; c.reps++;
        return 1;
      };
      break;
    }
    case 'reach': { // touch down low, then reach up high: one rep. Reaching up again without going down is a part rep.
      let low = false, high = false, cued = false;
      c.step = (b) => {
        const w = wrists(b);
        if (!w) { c.need = 'hands'; return 0; }
        c.need = '';
        const knee = Math.max(y(b, J.knees[0]) ?? -Infinity, y(b, J.knees[1]) ?? -Infinity), top = Math.max(w[0], w[1]), up = Math.min(w[0], w[1]);
        if (top <= (isFinite(knee) ? knee + TUNE.reach.low : TUNE.reach.lowBlind)) { low = true; cued = false; }
        if (up >= TUNE.reach.high && !high) {
          high = true;
          if (low) { low = false; c.reps++; return 1; }
          if (c.reps && !cued) { cued = true; c.cue = 'Touch right down low'; return -1; }
        }
        if (top < TUNE.reach.drop) high = false;
        return 0;
      };
      break;
    }
    default: // bends and breathe are cool-down moves: done slowly, to a timer, not counted
      c.step = () => 0;
  }
  return c;
}

// ---- the plan --------------------------------------------------------------------------------------------------------
export type Phase = { kind: 'warm' | 'ready' | 'work' | 'rest' | 'cool'; move: Move; len: number; set: number };
export const WORK = 40, REST = 20, WARM = 20, COOL = 20, READY = 15, ROUND_REST = 30;
export const CIRCUIT: Move[] = ['jacks', 'squats', 'knees', 'punches', 'shuffle', 'reach'];
// Lengths: Quick is the first four moves once, Standard all six once, Long all six twice.
export const LENGTHS: Record<string, { moves: number; sets: number }> = { quick: { moves: 4, sets: 1 }, '': { moves: 6, sets: 1 }, long: { moves: 6, sets: 2 } };

export function plan(mode: string): Phase[] {
  const { moves, sets } = LENGTHS[mode] ?? LENGTHS[''], list = CIRCUIT.slice(0, moves), out: Phase[] = [];
  out.push({ kind: 'warm', move: 'march', len: WARM, set: 0 }, { kind: 'warm', move: 'lifts', len: WARM, set: 0 }, { kind: 'ready', move: list[0], len: READY, set: 1 });
  for (let s = 1; s <= sets; s++)
    list.forEach((move, i) => {
      out.push({ kind: 'work', move, len: WORK, set: s });
      const next = list[(i + 1) % list.length], last = i === list.length - 1;
      if (!(last && s === sets)) out.push({ kind: 'rest', move: next, len: last ? ROUND_REST : REST, set: last ? s + 1 : s });
    });
  out.push({ kind: 'cool', move: 'bends', len: COOL, set: 0 }, { kind: 'cool', move: 'breathe', len: COOL, set: 0 });
  return out;
}

// ---- effort ------------------------------------------------------------------------------------------------------------
// Reps a reasonably fit adult might do in a 40-second set at stage 1 (high knees, punches and the shuffle count each
// side). Guesses until real rounds come in. Higher stages raise the target by `hardness`.
export const TARGET: Partial<Record<Move, number>> = { jacks: 22, squats: 14, knees: 40, punches: 44, shuffle: 24, reach: 12 };
export const targetFor = (move: Move, hard: number, len = WORK) => Math.max(1, Math.round((TARGET[move] ?? 10) * hard * (len / WORK)));
export const STEADY_GAP = 4; // seconds without a rep that break "kept moving"
// A set's points: 20 for the stage-1 target's worth of reps (more reps, more points, whatever the stage), plus 10 (×
// hardness) for reaching this stage's target, plus 5 for keeping going all the way through.
export function setPoints(move: Move, reps: number, hard: number, steady: boolean, len = WORK) {
  const base = targetFor(move, 1, len), onPace = reps >= targetFor(move, hard, len);
  return { points: Math.round((reps * 20) / base + (onPace ? 10 * hard : 0) + (steady && reps > 0 ? 5 : 0)), onPace };
}
