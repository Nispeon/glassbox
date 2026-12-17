# Changelog

All notable changes to Glassbox are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).
While Glassbox is in pre-1.0 development (`0.x.y`), **minor** releases (`0.X.0`)
introduce new features or breaking changes, and **patch** releases (`0.x.Y`)
contain bug fixes and documentation updates.

## [Unreleased]

_No unreleased changes yet._

## [0.1.0] - 2026-12-17

First public release of Glassbox — an interactive visual PR walkthrough player pairing an embedded Chromium browser, step-synced animated architecture diagrams, CDP network/WebSocket capture, side-by-side Code Walkthrough diffs, and a harness-agnostic MCP chat.

### Added

- **Guided Product Tour & i18n (`#8`):** Interactive 7-step Guided Product Tour and EN/FR/ES language switcher across the UI.
- **Rich Chat Markdown, Copy & Link Previews (`#9`):** Markdown rendering in chat messages, one-click Copy buttons on messages and fenced code blocks, and an interactive OpenGraph Link Preview modal.
- **Step Error Recovery (`#10`):** Clear failed step errors directly from the UI (**Clear error** button) or programmatically via the `walkthrough_clear_error` MCP tool.
- **Browser Navigation Controls (`#12`):** Back, Forward, and Reload toolbar buttons, mouse side-button navigation, and single-jump 2-finger trackpad swipe gestures.
- **Code Walkthrough Syntax Highlighting & Theme Editor (`#11`):** Diff syntax highlighting across 24 languages via `highlight.js`, 8 curated dark themes, background-only diff tinting, and a live 12-category color editor.
- **Zero-Install Interactive Web Demo (`#6`):** Live browser demo deployed to GitHub Pages (`https://nispeon.github.io/glassbox/`) running the full Glassbox UI against an embedded checkout app.
- **Live Step Spotlights & Highlight Tools (`#5`):** Declarative multi-target step spotlights (`step.highlights`), `highlight` step action, and `browser_highlight` / `browser_clear_highlight` MCP tools.
- **Side-by-Side Code Walkthrough (`#2`):** Full-window narrative multi-file PR diff view with GitHub-style single-line and multi-line range selection and prefilled chat questions.
- **Ocean Blue Branding (`#3`):** Ocean Blue visual identity, geometric cube logo, and updated README hero section.
- **Core Walkthrough Engine, CDP Driver & MCP Bridge (`#1`):** Embedded Electron + Chromium walkthrough player, `@dagrejs/dagre` auto-fit animated flow diagrams, zero-setup CDP HTTP/GraphQL/WebSocket capture, Snapshot Review, custom local dev host trust (`*.localhost`, `*.test`, `*.local`, `GLASSBOX_TRUSTED_HOSTS`), and stdio MCP server (`glassbox-mcp`) with `0600` ephemeral bearer-token auth.

### Changed

- **Demo Media (`#7`):** Refreshed the README demo GIF to showcase the Ocean Blue UI, live step spotlights, and Code Walkthrough view.
- **Branching & CI Workflow (`#13`):** Added the `release-candidate` integration branch and GitHub Actions CI verification workflow.

[Unreleased]: https://github.com/Nispeon/glassbox/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/Nispeon/glassbox/releases/tag/v0.1.0
