import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  MUSCLE_GROUPS,
  MAPPED_EXERCISE_IDS,
  TARGET_MIN,
  muscleTargetFor,
  isLoggedSet,
  statusFor,
  summarizeWeek,
  planCatchUpWorkout,
  demoWeek,
  type GeneratorCandidate,
} from '../workout-body.ts';

const lookup = (id: string) => muscleTargetFor(id);
const candidates: GeneratorCandidate[] = MAPPED_EXERCISE_IDS.map((id) => ({ id, ...muscleTargetFor(id)! }));

test('there are the 11 muscle groups, in the listed order', () => {
  assert.deepEqual(MUSCLE_GROUPS.map((g) => g.id), [
    'shoulders', 'chest', 'back', 'biceps', 'triceps', 'forearms',
    'abs', 'glutes', 'quads', 'hamstrings', 'calves',
  ]);
});

test('every mapped id is a real library exercise', () => {
  // The library imports through the @/ alias, so node --test can't load it;
  // its ids are plain `id: '…'` lines, which is enough to catch a typo.
  const src = readFileSync(new URL('../../data/exercise-library.ts', import.meta.url), 'utf8');
  for (const id of MAPPED_EXERCISE_IDS) {
    assert.ok(src.includes(`id: '${id}'`), `${id} is not in exercise-library.ts`);
  }
});

test('an unmapped exercise falls back to its first big muscle category', () => {
  assert.deepEqual(muscleTargetFor('custom-x', ['push', 'triceps', 'chest']), { group: 'chest', sub: null });
  assert.equal(muscleTargetFor('custom-y', ['full-body']), null);
  assert.deepEqual(muscleTargetFor('incline-bench-press', ['triceps']), { group: 'chest', sub: 'upper' });
});

test('a set counts once it has reps or seconds', () => {
  assert.equal(isLoggedSet({ kg: 60, reps: null, seconds: null }), false);
  assert.equal(isLoggedSet({ kg: 60, reps: 8, seconds: null }), true);
  assert.equal(isLoggedSet({ kg: null, reps: null, seconds: 30 }), true);
});

test('status bands around the 11–20 target', () => {
  assert.deepEqual([0, 3, 10, 11, 20, 21].map(statusFor), ['none', 'low', 'close', 'target', 'target', 'over']);
});

test('summarizeWeek counts sets per group, sub-muscle and exercise', () => {
  const s = summarizeWeek([
    { id: 'a', date: '2026-12-07', exercises: [
      { exerciseId: 'bench-press', sets: [{ reps: 8 }, { reps: 8 }, { reps: null, kg: 80 }] },
      { exerciseId: 'dumbbell-lateral-raise', sets: [{ reps: 12 }] },
    ] },
    { id: 'b', date: '2026-12-09T10:00:00.000Z', exercises: [
      { exerciseId: 'bench-press', sets: [{ reps: 5 }] },
    ] },
  ], lookup);
  assert.equal(s.chest.sets, 3);
  assert.equal(s.chest.subs.middle, 3);
  assert.deepEqual(s.chest.exercises, [{ exerciseId: 'bench-press', sub: 'middle', sets: 3, days: ['2026-12-07', '2026-12-09'] }]);
  assert.equal(s.shoulders.subs.side, 1);
  assert.equal(s.back.sets, 0);
});

test('the catch-up plan goes biggest gap first and stays in budget', () => {
  const week = summarizeWeek(demoWeek('2026-12-06'), lookup);
  const plan = planCatchUpWorkout(week, candidates, { budget: 18, seed: 7 });
  const total = plan.exercises.reduce((n, e) => n + e.sets, 0);
  assert.ok(total <= 18);
  // Forearms and calves have nothing logged in the sample week.
  assert.deepEqual(plan.groups.slice(0, 2).map((g) => g.group), ['forearms', 'calves']);
  for (const g of plan.groups) assert.ok(week[g.group].sets < TARGET_MIN);
  for (const e of plan.exercises) assert.ok(e.sets >= 1 && e.sets <= 4);
  assert.equal(new Set(plan.exercises.map((e) => e.exerciseId)).size, plan.exercises.length);
});

test('the plan picks the least-trained sub-muscle first', () => {
  const week = summarizeWeek([{ id: 'a', date: '2026-12-07', exercises: [
    { exerciseId: 'dumbbell-lateral-raise', sets: [{ reps: 12 }, { reps: 12 }, { reps: 12 }] },
    { exerciseId: 'overhead-press', sets: [{ reps: 8 }, { reps: 8 }] },
  ] }], lookup);
  const plan = planCatchUpWorkout(week, candidates, { budget: 200, seed: 3 });
  const shoulders = plan.exercises.filter((e) => e.group === 'shoulders');
  assert.equal(shoulders[0].sub, 'rear');
});

test('nothing under target → empty plan', () => {
  const full = summarizeWeek([], lookup);
  for (const g of MUSCLE_GROUPS) full[g.id].sets = 12;
  assert.deepEqual(planCatchUpWorkout(full, candidates).exercises, []);
});

test('demoWeek lands on the given week', () => {
  const w = demoWeek('2026-12-06');
  assert.equal(w[0].date, '2026-12-06');
  assert.ok(w.every((x) => x.date >= '2026-12-06' && x.date <= '2026-12-12'));
});

test('the generator leaves out groups under 85 % recovered, whatever their gap', () => {
  const week = summarizeWeek([], lookup);   // every group 11 sets short
  const plan = planCatchUpWorkout(week, candidates, {
    budget: 24, seed: 3, recovery: { chest: 40, quads: 84, back: 85 },
  });
  const planned = new Set(plan.exercises.map((e) => e.group));
  assert.ok(!planned.has('chest') && !planned.has('quads'));
  assert.ok(planned.has('back'), '85 % is ready');
  assert.deepEqual([...plan.recovering].sort(), ['chest', 'quads']);
});

test('eligible groups keep their order by set gap', () => {
  const week = summarizeWeek([
    { id: 'a', date: '2026-12-07', exercises: [{ exerciseId: 'bench-press', sets: Array.from({ length: 2 }, () => ({ reps: 8 })) }] },
  ], lookup);
  // chest has the smallest gap (9); with shoulders resting the first
  // planned group is the next with a full gap of 11.
  const plan = planCatchUpWorkout(week, candidates, { budget: 24, seed: 1, recovery: { shoulders: 10 } });
  assert.equal(plan.groups[0].group, 'back');
  assert.ok(!plan.groups.some((g) => g.group === 'shoulders'));
  assert.ok(plan.groups.findIndex((g) => g.group === 'chest') === -1 || plan.groups.findIndex((g) => g.group === 'chest') > 0);
});

test('every under-target group recovering: an empty plan that says so', () => {
  const week = summarizeWeek([], lookup);
  const all = Object.fromEntries(MUSCLE_GROUPS.map((g) => [g.id, 20]));
  const plan = planCatchUpWorkout(week, candidates, { recovery: all });
  assert.equal(plan.exercises.length, 0);
  assert.equal(plan.recovering.length, MUSCLE_GROUPS.length);
});

test('without recovery data every group counts as fresh', () => {
  const week = summarizeWeek([], lookup);
  assert.deepEqual(planCatchUpWorkout(week, candidates, { budget: 24, seed: 3 }).recovering, []);
});
