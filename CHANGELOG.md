# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Console tabs, each with its own request text and last response. Tabs are named Untitled 1, Untitled 2, and so on.
- Closing a console tab with text or a running request asks for confirmation first.
- A table view of search hits, with the selected document shown below the table.
- Download of the response body.

### Fixed

- Quitting during startup preserves saved tabs. Closing the window waits for pending saves.
- Downloads preserve the original response text, including large integers.
- Closing a tab releases its editor and response data. Late results no longer restore discarded data.
- Large search results are paginated. Switching tabs preserves the response view, scroll position and selected hit.
- Tab shortcuts and the Close menu command leave dialogs and the requests drawer undisturbed. Escape dismisses the dialog without stopping a running request.

## [0.1.1] - 2026-12-24

### Added

- Search in the response pane with ⌘F, and a connection dropdown that opens below the top bar ([#7](https://github.com/okan/bakrac/pull/7), thanks @kucukmustafaa).

## [0.1.0] - 2026-12-10

### Added

- Initial release.
