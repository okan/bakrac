# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Console tabs, each with its own request text and last response. Tabs are named Untitled 1, Untitled 2, and so on.
- Closing a console tab that still has text asks for confirmation first.
- A table view of search hits, with the selected document shown below the table.
- Download of the response body.

### Fixed

- Each console tab keeps its response view mounted, so switching tabs leaves the scroll position, JSON or table view, and selected hit as they were.

## [0.1.1] - 2026-12-24

### Added

- Search in the response pane with ⌘F, and a connection dropdown that opens below the top bar ([#7](https://github.com/okan/bakrac/pull/7), thanks @kucukmustafaa).

## [0.1.0] - 2026-12-10

### Added

- Initial release.
