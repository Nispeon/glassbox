# AGENTS.md

Contributor guide for AI coding agents working on Glassbox.

## Architecture

Glassbox is an Electron + React + TypeScript desktop app with a bundled stdio MCP server:

- `src/core/` — Pure domain engine (no Electron imports): Zod schemas, `@dagrejs/dagre` animated diagram layout, and the walkthrough state machine (step execution, mid-session plan edits, snapshots, chat queuing, `awaitUserEvent` heartbeats/idle-pause).
- `src/browser/` — Shared CDP browser driver (`createCdpBrowserDriver`) running against a minimal `CdpSessionAdapter` so the exact same code runs on Electron's `webContents.debugger` and headless Playwright Chromium tests.
- `src/bridge/` — Localhost-only HTTP/NDJSON bridge daemon (`127.0.0.1` + per-run `0600` bearer token) and the harness-agnostic MCP server (`src/bridge/mcp-server.ts`, `src/bridge/mcp-cli.ts`).
- `src/main/` & `src/preload/` — Electron main process (`BrowserWindow` + `WebContentsView`, loopback-only self-signed HTTPS trust, persistent session profile, typed IPC).
- `src/renderer/` — React UI (resizable split layout, transport bar, interactive animated SVG diagram, Backend & Network drawer, collapsed-by-default written explanations, Snapshot Review banner, live chat).
- `skills/walkthrough/SKILL.md` — Harness-agnostic companion skill teaching external coding agents how to author PR walkthroughs.

## Testing & TDD Rules

Test at the 6 public seams—never couple tests to internal helpers or mock internal collaborators:

1. `tests/core/engine.test.ts` — Walkthrough engine (`createWalkthroughEngine`, fake `BrowserDriver` & `Clock` boundaries only)
2. `tests/core/diagram-layout.test.ts` — Diagram validation & auto-layout (`buildDiagramLayout`, `resolveStepDiagram`)
3. `tests/bridge/mcp-bridge.test.ts` — Real MCP `Client` ↔ `McpServer` ↔ localhost HTTP bridge ↔ real `WalkthroughEngine`
4. `tests/browser/cdp-driver.test.ts` — Real headless Chromium CDP driver against a local HTTP + WebSocket fixture server
5. `tests/renderer/app.test.tsx` — React Testing Library workflows against `<App api={...} />`
6. `tests/e2e/electron-smoke.test.ts` — Real Electron app launch (`_electron.launch`) + MCP + `WebContentsView` + CDP end-to-end

## Commands

```bash
npm run typecheck    # Strict TypeScript check
npm run build        # Build Electron main, preload, MCP CLI, and Vite renderer
npm run test:unit    # Core, bridge, and renderer tests
npm run test:browser # Real headless Chromium CDP tests
npm run test:e2e     # Build + Electron E2E smoke test
npm test             # Full suite
```

## Security & Open-Source Hygiene

- Never commit secrets, API keys, tokens, or personal filesystem paths.
- Never push directly to `main` or `release-candidate`: all changes must go through a Pull Request.
- All feature, fix, and docs PRs MUST target **`release-candidate`** (never `main` directly).
- `main` is reserved for versioned releases promoted via a clean Release PR from `release-candidate` → `main` (which triggers GitHub Pages deployment).
- Localhost bridge auth uses an ephemeral per-run random bearer token stored with `0600` permissions.
- Local self-signed TLS trust in `src/main/trusted-hosts.ts` must remain restricted to loopback, RFC-reserved local dev TLDs (`*.localhost`, `*.test`, `*.local`, `*.invalid`), and explicit `GLASSBOX_TRUSTED_HOSTS` entries.
