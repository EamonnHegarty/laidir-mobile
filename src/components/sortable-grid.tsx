import { type ReactNode, useEffect, useState } from "react";
import { type LayoutChangeEvent, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  type SharedValue,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { dragPickUp, dragTick } from "@/lib/haptics";

/*
 * A grid of equal cards (a Program's workouts, two to a row) that you reorder where they are:
 * hold a card until it lifts, drag it, and the others slide into the gaps. Let go to drop it.
 *
 * Every card sits in a slot of the same size (the tallest card's height), positioned absolutely
 * from a shared `order` of keys, so moving one card only changes which slot each key is in. When
 * the saved order comes back as new `items`, it already matches `order`, so nothing jumps.
 */

const MOVE_MS = 180;

export function SortableGrid<T>({
  items,
  keyOf,
  columns = 2,
  cellWidth,
  gap,
  minCellHeight,
  renderItem,
  onReorder,
}: {
  items: readonly T[];
  keyOf: (item: T) => string;
  columns?: number;
  cellWidth: number;
  gap: number;
  /** Starting slot height; it grows to fit the tallest card. */
  minCellHeight: number;
  renderItem: (item: T) => ReactNode;
  /** The keys in their new order, after a card was dropped somewhere else. */
  onReorder: (keys: string[]) => void;
}) {
  const keys = items.map(keyOf);
  const signature = keys.join("|");
  const order = useSharedValue<string[]>(keys);
  useEffect(() => {
    order.set(signature.split("|"));
  }, [order, signature]);

  const [cellHeight, setCellHeight] = useState(minCellHeight);
  const slotHeight = useSharedValue(minCellHeight);
  useEffect(() => {
    slotHeight.set(cellHeight);
  }, [slotHeight, cellHeight]);

  const rows = Math.ceil(items.length / columns);
  const drop = (next: string[]) => {
    if (next.join("|") !== signature) onReorder(next);
  };
  const measured = (e: LayoutChangeEvent) => {
    const height = Math.ceil(e.nativeEvent.layout.height);
    setCellHeight((current) => (height > current ? height : current));
  };

  return (
    <View
      style={{
        height: rows * cellHeight + Math.max(0, rows - 1) * gap,
        width: columns * cellWidth + (columns - 1) * gap,
      }}
    >
      {items.map((item, index) => (
        <SortableCell
          key={keys[index]}
          id={keys[index]!}
          order={order}
          slotHeight={slotHeight}
          cellWidth={cellWidth}
          cellHeight={cellHeight}
          gap={gap}
          columns={columns}
          enabled={items.length > 1}
          onMeasure={measured}
          onDrop={drop}
        >
          {renderItem(item)}
        </SortableCell>
      ))}
    </View>
  );
}

function SortableCell({
  id,
  order,
  slotHeight,
  cellWidth,
  cellHeight,
  gap,
  columns,
  enabled,
  onMeasure,
  onDrop,
  children,
}: {
  id: string;
  order: SharedValue<string[]>;
  slotHeight: SharedValue<number>;
  cellWidth: number;
  cellHeight: number;
  gap: number;
  columns: number;
  enabled: boolean;
  onMeasure: (e: LayoutChangeEvent) => void;
  onDrop: (keys: string[]) => void;
  children: ReactNode;
}) {
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  // Lifted: from the hold until the dropped card has settled in its slot.
  const lifted = useSharedValue(false);
  const placed = useSharedValue(false);

  // Follow this card's slot whenever the order or the slot height changes (unless it's held).
  useAnimatedReaction(
    () => {
      const index = Math.max(0, order.get().indexOf(id));
      return {
        x: (index % columns) * (cellWidth + gap),
        y: Math.floor(index / columns) * (slotHeight.get() + gap),
      };
    },
    (slot) => {
      if (lifted.get()) return;
      if (!placed.get()) {
        placed.set(true);
        x.set(slot.x);
        y.set(slot.y);
      } else {
        x.set(withTiming(slot.x, { duration: MOVE_MS }));
        y.set(withTiming(slot.y, { duration: MOVE_MS }));
      }
    },
  );

  const pan = Gesture.Pan()
    .enabled(enabled)
    // Hold still for 300 ms to lift the card; moving sooner scrolls the page instead.
    .activateAfterLongPress(300)
    .onStart(() => {
      lifted.set(true);
      startX.set(x.get());
      startY.set(y.get());
      scheduleOnRN(dragPickUp);
    })
    .onUpdate((e) => {
      x.set(startX.get() + e.translationX);
      y.set(startY.get() + e.translationY);
      const count = order.get().length;
      const col = Math.min(columns - 1, Math.max(0, Math.round(x.get() / (cellWidth + gap))));
      const row = Math.max(0, Math.round(y.get() / (slotHeight.get() + gap)));
      const target = Math.min(count - 1, row * columns + col);
      const current = order.get().indexOf(id);
      if (current >= 0 && target !== current) {
        const next = order.get().slice();
        next.splice(current, 1);
        next.splice(target, 0, id);
        order.set(next);
        scheduleOnRN(dragTick);
      }
    })
    .onFinalize(() => {
      if (!lifted.get()) return;
      const index = Math.max(0, order.get().indexOf(id));
      const slotX = (index % columns) * (cellWidth + gap);
      const slotY = Math.floor(index / columns) * (slotHeight.get() + gap);
      y.set(withTiming(slotY, { duration: MOVE_MS }));
      x.set(
        withTiming(slotX, { duration: MOVE_MS }, () => {
          lifted.set(false);
        }),
      );
      scheduleOnRN(onDrop, order.get().slice());
    });

  const style = useAnimatedStyle(() => ({
    transform: [
      { translateX: x.get() },
      { translateY: y.get() },
      { scale: withTiming(lifted.get() ? 1.04 : 1, { duration: 120 }) },
    ],
    zIndex: lifted.get() ? 10 : 0,
    elevation: lifted.get() ? 8 : 0,
    opacity: placed.get() ? 1 : 0,
  }));

  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        onLayout={onMeasure}
        style={[{ position: "absolute", width: cellWidth, minHeight: cellHeight }, style]}
      >
        {children}
      </Animated.View>
    </GestureDetector>
  );
}
