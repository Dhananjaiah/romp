// Rep Coach's form checks, kept apart from the game so `npm run check` can test them without a camera or a GPU.
//
// The counting itself is HIIT Circuit's (reps.ts): the same counters, so a squat counts the same in both games. This
// file watches each rep the counter counts and says, once the rep is over, whether it was a good one and if not why.
// It reads the same body rig as reps.ts (shoulder-widths from the middle of the shoulders, x toward screen-right, y up),
// so how far the player stands from the camera does not matter.
//
// Only what a front-facing phone camera can see is checked: how low a squat or lunge goes (the thigh looks shorter the
// closer it gets to level, because it points at the camera), knees caving in toward each other, a front knee falling
// inside the foot, leaning to one side, arms all the way up and feet out wide on jacks, knees up to hip height, and
// rushing a squat or lunge. Nothing that needs a side view (back angle, heels lifting, knee past the toes) is judged.
// A check whose joints are out of the picture is skipped rather than failed. FORM holds every line: guesses until
// they are tuned on a real phone at playing distance.
import { SEEN, TUNE, type Body } from './reps.ts';

export type Drill = 'squats' | 'lunges' | 'jacks' | 'knees';
export type Fault = 'shallow' | 'caving' | 'frontKnee' | 'lean' | 'fast' | 'arms' | 'feet' | 'kneesLow';
// side: for lunges, the front leg; for high knees, the knee that came up; -1 for moves done with both sides at once.
// Sides are as the player sees them on screen (mirrored): 0 = screen-left, 1 = screen-right.
export type Rep = { side: -1 | 0 | 1; good: boolean; faults: Fault[]; secs: number };

export const FORM = {
  depth: 0.55, // squats and lunges: the (front) thigh's height on screen at the bottom, as a share of its standing height
  deepDrop: 0.8, // …or, with the knees out of view, a shoulder drop this big (shoulder-widths) counts as deep enough
  cave: 0.85, // squats: knees closer together than this share of the feet's gap at the bottom = knees caving in
  frontKnee: 0.3, // lunges: front knee this far (shoulder-widths) inside its ankle = knee falling in
  lean: 0.3, // shoulders this far to one side of the hips at the bottom = leaning
  quick: 1.2, // squats and lunges: a whole rep in less than this many seconds = rushing it
  arms: 1.0, // jacks: both wrists this far above the shoulders at the top = arms all the way up (the head is about 0.8)
  feet: 1.4, // jacks: feet this far apart at the top (shoulder-widths; about 0.7 standing) = feet out wide
  knee: 0.25, // high knees: knee within this share of the standing thigh below the hip = up to hip height
};

// What to say for each fault: the cue is what to do, never what went wrong.
export const CUES: Record<Fault, string> = {
  shallow: 'Sit a little lower', caving: 'Push your knees out over your toes', frontKnee: 'Keep your front knee over your foot',
  lean: 'Stay upright, no leaning to the side', fast: 'Slow it down and stay in control', arms: 'Arms all the way up',
  feet: 'Jump your feet out wider', kneesLow: 'Knees up to hip height',
};
export const cueFor = (drill: Drill, f: Fault) => (drill === 'lunges' && f === 'shallow' ? 'Drop your back knee lower' : CUES[f]);

const HIP = [23, 24], KNEE = [25, 26], ANKLE = [27, 28], WRIST = [15, 16];
const seen = (b: Body, ...ks: number[]) => b.rig.length === 33 && ks.every((k) => b.rig[k][2] >= SEEN);
const X = (b: Body, k: number) => b.rig[k][0], Y = (b: Body, k: number) => b.rig[k][1];
const thigh = (b: Body, s: number) => (seen(b, HIP[s], KNEE[s]) ? Y(b, HIP[s]) - Y(b, KNEE[s]) : null);
const sideLean = (b: Body) => (seen(b, HIP[0], HIP[1]) ? Math.abs((X(b, HIP[0]) + X(b, HIP[1])) / 2) : null); // shoulders sit at x = 0

export type Judge = { step: (b: Body, dt: number) => Rep | null; reps: Rep[]; good: () => number; thighRef: () => number };

export function judge(drill: Drill): Judge {
  const reps: Rep[] = [];
  // The thigh's standing height on screen, learned while the player stands (the longer leg: the other may be lifted).
  let ref = 0, clock = 0;
  const learn = (b: Body) => {
    if (Math.abs(b.lift) > 0.15) return;
    const t = Math.max(thigh(b, 0) ?? 0, thigh(b, 1) ?? 0);
    if (t > 0.3) ref = ref ? ref + (t - ref) * 0.05 : t;
  };
  const refOr = () => ref || 1;
  const done = (side: Rep['side'], faults: Fault[], secs: number) => { const r: Rep = { side, good: !faults.length, faults, secs }; reps.push(r); return r; };

  let step: Judge['step'];
  if (drill === 'squats' || drill === 'lunges') {
    // A rep counts once the shoulders drop past TUNE.squats.count (as reps.ts counts it) and is over once they come back
    // up past TUNE.squats.reset; it is judged then, on the worst moment of the bottom half.
    const { count, reset } = TUNE.squats;
    let start = -1, counted = false, drop = 0, low = [Infinity, Infinity], gap = Infinity, lean = 0, knee = [0, 0];
    const fresh = () => { counted = false; drop = 0; low = [Infinity, Infinity]; gap = Infinity; lean = 0; knee = [0, 0]; };
    step = (b, dt) => {
      clock += dt;
      if (b.rig.length !== 33) return null;
      learn(b);
      const d = -b.lift;
      if (d >= count) counted = true;
      if (d >= count * 0.8) { // the bottom half of the rep
        drop = Math.max(drop, d);
        for (const s of [0, 1]) { const t = thigh(b, s); if (t !== null) low[s] = Math.min(low[s], t / refOr()); }
        if (seen(b, ...KNEE, ...ANKLE)) {
          const feet = Math.abs(X(b, ANKLE[1]) - X(b, ANKLE[0]));
          if (feet > 0.2) gap = Math.min(gap, Math.abs(X(b, KNEE[1]) - X(b, KNEE[0])) / feet);
          // How far each knee sits inside its own ankle (toward the middle): screen-left is negative x.
          for (const s of [0, 1]) knee[s] = Math.max(knee[s], s === 0 ? X(b, KNEE[0]) - X(b, ANKLE[0]) : X(b, ANKLE[1]) - X(b, KNEE[1]));
        }
        lean = Math.max(lean, sideLean(b) ?? 0);
      }
      if (d > reset) return null;
      if (!counted) { start = clock; fresh(); return null; }
      const secs = start < 0 ? 0 : clock - start, faults: Fault[] = []; // start < 0: the set began mid-rep, so its speed is unknown
      // Lunges: the front leg is the one whose thigh came closest to level.
      const front = drill === 'lunges' && (isFinite(low[0]) || isFinite(low[1])) ? (low[0] <= low[1] ? 0 : 1) : -1;
      const both = low.filter(isFinite), depth = drill === 'lunges' ? (front >= 0 ? low[front] : Infinity) : both.length ? Math.max(...both) : Infinity;
      if (isFinite(depth) ? depth > FORM.depth : drop < FORM.deepDrop) faults.push('shallow');
      if (drill === 'squats' && isFinite(gap) && gap < FORM.cave) faults.push('caving');
      if (drill === 'lunges' && front >= 0 && knee[front] > FORM.frontKnee) faults.push('frontKnee');
      if (lean > FORM.lean) faults.push('lean');
      if (start >= 0 && secs < FORM.quick) faults.push('fast');
      start = clock; fresh();
      return done(front as Rep['side'], faults, secs);
    };
  } else if (drill === 'jacks') {
    // Counted when both wrists pass TUNE.jacks.up, over when they are back below TUNE.jacks.down.
    let start = 0, counted = false, top = -Infinity, feet = -Infinity, feetSeen = false;
    step = (b, dt) => {
      clock += dt;
      if (!seen(b, ...WRIST)) return null;
      learn(b);
      const w = Math.min(Y(b, WRIST[0]), Y(b, WRIST[1]));
      top = Math.max(top, w);
      // The feet are judged while the arms are on their way up or at the top.
      if (w >= TUNE.jacks.half && seen(b, ...ANKLE)) { feetSeen = true; feet = Math.max(feet, Math.abs(X(b, ANKLE[1]) - X(b, ANKLE[0]))); }
      if (w >= TUNE.jacks.up) counted = true;
      if (w > TUNE.jacks.down) return null;
      const was = counted, secs = clock - start, faults: Fault[] = [];
      if (was && top < FORM.arms) faults.push('arms');
      if (was && feetSeen && feet < FORM.feet) faults.push('feet');
      start = clock; counted = false; top = -Infinity; feet = -Infinity; feetSeen = false;
      return was ? done(-1, faults, secs) : null;
    };
  } else {
    // High knees: each side on its own, counted at TUNE.knees.up (knee height measured from the hip), over at TUNE.knees.down.
    const st = [0, 1].map(() => ({ start: 0, counted: false, peak: -Infinity }));
    step = (b, dt) => {
      clock += dt;
      if (b.rig.length !== 33) return null;
      learn(b);
      let out: Rep | null = null;
      for (const s of [0, 1] as const) {
        if (!seen(b, HIP[s], KNEE[s])) continue;
        const v = Y(b, KNEE[s]) - Y(b, HIP[s]), q = st[s];
        q.peak = Math.max(q.peak, v);
        if (v >= TUNE.knees.up) q.counted = true;
        if (v > TUNE.knees.down) continue;
        if (q.counted) out = done(s, q.peak < -FORM.knee * refOr() ? ['kneesLow'] : [], clock - q.start);
        Object.assign(q, { start: clock, counted: false, peak: -Infinity });
      }
      return out;
    };
  }
  return { step, reps, good: () => reps.filter((r) => r.good).length, thighRef: () => ref };
}

// The fault that came up most, for the summary ("Most common: Sit a little lower").
export function mostCommon(reps: Rep[]): Fault | null {
  const n = new Map<Fault, number>();
  for (const r of reps) for (const f of r.faults) n.set(f, (n.get(f) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

// ---- targets and points --------------------------------------------------------------------------------------------
// Reps in one set at stage 1 (lunges and high knees count each side). Higher stages ask for more, by `hardness`.
export const SET: Record<Drill, number> = { squats: 10, lunges: 10, jacks: 20, knees: 30 };
export const setTarget = (drill: Drill, hard: number) => Math.max(1, Math.round(SET[drill] * hard));
// A set's points: 100 for the stage-1 target's worth of reps, half as much again for reps in good form, and 30 (×
// hardness) for reaching this stage's target. So every drill is worth the same, however quick its reps are.
export function drillPoints(drill: Drill, reps: number, good: number, hard: number) {
  const per = 100 / SET[drill], hit = reps >= setTarget(drill, hard);
  return { points: Math.round(reps * per + Math.min(good, reps) * per * 0.5 + (hit ? 30 * hard : 0)), hit };
}
