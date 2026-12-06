import { fireEvent, render, screen } from "@testing-library/react-native";

import { describeChanges, FinishSheet } from "../finish-sheet";

function renderSheet(props: { planName?: string; changes?: string[]; unticked?: number }) {
  const onChoose = jest.fn();
  const onDiscard = jest.fn();
  const onClose = jest.fn();
  const view = render(
    <FinishSheet
      name="Push Day"
      planName={props.planName}
      changes={props.changes ?? []}
      unticked={props.unticked ?? 0}
      stats={{ time: "58:12", doneSets: 16, totalSets: 18, volume: "3.6t" }}
      onChoose={onChoose}
      onDiscard={onDiscard}
      onClose={onClose}
    />,
  );
  return { view, onChoose, onDiscard, onClose };
}

describe("FinishSheet", () => {
  it("lists what changed and updates the workout by default", async () => {
    const { view, onChoose, onClose } = renderSheet({
      planName: "Push Day",
      changes: ["Lateral raise: 3 → 2 sets", "Added Face pull"],
      unticked: 1,
    });
    await view;
    expect(screen.getByText("Different from the plan")).toBeTruthy();
    expect(screen.getByText("Lateral raise: 3 → 2 sets")).toBeTruthy();
    expect(screen.getByText("1 unticked set won't be saved")).toBeTruthy();
    expect(screen.getByText("Next time Push Day starts like this")).toBeTruthy();

    await fireEvent.press(screen.getByText("Save workout"));
    expect(onChoose).toHaveBeenLastCalledWith("update");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("keeps the workout as it was when the switch is off", async () => {
    const { view, onChoose } = renderSheet({ planName: "Push Day", changes: ["Added Dips"] });
    await view;
    await fireEvent.press(screen.getByRole("switch"));
    expect(screen.getByText("Push Day stays as it was")).toBeTruthy();
    await fireEvent.press(screen.getByText("Save workout"));
    expect(onChoose).toHaveBeenLastCalledWith("keep");
  });

  it("has no switch when nothing changed", async () => {
    const { view, onChoose } = renderSheet({ planName: "Push Day" });
    await view;
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.queryByText("Different from the plan")).toBeNull();
    await fireEvent.press(screen.getByText("Save workout"));
    expect(onChoose).toHaveBeenLastCalledWith("keep");
  });

  it("offers a new workout when it started empty, plus discard and keep going", async () => {
    const { view, onChoose, onDiscard, onClose } = renderSheet({ unticked: 2 });
    await view;
    expect(screen.getByText("2 unticked sets won't be saved")).toBeTruthy();

    await fireEvent.press(screen.getByText("Save workout"));
    expect(onChoose).toHaveBeenLastCalledWith("save");
    await fireEvent.press(screen.getByRole("switch"));
    await fireEvent.press(screen.getByText("Save workout"));
    expect(onChoose).toHaveBeenLastCalledWith("new");
    await fireEvent.press(screen.getByText("Discard workout"));
    expect(onDiscard).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getAllByLabelText("Keep going")[1]!);
    expect(onClose).toHaveBeenCalledTimes(4);
  });

  it("words each change", () => {
    const names: Record<string, string> = { a: "Lateral raise", b: "Face pull", c: "Dips" };
    expect(
      describeChanges(
        [
          { kind: "sets", exercise_id: "a", from: 3, to: 2 },
          { kind: "added", exercise_id: "b" },
          { kind: "removed", exercise_id: "c" },
          { kind: "order" },
        ],
        (ref) => names[ref]!,
      ),
    ).toEqual([
      "Lateral raise: 3 → 2 sets",
      "Added Face pull",
      "Removed Dips",
      "New exercise order",
    ]);
  });
});
