// Muscle recovery for the My Body tab: how rested each of the 11 muscle
// groups is right now, from the sets logged on it in the last few days.
//
// Model (deliberately simple, so the numbers can be explained in one line):
//   - each workout's logged sets on a group need time to recover, by the
//     group's size and how hard the session was (RECOVERY_HOURS below):
//       hours = min + (max − min) × clamp((sets − 2) / 4, 0, 1)
//     so 2 sets or fewer is a light session and 6 or more a hard one;
//   - a session's recovery = elapsed / needed × 100, capped at 100;
//   - a group's recovery = its least-recovered recent session
//     (untrained = 100 %), and its hours to fresh the longest wait left;
//   - overall = the average of the 11 groups.
// The clock starts when the workout STARTED (its startedAt, the Workout
// doc's createdAt), never when it ended; without one, noon of its date.
//
// Import-free (type imports are erased) so `node --test` can load it.

import type { BodyWorkout, MuscleGroupId, MuscleTarget } from './workout-body';

// The owner's guideline:
//   small groups (biceps, triceps, forearms, calves, abs, shoulders):
//     24 h after a light session, up to 48 h after a hard one;
//   large upper groups (chest, back): 48 h light, up to 72 h hard;
//   lower body (quads, hamstrings, glutes): 48 h light, up to 72 h hard
//     (a heavy lower-body day gets the full 72 h).
const SMALL = { min: 24, max: 48 };
const LARGE_UPPER = { min: 48, max: 72 };
const LOWER = { min: 48, max: 72 };
export const RECOVERY_HOURS: Record<MuscleGroupId, { min: number; max: number }> = {
  biceps: SMALL, triceps: SMALL, forearms: SMALL, calves: SMALL, abs: SMALL, shoulders: SMALL,
  chest: LARGE_UPPER, back: LARGE_UPPER,
  quads: LOWER, hamstrings: LOWER, glutes: LOWER,
};
export const LIGHT_SETS = 2;   // this many sets or fewer: the group's min hours
export const HARD_SETS = 6;    // this many or more: its max hours

// Days of workouts to fetch: the longest wait, plus a day for time zones.
export const RECOVERY_DAYS = Math.ceil(Math.max(...Object.values(RECOVERY_HOURS).map((h) => h.max)) / 24) + 1;

const HOUR = 3600_000;

export interface RecoveryWorkout extends BodyWorkout {
  startedAt?: string | null;
}

export interface GroupRecovery {
  pct: number;              // 0–100, whole number
  hoursLeft: number;        // whole hours until 100 %, 0 when fresh
  lastAt: number | null;    // ms, the latest session that trained it
}

export function hoursNeeded(group: MuscleGroupId, sets: number): number {
  const { min, max } = RECOVERY_HOURS[group];
  const k = Math.min(1, Math.max(0, (sets - LIGHT_SETS) / (HARD_SETS - LIGHT_SETS)));
  return min + (max - min) * k;
}

// ms timestamp of a workout's start: startedAt when it parses, else noon
// local of its YYYY-MM-DD date.
export function workoutTime(w: { date: string; startedAt?: string | null }): number {
  if (w.startedAt) {
    const t = Date.parse(w.startedAt);
    if (Number.isFinite(t)) return t;
  }
  const [y, m, d] = w.date.slice(0, 10).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12).getTime();
}

const isLogged = (s: { reps?: number | null; seconds?: number | null }) =>
  (s.reps ?? 0) > 0 || (s.seconds ?? 0) > 0;

export function computeRecovery(
  workouts: RecoveryWorkout[],
  lookup: (exerciseId: string) => MuscleTarget | null,
  groups: readonly MuscleGroupId[],
  now: number,
): Record<MuscleGroupId, GroupRecovery> {
  const out = {} as Record<MuscleGroupId, GroupRecovery>;
  for (const g of groups) out[g] = { pct: 100, hoursLeft: 0, lastAt: null };

  for (const w of workouts) {
    const at = workoutTime(w);
    const perGroup = new Map<MuscleGroupId, number>();
    for (const ex of w.exercises) {
      const n = ex.sets.filter(isLogged).length;
      if (!n) continue;
      const t = lookup(ex.exerciseId);
      if (!t || !(t.group in out)) continue;
      perGroup.set(t.group, (perGroup.get(t.group) ?? 0) + n);
    }
    const elapsed = Math.max(0, (now - at) / HOUR);
    for (const [g, sets] of perGroup) {
      const need = hoursNeeded(g, sets);
      const pct = Math.min(100, Math.floor((elapsed / need) * 100));
      const left = Math.max(0, Math.ceil(need - elapsed));
      const r = out[g];
      r.pct = Math.min(r.pct, pct);
      r.hoursLeft = Math.max(r.hoursLeft, left);
      r.lastAt = r.lastAt === null ? at : Math.max(r.lastAt, at);
    }
  }
  return out;
}

export function overallRecovery(rec: Record<MuscleGroupId, GroupRecovery>): number {
  const v = Object.values(rec);
  return v.length ? Math.round(v.reduce((s, r) => s + r.pct, 0) / v.length) : 100;
}

// The recovery ring's tint: red while under half recovered, amber up to
// 85 %, green after that.
export function ringColor(pct: number): string {
  if (pct < 50) return '#f43f5e';   // rose-500
  if (pct < 85) return '#f59e0b';   // amber-500
  return '#10b981';                 // emerald-500
}

// Sample recovery for the sample-week toggle: a believable last few days
// relative to `now` ([hours ago, exercise id, sets]).
const DEMO_RECENT: [number, string, number][] = [
  [6, 'bench-press', 4], [6, 'incline-dumbbell-press', 3], [6, 'tricep-pushdown', 3],
  [30, 'squat', 4], [30, 'leg-press', 3], [30, 'leg-curl', 3], [30, 'hip-thrust', 2],
  [54, 'pull-up', 4], [54, 'bent-over-row', 3], [54, 'barbell-curl', 3],
  [78, 'overhead-press', 3], [78, 'dumbbell-lateral-raise', 3], [78, 'hanging-leg-raise', 2],
];

export function demoRecent(now: number): RecoveryWorkout[] {
  const by = new Map<number, RecoveryWorkout>();
  for (const [ago, exerciseId, n] of DEMO_RECENT) {
    let w = by.get(ago);
    if (!w) {
      const at = new Date(now - ago * HOUR);
      const ymd = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
      w = { id: `demo-r${ago}`, date: ymd, startedAt: at.toISOString(), workoutName: 'Sample', exercises: [] };
      by.set(ago, w);
    }
    w.exercises.push({ exerciseId, sets: Array.from({ length: n }, () => ({ kg: 20, reps: 10, seconds: null })) });
  }
  return [...by.values()];
}
