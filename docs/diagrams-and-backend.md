# Animated Flow Diagrams & Backend CDP Inspection

Glassbox pairs visual UI playback with zero-setup backend visibility so you understand *both* what happened on screen and what happened under the hood on every step.

## 1. Step-Synced Animated Flow Diagrams

Agents describe system architecture with a compact declarative JSON graph (`nodes` across `browser`, `api`, `service`, `db`, and `external` layers + `edges` + per-step `activePath`). Glassbox automatically lays out the graph with Dagre, auto-fits it to the canvas, and animates glowing flow particles along the active path for each step.

![Expanded Animated Flow Diagram modal showing 5 architecture layers and selected node details](./assets/screenshot-diagram-modal.png)

- **Auto-fit + Click-and-Drag Pan & Zoom:** Fits the entire diagram cleanly at `100%`, supports `+` / `-` zoom and click-and-drag panning, and resets both zoom and pan with **Reset zoom**.
- **Interactive Node Inspection:** Click any node to view its concise backend `note` and linked `fileRef` (e.g. `examples/demo-app/server.mjs`).
- **Expand Diagram Modal:** Pop any diagram into a full-size modal (`Esc` to close) while Glassbox cleanly hides the native Chromium view underneath.

---

## 2. Zero-Setup Backend & Network Capture (CDP)

Without any backend instrumentation or proxy setup, Glassbox attaches Chrome DevTools Protocol (`webContents.debugger`) to capture what each step triggered:

![Backend and Network drawer capturing POST 201 JSON request and response bodies](./assets/screenshot-backend-network.png)

- **Filtered HTTP / GraphQL traffic:** Captures method, status code, duration, and expandable JSON request/response payloads while filtering out noisy successful static assets (keeping any `4xx`/`5xx` failures).
- **WebSocket frames & console logs:** Records sent/received WebSocket frames and console warnings/errors fired during that step.
- **Agent-linked PR code pointers:** Displays the exact files, line ranges, and short summaries linked to that step alongside a collapsed-by-default **Written Explanation** drawer so reading stays minimal until you want to dig deeper.
