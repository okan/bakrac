import { useEffect, useId, useRef, useState, type MouseEvent } from "react";
import { useEscape } from "@/shared/useEscape";
import { useFocusTrap } from "@/shared/useFocusTrap";
import type { AuthType } from "@/platform/bindings/AuthType";
import type { Connection, Environment } from "./types";
import { esRequest, keychainDelete, keychainSet } from "@/platform/backend";
import {
  duplicateForm,
  emptyForm,
  initialForm,
  isChanged,
  readTestResponse,
  sendsPasswordInClear,
  testFailure,
  toConnection,
  toForm,
  validate,
  type Form,
  type TestOutcome,
} from "./connectionForm";
import { ConfirmBar } from "./ConfirmBar";
import { ConnectionList } from "./ConnectionList";
import { Segments, type SegmentOption } from "./Segments";
import { TestResult } from "./TestResult";
import { useConnectionsStore } from "./store";
import { notify } from "@/shared/notices";

interface Props {
  onClose: () => void;
}

/** A question the user has to answer before anything else in the window responds. */
type Pending = { kind: "discard"; proceed: () => void } | { kind: "delete" } | null;

const ENVIRONMENTS: SegmentOption<Environment>[] = [
  { value: "local", label: "Local" },
  { value: "test", label: "Test", tone: "test" },
  { value: "production", label: "Production", tone: "production" },
];

const ENVIRONMENT_NOTES: Record<Environment, string> = {
  local: "No extra marking or checks.",
  test: "Marked in yellow across the app.",
  production:
    "Marked in red. Write requests ask for confirmation first. Deletes and by-query updates require typing the cluster name.",
};

const AUTH_TYPES: SegmentOption<AuthType>[] = [
  { value: "none", label: "None" },
  { value: "basic", label: "Username and password" },
];

/** What a test result depends on: once one of these changes, the result describes something else. */
const TESTED_FIELDS: ReadonlySet<keyof Form> = new Set(["url", "authType", "username", "password"]);

export function ConnectionsDialog(p: Props) {
  const connections = useConnectionsStore((s) => s.connections);
  const activeId = useConnectionsStore((s) => s.activeConnectionId);
  const statusKind = useConnectionsStore((s) => s.status.kind);
  const [form, setForm] = useState<Form>(() => initialForm(connections, activeId));
  const [reveal, setReveal] = useState(false);
  /** Which validation messages a failed attempt has asked for. */
  const [shown, setShown] = useState<"none" | "url" | "all">("none");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [test, setTest] = useState<{ busy: boolean; outcome: TestOutcome | null }>({ busy: false, outcome: null });
  /** Bumped whenever the result is cleared; an answer from an older run is dropped. */
  const testRun = useRef(0);
  const [pending, setPending] = useState<Pending>(null);
  const dialogRef = useFocusTrap<HTMLDivElement>();
  /**
   * A keychain call is under way; until it answers, nothing else may change the form or the list.
   * A ref and no state: the wait is normally a few milliseconds, too short to redraw the buttons for.
   */
  const busyRef = useRef(false);
  /** The form came from Duplicate, so its password field starts empty on purpose. */
  const [isCopy, setIsCopy] = useState(false);
  const [nameFocus, setNameFocus] = useState({ request: 0, select: false });
  /** Where focus was when a question appeared; it returns there when the question goes away. */
  const focusBeforeAsking = useRef<HTMLElement | null>(null);
  const ids = {
    name: useId(),
    url: useId(),
    username: useId(),
    password: useId(),
    nameError: useId(),
    urlError: useId(),
    inClear: useId(),
  };
  const nameRef = useRef<HTMLInputElement>(null);
  const urlRef = useRef<HTMLInputElement>(null);
  const messagesRef = useRef<HTMLDivElement>(null);
  const asking = pending !== null;
  useEffect(() => {
    if (asking) return;
    const previous = focusBeforeAsking.current;
    focusBeforeAsking.current = null;
    if (previous?.isConnected) previous.focus();
  }, [asking]);
  // Declared after the effect above so that an explicit request for the name field wins.
  useEffect(() => {
    nameRef.current?.focus();
    if (nameFocus.select) nameRef.current?.select();
  }, [nameFocus]);
  // Messages come after the last field, which can be below the fold of the scrolling form.
  useEffect(() => {
    if (saveError || test.busy || test.outcome) messagesRef.current?.scrollIntoView({ block: "nearest" });
  }, [saveError, test]);

  const saved = connections.find((c) => c.id === form.id);
  const changed = isChanged(form, saved);
  const statusDot =
    statusKind === "ok" ? "ok" : statusKind === "error" ? "err" : statusKind === "connecting" ? "busy" : "";

  const inUse = form.id === activeId;
  const primary = inUse ? "save" : form.isNew || changed ? "save-and-use" : "use";
  const errors = validate(form);
  const nameError = shown === "all" ? errors.name : undefined;
  const urlError = shown !== "none" ? errors.url : undefined;
  const inClear = sendsPasswordInClear(form);

  const clearTest = () => {
    testRun.current += 1;
    setTest({ busy: false, outcome: null });
  };

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    if (busyRef.current) return;
    if (TESTED_FIELDS.has(k)) clearTest();
    setForm((f) => ({ ...f, [k]: v }));
  };

  /** Puts `next` in the form at rest: no password shown, no messages left from an earlier attempt. */
  const showForm = (next: Form) => {
    setForm(next);
    setReveal(false);
    setShown("none");
    setSaveError(null);
    setIsCopy(false);
  };

  /** Shows another connection in the form, dropping what belonged to the previous one. */
  const openForm = (next: Form) => {
    showForm(next);
    clearTest();
  };

  const focusName = (select = false) => setNameFocus((f) => ({ request: f.request + 1, select }));

  const ask = (question: NonNullable<Pending>) => {
    // A save only waits on the keychain with unsaved changes in the form, so every way out of it asks first.
    if (busyRef.current) return;
    focusBeforeAsking.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setPending(question);
  };

  /** Runs `proceed` once the form's unsaved changes are out of the way. */
  const leave = (proceed: () => void) => {
    if (changed) ask({ kind: "discard", proceed });
    else proceed();
  };

  /** Runs a keychain call with the window held still around it. */
  const whileBusy = async <T,>(work: () => Promise<T>): Promise<T> => {
    busyRef.current = true;
    try {
      return await work();
    } finally {
      busyRef.current = false;
    }
  };

  const dismissQuestion = () => {
    if (!busyRef.current) setPending(null);
  };

  useEscape(() => (asking ? dismissQuestion() : leave(p.onClose)));

  const runTest = async () => {
    if (busyRef.current) return;
    if (errors.url) {
      if (shown === "none") setShown("url");
      urlRef.current?.focus();
      return;
    }
    const run = ++testRun.current;
    setTest({ busy: true, outcome: null });
    let outcome: TestOutcome;
    try {
      outcome = readTestResponse(
        await esRequest({
          connection: {
            id: form.id,
            url: form.url.trim(),
            authType: form.authType,
            username: form.username,
            // Left blank on a saved connection, the backend uses the keychain value.
            password: form.authType === "basic" && (form.password || form.isNew) ? form.password : undefined,
          },
          method: "GET",
          path: "/",
        }),
      );
    } catch (e) {
      outcome = testFailure(e);
    }
    if (testRun.current === run) setTest({ busy: false, outcome });
  };

  const save = async (): Promise<boolean> => {
    if (busyRef.current) return false;
    setSaveError(null);
    if (errors.name || errors.url) {
      setShown("all");
      (errors.name ? nameRef : urlRef).current?.focus();
      return false;
    }
    const conn = toConnection(form);
    try {
      await whileBusy(async () => {
        if (form.authType === "basic") {
          if (form.password || form.isNew) await keychainSet(conn.id, form.password);
        } else {
          await keychainDelete(conn.id);
        }
      });
    } catch (e) {
      setSaveError(`Could not store password in keychain: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
    useConnectionsStore.getState().save(conn);
    notify("Connection saved");
    // The address and login are the ones a test has checked, so its result stays.
    showForm(toForm(conn));
    return true;
  };

  const switchToForm = () => {
    useConnectionsStore.getState().select(form.id);
    p.onClose();
  };

  const submit = async () => {
    if (busyRef.current) return;
    if (primary === "use") switchToForm();
    else if ((await save()) && primary === "save-and-use") switchToForm();
  };

  const startNew = () =>
    leave(() => {
      openForm(emptyForm());
      focusName();
    });

  const duplicate = (source: Connection) =>
    leave(() => {
      openForm(duplicateForm(source));
      setIsCopy(true);
      focusName(true);
    });

  const confirmDelete = async () => {
    if (busyRef.current) return;
    await whileBusy(() => keychainDelete(form.id).catch(() => undefined));
    useConnectionsStore.getState().remove(form.id);
    const after = useConnectionsStore.getState();
    setPending(null);
    openForm(initialForm(after.connections, after.activeConnectionId));
    focusName();
  };

  /**
   * The action row changes under the pointer: answering a question or saving puts another button where the
   * pressed one was. The later clicks of a double-click must not press that one.
   */
  const ignoreRepeatedClick = (e: MouseEvent) => {
    if (e.detail > 1) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const deleteDetail = (target: Connection) => {
    const sentences: string[] = [];
    if (target.authType === "basic") sentences.push("Its password is removed from the keychain.");
    if (target.id === activeId) {
      const next = connections.find((c) => c.id !== target.id);
      sentences.push(next ? `Bakrac will switch to “${next.name}”.` : "No connection will be in use.");
    }
    return sentences.join(" ") || undefined;
  };

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(e) => e.target === e.currentTarget && !asking && leave(p.onClose)}
    >
      <div ref={dialogRef} className="modal" role="dialog" aria-modal="true" aria-label="Connections" tabIndex={-1}>
        <div className="modal-header" inert={asking}>
          Connections
          <div className="spacer" />
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => leave(p.onClose)}>
            Close
          </button>
        </div>
        <div className="modal-body">
          <ConnectionList
            connections={connections}
            activeId={activeId}
            status={statusDot}
            form={form}
            changed={changed}
            inert={asking}
            onPick={(c) => c.id !== form.id && leave(() => openForm(toForm(c)))}
            onNew={startNew}
          />
          <form
            className="conn-form"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <div className="conn-fields" inert={asking}>
              {connections.length === 0 && (
                <div className="conn-welcome">
                  <strong>Add a connection to get started.</strong>
                  <span className="hint">Nothing is sent to the cluster until you test or save it.</span>
                </div>
              )}
              <div className="field">
                <label htmlFor={ids.name}>Name</label>
                <input
                  id={ids.name}
                  ref={nameRef}
                  className="input"
                  value={form.name}
                  onChange={(e) => set("name", e.target.value)}
                  placeholder="Local dev"
                  aria-invalid={nameError ? true : undefined}
                  aria-describedby={nameError ? ids.nameError : undefined}
                />
                {nameError && (
                  <div id={ids.nameError} className="field-error">
                    {nameError}
                  </div>
                )}
              </div>
              <div className="field">
                <label htmlFor={ids.url}>URL</label>
                <input
                  id={ids.url}
                  ref={urlRef}
                  className="input"
                  value={form.url}
                  onChange={(e) => set("url", e.target.value)}
                  placeholder="http://localhost:9200"
                  spellCheck={false}
                  aria-invalid={urlError ? true : undefined}
                  aria-describedby={urlError ? ids.urlError : undefined}
                />
                {urlError && (
                  <div id={ids.urlError} className="field-error">
                    {urlError}
                  </div>
                )}
              </div>
              <div className="field-group">
                <Segments
                  label="Environment"
                  value={form.environment}
                  options={ENVIRONMENTS}
                  onChange={(v) => set("environment", v)}
                />
                <div className="hint">{ENVIRONMENT_NOTES[form.environment]}</div>
              </div>
              <Segments
                label="Authentication"
                value={form.authType}
                options={AUTH_TYPES}
                onChange={(v) => set("authType", v)}
              />
              {form.authType === "basic" && (
                <div className="field-group">
                  <div className="field-row">
                    <div className="field">
                      <label htmlFor={ids.username}>Username</label>
                      <input
                        id={ids.username}
                        className="input"
                        value={form.username}
                        onChange={(e) => set("username", e.target.value)}
                        placeholder="elastic"
                        spellCheck={false}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor={ids.password}>Password</label>
                      <div className="password-field">
                        <input
                          id={ids.password}
                          className="input"
                          type={reveal ? "text" : "password"}
                          value={form.password}
                          onChange={(e) => set("password", e.target.value)}
                          placeholder={form.isNew ? "" : "Leave blank to keep current"}
                          spellCheck={false}
                          aria-describedby={inClear ? ids.inClear : undefined}
                        />
                        <button
                          type="button"
                          className="password-toggle"
                          aria-label={reveal ? "Hide password" : "Show password"}
                          onClick={() => setReveal((r) => !r)}
                        >
                          {reveal ? "Hide" : "Show"}
                        </button>
                      </div>
                    </div>
                  </div>
                  <div className="hint">
                    {isCopy
                      ? "Passwords are not copied. Enter it again."
                      : "The password is stored in the system keychain, never in config files."}
                  </div>
                  {inClear && (
                    <div id={ids.inClear} className="field-warning">
                      Over http:// the username and password are sent unencrypted. Use https:// if the cluster offers
                      it.
                    </div>
                  )}
                </div>
              )}
              <div className="conn-messages" ref={messagesRef}>
                {saveError && (
                  <div className="save-error" role="alert">
                    {saveError}
                  </div>
                )}
                <TestResult busy={test.busy} outcome={test.outcome} />
              </div>
            </div>
            {pending?.kind === "discard" && (
              <ConfirmBar
                message={`Discard unsaved changes to “${form.name.trim() || "New connection"}”?`}
                cancelLabel="Keep editing"
                confirmLabel="Discard changes"
                onCancel={dismissQuestion}
                onConfirm={() => {
                  setPending(null);
                  pending.proceed();
                }}
              />
            )}
            {pending?.kind === "delete" && saved && (
              <ConfirmBar
                message={`Delete “${saved.name}”?`}
                detail={deleteDetail(saved)}
                cancelLabel="Cancel"
                confirmLabel="Delete"
                onCancel={dismissQuestion}
                onConfirm={() => void confirmDelete()}
              />
            )}
            {/* Hidden rather than unmounted while a question shows, so focus can return to its buttons. */}
            <div className="form-actions" hidden={asking} onClickCapture={ignoreRepeatedClick}>
              {saved ? (
                <>
                  <button type="button" className="btn btn-danger" onClick={() => ask({ kind: "delete" })}>
                    Delete
                  </button>
                  <button type="button" className="btn" onClick={() => duplicate(saved)}>
                    Duplicate
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() =>
                    leave(() => {
                      openForm(initialForm(connections, activeId));
                      // This button goes away with the new connection, and focus with it.
                      focusName();
                    })
                  }
                >
                  Discard
                </button>
              )}
              <div className="spacer" />
              {changed && <span className="unsaved-note">Unsaved changes</span>}
              <button type="button" className="btn" onClick={() => void runTest()} disabled={test.busy}>
                Test
              </button>
              {primary === "save-and-use" && (
                <button type="button" className="btn" onClick={() => void save()}>
                  Save
                </button>
              )}
              <button type="submit" className="btn btn-primary" disabled={primary === "save" && !changed}>
                {primary === "save" ? "Save" : primary === "use" ? "Use" : "Save and use"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
