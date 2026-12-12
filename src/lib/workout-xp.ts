// Per-user XP and levels for the workout app.
//
// Like the feed's Moving Car (workout-car.ts), nothing here is stored: a
// user's XP is a PURE function of their completed workouts, recomputed on
// read by GET /api/workout/xp. Deleting a workout takes its XP away, editing
// one re-scores it, and the number can never drift from the history it comes
// from. To rebalance, change the constants below; every user is re-scored on
// their next visit.
//
// Import-free on purpose so `node --test` can load it
// (src/lib/__tests__/workout-xp.test.ts).

// ---------------------------------------------------------------------------
// Scoring one workout
// ---------------------------------------------------------------------------

export const XP_COMPLETE = 50;            // finishing a workout with ≥ 1 logged set
export const XP_PER_SET = 5;
export const XP_SET_CAP = 40;             // sets beyond this don't add XP
export const XP_VOLUME_KG_PER_XP = 200;   // 1 XP per 200 kg moved
export const XP_VOLUME_CAP = 100;
export const XP_STREAK_PER_WEEK = 10;     // first workout of a streak week: 10 × weeks
export const XP_STREAK_CAP_WEEKS = 10;

// What the scorer needs from a completed workout. `date` is the workout's
// date; only its YYYY-MM-DD prefix is read.
export interface XpWorkout {
  id: string;
  date: string;
  setsLogged: number;
  totalVolumeKg: number;
}

export type XpPart =
  | { key: 'complete'; xp: number }
  | { key: 'sets'; xp: number; n: number }
  | { key: 'volume'; xp: number; kg: number }
  | { key: 'streak'; xp: number; weeks: number };

export interface XpAward {
  xp: number;
  parts: XpPart[];
}

// Score without the streak bonus (that needs the other workouts).
export function baseXp(w: Pick<XpWorkout, 'setsLogged' | 'totalVolumeKg'>): XpAward {
  const sets = Number.isFinite(w.setsLogged) ? Math.max(0, Math.floor(w.setsLogged)) : 0;
  if (sets === 0) return { xp: 0, parts: [] };
  const kg = Number.isFinite(w.totalVolumeKg) ? Math.max(0, w.totalVolumeKg) : 0;
  const parts: XpPart[] = [{ key: 'complete', xp: XP_COMPLETE }];
  parts.push({ key: 'sets', xp: XP_PER_SET * Math.min(sets, XP_SET_CAP), n: sets });
  const volXp = Math.min(XP_VOLUME_CAP, Math.floor(kg / XP_VOLUME_KG_PER_XP));
  if (volXp > 0) parts.push({ key: 'volume', xp: volXp, kg });
  return { xp: parts.reduce((s, p) => s + p.xp, 0), parts };
}

// ---------------------------------------------------------------------------
// Weeks (Sun–Sat, like History) from a bare YYYY-MM-DD, no time zones
// ---------------------------------------------------------------------------

export function weekIndex(dateStr: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr ?? '');
  if (!m) return null;
  const day = Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000;
  if (!Number.isFinite(day)) return null;
  // 1970-01-04 (day 3) was a Sunday.
  return Math.floor((day + 4) / 7);
}

// Consecutive weeks with a workout, ending at `today`'s week, or at last
// week while this week has none yet (the streak is still alive until a whole
// week passes empty).
export function currentStreakWeeks(weeks: ReadonlySet<number>, todayYmd: string): number {
  let w = weekIndex(todayYmd);
  if (w === null) return 0;
  if (!weeks.has(w)) w -= 1;
  let n = 0;
  while (weeks.has(w)) { n += 1; w -= 1; }
  return n;
}

// ---------------------------------------------------------------------------
// Levels
// ---------------------------------------------------------------------------

export const LEVEL_1_XP = 250;     // XP from level 1 to 2
export const LEVEL_XP_GROWTH = 1.12;
export const MAX_XP_LEVEL = 200;

// XP needed to go from `level` to `level + 1`: 250, 280, 310, 350, 390, …
export function levelSizeXp(level: number): number {
  const lvl = Math.max(1, Math.floor(level));
  return Math.round((LEVEL_1_XP * Math.pow(LEVEL_XP_GROWTH, lvl - 1)) / 10) * 10;
}

export interface LevelState {
  totalXp: number;
  level: number;      // 1-based
  intoLevel: number;  // XP earned inside this level
  levelSize: number;  // XP this level takes
  progress: number;   // 0..1
}

export function levelState(totalXp: number): LevelState {
  const total = Number.isFinite(totalXp) && totalXp > 0 ? Math.floor(totalXp) : 0;
  let level = 1;
  let start = 0;
  let size = levelSizeXp(1);
  while (total - start >= size && level < MAX_XP_LEVEL) {
    start += size;
    level += 1;
    size = levelSizeXp(level);
  }
  const into = total - start;
  return { totalXp: total, level, intoLevel: into, levelSize: size, progress: Math.min(1, into / size) };
}

// Ranks: a badge colour per band of levels.
export type Rank = 'bronze' | 'silver' | 'gold' | 'platinum' | 'diamond' | 'legend';
const RANKS: readonly { from: number; rank: Rank }[] = [
  { from: 30, rank: 'legend' },
  { from: 20, rank: 'diamond' },
  { from: 15, rank: 'platinum' },
  { from: 10, rank: 'gold' },
  { from: 5, rank: 'silver' },
  { from: 1, rank: 'bronze' },
];
export function rankFor(level: number): Rank {
  return (RANKS.find((r) => level >= r.from) ?? RANKS[RANKS.length - 1]).rank;
}

// ---------------------------------------------------------------------------
// A user's whole history
// ---------------------------------------------------------------------------

export interface XpSummary {
  totalXp: number;
  level: LevelState;
  workouts: number;      // completed workouts that scored (≥ 1 logged set)
  streakWeeks: number;   // current weekly streak
  // The workout the screen is about (the one just finished), when asked for.
  focus: { id: string; award: XpAward; before: LevelState } | null;
}

// Workouts are scored in date order (ties keep the given order). The streak
// bonus goes to the FIRST scoring workout of each week, for the run of
// consecutive weeks it extends: week 1 of a streak gets 10, week 4 gets 40.
export function computeXpSummary(
  workouts: readonly XpWorkout[],
  opts: { todayYmd: string; focusId?: string | null },
): XpSummary {
  const ordered = workouts
    .map((w, i) => ({ w, i, week: weekIndex(w.date) }))
    .sort((a, b) => (a.w.date.slice(0, 10) < b.w.date.slice(0, 10) ? -1 : a.w.date.slice(0, 10) > b.w.date.slice(0, 10) ? 1 : a.i - b.i));

  const weeks = new Set<number>();
  let total = 0;
  let count = 0;
  let focus: XpSummary['focus'] = null;

  for (const { w, week } of ordered) {
    const award = baseXp(w);
    if (award.xp > 0 && week !== null && !weeks.has(week)) {
      weeks.add(week);
      let run = 0;
      for (let k = week; weeks.has(k); k -= 1) run += 1;
      const bonus = XP_STREAK_PER_WEEK * Math.min(run, XP_STREAK_CAP_WEEKS);
      award.parts.push({ key: 'streak', xp: bonus, weeks: run });
      award.xp += bonus;
    }
    if (award.xp > 0) count += 1;
    if (opts.focusId && w.id === opts.focusId) {
      focus = { id: w.id, award, before: levelState(total) };
    }
    total += award.xp;
  }

  return {
    totalXp: total,
    level: levelState(total),
    workouts: count,
    streakWeeks: currentStreakWeeks(weeks, opts.todayYmd),
    focus,
  };
}
