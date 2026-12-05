import { fireEvent, render, screen } from "@testing-library/react-native";

import { describeChanges, FinishSheet } from "../finish-sheet";

function renderSheet(props: { planName?: string; changes?: string[]; unticked?: number }) {
  const onChoose = jest.fn();
  const onDiscard = jest.fn();
  const onClose = jest.fn();
  const view = render(
    <FinishSheet
      planName={props.planName}
      changes={props.changes ?? []}
      unticked={props.unticked ?? 0}
      onChoose={onChoose}
      onDiscard={onDiscard}
      onClose={onClose}
    />,
  );
  return { view, onChoose, onDiscard, onClose };
}

describe("FinishSheet", () => {
  it("lists what changed and updates the workout or keeps it", async () => {
    const { view, onChoose, onClose } = renderSheet({
      planName: "Push Day",
      changes: ["Lateral raise: 3 → 2 sets", "Added Face pull"],
      unticked: 1,
    });
    await view;
    expect(screen.getByText("You changed Push Day this time:")).toBeTruthy();
    expect(screen.getByText("• Lateral raise: 3 → 2 sets")).toBeTruthy();
    expect(screen.getByText("1 set not ticked won't be saved.")).toBeTruthy();

    await fireEvent.press(screen.getByText("Save and update Push Day"));
    expect(onChoose).toHaveBeenLastCalledWith("update");
    await fireEvent.press(screen.getByText("Save, keep Push Day as it was"));
    expect(onChoose).toHaveBeenLastCalledWith("keep");
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("offers a new workout when it started empty, plus discard and keep going", async () => {
    const { view, onChoose, onDiscard, onClose } = renderSheet({ unticked: 2 });
    await view;
    expect(screen.queryByText(/You changed/)).toBeNull();
    expect(screen.getByText("2 sets not ticked won't be saved.")).toBeTruthy();

    await fireEvent.press(screen.getByText("Save as a new workout"));
    expect(onChoose).toHaveBeenLastCalledWith("new");
    await fireEvent.press(screen.getByText("Save"));
    expect(onChoose).toHaveBeenLastCalledWith("save");
    await fireEvent.press(screen.getByText("Discard workout"));
    expect(onDiscard).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByText("Keep going"));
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
