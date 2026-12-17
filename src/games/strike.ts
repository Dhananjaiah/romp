// Strike — pad work for the whole body. Pads light up around your shadow, a ring closes on each one, and you hit it as
// the ring lands: cyan pads with your left side, orange with your right. Round pads take a punch; diamonds take a kick
// (low and out to the side) or a knee (low, in front of you). A red bar swinging in at head height: duck under it.
// Pads land on the beat of the music, the pace builds through the round, and the last stretch is a flurry worth double.
//
// Two modes. Full: punches, kicks, knees and ducks. Boxing: hands and ducks only, for a room where the camera cannot see
// your feet (Full also falls back to this by itself while it cannot see them, and says so).
// Every strike is judged against what was on the player's screen when they threw it, not against what the game is
// drawing when the move arrives: see judge.ts and inputDelay() in pose.ts. That is what keeps it fair on a cast TV.
import type { Entity } from 'playcanvas';
import { hardness } from '../meta.ts';
import { inputDelay, isLow, players, sim } from '../pose.ts';
import { backdrop, fade, flat, glowAs, glowLook, mirrorOn, node, shapes, show, tint } from '../engine.ts';
import { W, audio, bestLine, bursts as makeBursts, comboText, figure, hitSound, music, round, scoreHud, sfx, whoosh, type Game } from '../kit.ts';
import { LATE, ducked, duckDone, grade, missed, onGrid, through, type Grade } from '../judge.ts';

const LENGTH = 60, BEAT = 60 / 104, HALF = BEAT / 2; // the 'beat' music theme runs at 104 bpm
const HOME_Y = 0.35, SCALE = 1.1; // where the figure's shoulders stand, and stage units per shoulder-width: feet just above the floor, fists overhead below the clock
const LEFT = '#22d3ee', RIGHT = '#fb923c', SIDE = [LEFT, RIGHT], MISS = '#71717a';
// Limb speeds in shoulder-widths per second, [hands, legs]: fast enough to count as a strike, and a hard one. A real
// punch is ~5; reaching out slowly is ~1. Guesses until tuned on a phone at playing distance.
const HIT_SPEED = [2.9, 2.2], POWER_SPEED = [8, 6.4];

type Limb = 'hand' | 'knee' | 'foot';
type Kind = 'jab' | 'high' | 'cross' | 'low' | 'kick' | 'knee';
// Where each pad goes, in shoulder-widths from the middle of the shoulders, for the left side (the right is mirrored):
// x out to that side (negative = across the body), y up. All within an adult's reach without stretching to the limit.
const KINDS: Record<Kind, { limb: Limb; at: [number, number]; r: number; points: number }> = {
  jab: { limb: 'hand', at: [1.75, 0.25], r: 0.6, points: 2 }, // straight out to the side at shoulder height
  high: { limb: 'hand', at: [1.2, 1.4], r: 0.6, points: 2 }, // up and out: an uppercut
  cross: { limb: 'hand', at: [-0.7, 0.9], r: 0.6, points: 2 }, // across the body, a little high
  low: { limb: 'hand', at: [1.35, -0.75], r: 0.6, points: 2 }, // a body shot
  kick: { limb: 'foot', at: [1.6, -2.55], r: 0.72, points: 3 }, // low and wide: lift the foot out sideways
  knee: { limb: 'knee', at: [0.45, -1.8], r: 0.65, points: 3 }, // in front of the hip: drive the knee up
};
// A phrase is a short combination. Each step: what, which side (0 = left, 1 = right), half-beats after the first.
// `s` is a random side so that a phrase can lead with either.
type Step = [Kind | 'duck', number, number];
const PHRASES: Record<string, (s: number) => Step[]> = {
  jab: (s) => [['jab', s, 0]],
  oneTwo: () => [['jab', 0, 0], ['cross', 1, 2]],
  twoOne: () => [['jab', 1, 0], ['cross', 0, 2]],
  upper: (s) => [['high', s, 0]],
  body: (s) => [['low', s, 0], ['jab', s, 2]],
  three: (s) => [['jab', s, 0], ['cross', 1 - s, 2], ['high', s, 4]],
  kick: (s) => [['kick', s, 0]],
  knee: (s) => [['knee', s, 0]],
  knees: (s) => [['knee', s, 0], ['knee', 1 - s, 2]],
  punchKick: (s) => [['jab', s, 0], ['cross', 1 - s, 2], ['kick', s, 4]],
  duck: (s) => [['duck', s, 0]],
  duckCounter: (s) => [['duck', s, 0], ['high', 1 - s, 3], ['jab', s, 5]],
  flurry: (s) => [['jab', s, 0], ['jab', 1 - s, 1], ['low', s, 2], ['low', 1 - s, 3]],
};
const LEGGY = new Set(['kick', 'knee', 'knees', 'punchKick']);
// The round by act: warm up on the hands, then legs and ducks come in, then combinations, then the flurry.
// [until (fraction of the round), beats of rest between phrases, which phrases and how often]
const ACTS: [number, number, [string, number][]][] = [
  [0.15, 2, [['jab', 5], ['oneTwo', 3], ['upper', 2]]],
  [0.5, 1.5, [['jab', 2], ['oneTwo', 3], ['twoOne', 2], ['upper', 2], ['body', 2], ['kick', 3], ['knee', 3], ['duck', 3]]],
  [0.85, 1.5, [['oneTwo', 2], ['three', 3], ['knees', 3], ['punchKick', 3], ['duckCounter', 3], ['kick', 2], ['duck', 2]]],
  [1, 1, [['flurry', 4], ['oneTwo', 2], ['twoOne', 2]]],
];
const pick = <T,>(mix: [T, number][]) => { let r = Math.random() * mix.reduce((a, [, w]) => a + w, 0); return mix.find(([, w]) => (r -= w) < 0)?.[0] ?? mix[0][0]; };
const TEACH: Partial<Record<Kind | 'duck', string>> = { kick: 'Low diamond out wide: kick it', knee: 'Low diamond in front: knee it', duck: 'Red bar: duck under it' };

type Target = { on: boolean; state: 'live' | 'hit' | 'miss'; kind: Kind; side: number; x: number; y: number; r: number; shown: number; due: number; age: number; disc: Entity; plate: Entity; ring: Entity; core: Entity };
type Bar = { on: boolean; state: 'live' | 'dodged' | 'hit'; side: number; shown: number; due: number; from: number; to: number; y: number; e: Entity; core: Entity };
type Queued = { what: Kind | 'duck'; side: number; due: number };
const PATH = 8; // frames of each limb's path kept for the hit test

export default async function strike({ stage, mode, best, onEnd, hud, scene }: Game) {
  const hard = hardness(stage), boxing = mode === 'hands', length = LENGTH;
  const bg = backdrop(scene, 'gym', true);
  const body = figure(scene, 0, { x: 0, y: HOME_Y, scale: SCALE });
  const bursts = makeBursts(scene.root), passed = bestLine(hud, best);

  // ---- pads: a pool, built before "Go" so nothing is made mid-round -------------------------------------------------
  const discMesh = shapes.circle(1, 40), plateMesh = shapes.quad(1.5, 1.5), ringMesh = shapes.ring(0.88, 1, 48), glowQuad = shapes.quad(2, 2);
  const padLook = flat('#ffffff', { opacity: 0.9 }), ringLook = flat('#ffffff', { opacity: 0.8 }), coreLook = glowLook('#ffffff');
  const targets: Target[] = Array.from({ length: 10 }, () => {
    const disc = node(scene.root, discMesh, padLook), plate = node(scene.root, plateMesh, padLook), ring = node(scene.root, ringMesh, ringLook), core = node(scene.root, glowQuad, coreLook);
    plate.setLocalEulerAngles(0, 0, 45);
    for (const e of [disc, plate, ring, core]) e.enabled = false;
    return { on: false, state: 'live', kind: 'jab', side: 0, x: 0, y: 0, r: 1, shown: 0, due: 0, age: 0, disc, plate, ring, core };
  });
  const barMesh = shapes.quad(3.8, 0.42), barLook = flat('#ef4444', { opacity: 0.95 }), barGlow = glowLook('#ef4444', 0.8);
  const bars: Bar[] = Array.from({ length: 3 }, () => {
    const e = node(scene.root, barMesh, barLook), core = node(scene.root, glowQuad, barGlow);
    e.enabled = core.enabled = false;
    return { on: false, state: 'live', side: 0, shown: 0, due: 0, from: 0, to: 0, y: 0, e, core };
  });
  // A bead of light on each hand and foot in its side's colour, so the player can see which limb a pad wants.
  // Pads from figure(): 0, 1 hands · 5, 6 knees · 7, 8 feet. Limbs here: 0, 1 hands · 2, 3 knees · 4, 5 feet.
  const LIMB_PAD = [0, 1, 5, 6, 7, 8], limbOf = (limb: Limb, side: number) => (limb === 'hand' ? 0 : limb === 'knee' ? 2 : 4) + side;
  const beadLooks = SIDE.map((hex) => glowLook(hex, 0.9)), beads = LIMB_PAD.map((_, i) => { const e = node(scene.root, glowQuad, beadLooks[i & 1]); e.enabled = false; return e; });
  const paths = LIMB_PAD.map(() => ({ pts: new Float32Array(PATH * 3), count: 0, armed: true, speed: 0 }));
  if (sim) Object.assign(window, { __strike: { targets, bars } }); // test hook: a headless probe can watch every pad
  const LOWS = 120, lows = new Float32Array(LOWS * 2);
  let lowCount = 0;

  const g = {
    score: 0, combo: 0, bestCombo: 0, landed: 0, perfect: 0, legs: 0, dodges: 0, power: 0,
    clock: 0, origin: NaN, next: NaN, queue: [] as Queued[], taught: new Set<string>(), feetSeen: -99, flurry: false, over: false,
  };
  const finish = () => {
    g.over = true; music.stop(); sfx('impactBell_heavy', { vol: 0.8, jitter: 0 });
    const notes = [`${g.landed} strike${g.landed === 1 ? '' : 's'} landed`, g.perfect ? `${g.perfect} perfect` : '', g.bestCombo >= 5 ? `Longest combo ×${g.bestCombo}` : '', g.legs ? `${g.legs} kicks and knees` : '', g.dodges ? `${g.dodges} dodges` : ''].filter(Boolean).slice(0, 4);
    onEnd([g.score], [notes]);
  };
  const tick = round(hud, length, finish);

  const legsOk = () => !boxing && g.clock - g.feetSeen < 4; // Full mode plays kicks and knees only while it can see your feet
  const leadFor = (what: Kind | 'duck', progress: number) => what === 'duck' ? Math.max(0.95, 1.5 / Math.sqrt(hard)) : Math.max(0.6, (1.25 - 0.35 * progress) / Math.sqrt(hard));

  // Plan the next phrase onto the beat grid.
  const plan = (progress: number) => {
    const act = ACTS.find(([until]) => progress <= until) ?? ACTS[3], legs = legsOk();
    const mix = act[2].filter(([name]) => legs || !LEGGY.has(name));
    const side = Math.random() < 0.5 ? 0 : 1, steps = PHRASES[pick(mix)](side);
    let last = g.next;
    for (const [what, s, half] of steps) { const due = g.next + half * HALF; if (due - g.origin > length - 0.3) break; g.queue.push({ what, side: s, due }); last = Math.max(last, due); } // nothing due after the bell
    const rest = Math.max(1, Math.round((act[1] * 2) / Math.sqrt(hard)) / 2);
    g.next = onGrid(last + rest * BEAT, g.origin, HALF);
  };

  const place = (kind: Kind, side: number) => {
    const k = KINDS[kind], dir = side ? 1 : -1, sc = body.at.scale, y0 = mirrorOn() ? body.at.y : HOME_Y; // the Mirror look puts the figure wherever you are in the picture
    const legsUp = kind === 'kick' ? Math.min(0.45, 0.12 * (stage - 1)) : 0; // kicks climb with the stage
    return { x: Math.max(-W / 2 + 0.8, Math.min(W / 2 - 0.8, body.at.x + k.at[0] * dir * sc)), y: y0 + (k.at[1] + legsUp) * sc, r: (k.r * sc) / SCALE };
  };
  const spawn = (q: Queued) => {
    if (q.what === 'duck') {
      const b = bars.find((x) => !x.on);
      if (!b) return;
      const sc = body.at.scale, from = (q.side ? 1 : -1) * (W / 2 + 2.2);
      Object.assign(b, { on: true, state: 'live', side: q.side, shown: g.clock, due: q.due, from, to: body.at.x, y: (mirrorOn() ? body.at.y : HOME_Y) + 0.85 * sc });
      show(b.e, true); show(b.core, true); tint(b.e, '#ef4444'); glowAs(b.core, '#ef4444', 0.8);
    } else {
      const t = targets.find((x) => !x.on);
      if (!t) return;
      Object.assign(t, { on: true, state: 'live', kind: q.what, side: q.side, shown: g.clock, due: q.due, age: 0 }, place(q.what, q.side));
      const leg = KINDS[q.what].limb !== 'hand', hex = SIDE[q.side];
      show(t.disc, !leg); show(t.plate, leg); show(t.ring, true); show(t.core, true);
      for (const e of [t.disc, t.plate, t.ring]) { tint(e, hex); fade(e, 0); }
      glowAs(t.core, hex, 0.6);
    }
    if (!g.taught.has(q.what) && TEACH[q.what]) { g.taught.add(q.what); hud.banner(TEACH[q.what]!, 1800); }
  };
  const off = (t: Target) => { t.on = false; for (const e of [t.disc, t.plate, t.ring, t.core]) show(e, false); };

  const score = (points: number) => { g.score += points * (g.flurry ? 2 : 1); };
  const land = (t: Target, mark: Grade, speed: number) => {
    const k = KINDS[t.kind], leg = k.limb !== 'hand', hard_ = speed >= POWER_SPEED[leg ? 1 : 0];
    g.combo++; g.bestCombo = Math.max(g.bestCombo, g.combo); g.landed++;
    if (mark === 'perfect') g.perfect++;
    if (leg) g.legs++;
    if (hard_) g.power++;
    score(k.points + (mark === 'perfect' ? 2 : mark === 'good' ? 1 : 0) + (hard_ ? 1 : 0) + Math.floor(g.combo / 10));
    t.state = 'hit'; t.age = 0; show(t.ring, false);
    const hex = SIDE[t.side];
    hitSound(hard_ ? 'impactPunch_heavy' : leg ? 'impactWood_heavy' : 'impactPunch_medium', g.combo, hard_ ? 0.95 : 0.8);
    bursts.burst(t.x, t.y, 1.2, hex, hard_ ? 28 : 14, hard_ ? 11 : 7);
    hud.pop(t.x, t.y + t.r + 0.2, mark === 'perfect' ? 'Perfect!' : mark === 'good' ? 'Good' : 'OK', mark === 'perfect' ? '#fde047' : '#ffffff', 1.3);
    if (hard_) { hud.pop(t.x, t.y - t.r - 0.3, 'Power!', '#f87171', 1.3); hud.shake(leg ? 0.5 : 0.3); }
  };
  const drop = (t: Target) => {
    g.combo = 0; t.state = 'miss'; t.age = 0; show(t.ring, false);
    for (const e of [t.disc, t.plate]) tint(e, MISS);
    glowAs(t.core, MISS, 0.2);
    sfx('minimize', { vol: 0.35 });
  };

  return (rawDt: number) => {
    const real = Math.min(rawDt, 0.05), t = tick(rawDt);
    if (t === null || g.over) return;
    g.clock += rawDt;
    const clock = g.clock, delay = inputDelay(), pl = players[0];
    const progress = Math.min(1, Math.max(0, t) / length);

    // ---- the body -------------------------------------------------------------------------------------------------
    const pads = body.update();
    if (pads[7].seen || pads[8].seen) g.feetSeen = clock;
    const sc = body.at.scale;
    LIMB_PAD.forEach((j, i) => {
      const pad = pads[j], path = paths[i];
      if (!pad.seen) { path.count = 0; path.speed = 0; return; }
      path.pts.copyWithin(3, 0, (PATH - 1) * 3); path.pts[0] = clock; path.pts[1] = pad.x; path.pts[2] = pad.y; path.count = Math.min(PATH, path.count + 1);
      // Speed: the tracker's own estimate, or the straight line across the last few frames if that is faster (the
      // estimate is smoothed, so it is late off the mark on a sudden strike). In shoulder-widths/s, whatever the look.
      const back = Math.min(4, path.count - 1), dtSpan = path.pts[0] - path.pts[3 * back], across = back && dtSpan > 0.015 && dtSpan < 0.25 ? Math.hypot(path.pts[1] - path.pts[3 * back + 1], path.pts[2] - path.pts[3 * back + 2]) / dtSpan : 0;
      path.speed = Math.max(Math.hypot(pad.vx, pad.vy), across) / sc;
      const leg = i >= 2 ? 1 : 0;
      if (i < 2 || i >= 4) { // a whoosh for every fast punch and kick, the moment it is thrown
        if (path.armed && path.speed > HIT_SPEED[leg] * 1.6) { path.armed = false; whoosh(Math.min(1, path.speed / POWER_SPEED[leg])); }
        else if (path.speed < HIT_SPEED[leg] * 0.6) path.armed = true;
      }
    });
    lows.copyWithin(2, 0, (LOWS - 1) * 2); lows[0] = clock; lows[1] = pl.present && isLow(pl) ? 1 : 0; lowCount = Math.min(LOWS, lowCount + 1);

    // ---- the round: the beat starts on "Go" -------------------------------------------------------------------------
    if (t >= 0 && Number.isNaN(g.origin)) {
      g.origin = clock; g.next = clock + 2 * BEAT;
      music.start('beat', audio().currentTime + 0.02, 0.35); sfx('impactBell_heavy', { vol: 0.7, jitter: 0 });
    }
    if (t >= 0) {
      if (!g.flurry && progress > ACTS[2][0]) { g.flurry = true; hud.banner('Flurry! Double points', 1800); sfx('zapThreeToneUp', { vol: 0.7 }); }
      // Plan ahead far enough that even a duck bar (the longest warning) goes up in time; never past the bell.
      const ahead = Math.max(0.95, 1.5 / Math.sqrt(hard)) + 0.1;
      while (pl.present && g.queue.length < 6 && clock >= g.next - ahead && g.next - g.origin < length - 0.8) {
        g.next = Math.max(g.next, onGrid(clock + ahead, g.origin, HALF)); // never due sooner than it can be seen coming (say, back after stepping away)
        plan(progress);
      }
      for (let i = 0; i < g.queue.length;) { const q = g.queue[i]; if (clock >= q.due - leadFor(q.what, progress)) { spawn(q); g.queue.splice(i, 1); } else i++; }
    }

    // ---- strikes ------------------------------------------------------------------------------------------------------
    for (const tg of targets) {
      if (!tg.on) continue;
      if (tg.state === 'live') {
        const k = KINDS[tg.kind], limb = limbOf(k.limb, tg.side), path = paths[limb], leg = k.limb !== 'hand';
        const mark = path.speed >= HIT_SPEED[leg ? 1 : 0] && through(path.pts, path.count, tg.x, tg.y, tg.r + 0.15) ? grade(clock, delay, tg.shown, tg.due) : null;
        if (mark) land(tg, mark, path.speed);
        else if (missed(clock, delay, tg.due)) drop(tg);
      }
      // Drawn: it grows in, the ring closes onto it on the beat, then it waits, pulsing and fading, until it is gone.
      if (tg.state === 'live') {
        const span = Math.max(0.05, tg.due - tg.shown), k = Math.min(1, (clock - tg.shown) / span), grow = Math.min(1, (clock - tg.shown) / 0.12), after = clock - tg.due;
        const pulse = after > 0 ? 1 + 0.08 * Math.sin(after * 30) : 1, size = tg.r * (0.6 + 0.4 * grow) * pulse, alpha = after > 0 ? Math.max(0.25, 0.9 - (after / LATE) * 0.65) : 0.9 * grow;
        tg.disc.setLocalPosition(tg.x, tg.y, 1); tg.disc.setLocalScale(size, size, 1); fade(tg.disc, alpha);
        tg.plate.setLocalPosition(tg.x, tg.y, 1); tg.plate.setLocalScale(size, size, 1); fade(tg.plate, alpha);
        const ring = tg.r * (1 + 1.7 * (1 - k));
        if (show(tg.ring, k < 1)) { tg.ring.setLocalPosition(tg.x, tg.y, 1.05); tg.ring.setLocalScale(ring, ring, 1); fade(tg.ring, (0.3 + 0.6 * k) * grow); }
        tg.core.setLocalPosition(tg.x, tg.y, 1.1); tg.core.setLocalScale(size * 0.8, size * 0.8, 1); glowAs(tg.core, SIDE[tg.side], 0.35 + 0.5 * k * alpha);
      } else {
        tg.age += real;
        const life = tg.state === 'hit' ? 0.25 : 0.35, f = Math.min(1, tg.age / life), size = tg.r * (tg.state === 'hit' ? 1 + f * 0.8 : 1 - f * 0.5), y = tg.y - (tg.state === 'miss' ? f * 0.5 : 0);
        const e = KINDS[tg.kind].limb === 'hand' ? tg.disc : tg.plate;
        e.setLocalPosition(tg.x, y, 1); e.setLocalScale(size, size, 1); fade(e, (1 - f) * 0.9);
        tg.core.setLocalScale(size, size, 1); glowAs(tg.core, tg.state === 'hit' ? '#ffffff' : MISS, (1 - f) * (tg.state === 'hit' ? 1.2 : 0.2));
        if (f >= 1) off(tg);
      }
    }

    // ---- ducks --------------------------------------------------------------------------------------------------------
    let ducking = false;
    for (const b of bars) {
      if (!b.on) continue;
      const span = Math.max(0.05, b.due - b.shown), x = b.from + (b.to - b.from) * ((clock - b.shown) / span);
      b.e.setLocalPosition(x, b.y, 1); b.core.setLocalPosition(x, b.y, 1.05); b.core.setLocalScale(2.4, 0.6, 1);
      if (b.state === 'live') {
        ducking = true;
        if (duckDone(clock, delay, b.due)) {
          if (ducked(lows, lowCount, delay, b.due)) {
            b.state = 'dodged'; g.combo++; g.bestCombo = Math.max(g.bestCombo, g.combo); g.dodges++; score(2 + Math.floor(g.combo / 10));
            tint(b.e, '#4ade80'); glowAs(b.core, '#4ade80', 0.6); hud.pop(b.to, b.y + 0.7, 'Dodged!', '#4ade80', 1.3); sfx('select', { vol: 0.6 }); whoosh(0.7);
          } else {
            b.state = 'hit'; g.combo = 0;
            tint(b.e, MISS); glowAs(b.core, MISS, 0.2); hud.flash('#ef4444'); hud.shake(0.8); sfx('impactPlate_heavy', { vol: 0.6 }); hud.pop(b.to, b.y + 0.7, 'Duck!', '#f87171', 1.3);
          }
        }
      }
      if (b.state !== 'live' && Math.abs(x) > W / 2 + 2.5) { b.on = false; show(b.e, false); show(b.core, false); }
    }

    // ---- beads on the limbs in play --------------------------------------------------------------------------------
    let kneeLive = 0; // bit per side
    for (const tg of targets) if (tg.on && tg.state === 'live' && tg.kind === 'knee') kneeLive |= 1 << tg.side;
    LIMB_PAD.forEach((j, i) => {
      const pad = pads[j], want = pad.seen && pl.present && (i < 2 || (i >= 4 ? !boxing && legsOk() : ((kneeLive >> (i - 2)) & 1) === 1));
      if (show(beads[i], want)) { const s = 0.55 * sc; beads[i].setLocalPosition(pad.x, pad.y, 1.2); beads[i].setLocalScale(s, s, 1); }
    });

    bursts.update(real);
    passed(g.score);
    // The room pulses on the beat; the music builds with the combo.
    if (!Number.isNaN(g.origin)) { const phase = (((clock - g.origin) % BEAT) + BEAT) % BEAT / BEAT; bg.mood(Math.exp(-phase * 5)); }
    music.intensity(g.flurry ? 1 : 0.35 + Math.min(0.55, g.combo / 20));
    scoreHud(hud, 1, [g.score]);
    hud.p('h', 0, t < 0 ? (boxing ? 'Fists up!' : legsOk() ? 'Fists up!' : 'Step back: whole body in view') : ducking ? 'Duck!' : !boxing && !legsOk() ? 'Step back so I can see your feet' : g.flurry ? 'Flurry! ×2' : comboText(g.combo));
  };
}
