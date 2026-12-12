// "My Body" tab: the 11 muscle groups, their sub-muscles, which group every
// library exercise trains, the weekly set count per group, and the
// catch-up workout generator.
//
// Every exercise counts toward exactly ONE muscle group (its primary mover),
// so a set is never double-counted. The table below is the source of truth
// for built-in exercises; anything not in it (custom exercises, a new
// library entry nobody mapped yet) falls back to the first muscle-group
// category on its definition, with no sub-muscle.
//
// Pure + import-free so it is unit-testable with `node --test`.

export type MuscleGroupId =
  | 'shoulders' | 'chest' | 'back' | 'biceps' | 'triceps' | 'forearms'
  | 'abs' | 'glutes' | 'quads' | 'hamstrings' | 'calves';

export interface Label { en: string; he: string }

export interface SubMuscle { id: string; name: Label }

export interface MuscleGroup {
  id: MuscleGroupId;
  name: Label;
  // Sub-muscles counted separately. Empty = the group is counted as a whole.
  subs: SubMuscle[];
  // Shown under the name when the group has no counted split.
  note?: Label;
}

// sessionStorage key: My Body hands a generated plan to /workout, which
// starts it like a template ({ name, exercises: [{ exerciseId, numSets }] }).
export const BODY_PLAN_KEY = 'workoutBodyPlan';

// Weekly hypertrophy volume the tab steers toward, per muscle group.
export const TARGET_MIN = 11;
export const TARGET_MAX = 20;

const L = (en: string, he: string): Label => ({ en, he });

// Order = the order the owner listed them in, which is also the list order.
export const MUSCLE_GROUPS: MuscleGroup[] = [
  { id: 'shoulders', name: L('Shoulders', 'כתפיים'), subs: [
    { id: 'front', name: L('Front delts', 'כתף קדמית') },
    { id: 'side',  name: L('Side delts', 'כתף צדדית') },
    { id: 'rear',  name: L('Rear delts', 'כתף אחורית') },
  ] },
  { id: 'chest', name: L('Chest', 'חזה'), subs: [
    { id: 'upper',  name: L('Upper chest', 'חזה עליון') },
    { id: 'middle', name: L('Middle chest', 'חזה אמצעי') },
    { id: 'lower',  name: L('Lower chest', 'חזה תחתון') },
  ] },
  { id: 'back', name: L('Back', 'גב'), subs: [
    { id: 'lats',       name: L('Lats', 'רחב גבי') },
    { id: 'traps',      name: L('Traps', 'טרפזים') },
    { id: 'rhomboids',  name: L('Rhomboids', 'מעוינים') },
    { id: 'lower-back', name: L('Lower back', 'גב תחתון') },
  ] },
  { id: 'biceps', name: L('Biceps', 'ביצפס'), subs: [
    { id: 'long-head',  name: L('Long head', 'ראש ארוך') },
    { id: 'short-head', name: L('Short head', 'ראש קצר') },
    { id: 'brachialis', name: L('Brachialis', 'ברכיאליס') },
  ] },
  { id: 'triceps', name: L('Triceps', 'טרייצפס'), subs: [
    { id: 'long-head',  name: L('Long head', 'ראש ארוך') },
    { id: 'short-head', name: L('Short head', 'ראש קצר') },
    { id: 'medial',     name: L('Medial head', 'ראש מדיאלי') },
  ] },
  { id: 'forearms', name: L('Forearms', 'אמות'), subs: [
    { id: 'flexors',   name: L('Flexors', 'מכופפים') },
    { id: 'extensors', name: L('Extensors', 'פושטים') },
  ] },
  { id: 'abs', name: L('Abs', 'בטן'), subs: [
    { id: 'rectus',     name: L('Rectus abdominis', 'ישר בטני') },
    { id: 'obliques',   name: L('Obliques', 'אלכסוניים') },
    { id: 'transverse', name: L('Transverse abdominis', 'רוחבי') },
  ] },
  { id: 'glutes', name: L('Glutes', 'ישבן'), subs: [] },
  { id: 'quads', name: L('Quads', 'ארבע ראשי'), subs: [],
    note: L('All four heads: rectus femoris, vastus lateralis, medialis and intermedius',
      'כל ארבעת הראשים: ישר הירך, מרחיב צידי, מרחיב מדיאלי ומרחיב אמצעי') },
  { id: 'hamstrings', name: L('Hamstrings', 'שרירי ירך אחוריים'), subs: [] },
  { id: 'calves', name: L('Calves', 'שוקיים'), subs: [] },
];

export const MUSCLE_GROUP_IDS: MuscleGroupId[] = MUSCLE_GROUPS.map((g) => g.id);

export function getMuscleGroup(id: MuscleGroupId): MuscleGroup {
  return MUSCLE_GROUPS.find((g) => g.id === id)!;
}

export function isMuscleGroupId(v: unknown): v is MuscleGroupId {
  return typeof v === 'string' && (MUSCLE_GROUP_IDS as string[]).includes(v);
}

// group → sub ('' = no split) → built-in exercise ids. Inverted below.
const MAP: Record<MuscleGroupId, Record<string, string[]>> = {
  shoulders: {
    front: ['machine-shoulder-press', 'overhead-press', 'military-press', 'arnold-press', 'push-press',
      'front-raise', 'vertical-support', 'handstand-progression', 'handstand-hspu-progression',
      'planche-progression', 'scap-protraction',
      'downward-dog', 'push-up-to-down-dog', 'clean-and-press', 'german-hang-assisted'],
    side: ['dumbbell-lateral-raise', 'cable-lateral-raise', 'machine-lateral-raise', 'upright-row'],
    rear: ['reverse-pec-deck', 'face-pull', 'wide-row-rear-delt'],
  },
  chest: {
    upper: ['incline-bench-press', 'incline-dumbbell-press', 'incline-chest-machine', 'low-to-high-cable',
      'elevated-push-up'],
    middle: ['bench-press', 'dumbbell-press', 'free-chest-press', 'chest-press-machine', 'cable-chest-press',
      'pec-deck', 'cable-fly', 'push-up', 'push-up-progression'],
    lower: ['high-to-low-cable', 'parallels', 'weighted-parallels', 'parallels-assisted', 'negative-dip'],
  },
  back: {
    lats: ['wide-grip-lat-pulldown', 'close-grip-lat-pulldown', 'pull-up', 'pull-up-machine', 'chin-up',
      'weighted-pull-up', 'negative-pull-up', 'static-pull-up', 'dumbbell-row', 'single-arm-lat-pullover',
      'dumbell-pullover', 'barbell-pullover', 'front-lever-progression', 'explosive-pullup-progression',
      'muscle-up-progression', 'muscle-up', 'front-lever-row', 'front-lever-pulldown', 'scap-depression',
      'arch-to-tuck-hang', 'active-hang'],
    traps: ['shrug', 'trap-row-machine', 'power-clean', 'snatch'],
    rhomboids: ['seated-cable-row', 'bent-over-row', 't-bar-row', 'v-bar-pull-belly', 'wide-pull-belly',
      'inverted-row', 'scap-retraction', 'static-row-hold', 'supine-angel-rotation'],
    'lower-back': ['back-extension', 'machine-back-extension', 'deadlift', 'torso-extension',
      'reverse-plank-table', 'table-half-rotation'],
  },
  biceps: {
    'long-head': ['bayesian-curl', 'double-arm-bayesian-curl', 'seated-dumbbell-curl'],
    'short-head': ['barbell-curl', 'cable-curl', 'bicep-dumbbell-curl', 'double-arm-bicep-dumbbell-curl',
      'biceps-preacher-curl', 'dumbbell-preacher-curl', 'seated-single-arm-preacher-curl',
      'seated-double-arm-preacher-curl'],
    brachialis: ['hammer-curl', 'brachialis-rope-curl'],
  },
  triceps: {
    'long-head': ['overhead-rope-press', 'skull-crusher', 'machine-triceps-extension'],
    'short-head': ['tricep-pushdown', 'v-bar-pushdown', 'straight-bar-pushdown', 'one-hand-cable-pushdown'],
    medial: ['medial-one-arm-pull', 'dip', 'seated-dip-machine'],
  },
  forearms: {
    flexors: ['barbell-wrist-curl', 'dumbbell-wrist-curl', 'farmers-walk'],
    extensors: ['reverse-wrist-curl'],
  },
  abs: {
    rectus: ['abs-machine', 'ab-cable-crunch', 'decline-crunch', 'ab-wheel', 'hanging-leg-raise',
      'hanging-knee-raise-v3', 'support-knee-raise', 'straight-leg-raise-support', 'support-knee-extension',
      'l-sit', 'l-sit-sequence', 'seated-hip-flexion'],
    obliques: ['rotary-torso', 'copenhagen-plank', 'plank-pike-half-rotation'],
    transverse: ['plank', 'hollow-body', 'plank-pike-table', 'single-leg-stance', 'bear-walk'],
  },
  glutes: {
    '': ['hip-thrust', 'barbell-hip-thrust', 'glute-kick', 'glute-kickback', 'hip-abductors', 'adductors',
      'sumo-deadlift', 'seated-90-90', 'figure-4-forward-lean', 'pigeon-pose'],
  },
  quads: {
    '': ['squat', 'front-squat', 'hack-squat', 'goblet-squat', 'leg-press', 'leg-extension', 'lunge',
      'bulgarian-split-squat', 'trap-bar-deadlift', 'pistol-squat', 'step-down', 'step-up', 'deep-squat-bw',
      'deep-squat-hold', 'single-leg-squat-marker', 'single-leg-static-squat', 'low-arc-squat', 'arc-squat',
      'split-squat-elevated-arc', 'split-squat-bw', 'skater-squat-elevated', 'sl-static-squat-extension',
      'explosive-squat-from-sit', 'elevated-pistol-squat', 'static-pistol-squat', 'continuous-squat-jump',
      'easy-sissy-squat', 'standing-knee-extension', 'box-jump', 'lateral-sl-jump', 'forward-jumps'],
  },
  hamstrings: {
    '': ['leg-curl', 'prone-leg-curl', 'romanian-deadlift', 'cable-romanian-deadlift', 'single-leg-rdl',
      'good-morning', 'nordic-curl', 'supine-slider-knee-flex', 'sl-jefferson-curl', 'sumo-seated-forward-lean',
      'elephant-walk', 'squat-to-pike', 'seated-pike-stretch'],
  },
  calves: {
    '': ['calf-raise', 'seated-calf-raise', 'calfs-leg-press', 'heel-sink', 'sl-heel-sink', 'pogo-jumps',
      'knee-to-wall', 'free-jumps', 'coordination-jump', 'front-back-jumps'],
  },
};

export interface MuscleTarget { group: MuscleGroupId; sub: string | null }

const BY_EXERCISE: Record<string, MuscleTarget> = {};
for (const group of MUSCLE_GROUP_IDS) {
  for (const [sub, ids] of Object.entries(MAP[group])) {
    for (const id of ids) BY_EXERCISE[id] = { group, sub: sub || null };
  }
}

// Every built-in id the table maps, for the coverage test.
export const MAPPED_EXERCISE_IDS: string[] = Object.keys(BY_EXERCISE);

// When an exercise is NOT in the table, its categories decide. The order
// breaks ties for multi-muscle customs: big movers first.
const CATEGORY_PRIORITY: MuscleGroupId[] = [
  'chest', 'back', 'quads', 'hamstrings', 'glutes', 'shoulders',
  'biceps', 'triceps', 'calves', 'abs', 'forearms',
];

export function muscleTargetFor(
  exerciseId: string,
  categories: readonly string[] = [],
): MuscleTarget | null {
  const mapped = BY_EXERCISE[exerciseId];
  if (mapped) return mapped;
  for (const g of CATEGORY_PRIORITY) {
    if (categories.includes(g)) return { group: g, sub: null };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Weekly summary

export interface BodySet { kg?: number | null; reps?: number | null; seconds?: number | null }
export interface BodyWorkout {
  id: string;
  date: string;          // YYYY-MM-DD (or an ISO string starting with it)
  workoutName?: string;
  exercises: { exerciseId: string; sets: BodySet[] }[];
}

// A set counts once it holds a performed number: reps or a held time.
// Weight alone is a pre-filled target, not a set that happened.
export function isLoggedSet(s: BodySet): boolean {
  return (s.reps ?? 0) > 0 || (s.seconds ?? 0) > 0;
}

export interface ExerciseWeek {
  exerciseId: string;
  sub: string | null;
  sets: number;
  days: string[];        // YYYY-MM-DD, ascending, unique
}

export interface GroupWeek {
  group: MuscleGroupId;
  sets: number;
  subs: Record<string, number>;   // sub id → sets ('' never appears)
  exercises: ExerciseWeek[];      // most sets first
}

export type BodyStatus = 'none' | 'low' | 'close' | 'target' | 'over';

export function statusFor(sets: number): BodyStatus {
  if (sets <= 0) return 'none';
  if (sets < 6) return 'low';
  if (sets < TARGET_MIN) return 'close';
  if (sets <= TARGET_MAX) return 'target';
  return 'over';
}

export function summarizeWeek(
  workouts: BodyWorkout[],
  lookup: (exerciseId: string) => MuscleTarget | null,
): Record<MuscleGroupId, GroupWeek> {
  const out = {} as Record<MuscleGroupId, GroupWeek>;
  for (const g of MUSCLE_GROUPS) {
    const subs: Record<string, number> = {};
    for (const s of g.subs) subs[s.id] = 0;
    out[g.id] = { group: g.id, sets: 0, subs, exercises: [] };
  }
  const byKey = new Map<string, ExerciseWeek>();
  for (const w of workouts) {
    const day = w.date.slice(0, 10);
    for (const ex of w.exercises) {
      const n = ex.sets.filter(isLoggedSet).length;
      if (n === 0) continue;
      const target = lookup(ex.exerciseId);
      if (!target) continue;
      const gw = out[target.group];
      gw.sets += n;
      if (target.sub && target.sub in gw.subs) gw.subs[target.sub] += n;
      const key = `${target.group}|${ex.exerciseId}`;
      let e = byKey.get(key);
      if (!e) {
        e = { exerciseId: ex.exerciseId, sub: target.sub, sets: 0, days: [] };
        byKey.set(key, e);
        gw.exercises.push(e);
      }
      e.sets += n;
      if (!e.days.includes(day)) e.days.push(day);
    }
  }
  for (const g of MUSCLE_GROUP_IDS) {
    out[g].exercises.sort((a, b) => b.sets - a.sets);
    for (const e of out[g].exercises) e.days.sort();
  }
  return out;
}

// ---------------------------------------------------------------------------
// Catch-up workout generator

export interface GeneratorCandidate {
  id: string;
  group: MuscleGroupId;
  sub: string | null;
}

export interface PlannedExercise {
  exerciseId: string;
  group: MuscleGroupId;
  sub: string | null;
  sets: number;
}

export interface PlannedGroup {
  group: MuscleGroupId;
  before: number;
  after: number;
}

// A group must be at least this % recovered (src/lib/workout-recovery.ts)
// for the catch-up generator to plan it.
export const READY_AT = 85;

export interface CatchUpPlan {
  // Under target but under READY_AT % recovered: left out of this session.
  recovering: MuscleGroupId[];
  exercises: PlannedExercise[];
  groups: PlannedGroup[];
  // Under-target groups that didn't fit in this session's set budget.
  leftOver: MuscleGroupId[];
}

export const SESSION_SIZES = [12, 18, 24] as const;
export const MAX_SETS_PER_GROUP = 6;
const MAX_SETS_PER_EXERCISE = 4;   // the app's template cap is 5

// Small deterministic PRNG so "Shuffle" is reproducible from its seed.
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: T[], rand: () => number): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Split `sets` into exercise-sized chunks: 1–4 → one exercise, 5–8 → two.
function chunks(sets: number): number[] {
  const n = Math.ceil(sets / MAX_SETS_PER_EXERCISE);
  const base = Math.floor(sets / n);
  return Array.from({ length: n }, (_, i) => base + (i < sets % n ? 1 : 0));
}

// Plan one session that brings the most under-trained groups toward
// TARGET_MIN. Groups go in order of the biggest gap; each gets the sets it
// is missing (at least 2, at most MAX_SETS_PER_GROUP) while the session's
// budget lasts. Inside a group the least-trained sub-muscles are picked
// first, so a week of only lateral raises brings front and rear delts.
// opts.recovery (group → % recovered, missing = fresh) leaves out groups
// under READY_AT, whatever their gap; they're returned in `recovering`.
export function planCatchUpWorkout(
  week: Record<MuscleGroupId, GroupWeek>,
  candidates: GeneratorCandidate[],
  opts: { budget?: number; seed?: number; recovery?: Partial<Record<MuscleGroupId, number>> } = {},
): CatchUpPlan {
  const budget = opts.budget ?? 18;
  const rand = mulberry32(opts.seed ?? 1);
  const resting = (g: MuscleGroupId) => (opts.recovery?.[g] ?? 100) < READY_AT;

  const allUnder = MUSCLE_GROUPS
    .map((g, order) => ({ id: g.id, gap: TARGET_MIN - week[g.id].sets, order }))
    .filter((g) => g.gap > 0 && candidates.some((c) => c.group === g.id))
    .sort((a, b) => b.gap - a.gap || a.order - b.order);
  const recovering = allUnder.filter((g) => resting(g.id)).map((g) => g.id);
  const under = allUnder.filter((g) => !resting(g.id));

  const exercises: PlannedExercise[] = [];
  const groups: PlannedGroup[] = [];
  const leftOver: MuscleGroupId[] = [];
  let left = budget;
  const used = new Set<string>();

  for (const g of under) {
    const want = Math.min(Math.max(g.gap, 2), MAX_SETS_PER_GROUP);
    const sets = Math.min(want, left);
    if (sets < 2) { leftOver.push(g.id); continue; }
    left -= sets;

    const group = getMuscleGroup(g.id);
    const pool = candidates.filter((c) => c.group === g.id);
    // Sub-muscles, least trained first (ties shuffled). Groups with no
    // split use one null "sub" that matches everything.
    const subOrder: (string | null)[] = group.subs.length
      ? shuffled(group.subs.map((s) => s.id), rand)
          .sort((a, b) => week[g.id].subs[a] - week[g.id].subs[b])
      : [null];

    chunks(sets).forEach((n, i) => {
      const sub = subOrder[i % subOrder.length];
      const fits = (c: GeneratorCandidate) => !used.has(c.id) && (sub === null || c.sub === sub);
      const pick = shuffled(pool.filter(fits), rand)[0]
        ?? shuffled(pool.filter((c) => !used.has(c.id)), rand)[0];
      if (!pick) return;
      used.add(pick.id);
      exercises.push({ exerciseId: pick.id, group: g.id, sub: pick.sub, sets: n });
    });
    const planned = exercises.filter((e) => e.group === g.id).reduce((s, e) => s + e.sets, 0);
    groups.push({ group: g.id, before: week[g.id].sets, after: week[g.id].sets + planned });
  }

  return { exercises, groups, leftOver, recovering };
}

// ---------------------------------------------------------------------------
// Sample week, for trying the tab on an account (or local database) with
// nothing logged yet. Days are offsets from the week's Sunday.

const DEMO: [number, string, number][] = [
  // Sun: push
  [0, 'bench-press', 4], [0, 'incline-dumbbell-press', 4], [0, 'cable-fly', 3],
  [0, 'overhead-press', 3], [0, 'dumbbell-lateral-raise', 3], [0, 'tricep-pushdown', 4], [0, 'overhead-rope-press', 4],
  // Mon: pull
  [1, 'pull-up', 4], [1, 'bent-over-row', 4], [1, 'wide-grip-lat-pulldown', 3], [1, 'shrug', 3],
  [1, 'barbell-curl', 3], [1, 'hammer-curl', 3], [1, 'reverse-pec-deck', 3],
  // Tue: legs
  [2, 'squat', 4], [2, 'leg-press', 4], [2, 'leg-extension', 3], [2, 'leg-curl', 3], [2, 'hip-thrust', 3],
  // Wed: upper
  [3, 'parallels', 3], [3, 'skull-crusher', 4], [3, 'medial-one-arm-pull', 3], [3, 'v-bar-pushdown', 3],
  [3, 'seated-cable-row', 4], [3, 'biceps-preacher-curl', 3], [3, 'bayesian-curl', 3],
  // Thu: mixed
  [4, 'straight-bar-pushdown', 4], [4, 'bulgarian-split-squat', 4], [4, 'glute-kickback', 3],
  [4, 'hanging-leg-raise', 2], [4, 'plank', 2],
];

export function demoWeek(weekStartYmd: string): BodyWorkout[] {
  const [y, m, d] = weekStartYmd.split('-').map(Number);
  const days = new Map<number, BodyWorkout>();
  for (const [offset, exerciseId, n] of DEMO) {
    const dt = new Date(y, m - 1, d + offset);
    const date = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    let w = days.get(offset);
    if (!w) { w = { id: `demo-${offset}`, date, workoutName: 'Sample', exercises: [] }; days.set(offset, w); }
    w.exercises.push({ exerciseId, sets: Array.from({ length: n }, () => ({ kg: 20, reps: 10, seconds: null })) });
  }
  return [...days.values()];
}
