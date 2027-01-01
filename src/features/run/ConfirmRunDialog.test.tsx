// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Connection } from "@/features/connections";
import type { EsResponse } from "@/platform/bindings/EsResponse";
import { renderWithEditor } from "@/test/withEditor";

const esRequest = vi.fn();
vi.mock("@/platform/backend", () => ({ isTauri: false, esRequest: (...a: unknown[]) => esRequest(...a) }));
const { ConfirmRunDialog } = await import("./ConfirmRunDialog");
const { useRunStore } = await import("./store");
const { useConnectionsStore } = await import("@/features/connections");

const prod: Connection = {
  id: "prod",
  name: "Prod EU",
  url: "https://prod:9200",
  authType: "none",
  environment: "production",
};
const write = { method: "POST", path: "/orders/_doc", irreversible: false };
const destroy = { method: "DELETE", path: "/orders", irreversible: true, reason: "deletes data" };

const response: EsResponse = {
  status: 200,
  statusText: "OK",
  contentType: "application/json",
  body: "{}",
  durationMs: 1,
  sizeBytes: 2,
};

beforeEach(() => {
  esRequest.mockReset();
  esRequest.mockResolvedValue(response);
});

function setup(items = [write]) {
  useConnectionsStore.setState({
    connections: [prod],
    activeConnectionId: "prod",
    status: { kind: "ok", info: { name: "prod-eu", version: "8.17.0" } },
  });
  const prepared = items.map((i) => ({
    method: i.method,
    path: i.path,
    body: "",
    original: {
      method: i.method,
      path: i.path,
      body: "",
      from: 0,
      to: 0,
      bodyFrom: 0,
      bodyTo: 0,
      line: 1,
      bodyHasComments: false,
    },
    missing: [],
  }));
  useRunStore.setState({ pending: { connection: prod, prepared, items, doc: null, tabId: "" } });
  const editor = renderWithEditor(<ConfirmRunDialog />);
  return { editor, user: userEvent.setup() };
}

const pending = () => useRunStore.getState().pending;

describe("ConfirmRunDialog", () => {
  it("focuses Cancel so a stray Enter runs nothing", async () => {
    const { editor, user } = setup();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel" }));
    await user.keyboard("{Enter}");
    expect(pending()).toBeNull();
    expect(editor.focus).toHaveBeenCalledOnce();
    expect(esRequest).not.toHaveBeenCalled();
  });

  it("runs reversible writes after one click", async () => {
    const { editor, user } = setup();
    await user.click(screen.getByRole("button", { name: "Run on production" }));
    expect(pending()).toBeNull();
    expect(editor.focus).toHaveBeenCalledOnce();
    // A write also reloads the index list, so the batch is the first call, not the only one.
    await waitFor(() =>
      expect(esRequest).toHaveBeenCalledWith(expect.objectContaining({ method: "POST", path: "/orders/_doc" })),
    );
  });

  it("requires the cluster name for irreversible requests and shows why", async () => {
    const { user } = setup([write, destroy]);
    expect(screen.getByText("deletes data")).toBeTruthy();
    expect(screen.getByText("cannot be undone")).toBeTruthy();
    const input = screen.getByLabelText(/to confirm/);
    const run = screen.getByRole<HTMLButtonElement>("button", { name: "Run 2 on production" });
    expect(document.activeElement).toBe(input);
    expect(run.disabled).toBe(true);
    await user.type(input, "prod-e{Enter}");
    expect(pending()).not.toBeNull();
    expect(esRequest).not.toHaveBeenCalled();
    await user.type(input, "u{Enter}");
    expect(pending()).toBeNull();
    await waitFor(() =>
      expect(esRequest).toHaveBeenCalledWith(expect.objectContaining({ method: "DELETE", path: "/orders" })),
    );
    expect(esRequest).toHaveBeenCalledWith(expect.objectContaining({ method: "POST", path: "/orders/_doc" }));
  });

  it("cancels on Escape", async () => {
    const { editor, user } = setup([destroy]);
    await user.keyboard("{Escape}");
    expect(pending()).toBeNull();
    expect(editor.focus).toHaveBeenCalledOnce();
    expect(esRequest).not.toHaveBeenCalled();
  });

  it("is modal and keeps Tab inside", async () => {
    const { user } = setup();
    const dialog = screen.getByRole("dialog", { name: "Run a write request on production?" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Run on production" }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel" }));
  });
});
