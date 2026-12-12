import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import WorkoutModel from '@/models/Workout';
import { requireSignedIn } from '@/lib/auth-helpers';
import { computeWorkoutStats } from '@/lib/workout-stats';
import { computeXpSummary, type XpWorkout } from '@/lib/workout-xp';
import type { Workout } from '@/types/workout';

async function connectDB() {
  if (mongoose.connection.readyState >= 1) return;
  await mongoose.connect(process.env.MONGODB_URI!);
}

// GET /api/workout/xp?today=YYYY-MM-DD&workoutId=<id>
//
// The signed-in user's XP, level and weekly streak, derived from all their
// completed workouts on every call (nothing is stored; see workout-xp.ts).
// `today` is the client's local day for the streak; `workoutId` asks for
// that workout's own award and the level before it (the finish screen).
export async function GET(request: NextRequest) {
  const gate = await requireSignedIn();
  if (gate instanceof NextResponse) return gate;
  const userId = gate.session.user.email;

  try {
    await connectDB();
    const params = new URL(request.url).searchParams;
    const todayRaw = params.get('today') ?? '';
    const todayYmd = /^\d{4}-\d{2}-\d{2}$/.test(todayRaw) ? todayRaw : new Date().toISOString().slice(0, 10);
    const focusId = params.get('workoutId');

    const docs = await WorkoutModel.find(
      { userId, isCompleted: true },
      { date: 1, exercises: 1, bodyweightKg: 1 },
    )
      .sort({ date: 1, createdAt: 1 })
      .lean();

    const workouts: XpWorkout[] = docs.map((d) => {
      const stats = computeWorkoutStats(d as unknown as Pick<Workout, 'exercises' | 'bodyweightKg'>);
      return {
        id: String(d._id),
        date: String(d.date ?? ''),
        setsLogged: stats.setsLogged,
        totalVolumeKg: stats.totalVolumeKg,
      };
    });

    return NextResponse.json(computeXpSummary(workouts, { todayYmd, focusId }));
  } catch (error) {
    console.error('Error computing XP:', error);
    return NextResponse.json({ error: 'Failed to compute XP' }, { status: 500 });
  }
}
