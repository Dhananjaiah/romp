// Rep Coach — strength reps with a coach watching your form. Pick one drill (squats, lunges, jumping jacks, high knees)
// or the full set of all four. Each drill has a rep target for the stage; the camera counts the reps and, as each rep
// finishes, says whether it was a good one and, if not, the one thing to fix. A set ends when the target is reached or
// its time runs out. The summary gives reps, reps in good form, tempo, and the most common thing to work on.
//
// Counting is HIIT Circuit's (reps.ts), so a squat counts the same in both games; the form checks are in form.ts, where
// `npm run check` tests them. Like HIIT, nothing here is about timing against the screen, so casting delay changes
// nothing. One player only: the drills need room and the whole body in view.
import { hardness } from '../meta.ts';
import { players } from '../pose.ts';
import { backdrop, flat, node, shapes, show, tint, type Scene } from '../engine.ts';
import { COUNTDOWN, blip, bestLine, figure, music, say, scoreHud, sfx, type Game } from '../kit.ts';
import { counter, type Counter } from '../reps.ts';
import { cueFor, drillPoints, judge, mostCommon, setTarget, type Drill, type Judge } from '../form.ts';

const NAMES: Record<Drill, string> = { squats: 'Squats', lunges: 'Lunges', jacks: 'Jumping jacks', knees: 'High knees' };
const TIPS: Record<Drill, string> = {
  squats: 'Feet shoulder-width apart. Sit back as if into a chair, knees out over your toes, then stand tall',
  lunges: 'Step one foot back and lower your back knee toward the floor, then step back up. Switch legs each time',
  jacks: 'Jump your feet out wide as your arms go all the way up over your head',
  knees: 'Run on the spot, bringing each knee up to hip height',
};
const NEED: Record<string, string> = { knees: 'Step back so I can see your knees', hands: 'Step back so I can see your hands', body: 'Step into view' };
const FULL: Drill[] = ['squats', 'lunges', 'jacks', 'knees'];
const READY = 12, FIRST_READY = 10, CAP_ONE = 150, CAP_SET = 75, AFTER = 1.5; // seconds
const GOOD = '#4ade80', FIX = '#fbbf24', BAR = '#ffffff';

type Result = { drill: Drill; reps: number; good: number; points: number; hit: boolean; tempo: number; left: number; right: number; fix: string };

export default function repCoach({ stage, mode, best, onEnd, hud, scene }: Game) {
  const hard = hardness(stage), drills: Drill[] = FULL.includes(mode as Drill) ? [mode as Drill] : FULL, cap = drills.length > 1 ? CAP_SET : CAP_ONE;
  const bg = backdrop(scene, 'studio', true);
  const body = figure(scene, 0, { x: 2.2, y: 0.35, scale: 1.05 }), passed = bestLine(hud, best);
  const meter = repMeter(scene);

  const g = {
    t: -COUNTDOWN, started: false, over: false, says: '',
    i: 0, phase: 'ready' as 'ready' | 'work' | 'done', left: FIRST_READY, // `left`: seconds left in this phase
    count: null as Counter | null, form: null as Judge | null, target: 0, times: [] as number[], wt: 0, cueAt: -99, goodAt: -99, doneAt: 0,
    score: 0, results: [] as Result[], mood: 0,
  };
  const drill = () => drills[g.i];

  const finish = () => {
    g.over = true; music.stop(); say('mission_completed'); sfx('impactBell_heavy', { vol: 0.7, jitter: 0 });
    const notes = g.results.map((r) => {
      const sides = r.drill === 'lunges' && r.reps ? `, left leg ${r.left} and right leg ${r.right}` : '';
      return `${NAMES[r.drill]}: ${r.reps} reps, ${r.good} in good form${r.tempo ? `, ${r.tempo.toFixed(1)} s a rep` : ''}${sides}`;
    });
    const fixes = [...new Set(g.results.map((r) => r.fix).filter(Boolean))];
    if (fixes.length) notes.push(`To work on: ${fixes.slice(0, 2).join('; ')}`);
    onEnd([g.score], [notes]);
  };

  const closeSet = () => {
    const c = g.count!, f = g.form!, d = drill(), reps = c.reps, good = Math.min(f.good(), reps);
    const { points, hit } = drillPoints(d, reps, good, hard);
    const tempo = g.times.length > 1 ? (g.times.at(-1)! - g.times[0]) / (g.times.length - 1) : 0, worst = mostCommon(f.reps);
    g.score += points;
    g.results.push({ drill: d, reps, good, points, hit, tempo, left: f.reps.filter((r) => r.side === 0).length, right: f.reps.filter((r) => r.side === 1).length, fix: worst ? cueFor(d, worst) : '' });
    hud.banner(`${reps} reps · ${good} good · +${points}`, 2600);
    if (hit) { sfx('powerUp', { vol: 0.7 }); hud.flash(GOOD); } else sfx('confirmation', { vol: 0.6 });
  };

  const begin = () => { // the set itself
    const d = drill();
    g.phase = 'work'; g.left = cap; g.wt = 0; g.times = []; g.cueAt = -99; g.goodAt = -99; g.doneAt = 0;
    g.count = counter(d === 'lunges' ? 'squats' : d); g.form = judge(d); g.target = setTarget(d, hard);
    hud('big', 'Go!'); hud.banner(`${NAMES[d]} · ${g.target} reps`, 1600); say(g.i === drills.length - 1 && drills.length > 1 ? 'final_round' : 'go');
    sfx('impactBell_heavy', { vol: 0.6, jitter: 0 }); music.intensity(0.85);
    meter.show(true);
  };
  const next = () => {
    closeSet(); meter.show(false); g.i++;
    if (g.i >= drills.length) { g.phase = 'done'; return finish(); }
    g.phase = 'ready'; g.left = READY; music.intensity(0.25);
    hud.banner(`Rest. Next: ${NAMES[drill()]}`, 2000);
  };

  return (rawDt: number) => {
    if (g.over) return;
    const dt = Math.min(rawDt, 0.1), pl = players[0];
    g.t += Math.min(rawDt, 0.05);
    body.update();
    g.mood += ((g.phase === 'work' ? 1 : 0.25) - g.mood) * Math.min(1, dt * 2);
    bg.mood(g.mood);

    if (g.t < 0) { // 3, 2, 1
      const left = String(Math.ceil(-g.t));
      hud('big', left); hud('clock', '');
      if (g.says !== left) { g.says = left; say(left); }
      hud.p('h', 0, TIPS[drill()]);
      scoreHud(hud, 1, [0]);
      return;
    }
    if (!g.started) { // the clock waits until the player is in view
      if (!pl.present) { hud('big', ''); hud.p('h', 0, 'Step into view so I can see all of you'); scoreHud(hud, 1, [0]); return; }
      g.started = true; music.start('dance', undefined, 0.3);
      hud.banner('Stop if you feel pain or dizzy', 2600);
    }
    g.left -= dt;
    const d = drill();

    if (g.phase === 'ready') {
      hud('clock', String(Math.ceil(g.left)));
      const beat = String(Math.ceil(g.left));
      hud('big', g.left <= 3 ? beat : '');
      if (g.says !== `r${g.i}:${beat}`) { g.says = `r${g.i}:${beat}`; if (g.left <= 3) say(beat); }
      hud.p('h', 0, !pl.present ? 'Step back into view' : `Get ready: ${NAMES[d]} · ${TIPS[d]}`);
      scoreHud(hud, 1, [g.score]);
      if (g.left <= 0) begin();
      return;
    }

    // The set.
    g.wt += dt;
    const c = g.count!, f = g.form!;
    if (pl.present) {
      const b = { rig: pl.rig, lift: pl.lift, steer: pl.steer };
      const r = c.step(b), rep = f.step(b, dt);
      if (r === 1 && !g.doneAt) {
        g.times.push(g.wt);
        blip(520 * 2 ** (Math.min(c.reps / g.target, 1.5) * 0.75), 0.07, 'triangle', undefined, 0.1);
        hud.pop(body.at.x, body.at.y + 1.7 * body.at.scale, String(c.reps), '#ffffff', 1.3);
        if (c.reps >= g.target) { g.doneAt = g.wt; hud.pop(body.at.x, body.at.y + 2.3 * body.at.scale, 'Target!', GOOD, 1.3); sfx('powerUp', { vol: 0.5 }); }
      } else if (r === -1 && g.wt - g.cueAt > 3) { // went partway and came back: the counter's own cue (reps.ts)
        g.cueAt = g.wt; hud.banner(d === 'lunges' ? cueFor(d, 'shallow') : c.cue, 1400);
      }
      if (rep) {
        if (rep.good) { if (g.wt - g.goodAt > 1.2) { g.goodAt = g.wt; hud.pop(body.at.x + 1.6 * body.at.scale, body.at.y + 0.6 * body.at.scale, 'Good!', GOOD, 1.2); } }
        else if (g.wt - g.cueAt > 3) { g.cueAt = g.wt; hud.banner(cueFor(d, rep.faults[0]), 1600); sfx('confirmation', { vol: 0.25 }); }
        meter.form(f.good() / Math.max(1, f.reps.length));
      }
    }
    meter.reps(c.reps / g.target);

    hud('clock', String(Math.max(0, Math.ceil(g.left))));
    hud('big', g.wt < 0.7 ? 'Go!' : '');
    if (g.left <= 5 && g.left > 0 && g.says !== `w${Math.ceil(g.left)}`) { g.says = `w${Math.ceil(g.left)}`; sfx('tick', { vol: 0.6, jitter: 0 }) || blip(1000, 0.04); }

    const tempo = g.times.length > 1 ? (g.times.at(-1)! - g.times[0]) / (g.times.length - 1) : 0;
    const live = drillPoints(d, c.reps, Math.min(f.good(), c.reps), hard).points, shown = g.score + live;
    passed(shown);
    scoreHud(hud, 1, [shown]);
    const missing = c.need && pl.present ? NEED[c.need] : '';
    hud.p('h', 0, !pl.present ? 'Step back into view' : missing || `${NAMES[d]} · ${c.reps} / ${g.target}${tempo ? ` · ${tempo.toFixed(1)} s a rep` : ''} · ${f.good()} good`);

    // The target reached (plus a moment to finish the last rep), or out of time: on to the next drill.
    if ((g.doneAt && g.wt - g.doneAt > AFTER) || g.left <= 0) next();
  };
}

// Two bars on the left: reps toward the target (white, green once it is reached) and the share of reps in good form.
function repMeter(scene: Scene) {
  const B = -3.4, TALL = 5.2, X = -5.2, XF = -4.4;
  const bar = (x: number, w: number, hex: string, z: number) => node(scene.root, shapes.quad(w, 1), flat(hex, { opacity: 0.95 }), [x, B, z]);
  const track = node(scene.root, shapes.quad(0.5, 1), flat('#27272a', { opacity: 0.75 }), [X, B + TALL / 2, 0.3]);
  const trackF = node(scene.root, shapes.quad(0.24, 1), flat('#27272a', { opacity: 0.75 }), [XF, B + TALL / 2, 0.3]);
  track.setLocalScale(1, TALL, 1); trackF.setLocalScale(1, TALL, 1);
  const fill = bar(X, 0.36, BAR, 0.35), good = bar(XF, 0.14, GOOD, 0.35), all = [track, trackF, fill, good];
  const level = (e: typeof fill, x: number, v: number) => { const h = Math.max(0.001, Math.min(1, v) * TALL); e.setLocalScale(1, h, 1); e.setLocalPosition(x, B + h / 2, 0.35); };
  const api = {
    show: (on: boolean) => { for (const e of all) show(e, on); level(fill, X, 0); level(good, XF, 0); tint(fill, BAR); tint(good, GOOD); },
    reps: (v: number) => { level(fill, X, v); tint(fill, v >= 1 ? GOOD : BAR); },
    form: (share: number) => { level(good, XF, share); tint(good, share >= 0.7 ? GOOD : FIX); },
  };
  api.show(false);
  return api;
}
