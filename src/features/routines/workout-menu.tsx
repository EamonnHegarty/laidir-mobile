import { useRouter } from "expo-router";
import { useState } from "react";
import { Alert } from "react-native";

import type { Routine } from "@/data/contract";
import { useRepositories } from "@/data/database-provider";
import { ExerciseMenu } from "@/features/workout/exercise-menu";
import { startSession } from "@/features/workout/start";

import { useMoveWorkout } from "./use-move-workout";

/**
 * The ⋯ menu of a workout card: Start, Edit, Leave out of / Include in Next up, Duplicate, Move to…,
 * Delete. `open(routine, pinned)` shows it (`pinned` = left out of Next up); render `element`.
 */
export function useWorkoutMenu() {
  const router = useRouter();
  const repos = useRepositories();
  const mover = useMoveWorkout();
  const [menuFor, setMenuFor] = useState<{ routine: Routine; pinned: boolean } | null>(null);

  const confirmDelete = (routine: Routine) =>
    Alert.alert(`Delete ${routine.name}?`, "Sessions you logged from it stay in History.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => void repos.routines.remove(routine.id),
      },
    ]);

  const element = (
    <>
      {menuFor ? (
        <ExerciseMenu
          title={menuFor.routine.name}
          onClose={() => setMenuFor(null)}
          actions={[
            {
              label: "Start",
              icon: "play_arrow",
              onPress: () =>
                void startSession(repos, () => router.navigate("/active"), menuFor.routine),
            },
            {
              label: "Edit",
              icon: "edit",
              onPress: () =>
                router.push({ pathname: "/routines/edit", params: { id: menuFor.routine.id } }),
            },
            {
              label: menuFor.pinned ? "Include in Next up" : "Leave out of Next up",
              icon: menuFor.pinned ? "playlist_add" : "playlist_remove",
              onPress: () => void repos.settings.setPinned(menuFor.routine.id, !menuFor.pinned),
            },
            {
              label: "Duplicate",
              icon: "content_copy",
              onPress: () => void repos.routines.duplicate(menuFor.routine.id),
            },
            {
              label: "Move to…",
              icon: "drive_file_move",
              onPress: () => mover.open(menuFor.routine),
            },
            {
              label: "Delete",
              icon: "delete",
              danger: true,
              onPress: () => confirmDelete(menuFor.routine),
            },
          ]}
        />
      ) : null}
      {mover.sheet}
      {mover.toast}
    </>
  );

  return {
    open: (routine: Routine, pinned: boolean) => setMenuFor({ routine, pinned }),
    element,
  };
}
