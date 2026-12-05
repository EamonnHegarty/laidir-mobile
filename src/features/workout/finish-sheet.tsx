import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";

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

/**
 * Finish, when there's a choice to make. From a workout whose exercises or sets changed: update
 * the workout for next time or keep it as it was. From an empty start: save it as a new workout
 * too, or just save. Discard and Keep going are always there.
 */
export function FinishSheet({
  planName,
  changes,
  unticked,
  onChoose,
  onDiscard,
  onClose,
}: {
  /** The workout this session started from; absent when it started empty. */
  planName?: string;
  changes: readonly string[];
  unticked: number;
  onChoose: (choice: FinishChoice) => void;
  onDiscard: () => void;
  onClose: () => void;
}) {
  const theme = useTheme();
  const pick = (choice: FinishChoice) => {
    onClose();
    onChoose(choice);
  };
  const untickedLine =
    unticked > 0
      ? `${unticked} ${unticked === 1 ? "set" : "sets"} not ticked won't be saved.`
      : undefined;

  return (
    <Modal transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Keep going">
        <Pressable style={[styles.sheet, { backgroundColor: theme.backgroundElement }]}>
          <Label size="heading" style={styles.title}>
            Finish workout
          </Label>
          <ScrollView style={styles.list}>
            {planName !== undefined && changes.length > 0 ? (
              <View style={styles.changes}>
                <Label tone="secondary">You changed {planName} this time:</Label>
                {changes.map((line) => (
                  <Label key={line}>• {line}</Label>
                ))}
              </View>
            ) : null}
            {untickedLine ? (
              <Label tone="secondary" size="small" style={styles.unticked}>
                {untickedLine}
              </Label>
            ) : null}
          </ScrollView>
          <View style={styles.actions}>
            {planName !== undefined ? (
              <>
                <Choice
                  title={`Save and update ${planName}`}
                  hint="Next time starts like this"
                  onPress={() => pick("update")}
                />
                <Choice
                  title={`Save, keep ${planName} as it was`}
                  tone="plain"
                  onPress={() => pick("keep")}
                />
              </>
            ) : (
              <>
                <Choice
                  title="Save as a new workout"
                  hint="Name it and pick its program next"
                  onPress={() => pick("new")}
                />
                <Choice title="Save" tone="plain" onPress={() => pick("save")} />
              </>
            )}
            <Choice
              title="Discard workout"
              tone="danger"
              onPress={() => {
                onClose();
                onDiscard();
              }}
            />
            <Button title="Keep going" tone="plain" onPress={onClose} />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function Choice({
  title,
  hint,
  tone = "tint",
  onPress,
}: {
  title: string;
  hint?: string;
  tone?: "tint" | "plain" | "danger";
  onPress: () => void;
}) {
  return (
    <View style={styles.choice}>
      <Button title={title} tone={tone} onPress={onPress} accessibilityHint={hint} />
      {hint ? (
        <Label tone="secondary" size="small" style={styles.hint}>
          {hint}
        </Label>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.5)" },
  sheet: {
    paddingTop: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.five,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: "85%",
    gap: Spacing.two,
  },
  title: { paddingBottom: Spacing.one },
  list: { flexGrow: 0 },
  changes: { gap: Spacing.one },
  unticked: { paddingTop: Spacing.two },
  actions: { gap: Spacing.two, paddingTop: Spacing.two },
  choice: { gap: Spacing.one },
  hint: { textAlign: "center" },
});
