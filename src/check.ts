// The one runnable check: `npm run check`. Fails if the input maths or the streak logic breaks.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { assignSlots, frameClock, handInZone, isAir, isLow, palm, leanOf, limbAngles, OneEuro, poseMatch, tuning } from './pose.ts';
import { summary, parse, DAY_GOAL } from './stats.ts';
import { CROSS_HOLD, armsCrossed, holdTimer } from './gesture.ts';
import { driftAt, judgedAge, type Drift } from './drift.ts';
import { LATE, ducked, duckDone, grade, missed, onGrid, through } from './judge.ts';
import { CIRCUIT, TUNE, counter, plan, setPoints, targetFor, type Body } from './reps.ts';
import { FORM, SET, drillPoints, judge, mostCommon, setTarget, type Drill } from './form.ts';
import { hardness } from './meta.ts';
import { STARS, STAGES, BADGES, badgesOf, bestStars, dailyChallenges, levelOf, sessionXp, starGoals, starsFor, unlockedStage, variantOf, xpOf } from './meta.ts';

// A body: shoulders 0.1 apart (camera frame, aspect 1) centred at cx, wrists wherever we put them.
const body = (cx: number, sw = 0.1, wrist = { x: cx, y: 0.5 }) => {
  const lm = Array.from({ length: 33 }, () => ({ x: cx, y: 0.5, z: 0, visibility: 1 }));
  lm[11] = { ...lm[11], x: cx + sw / 2 };
  lm[12] = { ...lm[12], x: cx - sw / 2 };
  for (const k of [15, 17, 19]) lm[k] = { ...lm[k], ...wrist }; // the whole hand: wrist and both knuckles
  return lm;
};

// Body-relative: the same reach reads the same wherever the player stands, however far back.
const reach = (cx: number, sw: number) => handInZone(body(cx, sw, { x: cx - sw, y: 0.5 }), 15, 1, 2).x;
assert.ok(Math.abs(reach(0.3, 0.1) - reach(0.7, 0.05)) < 1e-9);
assert.ok(Math.abs(reach(0.3, 0.1) - 1 / tuning.reachX[1]) < 1e-9); // camera-left = screen-right (mirror)
assert.equal(handInZone(body(0.5, 0.1, { x: 0, y: 0.5 }), 15, 1, 1).x, 1); // clamped to the zone

// Slots: biggest bodies play, screen-left is P1. Camera x is mirrored, so camera-right = screen-left.
const [p1, p2] = assignSlots([body(0.2), body(0.8), body(0.5, 0.02)], 1, 2);
assert.equal(p1[0].x, 0.8);
assert.equal(p2[0].x, 0.2);
assert.equal(assignSlots([body(0.2), body(0.8, 0.2)], 1, 1)[0][0].x, 0.8); // solo: the nearer person

// Lean: shoulders shifted toward camera-left = screen-right = positive. Standing straight = 0.
const leaning = body(0.5);
leaning[23] = { ...leaning[23], x: 0.55 };
leaning[24] = { ...leaning[24], x: 0.55 };
assert.ok(leanOf(leaning, 1) > 0.4 && leanOf(body(0.5), 1) === 0);

// Limb angles are screen-space, y up: an arm raised straight overhead reads +90°.
const armUp = body(0.5);
armUp[13] = { ...armUp[13], x: armUp[11].x, y: 0.3 };
assert.ok(Math.abs(limbAngles(armUp, 1)[0] - Math.PI / 2) < 1e-9);

// Pose match: identical = 100, wraps around ±180°, arms flung the wrong way = 0.
const tPose = [Math.PI, Math.PI, 0, 0, -1.6, -1.6, -1.5, -1.5];
assert.equal(poseMatch(tPose, tPose), 100);
assert.equal(poseMatch(tPose, tPose.map((a, i) => (i < 2 ? -Math.PI + 0.01 : a))), 100);
assert.equal(poseMatch(tPose, tPose.map((a, i) => (i < 4 ? a + Math.PI / 2 : a))), 0);

// One-Euro: a jittering still hand is calmed at least 3x; a fast move is followed with little lag.
const still = new OneEuro(() => 1.2, () => 3), fast = new OneEuro(() => 1.2, () => 3);
let spread = 0, out = 0;
for (let k = 0; k < 120; k++) { out = still.next(0.5 + (k % 2 ? 0.02 : -0.02), 1 / 30); if (k > 30) spread = Math.max(spread, Math.abs(out - 0.5)); }
assert.ok(spread < 0.02 / 3, `jitter only reduced to ${spread}`);
for (let k = 0; k < 30; k++) out = fast.next(k / 10, 1 / 30); // 3 zone-units per second
assert.ok(2.9 - out < 0.25, `lagging ${2.9 - out} behind a fast hand`);

// The palm: a blend of wrist and knuckles, so one noisy point moves it by only its share; hidden points drop out.
const hand = body(0.5);
hand[19] = { ...hand[19], x: 0.6 };
assert.ok(Math.abs(palm(hand, 15).x - 0.53) < 1e-9);
hand[19] = { ...hand[19], visibility: 0 };
assert.ok(Math.abs(palm(hand, 15).x - 0.5) < 1e-9);

// Streak: consecutive goal-days, still alive if today hasn't been played yet.
const at = (daysAgo: number, points: number) =>
  ({ t: Date.now() - daysAgo * 864e5, game: 'slice', who: 'A', score: points, points });
assert.equal(summary([at(1, DAY_GOAL), at(2, DAY_GOAL), at(4, DAY_GOAL)], 'A').streak, 2);
assert.equal(summary([at(0, DAY_GOAL - 1), at(2, DAY_GOAL)], 'A').streak, 0);
assert.equal(summary([at(0, 30), at(0, 30)], 'A').today, 60);
assert.equal(summary([at(0, 30)], 'B').total, 0);
assert.equal(summary([at(0, 30), at(6, 30), at(8, 30)], 'A').week, 60);

// Progression: stars come from score vs stage goals; two stars open the next stage; XP and levels follow.
assert.deepEqual(starGoals('slice', 1), [40, 80, 130]);
assert.equal(starsFor('slice', 1, 100), 2);
assert.ok(starGoals('slice', 3)[0] > 40);
// Variants: a mode has its own goals, a team is asked for 1.8x, and neither opens the standard mode's stages.
assert.deepEqual(starGoals('slice', 1, 'classic'), [30, 70, 120]);
assert.deepEqual(starGoals('slice', 1, 'team'), starGoals('slice', 1).map((v) => Math.round(v * 1.8)));
assert.deepEqual(starGoals('slice', 1, 'classic+team'), [54, 126, 216]);
assert.equal(variantOf('classic', true), 'classic+team');
assert.equal(variantOf('', false), '');
const played = (game: string, stage: number, score: number, points = 40, daysAgo = 0) => {
  const stars = starsFor(game, stage, score);
  return { t: Date.now() - daysAgo * 864e5, game, who: 'A', score, points, stage, stars, xp: sessionXp({ points, stars, stage, newBest: false }) };
};
const log = [played('slice', 1, 100), played('slice', 2, 10), played('run', 1, 5)];
assert.equal(bestStars(log, 'A', 'slice', 1), 2);
assert.equal(unlockedStage(log, 'A', 'slice'), 2); // 2 stars on stage 1 opens stage 2, but stage 2 has none yet
assert.equal(unlockedStage(log, 'A', 'run'), 1);
assert.equal(unlockedStage([...log, { ...played('run', 1, 1000), variant: 'team' }], 'A', 'run'), 1); // a team round's stars are the team variant's
assert.equal(unlockedStage([...log, { ...played('run', 1, 1000), variant: 'team' }], 'A', 'run', 'team'), 2);
assert.equal(summary([{ ...played('run', 1, 1000), variant: 'team' }], 'A').best.run, undefined); // and its score is not your solo best
assert.equal(xpOf(log, 'A'), 40 + 40 + 40 + 40 + 10); // three sessions' points, two stars, one stage-2 bonus
assert.deepEqual([levelOf(0).level, levelOf(59).level, levelOf(60).level, levelOf(240).level], [1, 1, 2, 3]);
assert.ok(badgesOf(log, 'A').includes('first') && badgesOf(log, 'A').includes('century') && !badgesOf(log, 'A').includes('explorer'));
assert.ok(!badgesOf([...log, played('strike', 1, 10)], 'A').includes('explorer')); // one game still unplayed
assert.ok(!badgesOf([...log, played('strike', 1, 10), played('bubbles', 1, 10)], 'A').includes('explorer')); // HIIT Circuit still unplayed
assert.ok(badgesOf([...log, played('strike', 1, 10), played('bubbles', 1, 10), played('hiit', 1, 10), played('coach', 1, 10)], 'A').includes('explorer')); // every game, Strike, Bubble Pop and HIIT too
assert.ok(!badgesOf([played('slice', 1, 100, 99)], 'A').includes('century'));
assert.ok(badgesOf([played('slice', 1, 100, 100)], 'A').includes('century'));
assert.ok(!badgesOf(log.filter((s) => s.game === 'slice'), 'A').includes('explorer'));
const daily = dailyChallenges(log, 'A', {});
assert.equal(daily.length, 3);
assert.deepEqual(daily.map((c) => c.id), dailyChallenges([], 'B', {}).map((c) => c.id)); // same three for everyone, all day
assert.ok(daily[0].have === Math.min(daily[0].goal, 120));

// Streamed frames are stamped on the capture pipeline's clock. frameClock must recover each frame's capture time on
// the page clock: roughly from arrivals alone, exactly once the page's video callback has named a frame.
{
  const OFFSET = 1_559_908_897.8, clock = frameClock(), cap = (k: number) => 1000 + k * 33.3;
  // Frames 0–4: no callback yet. Delivery takes 3–8ms; frame 2 sat behind a 40ms model run.
  const rough = [5, 3, 48, 8, 4].map((delay, k) => clock.time(cap(k) + OFFSET, cap(k) + delay));
  rough.forEach((t, k) => assert.ok(k === 0 || (t >= cap(k) && t - cap(k) <= 3.01), `arrival-only estimate is late by at most the quickest delivery (${t - cap(k)})`));
  // The callback reports frames 5 and 6 (and an older one): from then on the answer is exact, even for a frame it never saw.
  [3, 5, 6].forEach((k) => clock.saw(cap(k)));
  assert.ok(Math.abs(clock.time(cap(6) + OFFSET, cap(6) + 30) - cap(6)) < 1e-6);
  assert.ok(Math.abs(clock.time(cap(9) + OFFSET, cap(9) + 6) - cap(9)) < 1e-6);
  assert.equal(frameClock().time(0, 5000), 5000); // first frame: no history, so its age reads zero
  const odd = frameClock(); odd.time(1e6, 100);
  assert.equal(odd.time(1e6 - 900, 200), 200); // a timestamp that implies a 1s-old frame is nonsense: fall back to arrival
}

// Intent: a squat that is clearly under way already counts; a slow sag, or standing up fast out of one, does not.
{
  const at = (lift: number, liftV: number) => ({ lift, liftV }) as Parameters<typeof isLow>[0];
  assert.ok(isLow(at(-0.3, -2.5)) && !isLow(at(-0.3, -0.3)) && !isLow(at(-0.1, -2.5)) && isLow(at(-0.7, 0)));
  assert.ok(isAir(at(0.15, 2.5)) && !isAir(at(0.15, 0.4)) && !isAir(at(0.05, 3)) && isAir(at(0.4, -1)));
  assert.ok(!isAir(at(-0.4, 3))); // driving up out of a squat is not a jump
}

// Strike judges a move against what was on the player's screen when they made it. On time is on time, however slow the
// screen: a strike due at 10 s that arrives 0.3 s late from a screen 0.3 s behind is perfect.
assert.equal(grade(10.3, 0.3, 9, 10), 'perfect');
assert.equal(grade(10.25, 0, 9, 10), 'good');
assert.equal(grade(10.35, 0, 9, 10), 'ok');
assert.equal(grade(9.6, 0, 9, 10), 'ok'); // early still counts once the pad was up
assert.equal(grade(10 + LATE + 0.01, 0, 9, 10), null); // the pad had gone
assert.equal(grade(10 + LATE + 0.01, 0.3, 9, 10), 'perfect'); // …unless the player's screen was still showing the beat
assert.equal(grade(9.1, 0.3, 9, 10), null); // nobody reacts to a pad before it reached their screen
assert.ok(!missed(10.6, 0.3, 10) && missed(10.75, 0.3, 10));
assert.ok(Math.abs(onGrid(10.01, 0, 0.25) - 10.25) < 1e-9 && Math.abs(onGrid(10, 0, 0.25) - 10) < 1e-9 && Math.abs(onGrid(3.1, 1, 0.5) - 3.5) < 1e-9);
{
  // A kick fast enough to jump clean over a pad between two camera frames still went through it.
  const path = new Float32Array(24);
  path.set([1.033, 2, 0, 1, -2, 0]);
  assert.ok(through(path, 2, 0, 0, 0.5));
  assert.ok(!through(path, 2, 0, 1, 0.5));
  assert.ok(!through(path, 0, 0, 0, 0.5)); // an unseen limb hits nothing
  path.set([1, 0.2, 0.1]);
  assert.ok(through(path, 1, 0, 0, 0.5));
  // Ducking: history is [t, low] per frame, newest first. Down at 10.25 on a screen 0.3 s behind = under a bar due at 10.
  const low = new Float32Array([10.4, 0, 10.25, 1, 10.1, 0]);
  assert.ok(ducked(low, 3, 0.3, 10));
  assert.ok(!ducked(low, 3, 0, 10)); // the same squat on a screen with no delay came 0.25 s late
  assert.ok(!duckDone(10.4, 0.3, 10) && duckDone(10.5, 0.3, 10));
}

// Bubble Pop: a bubble starts where it was made, rises, and a child's touch is judged against where it was on their screen.
{
  const d: Drift = { x0: 2, y0: -5, vy: 1.2, vx0: 0, vy0: 0, sway: 0.5, w: 1, ph: 0.7 }, a: [number, number] = [0, 0], b: [number, number] = [0, 0];
  assert.deepEqual(driftAt(d, 0, a), [2, -5]);
  assert.ok(Math.abs(driftAt(d, 3, a)[1] - (-5 + 3.6)) < 1e-9);
  assert.ok(Math.abs(driftAt(d, 3, a)[0] - 2) <= 1); // sways, but stays near where it started
  // With the screen 0.3 s behind, a touch at age 3 is checked against the bubble at age 2.7.
  assert.ok(Math.abs(judgedAge(3, 0.3) - 2.7) < 1e-9);
  assert.deepEqual(driftAt(d, judgedAge(3, 0.3), a), driftAt(d, 2.7, b));
  assert.equal(judgedAge(0.2, 0.3), -1); // not on the child's screen yet: can't be touched
  // A little bubble flung out of a giant one slows down: the push adds at most vx0 / DRAG, however long it flies.
  const baby: Drift = { ...d, sway: 0, vy: 0, vx0: 6 };
  assert.ok(driftAt(baby, 0.1, a)[0] > 2.4 && driftAt(baby, 10, b)[0] < 2 + 6 / 3 + 1e-6 && b[0] > 3.99);
}

// HIIT Circuit: rep counters read the body rig (shoulder-widths from the shoulders, y up), as pose.ts gives it.
{
  // A standing body, then whatever we move. rig rows: [x, y, visibility, vx, vy].
  const stand = (): number[][] => {
    const rig = Array.from({ length: 33 }, () => [0, 0, 1, 0, 0]);
    const at = (k: number, x: number, y: number) => { rig[k][0] = x; rig[k][1] = y; };
    at(0, 0, 0.8); at(11, -0.5, 0); at(12, 0.5, 0); at(15, -0.7, -1.35); at(16, 0.7, -1.35); at(23, -0.3, -1.6); at(24, 0.3, -1.6); at(25, -0.32, -2.8); at(26, 0.32, -2.8);
    return rig;
  };
  const frame = (edit: (rig: number[][]) => void = () => {}, lift = 0, steer = 0): Body => { const rig = stand(); edit(rig); return { rig, lift, steer }; };
  const run = (move: Parameters<typeof counter>[0], frames: Body[]) => { const c = counter(move), out = frames.map((f) => c.step(f)); return { c, out }; };
  const up = (rig: number[][]) => { rig[15][1] = 1.5; rig[16][1] = 1.5; };
  const half = (rig: number[][]) => { rig[15][1] = 0.4; rig[16][1] = 0.4; };

  // Jumping jacks: arms up, down, up, down = 2 reps; one rep counts the moment the arms are up.
  let r = run('jacks', [frame(), frame(up), frame(up), frame(), frame(up), frame()]);
  assert.equal(r.c.reps, 2);
  assert.deepEqual(r.out, [0, 1, 0, 0, 1, 0]);
  // Jitter near the top line is still one rep: the arms have to come back down first.
  r = run('jacks', [frame(), frame(up), frame(half), frame(up), frame(half), frame(up)]);
  assert.equal(r.c.reps, 1);
  // Arms only halfway up and back: no rep, but a cue.
  r = run('jacks', [frame(), frame(half), frame()]);
  assert.equal(r.c.reps, 0);
  assert.equal(r.out[2], -1);
  assert.equal(r.c.cue, 'Arms all the way up');
  // Hands out of sight: nothing counts, and the counter says what it needs.
  r = run('jacks', [frame((rig) => { rig[15][2] = 0.1; up(rig); })]);
  assert.equal(r.c.reps, 0);
  assert.equal(r.c.need, 'hands');

  // Squats read the shoulders' drop: down far enough counts, the depth decides "good", a shallow dip gets a cue.
  r = run('squats', [frame(), frame(undefined, -0.6), frame(undefined, -0.9), frame(), frame(undefined, -0.55), frame(), frame(undefined, -0.35), frame()]);
  assert.equal(r.c.reps, 2);
  assert.equal(r.c.good, 1);
  assert.equal(r.out[7], -1);
  assert.equal(r.c.cue, 'Sit a little lower');

  // High knees: each knee up to hip height is a rep; knees hidden = "show me your knees".
  const kneeUp = (side: number) => (rig: number[][]) => { rig[25 + side][1] = -1.75; };
  r = run('knees', [frame(), frame(kneeUp(0)), frame(), frame(kneeUp(1)), frame(), frame(kneeUp(0))]);
  assert.equal(r.c.reps, 3);
  r = run('knees', [frame((rig) => { rig[25][2] = 0; rig[26][2] = 0; })]);
  assert.equal(r.c.need, 'knees');
  // Marching is the same with a lower line: a marching step is not a high knee.
  const step = (rig: number[][]) => { rig[25][1] = -2.4; };
  assert.equal(run('march', [frame(), frame(step), frame()]).c.reps, 1);
  assert.equal(run('knees', [frame(), frame(step), frame()]).c.reps, 0);

  // Sky punches: each arm straight up is a rep.
  const punch = (side: number) => (rig: number[][]) => { rig[15 + side][1] = 1.6; };
  assert.equal(run('punches', [frame(), frame(punch(0)), frame(), frame(punch(1)), frame(), frame(punch(0)), frame(punch(0))]).c.reps, 3);

  // Side shuffle: left, right, left = 3; the same side twice in a row = 1.
  assert.equal(run('shuffle', [frame(), frame(undefined, 0, -0.8), frame(), frame(undefined, 0, 0.8), frame(undefined, 0, -0.9)]).c.reps, 3);
  assert.equal(run('shuffle', [frame(undefined, 0, 0.8), frame(), frame(undefined, 0, 0.8)]).c.reps, 1);

  // Reach and touch: hands down by the knees, then both over the head = 1. Up again without touching down: a cue.
  const low = (rig: number[][]) => { rig[15][1] = -2.6; rig[16][1] = -2.6; };
  r = run('reach', [frame(), frame(low), frame(up), frame(), frame(up), frame(), frame(low), frame(up)]);
  assert.equal(r.c.reps, 2);
  assert.equal(r.out[4], -1);
  assert.ok(TUNE.reach.high < 1.5 && TUNE.squats.deep > TUNE.squats.count);

  // The plan: warm-up, then work and rest in turn (no rest after the last set), then the cool-down.
  const std = plan(''), quick = plan('quick'), long = plan('long');
  assert.deepEqual(std.map((p) => p.kind).join(' '), 'warm warm ready ' + Array(6).fill('work').join(' rest ') + ' cool cool');
  assert.equal(quick.filter((p) => p.kind === 'work').length, 4);
  assert.equal(long.filter((p) => p.kind === 'work').length, 12);
  assert.deepEqual(std.filter((p) => p.kind === 'work').map((p) => p.move), CIRCUIT);
  assert.ok(std.every((p, i) => p.kind !== 'rest' || p.move === std[i + 1].move)); // a rest shows the move that comes next
  assert.equal(long.find((p) => p.kind === 'rest' && p.len === 30)?.set, 2); // a longer rest before round two
  assert.equal(std.filter((p) => p.kind === 'work').every((p) => p.len === 40) && std.filter((p) => p.kind === 'rest').every((p) => p.len === 20), true);
  const minutes = (ps: typeof std) => ps.reduce((a, p) => a + p.len, 0) / 60;
  assert.ok(minutes(quick) > 4.5 && minutes(quick) < 6 && minutes(std) > 6.5 && minutes(std) < 8 && minutes(long) > 12.5 && minutes(long) < 14.5);

  // Effort: the stage-1 target is worth 20 points, reaching this stage's target adds 10 × hardness, steady adds 5.
  assert.deepEqual(setPoints('squats', 14, 1, true), { points: 35, onPace: true });
  assert.deepEqual(setPoints('squats', 7, 1, false), { points: 10, onPace: false });
  assert.equal(setPoints('squats', 0, 1, true).points, 0); // standing still earns nothing, steady or not
  assert.ok(targetFor('jacks', 1.88) > targetFor('jacks', 1));
  assert.equal(setPoints('squats', 14, 1.22, true).onPace, false); // stage 2 asks for more than stage 1's target
  // Two stars at every stage is within reach of someone who keeps up with that stage's targets.
  for (let st = 1; st <= STAGES; st++) {
    const h = 1 + (st - 1) * 0.22, paced = (mode: string) => plan(mode).filter((p) => p.kind === 'work').reduce((a, p) => a + setPoints(p.move, targetFor(p.move, h), h, true).points, 0);
    for (const mode of ['quick', '', 'long']) {
      const goals = starGoals('hiit', st, mode);
      assert.ok(paced(mode) >= goals[1], `stage ${st} ${mode || 'standard'}: on pace scores ${paced(mode)}, two stars need ${goals[1]}`);
      assert.ok(paced(mode) < goals[2], `stage ${st} ${mode || 'standard'}: three stars should need more than the target pace`);
    }
  }
}

// Rep Coach: each rep the counter counts is judged once it is over. Same rig as above, with ankles added.
{
  const stand = (): number[][] => {
    const rig = Array.from({ length: 33 }, () => [0, 0, 1, 0, 0]);
    const at = (k: number, x: number, y: number) => { rig[k][0] = x; rig[k][1] = y; };
    at(0, 0, 0.8); at(11, -0.5, 0); at(12, 0.5, 0); at(15, -0.7, -1.35); at(16, 0.7, -1.35); at(23, -0.3, -1.6); at(24, 0.3, -1.6);
    at(25, -0.32, -2.8); at(26, 0.32, -2.8); at(27, -0.33, -4); at(28, 0.33, -4);
    return rig;
  };
  const pose = (edit: (rig: number[][]) => void = () => {}, lift = 0): Body => { const rig = stand(); edit(rig); return { rig, lift, steer: 0 }; };
  // Frames 0.1 s apart. Each entry is [body, how many frames to hold it].
  const run = (drill: Drill, script: [Body, number][]) => { const j = judge(drill); for (const [b, n] of script) for (let k = 0; k < n; k++) j.step(b, 0.1); return j.reps; };
  const set = (rig: number[][], k: number, x: number, y: number) => { rig[k][0] = x; rig[k][1] = y; };
  // A squat's bottom: thighs pointing at the camera look short (hip and knee nearly level), knees out over the feet.
  const squat = (knees = 0.5, thigh = 0.35, lean = 0) => pose((rig) => {
    set(rig, 23, -0.3 - lean, -1.6); set(rig, 24, 0.3 - lean, -1.6); set(rig, 25, -knees, -1.6 - thigh); set(rig, 26, knees, -1.6 - thigh); set(rig, 27, -0.33, -2.9); set(rig, 28, 0.33, -2.9);
  }, -0.9);
  const up = pose();
  let r = run('squats', [[up, 10], [squat(), 12], [up, 5]]);
  assert.equal(r.length, 1);
  assert.deepEqual(r[0].faults, []);
  assert.ok(r[0].good);
  assert.ok(r[0].faults.length === 0 && Math.abs(r[0].secs - 1.3) < 1e-6, `a rep lasts from leaving the top to coming back (${r[0].secs})`);
  assert.deepEqual(run('squats', [[up, 10], [squat(0.5, 0.9), 12], [up, 5]])[0].faults, ['shallow']); // thighs 0.9 of 1.2 tall: not low enough
  assert.deepEqual(run('squats', [[up, 10], [squat(0.18), 12], [up, 5]])[0].faults, ['caving']); // knees well inside the feet
  assert.deepEqual(run('squats', [[up, 10], [squat(0.5, 0.35, 0.45), 12], [up, 5]])[0].faults, ['lean']);
  assert.deepEqual(run('squats', [[up, 10], [squat(), 3], [up, 5]])[0].faults, ['fast']); // down and up in 0.4 s
  assert.equal(run('squats', [[up, 10], [pose(() => {}, -0.35), 12], [up, 5]]).length, 0); // a half-squat never counted is not judged
  // Knees out of view: depth falls back to how far the shoulders dropped, and the knee checks are skipped.
  const blind = (lift: number) => pose((rig) => { for (const k of [25, 26, 27, 28]) rig[k][2] = 0; }, lift);
  assert.deepEqual(run('squats', [[up, 10], [blind(-0.9), 12], [up, 5]])[0].faults, []);
  assert.deepEqual(run('squats', [[up, 10], [blind(-0.6), 12], [up, 5]])[0].faults, ['shallow']);
  // Two reps in a row are two judgements.
  assert.equal(run('squats', [[up, 10], [squat(), 12], [up, 5], [squat(), 12], [up, 5]]).length, 2);

  // Lunges: the front leg is the one whose thigh comes level; its knee should stay over its foot.
  const lunge = (side: number, kneeIn = 0, thigh = 0.3) => pose((rig) => {
    const s = side ? 1 : -1, front = side ? [24, 26, 28] : [23, 25, 27], back = side ? [23, 25, 27] : [24, 26, 28];
    set(rig, front[1], s * 0.35 - s * kneeIn, -1.6 - thigh); set(rig, front[2], s * 0.35, -2.8);
    set(rig, back[1], -s * 0.3, -2.7); set(rig, back[2], -s * 0.3, -3.3);
  }, -0.8);
  r = run('lunges', [[up, 10], [lunge(0), 12], [up, 5], [lunge(1), 12], [up, 5]]);
  assert.deepEqual(r.map((x) => x.side), [0, 1]);
  assert.ok(r.every((x) => x.good));
  assert.deepEqual(run('lunges', [[up, 10], [lunge(1, 0.45), 12], [up, 5]])[0].faults, ['frontKnee']);
  assert.deepEqual(run('lunges', [[up, 10], [lunge(0, 0, 0.9), 12], [up, 5]])[0].faults, ['shallow']);

  // Jumping jacks: arms all the way up and feet out wide; feet out of view are not judged.
  const jack = (wrists: number, feet: number, feetSeen = true) => pose((rig) => {
    set(rig, 15, -0.9, wrists); set(rig, 16, 0.9, wrists); set(rig, 27, -feet / 2, -4); set(rig, 28, feet / 2, -4);
    if (!feetSeen) rig[27][2] = rig[28][2] = 0;
  });
  r = run('jacks', [[up, 3], [jack(1.4, 1.8), 3], [up, 3], [jack(0.8, 1.8), 3], [up, 3], [jack(1.4, 0.8), 3], [up, 3], [jack(1.4, 0.8, false), 3], [up, 3]]);
  assert.deepEqual(r.map((x) => x.faults), [[], ['arms'], ['feet'], []]);
  // High knees: each knee on its own; a knee that counts but stops short of hip height is told so.
  const knee = (side: number, y: number) => pose((rig) => set(rig, 25 + side, 0, y));
  r = run('knees', [[up, 3], [knee(0, -1.7), 2], [up, 2], [knee(1, -2.1), 2], [up, 2]]);
  assert.deepEqual(r.map((x) => [x.side, x.faults]), [[0, []], [1, ['kneesLow']]]);
  assert.equal(mostCommon([...r, ...r]), 'kneesLow');
  assert.equal(mostCommon([]), null);

  // Points and stars: at every stage, hitting each target earns two stars whatever the form; three need good form too,
  // and are always within reach.
  const drills = Object.keys(SET) as Drill[];
  for (let st = 1; st <= STAGES; st++) {
    const hard = hardness(st), score = (d: Drill, goodShare: number) => { const n = setTarget(d, hard); return drillPoints(d, n, Math.round(n * goodShare), hard).points; };
    for (const mode of ['', ...drills]) {
      const list = mode ? [mode as Drill] : drills, sum = (share: number) => list.reduce((a, d) => a + score(d, share), 0), goals = starGoals('coach', st, mode);
      assert.ok(sum(0) >= goals[1], `stage ${st} ${mode || 'full set'}: targets score ${sum(0)}, two stars need ${goals[1]}`);
      assert.ok(sum(0) < goals[2], `stage ${st} ${mode || 'full set'}: three stars should need good form`);
      assert.ok(sum(1) >= goals[2], `stage ${st} ${mode || 'full set'}: perfect scores ${sum(1)}, three stars need ${goals[2]}`);
    }
  }
  assert.ok(FORM.depth > 0 && FORM.depth < 1);
}

// The demo must offer only playable games, goals, and attainable badges.
assert.deepEqual(Object.keys(STARS).sort(), ['bubbles', 'coach', 'hiit', 'run', 'slice', 'strike']);
assert.deepEqual(readdirSync(new URL('./games/', import.meta.url)).sort(), ['bubbles.ts', 'coach.ts', 'hiit.ts', 'run.ts', 'slice.ts', 'strike.ts']);
const shell = readFileSync(new URL('./main.tsx', import.meta.url), 'utf8');
assert.deepEqual([...shell.matchAll(/import\('\.\/games\/([^']+)\.ts'\)/g)].map((m) => m[1]).sort(), ['bubbles', 'coach', 'hiit', 'run', 'slice', 'strike']);
const maxStars = Object.keys(STARS).length * STAGES * 3;
const completed = Object.keys(STARS).flatMap((game) => Array.from({ length: STAGES }, (_, i) => played(game, i + 1, 100000)));
assert.ok(badgesOf(completed, 'A').includes('explorer'));
for (const badge of BADGES.filter((b) => b.id.startsWith('stars'))) {
  assert.ok(Number(badge.id.slice(5)) <= maxStars);
  assert.ok(badgesOf(completed, 'A').includes(badge.id));
}
// Every day must be completable using only the demo's games, even with old game history.
for (let day = 1; day <= 366; day++) {
  const now = new Date(2026, 0, day, 12).getTime();
  const games = Object.keys(STARS).flatMap((game) => [0, 1].map(() => ({ ...played(game, 1, 100000, 100), t: now })));
  const quests = dailyChallenges([], 'A', {}, now);
  assert.equal(quests.length, 3);
  assert.ok(quests.every((q) => !q.id.includes('stars:') || Object.keys(STARS).some((g) => q.id.endsWith(`stars:${g}`))));
  assert.ok(dailyChallenges(games, 'A', {}, now).every((q) => q.done), `unreachable quest on day ${day}`);
  const legacy = [{ ...played('removed-game', 1, 100000), t: now }];
  assert.ok(dailyChallenges(legacy, 'A', {}, now).filter((q) => q.id.endsWith(':variety')).every((q) => q.have === 0));
}

// Pause by pose: wrists crossed in an X over the head, held still, pauses; nothing a game asks for does.
{
  const rig = (lx: number, ly: number, rx: number, ry: number, speed = 0) => {
    const r = Array.from({ length: 33 }, () => [0, 0, 1, 0, 0]);
    r[0] = [0, 0.75, 1, 0, 0]; // the nose
    r[15] = [lx, ly, 1, speed, 0]; r[16] = [rx, ry, 1, speed, 0];
    return r;
  };
  assert.ok(armsCrossed(rig(0.3, 1.6, -0.3, 1.5))); // an X over the head
  assert.ok(!armsCrossed(rig(-0.6, -1, 0.6, -1))); // arms down at the sides
  assert.ok(!armsCrossed(rig(0.35, -0.5, -0.35, -0.6))); // arms crossed over the chest, as in a squat
  assert.ok(!armsCrossed(rig(-0.4, 0.3, 0.4, 0.3))); // boxing guard
  assert.ok(!armsCrossed(rig(-1.8, 1.6, 1.8, 1.6))); // arms up and apart (the top of a jumping jack)
  assert.ok(!armsCrossed(rig(-0.2, 2, 0.2, 2))); // hands up together, not crossed (a reach, a clap)
  assert.ok(!armsCrossed(rig(0.3, 1.6, -0.3, 1.5, 6))); // a jack's clap that crosses on its way through
  assert.ok(!armsCrossed(rig(0.2, 1.4, -1.6, 1.4))); // one hand reaching far to the other side (Slice, Bubble Pop)
  assert.ok(!armsCrossed(rig(0.3, 2.4, -0.3, 0.9))); // one high, one low
  const seen = rig(0.3, 1.6, -0.3, 1.5); seen[16][2] = 0.2;
  assert.ok(!armsCrossed(seen)); // a wrist the camera cannot see
  const faceless = rig(0.3, 1.6, -0.3, 1.5); faceless[0][2] = 0;
  assert.ok(armsCrossed(faceless)); // the face hidden behind the arms still counts
  assert.ok(!armsCrossed([])); // no body yet
  const hold = holdTimer(), frame = 1 / 60;
  let fired = 0, k = 0;
  for (let i = 0; i < Math.ceil(CROSS_HOLD / frame) + 30; i++) if ((k = hold(true, frame)) === 1) fired++;
  assert.equal(fired, 1); // held on and on: one pause, not one per frame
  assert.equal(k, 0);
  assert.ok(hold(false, frame) === 0 && hold(true, frame) > 0); // apart, then crossed again: counts afresh
  const brief = holdTimer();
  for (let i = 0; i < 30; i++) assert.ok(brief(i % 20 < 15, frame) < 1); // a quarter-second cross, again and again, never fires
}

// A damaged save never stops Romp from starting, and keeps what is still good in it.
assert.deepEqual(parse(null).sessions, []);
assert.ok(parse(null).profiles.length >= 2);
assert.deepEqual(parse('{not json').profiles, ['Player 1', 'Player 2', 'Guest']);
assert.deepEqual(parse('42').sessions, []);
{
  const good = { t: 1, game: 'run', who: 'Jai', score: 10, points: 5 };
  const db = parse(JSON.stringify({ profiles: ['Jai', 'Jai', '', 7], sessions: [good, null, { t: 'x' }, { ...good, score: null }] }));
  assert.deepEqual(db.sessions, [good]);
  assert.equal(db.profiles[0], 'Jai');
  assert.equal(new Set(db.profiles).size, db.profiles.length); // no duplicate names, or Switch would pick the same player twice
  assert.ok(db.profiles.length >= 2);
}

// The shell: every way out of a round is wired up, and the results screen keeps its buttons on screen.
assert.ok(shell.includes("addEventListener('popstate'"), 'Back button handling');
assert.ok(shell.includes("'fullscreenchange'") && shell.includes("'visibilitychange'"), 'pause when the app is hidden or leaves fullscreen');
assert.ok(/className="screen done"[\s\S]*className="actions"/.test(shell), 'results buttons in the always-visible row');
const css = readFileSync(new URL('./ui.css', import.meta.url), 'utf8');
assert.ok(/font-size: min\(calc\(100vw \/ 96\), calc\(100vh \/ 54\)\)/.test(css), 'the shell scales to fit the height as well as the width');
const stageCode = readFileSync(new URL('./stage.tsx', import.meta.url), 'utf8');
assert.ok(stageCode.includes('className="pausebtn"') && stageCode.includes('armsCrossed('), 'a pause button and the crossed-arms pause');

console.log('ok');
