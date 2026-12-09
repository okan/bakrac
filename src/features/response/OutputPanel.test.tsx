// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EditorView } from "@codemirror/view";
import { foldedRanges } from "@codemirror/language";
import { OutputPanel } from "./OutputPanel";

const json = JSON.stringify(
  { hits: { hits: [{ _source: { price: 12 } }, { _source: { price: 13 } }] }, took: 4 },
  null,
  2,
);

beforeEach(() => {
  // jsdom has no layout; CodeMirror only needs these to exist.
  document.createRange = () => {
    const range = new Range();
    range.getBoundingClientRect = () => new DOMRect();
    range.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] });
    return range;
  };
});

const view = () =>
  waitFor(() => {
    const v = EditorView.findFromDOM(document.querySelector<HTMLElement>(".cm-editor")!);
    if (!v) throw new Error("no editor yet");
    return v;
  });
const folds = (v: EditorView) => {
  let n = 0;
  foldedRanges(v.state).between(0, v.state.doc.length, () => {
    n++;
  });
  return n;
};

describe("OutputPanel", () => {
  it("shows and copies the path at the cursor", async () => {
    const onNotice = vi.fn();
    // user-event puts its own clipboard in place of navigator.clipboard.
    const user = userEvent.setup();
    render(<OutputPanel text={json} plain={false} onNotice={onNotice} />);
    expect(screen.getByText("Click a value to see its path")).toBeTruthy();
    const v = await view();
    v.dispatch({ selection: { anchor: json.indexOf("13") } });
    await screen.findByText("hits.hits[1]._source.price");
    await user.click(screen.getByRole("button", { name: "Copy path" }));
    expect(await navigator.clipboard.readText()).toBe("hits.hits[1]._source.price");
    await waitFor(() => expect(onNotice).toHaveBeenCalledWith("Path copied"));
  });

  it("folds to a level and unfolds", async () => {
    const user = userEvent.setup();
    render(<OutputPanel text={json} plain={false} />);
    const v = await view();
    await user.click(screen.getByRole("button", { name: "1" }));
    expect(folds(v)).toBe(1);
    await user.click(screen.getByRole("button", { name: "3" }));
    expect(folds(v)).toBe(2);
    await user.click(screen.getByRole("button", { name: "Unfold" }));
    expect(folds(v)).toBe(0);
  });

  it("has no path bar for plain text", () => {
    render(<OutputPanel text={"green open orders"} plain />);
    expect(screen.queryByText("Fold")).toBeNull();
  });
});
