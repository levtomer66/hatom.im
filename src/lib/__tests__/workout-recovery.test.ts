import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MUSCLE_GROUP_IDS, muscleTargetFor, type MuscleGroupId } from '../workout-body.ts';
import {
  hoursNeeded,
  workoutTime,
  computeRecovery,
  overallRecovery,
  ringColor,
  demoRecent,
  type RecoveryWorkout,
} from '../workout-recovery.ts';

const H = 3600_000;
const NOW = Date.UTC(2026, 11, 12, 18, 0);
const lookup = (id: string) => muscleTargetFor(id);
const sets = (n: number, reps = 10) => Array.from({ length: n }, () => ({ kg: 50, reps, seconds: null }));
const at = (hoursAgo: number) => new Date(NOW - hoursAgo * H).toISOString();
const w = (hoursAgo: number, ...ex: [string, number][]): RecoveryWorkout => ({
  id: `w${hoursAgo}`,
  date: at(hoursAgo).slice(0, 10),
  startedAt: at(hoursAgo),
  exercises: ex.map(([exerciseId, n]) => ({ exerciseId, sets: sets(n) })),
});
const rec = (ws: RecoveryWorkout[]) => computeRecovery(ws, lookup, MUSCLE_GROUP_IDS, NOW);

test('small groups: 24 h light, up to 48 h hard', () => {
  assert.equal(hoursNeeded('biceps', 1), 24);
  assert.equal(hoursNeeded('biceps', 2), 24);
  assert.equal(hoursNeeded('biceps', 4), 36);
  assert.equal(hoursNeeded('biceps', 6), 48);
  assert.equal(hoursNeeded('biceps', 12), 48);
  for (const g of ['triceps', 'forearms', 'calves', 'abs', 'shoulders'] as const) assert.equal(hoursNeeded(g, 6), 48);
});

test('large upper groups: 48 h light, up to 72 h hard', () => {
  assert.equal(hoursNeeded('chest', 2), 48);
  assert.equal(hoursNeeded('chest', 5), 66);
  assert.equal(hoursNeeded('back', 8), 72);
});

test('lower body: 48 h light, a heavy day the full 72 h', () => {
  assert.equal(hoursNeeded('quads', 1), 48);
  assert.equal(hoursNeeded('hamstrings', 3), 54);
  assert.equal(hoursNeeded('glutes', 10), 72);
});

test('nothing logged: every group is fresh', () => {
  const r = rec([]);
  for (const g of MUSCLE_GROUP_IDS) assert.deepEqual(r[g], { pct: 100, hoursLeft: 0, lastAt: null });
  assert.equal(overallRecovery(r), 100);
});

test('a session recovers linearly over its hours', () => {
  // 4 sets of bench → chest needs 60 h; 30 h later it is half way.
  const r = rec([w(30, ['bench-press', 4])]);
  assert.equal(r.chest.pct, 50);
  assert.equal(r.chest.hoursLeft, 30);
  assert.equal(r.back.pct, 100);
});

test('sets on one group in one workout add up before the hours are worked out', () => {
  // 3 + 3 chest sets = 6 → 72 h; 36 h later: 50 %. 3 sets alone would be 54 h.
  const r = rec([w(36, ['bench-press', 3], ['cable-fly', 3])]);
  assert.equal(r.chest.pct, 50);
});

test('a group is as recovered as its least-recovered session', () => {
  const r = rec([w(70, ['squat', 4]), w(12, ['leg-press', 2])]);
  // squat: 70/60 → 100 %; leg press: 12/48 → 25 %
  assert.equal(r.quads.pct, 25);
  assert.equal(r.quads.hoursLeft, 36);
});

test('fully rested once the hours have passed, and sets without reps do not count', () => {
  const done = rec([w(100, ['bench-press', 10])]);
  assert.equal(done.chest.pct, 100);
  assert.equal(done.chest.hoursLeft, 0);
  const planned: RecoveryWorkout = { ...w(1, ['bench-press', 4]), exercises: [{ exerciseId: 'bench-press', sets: [{ kg: 60, reps: null, seconds: null }] }] };
  assert.equal(rec([planned]).chest.pct, 100);
});

test('a workout in the future (clock skew) counts as just done', () => {
  assert.equal(rec([w(-2, ['bench-press', 4])]).chest.pct, 0);
});

test('the clock runs from the start: started 50 h ago, finished 49 h ago = 50 h', () => {
  // 6 chest sets need 72 h: 50/72 → 69 % (from the finish it would be 68 %).
  const started = { ...w(50, ['bench-press', 6]), updatedAt: at(49), completedAt: at(49) } as RecoveryWorkout;
  const r = rec([started]);
  assert.equal(r.chest.pct, Math.floor((50 / 72) * 100));
  assert.equal(r.chest.hoursLeft, 22);
});

test('workoutTime falls back to noon of the date', () => {
  assert.equal(workoutTime({ date: '2026-12-10', startedAt: null }), new Date(2026, 11, 10, 12).getTime());
  assert.equal(workoutTime({ date: '2026-12-10', startedAt: 'nope' }), new Date(2026, 11, 10, 12).getTime());
  assert.equal(workoutTime({ date: '2026-12-10', startedAt: '2026-12-10T08:00:00.000Z' }), Date.UTC(2026, 11, 10, 8));
});

test('overall is the average of the 11 groups', () => {
  const r = rec([w(0, ['bench-press', 4])]);   // chest 0, the other ten 100
  assert.equal(overallRecovery(r), Math.round(1000 / 11));
});

test('ring tint: red under 50, amber under 85, green after', () => {
  assert.equal(ringColor(0), ringColor(49));
  assert.equal(ringColor(50), ringColor(84));
  assert.equal(ringColor(85), ringColor(100));
  assert.notEqual(ringColor(49), ringColor(50));
  assert.notEqual(ringColor(84), ringColor(85));
});

test('the sample gives a believable mix', () => {
  const r = rec(demoRecent(NOW));
  const pcts = MUSCLE_GROUP_IDS.map((g: MuscleGroupId) => r[g].pct);
  assert.ok(pcts.some((p) => p < 30), 'something just trained');
  assert.ok(pcts.some((p) => p === 100), 'something fresh');
  assert.ok(pcts.some((p) => p > 30 && p < 100), 'something in between');
});
