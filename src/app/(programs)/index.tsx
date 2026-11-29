import { useRouter } from "expo-router";
import { useState } from "react";
import {
  Alert,
  Pressable,
  RefreshControl,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";

import { Card, DashedButton, IconAction, PageHeader, Pill, PillRow } from "@/components/glas";
import { DragList, DragScroll, useDragHandle } from "@/components/drag-list";
import { Icon } from "@/components/icon";
import { ReorderList } from "@/components/reorder-list";
import { Button, EmptyState, Label, Screen } from "@/components/ui";
import { Spacing } from "@/constants/theme";
import { describeExercise } from "@/data/catalogue";
import type { Exercise, Routine, RoutineFolder, Timestamp, Workout } from "@/data/contract";
import type { RoutineGroup } from "@/data/routines";
import { useLiveQuery, useRepositories } from "@/data/database-provider";
import { useMoveWorkout } from "@/features/routines/use-move-workout";
import { formatHours, formatTotalWeight } from "@/features/stats/format";
import { nextUpByFolder } from "@/features/stats/model";
import { summarise } from "@/features/workout/session";
import { restTimer } from "@/features/workout/rest-timer";
import { startSession } from "@/features/workout/start";
import { ElapsedTime } from "@/features/workout/timers";
import { ExerciseMenu } from "@/features/workout/exercise-menu";
import { useSyncOnFocus, useSyncRefresh } from "@/sync/sync-provider";
import { useTheme } from "@/hooks/use-theme";
import { relativeDay } from "@/lib/relative-day";

const GAP = Spacing.two;

type Group = { folder?: RoutineFolder; title: string; routines: Routine[] };

/**
 * Programs, the home tab: resume or start a workout, then each Program as a collapsible group of
 * Workout cards, two to a row. Hold a Program's name and drag to move it up or down.
 */
export default function ProgramsScreen() {
  const router = useRouter();
  const repos = useRepositories();
  const { width } = useWindowDimensions();
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  // The ⋯ menu of one workout card.
  const [menuFor, setMenuFor] = useState<Routine | null>(null);
  const mover = useMoveWorkout();
  const { refreshing, onRefresh } = useSyncRefresh();
  useSyncOnFocus();
  // Long-press a workout card to drag that program's workouts into a new order.
  const [reordering, setReordering] = useState<{
    folderId?: string;
    title: string;
    routines: Routine[];
  } | null>(null);
  // Programs in the order just dragged, shown until the database's order changes (to this one,
  // once saved, or anything a sync brings in). `base` is the saved order at the time of the drag.
  const [dragged, setDragged] = useState<{ ids: string[]; base: string } | null>(null);
  const query = useLiveQuery(async (r) => {
    const [grouped, custom, lastDone, active, latest, settings] = await Promise.all([
      r.routines.listGrouped(),
      r.exercises.listAll(),
      r.workouts.lastDoneByRoutine(),
      r.workouts.getActive(),
      r.workouts.listHistory({ limit: 1 }),
      r.settings.get(),
    ]);
    const done = latest[0];
    // "Workout saved" for a quarter of an hour after finishing.
    const justFinished =
      done?.ended_at !== undefined && Date.now() - Date.parse(done.ended_at) < 15 * 60_000
        ? done
        : undefined;
    return {
      grouped,
      custom: new Map(custom.map((e) => [e.id, e])),
      lastDone,
      active,
      justFinished,
      settings,
    };
  }, []);

  const savedOrder = query.data?.grouped.folders.map((g) => g.folder.id).join(",") ?? "";
  const folderOrder = dragged && dragged.base === savedOrder ? dragged.ids : null;

  const openActive = () => router.navigate("/active");
  const start = (routine?: Routine) => void startSession(repos, openActive, routine);
  const newRoutine = (folderId?: string) =>
    router.push({ pathname: "/routines/edit", params: folderId ? { folder: folderId } : {} });
  const newFolder = () => router.push("/routines/folder");
  const editFolder = (id: string) => router.push({ pathname: "/routines/folder", params: { id } });
  const toggle = (key: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const confirmDelete = (routine: Routine) =>
    Alert.alert(`Delete ${routine.name}?`, "Sessions you logged from it stay in History.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => void repos.routines.remove(routine.id),
      },
    ]);
  const showNewMenu = () =>
    Alert.alert("Create", undefined, [
      { text: "New program", onPress: newFolder },
      { text: "New workout", onPress: () => newRoutine() },
      { text: "Cancel", style: "cancel" },
    ]);

  const header = (
    <PageHeader
      title="Programs"
      right={
        <IconAction icon="add" label="New program or workout" tone="tint" onPress={showNewMenu} />
      }
    />
  );
  if (reordering) {
    const move = (from: number, to: number) => {
      const next = [...reordering.routines];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved!);
      setReordering({ ...reordering, routines: next });
      void repos.routines.reorder(
        reordering.folderId,
        next.map((r) => r.id),
      );
    };
    return (
      <Screen>
        <PageHeader title={reordering.title} subtitle="Workout order" />
        <ReorderList
          items={reordering.routines.map((r) => ({
            key: r.id,
            name: r.name,
            detail: `${r.exercises.length} ${r.exercises.length === 1 ? "exercise" : "exercises"}`,
          }))}
          onMove={move}
          onDone={() => setReordering(null)}
        />
      </Screen>
    );
  }
  if (!query.data) return <Screen>{header}</Screen>;
  const { grouped, custom, lastDone, active, justFinished, settings } = query.data;
  const programs: Group[] = inOrder(grouped.folders, folderOrder).map((g) => ({
    folder: g.folder,
    title: g.folder.name,
    routines: g.routines,
  }));
  const unfiled: Group | null =
    grouped.unfiled.length > 0
      ? {
          title: grouped.folders.length > 0 ? "Other workouts" : "My workouts",
          routines: grouped.unfiled,
        }
      : null;
  const nextUp = nextUpByFolder(grouped.folders, lastDone);
  const empty = programs.length === 0 && !unfiled;
  const cardWidth = (width - Spacing.three * 2 - GAP) / 2;
  const moveProgram = (from: number, to: number) => {
    const ids = programs.map((g) => g.folder!.id);
    const [moved] = ids.splice(from, 1);
    ids.splice(to, 0, moved!);
    setDragged({ ids, base: savedOrder });
    void repos.routines.reorderFolders(ids);
  };

  const renderGroup = (group: Group, drag?: DragHandle) => {
    const key = group.folder?.id ?? "unfiled";
    const open = !collapsed.has(key);
    return (
      <GroupView
        group={group}
        open={open}
        drag={drag}
        onToggle={() => toggle(key)}
        onAdd={group.folder ? () => newRoutine(group.folder!.id) : undefined}
        onEdit={group.folder ? () => editFolder(group.folder!.id) : undefined}
      >
        {group.routines.length === 0 ? (
          <Label tone="secondary" size="small">
            No workouts in this program yet. Tap + to add one.
          </Label>
        ) : (
          <View style={styles.grid}>
            {group.routines.map((routine) => (
              <WorkoutCard
                key={routine.id}
                routine={routine}
                custom={custom}
                lastDone={lastDone.get(routine.id)}
                nextUp={nextUp.has(routine.id)}
                width={cardWidth}
                onPress={() =>
                  router.push({ pathname: "/routines/[id]", params: { id: routine.id } })
                }
                onStart={() => start(routine)}
                onMore={() => setMenuFor(routine)}
                onReorder={
                  group.routines.length > 1
                    ? () =>
                        setReordering({
                          folderId: group.folder?.id,
                          title: group.title,
                          routines: group.routines,
                        })
                    : undefined
                }
              />
            ))}
          </View>
        )}
      </GroupView>
    );
  };

  return (
    <Screen>
      {header}
      <DragScroll
        contentStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        {active ? (
          <ResumeBanner
            workout={active}
            onPress={openActive}
            onDiscard={() =>
              Alert.alert(
                "Discard workout?",
                `Everything logged in ${active.name} is thrown away.`,
                [
                  { text: "Keep it", style: "cancel" },
                  {
                    text: "Discard",
                    style: "destructive",
                    onPress: () => {
                      restTimer.stop();
                      void repos.workouts.remove(active.id);
                    },
                  },
                ],
              )
            }
          />
        ) : (
          <>
            {justFinished ? (
              <FinishedCard workout={justFinished} unit={settings.weight_unit} />
            ) : null}
            <DashedButton title="Start an empty workout" onPress={() => start()} />
          </>
        )}

        {empty ? (
          <View style={styles.empty}>
            <EmptyState
              title="No programs yet"
              message="Make a program like Push/Pull/Legs, add its workouts (Push, Pull, Legs), then start one when you train."
            />
            <Button title="New program" onPress={newFolder} />
            <Button title="New workout" tone="plain" onPress={() => newRoutine()} />
          </View>
        ) : (
          <>
            <DragList
              data={programs}
              keyOf={(group) => group.folder!.id}
              gap={Spacing.three}
              onMove={moveProgram}
              renderItem={(group) => (
                <DraggableGroup>{(drag) => renderGroup(group, drag)}</DraggableGroup>
              )}
            />
            {unfiled ? renderGroup(unfiled) : null}
          </>
        )}
      </DragScroll>
      {menuFor ? (
        <ExerciseMenu
          title={menuFor.name}
          onClose={() => setMenuFor(null)}
          actions={[
            { label: "Start", icon: "play_arrow", onPress: () => start(menuFor) },
            {
              label: "Edit",
              icon: "edit",
              onPress: () =>
                router.push({ pathname: "/routines/edit", params: { id: menuFor.id } }),
            },
            { label: "Move to…", icon: "drive_file_move", onPress: () => mover.open(menuFor) },
            {
              label: "Delete",
              icon: "delete",
              danger: true,
              onPress: () => confirmDelete(menuFor),
            },
          ]}
        />
      ) : null}
      {mover.sheet}
      {mover.toast}
    </Screen>
  );
}

type DragHandle = ReturnType<typeof useDragHandle>;

/** Programs in `order` (ids just dragged into place); any not listed keep their place after them. */
function inOrder(groups: readonly RoutineGroup[], order: readonly string[] | null): RoutineGroup[] {
  if (!order) return [...groups];
  const rank = new Map(order.map((id, i) => [id, i]));
  return [...groups].sort(
    (a, b) => (rank.get(a.folder.id) ?? order.length) - (rank.get(b.folder.id) ?? order.length),
  );
}

/** Gives a Program's group its drag handle (only inside the DragList). */
function DraggableGroup({ children }: { children: (drag: DragHandle) => React.ReactNode }) {
  return children(useDragHandle());
}

/**
 * One Program (or the unfiled workouts): a header to fold it, + and ⋯ for a Program, then its
 * workouts. With `drag`, holding the name drags the Program; while dragging, only headers show.
 */
function GroupView({
  group,
  open,
  drag,
  onToggle,
  onAdd,
  onEdit,
  children,
}: {
  group: Group;
  open: boolean;
  drag?: DragHandle;
  onToggle: () => void;
  onAdd?: () => void;
  onEdit?: () => void;
  children: React.ReactNode;
}) {
  const dragging = drag?.collapsed ?? false;
  return (
    <View style={styles.group}>
      <View ref={drag?.ref} style={styles.groupHeader} collapsable={false}>
        <Pressable
          onPress={onToggle}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={`${group.title}, ${group.routines.length} workouts`}
          accessibilityHint={drag ? "Hold and drag to move this program" : undefined}
          style={styles.groupTitle}
          {...drag?.handle}
        >
          <Icon
            name={dragging ? "drag_indicator" : open ? "expand_more" : "chevron_right"}
            size={22}
          />
          <Label size="heading" numberOfLines={1} style={styles.shrink}>
            {group.title}
          </Label>
          <Pill label={String(group.routines.length)} />
        </Pressable>
        {onAdd && !dragging ? (
          <IconAction icon="add" label={`Add a workout to ${group.title}`} onPress={onAdd} />
        ) : null}
        {onEdit && !dragging ? (
          <IconAction icon="more_horiz" label={`Edit ${group.title}`} onPress={onEdit} />
        ) : null}
      </View>
      {open && !dragging ? children : null}
    </View>
  );
}

/**
 * The workout in progress (also after the app was closed or killed: it's saved as you go and the
 * clock runs from when it started). Tap to resume; the bin discards it.
 */
function ResumeBanner({
  workout,
  onPress,
  onDiscard,
}: {
  workout: Workout;
  onPress: () => void;
  onDiscard: () => void;
}) {
  const theme = useTheme();
  const { completedSets } = summarise(workout.exercises);
  const total = workout.exercises.reduce((n, e) => n + e.sets.length, 0);
  return (
    <Card
      active
      onPress={onPress}
      accessibilityLabel={`${workout.name} in progress, ${completedSets} of ${total} sets done. Resume`}
      style={styles.banner}
    >
      <Icon name="play_arrow" size={28} color={theme.tint} />
      <View style={styles.flex}>
        <Label tone="tint" size="heading" numberOfLines={1}>
          {workout.name}
        </Label>
        <Label tone="secondary" size="small">
          Unfinished workout
        </Label>
        <View style={styles.bannerMeta}>
          <ElapsedTime startedAt={workout.started_at} />
          <Label tone="secondary">
            · {completedSets} of {total} sets
          </Label>
        </View>
      </View>
      <IconAction icon="delete" label={`Discard ${workout.name}`} onPress={onDiscard} />
      <View style={[styles.resume, { backgroundColor: theme.tint }]}>
        <Label style={{ color: theme.onTint }} size="small">
          Resume
        </Label>
      </View>
    </Card>
  );
}

function FinishedCard({ workout, unit }: { workout: Workout; unit: "kg" | "lb" }) {
  const { completedSets, volumeKg } = summarise(workout.exercises);
  const seconds = (Date.parse(workout.ended_at!) - Date.parse(workout.started_at)) / 1000;
  return (
    <Card active accessibilityLabel="Workout saved">
      <Label size="heading" tone="tint">
        Workout saved
      </Label>
      <Label>{workout.name}</Label>
      <PillRow>
        <Pill label={formatHours(seconds)} icon="schedule" />
        <Pill label={`${completedSets} sets`} />
        {volumeKg > 0 ? <Pill label={formatTotalWeight(volumeKg, unit)} /> : null}
      </PillRow>
    </Card>
  );
}

function WorkoutCard({
  routine,
  custom,
  lastDone,
  nextUp,
  width,
  onPress,
  onStart,
  onMore,
  onReorder,
}: {
  routine: Routine;
  custom: ReadonlyMap<string, Exercise>;
  lastDone?: Timestamp;
  nextUp: boolean;
  width: number;
  onPress: () => void;
  onStart: () => void;
  onMore: () => void;
  onReorder?: () => void;
}) {
  const theme = useTheme();
  const count = routine.exercises.length;
  return (
    <Card
      onPress={onPress}
      onLongPress={onReorder}
      accessibilityLabel={routine.name}
      accessibilityHint={onReorder ? "Long-press to change the order of workouts" : undefined}
      style={[styles.card, { width }]}
    >
      <View style={styles.cardTop}>
        <Label size="heading" numberOfLines={2} style={styles.flex}>
          {routine.name}
        </Label>
        <IconAction
          icon="play_arrow"
          label={`Start ${routine.name}`}
          tone="tint"
          onPress={onStart}
        />
      </View>
      <Label tone="secondary" size="small" numberOfLines={3} style={styles.flex}>
        {exerciseNames(routine, custom)}
      </Label>
      <PillRow>
        {nextUp ? (
          <Pill label="Next up" tone="accent" />
        ) : (
          <Pill label={`${count} ${count === 1 ? "exercise" : "exercises"}`} />
        )}
      </PillRow>
      <View style={styles.lastDone}>
        <Icon name="schedule" size={14} color={theme.textSecondary} />
        <Label tone="secondary" size="small" style={styles.flex} numberOfLines={1}>
          {lastDone ? relativeDay(lastDone) : "Not done yet"}
        </Label>
        <IconAction
          icon="more_horiz"
          label={`More for ${routine.name}`}
          size={20}
          onPress={onMore}
        />
      </View>
    </Card>
  );
}

function exerciseNames(routine: Routine, custom: ReadonlyMap<string, Exercise>): string {
  if (routine.exercises.length === 0) return "No exercises";
  return routine.exercises
    .map((e) => describeExercise(e.exercise_id, custom.get(e.exercise_id)).name)
    .join(", ");
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.five * 2,
    gap: Spacing.three,
  },
  empty: { gap: Spacing.three },
  group: { gap: Spacing.two },
  groupHeader: { flexDirection: "row", alignItems: "center" },
  groupTitle: { flex: 1, flexDirection: "row", alignItems: "center", gap: Spacing.one + 2 },
  shrink: { flexShrink: 1 },
  flex: { flex: 1 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: GAP },
  card: { minHeight: 150 },
  cardTop: { flexDirection: "row", alignItems: "flex-start", marginRight: -8, marginTop: -6 },
  lastDone: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginRight: -8,
    marginBottom: -6,
  },
  banner: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  bannerMeta: { flexDirection: "row", alignItems: "center", gap: 4 },
  resume: { borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6 },
});
