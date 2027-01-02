// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, renderHook, waitFor } from "@testing-library/react";
import { useTabsStore } from "@/features/tabs";
import { useOverlayStore } from "./overlays";
import { useNativeClose, useTabShortcuts } from "./useTabShortcuts";

function useTabChrome() {
  useTabShortcuts();
  useNativeClose();
}

let nativeClose: (() => void) | undefined;
const closeWindow = vi.fn();
vi.mock("@/platform/backend", () => ({ isTauri: true }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ close: closeWindow }) }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (event: string, callback: () => void) => {
    if (event === "bakrac://close-requested") nativeClose = callback;
    return () => {
      nativeClose = undefined;
    };
  },
}));

const tabs = useTabsStore.getState;
const shortcut = (key: string, shiftKey = false) => fireEvent.keyDown(window, { key, metaKey: true, shiftKey });

beforeEach(() => {
  useTabsStore.setState({ hydrated: true });
});

afterEach(() => {
  closeWindow.mockClear();
});

describe("console tab shortcuts", () => {
  it("adds, cycles and closes tabs, closing the window only on the last tab", async () => {
    renderHook(useTabChrome);
    const first = tabs().activeTabId;
    shortcut("t");
    const second = tabs().activeTabId;
    expect(second).not.toBe(first);
    shortcut("{", true);
    expect(tabs().activeTabId).toBe(first);
    shortcut("}", true);
    expect(tabs().activeTabId).toBe(second);
    shortcut("w");
    expect(tabs().activeTabId).toBe(first);
    expect(closeWindow).not.toHaveBeenCalled();
    shortcut("w");
    await waitFor(() => expect(closeWindow).toHaveBeenCalledOnce());
  });

  it.each([
    { connections: true },
    { variables: true },
    { drawer: true },
    { saveDraft: { text: "GET /", suggestedName: "Root" } },
  ])("leaves the tabs alone while %j is open", (overlay) => {
    tabs().addTab();
    renderHook(useTabChrome);
    useOverlayStore.getState().set(overlay);
    const before = tabs();
    shortcut("[", true);
    expect(tabs()).toBe(before);
    shortcut("]", true);
    expect(tabs()).toBe(before);
    shortcut("w");
    expect(tabs()).toBe(before);
    shortcut("t");
    expect(tabs()).toBe(before);
  });

  it("does not switch tabs or create another tab during close confirmation", () => {
    const first = tabs().activeTabId;
    tabs().addTab();
    tabs().setContent(first, "GET /");
    tabs().requestClose(first);
    expect(tabs().pendingCloseId).toBe(first);
    renderHook(useTabChrome);
    const before = tabs();
    shortcut("]", true);
    shortcut("t");
    expect(tabs()).toBe(before);
  });

  it("ignores shortcuts already consumed by an editor", () => {
    renderHook(useTabChrome);
    const event = new KeyboardEvent("keydown", { key: "t", ctrlKey: true, bubbles: true, cancelable: true });
    event.preventDefault();
    fireEvent(document.body, event);
    expect(tabs().editorTabs).toHaveLength(1);
  });

  it("leaves shortcuts to the input method during composition", () => {
    renderHook(useTabChrome);
    fireEvent.keyDown(window, { key: "t", ctrlKey: true, isComposing: true });
    expect(tabs().editorTabs).toHaveLength(1);
  });

  it("checks modal state at the time of the native Close command", async () => {
    tabs().addTab();
    renderHook(useTabChrome);
    await waitFor(() => expect(nativeClose).toBeDefined());
    useOverlayStore.getState().set({ drawer: true });
    act(() => nativeClose!());
    expect(tabs().editorTabs).toHaveLength(2);
    useOverlayStore.getState().set({ drawer: false });
    act(() => nativeClose!());
    expect(tabs().editorTabs).toHaveLength(1);
    useOverlayStore.getState().set({ variables: true });
    act(() => nativeClose!());
    await new Promise((resolve) => setTimeout(resolve));
    expect(closeWindow).not.toHaveBeenCalled();
  });

  it("closes the window on native Close before tabs have loaded", async () => {
    useTabsStore.setState({ hydrated: false });
    tabs().addTab();
    expect(tabs().hydrated).toBe(false);
    renderHook(useNativeClose);
    await waitFor(() => expect(nativeClose).toBeDefined());
    act(() => nativeClose!());
    await waitFor(() => expect(closeWindow).toHaveBeenCalledOnce());
    expect(tabs().editorTabs).toHaveLength(2);
  });
});
