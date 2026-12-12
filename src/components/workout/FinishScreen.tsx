'use client';

// The full-screen "workout complete" moment shown once after Complete.
//
// Top to bottom: a hero picture of something about as heavy as what you
// lifted ("that's like 2.1 T-Rexes", heroFor in workout-brag.ts), the stat
// tiles (week streak, XP earned, sets), the level card with its animated bar
// (XP from GET /api/workout/xp, derived from history, see workout-xp.ts),
// then the joke, unlocks, save-as-template and share, as before.
//
// Pictures live in public/workout/heroes/<thing>.webp and
// public/workout/ranks/<rank>.webp; prompts in
// docs/workout-finish-hero-prompts.md. Until a file exists the slot shows the
// emoji / a CSS badge instead (onError), so the screen ships without art.

import React, { useEffect, useMemo, useState } from 'react';
import type { Workout } from '@/types/workout';
import { useT, formatDate, getLocalizedTemplateName, type TranslationKey } from '@/lib/workout-i18n';
import { useWorkoutLanguage } from '@/context/WorkoutLanguageContext';
import { useWorkoutUnit } from '@/context/WorkoutUnitContext';
import { computeWorkoutStats } from '@/lib/workout-stats';
import { formatVolume } from '@/lib/weight';
import { bragLine, heroFor, heroLabel, bragDuplicatesHero } from '@/lib/workout-brag';
import { exerciseNameFor } from '@/lib/workout-brag-names';
import { kgToMeters, formatMeters } from '@/lib/workout-car';
import { rankFor, type XpSummary, type XpPart, type LevelState } from '@/lib/workout-xp';
import { toYmd } from '@/lib/workout-weeks';
import IncludeSetsToggle from '@/components/workout/IncludeSetsToggle';

export interface FinishUnlock { exerciseName: string; stepName: string }

export default function FinishScreen({
  workout,
  unlocks = [],
  canSaveAsTemplate = false,
  onSaveAsTemplate,
  onClose,
}: {
  workout: Workout;
  unlocks?: FinishUnlock[];
  // Freestyle workouts: offer to keep the session as a reusable template.
  canSaveAsTemplate?: boolean;
  onSaveAsTemplate?: (name: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const t = useT();
  const { language } = useWorkoutLanguage();
  const { unit } = useWorkoutUnit();
  const [shareState, setShareState] = useState<'idle' | 'sharing' | 'shared'>('idle');
  const [includeSets, setIncludeSets] = useState(true);
  const [saveName, setSaveName] = useState('');
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  // Latched at mount: a successful save stamps templateId onto the summary
  // workout, which flips `canSaveAsTemplate` false — without the latch the
  // card would unmount before "Saved ✓" ever rendered.
  const [showSave] = useState(canSaveAsTemplate);
  const [xp, setXp] = useState<XpSummary | null>(null);
  const [xpFailed, setXpFailed] = useState(false);

  // The workout is already saved as completed when this mounts, so the
  // server's XP includes it.
  useEffect(() => {
    let alive = true;
    const qs = new URLSearchParams({ today: toYmd(new Date()), workoutId: workout.id });
    fetch(`/api/workout/xp?${qs}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((data: XpSummary) => { if (alive) setXp(data); })
      .catch(() => { if (alive) setXpFailed(true); });
    return () => { alive = false; };
  }, [workout.id]);

  // No scrolling the page underneath while the screen is up.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  const saveAsTemplate = async () => {
    if (!onSaveAsTemplate || saveState === 'saving' || saveState === 'saved') return;
    if (!saveName.trim()) return;
    setSaveState('saving');
    const ok = await onSaveAsTemplate(saveName);
    setSaveState(ok ? 'saved' : 'error');
  };

  const shareToFeed = async () => {
    if (shareState !== 'idle') return;
    setShareState('sharing');
    try {
      const res = await fetch('/api/workout/feed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workoutId: workout.id, includeSets }),
      });
      // 409 = already shared → still a success from the user's point of view.
      setShareState(res.ok || res.status === 409 ? 'shared' : 'idle');
    } catch (error) {
      console.error('Error sharing to feed:', error);
      setShareState('idle');
    }
  };

  const stats = useMemo(() => computeWorkoutStats(workout), [workout]);
  const hero = useMemo(
    () => heroFor(stats.totalVolumeKg, workout.id, workout.brag),
    [stats.totalVolumeKg, workout.id, workout.brag]
  );
  // The finish-workout joke the server picked on completion (seeded
  // fallback when it couldn't, e.g. offline). Skipped when it would just
  // repeat the hero's object.
  const brag = useMemo(
    () => bragDuplicatesHero(workout.brag, hero)
      ? null
      : bragLine(workout.brag, stats.totalVolumeKg, workout.id, language, exerciseNameFor(language)),
    [workout.brag, hero, stats.totalVolumeKg, language, workout.id]
  );

  const award = xp?.focus?.award ?? null;
  const before = xp?.focus?.before ?? null;
  const leveledUp = !!(xp && before && xp.level.level > before.level);

  return (
    <div className="wf-screen" role="dialog" aria-modal="true" aria-labelledby="wf-title">
      <Confetti />
      <div className="wf-inner">
        <button className="wf-close" onClick={onClose} aria-label={t('generic.close')}>✕</button>

        <h2 id="wf-title" className="wf-title">{t('workout.summary.title')}</h2>
        <div className="wf-subtitle">
          {getLocalizedTemplateName(workout.workoutName, language)} ·{' '}
          {formatDate(workout.date, language, { weekday: 'long', month: 'short', day: 'numeric' })}
        </div>

        <div className="wf-hero">
          <div className="wf-hero-glow" aria-hidden="true" />
          <HeroPicture
            src={`/workout/heroes/${hero ? hero.thing : 'bodyweight'}.webp`}
            emoji={hero ? hero.emoji : '⏱️'}
          />
        </div>

        {hero ? (
          <div className="wf-compare" role="status">
            <div className="wf-lifted">{t('finish.lifted').replace('{v}', formatVolume(stats.totalVolumeKg, unit))}</div>
            <div className="wf-like">{t('finish.thats_like')}</div>
            <div className="wf-like-value">{heroLabel(hero, language)}</div>
          </div>
        ) : stats.setsLogged > 0 ? (
          <div className="wf-compare" role="status">
            <div className="wf-like-value">{t('finish.bodyweight')}</div>
          </div>
        ) : null}

        <div className="wf-tiles">
          <Tile tone="streak" icon="🔥" value={xp ? String(xp.streakWeeks) : '–'} label={t('finish.streak')} />
          <Tile tone="xp" icon="⚡" value={award ? `+${award.xp}` : '–'} label={t('finish.xp_earned')} />
          <Tile
            tone="sets"
            icon="🏋️"
            value={String(stats.setsLogged)}
            label={t('finish.sets')}
            sub={`${stats.exercisesDone}/${workout.exercises.length} ${t('workout.summary.exercises')}`}
          />
        </div>

        {xp ? (
          <LevelCard now={xp.level} before={before} leveledUp={leveledUp} />
        ) : xpFailed ? (
          <div className="wf-xp-offline">{t('finish.xp_offline')}</div>
        ) : (
          <div className="wf-level wf-level-loading" aria-hidden="true" />
        )}

        {award && award.parts.length > 0 && (
          <div className="wf-parts">
            {award.parts.map((p) => (
              <span key={p.key} className="wf-part">
                <b>+{p.xp}</b> {partLabel(p, t)}
              </span>
            ))}
          </div>
        )}

        {unlocks.map((u, i) => (
          <div key={i} className="workout-summary-unlock" role="status">
            🔓 <strong>{u.stepName}</strong> {t('workout.summary.unlocked')}
            <span className="workout-summary-unlock-ex"> · {u.exerciseName}</span>
          </div>
        ))}
        {brag && (
          <div className="workout-summary-brag" role="status">
            {brag}
          </div>
        )}

        {showSave && onSaveAsTemplate && (
          <div className="workout-summary-save">
            <div className="workout-summary-save-title">{t('workout.summary.save_title')}</div>
            <div className="workout-summary-save-hint">{t('workout.summary.save_hint')}</div>
            <div className="workout-summary-save-row">
              <input
                type="text"
                className="workout-input"
                placeholder={t('workout.summary.save_placeholder')}
                value={saveName}
                onChange={(e) => { setSaveName(e.target.value); if (saveState === 'error') setSaveState('idle'); }}
                onKeyDown={(e) => { if (e.key === 'Enter') saveAsTemplate(); }}
                maxLength={50}
                disabled={saveState === 'saving' || saveState === 'saved'}
                aria-label={t('template.name_label')}
              />
              <button
                type="button"
                className="workout-btn workout-btn-primary"
                onClick={saveAsTemplate}
                disabled={!saveName.trim() || saveState === 'saving' || saveState === 'saved'}
                style={{ padding: '10px 14px', fontSize: '14px', whiteSpace: 'nowrap', flexShrink: 0 }}
              >
                {saveState === 'saving' ? t('workout.summary.save_saving') : t('workout.summary.save_button')}
              </button>
            </div>
            {saveState === 'saved' && (
              <div className="workout-summary-save-status ok" role="status">{t('workout.summary.save_saved')}</div>
            )}
            {saveState === 'error' && (
              <div className="workout-summary-save-status err" role="alert">{t('workout.summary.save_error')}</div>
            )}
          </div>
        )}

        <div className="wf-actions">
          <button className="wf-done" onClick={onClose}>
            {t('workout.summary.cta')}
          </button>
          <button
            className="workout-btn workout-btn-secondary workout-btn-full"
            onClick={shareToFeed}
            disabled={shareState !== 'idle'}
          >
            {shareState === 'shared' ? t('feed.shared') : t('feed.share')}
          </button>
          {shareState !== 'shared' && (
            <IncludeSetsToggle checked={includeSets} onChange={setIncludeSets} disabled={shareState !== 'idle'} />
          )}
          {/* How far this share pushed the feed's 1-ton car (1 000 kg = 1 m). */}
          {shareState === 'shared' && stats.totalVolumeKg > 0 && (
            <div className="workout-summary-car" role="status">
              {t('car.pushed').replace('{m}', formatMeters(kgToMeters(stats.totalVolumeKg)))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function partLabel(p: XpPart, t: (k: TranslationKey) => string): string {
  switch (p.key) {
    case 'complete': return t('finish.part.complete');
    case 'sets': return t('finish.part.sets').replace('{n}', String(p.n));
    case 'volume': return t('finish.part.volume').replace('{t}', (Math.round(p.kg / 100) / 10).toLocaleString('en-US'));
    case 'streak': return p.weeks <= 1 ? t('finish.part.streak_one') : t('finish.part.streak').replace('{n}', String(p.weeks));
  }
}

// The artwork if it exists, else the emoji. Both float gently.
function HeroPicture({ src, emoji }: { src: string; emoji: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return failed ? (
    <div className="wf-hero-emoji" aria-hidden="true">{emoji}</div>
  ) : (
    // Plain <img>: /workout is behind the sign-in gate, and the Next image
    // optimizer fetches without the session cookie (see /laundry).
    // eslint-disable-next-line @next/next/no-img-element
    <img className="wf-hero-img" src={src} alt="" onError={() => setFailed(true)} />
  );
}

function Tile({ tone, icon, value, label, sub }: { tone: 'streak' | 'xp' | 'sets'; icon: string; value: string; label: string; sub?: string }) {
  return (
    <div className={`wf-tile wf-tile-${tone}`}>
      <div className="wf-tile-label">{label}</div>
      <div className="wf-tile-value"><span aria-hidden="true">{icon}</span> {value}</div>
      {sub && <div className="wf-tile-sub">{sub}</div>}
    </div>
  );
}

// Level badge + bar. The bar starts where this workout found it (or at 0 of
// the new level after a level-up) and fills to where it is now.
function LevelCard({ now, before, leveledUp }: { now: LevelState; before: LevelState | null; leveledUp: boolean }) {
  const t = useT();
  const rank = rankFor(now.level);
  const startPct = leveledUp || !before ? 0 : before.progress * 100;
  const [pct, setPct] = useState(startPct);
  const [shownXp, setShownXp] = useState(leveledUp || !before ? 0 : before.intoLevel);

  useEffect(() => {
    const target = now.progress * 100;
    const from = leveledUp || !before ? 0 : before.intoLevel;
    const id = window.setTimeout(() => setPct(target), 350);
    // Count the XP number up alongside the bar.
    const start = performance.now() + 350;
    let raf = 0;
    const tick = (ts: number) => {
      const k = Math.min(1, Math.max(0, (ts - start) / 1200));
      setShownXp(Math.round(from + (now.intoLevel - from) * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { window.clearTimeout(id); cancelAnimationFrame(raf); };
  }, [now, before, leveledUp]);

  return (
    <div className={`wf-level wf-rank-${rank}${leveledUp ? ' wf-level-up' : ''}`}>
      <RankBadge rank={rank} level={now.level} />
      <div className="wf-level-body">
        <div className="wf-level-row">
          <span className="wf-level-name">
            {t('finish.level').replace('{n}', String(now.level))}
            <span className="wf-level-rank"> · {t(`finish.rank.${rank}` as TranslationKey)}</span>
          </span>
          <span className="wf-level-xp">{shownXp.toLocaleString('en-US')} / {now.levelSize.toLocaleString('en-US')} XP</span>
        </div>
        <div className="wf-bar" role="progressbar" aria-valuemin={0} aria-valuemax={now.levelSize} aria-valuenow={now.intoLevel}>
          <div className="wf-bar-fill" style={{ width: `${pct}%` }} />
        </div>
        {leveledUp && (
          <div className="wf-level-up-banner" role="status">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="wf-level-up-img" src="/workout/heroes/level-up.webp" alt="" />
            {t('finish.level_up')}
          </div>
        )}
      </div>
    </div>
  );
}

function RankBadge({ rank, level }: { rank: string; level: number }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="wf-badge">
      {!failed && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/workout/ranks/${rank}.webp`} alt="" onError={() => setFailed(true)} />
      )}
      {failed && <div className="wf-badge-hex" aria-hidden="true" />}
      <span className="wf-badge-level">{level}</span>
    </div>
  );
}

// A lightweight, dependency-free confetti burst. Pieces are generated once
// (stable across re-renders) and the whole thing unmounts after the
// animation so it never lingers.
function Confetti() {
  const pieces = useMemo(() => {
    const colors = ['#22c55e', '#fbbf24', '#a78bfa', '#f97316', '#38bdf8', '#f472b6'];
    return Array.from({ length: 56 }, (_, i) => ({
      id: i,
      left: Math.random() * 100,
      drift: (Math.random() - 0.5) * 160,
      delay: Math.random() * 0.6,
      duration: 2.6 + Math.random() * 1.6,
      size: 7 + Math.random() * 7,
      rotate: Math.random() * 360,
      color: colors[i % colors.length],
      round: Math.random() > 0.5,
    }));
  }, []);

  const [show, setShow] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setShow(false), 4800);
    return () => clearTimeout(timer);
  }, []);

  if (!show) return null;

  return (
    <div className="workout-confetti" aria-hidden="true">
      {pieces.map((p) => (
        <span
          key={p.id}
          className="workout-confetti-piece"
          style={{
            left: `${p.left}vw`,
            width: p.size,
            height: p.size,
            background: p.color,
            borderRadius: p.round ? '50%' : '2px',
            animationDelay: `${p.delay}s`,
            animationDuration: `${p.duration}s`,
            ['--drift' as string]: `${p.drift}px`,
            ['--spin' as string]: `${p.rotate}deg`,
          }}
        />
      ))}
    </div>
  );
}
