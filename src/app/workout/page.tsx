'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  DndContext,
  DragEndEvent,
  PointerSensor,
  TouchSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  closestCenter,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  verticalListSortingStrategy,
  sortableKeyboardCoordinates,
} from '@dnd-kit/sortable';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useWorkoutUser } from '@/context/WorkoutUserContext';
import { useWorkoutLanguage } from '@/context/WorkoutLanguageContext';
import { useWorkoutUnit } from '@/context/WorkoutUnitContext';
import { useCustomExercises } from '@/context/WorkoutCustomExercisesContext';
import { useWorkoutSettings } from '@/context/WorkoutSettingsContext';
import { resolveLoadContext, isTrivialLoad } from '@/lib/workout-load';
import { shapePriorSets, toUnilateral } from '@/lib/workout-unilateral';
import { useT, formatDate, getLocalizedTemplateName } from '@/lib/workout-i18n';
import Header from '@/components/workout/Header';
import BottomNav from '@/components/workout/BottomNav';
import SortableExerciseCard from '@/components/workout/SortableExerciseCard';
import ExercisePicker from '@/components/workout/ExercisePicker';
import IncludeSetsToggle from '@/components/workout/IncludeSetsToggle';
import TemplateSelector from '@/components/workout/TemplateSelector';
import TemplateEditor from '@/components/workout/TemplateEditor';
import {
  Workout,
  WorkoutExercise,
  WorkoutSet,
  WorkoutTemplate,
  PersonalBest,
  ExerciseDefinition,
  createDefaultSets,
  isTimeSet,
  DEFAULT_NUM_SETS,
  FREESTYLE_WORKOUT_NAME,
  templateExercisesFromWorkout,
} from '@/types/workout';
import { EXERCISE_LIBRARY, getExerciseById, resolveExerciseId } from '@/data/exercise-library';
import { getProgression, getProgressionStep, stepIndex } from '@/lib/workout-progression';
import { getLocalizedExercise, getLocalizedStepName } from '@/lib/exercise-translations';
import { bragLine } from '@/lib/workout-brag';
import { exerciseNameFor } from '@/lib/workout-brag-names';
import { computeWorkoutStats } from '@/lib/workout-stats';
import { formatVolume } from '@/lib/weight';
import { useVolumeRecords } from '@/lib/useVolumeRecords';
import VolumeRecordBar from '@/components/workout/VolumeRecordBar';
import { isCreatedWorkout } from '@/lib/workout-offline';
import { kgToMeters, formatMeters } from '@/lib/workout-car';
import { v4 as uuidv4 } from 'uuid';
import { buildSupersetGroups, supersetLabel } from '@/lib/superset';
import { hasPermission } from '@/lib/permissions';
import { GainTileLoader } from '../pregnancy/GainTile';
import { BODY_PLAN_KEY } from '@/lib/workout-body';

export default function WorkoutsPage() {
  const router = useRouter();
  const { currentUser, isLoading } = useWorkoutUser();
  const { language } = useWorkoutLanguage();
  const { customExercises, seed: seedCustomExercises } = useCustomExercises();
  const { bodyweightKg, exerciseLoad, seed: seedSettings } = useWorkoutSettings();
  const { data: session } = useSession();
  const isOwner = session?.user?.isOwner === true;
  const t = useT();

  // No session → bounce to /login. PR 4 retired the in-app user picker.
  useEffect(() => {
    if (!isLoading && !currentUser) {
      router.replace('/login?from=/workout');
    }
  }, [isLoading, currentUser, router]);
  
  // State
  const [activeWorkout, setActiveWorkout] = useState<Workout | null>(null);
  const [templates, setTemplates] = useState<WorkoutTemplate[]>([]);
  const [sharedTemplates, setSharedTemplates] = useState<WorkoutTemplate[]>([]);
  // Owner-only: { templateId → count } for shared templates. Empty for
  // non-owners. Populated alongside template fetch.
  const [templateUsage, setTemplateUsage] = useState<Record<string, number>>({});
  const [showTemplateSelector, setShowTemplateSelector] = useState(false);
  const [showTemplateEditor, setShowTemplateEditor] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<WorkoutTemplate | null>(null);
  const [showExercisePicker, setShowExercisePicker] = useState(false);
  // Summary modal shown after a successful Complete. Holds the workout
  // snapshot so the modal can summarize sets/volume even after we've
  // cleared activeWorkout from state.
  const [completedSummary, setCompletedSummary] = useState<Workout | null>(null);
  // Progression steps unlocked by the just-completed workout (a set logged
  // beyond the user's prior frontier). Shown in the completion summary.
  const [completedUnlocks, setCompletedUnlocks] = useState<{ exerciseName: string; stepName: string }[]>([]);
  // Bumped any time activeWorkout changes via the editor — distinct from
  // the workout-id changing — so the autosave effect can debounce on
  // real edits without firing for purely cosmetic state updates (modal
  // open/close, etc.).
  const [editTick, setEditTick] = useState(0);
  // Index of the exercise the user tapped "replace" on. null = no replace flow
  // active. Held at page level (not card level) so the picker modal lives at
  // the page root and doesn't unmount with the card when it collapses.
  const [replaceExerciseIndex, setReplaceExerciseIndex] = useState<number | null>(null);
  const [personalBests, setPersonalBests] = useState<Record<string, PersonalBest>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [initialLoadDone, setInitialLoadDone] = useState(false);
  const [hasInProgressWorkout, setHasInProgressWorkout] = useState(false);

  // Create exercise lookup map — library plus the user's custom exercises, so
  // an in-progress workout that references a `custom-*` id renders its name.
  const exerciseMap = useMemo(() => {
    const map: Record<string, ExerciseDefinition> = {};
    EXERCISE_LIBRARY.forEach(e => { map[e.id] = e; });
    customExercises.forEach(e => { map[e.id] = e; });
    return map;
  }, [customExercises]);

  // Fetch personal bests
  const fetchPersonalBests = useCallback(async () => {
    if (!currentUser) return;
    
    try {
      const res = await fetch(`/api/workout/exercises/pb?userId=${currentUser.id}`);
      if (res.ok) {
        const data = await res.json();
        setPersonalBests(data);
      }
    } catch (error) {
      console.error('Error fetching PBs:', error);
    }
  }, [currentUser]);

  // Single cold-load fetch: PB, templates (own + shared + usage), and the
  // in-progress workout — all assembled server-side by /api/workout/bootstrap
  // in one round trip, instead of the old pb + templates×(2–3) +
  // workouts(list→full) fan-out. The resume-from-History path (which can
  // re-open a COMPLETED workout) stays client-side because it keys off
  // sessionStorage; it overrides the auto-resumed in-progress workout.
  const loadBootstrap = useCallback(async () => {
    if (!currentUser) {
      setInitialLoadDone(true);
      return;
    }
    try {
      const resumeWorkoutId = sessionStorage.getItem('resumeWorkoutId');
      if (resumeWorkoutId) sessionStorage.removeItem('resumeWorkoutId');

      const res = await fetch('/api/workout/bootstrap');
      if (res.ok) {
        const data = await res.json();
        setPersonalBests(data.personalBests ?? {});
        setTemplates(data.templates ?? []);
        setSharedTemplates(data.sharedTemplates ?? []);
        setTemplateUsage(data.templateUsage ?? {});
        // Seed the shared custom-exercise context from the same payload — no
        // extra round trip, and the picker/editor read it from context.
        seedCustomExercises(data.customExercises ?? []);
        // Seed per-user settings (bodyweight + gear overrides) from the same
        // payload so save-time load stamping and the profile menu are ready.
        seedSettings(data.settings ?? null);

        // A specific resume target (History "resume") wins; but if it can't
        // be loaded (deleted, or belongs to another account left in this
        // browser's sessionStorage) fall through to the auto-resumed
        // in-progress workout from the bootstrap, same as the old flow.
        let resumed = false;
        if (resumeWorkoutId) {
          const r = await fetch(`/api/workout/workouts/${resumeWorkoutId}`);
          if (r.ok) {
            const w = await r.json();
            if (w.userId === currentUser.id) {
              if (w.isCompleted) w.isCompleted = false; // re-open a completed one
              setActiveWorkout(w);
              setHasInProgressWorkout(true);
              resumed = true;
            }
          }
        }
        if (!resumed) {
          if (data.activeWorkout) {
            setActiveWorkout(data.activeWorkout);
            setHasInProgressWorkout(true);
          } else {
            setHasInProgressWorkout(false);
          }
        }
      }
    } catch (error) {
      console.error('Error loading workout bootstrap:', error);
    }
    setInitialLoadDone(true);
  }, [currentUser, seedCustomExercises, seedSettings]);

  // Owner toggle: flip sharedByOwner on one of MY templates. Optimistic
  // update + revert on server failure. The server silently drops the
  // field for non-owners, so guard at the call site too just in case
  // (the share button isn't rendered for non-owners anyway).
  const handleToggleShare = useCallback(async (template: WorkoutTemplate) => {
    if (!isOwner) return;
    const next = !template.sharedByOwner;
    setTemplates(prev =>
      prev.map(t => (t.id === template.id ? { ...t, sharedByOwner: next } : t)),
    );
    try {
      const res = await fetch(`/api/workout/templates/${template.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sharedByOwner: next }),
      });
      if (!res.ok) throw new Error('share toggle failed');
      // Refetch shared list so the "Workouts by Tomer" tab matches reality.
      const sharedRes = await fetch('/api/workout/templates?scope=shared');
      if (sharedRes.ok) setSharedTemplates(await sharedRes.json());
    } catch (err) {
      console.error(err);
      setTemplates(prev =>
        prev.map(t => (t.id === template.id ? { ...t, sharedByOwner: !next } : t)),
      );
    }
  }, [isOwner]);

  // On mount (after the user context resolves) load everything in one call.
  // PB is included in the bootstrap, so we don't also call fetchPersonalBests
  // here — that one's kept for the post-complete refresh below.
  useEffect(() => {
    if (isLoading) return; // Wait for user context
    loadBootstrap();
  }, [isLoading, loadBootstrap]);

  // Freeze each exercise's load context (bodyweight / per-side / per-dumbbell)
  // and the current bodyweight onto the workout, so its volume is reproducible
  // and immune to later changes in the exercise definition or the user's gear
  // settings. Derived from the exercise definition (built-in or custom) + the
  // user's per-exercise entry preference. Idempotent — safe to call repeatedly.
  const stampWorkoutLoad = useCallback((workout: Workout): Workout => {
    let hasBodyweight = false;
    const exercises = workout.exercises.map((ex) => {
      const canonicalId = resolveExerciseId(ex.exerciseId);
      const def = getExerciseById(ex.exerciseId) ?? customExercises.find((e) => e.id === ex.exerciseId);
      const pref = exerciseLoad[canonicalId] ?? null;
      const ctx = resolveLoadContext(def, pref);
      if (ctx.mode === 'bodyweight') hasBodyweight = true;
      return { ...ex, load: isTrivialLoad(ctx) ? null : ctx };
    });
    // Only freeze a bodyweight snapshot when a bodyweight exercise is present —
    // keeps the field null on plain weight workouts (see Workout schema note).
    return { ...workout, exercises, bodyweightKg: hasBodyweight ? (bodyweightKg ?? null) : null };
  }, [customExercises, exerciseLoad, bodyweightKg]);

  // Auto-save workout changes
  // Resolves to the server's copy (null on failure) — the Complete handler
  // reads the joke the server picked from it. `extra` rides along in the
  // body without becoming part of the workout (e.g. localHour).
  const saveWorkout = useCallback(async (workout: Workout, extra?: Record<string, unknown>): Promise<Workout | null> => {
    // Invariant: an active workout always has a server id — createWorkout now
    // refuses to start a session when the create couldn't reach the server.
    // If this ever fires, a phantom (offline-created) session slipped through
    // and its edits are being dropped; log it instead of failing silently.
    if (!workout.id) {
      console.warn('saveWorkout called without a workout id — edit dropped', workout);
      return null;
    }

    setIsSaving(true);
    try {
      const res = await fetch(`/api/workout/workouts/${workout.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...stampWorkoutLoad(workout), ...extra }),
      });
      return res.ok ? ((await res.json()) as Workout) : null;
    } catch (error) {
      console.error('Error saving workout:', error);
      return null;
    } finally {
      setIsSaving(false);
    }
  }, [stampWorkoutLoad]);

  // Debounced save — fires 900 ms after the last edit. Bumped from 500 ms
  // to coalesce bursty input (typing a number is multiple state updates)
  // and to play nicer with the PWA offline-queue: fewer queued PUTs to
  // drain when the user reconnects.
  useEffect(() => {
    if (!activeWorkout || editTick === 0) return;
    const snapshot = activeWorkout;
    const timeoutId = setTimeout(() => {
      saveWorkout(snapshot);
    }, 900);
    return () => clearTimeout(timeoutId);
  }, [activeWorkout, editTick, saveWorkout]);

  // Wrapper for setActiveWorkout that also bumps the edit counter so the
  // autosave effect actually fires. Use this for ANY user-driven edit
  // (set value changes, sets +/-, exercise add/remove, reorder, etc.).
  // Programmatic state updates that shouldn't autosave (initial fetch,
  // Complete handler, etc.) use setActiveWorkout directly.
  const editActiveWorkout = useCallback((updater: Workout | ((prev: Workout) => Workout)) => {
    setActiveWorkout((prev) => {
      if (!prev) return prev;
      const next = typeof updater === 'function' ? updater(prev) : updater;
      return next;
    });
    setEditTick((n) => n + 1);
  }, []);

  // POST a new (empty) workout session; exercises are added client-side and
  // autosaved onto it. userId is derived from the session server-side, so it
  // isn't sent. Returns null on failure.
  const createWorkout = async (fields: { templateId?: string; workoutName: string }): Promise<Workout | null> => {
    let res: Response;
    try {
      res = await fetch('/api/workout/workouts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...fields,
          date: new Date().toISOString().split('T')[0],
          // Idempotency: a client-minted UUID so a PWA offline-queue replay of
          // this same POST collapses to the same workout server-side instead
          // of creating a duplicate.
          clientRequestId: uuidv4(),
        }),
      });
    } catch {
      // Truly offline with no service worker to queue the POST (or fetch threw).
      // Same outcome as a queued create: no server id, so refuse to start.
      return null;
    }
    if (!res.ok) return null;
    const body = await res.json();
    // When offline the service worker queues this POST and returns a synthetic
    // 202 `{ queued: true }` with NO id. We must not start a session against a
    // workout that doesn't exist server-side yet: every later autosave/complete
    // PUT needs the real id (saveWorkout bails on `!workout.id`), so they'd be
    // silently dropped and the whole session — sets and completion — lost.
    // Refuse instead, so the caller can tell the user to reconnect.
    if (!isCreatedWorkout(body)) return null;
    const workout: Workout = body;
    workout.exercises = workout.exercises ?? [];
    return workout;
  };

  // Start new workout from template — carry per-exercise defaults
  // (numSets, notes) AND prefill each set's KG from the user's most
  // recent occurrence (per PB endpoint's `lastSets`). REPS are NOT
  // prefilled — those represent what you actually did *this* session,
  // so they belong to the user, not history. Prior reps surface as
  // placeholder text on each input instead, giving a clear target
  // without faking data.
  //
  // For time-mode prior sets (planks, hangs), we still copy the kg
  // (often 0 for bodyweight) and set seconds=0 so the discriminator
  // keeps the row in time mode; the stopwatch then starts at 0.
  const startWorkoutFromTemplate = async (template: WorkoutTemplate) => {
    if (!currentUser) return;

    try {
      const templateExercises = template.exercises ?? [];
      const exercises: WorkoutExercise[] = templateExercises.map((te, index) => {
        const prior = personalBests[te.exerciseId]?.lastSets;
        const numSets = te.numSets;
        // Single-arm / single-leg (gear toggle) → each set becomes an L/R pair.
        const unilateral = exerciseLoad[resolveExerciseId(te.exerciseId)]?.unilateral === true;
        let sets: WorkoutSet[];
        if (prior && prior.length > 0) {
          // Fill the first min(numSets, prior.length) from history, pad
          // any extra slots with blanks so the template's numSets wins.
          sets = shapePriorSets(prior, numSets, unilateral).map((p) => {
            // A carried progression step dictates the row's mode by its own
            // measure; otherwise fall back to the prior set's discriminator.
            const step = p.stepId ? getProgressionStep(te.exerciseId, p.stepId) : undefined;
            const wasTime = step ? step.measure === 'seconds' : p.seconds != null;
            return {
              kg: p.kg ?? null,
              reps: null,                          // leave for the user — prior reps render as placeholder
              seconds: wasTime ? 0 : null,         // preserve time-mode discriminator
              stepId: p.stepId ?? null,            // carry the progression rung (skill exercises)
              side: p.side ?? null,                // L/R when unilateral
            };
          });
        } else {
          sets = createDefaultSets(numSets);
          if (unilateral) sets = toUnilateral(sets);
        }
        return {
          id: uuidv4(),
          exerciseId: te.exerciseId,
          order: index + 1,  // 1-based order matches array position
          sets,
          notes: te.notes ?? '',
          photos: [],
          supersetGroup: te.supersetGroup ?? null,
        };
      });

      const workout = await createWorkout({ templateId: template.id, workoutName: template.name });
      if (!workout) {
        // createWorkout refuses when the create couldn't reach the server
        // (offline / error). Tell the user rather than starting a phantom
        // session whose sets would never be saved.
        alert(t('workout.offline_cannot_start'));
        return;
      }
      // Add the exercises from the template
      workout.exercises = exercises;
      // Carry the template's example link + protocol text to the workout.
      workout.instagramUrl = template.instagramUrl ?? '';
      workout.description = template.description ?? '';
      setActiveWorkout(workout);
      // Bump editTick so the autosave effect fires once and persists
      // the template-loaded exercises onto the freshly-created workout
      // document. Without this the POST creates an empty workout and
      // the exercises only live in client state — reloading or
      // navigating away loses them.
      setEditTick((n) => n + 1);
      setHasInProgressWorkout(true);
      setShowTemplateSelector(false);
    } catch (error) {
      console.error('Error starting workout:', error);
    }
  };

  // A catch-up plan handed over from the My Body tab (sessionStorage, see
  // BODY_PLAN_KEY): once the bootstrap has landed, start it like a
  // template with no id, so it is saved as a freestyle workout. An
  // in-progress workout wins; the plan is dropped with a note.
  useEffect(() => {
    if (!initialLoadDone || !currentUser) return;
    let raw: string | null = null;
    try {
      raw = sessionStorage.getItem(BODY_PLAN_KEY);
      if (raw) sessionStorage.removeItem(BODY_PLAN_KEY);
    } catch { /* storage blocked */ }
    if (!raw) return;
    if (activeWorkout) {
      alert(t('body.plan_busy'));
      return;
    }
    try {
      const plan = JSON.parse(raw) as { name: string; exercises: { exerciseId: string; numSets: number }[] };
      const now = new Date().toISOString();
      void startWorkoutFromTemplate({
        id: '',
        userId: currentUser.id,
        name: plan.name,
        exercises: plan.exercises.map((e) => ({ exerciseId: e.exerciseId, numSets: e.numSets, notes: '' })),
        createdAt: now,
        updatedAt: now,
      });
    } catch (error) {
      console.error('Bad My Body plan:', error);
    }
    // Runs once, when the first load completes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialLoadDone]);

  // Start a FREESTYLE workout — no template, no exercises; the user picks
  // exercises as they go. The picker opens straight away so the first
  // exercise is one tap from here. Nothing to autosave yet (the POST already
  // persisted the empty session), so editTick is left alone.
  const startEmptyWorkout = async () => {
    if (!currentUser) return;
    try {
      const workout = await createWorkout({ workoutName: FREESTYLE_WORKOUT_NAME });
      if (!workout) {
        // Offline / create failed — don't open a phantom session (see
        // startWorkoutFromTemplate); its sets would never be saved.
        alert(t('workout.offline_cannot_start'));
        return;
      }
      setActiveWorkout(workout);
      setHasInProgressWorkout(true);
      setShowTemplateSelector(false);
      setShowExercisePicker(true);
    } catch (error) {
      console.error('Error starting empty workout:', error);
    }
  };

  // "Save this workout for next time" from the completion summary of a
  // freestyle workout: create a template from what was actually done, then
  // rename the completed workout and link it to the new template so history
  // and the feed show the chosen name. Returns true when the template landed
  // (the rename is best-effort — the template is the part the user asked for).
  const saveCompletedAsTemplate = async (workout: Workout, name: string): Promise<boolean> => {
    if (!currentUser) return false;
    const trimmed = name.trim();
    if (!trimmed) return false;
    try {
      const res = await fetch('/api/workout/templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: trimmed,
          exercises: templateExercisesFromWorkout(workout.exercises),
        }),
      });
      if (!res.ok) return false;
      const created: WorkoutTemplate = await res.json();
      handleTemplateSave(created);

      const put = await fetch(`/api/workout/workouts/${workout.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workoutName: trimmed, templateId: created.id }),
      });
      if (put.ok) {
        setCompletedSummary((prev) =>
          prev && prev.id === workout.id
            ? { ...prev, workoutName: trimmed, templateId: created.id }
            : prev,
        );
      }
      return true;
    } catch (error) {
      console.error('Error saving workout as template:', error);
      return false;
    }
  };

  // Handle template save (create or update)
  const handleTemplateSave = (template: WorkoutTemplate) => {
    setTemplates(prev => {
      const existing = prev.findIndex(t => t.id === template.id);
      if (existing >= 0) {
        const updated = [...prev];
        updated[existing] = template;
        return updated;
      }
      return [template, ...prev];
    });
  };

  // Handle template delete
  const handleTemplateDelete = async (template: WorkoutTemplate) => {
    try {
      const res = await fetch(`/api/workout/templates/${template.id}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setTemplates(prev => prev.filter(t => t.id !== template.id));
      }
    } catch (error) {
      console.error('Error deleting template:', error);
    }
  };

  // Complete workout (end it) — renumber order so stored data has no gaps.
  // Confirms first because finalizing is irreversible from the active
  // view (you can't accidentally re-mark a completed workout incomplete
  // anymore — that's gated behind a Resume tap on a clearly-labeled
  // completed entry in History).
  const completeWorkout = async () => {
    if (!activeWorkout) return;
    if (!confirm(t('workout.complete_confirm'))) return;

    const exercises = activeWorkout.exercises.map((ex, i) => ({ ...ex, order: i + 1 }));
    // Freeze the load context + bodyweight so the summary's volume matches what
    // gets persisted (saveWorkout stamps the same way for the server).
    const stamped = stampWorkoutLoad({ ...activeWorkout, exercises, isCompleted: true });
    const saved = await saveWorkout(stamped, { localHour: new Date().getHours() });
    // Keep the local copy (it's what the user just saw) plus the joke the
    // server picked; offline, the summary falls back to a seeded joke.
    const updated: Workout = { ...stamped, brag: saved?.brag ?? null };

    // Detect progression unlocks BEFORE refreshing PBs — `personalBests`
    // still holds the pre-workout frontier here. An unlock = a set logged at
    // a rung further than the user had ever reached on that exercise.
    const unlocks: { exerciseName: string; stepName: string }[] = [];
    for (const ex of exercises) {
      const ladder = getProgression(ex.exerciseId);
      if (!ladder) continue;
      let maxIdx = -1;
      let maxStepId: string | null = null;
      for (const s of ex.sets) {
        if (!s.stepId) continue;
        const step = getProgressionStep(ex.exerciseId, s.stepId);
        if (!step) continue;
        const value = step.measure === 'seconds' ? (s.seconds ?? 0) : (s.reps ?? 0);
        if (value <= 0) continue;
        const idx = stepIndex(ex.exerciseId, s.stepId);
        if (idx > maxIdx) { maxIdx = idx; maxStepId = s.stepId; }
      }
      if (maxIdx < 0 || !maxStepId) continue;
      const priorFrontierId = personalBests[resolveExerciseId(ex.exerciseId)]?.frontierStepId ?? null;
      const priorIdx = priorFrontierId ? stepIndex(ex.exerciseId, priorFrontierId) : -1;
      if (maxIdx > priorIdx) {
        const step = getProgressionStep(ex.exerciseId, maxStepId)!;
        const def = getExerciseById(ex.exerciseId);
        unlocks.push({
          exerciseName: def ? getLocalizedExercise(def, language).name : ex.exerciseId,
          stepName: getLocalizedStepName(ex.exerciseId, step, language),
        });
      }
    }
    setCompletedUnlocks(unlocks);

    setCompletedSummary(updated);  // Show summary modal (Imp 1)
    setActiveWorkout(null);
    setHasInProgressWorkout(false);
    fetchPersonalBests(); // Refresh PBs after completing workout
  };

  // Back arrow from active workout view — clears local active state so
  // the page falls back to the "Ready to train?" prompt. The workout
  // itself stays in DB as in-progress, recoverable via History → Resume.
  // No data is lost; we just exit the editor.
  const exitActiveWorkout = () => {
    setActiveWorkout(null);
  };

  // Add exercises
  const addExercises = (exerciseDefs: ExerciseDefinition[]) => {
    if (!activeWorkout) return;

    // Start order from current exercise count + 1
    const startOrder = activeWorkout.exercises.length + 1;

    const newExercises: WorkoutExercise[] = exerciseDefs.map((def, index) => {
      const prior = personalBests[def.id]?.lastSets;
      // Same KG-only prefill rule as startWorkoutFromTemplate above —
      // history hints today's weight, reps stay user-owned (placeholder).
      //
      // Mid-workout adds always start with the default set count
      // (DEFAULT_NUM_SETS = 3). If history has fewer than 3 sets, repeat
      // the last prior entry into the remaining slots instead of
      // truncating — same shape rule the template start path uses, so
      // the user gets consistent slot counts regardless of how an
      // exercise lands in the workout. (Codex P2)
      const unilateral = exerciseLoad[resolveExerciseId(def.id)]?.unilateral === true;
      const sets: WorkoutSet[] = prior && prior.length > 0
        ? shapePriorSets(prior, DEFAULT_NUM_SETS, unilateral).map((p) => {
            const step = p.stepId ? getProgressionStep(def.id, p.stepId) : undefined;
            const wasTime = step ? step.measure === 'seconds' : p.seconds != null;
            return {
              kg: p.kg ?? null,
              reps: null,
              seconds: wasTime ? 0 : null,
              stepId: p.stepId ?? null,
              side: p.side ?? null,
            };
          })
        : unilateral
          ? toUnilateral(createDefaultSets())
          : createDefaultSets();
      return {
        id: uuidv4(),
        exerciseId: def.id,
        order: startOrder + index,  // Continues from current order
        sets,
        notes: '',
        photos: [],
      };
    });

    editActiveWorkout((prev) => ({
      ...prev,
      exercises: [...prev.exercises, ...newExercises],
    }));
  };

  // Update exercise
  const updateExercise = (index: number, exercise: WorkoutExercise) => {
    editActiveWorkout((prev) => {
      const exercises = [...prev.exercises];
      exercises[index] = exercise;
      return { ...prev, exercises };
    });
  };

  // Replace exercise in the active workout. Preserves sets (with their
  // logged kg/reps), notes, photos, and order — only the exerciseId
  // changes. The previous exerciseId is stored on replacedFromExerciseId
  // so history views can surface "swapped from X". If the user keeps
  // swapping, we preserve the ORIGINAL replacedFrom (the actual starting
  // exercise), not the intermediate hop. If the user swaps back to that
  // original, clear the marker entirely — otherwise history would render
  // "X swapped from X".
  const replaceExerciseAt = (index: number, newExerciseDef: ExerciseDefinition) => {
    if (!activeWorkout) return;
    const current = activeWorkout.exercises[index];
    if (!current) return;
    if (current.exerciseId === newExerciseDef.id) return;

    const originalReplacedFrom = current.replacedFromExerciseId ?? current.exerciseId;
    const isRevert = newExerciseDef.id === originalReplacedFrom;
    editActiveWorkout((prev) => {
      const exercises = [...prev.exercises];
      exercises[index] = {
        ...current,
        exerciseId: newExerciseDef.id,
        replacedFromExerciseId: isRevert ? null : originalReplacedFrom,
      };
      return { ...prev, exercises };
    });
  };

  // Remove exercise — renumber remaining so order stays 1..N. Confirm is
  // handled inside ExerciseCard before this is called.
  const removeExercise = (index: number) => {
    editActiveWorkout((prev) => ({
      ...prev,
      exercises: prev.exercises
        .filter((_, i) => i !== index)
        .map((ex, i) => ({ ...ex, order: i + 1 })),
    }));
  };

  // Reorder exercise (via drag-and-drop) — renumber order to match new array position
  const moveExercise = (fromId: string, toId: string) => {
    if (!activeWorkout || fromId === toId) return;
    const from = activeWorkout.exercises.findIndex(e => e.id === fromId);
    const to = activeWorkout.exercises.findIndex(e => e.id === toId);
    if (from < 0 || to < 0) return;
    editActiveWorkout((prev) => ({
      ...prev,
      exercises: arrayMove(prev.exercises, from, to)
        .map((ex, i) => ({ ...ex, order: i + 1 })),
    }));
  };

  // dnd-kit sensors for the active-workout exercise list
  const dragSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    moveExercise(String(active.id), String(over.id));
  };

  // Live volume so far (same load-aware math as the completion summary) vs
  // the user's and the group's volume records.
  const records = useVolumeRecords(!!activeWorkout);
  const liveVolumeKg = useMemo(
    () => (activeWorkout ? computeWorkoutStats(stampWorkoutLoad(activeWorkout)).totalVolumeKg : 0),
    [activeWorkout, stampWorkoutLoad],
  );

  // Progress: how many exercises have at least one set with usable data?
  // Used by both the loading-screen header presence and the in-workout
  // progress bar so the user can see "3/8 done" at a glance.
  const progress = useMemo(() => {
    if (!activeWorkout) return { done: 0, total: 0 };
    const done = activeWorkout.exercises.filter((ex) =>
      ex.sets.some((s) =>
        (s.kg !== null && s.reps !== null && s.reps > 0) ||
        (isTimeSet(s) && (s.seconds ?? 0) > 0),
      ),
    ).length;
    return { done, total: activeWorkout.exercises.length };
  }, [activeWorkout]);

  // Loading state — render the shell (BottomNav stays) so the page doesn't
  // collapse to a blank screen during fetches. The header is suppressed
  // because we don't know the eventual title yet.
  if (isLoading || !initialLoadDone) {
    return (
      <main className="workout-main">
        <Header title={t('workout.title')} />
        <div className="workout-page">
          <div className="loading-spinner" />
        </div>
        <BottomNav />
      </main>
    );
  }

  // Not signed in → useEffect above is mid-redirect; render the shell.
  if (!currentUser) {
    return (
      <main className="workout-main">
        <Header title={t('workout.title')} />
        <div className="workout-page">
          <div className="loading-spinner" />
        </div>
        <BottomNav />
      </main>
    );
  }

  return (
    <main className="workout-main">
      <Header
        title={activeWorkout ? `🏋️ ${getLocalizedTemplateName(activeWorkout.workoutName, language)}` : t('workout.title')}
        showBack={!!activeWorkout}
        onBack={exitActiveWorkout}
      />

      <div className="workout-page">
        {!activeWorkout ? (
          // No active workout - show start button
          <div style={{ textAlign: 'center', paddingTop: '40px' }}>
            {/* A pregnant owner's weight gain (docs/superpowers/specs/2026-11-24-pregnancy-design.md); nothing for anyone else. */}
            {hasPermission(session, 'pregnancy') ? <div style={{ marginTop: '-28px', marginBottom: '16px' }}><GainTileLoader key={bodyweightKg ?? 'none'} /></div> : null}
            <div style={{ fontSize: '64px', marginBottom: '24px' }}>🏋️</div>
            <h2 style={{ fontSize: '24px', fontWeight: 700, marginBottom: '8px' }}>
              {t('workout.ready_title')}
            </h2>
            <p style={{ color: 'var(--workout-text-secondary)', marginBottom: '32px' }}>
              {hasInProgressWorkout
                ? t('workout.hint_in_progress')
                : templates.length > 0
                  ? t('workout.hint_select')
                  : t('workout.hint_first')}
            </p>
            <button
              className="workout-btn workout-btn-primary workout-btn-large"
              onClick={() => setShowTemplateSelector(true)}
            >
              {templates.length > 0 ? t('workout.start_button') : t('workout.create_button')}
            </button>
            <p style={{
              color: 'var(--workout-text-muted)',
              marginTop: '24px',
              fontSize: '14px',
            }}>
              {t('workout.resume_tip')}
            </p>
          </div>
        ) : (
          // Active workout
          <>
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '8px',
              padding: '12px 16px',
              backgroundColor: 'var(--workout-bg-card)',
              borderRadius: '12px',
            }}>
              <div>
                <div style={{ fontSize: '14px', color: 'var(--workout-text-secondary)' }}>
                  {formatDate(activeWorkout.date, language, {
                    weekday: 'long',
                    month: 'short',
                    day: 'numeric',
                  })}
                </div>
                <div
                  style={{
                    fontSize: '12px',
                    color: isSaving ? 'var(--workout-gold)' : 'var(--workout-green)',
                    marginTop: '4px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                  aria-live="polite"
                >
                  {/* Subtle cloud icon distinguishes "saved to server" from
                      the gold ✓ which often signals "logged set" elsewhere. */}
                  <span aria-hidden="true">{isSaving ? '☁︎' : '☁︎ ✓'}</span>
                  {isSaving ? t('workout.saving') : t('workout.saved')}
                </div>
              </div>
              <button
                className="workout-btn workout-btn-primary"
                onClick={completeWorkout}
                style={{ padding: '10px 20px', fontSize: '14px', fontWeight: 600 }}
              >
                {t('workout.complete_button')}
              </button>
            </div>

            {currentUser && (
              <VolumeRecordBar
                currentKg={liveVolumeKg}
                records={records}
                userId={currentUser.id}
                workoutId={activeWorkout.id}
              />
            )}

            {/* Progress bar — exercises with at least one logged set out of
                the total. Updates live as the user fills sets. */}
            {progress.total > 0 && (
              <div
                style={{ marginBottom: '16px', padding: '0 4px' }}
                role="progressbar"
                aria-valuenow={progress.done}
                aria-valuemin={0}
                aria-valuemax={progress.total}
                aria-label={t('workout.progress_label')}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: '12px',
                    color: 'var(--workout-text-muted)',
                    marginBottom: '6px',
                  }}
                >
                  <span>{t('workout.progress_label')}</span>
                  <span>
                    {progress.done} / {progress.total}
                  </span>
                </div>
                <div
                  style={{
                    height: '6px',
                    borderRadius: '999px',
                    background: 'var(--workout-bg-secondary)',
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      width: `${progress.total > 0 ? (progress.done / progress.total) * 100 : 0}%`,
                      height: '100%',
                      background: 'var(--workout-green)',
                      transition: 'width 0.3s ease',
                    }}
                  />
                </div>
              </div>
            )}

            {/* Protocol text + example link, carried from the template. */}
            {(activeWorkout.description || activeWorkout.instagramUrl) && (
              <div className="workout-protocol-banner">
                {activeWorkout.description && (
                  <div className="workout-protocol-text">{activeWorkout.description}</div>
                )}
                {activeWorkout.instagramUrl && (
                  <a
                    href={activeWorkout.instagramUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="workout-watch-link"
                  >
                    ▶ {t('workout.watch_example')}
                  </a>
                )}
              </div>
            )}

            {/* Exercise cards (drag-sortable) */}
            {activeWorkout.exercises.length === 0 ? (
              <div className="empty-state">
                <div className="empty-state-icon">📋</div>
                <div className="empty-state-text">
                  {t('workout.no_exercises')}
                </div>
              </div>
            ) : (
              <DndContext
                sensors={dragSensors}
                collisionDetection={closestCenter}
                onDragEnd={handleDragEnd}
              >
                <SortableContext
                  items={activeWorkout.exercises.map(e => e.id)}
                  strategy={verticalListSortingStrategy}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    {buildSupersetGroups(activeWorkout.exercises).map((group) => {
                      const renderCard = ({ item: exercise, index }: { item: WorkoutExercise; index: number }) => (
                        <SortableExerciseCard
                          key={exercise.id}
                          id={exercise.id}
                          exercise={exercise}
                          exerciseDefinition={exerciseMap[exercise.exerciseId] || null}
                          pb={personalBests[exercise.exerciseId] || null}
                          onUpdate={(updated) => updateExercise(index, updated)}
                          onRemove={() => removeExercise(index)}
                          onReplace={() => setReplaceExerciseIndex(index)}
                          exerciseMap={exerciseMap}
                        />
                      );
                      // Singleton → render the card directly. Superset → wrap
                      // the members in a labeled, bracketed container.
                      if (group.items.length < 2) return renderCard(group.items[0]);
                      return (
                        <div key={`ss-${group.key}`} className="superset-group">
                          <div className="superset-group-header">
                            🔗 {t('workout.superset')} {supersetLabel(group.supersetGroup)}
                          </div>
                          <div className="superset-group-body">
                            {group.items.map(renderCard)}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </SortableContext>
              </DndContext>
            )}

            {/* Add exercise button */}
            <button
              className="workout-btn workout-btn-secondary workout-btn-full"
              onClick={() => setShowExercisePicker(true)}
              style={{ marginTop: '16px' }}
            >
              {t('workout.add_exercise')}
            </button>
          </>
        )}
      </div>

      <BottomNav />

      {/* Modals */}
      <TemplateSelector
        isOpen={showTemplateSelector}
        templates={templates}
        sharedTemplates={sharedTemplates}
        templateUsage={templateUsage}
        exerciseMap={exerciseMap}
        isOwner={isOwner}
        onClose={() => setShowTemplateSelector(false)}
        onSelect={(template) => {
          startWorkoutFromTemplate(template);
        }}
        onEdit={(template) => {
          setEditingTemplate(template);
          setShowTemplateSelector(false);
          setShowTemplateEditor(true);
        }}
        onDelete={handleTemplateDelete}
        onCreateNew={() => {
          setEditingTemplate(null);
          setShowTemplateSelector(false);
          setShowTemplateEditor(true);
        }}
        onStartEmpty={startEmptyWorkout}
        onToggleShare={handleToggleShare}
      />

      <TemplateEditor
        isOpen={showTemplateEditor}
        template={editingTemplate}
        onClose={() => {
          // Close editor → return to the selector (the modal we came
          // from), not to the bare /workout page. Fixes B7.
          setShowTemplateEditor(false);
          setEditingTemplate(null);
          setShowTemplateSelector(true);
        }}
        onSave={(template) => {
          handleTemplateSave(template);
          setShowTemplateEditor(false);
          setEditingTemplate(null);
          setShowTemplateSelector(true);
        }}
      />

      {activeWorkout && (
        <ExercisePicker
          isOpen={showExercisePicker}
          onClose={() => setShowExercisePicker(false)}
          onSelect={addExercises}
          excludeIds={activeWorkout.exercises.map(e => e.exerciseId)}
        />
      )}

      {activeWorkout && replaceExerciseIndex !== null && (
        <ExercisePicker
          isOpen={true}
          onClose={() => setReplaceExerciseIndex(null)}
          replaceMode
          onSelect={(exercises) => {
            // replaceMode always commits with exactly one exercise.
            if (exercises[0]) replaceExerciseAt(replaceExerciseIndex, exercises[0]);
            setReplaceExerciseIndex(null);
          }}
          // Exclude every exercise already in the workout so the user can't
          // pick a duplicate. The current slot is implicitly excluded too —
          // it's already in that list.
          excludeIds={activeWorkout.exercises.map(e => e.exerciseId)}
        />
      )}

      {/* Completion summary — appears once after a successful Complete.
          Shows what the user just achieved (sets logged, exercises done,
          volume) so the irreversible action has tangible feedback. */}
      {completedSummary && (
        <CompletionSummary
          workout={completedSummary}
          unlocks={completedUnlocks}
          // Freestyle (template-less) workouts with content can be kept as a template.
          canSaveAsTemplate={!completedSummary.templateId && completedSummary.exercises.length > 0}
          onSaveAsTemplate={(name) => saveCompletedAsTemplate(completedSummary, name)}
          onClose={() => { setCompletedSummary(null); setCompletedUnlocks([]); }}
        />
      )}
    </main>
  );
}

// Summary card shown after Complete — counts logged sets, completed
// exercises, and total volume (kg). Kept inline because it's owned by
// this page's life cycle and never reused elsewhere.
function CompletionSummary({
  workout,
  unlocks = [],
  canSaveAsTemplate = false,
  onSaveAsTemplate,
  onClose,
}: {
  workout: Workout;
  unlocks?: { exerciseName: string; stepName: string }[];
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

  const volumeDisplay = formatVolume(stats.totalVolumeKg, unit);

  // The finish-workout joke the server picked on completion (seeded
  // fallback when it couldn't, e.g. offline).
  const brag = useMemo(
    () => bragLine(workout.brag, stats.totalVolumeKg, workout.id, language, exerciseNameFor(language)),
    [workout.brag, stats.totalVolumeKg, language, workout.id]
  );

  return (
    <div className="workout-modal-overlay" onClick={onClose}>
      <WorkoutConfetti />
      <div
        className="workout-modal"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 420 }}
      >
        <div className="workout-modal-header">
          <h2 className="workout-modal-title">🎉 {t('workout.summary.title')}</h2>
          <button className="workout-modal-close" onClick={onClose} aria-label={t('generic.close')}>
            ✕
          </button>
        </div>
        <div className="workout-modal-body" style={{ textAlign: 'center', padding: '8px 16px 24px' }}>
          <div style={{ fontSize: '14px', color: 'var(--workout-text-secondary)', marginBottom: 24 }}>
            {getLocalizedTemplateName(workout.workoutName, language)} ·{' '}
            {formatDate(workout.date, language, { weekday: 'long', month: 'short', day: 'numeric' })}
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, 1fr)',
              gap: 12,
              marginBottom: 20,
            }}
          >
            <SummaryStat label={t('workout.summary.sets')} value={String(stats.setsLogged)} />
            <SummaryStat
              label={t('workout.summary.exercises')}
              value={`${stats.exercisesDone}/${workout.exercises.length}`}
            />
            <SummaryStat label={t('workout.summary.volume')} value={volumeDisplay} />
          </div>
          {unlocks.map((u, i) => (
            <div key={i} className="workout-summary-unlock" role="status">
              🔓 <strong>{u.stepName}</strong> {t('workout.summary.unlocked')}
              <span className="workout-summary-unlock-ex"> · {u.exerciseName}</span>
            </div>
          ))}
          <div className="workout-summary-brag" role="status">
            {brag}
          </div>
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
          <button
            className="workout-btn workout-btn-primary workout-btn-full"
            onClick={onClose}
          >
            {t('workout.summary.cta')}
          </button>
          <button
            className="workout-btn workout-btn-secondary workout-btn-full"
            onClick={shareToFeed}
            disabled={shareState !== 'idle'}
            style={{ marginTop: 8 }}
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

// A lightweight, dependency-free confetti burst shown when the completion
// summary opens. Pieces are generated once (stable across re-renders) and
// the whole thing unmounts after the animation so it never lingers.
function WorkoutConfetti() {
  const pieces = useMemo(() => {
    const colors = ['#ffd166', '#06d6a0', '#ef476f', '#118ab2', '#f78c6b', '#c792ea'];
    return Array.from({ length: 44 }, (_, i) => ({
      id: i,
      left: Math.random() * 100,           // vw start
      drift: (Math.random() - 0.5) * 160,  // px horizontal wander
      delay: Math.random() * 0.5,          // s
      duration: 2.6 + Math.random() * 1.6, // s
      size: 7 + Math.random() * 7,         // px
      rotate: Math.random() * 360,         // deg
      color: colors[i % colors.length],
      round: Math.random() > 0.5,
    }));
  }, []);

  const [show, setShow] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setShow(false), 4500);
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

function SummaryStat({ label, value }: { label: string; value: string }) {
  return (
    <div
      style={{
        padding: '12px 8px',
        background: 'var(--workout-bg-secondary)',
        borderRadius: 10,
      }}
    >
      <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--workout-accent)' }}>{value}</div>
      <div style={{ fontSize: 11, color: 'var(--workout-text-muted)', marginTop: 4 }}>{label}</div>
    </div>
  );
}
