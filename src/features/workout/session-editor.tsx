import { type ComponentRef, createRef, type RefObject, useEffect, useRef, useState } from "react";
import { Keyboard, Pressable, ScrollView, StyleSheet, View } from "react-native";

// The drag list's scroll view coordinates through Gesture Handler with the swipe-to-delete rows,
// so a quick flick scrolls the page instead of being caught by a row.
import {
  DragList,
  DragScroll,
  occurrenceKeys,
  useDragHandle,
  useScrollToView,
} from "@/components/drag-list";
import { DashedButton, IconAction, Pill } from "@/components/glas";
import { Icon } from "@/components/icon";
import { Field, Label } from "@/components/ui";
import { Spacing } from "@/constants/theme";
import { describeExercise } from "@/data/catalogue";
import type { Exercise, Routine, Tracking, WorkoutExercise } from "@/data/contract";
import type { Settings } from "@/data/settings";
import type { LoggedSet } from "@/data/workouts";
import { formatSet } from "@/lib/format-set";
import { tapConfirm } from "@/lib/haptics";
import { useNewLayout } from "@/hooks/use-new-layout";
import { useTheme } from "@/hooks/use-theme";

import { ExerciseMenu } from "./exercise-menu";
import { NoteBox } from "./note-box";
import { NoteEditor } from "./note-editor";
import { RestPicker, restLabel } from "./rest-picker";
import { restTimer } from "./rest-timer";
import {
  addSet,
  MAX_EXERCISES,
  MAX_SETS,
  moveExercise,
  removeExercise,
  removeSet,
  setHints,
  setNote,
  templateFor,
  toggleComplete,
  updateSet,
} from "./session";
import { LogSetHeader, LogSetRow } from "./set-row";

type ViewRef = ComponentRef<typeof View>;

export type SessionEditorProps = {
  name: string;
  exercises: WorkoutExercise[];
  onName: (name: string) => void;
  onExercises: (update: (current: WorkoutExercise[]) => WorkoutExercise[]) => void;
  /** The workout template it was started from, for rest times, target hints and its notes. */
  routine: Routine | null;
  customExercises: ReadonlyMap<string, Exercise>;
  /** Last finished session's sets per exercise ref. */
  previous: ReadonlyMap<string, LoggedSet[]>;
  settings: Settings;
  /** Rest chosen per exercise ref. With `onExerciseRest`, each card shows a rest timer button. */
  exerciseRest?: ReadonlyMap<string, number>;
  onExerciseRest?: (ref: string, seconds: number | null) => void;
  onAddExercises: () => void;
  /** Tapping an exercise's name opens its details (history, records, charts). */
  onShowExercise?: (ref: string) => void;
  /** Shown as a Discard button at the bottom when given (the live session). */
  onDiscard?: () => void;
  /** The session's own note (Workout.notes). With `onWorkoutNotes` it can be written or edited. */
  workoutNotes?: string;
  onWorkoutNotes?: (notes: string) => void;
  /** Live session: ticking a set vibrates and starts the rest timer. Off when editing history. */
  live?: boolean;
  header?: React.ReactNode;
  /** The Program's note (new layout, live session): folded to one line at the top. */
  programNote?: string;
};

/**
 * The body of the in-progress workout: name, the Workout's notes, exercises with their sets, add
 * exercises, discard. Tap an exercise's name for its details; hold it and drag to move the
 * exercise (the cards fold to their names while you drag). Every exercise stays open otherwise.
 */
export function SessionEditor({
  name,
  exercises,
  onName,
  onExercises,
  routine,
  customExercises,
  previous,
  settings,
  exerciseRest,
  onExerciseRest,
  onAddExercises,
  onShowExercise,
  onDiscard,
  workoutNotes,
  onWorkoutNotes,
  live = true,
  header,
  programNote,
}: SessionEditorProps) {
  const theme = useTheme();
  const newLayout = useNewLayout();
  // New layout, live session: a strip of exercises above the page to jump between them.
  const jump = newLayout && live;
  const cardRefs = useRef(new Map<string, RefObject<ViewRef | null>>());
  const scrollTo = useRef<((target: RefObject<ViewRef | null>) => void) | null>(null);
  const [noteOpen, setNoteOpen] = useState(false);
  const linkColor = newLayout ? theme.textSecondary : theme.tint;
  const [restFor, setRestFor] = useState<number | null>(null);
  const [menuFor, setMenuFor] = useState<number | null>(null);
  // The exercise whose note is open in the note editor.
  const [noteFor, setNoteFor] = useState<number | null>(null);
  const planNotes = routine?.notes;
  const [editingWorkoutNote, setEditingWorkoutNote] = useState(false);

  const restOf = (exercise: WorkoutExercise, index: number) => {
    const fallback =
      templateFor(routine, exercise, index)?.rest_seconds ?? settings.default_rest_seconds;
    const chosen = exerciseRest?.get(exercise.exercise_id);
    return { seconds: chosen ?? fallback, chosen: chosen !== undefined, fallback };
  };
  const nameOf = (exercise: WorkoutExercise) =>
    describeExercise(exercise.exercise_id, customExercises.get(exercise.exercise_id)).name;

  const editing = restFor === null ? undefined : exercises[restFor];
  const editingRest = editing && restFor !== null ? restOf(editing, restFor) : undefined;
  const menuExercise = menuFor === null ? undefined : exercises[menuFor];
  const noteExercise = noteFor === null ? undefined : exercises[noteFor];
  const keys = occurrenceKeys(exercises.map((e) => e.exercise_id));
  const refFor = (key: string) => {
    let ref = cardRefs.current.get(key);
    if (!ref) {
      ref = createRef<ViewRef>();
      cardRefs.current.set(key, ref);
    }
    return ref;
  };

  const toggle = (
    index: number,
    setIndex: number,
    tracking: Tracking,
    hint: ReturnType<typeof setHints>[number] | undefined,
    rest: number,
  ) => {
    // Ticking a set means you're done typing it.
    Keyboard.dismiss();
    const completing = !exercises[index]?.sets[setIndex]?.completed;
    onExercises((cur) => toggleComplete(cur, index, setIndex, hint, tracking));
    if (completing && live) {
      tapConfirm();
      restTimer.start(rest);
    }
  };

  const page = (
    <DragScroll
      contentStyle={styles.content}
      // Taps on buttons keep the keyboard (kg → reps stays quick); scrolling closes it.
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      automaticallyAdjustKeyboardInsets
    >
      {jump ? <ScrollBridge apiRef={scrollTo} /> : null}
      {header}
      <Field
        value={name}
        onChangeText={onName}
        accessibilityLabel="Session name"
        maxLength={100}
        style={styles.name}
      />
      {newLayout && programNote ? (
        <Pressable
          onPress={() => setNoteOpen(!noteOpen)}
          accessibilityRole="button"
          accessibilityState={{ expanded: noteOpen }}
          accessibilityLabel={`Program note: ${programNote}`}
          style={[styles.programNote, { backgroundColor: theme.backgroundElement }]}
        >
          <Icon name="notes" size={16} color={theme.textSecondary} />
          <Label
            tone="secondary"
            size="small"
            numberOfLines={noteOpen ? undefined : 1}
            style={styles.flex}
          >
            Program note · {programNote}
          </Label>
        </Pressable>
      ) : null}
      {planNotes ? (
        <View style={[styles.notes, { borderLeftColor: theme.tint }]}>
          <Label tone="secondary" size="small">
            {planNotes}
          </Label>
        </View>
      ) : null}
      {onWorkoutNotes && workoutNotes ? (
        <NoteBox
          text={workoutNotes}
          icon="edit_note"
          label="Workout note"
          onEdit={() => {
            Keyboard.dismiss();
            setEditingWorkoutNote(true);
          }}
          onDelete={() => onWorkoutNotes("")}
        />
      ) : onWorkoutNotes ? (
        <Pressable
          onPress={() => {
            Keyboard.dismiss();
            setEditingWorkoutNote(true);
          }}
          accessibilityRole="button"
          accessibilityLabel="Add a workout note"
          style={({ pressed }) => [styles.note, pressed && { opacity: 0.6 }]}
        >
          <Icon name="edit_note" size={18} color={linkColor} />
          <Label size="small" style={[styles.flex, { color: linkColor }]}>
            Add a workout note
          </Label>
        </Pressable>
      ) : null}

      <DragList
        data={exercises}
        keyOf={(_exercise, index) => keys[index]!}
        gap={Spacing.three}
        onMove={(from, to) => onExercises((cur) => moveExercise(cur, from, to))}
        renderItem={(exercise, index) => {
          const info = describeExercise(
            exercise.exercise_id,
            customExercises.get(exercise.exercise_id),
          );
          const template = templateFor(routine, exercise, index);
          const last = previous.get(exercise.exercise_id) ?? [];
          const hints = setHints(exercise.sets, last, template);
          const rest = restOf(exercise, index).seconds;
          return (
            <ExerciseCard
              outerRef={jump ? refFor(keys[index]!) : undefined}
              name={info.name}
              rest={onExerciseRest ? restLabel(rest) : undefined}
              onShow={
                onShowExercise
                  ? () => {
                      Keyboard.dismiss();
                      onShowExercise(exercise.exercise_id);
                    }
                  : undefined
              }
              onRest={() => setRestFor(index)}
              onMenu={() => {
                Keyboard.dismiss();
                setMenuFor(index);
              }}
            >
              {exercise.notes ? (
                <NoteBox
                  text={exercise.notes}
                  label={`Note for ${info.name}`}
                  onEdit={() => {
                    Keyboard.dismiss();
                    setNoteFor(index);
                  }}
                  onDelete={() => onExercises((cur) => setNote(cur, index, ""))}
                />
              ) : null}

              <LogSetHeader tracking={info.tracking} units={settings} />

              {exercise.sets.map((set, setIndex) => {
                const lastSet = last[setIndex];
                return (
                  <LogSetRow
                    key={setIndex}
                    number={setIndex + 1}
                    set={set}
                    tracking={info.tracking}
                    hint={hints[setIndex] ?? {}}
                    previous={lastSet ? formatSet(lastSet, info.tracking, settings) : undefined}
                    units={settings}
                    exerciseName={info.name}
                    onChange={(changes) =>
                      onExercises((cur) =>
                        updateSet(cur, index, setIndex, changes, { fillBelow: live }),
                      )
                    }
                    onRemove={() => onExercises((cur) => removeSet(cur, index, setIndex))}
                    onToggle={() => toggle(index, setIndex, info.tracking, hints[setIndex], rest)}
                  />
                );
              })}
              {exercise.sets.length < MAX_SETS ? (
                <Pressable
                  onPress={() => onExercises((cur) => addSet(cur, index))}
                  accessibilityRole="button"
                  accessibilityLabel={`Add set to ${info.name}`}
                  style={({ pressed }) => [styles.addSet, pressed && { opacity: 0.5 }]}
                >
                  <Icon name="add" size={18} color={linkColor} />
                  <Label size="small" style={{ color: linkColor }}>
                    Add set
                  </Label>
                </Pressable>
              ) : null}
            </ExerciseCard>
          );
        }}
      />

      {exercises.length < MAX_EXERCISES ? (
        <DashedButton title="Add exercises" onPress={onAddExercises} />
      ) : null}

      {onDiscard ? (
        <Pressable
          onPress={onDiscard}
          accessibilityRole="button"
          style={({ pressed }) => [styles.discard, pressed && { opacity: 0.5 }]}
        >
          <Icon name="delete" size={18} color={theme.danger} />
          <Label tone="danger">Discard workout</Label>
        </Pressable>
      ) : null}

      {editing && editingRest && onExerciseRest ? (
        <RestPicker
          exerciseName={nameOf(editing)}
          current={editingRest.seconds}
          chosen={editingRest.chosen}
          fallback={editingRest.fallback}
          onChoose={(seconds) => onExerciseRest(editing.exercise_id, seconds)}
          onClose={() => setRestFor(null)}
        />
      ) : null}

      {editingWorkoutNote && onWorkoutNotes ? (
        <NoteEditor
          title="Workout note"
          exerciseName={name}
          initial={workoutNotes ?? ""}
          placeholder="How it went, how you felt…"
          onSave={onWorkoutNotes}
          onClose={() => setEditingWorkoutNote(false)}
        />
      ) : null}

      {noteExercise && noteFor !== null ? (
        <NoteEditor
          exerciseName={nameOf(noteExercise)}
          initial={noteExercise.notes ?? ""}
          onSave={(text) => onExercises((cur) => setNote(cur, noteFor, text))}
          onClose={() => setNoteFor(null)}
        />
      ) : null}

      {menuExercise && menuFor !== null ? (
        <ExerciseMenu
          title={nameOf(menuExercise)}
          onClose={() => setMenuFor(null)}
          actions={[
            {
              label: menuExercise.notes ? "Edit note" : "Add note",
              icon: "sticky_note_2",
              onPress: () => setNoteFor(menuFor),
            },
            ...(onShowExercise
              ? [
                  {
                    label: "History and records",
                    icon: "history" as const,
                    onPress: () => onShowExercise(menuExercise.exercise_id),
                  },
                ]
              : []),
            {
              label: "Remove exercise",
              icon: "delete",
              danger: true,
              onPress: () => onExercises((cur) => removeExercise(cur, menuFor)),
            },
          ]}
        />
      ) : null}
    </DragScroll>
  );
  if (!jump) return page;
  return (
    <View style={styles.flex}>
      <JumpBar
        items={exercises.map((exercise, index) => ({
          key: keys[index]!,
          name: nameOf(exercise),
          done: exercise.sets.filter((set) => set.completed).length,
          total: exercise.sets.length,
        }))}
        onJump={(key) => scrollTo.current?.(refFor(key))}
      />
      {page}
    </View>
  );
}

/** Hands the page's scroll-to function to the jump strip, which sits outside the page. */
function ScrollBridge({
  apiRef,
}: {
  apiRef: React.RefObject<((target: RefObject<ViewRef | null>) => void) | null>;
}) {
  const scrollToView = useScrollToView();
  useEffect(() => {
    apiRef.current = scrollToView;
  }, [apiRef, scrollToView]);
  return null;
}

/**
 * The new layout's strip above the workout: a progress bar for every set, then one chip per
 * exercise ("Bench 2/3", ✓ when done). The first exercise with sets left is highlighted. Tap a chip
 * to scroll to that exercise.
 */
function JumpBar({
  items,
  onJump,
}: {
  items: { key: string; name: string; done: number; total: number }[];
  onJump: (key: string) => void;
}) {
  const theme = useTheme();
  const done = items.reduce((n, i) => n + i.done, 0);
  const total = items.reduce((n, i) => n + i.total, 0);
  const current = items.find((i) => i.done < i.total)?.key;
  const width = `${total === 0 ? 0 : Math.round((done / total) * 100)}%` as const;
  return (
    <View style={[styles.jump, { borderBottomColor: theme.border }]}>
      <View
        style={[styles.track, { backgroundColor: theme.control }]}
        accessible
        accessibilityLabel={`${done} of ${total} sets done`}
      >
        <View style={[styles.fill, { backgroundColor: theme.tint, width }]} />
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chips}
        keyboardShouldPersistTaps="handled"
      >
        {items.map((item) => {
          const finished = item.total > 0 && item.done === item.total;
          const isCurrent = item.key === current;
          return (
            <Pressable
              key={item.key}
              onPress={() => onJump(item.key)}
              accessibilityRole="button"
              accessibilityLabel={`${item.name}, ${item.done} of ${item.total} sets. Jump to it`}
              style={({ pressed }) => [
                styles.chip,
                { backgroundColor: isCurrent ? theme.text : theme.backgroundElement },
                pressed && { opacity: 0.6 },
              ]}
            >
              {finished ? <Icon name="check" size={14} color={theme.tint} /> : null}
              <Label
                size="small"
                numberOfLines={1}
                style={[
                  styles.chipText,
                  {
                    color: isCurrent
                      ? theme.background
                      : finished
                        ? theme.text
                        : theme.textSecondary,
                  },
                ]}
              >
                {shortName(item.name)}
                {finished ? "" : ` ${item.done}/${item.total}`}
              </Label>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

/** "Bench Press (Dumbbell)" → "Bench Press": the chip only needs enough to recognise it. */
function shortName(name: string): string {
  const base = name.replace(/\s*\(.*\)\s*$/, "");
  return base.length > 18 ? `${base.slice(0, 17)}…` : base;
}

/**
 * One exercise: its name (tap for details, hold to drag), rest timer and ⋮ menu, then `children`
 * (note and sets), which fold away while any exercise is being dragged.
 */
function ExerciseCard({
  outerRef,
  name,
  rest,
  onShow,
  onRest,
  onMenu,
  children,
}: {
  /** For jump-to (new layout). */
  outerRef?: RefObject<ViewRef | null>;
  name: string;
  /** The rest timer's label, when the card has a rest timer button. */
  rest?: string;
  onShow?: () => void;
  onRest: () => void;
  onMenu: () => void;
  children: React.ReactNode;
}) {
  const theme = useTheme();
  const newLayout = useNewLayout();
  const { collapsed, ref, handle } = useDragHandle();
  return (
    <View
      ref={outerRef}
      collapsable={false}
      style={[styles.card, { backgroundColor: theme.backgroundElement }]}
    >
      <View ref={ref} style={styles.cardHeader} collapsable={false}>
        {collapsed ? <Icon name="drag_indicator" size={20} /> : null}
        <Pressable
          style={({ pressed }) => [styles.flex, pressed && { opacity: 0.6 }]}
          onPress={onShow}
          accessibilityRole={onShow ? "button" : "header"}
          accessibilityHint={
            onShow ? "Opens history, records and charts. Hold and drag to move." : undefined
          }
          {...handle}
        >
          <Label
            size="heading"
            numberOfLines={collapsed ? 1 : undefined}
            style={newLayout ? styles.nameNew : { color: theme.tint }}
          >
            {name}
          </Label>
        </Pressable>
        {rest !== undefined && !collapsed ? (
          <Pill
            icon="timer"
            label={rest}
            onPress={onRest}
            accessibilityLabel={`Rest timer for ${name}: ${rest}`}
          />
        ) : null}
        {collapsed ? null : (
          <IconAction icon="more_vert" label={`More for ${name}`} size={22} onPress={onMenu} />
        )}
      </View>
      {collapsed ? null : children}
    </View>
  );
}

const styles = StyleSheet.create({
  // Room at the bottom so the floating rest timer never covers the last set.
  content: { padding: Spacing.three, gap: Spacing.three, paddingBottom: Spacing.five * 6 },
  name: { fontSize: 20, fontWeight: 600 },
  notes: { borderLeftWidth: 3, paddingLeft: Spacing.two, paddingVertical: 2 },
  card: { borderRadius: 12, padding: Spacing.two, gap: 2 },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingLeft: Spacing.one,
  },
  note: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: Spacing.one + 2,
    paddingHorizontal: Spacing.one,
    paddingVertical: Spacing.one,
  },
  addSet: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingVertical: 10,
  },
  discard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.one,
    paddingVertical: 12,
  },
  flex: { flex: 1 },
  nameNew: { fontWeight: 700 },
  programNote: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: Spacing.two,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  jump: { gap: Spacing.two, paddingTop: Spacing.two, borderBottomWidth: StyleSheet.hairlineWidth },
  track: { height: 4, borderRadius: 2, overflow: "hidden", marginHorizontal: Spacing.three },
  fill: { height: 4, borderRadius: 2 },
  chips: { gap: 6, paddingHorizontal: Spacing.three, paddingBottom: Spacing.two },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  chipText: { fontWeight: 600, fontVariant: ["tabular-nums"] },
});
