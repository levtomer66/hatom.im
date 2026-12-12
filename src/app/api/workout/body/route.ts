import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import WorkoutModel from '@/models/Workout';
import { requireSignedIn } from '@/lib/auth-helpers';

// GET /api/workout/body?from=YYYY-MM-DD&to=YYYY-MM-DD
//
// The caller's workouts dated from..to (inclusive), in progress or
// completed, trimmed to what the My Body tab counts: each exercise's id and
// its sets' reps/seconds. One query on the userId_1_date_-1 index instead
// of the list → per-id fan-out. Grouping into muscles happens on the client
// (src/lib/workout-body.ts), where custom exercises' categories are known.
// Also serves the recovery view's last few days (it may cross weeks).

const YMD = /^\d{4}-\d{2}-\d{2}$/;

function nextDay(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + 1));
  return dt.toISOString().slice(0, 10);
}

export async function GET(request: NextRequest) {
  const gate = await requireSignedIn();
  if (gate instanceof NextResponse) return gate;
  const userId = gate.session.user.email;

  const params = new URL(request.url).searchParams;
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  if (!YMD.test(from) || !YMD.test(to) || from > to) {
    return NextResponse.json({ error: 'from and to must be YYYY-MM-DD, from ≤ to' }, { status: 400 });
  }

  try {
    if (mongoose.connection.readyState < 1) await mongoose.connect(process.env.MONGODB_URI!);
    // `date` is a YYYY-MM-DD string (older docs: a full ISO string), so a
    // string range catches both: '2026-12-12T…' sorts below '2026-12-13'.
    const docs = await WorkoutModel.find(
      { userId, date: { $gte: from, $lt: nextDay(to) } },
      { workoutName: 1, date: 1, isCompleted: 1, createdAt: 1, 'exercises.exerciseId': 1, 'exercises.sets.reps': 1, 'exercises.sets.seconds': 1 },
    ).sort({ date: 1 }).lean();

    return NextResponse.json(docs.map((w) => ({
      id: String(w._id),
      date: String(w.date),
      workoutName: w.workoutName,
      isCompleted: !!w.isCompleted,
      // When the workout started (the doc is created on Start): the recovery
      // clock in workout-recovery.ts counts from here, not from the finish.
      startedAt: w.createdAt ? new Date(w.createdAt as string | Date).toISOString() : null,
      exercises: (w.exercises ?? []).map((e: { exerciseId: string; sets?: { reps?: number | null; seconds?: number | null }[] }) => ({
        exerciseId: e.exerciseId,
        sets: (e.sets ?? []).map((s) => ({ reps: s.reps ?? null, seconds: s.seconds ?? null })),
      })),
    })));
  } catch (error) {
    console.error('Error fetching body week:', error);
    return NextResponse.json({ error: 'Failed to fetch workouts' }, { status: 500 });
  }
}
