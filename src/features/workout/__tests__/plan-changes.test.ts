import type { Routine, WorkoutExercise } from "@/data/contract";

import { planChanges, planFromSession, updatedPlan } from "../plan-changes";
import { addExercises, addSet, moveExercise, removeSet, sessionFromRoutine } from "../session";

const BENCH = "builtin:barbell-bench-press";
const PULL = "builtin:pull-up";
const RAISE = "builtin:dumbbell-lateral-raise";

const routine: Routine = {
  id: "00000000-0000-4000-8000-000000000001",
  type: "ROUTINE",
  schema_version: 1,
  created_at: "2026-11-15T09:00:00.000Z",
  updated_at: "2026-11-15T09:00:00.000Z",
  deleted_at: null,
  name: "Push",
  exercises: [
    {
      exercise_id: BENCH,
      rest_seconds: 180,
      notes: "Pause on the chest",
      sets: [
        { set_type: "warmup", target_reps_min: 10, target_weight_kg: 40 },
        { set_type: "normal", target_reps_min: 6, target_reps_max: 8, target_weight_kg: 80 },
      ],
    },
    {
      exercise_id: RAISE,
      sets: [
        { set_type: "normal", target_reps_min: 12 },
        { set_type: "normal", target_reps_min: 12 },
        { set_type: "normal", target_reps_min: 12 },
      ],
    },
  ],
};

const tickAll = (exercises: WorkoutExercise[]) =>
  exercises.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, completed: true })) }));

describe("plan changes", () => {
  it("sees nothing when the session kept the plan's shape, ticked or not", () => {
    const session = sessionFromRoutine(routine);
    expect(planChanges(routine, session)).toEqual([]);
    expect(planChanges(routine, tickAll(session))).toEqual([]);
  });

  it("sees a set removed (3 → 2) and a set added", () => {
    let session = sessionFromRoutine(routine);
    session = removeSet(session, 1, 2);
    session = addSet(session, 0);
    expect(planChanges(routine, session)).toEqual([
      { kind: "sets", exercise_id: BENCH, from: 2, to: 3 },
      { kind: "sets", exercise_id: RAISE, from: 3, to: 2 },
    ]);
  });

  it("sees exercises added, removed (or emptied) and a new order", () => {
    const added = addExercises(sessionFromRoutine(routine), [PULL]);
    expect(planChanges(routine, added)).toEqual([{ kind: "added", exercise_id: PULL }]);

    const emptied = sessionFromRoutine(routine).map((e, i) => (i === 1 ? { ...e, sets: [] } : e));
    expect(planChanges(routine, emptied)).toEqual([{ kind: "removed", exercise_id: RAISE }]);

    const moved = moveExercise(sessionFromRoutine(routine), 0, 1);
    expect(planChanges(routine, moved)).toEqual([{ kind: "order" }]);
  });

  it("tells apart the same exercise done twice", () => {
    const twice = addExercises(sessionFromRoutine(routine), [BENCH]);
    expect(planChanges(routine, twice)).toEqual([{ kind: "added", exercise_id: BENCH }]);
  });
});

describe("updated plan", () => {
  it("keeps rest, note and targets, copies the last set for extras and drops removed sets", () => {
    let session = sessionFromRoutine(routine);
    session = addSet(session, 0);
    session = removeSet(session, 1, 2);
    session = addExercises(session, [PULL]);
    expect(updatedPlan(routine, session)).toEqual([
      {
        exercise_id: BENCH,
        rest_seconds: 180,
        notes: "Pause on the chest",
        sets: [
          { set_type: "warmup", target_reps_min: 10, target_weight_kg: 40 },
          { set_type: "normal", target_reps_min: 6, target_reps_max: 8, target_weight_kg: 80 },
          { set_type: "normal", target_reps_min: 6, target_reps_max: 8, target_weight_kg: 80 },
        ],
      },
      {
        exercise_id: RAISE,
        sets: [
          { set_type: "normal", target_reps_min: 12 },
          { set_type: "normal", target_reps_min: 12 },
        ],
      },
      {
        exercise_id: PULL,
        sets: [{ set_type: "normal" }, { set_type: "normal" }, { set_type: "normal" }],
      },
    ]);
  });

  it("follows the session's order and leaves out removed exercises", () => {
    const session = moveExercise(sessionFromRoutine(routine), 0, 1).slice(0, 1);
    expect(updatedPlan(routine, session).map((e) => e.exercise_id)).toEqual([RAISE]);
  });
});

describe("plan from a session started empty", () => {
  it("takes exercises, order and set types, skipping exercises with no sets", () => {
    const session: WorkoutExercise[] = [
      {
        exercise_id: PULL,
        sets: [
          { set_type: "warmup", completed: true, reps: 5 },
          { set_type: "normal", completed: true, reps: 8 },
        ],
      },
      { exercise_id: RAISE, sets: [] },
    ];
    expect(planFromSession(session)).toEqual([
      { exercise_id: PULL, sets: [{ set_type: "warmup" }, { set_type: "normal" }] },
    ]);
  });
});
