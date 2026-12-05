import type { ExerciseRef, Routine, RoutineExercise, WorkoutExercise } from "@/data/contract";

/**
 * How a session's shape differs from the workout (plan) it started from, so Finish can offer to
 * update the plan. Only the shape counts: which exercises, how many sets each, and their order.
 * Weights, reps, notes and unticked sets don't.
 */
export type PlanChange =
  | { kind: "sets"; exercise_id: ExerciseRef; from: number; to: number }
  | { kind: "added"; exercise_id: ExerciseRef }
  | { kind: "removed"; exercise_id: ExerciseRef }
  | { kind: "order" };

/** "builtin:x#0", "builtin:x#1"…: tells apart an exercise that appears twice. */
function keyed<T extends { exercise_id: ExerciseRef }>(items: readonly T[]) {
  const seen = new Map<ExerciseRef, number>();
  return items.map((item) => {
    const n = seen.get(item.exercise_id) ?? 0;
    seen.set(item.exercise_id, n + 1);
    return { key: `${item.exercise_id}#${n}`, item };
  });
}

/** Exercises with at least one set: one whose sets were all deleted counts as removed. */
function withSets(exercises: readonly WorkoutExercise[]) {
  return exercises.filter((exercise) => exercise.sets.length > 0);
}

/** What changed from `routine` in this session (`exercises` as they stand, ticked or not). */
export function planChanges(routine: Routine, exercises: readonly WorkoutExercise[]): PlanChange[] {
  const plan = keyed(routine.exercises);
  const done = keyed(withSets(exercises));
  const planKeys = new Map(plan.map((p) => [p.key, p.item]));
  const doneKeys = new Set(done.map((d) => d.key));
  const changes: PlanChange[] = [];

  for (const { key, item } of done) {
    const planned = planKeys.get(key);
    if (!planned) changes.push({ kind: "added", exercise_id: item.exercise_id });
    else if (planned.sets.length !== item.sets.length) {
      changes.push({
        kind: "sets",
        exercise_id: item.exercise_id,
        from: planned.sets.length,
        to: item.sets.length,
      });
    }
  }
  for (const { key, item } of plan) {
    if (!doneKeys.has(key)) changes.push({ kind: "removed", exercise_id: item.exercise_id });
  }
  const kept = (keys: string[]) => keys.filter((k) => planKeys.has(k) && doneKeys.has(k));
  const planOrder = kept(plan.map((p) => p.key)).join(",");
  const doneOrder = kept(done.map((d) => d.key)).join(",");
  if (planOrder !== doneOrder) changes.push({ kind: "order" });
  return changes;
}

/**
 * The workout's exercises rebuilt from this session: its order, exercises and set counts. An
 * exercise that was in the plan keeps its rest, note and targets; an extra set copies the plan's
 * last set (with the type used today), and dropped sets go. New exercises bring their set types.
 */
export function updatedPlan(
  routine: Routine,
  exercises: readonly WorkoutExercise[],
): RoutineExercise[] {
  const planKeys = new Map(keyed(routine.exercises).map((p) => [p.key, p.item]));
  return keyed(withSets(exercises)).map(({ key, item }) => {
    const planned = planKeys.get(key);
    if (!planned) return fromSession(item);
    const last = planned.sets[planned.sets.length - 1];
    return {
      ...planned,
      sets: item.sets.map((set, i) => ({
        ...(planned.sets[i] ?? last ?? {}),
        set_type: set.set_type,
      })),
    };
  });
}

/** A new workout's exercises from a session (started empty): exercises, order and set types. */
export function planFromSession(exercises: readonly WorkoutExercise[]): RoutineExercise[] {
  return withSets(exercises).map(fromSession);
}

function fromSession(exercise: WorkoutExercise): RoutineExercise {
  return {
    exercise_id: exercise.exercise_id,
    ...(exercise.superset_group === undefined ? {} : { superset_group: exercise.superset_group }),
    sets: exercise.sets.map((set) => ({ set_type: set.set_type })),
  };
}
