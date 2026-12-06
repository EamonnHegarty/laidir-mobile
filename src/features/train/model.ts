import type { RoutineGroup } from "@/data/routines";
import { bucketStart, nextUpByFolder } from "@/features/stats/model";

/**
 * The Program Train shows: the one picked last (if it still exists), else the one holding the
 * workout done most recently, else the first.
 */
export function currentGroup(
  folders: readonly RoutineGroup[],
  saved: string | undefined,
  lastDone: ReadonlyMap<string, string>,
): RoutineGroup | undefined {
  const picked = folders.find((g) => g.folder.id === saved);
  if (picked) return picked;
  let best: { group: RoutineGroup; at: string } | undefined;
  for (const group of folders) {
    for (const routine of group.routines) {
      const at = lastDone.get(routine.id);
      if (at !== undefined && (!best || at > best.at)) best = { group, at };
    }
  }
  return best?.group ?? folders[0];
}

/**
 * The workout to suggest in a Program: Next up's rotation (pinned workouts left out), or its first
 * workout in rotation when none has been done yet.
 */
export function suggestedId(
  group: RoutineGroup,
  lastDone: ReadonlyMap<string, string>,
  pinned: ReadonlySet<string>,
): string | undefined {
  const [next] = nextUpByFolder([group], lastDone, pinned);
  if (next) return next;
  return (group.routines.find((r) => !pinned.has(r.id)) ?? group.routines[0])?.id;
}

/** Monday to Sunday of this week (local time), and whether a session started on each day. */
export function weekDays(
  startedAt: readonly string[],
  now: Date,
): { date: Date; trained: boolean; today: boolean }[] {
  const monday = bucketStart(now, "week");
  const key = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  const trained = new Set(startedAt.map((iso) => key(new Date(iso))));
  return Array.from({ length: 7 }, (_, i) => {
    const date = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
    return { date, trained: trained.has(key(date)), today: key(date) === key(now) };
  });
}
