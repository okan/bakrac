# Contributing to Bakrac

Thanks for considering a contribution to Bakrac! Please follow the
[Code of Conduct](CODE_OF_CONDUCT.md).

## Prerequisites

- macOS with Xcode Command Line Tools (for the Tauri macOS build)
- Node.js 22+ and `pnpm`
- Rust stable toolchain (with `clippy` and `rustfmt`)

## Local Development

```bash
pnpm install
pnpm tauri dev
```

For UI-only changes without building the Rust shell, you can also run:

```bash
pnpm dev
```

How the code is organized, and which folders may import which, is described in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Checks Before Opening a Pull Request

Please make sure the same checks configured in [CI](.github/workflows/ci.yml) pass locally:

```bash
pnpm format:check   # Prettier; `pnpm format` rewrites the files
pnpm lint           # ESLint, including the import rules between folders
pnpm typecheck      # TypeScript
pnpm test           # Vitest
pnpm build          # typecheck and production build
```

If you change a Rust type that is shared with the frontend, run
`pnpm bindings` and commit the files it writes to `src/platform/bindings/`.
They are generated and not edited by hand; CI fails when they are stale.

And for the Rust backend:

```bash
cd src-tauri
cargo fmt --check                                   # formatting
cargo clippy --locked --all-targets -- -D warnings  # lints
cargo test --locked                                 # tests
```

## Pull Request Guidelines

- Keep pull requests focused on a single bug fix or feature.
- Add or update unit/component tests next to the code they cover, as `*.test.ts(x)` files (or Rust tests in `src-tauri/`) when changing behavior.
- Write commit messages and PR titles as [Conventional Commits](https://www.conventionalcommits.org/), for example `fix: keep the cursor after formatting` or `feat(editor): complete index names`.
- Describe the problem, the approach, and how you tested the change in the PR description.
