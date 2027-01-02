// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Profiler } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EditorView } from "@codemirror/view";
import { foldedRanges } from "@codemirror/language";
import { useRunStore } from "@/features/run";
import { useTabsStore } from "@/features/tabs";
import * as backend from "@/platform/backend";
import { useNoticeStore } from "@/shared/notices";
import { OutputPanel } from "./OutputPanel";
import { ResponsePane } from "./ResponsePane";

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

afterEach(() => {
  useRunStore.setState({ blocks: [], running: false, runningTabId: null });
  useTabsStore.setState({ resultsByTab: {} });
});

const view = () =>
  waitFor(() => {
    const v = EditorView.findFromDOM(
      document.querySelector<HTMLElement>(".response-tab:not(.inactive) .cm-editor") ??
        document.querySelector<HTMLElement>(".cm-editor")!,
    );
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

  it("opens search with Ctrl+F, finds matches, and closes with Escape", async () => {
    const user = userEvent.setup();
    render(<OutputPanel text={json} plain={false} />);
    const v = await view();
    expect(v.contentDOM.getAttribute("tabindex")).toBe("0");

    v.contentDOM.focus();
    await user.keyboard("{Control>}f{/Control}");

    const input = await screen.findByPlaceholderText("Find");
    expect(document.activeElement).toBe(input);

    await user.type(input, "price");
    // @codemirror/search checks legacy `e.keyCode === 13`, which user-event leaves as 0.
    fireEvent.keyDown(input, { key: "Enter", keyCode: 13 });
    expect(v.state.sliceDoc(v.state.selection.main.from, v.state.selection.main.to)).toBe("price");

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByPlaceholderText("Find")).toBeNull());
    expect(document.activeElement).toBe(v.contentDOM);
  });
});

describe("ResponsePane", () => {
  it("opens search with Cmd+F when focus is on another control in the pane", async () => {
    const blocks = [
      {
        method: "GET",
        path: "/_search",
        response: {
          status: 200,
          statusText: "OK",
          contentType: "application/json",
          body: json,
          durationMs: 4,
          sizeBytes: json.length,
        },
      },
    ];
    useRunStore.setState({ running: false, blocks });
    useTabsStore.setState({ resultsByTab: { [useTabsStore.getState().activeTabId]: blocks } });
    const user = userEvent.setup();
    render(<ResponsePane />);
    await view();

    await user.click(screen.getByRole("button", { name: "Copy" }));
    await user.keyboard("{Meta>}f{/Meta}");

    expect(await screen.findByPlaceholderText("Find")).toBeTruthy();
  });

  it("leaves Cmd+F to the browser while the hits table is showing", async () => {
    setHits([{ _index: "orders", _id: "1", _source: { price: 12 } }]);
    const user = userEvent.setup();
    render(<ResponsePane />);
    await user.click(screen.getByRole("button", { name: "Table" }));
    const pane = document.querySelector(".response-tab:not(.inactive)")!;
    const event = new KeyboardEvent("keydown", { key: "f", metaKey: true, bubbles: true, cancelable: true });
    pane.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(screen.queryByPlaceholderText("Find")).toBeNull();
  });

  function setHits(hits: unknown[]) {
    const body = JSON.stringify({ hits: { hits } });
    const response = {
      status: 200,
      statusText: "OK",
      contentType: "application/json",
      body,
      durationMs: 1,
      sizeBytes: body.length,
    };
    const tabs = useTabsStore.getState();
    tabs.setResults(tabs.activeTabId, [{ method: "GET", path: "/_search", response }]);
  }

  it("only creates table cells in the visible table view", () => {
    setHits([{ _source: { price: 1 } }]);
    render(<ResponsePane />);
    expect(document.querySelector(".hits-table")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Table" }));
    expect(document.querySelectorAll(".hits-table td")).toHaveLength(4);
    fireEvent.click(screen.getByRole("button", { name: "JSON" }));
    expect(document.querySelector(".hits-table")).toBeNull();
  });

  it("does not render the response again when typing in the editor", () => {
    setHits([{ _source: { price: 1 } }]);
    const onRender = vi.fn();
    render(
      <Profiler id="response" onRender={onRender}>
        <ResponsePane />
      </Profiler>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Table" }));
    onRender.mockClear();
    const tabs = useTabsStore.getState();
    act(() => tabs.setContent(tabs.activeTabId, "GET /new"));
    expect(onRender).not.toHaveBeenCalled();
  });

  it("keeps the page, selection and scroll across tabs and resets them on new results", () => {
    const tabs = useTabsStore.getState();
    const first = tabs.activeTabId;
    const second = tabs.addTab();
    tabs.setActive(first);
    const hits = Array.from({ length: 103 }, (_, i) => ({ _index: "orders", _id: String(i) }));
    setHits(hits);
    render(<ResponsePane />);
    fireEvent.click(screen.getByRole("button", { name: "Table" }));
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(document.querySelectorAll(".hits-table tbody tr")).toHaveLength(3);
    expect(screen.getByText("orders/100")).toBeTruthy();
    fireEvent.click(screen.getByRole("cell", { name: "101" }));
    const table = () => document.querySelector<HTMLElement>(".hits-table-wrap")!;
    const detail = () => document.querySelector<HTMLElement>(".hit-detail")!;
    table().scrollLeft = 35;
    table().scrollTop = 24;
    detail().scrollTop = 20;
    fireEvent.scroll(table());
    fireEvent.scroll(detail());
    act(() => tabs.setActive(second));
    expect(document.querySelector(".hits-table")).toBeNull();
    act(() => tabs.setActive(first));
    expect(screen.getByText("orders/101")).toBeTruthy();
    expect(table().scrollLeft).toBe(35);
    expect(table().scrollTop).toBe(24);
    expect(detail().scrollTop).toBe(20);
    act(() => setHits(hits));
    expect(screen.getByText("orders/0")).toBeTruthy();
    expect(table().scrollLeft).toBe(0);
    expect(detail().scrollTop).toBe(0);
    expect(document.querySelectorAll(".hits-table tbody tr")).toHaveLength(100);
  });

  it("bounds the visible cells for 10,000 hits with disjoint fields", () => {
    setHits(Array.from({ length: 10_000 }, (_, i) => ({ _id: String(i), _source: { ["field" + i]: i } })));
    render(<ResponsePane />);
    expect(document.querySelector(".hits-table")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Table" }));
    expect(document.querySelectorAll(".hits-table th")).toHaveLength(53);
    expect(document.querySelectorAll(".hits-table td")).toHaveLength(5300);
    expect(document.querySelector(".hits-controls")?.textContent).toContain("First 50 source fields");
    fireEvent.click(document.querySelector(".hits-table tbody tr:last-child")!);
    expect(document.querySelector(".hit-detail pre")?.textContent).toContain('"field99": 99');
  });

  it("shows search hits as a table and opens the selected document", async () => {
    setHits([{ _index: "orders", _id: "1", _score: 1, _source: { price: 12 } }]);
    const user = userEvent.setup();
    render(<ResponsePane />);
    await user.click(screen.getByRole("button", { name: "Table" }));
    expect(screen.getByRole("columnheader", { name: "price" })).toBeTruthy();
    expect(screen.getByRole("cell", { name: "12" })).toBeTruthy();
    expect(screen.getByText(/"price": 12/)).toBeTruthy();
  });

  it("shows unsafe integers in the table and the selected document", async () => {
    const body = '{"hits":{"hits":[{"_index":"orders","_id":"1","_source":{"id":9223372036854775807}}]}}';
    const tabs = useTabsStore.getState();
    tabs.setResults(tabs.activeTabId, [
      {
        method: "GET",
        path: "/orders/_search",
        response: {
          status: 200,
          statusText: "OK",
          contentType: "application/json",
          body,
          durationMs: 4,
          sizeBytes: body.length,
        },
      },
    ]);
    const user = userEvent.setup();
    render(<ResponsePane />);
    await user.click(screen.getByRole("button", { name: "Table" }));
    expect(screen.getByRole("cell", { name: "9223372036854775807" })).toBeTruthy();
    expect(document.querySelector(".hit-detail pre")?.textContent).toContain("9223372036854775807");
    expect(document.querySelector(".hit-detail pre")?.textContent).not.toContain("9223372036854776000");
  });

  it("selects a hit row with the keyboard", async () => {
    setHits([
      { _index: "orders", _id: "1", _source: { price: 12 } },
      { _index: "orders", _id: "2", _source: { price: 9 } },
    ]);
    const user = userEvent.setup();
    render(<ResponsePane />);
    await user.click(screen.getByRole("button", { name: "Table" }));
    const first = document.querySelector<HTMLTableRowElement>(".hits-table tbody tr")!;
    first.focus();
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement?.textContent).toContain("2");
    expect(screen.getByText(/"price": 9/)).toBeTruthy();
  });

  it("downloads the unmodified JSON, including long integers and whitespace", async () => {
    const body = '{"id":9223372036854775807, "path":"a\\/b"}\n';
    const response = {
      status: 200,
      statusText: "OK",
      contentType: "application/json",
      body,
      durationMs: 4,
      sizeBytes: body.length,
    };
    const tabs = useTabsStore.getState();
    tabs.setResults(tabs.activeTabId, [{ method: "GET", path: "/orders/_search?q=tea", response }]);
    const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:response");
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    try {
      render(<ResponsePane />);
      await userEvent.click(screen.getByRole("button", { name: "Download" }));
      expect(click).toHaveBeenCalledOnce();
      const blob = create.mock.calls[0][0] as Blob;
      expect(await blob.text()).toBe(body);
      expect(blob.type).toBe("application/json");
      expect((click.mock.contexts[0] as HTMLAnchorElement).download).toMatch(/^orders-_search-\d{8}-\d{6}\.json$/);
    } finally {
      click.mockRestore();
      create.mockRestore();
    }
  });

  it("passes the raw body to the native dialog and stays quiet on cancellation", async () => {
    const body = '{"value":18446744073709551615}\n';
    const response = {
      status: 200,
      statusText: "OK",
      contentType: "application/json",
      body,
      durationMs: 4,
      sizeBytes: body.length,
    };
    const tabs = useTabsStore.getState();
    tabs.setResults(tabs.activeTabId, [{ method: "GET", path: "/orders", response }]);
    const native = vi.spyOn(backend, "isTauri", "get").mockReturnValue(true);
    const save = vi.spyOn(backend, "saveResponse").mockResolvedValue(false);
    try {
      render(<ResponsePane />);
      await userEvent.click(screen.getByRole("button", { name: "Download" }));
      expect(save).toHaveBeenCalledWith(expect.stringMatching(/^orders-.*\.json$/), body);
      expect(useNoticeStore.getState().message).toBeNull();
    } finally {
      save.mockRestore();
      native.mockRestore();
    }
  });

  it("disables download when there is no server response", () => {
    const tabs = useTabsStore.getState();
    tabs.setResults(tabs.activeTabId, [{ method: "GET", path: "/", error: "Could not connect" }]);
    render(<ResponsePane />);
    expect((screen.getByRole("button", { name: "Download" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("keeps the response scroll position when returning to a tab", async () => {
    const first = useTabsStore.getState().activeTabId;
    const second = useTabsStore.getState().addTab();
    const blocksFor = (id: string) => [
      {
        method: "GET",
        path: `/${id}`,
        response: {
          status: 200,
          statusText: "OK",
          contentType: "application/json",
          body: JSON.stringify({ id, pad: "x".repeat(200) }),
          durationMs: 1,
          sizeBytes: 1,
        },
      },
    ];
    useTabsStore.setState({
      activeTabId: first,
      resultsByTab: { [first]: blocksFor("a"), [second]: blocksFor("b") },
    });
    render(<ResponsePane />);
    const scroller = () => document.querySelector<HTMLElement>(".response-tab:not(.inactive) .cm-scroller")!;
    await view();
    scroller().scrollTop = 48;

    useTabsStore.getState().setActive(second);
    await waitFor(() => expect(scroller().scrollTop).toBe(0));

    useTabsStore.getState().setActive(first);
    await waitFor(() => expect(scroller().scrollTop).toBe(48));
  });
});
