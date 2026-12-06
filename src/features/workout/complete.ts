import type { ExerciseRef, Workout } from "@/data/contract";
import type { Pr } from "@/features/stats/model";

/** One record line per exercise for a session: its best new PR (estimated 1RM, then weight, then reps). */
export function recordsFor(prs: readonly Pr[], workoutId: string): Pr[] {
  const rank = { e1rm: 0, weight: 1, reps: 2 } as const;
  const best = new Map<ExerciseRef, Pr>();
  for (const pr of prs) {
    if (pr.workout_id !== workoutId) continue;
    const current = best.get(pr.exercise_id);
    if (!current || rank[pr.kind] < rank[current.kind]) best.set(pr.exercise_id, pr);
  }
  return [...best.values()];
}

/**
 * The last finished session from the same workout before this one, from `history` (newest first),
 * for "vs last time". Undefined for an empty start or the first time.
 */
export function previousOfSameWorkout(
  session: Pick<Workout, "id" | "routine_id" | "started_at">,
  history: readonly Workout[],
): Workout | undefined {
  if (!session.routine_id) return undefined;
  return history.find(
    (w) =>
      w.id !== session.id &&
      w.routine_id === session.routine_id &&
      w.started_at < session.started_at,
  );
}
