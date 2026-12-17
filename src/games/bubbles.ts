// Bubble Pop — a gentle game for little ones. Bubbles float up from the bottom of the screen; touch one with either
// hand and it pops. Nothing is ever lost: a bubble that floats away just floats away, and every pop scores.
//
// Made for small children (about 3 to 8) in a small room: only hands and arms play, the bubbles are big and slow,
// the touch area is generous, and a hand doesn't have to move fast (holding a hand where a bubble is going counts).
// A golden bubble is worth 3. A giant bubble bursts into a spray of little ones. The last seconds are a bubble party.
// Two children play as one team: one shared score, and any hand can pop any bubble.
import { bloop } from '../audio.ts';
import { driftAt, judgedAge, type Drift } from '../drift.ts';
import { inputDelay } from '../pose.ts';
import { backdrop, instanced, shapes } from '../engine.ts';
import { H, W, bestLine, bursts as makeBursts, hands as makeHands, music, round, scoreHud, sfx, swept, type Game } from '../kit.ts';

const LENGTH = 60, PARTY = 8; // seconds in a round; the last PARTY of them are the bubble party
const POOL = 40, REACH = 0.4; // bubbles alive at once; how far past a bubble's edge a hand still pops it (stage units)
const BABIES = 6; // little bubbles out of a giant one
const COLORS = ['#38bdf8', '#f472b6', '#a78bfa', '#4ade80', '#fb923c', '#22d3ee', '#f87171'];
const GOLD = '#fde047', GOLD_RIM = '#f59e0b';
const CHEERS = ['Yay!', 'Wow!', 'Super!', 'Pop!', 'Great!', 'Hooray!'];

type Kind = 'plain' | 'gold' | 'giant' | 'baby';
type Bubble = Drift & { state: 'off' | 'up' | 'pop'; kind: Kind; r: number; hex: string; born: number; life: number; x: number; y: number };
const at: [number, number] = [0, 0], then: [number, number] = [0, 0];

export default function bubbles({ n, stage, team, best, onEnd, hud, scene }: Game) {
  // Higher stages send more bubbles, a little faster: still nothing to lose. Kept softer than the other games' curve.
  const hard = 1 + (stage - 1) * 0.15;
  backdrop(scene, 'sky');
  // Three instanced layers, one draw each however many bubbles: a see-through body, a bright rim, a white shine.
  const body = instanced(scene.root, shapes.circle(1, 36), POOL, 0.3), rim = instanced(scene.root, shapes.ring(0.88, 1, 44), POOL, 0.9), shine = instanced(scene.root, shapes.circle(1, 14), POOL, 0.8);
  const pool: Bubble[] = Array.from({ length: POOL }, (_, i) => {
    shine.paint(i, '#ffffff');
    return { state: 'off', kind: 'plain', r: 0, hex: COLORS[0], born: 0, life: 0, x: 0, y: -H, x0: 0, y0: 0, vy: 0, vx0: 0, vy0: 0, sway: 0, w: 0, ph: 0 };
  });
  const hands = makeHands(scene, n, undefined, 8), bursts = makeBursts(scene.root), passed = bestLine(hud, best);
  const g = { scores: [0, 0], popped: [0, 0], golds: [0, 0], giants: [0, 0], spawnIn: 0, giantIn: 12, party: false, over: false, cheer: 0, milestone: 0 };
  let clock = 0, colour = 0;
  const total = () => (team ? g.scores[0] : Math.max(...g.scores.slice(0, n)));
  const finish = () => {
    g.over = true; music.stop();
    const who = team ? [0] : Array.from({ length: n }, (_, p) => p);
    const notes = who.map((p) => [`${g.popped[p]} bubbles popped`, g.golds[p] ? `${g.golds[p]} golden bubble${g.golds[p] > 1 ? 's' : ''}` : '', g.giants[p] ? `${g.giants[p]} giant bubble${g.giants[p] > 1 ? 's' : ''}` : ''].filter(Boolean));
    onEnd(team ? [g.scores[0], g.scores[0]] : g.scores.slice(0, n), team ? [notes[0], notes[0]] : notes);
  };
  const tick = round(hud, LENGTH, finish);
  music.start('calm', undefined, 0.3);

  const free = () => pool.find((b) => b.state === 'off');
  const make = (b: Bubble, kind: Kind, x: number, y: number, r: number, rise: number) => {
    Object.assign(b, {
      state: 'up', kind, r, born: clock, x, y, x0: x, y0: y, vy: rise, vx0: 0, vy0: 0,
      sway: 0.25 + Math.random() * 0.45, w: 0.8 + Math.random() * 0.8, ph: Math.random() * 6.28,
      hex: kind === 'gold' ? GOLD : COLORS[(colour = (colour + 1 + Math.floor(Math.random() * 3)) % COLORS.length)],
    });
    rim.paint(pool.indexOf(b), kind === 'gold' ? GOLD_RIM : b.hex); body.paint(pool.indexOf(b), b.hex);
    return b;
  };
  // Where a new bubble starts: across the whole width, but now and then right under a child's hand, so the youngest
  // (who may only wave in one spot) always have bubbles coming to them.
  const startX = (reach: { x: number; on: boolean }[]) => {
    const near = reach.filter((h) => h.on), edge = W / 2 - 1.3;
    const x = near.length && Math.random() < 0.35 ? near[Math.floor(Math.random() * near.length)].x + (Math.random() - 0.5) * 3 : (Math.random() * 2 - 1) * edge;
    return Math.max(-edge, Math.min(edge, x));
  };
  const award = (p: number, points: number) => { g.scores[team ? 0 : p] += points; };

  const pop = (b: Bubble, p: number) => {
    const own = team ? 0 : p, x = b.x, y = b.y;
    b.state = 'pop'; b.life = 0.22;
    g.popped[own]++;
    if (b.kind === 'gold') {
      award(p, 3); g.golds[own]++;
      bloop(1.3, 0.3); sfx('powerUp', { vol: 0.5 });
      bursts.burst(x, y, 0.5, GOLD, 22, 6); hud.pop(x, y + 0.4, '+3', GOLD);
    } else if (b.kind === 'giant') {
      award(p, 2); g.giants[own]++;
      bloop(0.6, 0.4); sfx('confirmation', { vol: 0.5 });
      bursts.burst(x, y, 0.5, b.hex, 18, 7); hud.pop(x, y + 0.6, 'Wow!', '#ffffff');
      // The giant one bursts into a ring of little ones that spray out, slow down and float up: more to pop.
      for (let k = 0; k < BABIES; k++) {
        const baby = free();
        if (!baby) break;
        const a = (k / BABIES) * Math.PI * 2 + Math.random() * 0.4, push = 4 + Math.random() * 2;
        make(baby, 'baby', x, y, 0.45 + Math.random() * 0.1, 1.2);
        baby.vx0 = Math.cos(a) * push; baby.vy0 = Math.sin(a) * push; baby.sway = 0.15;
      }
    } else {
      award(p, 1);
      bloop(b.kind === 'baby' ? 1.5 : 1.25 - b.r * 0.4 + Math.random() * 0.15, 0.3);
      bursts.burst(x, y, 0.5, b.hex, 8, 4);
      // A word of cheer now and then, else a plain +1 where the bubble was.
      if (++g.cheer % 7 === 0) hud.pop(x, y + 0.4, CHEERS[Math.floor(Math.random() * CHEERS.length)], b.hex);
      else hud.pop(x, y + 0.3, '+1', b.hex);
    }
    // Every 25 pops between them, a little celebration.
    const pops = g.popped[0] + (team ? 0 : g.popped[1]);
    if (Math.floor(pops / 25) > g.milestone) { g.milestone = Math.floor(pops / 25); hud.banner(`${g.milestone * 25} bubbles!`, 1500); sfx('jingle_level', { vol: 0.6, jitter: 0 }); hud.flash('#a78bfa'); }
  };

  return (rawDt: number) => {
    const t = tick(rawDt);
    if (t === null || g.over) return;
    const dt = Math.min(rawDt, 0.05);
    clock += Math.min(rawDt, 0.1); // wall time, so it lines up with the screen delay (which is wall time too)
    const reach = hands.update(dt), party = t >= LENGTH - PARTY;

    // ---- new bubbles ----------------------------------------------------------------------------------------------
    // They start a moment before "Go", from below the screen, so the first ones are coming up as the round starts.
    if (t > -1.2 && (g.spawnIn -= dt) <= 0) {
      g.spawnIn = (party ? 0.32 : 1.0 - 0.25 * Math.min(1, Math.max(0, t) / LENGTH) + Math.random() * 0.35) / hard;
      const b = free();
      if (b) {
        const gold = t > 5 && !party && Math.random() < 0.09, r = gold ? 0.85 : 0.6 + Math.random() * 0.35;
        make(b, gold ? 'gold' : 'plain', startX(reach), -H / 2 - r, r, (1.05 + Math.random() * 0.45) * Math.sqrt(hard) * (party ? 1.25 : 1));
      }
    }
    if (t > 0 && !party && (g.giantIn -= dt) <= 0) { // a giant bubble every quarter of a minute or so
      g.giantIn = 13 + Math.random() * 5;
      const b = free();
      if (b) make(b, 'giant', startX(reach), -H / 2 - 1.5, 1.5, 0.8 * Math.sqrt(hard));
    }
    if (party && !g.party) { g.party = true; hud.banner('Bubble party!', 1800); sfx('zapThreeToneUp', { vol: 0.6 }); hud.flash('#f472b6'); }

    // ---- popping -------------------------------------------------------------------------------------------------
    // Any touch pops: no speed needed. Judged against where the bubble was on the child's screen (see judgedAge).
    if (t >= 0) {
      const back = inputDelay();
      for (const h of reach) {
        if (!h.on) continue;
        for (const b of pool) {
          if (b.state !== 'up') continue;
          const age = judgedAge(clock - b.born, back);
          if (age < 0 || (b.kind === 'baby' && age < 0.35)) continue; // a little one needs a moment to fly clear of the hand that made it
          driftAt(b, age, then);
          if (swept(h, then[0], then[1], b.r + REACH, 4)) pop(b, h.p);
        }
      }
    }

    // ---- drawing -------------------------------------------------------------------------------------------------
    pool.forEach((b, i) => {
      if (b.state === 'up') {
        driftAt(b, clock - b.born, at);
        b.x = at[0]; b.y = at[1];
        if (b.y > H / 2 + b.r + 0.5 || Math.abs(b.x) > W / 2 + 3) b.state = 'off'; // floated away: that's fine
      }
      if (b.state === 'pop' && (b.life -= dt) <= 0) b.state = 'off';
      const z = i * 0.002;
      if (b.state === 'up') {
        // A soft wobble, and a gold bubble's rim glints.
        const wob = b.r * (1 + 0.035 * Math.sin(clock * 5 + b.ph)), glint = b.kind === 'gold' ? 1 + 0.06 * Math.sin(clock * 9) : 1;
        body.place(i, b.x, b.y, z, wob); body.fade(i, b.kind === 'gold' ? 0.45 : 0.28);
        rim.place(i, b.x, b.y, z + 0.05, wob * glint); rim.fade(i, 0.9);
        shine.place(i, b.x - b.r * 0.38, b.y + b.r * 0.4, z + 0.1, b.r * 0.2);
      } else if (b.state === 'pop') {
        // The rim flies outward and fades: the "pop" you see.
        const k = 1 - b.life / 0.22;
        body.place(i, 0, 0, 0, 0); shine.place(i, 0, 0, 0, 0);
        rim.place(i, b.x, b.y, z + 0.05, b.r * (1 + k * 0.7)); rim.fade(i, 0.9 * (1 - k));
      } else { body.place(i, 0, 0, 0, 0); rim.place(i, 0, 0, 0, 0); shine.place(i, 0, 0, 0, 0); }
    });
    body.commit(); rim.commit(); shine.commit();
    bursts.update(dt);

    // ---- what's on screen ----------------------------------------------------------------------------------------
    passed(total());
    music.intensity(party ? 0.85 : 0.3 + 0.3 * Math.max(0, t) / LENGTH);
    scoreHud(hud, team ? 1 : n, g.scores);
    for (let p = 0; p < n; p++) hud.p('h', p, t < 6 ? 'Pop the bubbles!' : party ? 'Bubble party!' : '');
  };
}
