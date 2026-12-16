import { fireEvent, render } from "@testing-library/react";
import { useReaderScroll } from "./useReaderScroll";

function Pane({ offsets }: { offsets: Map<string, number> }) {
  const pane = useReaderScroll("m1", true, false, false, offsets);
  return (
    <div ref={pane} data-testid="pane">
      <div>letter</div>
    </div>
  );
}

test("a short message keeps the saved reading position", () => {
  const offsets = new Map([["m1", 160]]);
  const { getByTestId } = render(<Pane offsets={offsets} />);
  const pane = getByTestId("pane");
  Object.defineProperty(pane, "scrollHeight", { configurable: true, get: () => 80 });
  Object.defineProperty(pane, "clientHeight", { configurable: true, get: () => 80 });
  pane.scrollTop = 0;
  fireEvent.scroll(pane);
  expect(offsets.get("m1")).toBe(160);
});
