# Architecture

Bakrac is a Tauri 2 shell around a React 19 and TypeScript frontend. The
frontend lives in `src/`; the Rust side, which sends the HTTP requests and
holds the passwords, lives in `src-tauri/`. `@/` is an alias for `src/`.

## Layers

`src/` has five layers, listed here from the bottom up. A layer imports only
from itself and the layers listed before it, never from the ones after it.

| Layer           | Contents                                                                                                                             |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `src/core/`     | Pure logic: request parser, endpoint rules, placeholders, JSON helpers, CodeMirror language and theme                                |
| `src/platform/` | The edge to the outside: `backend.ts` (Tauri commands, errors), `storage.ts`, `persist.ts`, `updater.ts`, `devProxy.ts`, `bindings/` |
| `src/shared/`   | UI used by several features: `SplitPane`, `Toast`, `SelectableList`, `RequestPreview`, `useEscape`, `useFocusTrap`, `notices.ts`     |
| `src/features/` | One folder per feature (next section)                                                                                                |
| `src/app/`      | The shell: `App.tsx`, `TopBar.tsx`, `ConsolePane.tsx`, `boot.ts`, `overlays.ts`                                                      |

So `core` imports no other layer, `platform` may import `core`, `shared` may
import `core` and `platform`, a feature may import those three, and `app` may
import everything. `core` has no React, no Tauri and no stores, but it does
depend on CodeMirror (`language.ts`, `editorTheme.ts`).

`src/main.tsx` and `src/test/` sit outside the layers and may import
anything. Styles are split the same way: `src/styles/` holds the tokens and
the base rules, `app/` and `shared/` have one CSS file each, and a feature
that has styles keeps them in a CSS file beside its code. `src/main.tsx`
imports them all.

## Features

Each folder in `src/features/` is one feature: `connections`, `editor`,
`history`, `response`, `run`, `saved`, `settings`, `tabs`, `updates`, `variables`.
Its public surface is its `index.ts`. Other code imports a feature only through that
file, and a feature imports its own files with relative paths.

A feature may import another feature only in these directions:

| Feature       | May import                                                  |
| ------------- | ----------------------------------------------------------- |
| `connections` | none                                                        |
| `history`     | `connections`                                               |
| `variables`   | `connections`                                               |
| `editor`      | `connections`                                               |
| `run`         | `editor`, `connections`, `variables`, `settings`, `history` |
| `response`    | `run`, `tabs`                                               |
| `saved`       | none                                                        |
| `settings`    | none                                                        |
| `tabs`        | `run`                                                       |
| `updates`     | none                                                        |

Everything else is forbidden, which also rules out import cycles between
features. `eslint-plugin-boundaries` enforces the layer and feature rules
through `pnpm lint`; the two tables at the top of `eslint.config.js`
(`LAYERS` and `FEATURE_IMPORTS`) are the source of truth.

## Where state lives

State lives in Zustand stores. The features `connections`, `history`, `run`,
`saved`, `settings`, `tabs`, `updates` and `variables` each have one, in
`src/features/<name>/store.ts`; `editor` and `response` have none.
`src/app/overlays.ts` holds which dialog or drawer is open, and
`src/shared/notices.ts` holds the toast message.

| Store                                 | State                                                                                                          | Persisted keys                                 |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `connections` (`useConnectionsStore`) | connection list, active id, connection status, index names                                                     | `connections`, `activeConnectionId`            |
| `variables` (`useVariablesStore`)     | variable list                                                                                                  | `variables`                                    |
| `saved` (`useSavedStore`)             | saved requests                                                                                                 | `savedQueries`                                 |
| `history` (`useHistoryStore`)         | history entries, capped at 500                                                                                 | `history`                                      |
| `settings` (`useSettingsStore`)       | theme, request timeout, whether to look for updates at start                                                   | `theme`, `requestTimeoutMs`, `checkForUpdates` |
| `updates` (`useUpdatesStore`)         | what the last check found and how far an install is                                                            | none                                           |
| `tabs` (`useTabsStore`)               | console tabs, the active tab, each tab's last response, and a tab waiting to be closed                         | `editorTabs`, `activeTabId`                    |
| `run` (`useRunStore`)                 | output blocks, running flag, the tab that started the run, batch awaiting confirmation, server error locations | none                                           |
| `overlays` (`useOverlayStore`)        | which dialog or drawer is open, the drawer tab, the save draft                                                 | none                                           |
| notices (`useNoticeStore`, `shared/`) | the current toast message                                                                                      | none                                           |

Tab text lives in the tabs store. On startup, `hydrateTabs` restores the tabs
and active id, falling back to the legacy `editorContent` for the first tab.
Only subsequent edits and tab changes schedule writes in `src/app/editorSaver.ts`.
The saver serializes writes after a short delay. When the window is hidden
or closed, `src/app/useFlushOnExit.ts` flushes pending changes, including any
write already in progress.

The editor keeps the cursor, undo history and diagnostics of inactive tabs
in memory. Closing a tab with text or a running request requires confirmation.
Closing it drops its editor session and response, requests cancellation of any
running work and prevents late results from recreating the tab's state.

Both native Close menu items send `bakrac://close-requested` to the shell.
With multiple tabs, Close targets the active tab. With one tab, it closes
the window. The shell checks `isModalOpen()` when it receives a tab command
or Escape. Dialogs and the requests drawer take precedence over tab shortcuts
and stopping a request.

`ResponsePane` preserves each tab's view, scroll position and selected hit.
`renderBlocks` extracts hits when parsing the response for display. Only the
visible table builds rows, with up to 100 hits per page, 50 source fields
plus metadata, and 256 characters per cell. The detail pane shows the full
selected hit. Download uses the original response text, preserving whitespace
and large integers. Batch downloads include a heading per request.

Persistence goes through `persisted(store, defaults, sanitize?)` in
`src/platform/persist.ts`. Persisted fields are named exactly like their
storage keys. `hydrate()` reads each key with `readKey`, runs the optional
sanitizer, which returns `undefined` for damaged data, and falls back to the
default. Afterwards a key is written with `saveKey` whenever its value
changes. `src/platform/storage.ts` reads and writes values by key and knows
no feature types: it uses the Tauri store plugin (`state.json`) in the app
and `localStorage` (prefix `bakrac:`) in a browser. `src/app/boot.ts`
hydrates every persisted store before the first render.

## The life of a request

1. In `src/app/ConsolePane.tsx` the editor (`src/features/editor/`) reports
   the requests to run, from `Cmd+Enter` or the Run button, and the pane calls
   `useRunStore.getState().start(...)` with the active tab.
2. `start` in `src/features/run/store.ts` takes the active connection,
   resolves variables and builds the requests with `prepareRequests`
   (`run.ts`). On a production connection, write requests wait in `pending`
   until the user confirms in `ConfirmRunDialog.tsx`.
3. `execute`, in the same store, sends the requests one after another through
   `sendPrepared` in `src/features/run/execute.ts`, which calls `esRequest`
   in `src/platform/backend.ts`.
4. In the app, `esRequest` invokes the Tauri command `es_request`
   (`src-tauri/src/commands.rs`). In a browser during development it posts
   to `/__es`, handled by the Vite proxy in `scripts/es-dev-proxy.ts`; the
   request header is defined in `src/platform/devProxy.ts`.
5. `commands.rs` calls `send_request` in `src-tauri/src/http.rs`, which
   builds the URL, adds the credentials, applies the timeout and sends the
   request to Elasticsearch.
6. Failures return as `AppError` (`src-tauri/src/error.rs`), serialized as an
   `ErrorPayload` with a kind and a message. `backend.ts` turns it into a
   `BackendError`.
7. `execute.ts` puts the response or the error into an `OutputBlock`. The run
   store releases its blocks and diagnostics when the run ends. The tabs store
   keeps the last blocks for each open tab in memory, `history` records what
   was sent, and `src/features/response/` renders the active tab's blocks.

Stopping goes the other way: `stop` aborts the signal, `backend.ts` invokes
`es_cancel`, and `execute.ts` cancels the cluster tasks of the request.

## Updates

The app updates itself with Tauri's updater plugin. `plugins.updater` in
`src-tauri/tauri.conf.json` holds the address of the feed, which is
`latest.json` in the latest GitHub release, and the public key that every
download is verified with. The plugin does its HTTP in Rust, so the content
security policy of the web view does not name GitHub.

`src/platform/updater.ts` is the only file that touches the plugin:
`findUpdate` asks the feed, and the update it returns installs itself.
Outside the installed app, in a browser or under `tauri dev`, it finds
nothing. `src/features/updates/` has the store with the state of a check or
an install, and `UpdateNotice.tsx`, the notice in the corner of the window.
`src/app/boot.ts` runs one quiet check once the stored state has loaded,
unless the setting `checkForUpdates` is off. The Settings menu in
`TopBar.tsx` runs a check that also reports "up to date" and failures.

Nothing is installed without a click on the notice. `install` in the store
then downloads and installs the update, saves the editor text (the shell
hands `editorSaver.flush` to the notice) and invokes `restart_now` in
`src-tauri/src/commands.rs`, which restarts through Tauri's exit events so
that the store plugin writes `state.json` first. The link to the release
notes invokes `open_release_notes`, which builds the address in Rust.

`scripts/release.sh` builds what the feed serves: the archive of the app,
signed by Tauri with the private updater key, and `latest.json`, written by
`scripts/update-feed.mjs`.

## Generated bindings

The types shared by Rust and TypeScript (`EsRequest`, `EsResponse`,
`ConnectionInfo`, `AuthType`, `ErrorKind`, `ErrorPayload`) are defined in
Rust with the `ts-rs` derive. `pnpm bindings` runs the export test and writes
them to `src/platform/bindings/`. The files are committed and never edited by
hand. Change the Rust type, run `pnpm bindings` and commit the result; CI
fails when they are stale (step "Generated bindings are up to date" in
`.github/workflows/ci.yml`).

## Tests

Tests sit beside the code they test, as `*.test.ts` and `*.test.tsx`
(Vitest), and Rust tests sit in the modules of `src-tauri/src/`. Shared
helpers for the frontend are in `src/test/`: `setup.ts` (loaded for every
test) and `withEditor.tsx`. `src/features/editor/testing.ts` has helpers for
editor tests; lint rejects an import of either from a file that is not a
test. Run them with `pnpm test` and `cargo test --locked`.
