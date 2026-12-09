// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Connection } from "./types";

// Run the real keychain functions unless a case replaces them.
const keychainSet = vi.hoisted(() => vi.fn());
const keychainDelete = vi.hoisted(() => vi.fn());
const esRequest = vi.hoisted(() => vi.fn());
vi.mock("@/platform/backend", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/platform/backend")>();
  keychainSet.mockImplementation(actual.keychainSet);
  keychainDelete.mockImplementation(actual.keychainDelete);
  return { ...actual, keychainSet, keychainDelete, esRequest };
});
const { ConnectionsDialog } = await import("./ConnectionsDialog");
const { BackendError } = await import("@/platform/backend");
const { useConnectionsStore } = await import("./store");
const { useNoticeStore } = await import("@/shared/notices");

const local: Connection = {
  id: "a",
  name: "Local ES",
  url: "http://localhost:9200",
  authType: "none",
  environment: "local",
};
const prod: Connection = {
  id: "b",
  name: "Prod EU",
  url: "https://prod:9200",
  authType: "basic",
  username: "elastic",
  environment: "production",
};

const staging: Connection = {
  id: "c",
  name: "Staging",
  url: "http://staging:9200",
  authType: "basic",
  username: "elastic",
  environment: "test",
};

function setup(connections = [local, prod], activeId: string | null = "a") {
  useConnectionsStore.setState({ connections, activeConnectionId: activeId });
  const onClose = vi.fn();
  render(<ConnectionsDialog onClose={onClose} />);
  return { onClose, user: userEvent.setup() };
}

const answer = (status: number, statusText: string, body: string) => ({
  status,
  statusText,
  body,
  contentType: "application/json",
  durationMs: 12,
  sizeBytes: body.length,
});
const cluster = JSON.stringify({ cluster_name: "orders-eu", version: { number: "9.1.0" } });
// jsdom has no layout, so it leaves scrolling out.
const scrollIntoView = vi.fn();
Element.prototype.scrollIntoView = scrollIntoView;
const scrolledTo = () => scrollIntoView.mock.contexts.slice(-1)[0] as HTMLElement | undefined;
beforeEach(() => {
  esRequest.mockReset();
  keychainDelete.mockClear();
  scrollIntoView.mockClear();
  esRequest.mockResolvedValue(answer(200, "OK", cluster));
});

/** Makes the next call of a keychain function wait until the returned function is called. */
function holdNext(call: typeof keychainSet) {
  let release = () => {};
  call.mockImplementationOnce(() => new Promise<void>((resolve) => (release = resolve)));
  return () => release();
}

const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const noButton = (name: string) => expect(screen.queryByRole("button", { name })).toBeNull();
const bar = () => screen.getByRole("alertdialog");
const noBar = () => expect(screen.queryByRole("alertdialog")).toBeNull();
const nameValue = () => screen.getByLabelText<HTMLInputElement>("Name").value;
/** What is read out with the password field, or null when nothing is. */
function passwordNote() {
  const id = screen.getByLabelText("Password").getAttribute("aria-describedby");
  return id ? (document.getElementById(id)?.textContent ?? "") : null;
}
async function edit(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("Name"), "!");
}

describe("ConnectionsDialog", () => {
  it("labels every field and focuses the name", () => {
    setup();
    const name = screen.getByLabelText<HTMLInputElement>("Name");
    expect(document.activeElement).toBe(name);
    expect(name.value).toBe("Local ES");
    expect(screen.getByLabelText<HTMLInputElement>("URL").value).toBe("http://localhost:9200");
    expect(screen.getByRole("radiogroup", { name: "Environment" })).toBeTruthy();
    expect(screen.getByRole<HTMLInputElement>("radio", { name: "Local" }).checked).toBe(true);
    expect(screen.getByRole("radiogroup", { name: "Authentication" })).toBeTruthy();
    expect(screen.getByRole<HTMLInputElement>("radio", { name: "None" }).checked).toBe(true);
  });

  it("switches connections from the list buttons", async () => {
    const { user } = setup();
    const row = screen.getByRole("button", { name: /Prod EU/ });
    expect(row.textContent).toContain("Production");
    await user.click(row);
    expect(row.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByLabelText<HTMLInputElement>("Name").value).toBe("Prod EU");
    expect(screen.getByRole<HTMLInputElement>("radio", { name: "Production" }).checked).toBe(true);
    expect(screen.getByLabelText<HTMLInputElement>("Username").value).toBe("elastic");
    expect(screen.getByLabelText("Password")).toBeTruthy();
  });

  it("saves a new connection with a trimmed URL and its environment", async () => {
    const { user } = setup([], null);
    const name = screen.getByLabelText("Name");
    await user.type(name, "Staging");
    const url = screen.getByLabelText("URL");
    await user.clear(url);
    await user.type(url, "  http://staging:9200//  ");
    await user.click(screen.getByRole("radio", { name: "Test" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(useConnectionsStore.getState().connections).toEqual([
      expect.objectContaining({ name: "Staging", url: "http://staging:9200", environment: "test", authType: "none" }),
    ]);
    expect(useNoticeStore.getState().message).toBe("Connection saved");
  });

  it("closes on Escape", async () => {
    const { onClose, user } = setup();
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("shows the keychain's own text when saving the password fails", async () => {
    keychainSet.mockRejectedValueOnce(new BackendError("keychain", "The keychain is locked"));
    const { user } = setup([prod], "b");
    await user.type(screen.getByLabelText("Password"), "secret");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Could not store password in keychain: The keychain is locked")).toBeTruthy();
    expect(useConnectionsStore.getState().connections).toEqual([prod]);
    expect(useNoticeStore.getState().message).toBeNull();
  });

  it("marks the connection in use with its status", () => {
    useConnectionsStore.setState({ status: { kind: "ok", info: { name: "c", version: "9.1.0" } } });
    setup();
    const inUse = screen.getByRole("button", { name: /Local ES/ });
    expect(inUse.textContent).toContain("In use");
    expect(inUse.querySelector(".dot.ok")).toBeTruthy();
    const other = screen.getByRole("button", { name: /Prod EU/ });
    expect(other.textContent).not.toContain("In use");
    expect(other.querySelector(".dot")).toBeNull();
  });

  it("says the status of the connection in use in words too", () => {
    const status = useConnectionsStore.setState;
    status({ status: { kind: "ok", info: { name: "c", version: "9.1.0" } } });
    setup();
    const row = within(screen.getByRole("button", { name: /Local ES/ }));
    expect(row.getByRole("img", { name: "Connected" })).toBeTruthy();
    act(() => status({ status: { kind: "error", message: "refused" } }));
    expect(row.getByRole("img", { name: "Connection failed" })).toBeTruthy();
    act(() => status({ status: { kind: "connecting" } }));
    expect(row.getByRole("img", { name: "Connecting" })).toBeTruthy();
    act(() => status({ status: { kind: "idle" } }));
    expect(row.queryByRole("img")).toBeNull();
  });

  it("explains the chosen environment", async () => {
    const { user } = setup();
    expect(screen.getByText("No extra marking or checks.")).toBeTruthy();
    await user.click(screen.getByRole("radio", { name: "Test" }));
    expect(screen.getByText("Marked in yellow across the app.")).toBeTruthy();
    await user.click(screen.getByRole("radio", { name: "Production" }));
    expect(screen.getByText(/^Marked in red\. Write requests ask for confirmation first\./)).toBeTruthy();
  });

  it("asks for a username and password only for that kind of authentication", async () => {
    const { user } = setup();
    expect(screen.queryByLabelText("Username")).toBeNull();
    await user.click(screen.getByRole("radio", { name: "Username and password" }));
    expect(screen.getByLabelText("Username")).toBeTruthy();
    expect(screen.getByLabelText("Password")).toBeTruthy();
  });

  it("says with the password field that plain http sends the password unencrypted", () => {
    setup([staging], "c");
    expect(passwordNote()).toMatch(/unencrypted/);
  });

  it("says nothing of the kind over https", () => {
    setup([prod], "b");
    expect(passwordNote()).toBeNull();
    expect(screen.queryByText(/unencrypted/)).toBeNull();
  });

  it("says nothing of the kind about an address on this computer", async () => {
    const { user } = setup([local], "a");
    await user.click(screen.getByRole("radio", { name: "Username and password" }));
    expect(passwordNote()).toBeNull();
    expect(screen.queryByText(/unencrypted/)).toBeNull();
  });

  it("drops the note about plain http once the address is https", async () => {
    const { user } = setup([staging], "c");
    const url = screen.getByLabelText("URL");
    await user.clear(url);
    await user.type(url, "https://staging:9200");
    expect(passwordNote()).toBeNull();
    expect(screen.queryByText(/unencrypted/)).toBeNull();
  });

  it("shows and hides a typed password, and hides it again after saving", async () => {
    const { user } = setup([prod], "b");
    const password = screen.getByLabelText<HTMLInputElement>("Password");
    await user.type(password, "secret");
    expect(password.type).toBe("password");
    await user.click(screen.getByRole("button", { name: "Show password" }));
    expect(password.type).toBe("text");
    await user.click(screen.getByRole("button", { name: "Hide password" }));
    expect(password.type).toBe("password");
    await user.click(screen.getByRole("button", { name: "Show password" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByLabelText<HTMLInputElement>("Password").type).toBe("password");
  });

  it("labels a row that has unsaved edits", async () => {
    const { user } = setup();
    const row = screen.getByRole("button", { name: /Local ES/ });
    expect(row.textContent).not.toContain("Unsaved");
    await user.type(screen.getByLabelText("Name"), "!");
    expect(row.textContent).toContain("Unsaved");
  });

  it("welcomes a first connection", () => {
    setup([], null);
    expect(screen.getByText("Add a connection to get started.")).toBeTruthy();
    expect(screen.getByText("Nothing is sent to the cluster until you test or save it.")).toBeTruthy();
  });

  it("has no welcome once a connection exists", () => {
    setup();
    expect(screen.queryByText("Add a connection to get started.")).toBeNull();
  });

  it("saves without switching and keeps the window open", async () => {
    const { onClose, user } = setup();
    await user.click(screen.getByRole("button", { name: /Prod EU/ }));
    await user.type(screen.getByLabelText("Name"), "!");
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
    await user.click(button("Save"));
    expect(useConnectionsStore.getState().connections[1].name).toBe("Prod EU!");
    expect(useConnectionsStore.getState().activeConnectionId).toBe("a");
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByText("Unsaved changes")).toBeNull();
    expect(button("Use")).toBeTruthy();
    noButton("Save");
    noButton("Save and use");
  });

  it("switches only on Save and use", async () => {
    const { onClose, user } = setup();
    await user.click(button("+ New connection"));
    await user.type(screen.getByLabelText("Name"), "Staging");
    expect(button("Save")).toBeTruthy();
    await user.click(button("Save and use"));
    const { connections, activeConnectionId } = useConnectionsStore.getState();
    expect(connections.map((c) => c.name)).toEqual(["Local ES", "Prod EU", "Staging"]);
    expect(activeConnectionId).toBe(connections[2].id);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("uses a saved connection as it is", async () => {
    const { onClose, user } = setup();
    await user.click(screen.getByRole("button", { name: /Prod EU/ }));
    await user.click(button("Use"));
    expect(useConnectionsStore.getState().activeConnectionId).toBe("b");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("offers only Save for the connection in use, once something changed", async () => {
    const { user } = setup();
    expect(button("Save").disabled).toBe(true);
    noButton("Save and use");
    noButton("Use");
    await user.type(screen.getByLabelText("Name"), "!");
    expect(button("Save").disabled).toBe(false);
  });

  it("says what is wrong instead of saving", async () => {
    const { user } = setup([], null);
    await user.clear(screen.getByLabelText("URL"));
    await user.click(button("Save"));
    expect(screen.getByText("Enter a name.")).toBeTruthy();
    expect(screen.getByText("Enter a URL that starts with http:// or https://.")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText("Name"));
    expect(screen.getByLabelText("Name").getAttribute("aria-invalid")).toBe("true");
    expect(useConnectionsStore.getState().connections).toEqual([]);
    await user.type(screen.getByLabelText("Name"), "Local");
    expect(screen.queryByText("Enter a name.")).toBeNull();
    expect(screen.getByText("Enter a URL that starts with http:// or https://.")).toBeTruthy();
  });

  it("saves and uses on Enter", async () => {
    const { onClose, user } = setup([], null);
    await user.type(screen.getByLabelText("Name"), "Local{Enter}");
    expect(useConnectionsStore.getState().connections).toHaveLength(1);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("stays put when the keychain refuses during Save and use", async () => {
    keychainSet.mockRejectedValueOnce(new BackendError("keychain", "The keychain is locked"));
    const { onClose, user } = setup();
    await user.click(button("+ New connection"));
    await user.type(screen.getByLabelText("Name"), "Staging");
    await user.click(screen.getByRole("radio", { name: "Username and password" }));
    await user.click(button("Save and use"));
    expect(await screen.findByText("Could not store password in keychain: The keychain is locked")).toBeTruthy();
    expect(useConnectionsStore.getState().connections).toEqual([local, prod]);
    expect(useConnectionsStore.getState().activeConnectionId).toBe("a");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("reports a successful test as status, cluster, version and time", async () => {
    const { user } = setup();
    await user.click(button("Test"));
    expect(await screen.findByText("Connected")).toBeTruthy();
    for (const text of ["Cluster", "orders-eu", "Version", "9.1.0", "Response time", "12 ms"])
      expect(screen.getByText(text)).toBeTruthy();
    expect(esRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "GET",
        path: "/",
        connection: expect.objectContaining({ id: "a", url: "http://localhost:9200", authType: "none" }),
      }),
    );
  });

  it("explains a rejected login", async () => {
    esRequest.mockResolvedValueOnce(answer(401, "Unauthorized", "missing authentication credentials"));
    const { user } = setup();
    await user.click(button("Test"));
    expect(await screen.findByText("HTTP 401 Unauthorized")).toBeTruthy();
    expect(screen.getByText("Check the username and password.")).toBeTruthy();
    expect(screen.getByText("missing authentication credentials")).toBeTruthy();
  });

  it("says so when the server cannot be reached", async () => {
    esRequest.mockRejectedValueOnce(new Error("connection refused"));
    const { user } = setup();
    await user.click(button("Test"));
    expect(await screen.findByText("Could not connect")).toBeTruthy();
    // The class is what keeps a long reason to a few lines (connections.css).
    expect(screen.getByText("connection refused").className).toBe("test-message");
  });

  it("does not call a web page a cluster", async () => {
    esRequest.mockResolvedValueOnce(answer(200, "OK", "<html>"));
    const { user } = setup();
    await user.click(button("Test"));
    expect(await screen.findByText("HTTP 200 OK")).toBeTruthy();
    expect(screen.getByText("The server answered, but not with cluster information. Check the URL.")).toBeTruthy();
    expect(screen.queryByText("Connected")).toBeNull();
  });

  it("scrolls a test result into view", async () => {
    const { user } = setup();
    await user.click(button("Test"));
    const result = await screen.findByText("Connected");
    expect(scrolledTo()?.contains(result)).toBe(true);
  });

  it("scrolls a keychain error into view", async () => {
    keychainSet.mockRejectedValueOnce(new BackendError("keychain", "The keychain is locked"));
    const { user } = setup();
    await user.click(screen.getByText("Prod EU"));
    await user.type(screen.getByLabelText("Password"), "secret");
    await user.click(button("Save"));
    const error = await screen.findByRole("alert");
    expect(scrolledTo()?.contains(error)).toBe(true);
  });

  it("keeps the result through a rename and clears it when the address changes", async () => {
    const { user } = setup();
    await user.click(button("Test"));
    await screen.findByText("Connected");
    await user.type(screen.getByLabelText("Name"), "!");
    expect(screen.getByText("Connected")).toBeTruthy();
    await user.type(screen.getByLabelText("URL"), "0");
    expect(screen.queryByText("Connected")).toBeNull();
  });

  it("ignores an answer that arrives after the form moved on", async () => {
    let finish!: (r: unknown) => void;
    esRequest.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const { user } = setup();
    await user.click(button("Test"));
    expect(screen.getByText("Testing…")).toBeTruthy();
    await user.type(screen.getByLabelText("URL"), "0");
    finish(answer(200, "OK", cluster));
    await new Promise((r) => setTimeout(r));
    expect(screen.queryByText("Connected")).toBeNull();
    expect(screen.queryByText("Testing…")).toBeNull();
    expect(button("Test").disabled).toBe(false);
  });

  it("tests with only a URL, and asks for one when it is missing", async () => {
    const { user } = setup([], null);
    await user.click(button("Test"));
    await screen.findByText("Connected");
    expect(screen.queryByText("Enter a name.")).toBeNull();
    await user.clear(screen.getByLabelText("URL"));
    await user.click(button("Test"));
    expect(screen.getByText("Enter a URL that starts with http:// or https://.")).toBeTruthy();
    expect(screen.queryByText("Enter a name.")).toBeNull();
    expect(document.activeElement).toBe(screen.getByLabelText("URL"));
    expect(esRequest).toHaveBeenCalledOnce();
  });

  it("uses the stored password unless one was typed", async () => {
    const { user } = setup([prod], "b");
    await user.click(button("Test"));
    await screen.findByText("Connected");
    expect(esRequest.mock.calls[0][0].connection.password).toBeUndefined();
    await user.type(screen.getByLabelText("Password"), "secret");
    await user.click(button("Test"));
    await screen.findByText("Connected");
    expect(esRequest.mock.calls[1][0].connection.password).toBe("secret");
  });

  it("asks before dropping edits for another connection", async () => {
    const { user } = setup();
    await edit(user);
    await user.click(screen.getByRole("button", { name: /Prod EU/ }));
    expect(bar().textContent).toContain("Discard unsaved changes to “Local ES!”?");
    expect(document.activeElement).toBe(button("Keep editing"));
    expect(document.querySelector(".conn-list")?.hasAttribute("inert")).toBe(true);
    expect(document.querySelector(".conn-fields")?.hasAttribute("inert")).toBe(true);
    await user.click(button("Keep editing"));
    noBar();
    expect(nameValue()).toBe("Local ES!");
    expect(document.querySelector(".conn-list")?.hasAttribute("inert")).toBe(false);
    await user.click(screen.getByRole("button", { name: /Prod EU/ }));
    await user.click(button("Discard changes"));
    noBar();
    expect(nameValue()).toBe("Prod EU");
  });

  it.each(["+ New connection", "Duplicate", "Close"])("asks before %s drops edits", async (name) => {
    const { onClose, user } = setup();
    await edit(user);
    await user.click(button(name));
    expect(bar()).toBeTruthy();
    expect(nameValue()).toBe("Local ES!");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("asks on Escape and on a click outside; Escape then keeps editing", async () => {
    const { onClose, user } = setup();
    await edit(user);
    await user.keyboard("{Escape}");
    expect(bar()).toBeTruthy();
    await user.keyboard("{Escape}");
    noBar();
    expect(nameValue()).toBe("Local ES!");
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.mouseDown(document.querySelector(".modal-backdrop")!);
    await user.click(button("Discard changes"));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("asks before deleting and says what goes with it", async () => {
    const { user } = setup([local, prod], "b");
    await user.click(button("Delete"));
    const text = bar().textContent;
    expect(text).toContain("Delete “Prod EU”?");
    expect(text).toContain("Its password is removed from the keychain.");
    expect(text).toContain("Bakrac will switch to “Local ES”.");
    await user.click(button("Cancel"));
    noBar();
    expect(useConnectionsStore.getState().connections).toEqual([local, prod]);
    await user.click(button("Delete"));
    await user.click(within(bar()).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(useConnectionsStore.getState().connections).toEqual([local]));
    expect(keychainDelete).toHaveBeenCalledWith("b");
    expect(useConnectionsStore.getState().activeConnectionId).toBe("a");
    expect(nameValue()).toBe("Local ES");
    noBar();
  });

  it("deletes the last connection down to an empty form", async () => {
    const { user } = setup([local], "a");
    await user.click(button("Delete"));
    expect(bar().textContent).toContain("No connection will be in use.");
    expect(bar().textContent).not.toContain("keychain");
    await user.click(within(bar()).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("Add a connection to get started.")).toBeTruthy();
    expect(nameValue()).toBe("");
    expect(useConnectionsStore.getState().connections).toEqual([]);
  });

  it("does not mention a switch for a connection that is not in use", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: /Prod EU/ }));
    await user.click(button("Delete"));
    expect(bar().textContent).not.toContain("switch");
    expect(bar().textContent).not.toContain("No connection will be in use.");
  });

  it("drops an untouched new connection at once and asks for a touched one", async () => {
    const { user } = setup();
    await user.click(button("+ New connection"));
    expect(document.activeElement).toBe(screen.getByLabelText("Name"));
    await user.click(button("Discard"));
    noBar();
    expect(nameValue()).toBe("Local ES");
    await user.click(button("+ New connection"));
    await user.type(screen.getByLabelText("Name"), "x");
    await user.click(button("Discard"));
    expect(bar().textContent).toContain("Discard unsaved changes to “x”?");
  });

  it("duplicates a saved connection without its password", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: /Prod EU/ }));
    await user.click(button("Duplicate"));
    const name = screen.getByLabelText<HTMLInputElement>("Name");
    expect(name.value).toBe("Prod EU copy");
    expect(document.activeElement).toBe(name);
    expect([name.selectionStart, name.selectionEnd]).toEqual([0, "Prod EU copy".length]);
    expect(screen.getByLabelText<HTMLInputElement>("URL").value).toBe("https://prod:9200");
    expect(screen.getByRole<HTMLInputElement>("radio", { name: "Production" }).checked).toBe(true);
    expect(screen.getByLabelText<HTMLInputElement>("Username").value).toBe("elastic");
    expect(screen.getByLabelText<HTMLInputElement>("Password").value).toBe("");
    expect(screen.getByText("Passwords are not copied. Enter it again.")).toBeTruthy();
    expect(button("Save and use")).toBeTruthy();
    noButton("Duplicate");
    expect(useConnectionsStore.getState().connections).toEqual([local, prod]);
  });

  it("saves once however often it is asked to while the keychain is answering", async () => {
    const release = holdNext(keychainSet);
    const { onClose, user } = setup();
    await user.click(screen.getByRole("button", { name: /Prod EU/ }));
    await user.type(screen.getByLabelText("Password"), "secret");
    const form = screen.getByLabelText("Name").closest("form")!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    await user.click(button("Save"));
    release();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(keychainSet).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("holds the form still while a save is under way", async () => {
    const release = holdNext(keychainSet);
    const { onClose, user } = setup([prod], "b");
    await user.type(screen.getByLabelText("Password"), "secret");
    await user.click(button("Save"));
    await user.type(screen.getByLabelText("Name"), " renamed");
    expect(nameValue()).toBe("Prod EU");
    await user.keyboard("{Escape}");
    await user.click(button("Delete"));
    await user.click(button("Test"));
    release();
    await waitFor(() => expect(useNoticeStore.getState().message).toBe("Connection saved"));
    expect(nameValue()).toBe("Prod EU");
    expect(screen.queryByText("Unsaved")).toBeNull();
    noBar();
    expect(onClose).not.toHaveBeenCalled();
    expect(esRequest).not.toHaveBeenCalled();
    expect(useConnectionsStore.getState().connections).toEqual([prod]);
  });

  it("finishes a delete that has started", async () => {
    const release = holdNext(keychainDelete);
    const { onClose, user } = setup([local, prod], "b");
    await user.click(button("Delete"));
    await user.click(within(bar()).getByRole("button", { name: "Delete" }));
    await user.click(button("Cancel"));
    await user.keyboard("{Escape}");
    fireEvent.mouseDown(document.querySelector(".modal-backdrop")!);
    await user.click(within(bar()).getByRole("button", { name: "Delete" }));
    expect(bar()).toBeTruthy();
    expect(keychainDelete).toHaveBeenCalledTimes(1);
    release();
    await waitFor(() => expect(useConnectionsStore.getState().connections).toEqual([local]));
    noBar();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("clears the result when the login changes", async () => {
    const { user } = setup([prod], "b");
    const tested = async () => {
      await user.click(button("Test"));
      expect(await screen.findByText("Connected")).toBeTruthy();
    };
    await tested();
    await user.type(screen.getByLabelText("Username"), "2");
    expect(screen.queryByText("Connected")).toBeNull();
    await tested();
    await user.type(screen.getByLabelText("Password"), "x");
    expect(screen.queryByText("Connected")).toBeNull();
    await tested();
    await user.click(screen.getByRole("radio", { name: "None" }));
    expect(screen.queryByText("Connected")).toBeNull();
  });

  it("clears the result when another connection is opened", async () => {
    const { user } = setup();
    await user.click(button("Test"));
    expect(await screen.findByText("Connected")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /Prod EU/ }));
    expect(nameValue()).toBe("Prod EU");
    expect(screen.queryByText("Connected")).toBeNull();
  });

  it("starts another connection without the last one's validation messages", async () => {
    const { user } = setup();
    await user.click(button("+ New connection"));
    await user.click(button("Save"));
    expect(screen.getByText("Enter a name.")).toBeTruthy();
    await user.click(button("+ New connection"));
    expect(screen.queryByText("Enter a name.")).toBeNull();
  });

  it("drops the keychain error on the next attempt and on opening another connection", async () => {
    keychainSet.mockRejectedValueOnce(new BackendError("keychain", "The keychain is locked"));
    keychainSet.mockRejectedValueOnce(new BackendError("keychain", "The keychain is locked"));
    const { user } = setup([local, prod], "b");
    await user.type(screen.getByLabelText("Password"), "secret");
    await user.click(button("Save"));
    expect(await screen.findByRole("alert")).toBeTruthy();
    await user.clear(screen.getByLabelText("Name"));
    await user.click(button("Save"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("Enter a name.")).toBeTruthy();
    await user.type(screen.getByLabelText("Name"), "Prod EU");
    await user.click(button("Save"));
    expect(await screen.findByRole("alert")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /Local ES/ }));
    await user.click(button("Discard changes"));
    expect(nameValue()).toBe("Local ES");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("returns focus to where it was when a question is turned down", async () => {
    const { user } = setup();
    await edit(user);
    const name = screen.getByLabelText("Name");
    expect(document.activeElement).toBe(name);
    await user.keyboard("{Escape}");
    expect(document.activeElement).toBe(button("Keep editing"));
    await user.click(button("Keep editing"));
    expect(document.activeElement).toBe(name);
  });

  it("puts focus in the name after a delete", async () => {
    const { user } = setup([local, prod], "b");
    await user.click(button("Delete"));
    await user.click(within(bar()).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(nameValue()).toBe("Local ES"));
    expect(document.activeElement).toBe(screen.getByLabelText("Name"));
  });

  it("shows only the question while one is asked", async () => {
    const { onClose, user } = setup();
    await user.click(button("Delete"));
    noButton("Test");
    noButton("Use");
    expect(document.querySelector(".modal-header")?.hasAttribute("inert")).toBe(true);
    fireEvent.mouseDown(document.querySelector(".modal-backdrop")!);
    expect(bar()).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    await user.click(button("Cancel"));
    expect(button("Test")).toBeTruthy();
    expect(document.querySelector(".modal-header")?.hasAttribute("inert")).toBe(false);
  });

  it("does nothing when the open connection's own row is clicked", async () => {
    const { user } = setup();
    await edit(user);
    await user.click(screen.getByRole("button", { name: /Local ES/ }));
    noBar();
    expect(nameValue()).toBe("Local ES!");
  });

  it("forgets that a form was a copy once another connection is opened", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: /Prod EU/ }));
    await user.click(button("Duplicate"));
    expect(screen.getByText("Passwords are not copied. Enter it again.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /^Prod EU/ }));
    await user.click(button("Discard changes"));
    expect(nameValue()).toBe("Prod EU");
    expect(screen.queryByText("Passwords are not copied. Enter it again.")).toBeNull();
    expect(screen.getByText("The password is stored in the system keychain, never in config files.")).toBeTruthy();
  });

  it("keeps a test result through a save", async () => {
    const { user } = setup();
    await edit(user);
    await user.click(button("Test"));
    expect(await screen.findByText("Connected")).toBeTruthy();
    await user.click(button("Save"));
    expect(useConnectionsStore.getState().connections[0].name).toBe("Local ES!");
    expect(screen.getByText("Connected")).toBeTruthy();
  });

  it("lets a test that is under way finish after a save", async () => {
    let finish!: (r: unknown) => void;
    esRequest.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const { user } = setup();
    await edit(user);
    await user.click(button("Test"));
    await user.click(button("Save"));
    expect(useConnectionsStore.getState().connections[0].name).toBe("Local ES!");
    expect(screen.getByText("Testing…")).toBeTruthy();
    finish(answer(200, "OK", cluster));
    expect(await screen.findByText("Connected")).toBeTruthy();
  });

  it("shows the values as they were saved", async () => {
    const { user } = setup([], null);
    await user.type(screen.getByLabelText("Name"), " Staging ");
    const url = screen.getByLabelText<HTMLInputElement>("URL");
    await user.clear(url);
    await user.type(url, " http://staging:9200// ");
    await user.click(button("Save"));
    expect(useConnectionsStore.getState().connections).toHaveLength(1);
    expect(nameValue()).toBe("Staging");
    expect(url.value).toBe("http://staging:9200");
  });

  it("ignores the rest of a double-click that lands on the action row", async () => {
    const { onClose, user } = setup();
    await edit(user);
    await user.click(screen.getByRole("button", { name: /Prod EU/ }));
    await user.click(within(bar()).getByRole("button", { name: "Discard changes" }));
    expect(nameValue()).toBe("Prod EU");
    // The answer put the action row back under the pointer; this is the double-click's second click.
    fireEvent.click(button("Use"), { detail: 2 });
    fireEvent.click(button("Test"), { detail: 2 });
    expect(useConnectionsStore.getState().activeConnectionId).toBe("a");
    expect(onClose).not.toHaveBeenCalled();
    expect(esRequest).not.toHaveBeenCalled();
    fireEvent.click(button("Use"), { detail: 1 });
    expect(useConnectionsStore.getState().activeConnectionId).toBe("b");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("is modal and keeps Tab inside the window", async () => {
    const { user } = setup();
    expect(screen.getByRole("dialog", { name: "Connections" }).getAttribute("aria-modal")).toBe("true");
    button("Close").focus();
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(button("Test"));
    await user.tab();
    expect(document.activeElement).toBe(button("Close"));
  });

  it("keeps Tab on the question while one is asked", async () => {
    const { user } = setup();
    await user.click(button("Delete"));
    const cancel = button("Cancel");
    const confirm = within(bar()).getByRole("button", { name: "Delete" });
    expect(document.activeElement).toBe(cancel);
    await user.tab();
    expect(document.activeElement).toBe(confirm);
    await user.tab();
    expect(document.activeElement).toBe(cancel);
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(confirm);
  });

  it("keeps focus on the question when a click outside raises it", async () => {
    const { user } = setup();
    await edit(user);
    await user.click(document.querySelector(".modal-backdrop")!);
    expect(document.activeElement).toBe(button("Keep editing"));
    await user.click(button("Keep editing"));
    expect(document.activeElement).toBe(screen.getByLabelText("Name"));
  });

  it("puts focus in the name after an untouched new connection is discarded", async () => {
    const { user } = setup();
    await user.click(button("+ New connection"));
    await user.click(button("Discard"));
    expect(nameValue()).toBe("Local ES");
    expect(document.activeElement).toBe(screen.getByLabelText("Name"));
  });

  it("puts focus in the name after a touched new connection is discarded", async () => {
    const { user } = setup();
    await user.click(button("+ New connection"));
    await user.type(screen.getByLabelText("Name"), "x");
    await user.click(button("Discard"));
    await user.click(button("Discard changes"));
    expect(nameValue()).toBe("Local ES");
    expect(document.activeElement).toBe(screen.getByLabelText("Name"));
  });
});
