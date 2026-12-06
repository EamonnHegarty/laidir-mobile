import { useRouter } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Card, IconAction, RowGroup } from "@/components/glas";
import { Icon } from "@/components/icon";
import { Button, EmptyState, Label, Screen, SectionHeader } from "@/components/ui";
import { Spacing } from "@/constants/theme";
import type { Routine, Timestamp } from "@/data/contract";
import { useLiveQuery, useRepositories } from "@/data/database-provider";
import { useWorkoutMenu } from "@/features/routines/workout-menu";
import { ExerciseMenu } from "@/features/workout/exercise-menu";
import { restTimer } from "@/features/workout/rest-timer";
import { summarise } from "@/features/workout/session";
import { startSession } from "@/features/workout/start";
import { ElapsedTime } from "@/features/workout/timers";
import { useTheme } from "@/hooks/use-theme";
import { relativeDay } from "@/lib/relative-day";
import { useSyncOnFocus, useSyncRefresh } from "@/sync/sync-provider";

import { currentGroup, suggestedId, weekDays } from "./model";

const weekday = new Intl.DateTimeFormat(undefined, { weekday: "narrow" });

/**
 * Train, the home tab in the new layout: this week at a glance, the suggested workout with a big
 * Start, pinned workouts (a daily one, say), then every workout in the current Program, each with
 * its own Start so any of them is one tap away. Other Programs switch the current one.
 */
export function TrainScreen() {
  const router = useRouter();
  const repos = useRepositories();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const menu = useWorkoutMenu();
  const [switching, setSwitching] = useState(false);
  const { refreshing, onRefresh } = useSyncRefresh();
  useSyncOnFocus();
  const query = useLiveQuery(async (r) => {
    const [grouped, lastDone, active, recent, pinned, saved] = await Promise.all([
      r.routines.listGrouped(),
      r.workouts.lastDoneByRoutine(),
      r.workouts.getActive(),
      r.workouts.listHistory({ limit: 40 }),
      r.settings.pinnedWorkouts(),
      r.settings.currentProgram(),
    ]);
    return { grouped, lastDone, active, recent, pinned: new Set(pinned), saved };
  }, []);

  const openActive = () => router.navigate("/active");
  const start = (routine?: Routine) => void startSession(repos, openActive, routine);
  const openWorkout = (routine: Routine) =>
    router.push({ pathname: "/routines/[id]", params: { id: routine.id } });
  const newMenu = () =>
    Alert.alert("Create", undefined, [
      { text: "New program", onPress: () => router.push("/routines/folder") },
      { text: "New workout", onPress: () => router.push("/routines/edit") },
      { text: "Cancel", style: "cancel" },
    ]);

  if (!query.data) return <Screen />;
  const { grouped, lastDone, active, recent, pinned, saved } = query.data;
  const group = currentGroup(grouped.folders, saved, lastDone);
  const all = [...grouped.folders.flatMap((g) => g.routines), ...grouped.unfiled];
  const pinnedRoutines = all.filter((r) => pinned.has(r.id));
  const suggested = group ? suggestedId(group, lastDone, pinned) : undefined;
  const next = group?.routines.find((r) => r.id === suggested);
  const others = grouped.folders.filter((g) => g !== group);
  const days = weekDays(
    recent.map((w) => w.started_at),
    new Date(),
  );
  const empty = all.length === 0;

  const row = (routine: Routine, isNext: boolean) => (
    <WorkoutRow
      key={routine.id}
      routine={routine}
      lastDone={lastDone.get(routine.id)}
      pinned={pinned.has(routine.id)}
      next={isNext}
      onOpen={() => openWorkout(routine)}
      onStart={() => start(routine)}
      onMore={() => menu.open(routine, pinned.has(routine.id))}
    />
  );

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + Spacing.three }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <View style={styles.header}>
          <View style={styles.flex}>
            <Label style={styles.title} accessibilityRole="header">
              Train
            </Label>
            {group ? (
              <Pressable
                onPress={() => setSwitching(true)}
                accessibilityRole="button"
                accessibilityLabel={`Program: ${group.folder.name}. Change program`}
                style={styles.switcher}
              >
                <Label tone="secondary" size="small" numberOfLines={1} style={styles.shrink}>
                  {group.folder.name}
                </Label>
                <Icon name="expand_more" size={18} color={theme.textSecondary} />
              </Pressable>
            ) : null}
          </View>
          <Pressable
            onPress={newMenu}
            accessibilityRole="button"
            accessibilityLabel="New program or workout"
            style={[styles.round, { backgroundColor: theme.backgroundElement }]}
          >
            <Icon name="add" size={22} color={theme.text} />
          </Pressable>
        </View>

        {active ? (
          <Card active onPress={openActive} style={styles.resume}>
            <View style={styles.flex}>
              <Label size="heading" numberOfLines={1}>
                {active.name}
              </Label>
              <View style={styles.inline}>
                <ElapsedTime startedAt={active.started_at} />
                <Label tone="secondary">
                  {" "}
                  · {summarise(active.exercises).completedSets} sets done
                </Label>
              </View>
            </View>
            <IconAction
              icon="delete"
              label={`Discard ${active.name}`}
              onPress={() =>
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
            <Button title="Resume" onPress={openActive} style={styles.resumeButton} />
          </Card>
        ) : null}

        <View style={styles.week} accessibilityLabel="This week">
          {days.map((d) => (
            <View
              key={d.date.toISOString()}
              style={styles.day}
              accessible
              accessibilityLabel={`${d.date.toDateString()}${d.trained ? ", trained" : ""}`}
            >
              <Label
                size="small"
                tone={d.today ? "default" : "secondary"}
                style={d.today ? styles.strong : undefined}
              >
                {weekday.format(d.date)}
              </Label>
              <View
                style={[
                  styles.dot,
                  d.trained
                    ? { backgroundColor: theme.tint }
                    : d.today
                      ? { borderWidth: 2, borderColor: theme.text }
                      : { backgroundColor: theme.backgroundElement },
                ]}
              >
                {d.trained ? <Icon name="check" size={16} color={theme.onTint} /> : null}
              </View>
            </View>
          ))}
        </View>

        {next && !active ? (
          <Card onPress={() => openWorkout(next)} style={styles.next}>
            <Label tone="tint" size="small" style={styles.caps}>
              Next up
            </Label>
            <Label style={styles.nextName}>{next.name}</Label>
            <Label tone="secondary" size="small">
              {next.exercises.length} exercises ·{" "}
              {next.exercises.reduce((n, e) => n + e.sets.length, 0)} sets ·{" "}
              {lastDone.get(next.id)
                ? `done ${relativeDay(lastDone.get(next.id)!)}`
                : "not done yet"}
            </Label>
            <Button
              title="Start workout"
              disabled={next.exercises.length === 0}
              onPress={() => start(next)}
              style={styles.startButton}
            />
          </Card>
        ) : null}

        {pinnedRoutines.length > 0 ? (
          <View>
            <SectionHeader>Pinned</SectionHeader>
            <RowGroup>{pinnedRoutines.map((r) => row(r, false))}</RowGroup>
          </View>
        ) : null}

        {group ? (
          <View>
            <SectionHeader>{group.folder.name}</SectionHeader>
            {group.routines.length === 0 ? (
              <Label tone="secondary" size="small" style={styles.hint}>
                No workouts in this program yet. Tap + to add one.
              </Label>
            ) : (
              <RowGroup>{group.routines.map((r) => row(r, r.id === suggested))}</RowGroup>
            )}
          </View>
        ) : null}

        {grouped.unfiled.length > 0 ? (
          <View>
            <SectionHeader>
              {grouped.folders.length > 0 ? "Other workouts" : "My workouts"}
            </SectionHeader>
            <RowGroup>{grouped.unfiled.map((r) => row(r, false))}</RowGroup>
          </View>
        ) : null}

        {others.length > 0 ? (
          <View>
            <SectionHeader>Other programs</SectionHeader>
            <RowGroup>
              {others.map((g) => (
                <Pressable
                  key={g.folder.id}
                  onPress={() => void repos.settings.setCurrentProgram(g.folder.id)}
                  accessibilityRole="button"
                  accessibilityLabel={`Switch to ${g.folder.name}`}
                  style={({ pressed }) => [
                    styles.row,
                    { borderBottomColor: theme.border },
                    pressed && { opacity: 0.6 },
                  ]}
                >
                  <View style={styles.flex}>
                    <Label numberOfLines={1}>{g.folder.name}</Label>
                    <Label tone="secondary" size="small">
                      {g.routines.length} workouts
                    </Label>
                  </View>
                  <Icon name="chevron_right" size={20} color={theme.textSecondary} />
                </Pressable>
              ))}
            </RowGroup>
          </View>
        ) : null}

        {empty ? (
          <View style={styles.emptyBox}>
            <EmptyState
              title="No programs yet"
              message="Make a program like Push/Pull/Legs, add its workouts (Push, Pull, Legs), then start one when you train."
            />
            <Button title="New program" onPress={() => router.push("/routines/folder")} />
          </View>
        ) : null}

        {!active ? (
          <Pressable
            onPress={() => start()}
            accessibilityRole="button"
            style={({ pressed }) => [styles.emptyStart, pressed && { opacity: 0.6 }]}
          >
            <Icon name="add" size={18} color={theme.textSecondary} />
            <Label tone="secondary">Start an empty workout</Label>
          </Pressable>
        ) : null}
      </ScrollView>
      {switching ? (
        <ExerciseMenu
          title="Show program"
          onClose={() => setSwitching(false)}
          actions={grouped.folders.map((g) => ({
            label: g.folder.name,
            icon: g === group ? "check" : "folder",
            onPress: () => void repos.settings.setCurrentProgram(g.folder.id),
          }))}
        />
      ) : null}
      {menu.element}
    </Screen>
  );
}

function WorkoutRow({
  routine,
  lastDone,
  pinned,
  next,
  onOpen,
  onStart,
  onMore,
}: {
  routine: Routine;
  lastDone?: Timestamp;
  pinned: boolean;
  next: boolean;
  onOpen: () => void;
  onStart: () => void;
  onMore: () => void;
}) {
  const theme = useTheme();
  const done = lastDone ? `done ${relativeDay(lastDone)}` : "not done yet";
  const subtitle = next ? `Next up · ${done}` : pinned ? `Pinned · ${done}` : done;
  return (
    <Pressable
      onPress={onOpen}
      onLongPress={onMore}
      accessibilityRole="button"
      accessibilityLabel={`${routine.name}, ${subtitle}`}
      accessibilityHint="Opens the workout. Long-press for more."
      style={({ pressed }) => [
        styles.row,
        { borderBottomColor: theme.border },
        pressed && { backgroundColor: theme.control },
      ]}
    >
      <View style={styles.flex}>
        <Label numberOfLines={1}>{routine.name}</Label>
        <Label size="small" tone={next ? "tint" : "secondary"} numberOfLines={1}>
          {subtitle.charAt(0).toUpperCase() + subtitle.slice(1)}
        </Label>
      </View>
      <IconAction icon="more_horiz" label={`More for ${routine.name}`} size={20} onPress={onMore} />
      <Pressable
        onPress={onStart}
        disabled={routine.exercises.length === 0}
        accessibilityRole="button"
        accessibilityLabel={`Start ${routine.name}`}
        hitSlop={4}
        style={({ pressed }) => [
          styles.play,
          { backgroundColor: theme.control },
          (pressed || routine.exercises.length === 0) && { opacity: 0.5 },
        ]}
      >
        <Icon name="play_arrow" size={22} color={theme.text} />
      </Pressable>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  shrink: { flexShrink: 1 },
  strong: { fontWeight: 700 },
  inline: { flexDirection: "row", alignItems: "center" },
  content: {
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.five * 2,
    gap: Spacing.three,
  },
  header: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  title: { fontSize: 28, lineHeight: 34, fontWeight: 800 },
  switcher: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    alignSelf: "flex-start",
    paddingVertical: 2,
  },
  round: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  resume: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  resumeButton: { paddingVertical: 9 },
  week: { flexDirection: "row", justifyContent: "space-between" },
  day: { alignItems: "center", gap: 6, flex: 1 },
  dot: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  next: { padding: Spacing.three + 2, gap: 6, borderRadius: 20 },
  caps: { textTransform: "uppercase", letterSpacing: 1, fontWeight: 700 },
  nextName: { fontSize: 22, lineHeight: 28, fontWeight: 700 },
  startButton: { marginTop: Spacing.two },
  hint: { paddingHorizontal: Spacing.three },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.one,
    paddingLeft: Spacing.three,
    paddingRight: Spacing.two,
    paddingVertical: 8,
    minHeight: 56,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  play: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  emptyBox: { gap: Spacing.three },
  emptyStart: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.one,
    paddingVertical: 12,
  },
});
