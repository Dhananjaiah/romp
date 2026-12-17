// HIIT Circuit — an interval workout. A coach on the left shows each move; the player copies it and the game counts the
// reps from the camera. Each move lasts 40 seconds, then 20 seconds of rest while the coach shows the next one. A short
// warm-up comes first and a slow cool-down last. Points come from effort: reps, keeping up with the pace target for the
// stage, and keeping going all the way through a set.
//
// Three lengths (the game's modes): Quick is four moves, Standard all six, Long all six twice. Higher stages raise the
// pace targets. One player only: the moves need room and the whole body in view.
// Counting is about what the player does, not when, so a slow cast screen changes nothing here: the screen delay setting
// that keeps Strike and Slice fair is not needed. The rep counters and the plan live in reps.ts, where `npm run check`
// tests them.
import type { Entity, Mesh } from 'playcanvas';
import { hardness } from '../meta.ts';
import { players } from '../pose.ts';
import { backdrop, fade, flat, node, shapes, show, tint, type Scene } from '../engine.ts';
import { COUNTDOWN, H, W, bestLine, blip, figure, music, say, scoreHud, sfx, type Game } from '../kit.ts';
import { STEADY_GAP, counter, plan, setPoints, targetFor, type Counter, type Move, type Phase } from '../reps.ts';

export const NAMES: Record<Move, string> = {
  jacks: 'Jumping jacks', squats: 'Squats', knees: 'High knees', punches: 'Sky punches', shuffle: 'Side shuffle', reach: 'Reach and touch',
  march: 'March on the spot', lifts: 'Easy reaches', bends: 'Side bends', breathe: 'Deep breaths',
};
const TIPS: Record<Move, string> = {
  jacks: 'Arms up over your head, feet out wide', squats: 'Sit back as if into a chair, then stand tall', knees: 'Run on the spot, knees up to hip height',
  punches: 'Punch straight up, one arm then the other', shuffle: 'Step wide to one side, then the other', reach: 'Touch down low, then reach up high',
  march: 'Lift your knees and swing your arms', lifts: 'Reach up one arm at a time, nice and easy', bends: 'Reach over your head and lean, slowly',
  breathe: 'Arms up as you breathe in, down as you breathe out',
};
const NEED: Record<string, string> = { knees: 'Step back so I can see your knees', hands: 'Step back so I can see your hands', body: 'Step into view' };

const PLAYER = { x: 3, y: 0.35, scale: 1.05 }, COACH = { x: -4.7, y: -0.38, scale: 0.95 }; // both stand on the same floor
const WORK_HEX = '#fb923c', REST_HEX = '#94a3b8', EASY_HEX = '#22d3ee', GOOD = '#4ade80', BEHIND = '#fbbf24';

// ---- the coach: a figure of light that does each move, built from a few flat limbs ---------------------------------------
// A pose is 13 points in shoulder-widths, the same units as the player's own rig: head, shoulders, elbows, wrists,
// hips, knees, ankles, each pair [screen-left, screen-right]. A move is two poses the coach swings between.
type P = [number, number];
type Spec = { up?: number; lean?: number; shift?: number; e?: P; w?: P; h?: P; k?: P; a?: P; eR?: P; wR?: P; kR?: P; aR?: P };
const BASE = { e: [-0.62, -0.7] as P, w: [-0.68, -1.35] as P, h: [-0.3, -1.6] as P, k: [-0.32, -2.6] as P, a: [-0.33, -3.6] as P };
const flip = (p?: P): P | undefined => p && [-p[0], p[1]];
// The same move led by the other side.
const mirror = (s: Spec): Spec => ({ ...s, lean: s.lean && -s.lean, shift: s.shift && -s.shift, e: flip(s.eR), w: flip(s.wR), k: flip(s.kR), a: flip(s.aR), eR: flip(s.e), wR: flip(s.w), kR: flip(s.k), aR: flip(s.a) });
function build(s: Spec) {
  const up = s.up ?? 0, lean = s.lean ?? 0, shift = s.shift ?? 0, out = new Float32Array(26);
  const set = (i: number, x: number, y: number) => { out[2 * i] = x + shift; out[2 * i + 1] = y; };
  const top = (i: number, p: P) => set(i, p[0] + lean, p[1] + up);
  const pair = (l: number, left: P | undefined, right: P | undefined, base: P, place: (i: number, p: P) => void) => { place(l, left ?? base); place(l + 1, right ?? [-(left ?? base)[0], (left ?? base)[1]]); };
  top(0, [0, 0.8]); top(1, [-0.5, 0]); top(2, [0.5, 0]);
  pair(3, s.e, s.eR, BASE.e, top); pair(5, s.w, s.wR, BASE.w, top);
  pair(7, s.h, undefined, BASE.h, (i, p) => set(i, p[0], p[1] + up));
  pair(9, s.k, s.kR, BASE.k, (i, p) => set(i, p[0], p[1])); pair(11, s.a, s.aR, BASE.a, (i, p) => set(i, p[0], p[1]));
  return out;
}
// One-sided poses spell out both sides: a side left out copies the other side's (mirrored), which suits the even moves.
const knee = (k: P, a: P): Spec => ({ k, a, kR: [0.32, -2.6], aR: [0.33, -3.6], eR: [0.7, -0.45], wR: [0.45, 0.05], e: [-0.7, -0.75], w: [-0.82, -1.25] });
const punch: Spec = { e: [-0.55, 0.8], w: [-0.55, 1.6], eR: [0.75, -0.55], wR: [0.4, 0.05] };
const step: Spec = { shift: -1.1, up: -0.3, k: [-0.75, -2.45], a: [-1.0, -3.6], kR: [0.45, -2.5], aR: [0.75, -3.6] };
const bend: Spec = { lean: -0.45, e: [-0.65, -0.75], w: [-0.75, -1.45], eR: [0.55, 0.8], wR: [-0.1, 1.45] };
// [pose A, pose B, seconds for A → B → A]
const DEMO: Record<Move, [Spec, Spec, number]> = {
  jacks: [{}, { up: 0.12, e: [-1.05, 0.55], w: [-0.75, 1.45], k: [-0.6, -2.55], a: [-0.95, -3.5] }, 0.9],
  squats: [{}, { up: -0.95, e: [-0.45, -0.35], w: [-0.3, -0.45], k: [-0.6, -2.65], a: [-0.42, -3.6] }, 2.4],
  knees: [knee([-0.35, -1.75], [-0.42, -2.65]), mirror(knee([-0.35, -1.75], [-0.42, -2.65])), 0.7],
  punches: [punch, mirror(punch), 0.8],
  shuffle: [step, mirror(step), 1.6],
  reach: [{ up: -1.35, h: [-0.3, -0.35], e: [-0.45, -0.9], w: [-0.4, -1.7], k: [-0.42, -2.75] }, { up: 0.1, e: [-0.75, 0.75], w: [-0.55, 1.55] }, 2.6],
  march: [knee([-0.33, -2.2], [-0.38, -3.15]), mirror(knee([-0.33, -2.2], [-0.38, -3.15])), 1.2],
  lifts: [punch, mirror(punch), 2],
  bends: [bend, mirror(bend), 6],
  breathe: [{}, { up: 0.05, e: [-0.95, 0.75], w: [-0.55, 1.6] }, 8],
};
const POSES = Object.fromEntries(Object.entries(DEMO).map(([m, [a, b]]) => [m, [build(a), build(b)]])) as Record<Move, [Float32Array, Float32Array]>;
// Limbs: [from, to, thickness]. The torso and head are drawn on their own.
const SEGS: [number, number, number][] = [[1, 2, 0.1], [1, 3, 0.12], [3, 5, 0.1], [2, 4, 0.12], [4, 6, 0.1], [7, 8, 0.12], [7, 9, 0.14], [9, 11, 0.12], [8, 10, 0.14], [10, 12, 0.12]];

function coach(scene: Scene) {
  const group = node(scene.root, undefined, undefined, [COACH.x, COACH.y, 0.5]), look = flat('#ffffff'), meshes = new Map<number, Mesh>();
  group.setLocalScale(COACH.scale, COACH.scale, 1);
  const limb = (r: number) => meshes.get(r) ?? (meshes.set(r, shapes.limb(r)), meshes.get(r)!);
  const limbs = SEGS.map(([, , r]) => node(group, limb(r), look)), torso = node(group, limb(0.26), look), head = node(group, shapes.circle(0.3, 28), look);
  const floor = node(scene.root, shapes.circle(1, 24), flat('#000000', { opacity: 0.3 }), [COACH.x, COACH.y - 3.7 * COACH.scale, 0.25]);
  floor.setLocalScale(1.3, 0.18, 1);
  const all: Entity[] = [...limbs, torso, head], pose = new Float32Array(26);
  const seg = (e: Entity, ax: number, ay: number, bx: number, by: number) => {
    const dx = bx - ax, dy = by - ay;
    e.setLocalPosition(ax, ay, 0); e.setLocalEulerAngles(0, 0, (Math.atan2(dy, dx) * 180) / Math.PI); e.setLocalScale(Math.max(0.01, Math.hypot(dx, dy)), 1, 1);
  };
  let clock = 0;
  return {
    color: (hex: string) => { for (const e of all) tint(e, hex); },
    // `speed` < 1 slows the demo down (while resting, the next move is shown at an easy pace).
    update(dt: number, move: Move, speed = 1) {
      clock += dt * speed;
      const [a, b] = POSES[move], f = 0.5 - 0.5 * Math.cos((clock / DEMO[move][2]) * Math.PI * 2);
      for (let i = 0; i < 26; i++) pose[i] = a[i] + (b[i] - a[i]) * f;
      SEGS.forEach(([from, to], i) => seg(limbs[i], pose[2 * from], pose[2 * from + 1], pose[2 * to], pose[2 * to + 1]));
      const nx = (pose[2] + pose[4]) / 2, ny = (pose[3] + pose[5]) / 2, px = (pose[14] + pose[16]) / 2, py = (pose[15] + pose[17]) / 2;
      seg(torso, nx, ny - 0.2, px, py + 0.15);
      head.setLocalPosition(pose[0], pose[1], 0);
    },
  };
}

// ---- the round ---------------------------------------------------------------------------------------------------------
type SetResult = { move: Move; reps: number; points: number; onPace: boolean };

export default function hiit({ stage, mode, best, onEnd, hud, scene }: Game) {
  const hard = hardness(stage), phases = plan(mode), works = phases.filter((p) => p.kind === 'work').length;
  const ends = phases.reduce<number[]>((acc, p) => [...acc, (acc.at(-1) ?? 0) + p.len], []), total = ends.at(-1)!;
  const bg = backdrop(scene, 'studio', true);
  const body = figure(scene, 0, { ...PLAYER }), demo = coach(scene), passed = bestLine(hud, best);

  // Pace meter beside the coach: the bar fills with your reps; the white line is the target for this set, and the
  // yellow tick climbs steadily to it — keep the bar above the tick and you are on pace.
  const MB = -3.6, MH = 4.6, MX = -1.75; // bottom, height, x
  const track = node(scene.root, shapes.quad(0.42, 1), flat('#27272a', { opacity: 0.75 }), [MX, MB + MH / 2, 0.3]);
  const fill = node(scene.root, shapes.quad(0.3, 1), flat('#ffffff', { opacity: 0.95 }), [MX, MB, 0.35]);
  const goal = node(scene.root, shapes.quad(0.7, 0.07), flat('#ffffff', { opacity: 0.9 }), [MX, MB + MH * 0.8, 0.4]);
  const tick = node(scene.root, shapes.quad(0.56, 0.06), flat('#fde047', { opacity: 0.95 }), [MX, MB, 0.45]);
  track.setLocalScale(1, MH, 1);
  const meter = [track, fill, goal, tick];

  // Along the bottom, the whole workout: a segment per stretch (orange = work, grey = rest, cyan = warm-up and
  // cool-down), done ones bright, and a dot for where you are.
  const span = W - 2, bar = -H / 2 + 0.3, looks = { work: flat(WORK_HEX, { opacity: 1 }), rest: flat('#52525b', { opacity: 1 }), ready: flat('#52525b', { opacity: 1 }), warm: flat(EASY_HEX, { opacity: 1 }), cool: flat(EASY_HEX, { opacity: 1 }) };
  const segs = phases.map((p, i) => {
    const from = -span / 2 + ((ends[i] - p.len) / total) * span, width = (p.len / total) * span;
    const e = node(scene.root, shapes.quad(1, 0.14), looks[p.kind], [from + width / 2, bar, 0.3]);
    e.setLocalScale(Math.max(0.02, width - 0.05), 1, 1); fade(e, 0.35);
    return e;
  });
  const dot = node(scene.root, shapes.circle(0.15, 20), flat('#ffffff'), [-span / 2, bar, 0.4]);

  const g = {
    t: -COUNTDOWN, wt: 0, started: false, i: -1, over: false, cue: '',
    score: 0, count: null as Counter | null, target: 0, lastRep: 0, steady: true, cueAt: -99, workNo: 0, mood: 0, says: '',
    sets: [] as SetResult[], deep: 0, squats: 0,
  };
  const phase = () => phases[g.i] as Phase | undefined;
  const live = () => { const p = phase(); return p?.kind === 'work' && g.count ? Math.round((g.count.reps * 20) / targetFor(p.move, 1, p.len)) : 0; };

  const finish = () => {
    g.over = true; music.stop(); say('mission_completed'); sfx('impactBell_heavy', { vol: 0.7, jitter: 0 });
    const reps = g.sets.reduce((a, s) => a + s.reps, 0), paced = g.sets.filter((s) => s.onPace).length, top = [...g.sets].sort((a, b) => b.points - a.points)[0];
    const notes = [`${reps} reps in all`, `${paced} of ${works} sets on pace`, top ? `Strongest set: ${NAMES[top.move]}, ${top.reps} reps` : '', g.squats ? `Deep squats: ${g.deep} of ${g.squats}` : ''].filter(Boolean);
    onEnd([g.score], [notes]);
  };

  const closeSet = (p: Phase) => {
    const c = g.count!;
    if (g.wt - g.lastRep > STEADY_GAP) g.steady = false;
    const { points, onPace } = setPoints(p.move, c.reps, hard, g.steady, p.len);
    g.score += points; g.sets.push({ move: p.move, reps: c.reps, points, onPace });
    if (p.move === 'squats') { g.squats += c.reps; g.deep += Math.min(c.good, c.reps); }
    hud.banner(`${c.reps} reps · +${points}${onPace ? ' · On pace!' : ''}`, 2200);
    if (onPace) { sfx('powerUp', { vol: 0.7 }); hud.flash(GOOD); } else sfx('confirmation', { vol: 0.6 });
  };

  const enter = (i: number) => {
    const was = phase();
    if (was?.kind === 'work') closeSet(was);
    g.i = i;
    const p = phase();
    if (!p) return finish();
    g.count = p.kind === 'work' || p.kind === 'warm' ? counter(p.move) : null;
    g.cueAt = -99;
    for (const e of meter) show(e, p.kind === 'work');
    segs.forEach((e, k) => fade(e, k < i ? 0.9 : k === i ? 1 : 0.35));
    demo.color(p.kind === 'work' ? WORK_HEX : p.kind === 'warm' || p.kind === 'cool' ? EASY_HEX : REST_HEX);
    if (p.kind === 'work') {
      g.workNo++; g.target = targetFor(p.move, hard, p.len); g.lastRep = g.wt; g.steady = true;
      hud('big', 'Go!'); hud.banner(NAMES[p.move], 1500); say(g.workNo === works ? 'final_round' : 'go'); sfx('impactBell_heavy', { vol: 0.6, jitter: 0 });
      music.intensity(0.9);
    } else if (p.kind === 'rest') {
      hud.banner(g.workNo === Math.ceil(works / 2) ? 'Halfway there! Rest' : p.len > 20 ? `Round ${p.set} next. Rest` : 'Rest', 1800);
      music.intensity(0.25);
    } else if (p.kind === 'ready') {
      hud.banner('Warm-up done. Get ready', 1800); music.intensity(0.4);
    } else if (p.kind === 'warm') {
      if (i === 0) { hud.banner('Warm-up. Stop if you feel pain or dizzy', 2600); music.start('dance', undefined, 0.3); say('go'); }
      else hud.banner(NAMES[p.move], 1500);
    } else {
      if (phases[i - 1]?.kind !== 'cool') { hud.banner('Done! Cool-down', 2000); music.start('calm', undefined, 0.3); say('objective_achieved'); }
      else hud.banner(NAMES[p.move], 1500);
    }
  };

  return (rawDt: number) => {
    if (g.over) return;
    const dt = Math.min(rawDt, 0.1), pl = players[0];
    g.t += Math.min(rawDt, 0.05);
    body.update();
    const p = phase();
    demo.update(dt, p ? p.move : 'march', p && p.kind !== 'work' && p.kind !== 'warm' && p.kind !== 'cool' ? 0.6 : 1);
    g.mood += ((p?.kind === 'work' ? 1 : 0.25) - g.mood) * Math.min(1, dt * 2);
    bg.mood(g.mood);

    // 3, 2, 1, Go — then the clock runs from the moment the player is first in view.
    if (g.t < 0) {
      const left = String(Math.ceil(-g.t));
      hud('big', left); hud('clock', '');
      if (g.says !== left) { g.says = left; say(left); }
      hud.p('h', 0, TIPS.march);
      scoreHud(hud, 1, [0]);
      return;
    }
    if (!g.started) {
      if (!pl.present) { hud('big', ''); hud.p('h', 0, 'Step into view so I can see you'); scoreHud(hud, 1, [0]); return; }
      g.started = true; enter(0);
    }
    g.wt += dt;
    while (g.i < phases.length && g.wt >= ends[g.i]) enter(g.i + 1);
    const now = phase();
    if (!now || g.over) return;
    const left = ends[g.i] - g.wt, into = now.len - left;

    // Clock, and the big numbers into each set.
    hud('clock', String(Math.ceil(left)));
    const nextWork = phases[g.i + 1]?.kind === 'work', cue = now.kind === 'work' || g.i === 0 ? (into < 0.7 ? 'Go!' : '') : nextWork && left <= 3 ? String(Math.ceil(left)) : '';
    hud('big', cue);
    const beat = `${g.i}:${Math.ceil(left)}`;
    if (g.says !== beat) {
      g.says = beat;
      if (nextWork && left <= 3) say(String(Math.ceil(left)));
      else if (now.kind === 'work' && left <= 5 && left > 0.2) sfx('tick', { vol: 0.6, jitter: 0 }) || blip(1000, 0.04);
      if (now.kind === 'rest' && Math.ceil(left) === 8) hud.banner(`Next: ${NAMES[now.move]}. ${TIPS[now.move]}`, 3500);
    }

    // Reps.
    const c = g.count;
    if (c && pl.present) {
      const r = c.step({ rig: pl.rig, lift: pl.lift, steer: pl.steer });
      if (r === 1) {
        if (now.kind === 'work') {
          if (into > 3 && g.wt - g.lastRep > STEADY_GAP) g.steady = false;
          g.lastRep = g.wt;
          const ratio = c.reps / Math.max(1, g.target);
          blip(520 * 2 ** (Math.min(ratio, 1.5) * 0.75), 0.07, 'triangle', undefined, 0.1);
          if (c.reps === g.target) { hud.pop(body.at.x, body.at.y + 2.2 * body.at.scale, 'Target!', GOOD, 1.3); sfx('powerUp', { vol: 0.5 }); }
          else hud.pop(body.at.x, body.at.y + 1.6 * body.at.scale, String(c.reps), '#ffffff', 1.3);
        } else blip(440, 0.05, 'sine', undefined, 0.06);
      } else if (r === -1 && now.kind === 'work' && g.wt - g.cueAt > 4) { g.cueAt = g.wt; hud.banner(c.cue, 1400); }
    }
    if (now.kind === 'work' && into > 3 && g.wt - g.lastRep > STEADY_GAP) g.steady = false;

    // The pace meter.
    if (now.kind === 'work' && c) {
      const full = g.target / 0.8, level = Math.min(1, c.reps / full), due = Math.min(1, (g.target * (into / now.len)) / full), ahead = c.reps >= g.target * (into / now.len) - 0.5;
      fill.setLocalScale(1, Math.max(0.001, level * MH), 1); fill.setLocalPosition(MX, MB + (level * MH) / 2, 0.35);
      tint(fill, c.reps >= g.target ? GOOD : ahead ? '#ffffff' : BEHIND);
      tick.setLocalPosition(MX, MB + due * MH, 0.45);
    }
    dot.setLocalPosition(-span / 2 + (g.wt / total) * span, bar, 0.4);

    // Words.
    const shown = g.score + live();
    passed(shown);
    scoreHud(hud, 1, [shown]);
    const missing = c?.need && pl.present ? NEED[c.need] : '';
    hud.p('h', 0, !pl.present ? 'Step back into view'
      : missing ? missing
        : now.kind === 'work' ? `${NAMES[now.move]} · ${c!.reps} / ${g.target}`
          : now.kind === 'rest' || now.kind === 'ready' ? `Rest · Next: ${NAMES[now.move]}`
            : now.kind === 'warm' ? `Warm-up · ${NAMES[now.move]}${c?.reps ? ` · ${c.reps}` : ''}`
              : `Cool-down · ${TIPS[now.move]}`);
  };
}
