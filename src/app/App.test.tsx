// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EditorView } from "@codemirror/view";
import { redo, undo } from "@codemirror/commands";
import { forEachDiagnostic } from "@codemirror/lint";
import { takeSession, useTabsStore } from "@/features/tabs";
import { useRunStore } from "@/features/run";
import type { EsResponse } from "@/platform/bindings/EsResponse";

const esRequest = vi.fn();
vi.mock("@/platform/backend", () => ({
  isTauri: false,
  esRequest: (...a: unknown[]) => esRequest(...a),
  onQuitRequested: async () => () => {},
  keychainSet: async () => {},
  keychainDelete: async () => {},
  saveResponse: async () => false,
}));
const { default: App } = await import("./App");

const ok = (body: unknown): EsResponse => ({
  status: 200,
  statusText: "OK",
  contentType: "application/json",
  body: JSON.stringify(body),
  durationMs: 1,
  sizeBytes: 1,
});

beforeEach(() => {
  localStorage.clear();
  // jsdom has no layout; CodeMirror only needs these to exist.
  document.createRange = () => {
    const range = new Range();
    range.getBoundingClientRect = () => new DOMRect();
    range.getClientRects = () =>
      ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
    return range;
  };
  esRequest.mockImplementation((args: { path: string }) => {
    if (args.path === "/") return Promise.resolve(ok({ cluster_name: "local-dev", version: { number: "8.17.0" } }));
    if (args.path.startsWith("/_cat/indices")) return Promise.resolve(ok([{ index: "orders" }, { index: "products" }]));
    return Promise.resolve(ok([]));
  });
});

/** An editor's view once it is mounted; editors are created in an effect after the first render. */
const viewIn = (selector: string) =>
  waitFor(() => {
    const el = document.querySelector<HTMLElement>(selector);
    const view = el && EditorView.findFromDOM(el);
    if (!view) throw new Error(`No editor at ${selector} yet`);
    return view;
  });
const consoleView = () => viewIn(".pane-left .cm-editor");
const outputText = async () => (await viewIn(".response-tab:not(.inactive) .cm-editor")).state.doc.toString();

describe("App", () => {
  it("has nothing about updates in a browser", async () => {
    render(<App />);
    await consoleView();
    await userEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(screen.getByText("Request timeout")).toBeTruthy();
    expect(screen.queryByText(/updates/i)).toBeNull();
  });

  it("shows the cluster of the saved connection and its environment", async () => {
    localStorage.setItem(
      "bakrac:connections",
      JSON.stringify([
        { id: "c1", name: "Prod EU", url: "http://es:9200", authType: "none", environment: "production" },
      ]),
    );
    localStorage.setItem("bakrac:activeConnectionId", JSON.stringify("c1"));
    render(<App />);
    await waitFor(() => expect(screen.getByText("local-dev · v8.17.0 · 2 indices")).toBeTruthy());
    expect(screen.getByText("Production")).toBeTruthy();
    expect(document.querySelector(".topbar")?.className).toContain("env-production");
  });

  it("starts without a connection", async () => {
    render(<App />);
    await waitFor(() => expect(screen.getByText("No connection")).toBeTruthy());
    expect(esRequest).not.toHaveBeenCalled();
  });

  it("saves the request at the cursor and adds it back from the Saved tab", async () => {
    localStorage.setItem("bakrac:editorContent", JSON.stringify('GET /orders/_search\n{\n  "size": 2\n}\n'));
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Save" }));
    const name = screen.getByRole("textbox", { name: "Name" });
    expect((name as HTMLInputElement).value).toBe("GET /orders/_search");
    await user.keyboard("Latest orders{Enter}");
    expect(screen.getByText("Saved “Latest orders”")).toBeTruthy();
    expect(JSON.parse(localStorage.getItem("bakrac:savedQueries")!)).toMatchObject([
      { name: "Latest orders", text: 'GET /orders/_search\n{\n  "size": 2\n}' },
    ]);

    await user.click(screen.getByRole("button", { name: "History" }));
    await user.click(screen.getByRole("tab", { name: /Saved/ }));
    await user.click(screen.getByRole("button", { name: "Add to editor" }));
    const view = await consoleView();
    const request = 'GET /orders/_search\n{\n  "size": 2\n}';
    expect(view.state.doc.toString()).toBe(`${request}\n\n# Latest orders\n${request}\n`);
    // The cursor lands on the inserted request, not on its name comment.
    expect(view.state.doc.lineAt(view.state.selection.main.head).number).toBe(7);
  });

  function connect(editorContent: string) {
    localStorage.setItem(
      "bakrac:connections",
      JSON.stringify([{ id: "c1", name: "Local", url: "http://es:9200", authType: "none" }]),
    );
    localStorage.setItem("bakrac:activeConnectionId", JSON.stringify("c1"));
    localStorage.setItem("bakrac:editorContent", JSON.stringify(editorContent));
  }

  function hangOn(path: string, runningTasks: (opaqueId: string) => unknown = () => ({ nodes: {} })) {
    const calls: Array<{ requestId?: string; timeoutMs?: number; signal?: AbortSignal }> = [];
    esRequest.mockImplementation(
      (args: { path: string; requestId?: string; timeoutMs?: number; signal?: AbortSignal }) => {
        if (args.path === "/") return Promise.resolve(ok({ cluster_name: "local-dev", version: { number: "8.17.0" } }));
        if (args.path === path) {
          calls.push(args);
          return new Promise((_, reject) =>
            args.signal?.addEventListener("abort", () => reject(new Error("Request stopped"))),
          );
        }
        if (args.path === "/_tasks") return Promise.resolve(ok(runningTasks(calls[0]?.requestId ?? "")));
        return Promise.resolve(ok([]));
      },
    );
    return calls;
  }

  it("keeps focus in Save when Cmd+T is pressed and restores the shortcut after Escape", async () => {
    connect("GET /orders");
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Save" }));
    const name = screen.getByRole("textbox", { name: "Name" });
    fireEvent.keyDown(name, { key: "Escape", isComposing: true });
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.keyDown(name, { key: "t", metaKey: true });
    expect(document.activeElement).toBe(name);
    expect(useTabsStore.getState().editorTabs).toHaveLength(1);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.keyDown((await consoleView()).contentDOM, { key: "t", metaKey: true });
    expect(useTabsStore.getState().editorTabs).toHaveLength(2);
  });

  it("does not open a second confirmation over a pending production write", async () => {
    connect("DELETE /orders");
    localStorage.setItem(
      "bakrac:connections",
      JSON.stringify([{ id: "c1", name: "Prod", url: "http://es:9200", authType: "none", environment: "production" }]),
    );
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText(/local-dev/);
    await user.click(screen.getByRole("button", { name: "New tab" }));
    await user.click(screen.getByRole("tab", { name: "Untitled 1" }));
    await user.click(screen.getByRole("button", { name: /Run/ }));
    const input = screen.getByLabelText(/to confirm/);
    fireEvent.keyDown(input, { key: "w", metaKey: true });
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(useTabsStore.getState().pendingCloseId).toBeNull();
    expect(document.activeElement).toBe(input);
    await user.keyboard("{Escape}");
    expect(useRunStore.getState().pending).toBeNull();
    expect(esRequest).not.toHaveBeenCalledWith(expect.objectContaining({ method: "DELETE" }));
  });

  it("uses Escape to cancel a rename or close dialog without stopping a running request", async () => {
    connect("GET /orders/_search");
    const calls = hangOn("/orders/_search");
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText(/local-dev/);
    await user.click(screen.getByRole("button", { name: /Run/ }));
    await user.dblClick(screen.getByRole("tab", { name: "Untitled 1" }));
    await user.type(screen.getByRole("textbox", { name: "Tab name" }), "Draft{Escape}");
    expect(screen.getByRole("tab", { name: "Untitled 1" })).toBeTruthy();
    expect(calls[0].signal?.aborted).toBe(false);
    await user.click(screen.getByRole("button", { name: "New tab" }));
    await user.click(screen.getByRole("button", { name: "Close Untitled 1" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(calls[0].signal?.aborted).toBe(false);
    await user.keyboard("{Escape}");
    expect(calls[0].signal?.aborted).toBe(true);
    await waitFor(() => expect(useRunStore.getState().running).toBe(false));
  });

  it("stops a batch with the Stop button and cancels what it left running on the cluster", async () => {
    connect("POST /orders/_delete_by_query\n{}\n\nGET /orders/_count");
    const calls = hangOn("/orders/_delete_by_query", (id) => ({
      nodes: { n1: { tasks: { "n1:7": { cancellable: true, headers: { "X-Opaque-Id": id } } } } },
    }));
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText(/local-dev/);
    const view = await consoleView();
    view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } });
    await user.click(screen.getByRole("button", { name: /Run/ }));
    await user.click(await screen.findByRole("button", { name: /Stop/ }));

    await waitFor(async () => expect(await outputText()).toContain("[STOPPED]"));
    expect(await outputText()).toContain(
      "# POST /orders/_delete_by_query [STOPPED]\nStopped. Its task on the cluster was cancelled too.",
    );
    expect(await outputText()).toContain("# GET /orders/_count [STOPPED]\nNot sent: an earlier request was stopped");
    expect(calls[0].requestId).toMatch(/^[\w-]{36}$/);
    expect(esRequest).toHaveBeenCalledWith(expect.objectContaining({ method: "POST", path: "/_tasks/n1:7/_cancel" }));
    expect(esRequest).not.toHaveBeenCalledWith(expect.objectContaining({ path: "/orders/_count" }));
    expect(screen.getByRole("button", { name: /Run/ })).toBeTruthy();
  });

  it("stops with Esc and sends the timeout chosen in Settings", async () => {
    connect("GET /orders/_search");
    const calls = hangOn("/orders/_search");
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText(/local-dev/);
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("button", { name: /^30 s/ }));
    expect(JSON.parse(localStorage.getItem("bakrac:requestTimeoutMs")!)).toBe(30_000);

    await user.click(screen.getByRole("button", { name: /Run/ }));
    await screen.findByRole("button", { name: /Stop/ });
    expect(calls[0].timeoutMs).toBe(30_000);
    await user.keyboard("{Escape}");
    await waitFor(async () => expect(await outputText()).toBe("Stopped."));
    expect(screen.getByText("STOPPED")).toBeTruthy();
  });

  it("marks where Elasticsearch found an error, and keeps the mark through a pending lint pass", async () => {
    connect('GET /orders/_search\n{\n  # match needs an object\n  "query": {\n    "match": []\n  }\n}');
    const error = {
      root_cause: [
        { type: "parsing_exception", reason: "[match] unknown token [START_ARRAY] after [query]", line: 3, col: 14 },
      ],
    };
    esRequest.mockImplementation((args: { path: string }) => {
      if (args.path === "/") return Promise.resolve(ok({ cluster_name: "local-dev", version: { number: "8.17.0" } }));
      if (args.path === "/orders/_search") {
        return Promise.resolve({ ...ok({ error, status: 400 }), status: 400, statusText: "Bad Request" });
      }
      return Promise.resolve(ok([]));
    });
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText(/local-dev/);
    const view = await consoleView();
    // Typing schedules a lint pass; run before it fires.
    view.dispatch({ changes: { from: view.state.doc.length, insert: "\n" } });
    await user.click(screen.getByRole("button", { name: /Run/ }));

    const marks = () => {
      const out: string[] = [];
      forEachDiagnostic(view.state, (d, from, to) =>
        out.push(`${d.source}: ${view.state.sliceDoc(from, to)} ${d.message}`),
      );
      return out;
    };
    const expected = ["Elasticsearch: [ parsing_exception: [match] unknown token [START_ARRAY] after [query]"];
    await waitFor(() => expect(marks()).toEqual(expected));
    await new Promise((r) => setTimeout(r, 800));
    expect(marks()).toEqual(expected);
  });

  it("saves the request below a name comment when the cursor is on the comment", async () => {
    const doc = "GET /a\n\n# Latest orders\nGET /orders/_search";
    localStorage.setItem("bakrac:editorContent", JSON.stringify(doc));
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("button", { name: "Save" });
    const view = await consoleView();
    view.dispatch({ selection: { anchor: doc.indexOf("Latest") } });
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect((screen.getByRole("textbox", { name: "Name" }) as HTMLInputElement).value).toBe("Latest orders");
    expect(document.querySelector(".save-preview")?.textContent).toBe("GET /orders/_search");
  });

  it("switches connections and opens the manager from the dropdown menu", async () => {
    localStorage.setItem(
      "bakrac:connections",
      JSON.stringify([
        { id: "c1", name: "Alpha", url: "http://es:9200", authType: "none" },
        { id: "c2", name: "Beta", url: "http://es:9200", authType: "none" },
      ]),
    );
    localStorage.setItem("bakrac:activeConnectionId", JSON.stringify("c2"));
    const user = userEvent.setup();
    render(<App />);
    const trigger = await screen.findByRole("button", { name: "Active connection" });
    expect(trigger.textContent).toBe("Beta");

    await user.click(trigger);
    const alpha = screen.getByRole("menuitemradio", { name: "Alpha" });
    const beta = screen.getByRole("menuitemradio", { name: "Beta" });
    expect(alpha.getAttribute("aria-checked")).toBe("false");
    expect(beta.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("menuitem", { name: "Manage connections…" })).toBeTruthy();

    await user.click(alpha);
    expect(trigger.textContent).toBe("Alpha");
    expect(JSON.parse(localStorage.getItem("bakrac:activeConnectionId")!)).toBe("c1");
    expect(screen.queryByRole("menu")).toBeNull();

    await user.click(trigger);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);

    await user.click(trigger);
    await user.click(screen.getByRole("menuitem", { name: "Manage connections…" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("closes the connection menu on Esc without stopping a running request", async () => {
    connect("GET /orders/_search");
    hangOn("/orders/_search");
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText(/local-dev/);
    await user.click(screen.getByRole("button", { name: /Run/ }));
    await screen.findByRole("button", { name: /Stop/ });

    await user.click(screen.getByRole("button", { name: "Active connection" }));
    expect(screen.getByRole("menu")).toBeTruthy();
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getByRole("button", { name: /Stop/ })).toBeTruthy();
    expect(screen.queryByText("STOPPED")).toBeNull();
  });

  it("keeps focus on the connection button after keyboard selection and dialog close", async () => {
    localStorage.setItem(
      "bakrac:connections",
      JSON.stringify([
        { id: "c1", name: "Alpha", url: "http://es:9200", authType: "none" },
        { id: "c2", name: "Beta", url: "http://es:9200", authType: "none" },
      ]),
    );
    localStorage.setItem("bakrac:activeConnectionId", JSON.stringify("c2"));
    const user = userEvent.setup();
    render(<App />);
    const trigger = await screen.findByRole("button", { name: "Active connection" });

    trigger.focus();
    await user.keyboard("{Enter}");
    await user.tab();
    const alpha = screen.getByRole("menuitemradio", { name: "Alpha" });
    expect(document.activeElement).toBe(alpha);
    await user.keyboard("{Enter}");
    expect(trigger.textContent).toBe("Alpha");
    expect(document.activeElement).toBe(trigger);

    await user.keyboard("{Enter}");
    screen.getByRole("menuitem", { name: "Manage connections…" }).focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("dialog")).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("does not cache the closed editor when switching to the fallback tab", async () => {
    const user = userEvent.setup();
    render(<App />);
    await consoleView();
    for (let i = 0; i < 3; i++) {
      await user.click(screen.getByRole("button", { name: "New tab" }));
      const closed = useTabsStore.getState().activeTabId;
      await user.click(screen.getByRole("button", { name: "Close Untitled 2" }));
      expect(takeSession(closed)).toBeUndefined();
    }
  });

  it("only caches inactive editors and restores the cursor and undo history", async () => {
    const user = userEvent.setup();
    render(<App />);
    const view = await consoleView();
    await user.click(screen.getByRole("button", { name: "New tab" }));
    const second = useTabsStore.getState().activeTabId;
    view.dispatch({ changes: { from: 0, insert: "GET /orders" }, selection: { anchor: 5 } });
    await user.click(screen.getByRole("tab", { name: "Untitled 1" }));
    await user.click(screen.getByRole("tab", { name: "Untitled 2" }));
    expect(view.state.selection.main.head).toBe(5);
    expect(undo(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("");
    expect(redo(view)).toBe(true);
    expect(view.state.doc.toString()).toBe("GET /orders");
    expect(takeSession(second)).toBeUndefined();
    await user.click(screen.getByRole("tab", { name: "Untitled 1" }));
    await user.click(screen.getByRole("button", { name: "Close Untitled 2" }));
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(takeSession(second)).toBeUndefined();
  });

  it("applies background errors only when the original tab is restored", async () => {
    connect("GET /orders/_search\n{}");
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText(/local-dev/);
    const view = await consoleView();
    let finish!: (response: EsResponse) => void;
    const pending = new Promise<EsResponse>((resolve) => {
      finish = resolve;
    });
    esRequest.mockImplementation((args: { path: string }) =>
      args.path === "/orders/_search" ? pending : Promise.resolve(ok([])),
    );
    await user.click(screen.getByRole("button", { name: /Run/ }));
    await user.click(screen.getByRole("button", { name: "New tab" }));
    finish({ ...ok({ error: { reason: "bad query", line: 1, col: 1 } }), status: 400, statusText: "Bad Request" });
    await waitFor(() => expect(useRunStore.getState().running).toBe(false));

    const errors = () => {
      const messages: string[] = [];
      forEachDiagnostic(view.state, (d) => messages.push(d.message));
      return messages;
    };
    expect(errors()).toEqual([]);
    expect(await outputText()).toBe("");
    await user.click(screen.getByRole("tab", { name: "Untitled 1" }));
    expect(errors()).toEqual(["bad query"]);
    expect(await outputText()).toContain("bad query");
  });

  it("asks before stopping a background request even when its text has been cleared", async () => {
    connect("GET /orders/_search");
    const calls = hangOn("/orders/_search");
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText(/local-dev/);
    const view = await consoleView();
    const first = useTabsStore.getState().activeTabId;
    await user.click(screen.getByRole("button", { name: /Run/ }));
    view.dispatch({ changes: { from: 0, to: view.state.doc.length } });
    await user.click(screen.getByRole("button", { name: "New tab" }));
    const close = screen.getByRole("button", { name: "Close Untitled 1" });
    await user.click(close);
    expect(screen.getByRole("dialog").textContent).toContain("cluster");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(calls[0].signal?.aborted).toBe(false);
    await user.click(close);
    await user.click(screen.getByRole("button", { name: "Stop and close" }));
    expect(calls[0].signal?.aborted).toBe(true);
    await waitFor(() => expect(useRunStore.getState().running).toBe(false));
    expect(useTabsStore.getState().resultsByTab[first]).toBeUndefined();
    expect(takeSession(first)).toBeUndefined();
    expect(await outputText()).toBe("");
  });

  it("keeps each console tab's text and last response", async () => {
    connect("GET /orders/_search");
    esRequest.mockImplementation((args: { path: string }) => {
      if (args.path === "/") return Promise.resolve(ok({ cluster_name: "local-dev", version: { number: "8.17.0" } }));
      if (args.path === "/orders/_search") return Promise.resolve(ok({ hits: { hits: [{ _id: "1" }] } }));
      return Promise.resolve(ok([]));
    });
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText(/local-dev/);
    await user.click(screen.getByRole("button", { name: /Run/ }));
    await waitFor(async () => expect(await outputText()).toContain('"_id"'));

    await user.click(screen.getByRole("button", { name: "New tab" }));
    const view = await consoleView();
    expect(view.state.doc.toString()).toBe("");
    view.dispatch({ changes: { from: 0, insert: "GET /products/_search" } });

    await user.click(screen.getAllByRole("tab")[0]);
    expect((await consoleView()).state.doc.toString()).toBe("GET /orders/_search");
    expect(await outputText()).toContain('"_id"');
    expect(useRunStore.getState().blocks).toEqual([]);
    expect(useRunStore.getState().serverErrors).toBeNull();
  });

  it("keeps focus on the tab after arrow-key navigation", async () => {
    const user = userEvent.setup();
    render(<App />);
    await consoleView();
    await user.click(screen.getByRole("button", { name: "New tab" }));
    const second = screen.getByRole("tab", { name: "Untitled 2" });
    second.focus();
    await user.keyboard("{ArrowLeft}");
    const first = screen.getByRole("tab", { name: "Untitled 1" });
    expect(first.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(first);
  });
});
