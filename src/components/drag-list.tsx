import {
  type ComponentRef,
  createContext,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  type AccessibilityActionEvent,
  type GestureResponderEvent,
  ScrollView,
  type StyleProp,
  StyleSheet,
  View,
  type ViewStyle,
} from "react-native";
import { Gesture } from "react-native-gesture-handler";
import {
  NestedReorderableList,
  ScrollViewContainer,
  type ScrollViewContainerProps,
  useReorderableDrag,
} from "react-native-reorderable-list";
import { scheduleOnRN } from "react-native-worklets";

import { dragPickUp, dragTick } from "@/lib/haptics";

/*
 * Hold-and-drag reordering in place, with cards that collapse while you drag.
 *
 *   <DragScroll contentStyle={…}>          the page's scroll view
 *     …anything above…
 *     <DragList data keyOf onMove renderItem />
 *     …anything below…
 *   </DragScroll>
 *
 * Inside an item, `useDragHandle()` gives the props for the part you hold (the card's title) and
 * whether the list is collapsed (render only the title row then).
 *
 * How a drag goes:
 * 1. Holding the title fires a long press: every card collapses to its title row.
 * 2. Once that layout is on screen, the page scrolls so the held row sits under the finger.
 * 3. Then the library's drag starts; the finger is still down, so the row follows it at once.
 * 4. On release the row settles, the order is saved, the cards open again, and the page scrolls so
 *    the dropped card stays where the finger left it.
 * The library measures where the dragged row is on the first finger move after step 3, which is
 * what makes collapsing first possible.
 */

type ViewRef = ComponentRef<typeof View>;
type ScrollRef = ComponentRef<typeof ScrollView>;

type DragScrollContext = {
  scrollRef: RefObject<ScrollRef | null>;
  frameRef: RefObject<ViewRef | null>;
  contentRef: RefObject<ViewRef | null>;
};
const ScrollCtx = createContext<DragScrollContext | null>(null);

type ListContext = {
  collapsed: boolean;
  count: number;
  hold: (key: string, pageY: number, drag: () => void) => void;
  release: () => void;
  register: (key: string, ref: RefObject<ViewRef | null>) => void;
  onMove: (from: number, to: number) => void;
};
const ListCtx = createContext<ListContext | null>(null);
const CellCtx = createContext<{ key: string; index: number } | null>(null);

/**
 * Inside a `DragScroll`: a function that scrolls the page so `target` sits near the top (`gap` px
 * below it). For jump-to buttons.
 */
export function useScrollToView(gap = 8) {
  const scroll = useContext(ScrollCtx);
  return useCallback(
    (target: RefObject<ViewRef | null>) => {
      const view = target.current;
      const content = scroll?.contentRef.current;
      if (!view || !content) return;
      view.measureLayout(content, (_x, y) => {
        scroll.scrollRef.current?.scrollTo({ y: Math.max(0, y - gap), animated: true });
      });
    },
    [scroll, gap],
  );
}

/** The page's scroll view; a `DragList` inside it reorders in place. */
export function DragScroll({
  children,
  contentStyle,
  ...props
}: Omit<ScrollViewContainerProps, "contentContainerStyle"> & {
  children: ReactNode;
  /** Padding and gap for the page's content (instead of contentContainerStyle). */
  contentStyle?: StyleProp<ViewStyle>;
}) {
  const scrollRef = useRef<ScrollRef | null>(null);
  const frameRef = useRef<ViewRef | null>(null);
  const contentRef = useRef<ViewRef | null>(null);
  const value = useMemo(() => ({ scrollRef, frameRef, contentRef }), []);
  return (
    <ScrollCtx.Provider value={value}>
      <View ref={frameRef} style={styles.flex} collapsable={false}>
        <ScrollViewContainer
          // The library types its ref as the component rather than the instance.
          ref={scrollRef as never}
          {...props}
        >
          <View ref={contentRef} style={contentStyle} collapsable={false}>
            {children}
          </View>
        </ScrollViewContainer>
      </View>
    </ScrollCtx.Provider>
  );
}

/**
 * The list's own finger tracking covers every card, sets and notes included. Left to itself it takes
 * any small movement and starves the swipe-to-delete rows inside (they need a clear sideways drag).
 * So it only takes over on an up-or-down movement and gives up on a sideways one, which the rows get.
 * A drag whose first movement is sideways just drops the card back where it was.
 */
const DRAG_SLOP = 12;

/** How long the library animates a dropped row into its slot (its default). */
const SETTLE_MS = 200;

export function DragList<T>({
  data,
  keyOf,
  renderItem,
  onMove,
  gap = 0,
}: {
  data: readonly T[];
  keyOf: (item: T, index: number) => string;
  renderItem: (item: T, index: number) => ReactNode;
  /** One item moved from `from` to `to`; the rest keep their order. */
  onMove: (from: number, to: number) => void;
  /** Space between items. */
  gap?: number;
}) {
  const scroll = useContext(ScrollCtx);
  if (!scroll) throw new Error("DragList must be inside a DragScroll");
  const [collapsed, setCollapsed] = useState(false);
  const refs = useRef(new Map<string, RefObject<ViewRef | null>>());
  // The row being held: its key, and whether the finger has lifted before the drag started.
  const held = useRef<{ key: string; lifted: boolean } | null>(null);

  const scrollBy = useCallback(
    async (delta: number) => {
      if (Math.abs(delta) < 1) return;
      const frame = await measure(scroll.frameRef);
      const content = await measure(scroll.contentRef);
      if (!frame || !content) return;
      const offset = frame.y - content.y;
      scroll.scrollRef.current?.scrollTo({ y: Math.max(0, offset + delta), animated: false });
    },
    [scroll],
  );

  const hold = useCallback(
    (key: string, pageY: number, drag: () => void) => {
      if (held.current) return;
      held.current = { key, lifted: false };
      dragPickUp();
      setCollapsed(true);
      void (async () => {
        await nextFrames(2);
        const row = await measure(refs.current.get(key));
        if (row) await scrollBy(row.y + row.height / 2 - pageY);
        await nextFrames(1);
        if (held.current?.lifted) {
          // Let go before the drag began: just open the cards again.
          held.current = null;
          setCollapsed(false);
          return;
        }
        drag();
      })();
    },
    [scrollBy],
  );

  const release = useCallback(() => {
    if (held.current) held.current.lifted = true;
  }, []);

  const settle = useCallback(async () => {
    const key = held.current?.key;
    await wait(SETTLE_MS + 40);
    const ref = key === undefined ? undefined : refs.current.get(key);
    const before = await measure(ref);
    setCollapsed(false);
    await nextFrames(2);
    const after = await measure(ref);
    if (before && after) await scrollBy(after.y - before.y);
    held.current = null;
  }, [scrollBy]);

  const register = useCallback((key: string, ref: RefObject<ViewRef | null>) => {
    refs.current.set(key, ref);
  }, []);

  const panGesture = useMemo(
    () => Gesture.Pan().activeOffsetY([-DRAG_SLOP, DRAG_SLOP]).failOffsetX([-DRAG_SLOP, DRAG_SLOP]),
    [],
  );

  const value = useMemo(
    () => ({ collapsed, count: data.length, hold, release, register, onMove }),
    [collapsed, data.length, hold, release, register, onMove],
  );

  const onDragEnd = useCallback(() => {
    "worklet";
    scheduleOnRN(settle);
  }, [settle]);
  const onIndexChange = useCallback(() => {
    "worklet";
    scheduleOnRN(dragTick);
  }, []);

  return (
    <ListCtx.Provider value={value}>
      <NestedReorderableList
        data={data as T[]}
        // The library builds on Gesture.Pan() itself (it calls .onBegin etc. on this), but its
        // types name Gesture Handler 3's new PanGesture, so the builder needs a cast.
        panGesture={panGesture as never}
        keyExtractor={keyOf}
        onReorder={({ from, to }) => onMove(from, to)}
        onDragEnd={onDragEnd}
        onIndexChange={onIndexChange}
        renderItem={({ item, index }) => (
          <CellCtx.Provider value={{ key: keyOf(item, index), index }}>
            <View style={index < data.length - 1 ? { paddingBottom: gap } : undefined}>
              {renderItem(item, index)}
            </View>
          </CellCtx.Provider>
        )}
        // Every card stays mounted: the list never scrolls on its own, the page does.
        scrollEnabled={false}
        initialNumToRender={data.length}
        windowSize={1000}
      />
    </ListCtx.Provider>
  );
}

/**
 * For the part of an item you hold to drag it (a card's title): spread `handle` on a Pressable.
 * `collapsed` is true while any row is being dragged; render just the title row then.
 */
export function useDragHandle(enabled = true) {
  const list = useContext(ListCtx);
  const cell = useContext(CellCtx);
  if (!list || !cell) throw new Error("useDragHandle must be inside a DragList item");
  const drag = useReorderableDrag();
  const ref = useRef<ViewRef | null>(null);
  const { register } = list;
  useEffect(() => register(cell.key, ref), [register, cell.key]);
  const canDrag = enabled && list.count > 1;
  const { index } = cell;

  return {
    collapsed: list.collapsed,
    ref,
    handle: canDrag
      ? {
          onLongPress: (e: GestureResponderEvent) => list.hold(cell.key, e.nativeEvent.pageY, drag),
          onPressOut: list.release,
          delayLongPress: 300,
          accessibilityActions: [
            ...(index > 0 ? [{ name: "moveUp", label: "Move up" }] : []),
            ...(index < list.count - 1 ? [{ name: "moveDown", label: "Move down" }] : []),
          ],
          onAccessibilityAction: (e: AccessibilityActionEvent) => {
            if (e.nativeEvent.actionName === "moveUp") list.onMove(index, index - 1);
            if (e.nativeEvent.actionName === "moveDown") list.onMove(index, index + 1);
          },
        }
      : {},
  };
}

type Box = { y: number; height: number };

function measure(ref: RefObject<ViewRef | null> | undefined): Promise<Box | null> {
  return new Promise((resolve) => {
    const view = ref?.current;
    if (!view) return resolve(null);
    view.measureInWindow((_x, y, _w, height) => resolve({ y, height }));
  });
}

const nextFrames = (n: number) =>
  new Promise<void>((resolve) => {
    const step = (left: number) =>
      left <= 0 ? resolve() : requestAnimationFrame(() => step(left - 1));
    step(n);
  });

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const styles = StyleSheet.create({ flex: { flex: 1 } });

/**
 * Stable keys for a list that can hold the same id twice (an exercise added twice): "id#0", "id#1"…
 * by how many times that id came before.
 */
export function occurrenceKeys(ids: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return ids.map((id) => {
    const n = seen.get(id) ?? 0;
    seen.set(id, n + 1);
    return `${id}#${n}`;
  });
}
