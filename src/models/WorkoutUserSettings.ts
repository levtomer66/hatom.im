import { UpdateFilter } from 'mongodb';
import clientPromise from '@/lib/mongodb';
import { WorkoutUserSettings, ExerciseLoadPref, BodySex } from '@/types/workout';

// Per-user workout settings, one doc per user keyed by session email:
//   - bodyweightKg: current global bodyweight (feature 1), snapshotted onto
//     each workout at save time.
//   - exerciseLoad: per-exercise entry overrides (feature 2), keyed by
//     exerciseId (e.g. { 'bench-press': { entry: 'per-side', barWeightKg: 20 } }).
//   - bodySex: which figure the My Body map draws ('male' | 'female').
// Follows the typed-functions convention (no ODM wrapper), like WorkoutFeedPost.

const COLLECTION_NAME = 'workoutUserSettings';

interface WorkoutUserSettingsDocument {
  userId: string;
  bodyweightKg: number | null;
  exerciseLoad: Record<string, ExerciseLoadPref>;
  bodySex?: BodySex | null;
}

const DEFAULT_SETTINGS: WorkoutUserSettings = { bodyweightKg: null, exerciseLoad: {}, bodySex: null };

let indexEnsured: Promise<void> | null = null;

async function getCollection() {
  const client = await clientPromise;
  const col = client.db().collection<WorkoutUserSettingsDocument>(COLLECTION_NAME);
  if (!indexEnsured) {
    indexEnsured = col
      .createIndex({ userId: 1 }, { unique: true })
      .then(() => undefined)
      .catch((e) => {
        indexEnsured = null; // allow a later retry
        throw e;
      });
  }
  await indexEnsured;
  return col;
}

function toSettings(doc: WorkoutUserSettingsDocument | null): WorkoutUserSettings {
  if (!doc) return { ...DEFAULT_SETTINGS };
  return {
    bodyweightKg: doc.bodyweightKg ?? null,
    exerciseLoad: doc.exerciseLoad ?? {},
    bodySex: doc.bodySex ?? null,
  };
}

// Read a user's settings, defaulting to today's behaviour when none exist.
export async function getUserSettings(userId: string): Promise<WorkoutUserSettings> {
  const col = await getCollection();
  const doc = await col.findOne({ userId });
  return toSettings(doc);
}

// Set the user's current global bodyweight (kg), or clear it with null.
export async function setBodyweight(
  userId: string,
  bodyweightKg: number | null,
): Promise<WorkoutUserSettings> {
  const col = await getCollection();
  const doc = await col.findOneAndUpdate(
    { userId },
    { $set: { bodyweightKg } },
    { upsert: true, returnDocument: 'after' },
  );
  return toSettings(doc);
}

// Set (or clear with null) the figure the My Body map draws.
export async function setBodySex(userId: string, bodySex: BodySex | null): Promise<WorkoutUserSettings> {
  const col = await getCollection();
  const doc = await col.findOneAndUpdate(
    { userId },
    { $set: { bodySex } },
    { upsert: true, returnDocument: 'after' },
  );
  return toSettings(doc);
}

// Set (or clear, with null) the user's per-exercise entry override. A dotted
// field path updates just the one exercise's entry inside the exerciseLoad map.
export async function setExerciseLoadPref(
  userId: string,
  exerciseId: string,
  pref: ExerciseLoadPref | null,
): Promise<WorkoutUserSettings> {
  const col = await getCollection();
  const field = `exerciseLoad.${exerciseId}`;
  const update: UpdateFilter<WorkoutUserSettingsDocument> = pref
    ? { $set: { [field]: pref } }
    : { $unset: { [field]: '' } };
  const doc = await col.findOneAndUpdate(
    { userId },
    update,
    { upsert: true, returnDocument: 'after' },
  );
  return toSettings(doc);
}

// Moves a gear preference from one exercise to another in one write (used when
// a custom exercise is replaced by a built-in). `set`/`unset` come from
// moveLoadPref in src/lib/workout-replace-exercise.ts.
export async function applyExerciseLoadMove(
  userId: string,
  move: { set: Record<string, ExerciseLoadPref>; unset: string[] },
): Promise<void> {
  const col = await getCollection();
  const update: UpdateFilter<WorkoutUserSettingsDocument> = {};
  const set = Object.fromEntries(Object.entries(move.set).map(([id, pref]) => [`exerciseLoad.${id}`, pref]));
  if (Object.keys(set).length) update.$set = set;
  if (move.unset.length) update.$unset = Object.fromEntries(move.unset.map((id) => [`exerciseLoad.${id}`, '']));
  await col.updateOne({ userId }, update);
}
