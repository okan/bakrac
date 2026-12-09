# Security Policy

## Supported Versions

Security fixes are applied to the latest release.

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead, report vulnerabilities privately through GitHub's
[Private Vulnerability Reporting](https://github.com/okan/bakrac/security/advisories/new)
feature. Please include:

- A clear description of the vulnerability and its potential impact
- Steps to reproduce or a minimal proof of concept
- Affected version(s)

You can expect an acknowledgment within a few days, and we will coordinate
disclosure once a fix is ready.

## Security Architecture Notes

- Connection passwords are stored in the macOS Keychain via `keyring`, not in plaintext configuration files.
- Everything else the app remembers is kept unencrypted in its settings file (`state.json` in the app's data folder): connection addresses and usernames, the request history (method, path and body, not responses), saved queries, variables and the editor's text. Keep secrets out of requests and variables.
- Over plain `http://` a password travels unencrypted. The connection form says so when the address is on another machine; use `https://` wherever the cluster offers it.
- The Tauri webview enforces a strict Content Security Policy configured in [src-tauri/tauri.conf.json](src-tauri/tauri.conf.json).
- Updates come from this repository's GitHub releases and are installed only after their signature has been verified with the public key built into the app, and only when the user asks for it.
