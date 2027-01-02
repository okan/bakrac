<p align="center">
  <img src="src/assets/bakrac-mark.svg" width="88" height="88" alt="Bakrac logo">
</p>

<h1 align="center">Bakrac</h1>

<p align="center">
  A desktop console for Elasticsearch.
</p>

<p align="center">
  <a href="https://github.com/okan/bakrac/actions/workflows/ci.yml"><img src="https://github.com/okan/bakrac/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="https://github.com/okan/bakrac/releases/latest"><img src="https://img.shields.io/github/v/release/okan/bakrac" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/macOS-11%2B%20%C2%B7%20Apple%20Silicon-lightgrey?logo=apple" alt="macOS 11+ on Apple Silicon">
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshot-dark.png">
  <img src="docs/screenshot-light.png" alt="Bakrac running a search request, with the request on the left and the response on the right">
</picture>

## Features

- Console tabs: each tab keeps its own request text and last response, and is
  named Untitled 1, Untitled 2, and so on unless you rename it. Closing a tab
  that still has text asks first
- Request editor: write `METHOD /path` requests with JSON bodies and run them
  with `Cmd+Enter`
- Autocomplete for endpoints, Query DSL, index names and fields
- Problems marked in place: JSON syntax errors and mapping mistakes (such as a
  term query on a text field) while typing, and errors Elasticsearch reports
  at the line and column it names
- Saved connections with basic auth, passwords stored in the macOS Keychain
- Confirmation before write requests on production connections
- Running requests can be stopped with `Esc`, which also cancels their tasks on
  the cluster; the request timeout is adjustable
- In responses, the JSON path under the cursor (such as
  `hits.hits[3]._source.price`) can be copied, output folds to a chosen level,
  search hits can be read as a table, and the response can be downloaded
- `${variables}` with per-connection values
- Saved requests: `Cmd+S` saves the request at the cursor under a name
- Request history, light and dark themes
- Requests are sent natively, so the cluster needs no CORS configuration
- Updates itself from the GitHub releases, and only when you tell it to

## Installation

Download the latest `.dmg` from
[Releases](https://github.com/okan/bakrac/releases), open it and drag Bakrac
to Applications. Requires an Apple Silicon Mac with macOS 11 or later.

## Updates

Bakrac looks for a newer version when it starts, and whenever you choose
**Check for updates** in the Settings menu. When there is one, a notice in
the corner of the window offers it, with a link to its release notes.
Nothing is downloaded or installed until you choose **Install and restart**.
The app then downloads the new version, verifies its signature, replaces
itself and starts again; the text in the editor is saved first.

The check reads one file, `latest.json`, from the latest
[release](https://github.com/okan/bakrac/releases) of this repository on
GitHub, and an update is downloaded from the same release. Nothing about
you, your connections or your requests is sent. **Check when Bakrac starts**
in the Settings menu turns the check at start off; checking by hand keeps
working.

## Development

Built with Tauri 2, React and CodeMirror 6. Requires Node 22+, pnpm, Rust and
the Xcode Command Line Tools.

```bash
pnpm install
pnpm tauri dev
```

`pnpm dev` runs the UI in a browser without Tauri. Requests then go through a
Vite dev proxy and passwords are kept in memory only.

## Testing

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
```

`pnpm format` rewrites files with Prettier; `pnpm format:check` only reports
them. After changing a Rust type that is shared with the frontend, run
`pnpm bindings` to regenerate the TypeScript types in
`src/platform/bindings/`.

Tests sit beside the code they cover, as `*.test.ts(x)` files. The Rust tests
run with `cargo test --locked` in `src-tauri/`. How the code is organized is
described in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Building

```bash
pnpm tauri build
```

The `.app` and `.dmg` are written to `src-tauri/target/release/bundle/`.

## Releasing

`pnpm release` builds a signed and notarized DMG, the archive that installed
apps update from and `latest.json`, the file their update check reads, and
uploads the three to a draft GitHub release. Installed apps are offered the
new version once the draft is published as the latest release. The one-time
setup, including the key pair that signs updates, is described at the top of
[scripts/release.sh](scripts/release.sh).

The release build puts `THIRD-PARTY-NOTICES.txt`, the licenses of the bundled
npm packages and Rust crates, into the app's `Contents/Resources` folder.
`pnpm notices` writes that file on its own.

## Contributing

Bug reports, feature ideas, and pull requests are welcome. See
[CONTRIBUTING.md](CONTRIBUTING.md) for local setup and CI checks,
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the code is organized,
[CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) for community standards, and
[SECURITY.md](SECURITY.md) for reporting security issues.

## License

Bakrac is licensed under the [MIT License](LICENSE).

## Trademarks

Elasticsearch is a trademark of Elasticsearch B.V., registered in the U.S. and
in other countries. Bakrac is an independent project and is not affiliated
with, endorsed by, or sponsored by Elastic.
