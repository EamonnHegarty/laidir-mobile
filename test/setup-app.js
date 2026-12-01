/* global jest */
// Gesture Handler's own Jest stubs for its native module (the drag list builds a pan gesture).
require("react-native-gesture-handler/jestSetup");

// Reanimated's native worklets runtime doesn't load in Jest. Tests get a plain ScrollView and
// FlatList with the same API (dragging itself isn't unit tested).
jest.mock("react-native-reorderable-list", () => {
  const React = require("react");
  const { FlatList, ScrollView } = require("react-native");
  const strip = ({ onReorder: _r, onDragEnd: _e, onDragStart: _s, onIndexChange: _i, ...props }) =>
    props;
  const ReorderableList = (props) => React.createElement(FlatList, strip(props));
  const ScrollViewContainer = React.forwardRef(function ScrollViewContainer(props, ref) {
    return React.createElement(ScrollView, { ...props, ref });
  });
  return {
    __esModule: true,
    default: ReorderableList,
    NestedReorderableList: ReorderableList,
    ScrollViewContainer,
    useReorderableDrag: () => () => {},
  };
});
jest.mock("react-native-worklets", () => ({
  scheduleOnRN: (fn, ...args) => fn(...args),
}));

// The swipe-to-delete wrapper needs Reanimated's native runtime; tests render the row on its own.
jest.mock("react-native-gesture-handler/ReanimatedSwipeable", () => ({
  __esModule: true,
  default: ({ children }) => children,
}));

// Its Delete panel uses Reanimated too, and only ever renders inside the swipeable mocked above.
jest.mock("../src/components/swipe-delete-action", () => ({
  SwipeDeleteAction: () => null,
}));
