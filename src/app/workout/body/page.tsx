'use client';

// My Body tab: a body map coloured by how many sets each of the 11
// muscle groups got this week (target 11–20), with a recovery ring on each
// muscle (how rested it is now); a drill-down per group; and a catch-up workout
// generator for the groups under target that leaves still-recovering ones out.
// Counting, mapping and planning live in src/lib/workout-body.ts; recovery in
// src/lib/workout-recovery.ts.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useWorkoutUser } from '@/context/WorkoutUserContext';
import { useWorkoutLanguage } from '@/context/WorkoutLanguageContext';
import { useCustomExercises } from '@/context/WorkoutCustomExercisesContext';
import { useWorkoutSettings } from '@/context/WorkoutSettingsContext';
import { useT } from '@/lib/workout-i18n';
import Header from '@/components/workout/Header';
import BottomNav from '@/components/workout/BottomNav';
import { EXERCISE_LIBRARY, getExerciseById, resolveExerciseId } from '@/data/exercise-library';
import { MERGED_AWAY } from '@/data/exercise-movements';
import { getLocalizedExercise } from '@/lib/exercise-translations';
import { startOfWeek, addDays, toYmd, parseLocalDate } from '@/lib/workout-weeks';
import {
  MUSCLE_GROUPS, MUSCLE_GROUP_IDS, READY_AT, TARGET_MIN, TARGET_MAX, SESSION_SIZES,
  BODY_PLAN_KEY, muscleTargetFor, summarizeWeek, statusFor, planCatchUpWorkout, demoWeek,
  type BodyWorkout, type BodyStatus, type MuscleGroupId, type GeneratorCandidate, type GroupWeek,
} from '@/lib/workout-body';
import {
  RECOVERY_DAYS, computeRecovery, overallRecovery, ringColor, demoRecent,
  type RecoveryWorkout, type GroupRecovery,
} from '@/lib/workout-recovery';
import BodyMap, { preloadBodyMap } from '@/components/workout/BodyMap';

// Start fetching and decoding the diagram as soon as this page's code runs,
// in parallel with the sign-in check and the week's data.
if (typeof window !== 'undefined') preloadBodyMap().catch(() => {});

const STATUS_COLORS: Record<BodyStatus, string> = {
  none: '#8b93a1',
  low: '#f97316',
  close: '#fbbf24',
  target: '#22c55e',
  over: '#ef4444',
};
const STATUSES: BodyStatus[] = ['none', 'low', 'close', 'target', 'over'];

const BAR_MAX = 25;   // the bars' scale, in sets

// A small progress ring, for the overall recovery tile.
function Ring({ pct, color }: { pct: number; color: string }) {
  const r = 9;
  const c = 2 * Math.PI * r;
  return (
    <svg className="body-ring" viewBox="0 0 24 24" aria-hidden>
      <circle cx="12" cy="12" r={r} fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="4" />
      <circle cx="12" cy="12" r={r} fill="none" stroke={color} strokeWidth="4" strokeLinecap="round"
        strokeDasharray={`${(c * pct) / 100} ${c}`} transform="rotate(-90 12 12)" />
    </svg>
  );
}

export default function BodyPage() {
  const router = useRouter();
  const t = useT();
  const { language } = useWorkoutLanguage();
  const { currentUser, isLoading } = useWorkoutUser();
  const { customExercises, ensureLoaded } = useCustomExercises();
  const { bodySex, ensureLoaded: ensureSettings } = useWorkoutSettings();
  const sex = bodySex ?? 'male';

  const [weekStart, setWeekStart] = useState<Date | null>(null);
  const [workouts, setWorkouts] = useState<BodyWorkout[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [sample, setSample] = useState(false);
  const [openGroup, setOpenGroup] = useState<MuscleGroupId | null>(null);
  const [planOpen, setPlanOpen] = useState(false);
  const [budget, setBudget] = useState<number>(18);
  const [seed, setSeed] = useState(1);
  const [recent, setRecent] = useState<RecoveryWorkout[] | null>(null);
  const [now, setNow] = useState(0);

  useEffect(() => {
    if (!isLoading && !currentUser) router.replace('/login?from=/workout/body');
  }, [isLoading, currentUser, router]);

  // Today's week is the viewer's local day, so it's set after mount. The
  // body type comes from the profile menu (workout settings).
  useEffect(() => { setWeekStart(startOfWeek(new Date())); }, []);
  useEffect(() => { ensureLoaded(); }, [ensureLoaded]);
  useEffect(() => { ensureSettings(); }, [ensureSettings]);

  // Recovery is about now, not the week shown: the last RECOVERY_DAYS days
  // up to today (crossing into last week if need be). The clock ticks every
  // five minutes while the page is open.
  useEffect(() => {
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 5 * 60_000);
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => {
    if (!currentUser) return;
    let cancelled = false;
    const today = new Date();
    fetch(`/api/workout/body?from=${toYmd(addDays(today, -RECOVERY_DAYS))}&to=${toYmd(today)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((data: RecoveryWorkout[]) => { if (!cancelled) setRecent(data); })
      .catch(() => { if (!cancelled) setRecent([]); });
    return () => { cancelled = true; };
  }, [currentUser]);

  const weekKey = weekStart ? toYmd(weekStart) : null;
  useEffect(() => {
    if (!weekStart || !currentUser) return;
    let cancelled = false;
    setWorkouts(null);
    setLoadError(false);
    const from = toYmd(weekStart);
    const to = toYmd(addDays(weekStart, 6));
    fetch(`/api/workout/body?from=${from}&to=${to}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((data: BodyWorkout[]) => { if (!cancelled) setWorkouts(data); })
      .catch(() => { if (!cancelled) { setWorkouts([]); setLoadError(true); } });
    return () => { cancelled = true; };
    // weekKey is weekStart as a stable string
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekKey, currentUser]);

  // Built-in + custom definitions, for names and the muscle fallback.
  const lookup = useCallback((id: string) => {
    const rid = resolveExerciseId(id);
    const def = getExerciseById(rid) ?? customExercises.find((c) => c.id === id);
    return muscleTargetFor(MERGED_AWAY[rid] ?? rid, def?.categories ?? []);
  }, [customExercises]);

  const exerciseName = useCallback((id: string) => {
    const def = getExerciseById(id) ?? customExercises.find((c) => c.id === id);
    return def ? getLocalizedExercise(def, language).name : id;
  }, [customExercises, language]);

  const shown = useMemo(() => (sample && weekKey ? demoWeek(weekKey) : (workouts ?? [])), [sample, weekKey, workouts]);
  const week = useMemo(() => summarizeWeek(shown, lookup), [shown, lookup]);
  const totalSets = MUSCLE_GROUPS.reduce((n, g) => n + week[g.id].sets, 0);
  const inRange = MUSCLE_GROUPS.filter((g) => statusFor(week[g.id].sets) === 'target').length;
  const trained = MUSCLE_GROUPS.filter((g) => week[g.id].sets > 0).length;

  const recovery = useMemo<Record<MuscleGroupId, GroupRecovery> | null>(() => {
    if (!now) return null;
    const ws = sample ? demoRecent(now) : recent;
    return ws ? computeRecovery(ws, lookup, MUSCLE_GROUP_IDS, now) : null;
  }, [sample, recent, now, lookup]);
  const overall = recovery ? overallRecovery(recovery) : null;
  const recoveryPct = useMemo(() => {
    if (!recovery) return undefined;
    const c = {} as Record<MuscleGroupId, number>;
    for (const g of MUSCLE_GROUP_IDS) c[g] = recovery[g].pct;
    return c;
  }, [recovery]);
  // Hours until a group reaches READY_AT % (the generator's bar), from its
  // recovery % and hours to 100 %: recovery runs linearly to 100.
  const readyIn = (r: GroupRecovery) =>
    r.pct >= READY_AT || r.pct >= 100 ? 0 : Math.ceil((r.hoursLeft * (READY_AT - r.pct)) / (100 - r.pct));
  const recLine = (r: GroupRecovery) =>
    r.pct >= 100 ? t('body.rec_fresh') : t('body.rec_line').replace('{pct}', String(r.pct)).replace('{h}', String(r.hoursLeft));
  const under = MUSCLE_GROUPS.filter((g) => week[g.id].sets < TARGET_MIN);

  const colors = useMemo(() => {
    const c = {} as Record<MuscleGroupId, string>;
    for (const g of MUSCLE_GROUPS) c[g.id] = STATUS_COLORS[statusFor(week[g.id].sets)];
    return c;
  }, [week]);
  const counts = useMemo(() => {
    const c = {} as Record<MuscleGroupId, number>;
    for (const g of MUSCLE_GROUPS) c[g.id] = week[g.id].sets;
    return c;
  }, [week]);
  // The chips on the muscles: each group's recovery as a ring.
  const rings = useMemo(() => {
    if (!recovery) return null;
    const c = {} as Record<MuscleGroupId, { pct: number; color: string }>;
    for (const g of MUSCLE_GROUP_IDS) c[g] = { pct: recovery[g].pct, color: ringColor(recovery[g].pct) };
    return c;
  }, [recovery]);
  const groupName = useCallback((id: MuscleGroupId) => MUSCLE_GROUPS.find((g) => g.id === id)!.name[language], [language]);
  const labels = useMemo(() => {
    const c = {} as Record<MuscleGroupId, string>;
    for (const g of MUSCLE_GROUPS) c[g.id] = g.name[language];
    return c;
  }, [language]);

  // Generator pool: the visible library, gym exercises first. A group only
  // falls back to calisthenics/mobility moves when it has nothing else.
  const candidates = useMemo<GeneratorCandidate[]>(() => {
    const pool = EXERCISE_LIBRARY
      .filter((e) => !(e.id in MERGED_AWAY))
      .map((e) => ({ e, target: muscleTargetFor(e.id, e.categories) }))
      .filter((x) => x.target);
    const gymGroups = new Set(pool.filter((x) => !x.e.categories.includes('calisthenics')).map((x) => x.target!.group));
    return pool
      .filter((x) => !x.e.categories.includes('calisthenics') || !gymGroups.has(x.target!.group))
      .map((x) => ({ id: x.e.id, group: x.target!.group, sub: x.target!.sub }));
  }, []);

  const plan = useMemo(
    () => planCatchUpWorkout(week, candidates, { budget, seed, recovery: recoveryPct }),
    [week, candidates, budget, seed, recoveryPct],
  );

  const startPlan = () => {
    const payload = {
      name: t('body.plan_name'),
      exercises: plan.exercises.map((e) => ({ exerciseId: e.exerciseId, numSets: e.sets })),
    };
    try { sessionStorage.setItem(BODY_PLAN_KEY, JSON.stringify(payload)); } catch { /* ignore */ }
    router.push('/workout');
  };

  const dayName = (ymd: string) =>
    parseLocalDate(ymd).toLocaleDateString(language === 'he' ? 'he-IL' : 'en-US', { weekday: 'short' });
  const rangeLabel = weekStart
    ? `${weekStart.toLocaleDateString(language === 'he' ? 'he-IL' : 'en-US', { day: 'numeric', month: 'short' })} – ${addDays(weekStart, 6).toLocaleDateString(language === 'he' ? 'he-IL' : 'en-US', { day: 'numeric', month: 'short' })}`
    : '';
  const isThisWeek = weekStart ? toYmd(weekStart) === toYmd(startOfWeek(new Date())) : true;

  if (isLoading || !currentUser) {
    return <main className="workout-main"><div className="loading-spinner" /></main>;
  }

  const open: GroupWeek | null = openGroup ? week[openGroup] : null;
  const openDef = openGroup ? MUSCLE_GROUPS.find((g) => g.id === openGroup)! : null;

  return (
    <main className="workout-main body-page">
      <Header title={t('body.title')} />
      <div className="workout-page">
        <div className="body-top">
          <div className="body-week">
            <button type="button" className="body-icon-btn" aria-label={t('body.prev_week')}
              onClick={() => weekStart && setWeekStart(addDays(weekStart, -7))}>‹</button>
            <div className="body-week-label">
              <strong>{isThisWeek ? t('body.this_week') : rangeLabel}</strong>
              {isThisWeek && <span>{rangeLabel}</span>}
            </div>
            <button type="button" className="body-icon-btn" aria-label={t('body.next_week')} disabled={isThisWeek}
              onClick={() => weekStart && setWeekStart(addDays(weekStart, 7))}>›</button>
          </div>
        </div>

        <section className="body-overview" aria-label={t('body.overview')}>
          <div className="body-stat">
            <strong>{totalSets}</strong>
            <span>{t('body.stat_sets')}</span>
          </div>
          <div className="body-stat">
            <strong>{trained}<small>/{MUSCLE_GROUPS.length}</small></strong>
            <span>{t('body.stat_trained')}</span>
          </div>
          <div className="body-stat">
            <strong style={{ color: inRange ? STATUS_COLORS.target : undefined }}>{inRange}<small>/{MUSCLE_GROUPS.length}</small></strong>
            <span>{t('body.stat_in_range')}</span>
          </div>
          <div className="body-stat body-stat-rec">
            <strong>
              {overall === null ? '—' : <>{overall}<small>%</small></>}
              {overall !== null && <Ring pct={overall} color={ringColor(overall)} />}
            </strong>
            <span>{t('body.stat_recovered')}</span>
          </div>
          <p className="body-overview-hint">{t('body.target_hint')}</p>
        </section>

        {(sample || (workouts && totalSets === 0)) && (
          <div className="body-note">
            <span>{sample ? t('body.sample_on') : loadError ? t('body.load_error') : t('body.empty')}</span>
            <button type="button" onClick={() => setSample(!sample)}>
              {sample ? t('body.sample_off') : t('body.show_sample')}
            </button>
          </div>
        )}

        <BodyMap
          sex={sex}
          colors={colors}
          counts={counts}
          rings={rings}
          ringLabel={t('body.rec_title')}
          labels={labels}
          selected={openGroup}
          onSelect={setOpenGroup}
          frontLabel={t('body.front')}
          sideLabel={t('body.side')}
          backLabel={t('body.back')}
          hint={t('body.drag_hint')}
        />

        <div className="body-key">
          <b>{t('body.key_sets')}</b>
          {STATUSES.map((s) => (
            <span key={s}><i style={{ background: STATUS_COLORS[s] }} />{t(`body.status.${s}`)}</span>
          ))}
        </div>
        <div className="body-key">
          <b>{t('body.key_rings')}</b>
          {[30, 70, 100].map((p) => (
            <span key={p}><Ring pct={p} color={ringColor(p)} />{t(p < 50 ? 'body.rec_key_low' : p < 85 ? 'body.rec_key_mid' : 'body.rec_key_high')}</span>
          ))}
          <p className="body-key-hint">{t('body.rec_hint')}</p>
        </div>

        {(() => {
          // Every under-target group still recovering: say so, no empty plan.
          const allResting = under.length > 0 && plan.exercises.length === 0 && plan.recovering.length > 0;
          const nextReady = allResting && recovery
            ? plan.recovering.reduce((a, g) => (recovery[g].hoursLeft < recovery[a].hoursLeft ? g : a))
            : null;
          return (
            <button type="button" className="body-generate" disabled={under.length === 0 || allResting || (workouts === null && !sample)}
              onClick={() => { setSeed(Date.now() % 100000); setPlanOpen(true); }}>
              <strong>{allResting ? t('body.all_resting') : under.length ? t('body.generate') : t('body.all_good')}</strong>
              {allResting && nextReady && recovery ? (
                <span>{t('body.next_ready').replace('{name}', groupName(nextReady)).replace('{h}', String(readyIn(recovery[nextReady])))}</span>
              ) : under.length > 0 && (
                <span>
                  {t('body.generate_sub').replace('{n}', String(under.length))}
                  {plan.recovering.length > 0 && ` · ${t('body.n_resting').replace('{n}', String(plan.recovering.length))}`}
                </span>
              )}
            </button>
          );
        })()}

        <ul className="body-grid">
          {MUSCLE_GROUPS.map((g) => {
            const n = week[g.id].sets;
            const st = statusFor(n);
            return (
              <li key={g.id}>
                <button type="button" className="body-cube" style={{ '--st': STATUS_COLORS[st] } as React.CSSProperties}
                  onClick={() => setOpenGroup(g.id)} aria-label={`${g.name[language]}: ${t('body.sets_n').replace('{n}', String(n))}`}>
                  <span className="body-cube-name">{g.name[language]}</span>
                  <span className="body-cube-n">{n}<small>{t('body.sets_short')}</small></span>
                  <span className="body-cube-status">{t(`body.status.${st}`)}</span>
                  {recovery && (
                    <span className="body-cube-rec">
                      <Ring pct={recovery[g.id].pct} color={ringColor(recovery[g.id].pct)} />{recLine(recovery[g.id])}
                    </span>
                  )}
                  <span className="body-row-bar">
                    <span className="body-band" style={{ insetInlineStart: `${(TARGET_MIN / BAR_MAX) * 100}%`, width: `${((TARGET_MAX - TARGET_MIN + 1) / BAR_MAX) * 100}%` }} />
                    <span className="body-fill" style={{ width: `${Math.min(n, BAR_MAX) / BAR_MAX * 100}%`, background: STATUS_COLORS[st] }} />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {open && openDef && (
        <div className="body-sheet-backdrop" onClick={() => setOpenGroup(null)}>
          <section className="body-sheet" role="dialog" aria-label={openDef.name[language]} onClick={(e) => e.stopPropagation()}>
            <header>
              <div>
                <h2>{openDef.name[language]}</h2>
                <p style={{ color: STATUS_COLORS[statusFor(open.sets)] }}>
                  {t('body.sets_n').replace('{n}', String(open.sets))} · {t(`body.status.${statusFor(open.sets)}`)}
                </p>
              </div>
              <button type="button" className="body-icon-btn" aria-label={t('body.close')} onClick={() => setOpenGroup(null)}>✕</button>
            </header>
            <div className="body-sheet-bar">
              <span className="body-band" style={{ insetInlineStart: `${(TARGET_MIN / BAR_MAX) * 100}%`, width: `${((TARGET_MAX - TARGET_MIN + 1) / BAR_MAX) * 100}%` }} />
              <span className="body-fill" style={{ width: `${Math.min(open.sets, BAR_MAX) / BAR_MAX * 100}%`, background: STATUS_COLORS[statusFor(open.sets)] }} />
              <span className="body-tick" style={{ insetInlineStart: `${(TARGET_MIN / BAR_MAX) * 100}%` }}>{TARGET_MIN}</span>
              <span className="body-tick" style={{ insetInlineStart: `${((TARGET_MAX + 1) / BAR_MAX) * 100}%` }}>{TARGET_MAX}</span>
            </div>

            {recovery && openGroup && (
              <>
                <h3>{t('body.rec_title')}<span style={{ color: ringColor(recovery[openGroup].pct) }}>{recovery[openGroup].pct}%</span></h3>
                <div className="body-rec-bar">
                  <span style={{ width: `${recovery[openGroup].pct}%`, background: ringColor(recovery[openGroup].pct) }} />
                </div>
                <p className="body-muted">
                  {recLine(recovery[openGroup])}
                  {recovery[openGroup].pct < READY_AT && <> · {t('body.rec_skip')}</>}
                </p>
              </>
            )}

            <h3>{t('body.sub_muscles')}</h3>
            {openDef.subs.length > 0 ? (
              <ul className="body-subs">
                {openDef.subs.map((s) => {
                  const n = open.subs[s.id] ?? 0;
                  const max = Math.max(...Object.values(open.subs), 1);
                  return (
                    <li key={s.id}>
                      <span>{s.name[language]}</span>
                      <span className="body-sub-bar"><span style={{ width: `${(n / max) * 100}%` }} /></span>
                      <b>{n}</b>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="body-muted">{openDef.note?.[language] ?? openDef.name[language]}</p>
            )}

            <h3>{t('body.exercises_week')}</h3>
            {open.exercises.length === 0 ? (
              <p className="body-muted">{t('body.no_exercises')}</p>
            ) : (
              <ul className="body-ex">
                {open.exercises.map((e) => (
                  <li key={e.exerciseId}>
                    <span>{exerciseName(e.exerciseId)}<small>{e.days.map(dayName).join(' · ')}</small></span>
                    <b>{e.sets}</b>
                  </li>
                ))}
              </ul>
            )}

            <details className="body-lib">
              <summary>{t('body.library')} ({candidatesFor(openDef.id).length})</summary>
              <ul>
                {candidatesFor(openDef.id).map((e) => (
                  <li key={e.id}>
                    <Link href={`/workout/exercises/${e.id}`}>{exerciseName(e.id)}</Link>
                    {e.sub && <small>{openDef.subs.find((s) => s.id === e.sub)?.name[language]}</small>}
                  </li>
                ))}
              </ul>
            </details>
          </section>
        </div>
      )}

      {planOpen && (
        <div className="body-sheet-backdrop" onClick={() => setPlanOpen(false)}>
          <section className="body-sheet" role="dialog" aria-label={t('body.plan_title')} onClick={(e) => e.stopPropagation()}>
            <header>
              <div>
                <h2>{t('body.plan_title')}</h2>
                <p>{t('body.sets_n').replace('{n}', String(plan.exercises.reduce((n, e) => n + e.sets, 0)))}</p>
              </div>
              <button type="button" className="body-icon-btn" aria-label={t('body.close')} onClick={() => setPlanOpen(false)}>✕</button>
            </header>
            <div className="body-size">
              <span>{t('body.plan_size')}</span>
              {SESSION_SIZES.map((n) => (
                <button key={n} type="button" className={budget === n ? 'active' : ''} onClick={() => setBudget(n)}>{n}</button>
              ))}
            </div>
            {plan.groups.map((g) => (
              <div key={g.group} className="body-plan-group">
                <h3>
                  {groupName(g.group)}
                  <span>{g.before} → <b style={{ color: STATUS_COLORS[statusFor(g.after)] }}>{g.after}</b></span>
                </h3>
                <ul className="body-ex">
                  {plan.exercises.filter((e) => e.group === g.group).map((e) => (
                    <li key={e.exerciseId}>
                      <span>{exerciseName(e.exerciseId)}
                        {e.sub && <small>{MUSCLE_GROUPS.find((x) => x.id === g.group)!.subs.find((s) => s.id === e.sub)?.name[language]}</small>}
                      </span>
                      <b>{e.sets}×</b>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            {plan.recovering.length > 0 && (
              <p className="body-muted body-plan-recovering">
                {t('body.plan_recovering').replace('{names}', plan.recovering.map((g) =>
                  t('body.resting_item').replace('{name}', groupName(g)).replace('{h}', String(recovery ? readyIn(recovery[g]) : 0))).join(', '))}
              </p>
            )}
            {plan.leftOver.length > 0 && (
              <p className="body-muted">{t('body.plan_leftover').replace('{names}', plan.leftOver.map(groupName).join(', '))}</p>
            )}
            <div className="body-plan-actions">
              <button type="button" className="body-secondary" onClick={() => setSeed((s) => s + 1)}>{t('body.shuffle')}</button>
              <button type="button" className="body-primary" disabled={plan.exercises.length === 0} onClick={startPlan}>{t('body.start')}</button>
            </div>
          </section>
        </div>
      )}

      <BottomNav />
    </main>
  );

  function candidatesFor(g: MuscleGroupId) {
    return EXERCISE_LIBRARY
      .filter((e) => !(e.id in MERGED_AWAY))
      .map((e) => ({ id: e.id, ...muscleTargetFor(e.id, e.categories) }))
      .filter((e) => e.group === g) as GeneratorCandidate[];
  }
}
