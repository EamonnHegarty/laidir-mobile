import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Card } from "@/components/glas";
import { Icon } from "@/components/icon";
import { Button, EmptyState, Label, Screen } from "@/components/ui";
import { Spacing } from "@/constants/theme";
import { useLiveQuery, useRepositories } from "@/data/database-provider";
import { sessionStats } from "@/features/history/model";
import { formatHours, formatTotalWeight, percentChange } from "@/features/stats/format";
import { nextUpByFolder } from "@/features/stats/model";
import { useStats } from "@/features/stats/use-stats";
import { previousOfSameWorkout, recordsFor } from "@/features/workout/complete";
import { NoteEditor } from "@/features/workout/note-editor";
import { useTheme } from "@/hooks/use-theme";
import { formatSet } from "@/lib/format-set";
import { formatWeight } from "@/lib/units";

const day = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  day: "numeric",
  month: "short",
});

/**
 * Shown right after Finish: how the session went (time, sets, volume against last time from the
 * same workout), any new records, and what's next in its Program. Done goes home, or to naming the
 * new workout when the session was saved as one (`created`).
 */
export default function CompleteScreen() {
  const { id, created } = useLocalSearchParams<{ id: string; created?: string }>();
  const router = useRouter();
  const repos = useRepositories();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [noting, setNoting] = useState(false);
  const query = useLiveQuery(
    async (r) => {
      const workout = await r.workouts.get(id);
      if (!workout) return { workout };
      const [history, grouped, lastDone, pinned] = await Promise.all([
        r.workouts.listHistory({ limit: 60, before: workout.started_at }),
        r.routines.listGrouped(),
        r.workouts.lastDoneByRoutine(),
        r.settings.pinnedWorkouts(),
      ]);
      const group = grouped.folders.find((g) =>
        g.routines.some((routine) => routine.id === workout.routine_id),
      );
      const nextId = group ? [...nextUpByFolder([group], lastDone, new Set(pinned))][0] : undefined;
      const next = nextId ? group?.routines.find((routine) => routine.id === nextId) : undefined;
      return { workout, previous: previousOfSameWorkout(workout, history), next };
    },
    [id],
  );
  const stats = useStats();

  const done = () => {
    if (created) router.replace({ pathname: "/routines/edit", params: { id: created } });
    else router.dismissAll();
  };

  if (!query.data || !stats.data) return <Screen />;
  const { workout } = query.data;
  if (!workout || workout.deleted_at !== null) {
    return (
      <Screen>
        <EmptyState title="Session not found" message="It may have been deleted." />
        <View style={styles.pad}>
          <Button title="Done" onPress={() => router.dismissAll()} />
        </View>
      </Screen>
    );
  }

  const { settings, describe } = stats.data;
  const unit = settings.weight_unit;
  const summary = sessionStats(workout);
  const previous = query.data.previous ? sessionStats(query.data.previous) : undefined;
  const change =
    previous && summary.volumeKg > 0
      ? percentChange(summary.volumeKg, previous.volumeKg)
      : undefined;
  const records = recordsFor(stats.data.prs, workout.id);
  const next = query.data.next;

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + Spacing.five, paddingBottom: insets.bottom + Spacing.four },
        ]}
      >
        <View style={styles.hero}>
          <View style={[styles.badge, { backgroundColor: theme.tint }]}>
            <Icon name="check" size={36} color={theme.onTint} />
          </View>
          <Label size="title" accessibilityRole="header">
            Workout complete
          </Label>
          <Label tone="secondary" style={styles.center}>
            {workout.name} · {day.format(new Date(workout.started_at))}
          </Label>
        </View>

        <View style={styles.grid}>
          <Tile
            label="Time"
            value={
              summary.durationSeconds === undefined ? "–" : formatHours(summary.durationSeconds)
            }
          />
          <Tile label="Sets" value={String(summary.completedSets)} />
          <Tile
            label="Volume"
            value={formatTotalWeight(summary.volumeKg, unit)}
            note={change ? `${change} vs last time` : undefined}
            good={change?.startsWith("+")}
          />
          <Tile label="Exercises" value={String(workout.exercises.length)} />
        </View>

        {records.length > 0 ? (
          <Card style={styles.records}>
            <View style={styles.row}>
              <Icon name="trophy" size={20} color={theme.tint} />
              <Label size="heading">
                {records.length === 1 ? "1 new record" : `${records.length} new records`}
              </Label>
            </View>
            {records.map((pr) => {
              const info = describe(pr.exercise_id);
              const detail =
                pr.kind === "e1rm"
                  ? `${formatSet(pr.set, info.tracking, settings)} · est. 1RM ${formatWeight(pr.value, unit)}`
                  : formatSet(pr.set, info.tracking, settings);
              return (
                <View key={pr.exercise_id} style={styles.row}>
                  <View style={styles.flex}>
                    <Label>{info.name}</Label>
                    <Label tone="secondary" size="small">
                      {detail}
                    </Label>
                  </View>
                  <View style={[styles.prTag, { borderColor: theme.tint }]}>
                    <Label tone="tint" size="small" style={styles.strong}>
                      PR
                    </Label>
                  </View>
                </View>
              );
            })}
          </Card>
        ) : null}

        {next ? (
          <Card style={styles.row}>
            <Icon name="event" size={20} color={theme.textSecondary} />
            <View style={styles.flex}>
              <Label tone="secondary" size="small">
                Next up
              </Label>
              <Label numberOfLines={1}>{next.name}</Label>
            </View>
          </Card>
        ) : null}

        {workout.notes ? (
          <Card>
            <Label tone="secondary" size="small">
              Workout note
            </Label>
            <Label>{workout.notes}</Label>
          </Card>
        ) : null}

        <View style={styles.actions}>
          <Button
            title={workout.notes ? "Edit note" : "Add a note"}
            tone="plain"
            onPress={() => setNoting(true)}
            style={[styles.flex, styles.outline, { borderColor: theme.border }]}
          />
          <Button
            title={created ? "Name the new workout" : "Done"}
            onPress={done}
            style={styles.wide}
          />
        </View>
      </ScrollView>
      {noting ? (
        <NoteEditor
          title="Workout note"
          exerciseName={workout.name}
          initial={workout.notes ?? ""}
          placeholder="How it went, how you felt…"
          onSave={(notes) =>
            void repos.workouts.save(workout.id, {
              name: workout.name,
              notes,
              exercises: workout.exercises,
            })
          }
          onClose={() => setNoting(false)}
        />
      ) : null}
    </Screen>
  );
}

function Tile({
  label,
  value,
  note,
  good,
}: {
  label: string;
  value: string;
  note?: string;
  good?: boolean;
}) {
  const theme = useTheme();
  return (
    <View
      style={[styles.tile, { backgroundColor: theme.backgroundElement }]}
      accessible
      accessibilityLabel={`${label}: ${value}${note ? `, ${note}` : ""}`}
    >
      <Label tone="secondary" size="small">
        {label}
      </Label>
      <Label style={styles.tileValue} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Label>
      {note ? (
        <Label size="small" tone={good ? "tint" : "secondary"} style={styles.strong}>
          {note}
        </Label>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pad: { padding: Spacing.three },
  center: { textAlign: "center" },
  strong: { fontWeight: 600 },
  content: { paddingHorizontal: Spacing.three + 4, gap: Spacing.three + 4, flexGrow: 1 },
  hero: { alignItems: "center", gap: Spacing.two + 4 },
  badge: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  tile: {
    flexBasis: "48%",
    flexGrow: 1,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: Spacing.three,
    gap: 2,
  },
  tileValue: { fontSize: 24, lineHeight: 30, fontWeight: 700, fontVariant: ["tabular-nums"] },
  records: { gap: Spacing.three - 4 },
  row: { flexDirection: "row", alignItems: "center", gap: Spacing.two + 4 },
  prTag: { borderWidth: 1.5, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2 },
  actions: { flexDirection: "row", gap: Spacing.two + 2, marginTop: "auto" },
  outline: { borderWidth: 1.5, backgroundColor: "transparent" },
  wide: { flex: 1.4 },
});
