import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  baseXp,
  computeXpSummary,
  currentStreakWeeks,
  levelSizeXp,
  levelState,
  rankFor,
  weekIndex,
  type XpWorkout,
} from '../workout-xp.ts';
import { heroFor, heroLabel, bragDuplicatesHero, HERO_THINGS } from '../workout-brag.ts';

const w = (id: string, date: string, setsLogged = 18, totalVolumeKg = 8000): XpWorkout => ({ id, date, setsLogged, totalVolumeKg });

test('an empty workout scores nothing', () => {
  assert.deepEqual(baseXp({ setsLogged: 0, totalVolumeKg: 5000 }), { xp: 0, parts: [] });
});

test('base XP: completion + sets + volume, each capped', () => {
  assert.equal(baseXp({ setsLogged: 18, totalVolumeKg: 8000 }).xp, 50 + 90 + 40);
  assert.equal(baseXp({ setsLogged: 100, totalVolumeKg: 1e9 }).xp, 50 + 200 + 100);
  // Bodyweight/time-only: no volume part.
  const bw = baseXp({ setsLogged: 4, totalVolumeKg: 0 });
  assert.deepEqual(bw.parts.map((p) => p.key), ['complete', 'sets']);
});

test('weeks run Sunday to Saturday', () => {
  assert.equal(weekIndex('2026-12-13'), weekIndex('2026-12-19')); // Sun..Sat
  assert.equal(weekIndex('2026-12-12')! + 1, weekIndex('2026-12-13')); // Sat → Sun
  assert.equal(weekIndex('2026-12-13T10:00:00.000Z'), weekIndex('2026-12-13'));
  assert.equal(weekIndex('nope'), null);
});

test('streak survives an empty current week, not an empty past one', () => {
  const weeks = new Set([weekIndex('2026-11-25')!, weekIndex('2026-12-02')!, weekIndex('2026-12-09')!]);
  assert.equal(currentStreakWeeks(weeks, '2026-12-12'), 3); // this week has one
  assert.equal(currentStreakWeeks(weeks, '2026-12-14'), 3); // new week, none yet
  assert.equal(currentStreakWeeks(weeks, '2026-12-21'), 0); // a whole week passed
});

test('streak bonus goes to the first workout of each consecutive week', () => {
  const s = computeXpSummary(
    [w('a', '2026-11-25'), w('b', '2026-11-26'), w('c', '2026-12-02'), w('d', '2026-12-16')],
    { todayYmd: '2026-12-16', focusId: 'c' },
  );
  const base = 180;
  // a: week 1 (+10), b: same week (none), c: week 2 (+20), d: gap → week 1 (+10)
  assert.equal(s.totalXp, base * 4 + 10 + 20 + 10);
  assert.equal(s.focus?.award.xp, base + 20);
  assert.equal(s.focus?.before.totalXp, base * 2 + 10);
  assert.equal(s.streakWeeks, 1);
  assert.equal(s.workouts, 4);
});

test('scores in date order whatever order they arrive in', () => {
  const a = computeXpSummary([w('a', '2026-12-02'), w('b', '2026-11-25')], { todayYmd: '2026-12-02', focusId: 'a' });
  assert.equal(a.focus?.before.totalXp, 180 + 10);
});

test('levels grow by 12% and the state adds up', () => {
  assert.equal(levelSizeXp(1), 250);
  assert.equal(levelSizeXp(2), 280);
  assert.ok(levelSizeXp(20) > levelSizeXp(19));
  assert.deepEqual(levelState(0), { totalXp: 0, level: 1, intoLevel: 0, levelSize: 250, progress: 0 });
  const s = levelState(250 + 280 + 10);
  assert.equal(s.level, 3);
  assert.equal(s.intoLevel, 10);
  assert.equal(levelState(-5).level, 1);
});

test('ranks by level band', () => {
  assert.equal(rankFor(1), 'bronze');
  assert.equal(rankFor(5), 'silver');
  assert.equal(rankFor(14), 'gold');
  assert.equal(rankFor(31), 'legend');
});

test('every hero is in the catalog and consecutive heroes stay within ×3', () => {
  // A stored 'thing' joke makes heroFor return that catalog entry.
  const kgOf = (id: string) => heroFor(1_000_000, 'x', { v: 1, f: 'thing', t: 0, thing: id, n: 1 })!.kg;
  const kgs = HERO_THINGS.map(kgOf);
  for (let i = 1; i < kgs.length; i++) assert.ok(kgs[i] / kgs[i - 1] < 3, HERO_THINGS[i]);
});

test('hero: count between 1 and 3, stable per seed, none for tiny volumes', () => {
  for (const kg of [5, 50, 700, 17031, 90000]) {
    const h = heroFor(kg, 'seed')!;
    assert.ok(h.count >= 1 && h.count < 3, `${kg} → ${h.thing} ×${h.count}`);
    assert.deepEqual(heroFor(kg, 'seed'), h);
  }
  assert.equal(heroFor(0, 's'), null);
  assert.equal(heroFor(3, 's'), null);
});

test('hero follows a stored thing joke and then hides it', () => {
  const pick = { v: 1, f: 'thing', t: 0, thing: 't-rex', n: 2 };
  const h = heroFor(17031, 's', pick)!;
  assert.equal(h.thing, 't-rex');
  assert.equal(h.count, 2.1);
  assert.equal(bragDuplicatesHero(pick, h), true);
  assert.equal(heroLabel(h, 'en'), '2.1 T-Rexes');
  assert.equal(heroLabel({ ...h, count: 1 }, 'he'), 'טי-רקס');
});
