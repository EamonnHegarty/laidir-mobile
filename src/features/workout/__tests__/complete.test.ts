import type { Workout } from "@/data/contract";
import type { Pr } from "@/features/stats/model";

import { previousOfSameWorkout, recordsFor } from "../complete";

const pr = (kind: Pr["kind"], exercise_id: string, workout_id = "w2"): Pr => ({
  kind,
  exercise_id,
  workout_id,
  performed_at: "2026-12-01T17:30:00.000Z",
  value: 1,
  set: {} as Pr["set"],
});

describe("recordsFor", () => {
  it("keeps one record per exercise, preferring est. 1RM, then weight", () => {
    const records = recordsFor(
      [pr("weight", "ohp"), pr("e1rm", "ohp"), pr("weight", "row"), pr("e1rm", "bench", "w1")],
      "w2",
    );
    expect(records.map((r) => [r.exercise_id, r.kind])).toEqual([
      ["ohp", "e1rm"],
      ["row", "weight"],
    ]);
  });
});

describe("previousOfSameWorkout", () => {
  const w = (id: string, routine_id: string | undefined, started_at: string) =>
    ({ id, routine_id, started_at }) as Workout;
  const history = [
    w("now", "day2", "2026-12-08T17:00:00Z"),
    w("other", "day1", "2026-12-07T17:00:00Z"),
    w("last", "day2", "2026-12-01T17:00:00Z"),
    w("older", "day2", "2026-11-24T17:00:00Z"),
  ];

  it("finds the last session of the same workout before this one", () => {
    expect(previousOfSameWorkout(history[0]!, history)?.id).toBe("last");
  });

  it("has nothing to compare for an empty start or a first time", () => {
    expect(
      previousOfSameWorkout(w("x", undefined, "2026-12-08T17:00:00Z"), history),
    ).toBeUndefined();
    expect(previousOfSameWorkout(history[3]!, history)).toBeUndefined();
  });
});
