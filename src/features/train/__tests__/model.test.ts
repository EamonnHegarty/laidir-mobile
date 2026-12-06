import type { RoutineGroup } from "@/data/routines";

import { currentGroup, suggestedId, weekDays } from "../model";

const group = (id: string, routines: string[]) =>
  ({
    folder: { id, name: id },
    routines: routines.map((r) => ({ id: r, name: r })),
  }) as unknown as RoutineGroup;

describe("currentGroup", () => {
  const a = group("a", ["a1", "a2"]);
  const b = group("b", ["b1", "b2"]);

  it("is the one picked, else the one done most recently, else the first", () => {
    expect(currentGroup([a, b], "b", new Map())).toBe(b);
    expect(
      currentGroup(
        [a, b],
        "gone",
        new Map([
          ["b2", "2026-12-03"],
          ["a1", "2026-12-01"],
        ]),
      ),
    ).toBe(b);
    expect(currentGroup([a, b], undefined, new Map())).toBe(a);
    expect(currentGroup([], undefined, new Map())).toBeUndefined();
  });
});

describe("suggestedId", () => {
  const week = group("w", ["d1", "d2", "d3", "daily"]);

  it("follows the rotation and leaves pinned workouts out", () => {
    const done = new Map([
      ["d1", "2026-11-30"],
      ["daily", "2026-12-06"],
    ]);
    expect(suggestedId(week, done, new Set(["daily"]))).toBe("d2");
  });

  it("starts at the first workout in rotation when none is done", () => {
    expect(suggestedId(group("p", ["daily", "d1"]), new Map(), new Set(["daily"]))).toBe("d1");
  });
});

describe("weekDays", () => {
  it("runs Monday to Sunday and marks training days and today", () => {
    const now = new Date(2026, 11, 6, 15); // Sun 6 Dec 2026
    const days = weekDays(
      [new Date(2026, 10, 30, 19).toISOString(), new Date(2026, 11, 3, 18).toISOString()],
      now,
    );
    expect(days.map((d) => d.date.getDate())).toEqual([30, 1, 2, 3, 4, 5, 6]);
    expect(days.map((d) => d.trained)).toEqual([true, false, false, true, false, false, false]);
    expect(days[6]!.today).toBe(true);
  });
});
