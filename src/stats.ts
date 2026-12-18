// Profiles, sessions, activity points, streaks — localStorage on the tablet, nothing leaves it.
// stage/stars/xp arrived with the progression layer; sessions saved before it simply lack them.
// `variant` tells rounds of one game apart when their scores cannot be compared: a mode ('classic'), a team round ('team'), or both ('classic+team').
export type Session = { t: number; game: string; who: string; score: number; points: number; stage?: number; stars?: number; xp?: number; variant?: string };
type Db = { profiles: string[]; sessions: Session[] };

const KEY = 'romp.v1';
export const DAY_GOAL = 50; // activity points that make a day count toward the streak

const fresh = (): Db => ({ profiles: ['Player 1', 'Player 2', 'Guest'], sessions: [] });
// A save that cannot be read (cut off, edited by hand, private mode) must never stop Romp from starting: keep what is
// usable, and fall back to a fresh one for the rest. Two profiles are always there for "Together".
export function parse(text: string | null): Db {
  let raw: unknown;
  try { raw = JSON.parse(text ?? 'null'); } catch { return fresh(); }
  if (!raw || typeof raw !== 'object') return fresh();
  const { profiles, sessions } = raw as Partial<Db>;
  const names = Array.isArray(profiles) ? [...new Set(profiles.filter((p): p is string => typeof p === 'string' && p.trim() !== ''))] : [];
  for (const spare of fresh().profiles) if (names.length < 2 && !names.includes(spare)) names.push(spare);
  const rows = Array.isArray(sessions) ? sessions.filter((x): x is Session => !!x && typeof x === 'object' && typeof x.t === 'number' && typeof x.game === 'string' && typeof x.who === 'string' && typeof x.score === 'number' && typeof x.points === 'number' && isFinite(x.score) && isFinite(x.points)) : [];
  return { profiles: names, sessions: rows };
}
export const load = (): Db => { try { return parse(localStorage.getItem(KEY)); } catch { return fresh(); } };
export const save = (db: Db) => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* storage full or blocked: play on, unsaved */ } };

const day = (t: number) => new Date(t).toLocaleDateString('en-CA'); // local YYYY-MM-DD

export function summary(sessions: Session[], who: string, now = Date.now()) {
  const mine = sessions.filter((s) => s.who === who && !s.game.startsWith('bonus:')); // bonus rows carry XP only
  const byDay = new Map<string, number>();
  for (const s of mine) byDay.set(day(s.t), (byDay.get(day(s.t)) ?? 0) + s.points);
  const best: Record<string, number> = {};
  for (const s of mine) if (!s.variant) best[s.game] = Math.max(best[s.game] ?? 0, s.score); // the standard solo/versus round only

  // Consecutive goal-days ending today — or yesterday, so the streak survives until tonight.
  const hit = (d: Date) => (byDay.get(day(+d)) ?? 0) >= DAY_GOAL;
  const d = new Date(now);
  if (!hit(d)) d.setDate(d.getDate() - 1);
  let streak = 0;
  for (; hit(d); d.setDate(d.getDate() - 1)) streak++;

  const week = mine.reduce((sum, x) => sum + (now - x.t < 7 * 864e5 ? x.points : 0), 0); // rolling, not calendar
  return { today: byDay.get(day(now)) ?? 0, week, total: mine.reduce((a, s) => a + s.points, 0), streak, best };
}
