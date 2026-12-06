import { useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Switch, View } from "react-native";

import { Icon } from "@/components/icon";
import { Button, Label } from "@/components/ui";
import { Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";

import type { PlanChange } from "./plan-changes";

/** "update" and "keep" when the session came from a workout; "new" and "save" when it started empty. */
export type FinishChoice = "update" | "keep" | "new" | "save";

/** One line per change, in the app's words: "Lateral raise: 3 → 2 sets". */
export function describeChanges(
  changes: readonly PlanChange[],
  nameOf: (ref: string) => string,
): string[] {
  return changes.map((change) => {
    switch (change.kind) {
      case "sets":
        return `${nameOf(change.exercise_id)}: ${change.from} → ${change.to} sets`;
      case "added":
        return `Added ${nameOf(change.exercise_id)}`;
      case "removed":
        return `Removed ${nameOf(change.exercise_id)}`;
      case "order":
        return "New exercise order";
    }
  });
}

/** What the sheet shows at the top: time so far, sets ticked of all sets, volume. */
export type FinishStats = { time: string; doneSets: number; totalSets: number; volume?: string };

/**
 * Finish, every time: a summary, then one Save button. From a workout whose exercises or sets
 * changed, a switch also updates the workout for next time (on by default). From an empty start, a
 * switch keeps it as a new workout. Discard is quiet red text; ✕ or the backdrop keeps going.
 */
export function FinishSheet({
  name,
  planName,
  changes,
  unticked,
  stats,
  onChoose,
  onDiscard,
  onClose,
}: {
  /** The session's name, under the title. */
  name: string;
  /** The workout this session started from; absent when it started empty. */
  planName?: string;
  changes: readonly string[];
  unticked: number;
  stats: FinishStats;
  onChoose: (choice: FinishChoice) => void;
  onDiscard: () => void;
  onClose: () => void;
}) {
  const theme = useTheme();
  const fromPlan = planName !== undefined;
  const changed = fromPlan && changes.length > 0;
  // From a workout: update it (on by default). Empty start: keep it as a new workout (off).
  const [toggle, setToggle] = useState(fromPlan);
  const showSwitch = changed || !fromPlan;
  const choice: FinishChoice = fromPlan
    ? changed && toggle
      ? "update"
      : "keep"
    : toggle
      ? "new"
      : "save";
  const save = () => {
    onClose();
    onChoose(choice);
  };
  const switchTitle = fromPlan ? "Update the plan too" : "Save as a new workout";
  const switchHint = fromPlan
    ? toggle
      ? `Next time ${planName} starts like this`
      : `${planName} stays as it was`
    : toggle
      ? "Name it and pick its program next"
      : "Just this session, in History";

  return (
    <Modal transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Keep going">
        <Pressable style={[styles.sheet, { backgroundColor: theme.backgroundElement }]}>
          <View style={[styles.grabber, { backgroundColor: theme.border }]} />
          <View style={styles.titleRow}>
            <View style={styles.flex}>
              <Label size="title" accessibilityRole="header">
                Finish workout?
              </Label>
              <Label tone="secondary" size="small" numberOfLines={1}>
                {name}
              </Label>
            </View>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Keep going"
              hitSlop={8}
              style={({ pressed }) => [
                styles.close,
                { backgroundColor: theme.control },
                pressed && { opacity: 0.6 },
              ]}
            >
              <Icon name="close" size={20} color={theme.text} />
            </Pressable>
          </View>

          <View style={styles.tiles}>
            <Tile label="Time" value={stats.time} />
            <Tile label="Sets" value={String(stats.doneSets)} suffix={` / ${stats.totalSets}`} />
            {stats.volume ? <Tile label="Volume" value={stats.volume} /> : null}
          </View>

          {changed ? (
            <ScrollView style={styles.list} contentContainerStyle={styles.changes}>
              <Label tone="secondary" size="small" style={styles.caps}>
                Different from the plan
              </Label>
              {changes.map((line) => (
                <Label key={line}>{line}</Label>
              ))}
            </ScrollView>
          ) : null}

          {showSwitch ? (
            <Pressable
              onPress={() => setToggle(!toggle)}
              accessibilityRole="switch"
              accessibilityState={{ checked: toggle }}
              accessibilityLabel={switchTitle}
              accessibilityHint={switchHint}
              style={[styles.switchRow, { backgroundColor: theme.control }]}
            >
              <View style={styles.flex}>
                <Label style={styles.strong}>{switchTitle}</Label>
                <Label tone="secondary" size="small">
                  {switchHint}
                </Label>
              </View>
              <Switch
                value={toggle}
                onValueChange={setToggle}
                accessibilityElementsHidden
                importantForAccessibility="no"
              />
            </Pressable>
          ) : null}

          {unticked > 0 ? (
            <View style={styles.info}>
              <Icon name="info" size={16} color={theme.textSecondary} />
              <Label tone="secondary" size="small">
                {unticked} unticked {unticked === 1 ? "set" : "sets"} won&apos;t be saved
              </Label>
            </View>
          ) : null}

          <View style={styles.actions}>
            <Button title="Save workout" onPress={save} />
            <Pressable
              onPress={() => {
                onClose();
                onDiscard();
              }}
              accessibilityRole="button"
              style={({ pressed }) => [styles.discard, pressed && { opacity: 0.5 }]}
            >
              <Label tone="danger" style={styles.strong}>
                Discard workout
              </Label>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function Tile({ label, value, suffix }: { label: string; value: string; suffix?: string }) {
  const theme = useTheme();
  return (
    <View
      style={[styles.tile, { backgroundColor: theme.control }]}
      accessible
      accessibilityLabel={`${label}: ${value}${suffix ?? ""}`}
    >
      <Label tone="secondary" size="small">
        {label}
      </Label>
      <Label style={styles.tileValue} numberOfLines={1}>
        {value}
        {suffix ? (
          <Label tone="secondary" size="small">
            {suffix}
          </Label>
        ) : null}
      </Label>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.6)" },
  sheet: {
    paddingTop: Spacing.two,
    paddingHorizontal: Spacing.three + 4,
    paddingBottom: Spacing.four,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: "90%",
    gap: Spacing.three,
  },
  grabber: { alignSelf: "center", width: 36, height: 4, borderRadius: 2 },
  titleRow: { flexDirection: "row", alignItems: "flex-start", gap: Spacing.two },
  close: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  tiles: { flexDirection: "row", gap: Spacing.two },
  tile: { flex: 1, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12, minWidth: 0 },
  tileValue: { fontSize: 18, lineHeight: 24, fontWeight: 600, fontVariant: ["tabular-nums"] },
  list: { flexGrow: 0, maxHeight: 180 },
  changes: { gap: Spacing.one + 2 },
  caps: { textTransform: "uppercase", letterSpacing: 0.5, fontWeight: 600 },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: Spacing.three,
  },
  strong: { fontWeight: 600 },
  info: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  actions: { gap: Spacing.one },
  discard: { alignItems: "center", paddingVertical: 12 },
});
