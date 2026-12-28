<div align="center">
  <img src="./docs/assets/logo.svg" alt="Glassbox logo" width="72" height="72" />
  <h1>Glassbox</h1>
  <p><strong>See through every PR. Interactive visual walkthroughs for AI-built web apps.</strong></p>
  <p>
    <a href="https://nispeon.github.io/glassbox/"><strong>▶ Try the Interactive Web Demo</strong></a>
    — zero-install Live Walkthrough + Code Walkthrough in your browser
  </p>
</div>

Glassbox pairs a native embedded Chromium browser with step-by-step playback, auto-captured backend network/WebSocket traffic, step-synced animated architecture diagrams, and a **harness-agnostic MCP chat**—so you can test and understand what your coding agents built without reading walls of markdown.

Works with **Claude Code**, **OpenCode**, **Antigravity**, **Codex**, or any MCP-compatible agent.

![Glassbox interactive walkthrough demo](./docs/assets/glassbox-demo.gif)

---

## Why Glassbox?

When AI coding agents write most of the code, reviewing a PR shifts from reading every class to **testing the live product** and **verifying how frontend actions map to backend behavior**.

Instead of reading a 400-line markdown walkthrough or manually clicking through staging:

1. Your coding agent inspects the PR diff and pushes a structured walkthrough into Glassbox over MCP.
2. Glassbox runs each step inside a real Chromium view with an on-page spotlight and **pauses after every step**.
3. At each pause you see a 1–2 sentence headline, a **step-synced animated flow diagram**, auto-captured **HTTP/GraphQL/WebSocket payloads**, and clickable **PR code pointers**—while longer written explanations stay collapsed until you want them.
4. You can chat directly with the exact agent that built the PR right beside the browser: ask why an endpoint returned `201`, ask it to test an edge case live, or ask it to edit the walkthrough plan on the fly.

---

## Screenshots

| Live Walkthrough + Animated Flow Diagram + Chat | Code Walkthrough (Full-Window Side-by-Side) |
| --- | --- |
| ![Live walkthrough with animated flow diagram and chat](./docs/assets/screenshot-walkthrough.png) | ![Full-window side-by-side Code Walkthrough](./docs/assets/screenshot-code-walkthrough.png) |

| Backend & Network CDP Capture | Expanded Animated Flow Diagram |
| --- | --- |
| ![Backend and network drawer capturing POST 201 JSON payload](./docs/assets/screenshot-backend-network.png) | ![Expanded 5-layer animated flow diagram modal](./docs/assets/screenshot-diagram-modal.png) |

## Documentation

Explore detailed, screenshot-backed feature guides in [`docs/`](./docs/README.md):

- [Live Browser Walkthrough](./docs/live-walkthrough.md) — embedded Chromium playback, spotlights, Snapshot Review, and custom local hosts
- [Code Walkthrough (Side-by-Side PR Review)](./docs/code-walkthrough.md) — full-window narrative multi-file diffs, tags, Observations, diff coverage, and Markdown/HTML export
- [Animated Flow Diagrams & Backend CDP Inspection](./docs/diagrams-and-backend.md) — 5-layer animated flow graphs and zero-setup HTTP/WS capture
- [Harness-Agnostic MCP & Live Agent Chat](./docs/mcp-and-chat.md) — connecting Claude Code, OpenCode, Antigravity, Codex, and live off-script control
- [Voice Walkthroughs (Optional & Opt-In)](./docs/voice-walkthrough.md) — opt-in (off by default, zero extra dependencies) spoken narration, Auto-Play, Push-to-Talk (`Alt+V`), local Piper/Whisper or BYOK providers, and 1-click model uninstall

---

## Quick Start

> **Requires:** Node.js 20 or 22 LTS (recommended for Electron's postinstall script).

```bash
git clone https://github.com/Nispeon/glassbox.git
cd glassbox
npm install
npm run build
npm start
```

For local development with Vite hot reload:

```bash
npm run dev
```

### Try the Interactive Web Demo (Zero Install)

Want to try Glassbox before installing anything? Open the **[Interactive Browser Demo](https://nispeon.github.io/glassbox/)** directly in your browser—it runs the full Glassbox UI against an embedded Acme Cloud Express Checkout app with pulsing Ocean Blue spotlights, captured HTTP/WebSocket traffic, animated 5-layer diagrams, side-by-side Code Walkthrough diffs, and live off-script chat commands.

### Try the built-in Demo App (Local Electron)

Glassbox ships with a self-contained Express Checkout + Live WebSocket demo app under [`examples/demo-app/`](./examples/demo-app/):

```bash
# Terminal 1: start the demo web app on http://127.0.0.1:4173
npm run demo

# Terminal 2 (optional): push a pre-built 5-step showcase walkthrough into Glassbox
npm run demo:walkthrough
```

Or keep `npm run demo` running and ask your coding agent: *"Walk me through `examples/demo-app` in Glassbox at http://127.0.0.1:4173"*.

---

## Teaching Your AI Agents to Use Glassbox (MCP + Skill)

Glassbox teaches agents in **two complementary layers**:

1. **Built into the MCP server (zero extra setup):** When any agent connects to `glassbox-mcp`, the MCP protocol automatically delivers:
   - Server-level `instructions` explaining the full `walkthrough_create` → `walkthrough_await_user` → `walkthrough_reply` loop.
   - Strict Zod schemas and descriptions for all 14 tools.
   - A built-in `pr-walkthrough` MCP prompt.
2. **Optional companion skill ([`skills/walkthrough/SKILL.md`](./skills/walkthrough/SKILL.md)):** Adds richer workflow guidance (how to turn a `git diff` into 3–8 visual beats, choose semantic locators, link `codePointers`, and craft clean layered diagrams).

### 1. Register the MCP server

Build once (`npm run build`), then register `dist/mcp/cli.mjs` in your agent harness:

**Claude Code (`claude mcp add`):**
```bash
claude mcp add --scope user glassbox -- node /absolute/path/to/glassbox/dist/mcp/cli.mjs
```

**Antigravity (`~/.gemini/config/mcp_config.json`) / Cursor / Claude Desktop:**
```json
{
  "mcpServers": {
    "glassbox": {
      "command": "node",
      "args": ["/absolute/path/to/glassbox/dist/mcp/cli.mjs"]
    }
  }
}
```

**OpenCode (`~/.config/opencode/opencode.json`):**
```json
{
  "mcp": {
    "servers": {
      "glassbox": {
        "type": "local",
        "command": ["node", "/absolute/path/to/glassbox/dist/mcp/cli.mjs"],
        "enabled": true
      }
    }
  }
}
```

When your agent calls `walkthrough_create`, the MCP bridge **automatically launches Glassbox** if it isn't open yet and authenticates over `127.0.0.1` using an ephemeral per-run bearer token stored with `0600` permissions in your OS temp directory.

### 2. Install the companion `/walkthrough` skill (recommended)

Copy or symlink `skills/walkthrough` into your agent skills directory:

```bash
# Shared OpenCode / Antigravity / agent skills directory
ln -s /absolute/path/to/glassbox/skills/walkthrough ~/.agents/skills/walkthrough

# Claude Code skills directory
ln -s /absolute/path/to/glassbox/skills/walkthrough ~/.claude/skills/walkthrough
```

Then just ask your agent: *"Walk me through this PR in Glassbox against http://localhost:3000"*.

---

## MCP Tools & Prompts

| Name | Type | Purpose |
| --- | --- | --- |
| `pr-walkthrough` | Prompt | Guided prompt to turn the current branch diff into a Glassbox walkthrough |
| `walkthrough_create` | Tool | Create and open a structured live browser walkthrough plan + animated diagram |
| `walkthrough_edit_plan` | Tool | Add, update, reorder, or remove live steps, explanations, or diagrams mid-session |
| `code_walkthrough_create` | Tool | Create or attach a narrative multi-file side-by-side Code Walkthrough from `git diff` |
| `code_walkthrough_edit` | Tool | Add, update, reorder, or remove Code Walkthrough stops mid-session |
| `walkthrough_run_next_step` | Tool | Advance to the next step programmatically |
| `walkthrough_reply` | Tool | Send a text message into the Glassbox chat panel |
| `walkthrough_await_user` | Tool | Listen for user chat messages (with MCP progress heartbeats & safe timeout) |
| `walkthrough_end` | Tool | End the active walkthrough session |
| `diagram_update` | Tool | Update the PR-wide or step-specific animated flow diagram |
| `browser_navigate` / `browser_click` / `browser_fill` / `browser_select` / `browser_press` / `browser_highlight` / `browser_snapshot` | Tool | Live off-script browser inspection and control |

---

## Testing

Glassbox is built with seam-based TDD across 6 integration seams:

```bash
npm run typecheck     # Strict TypeScript check
npm run test:unit     # Core engine, diagram layout, MCP/HTTP bridge, React UI
npm run test:browser  # Real headless Chromium CDP driver against local HTTP/WS fixture
npm run test:e2e      # Build + live Electron app E2E smoke test
npm test              # Full suite
```

---

## Custom Local Domains & Environment Variables

Glassbox works with any local web stack—not just `127.0.0.1` or `localhost`. You can point walkthroughs or the URL bar at custom virtual hosts such as `http://myapp.test:8000` or `https://myapp.test:8443`:

- **Self-signed HTTPS certificates** are automatically trusted for loopback addresses (`localhost`, `127.*`, `::1`) and RFC-reserved local development TLDs (`*.localhost`, `*.test`, `*.local`, `*.invalid`).
- For non-standard internal domains (e.g. `app.dev` or `*.staging.internal`), pass a comma-separated list via `GLASSBOX_TRUSTED_HOSTS`:

```bash
GLASSBOX_TRUSTED_HOSTS="app.dev,*.staging.internal" npm start
```

| Env var | Default | Purpose |
| --- | --- | --- |
| `GLASSBOX_TRUSTED_HOSTS` | *(empty)* | Extra comma-separated hostnames or `*.domain` wildcards to trust for local self-signed HTTPS certs |
| `GLASSBOX_TELEGRAPH_MS` | `2000` | Pre-action spotlight preview delay in milliseconds before UI actions (`0` disables delay) |
| `GLASSBOX_AWAIT_TIMEOUT_MS` | `45000` | Default `walkthrough_await_user` long-poll window |
| `GLASSBOX_IDLE_PAUSE_MS` | `300000` | Inactivity timeout before auto-pausing an agent listener |

---

## Security

- Local bridge binds strictly to `127.0.0.1` and requires a per-run random 32-byte Bearer token (`0600`).
- Local self-signed HTTPS certificate trust is strictly restricted to loopback, RFC-reserved dev TLDs (`*.localhost`, `*.test`, `*.local`, `*.invalid`), and hosts explicitly opted in via `GLASSBOX_TRUSTED_HOSTS`.
- No API keys or external telemetry inside Glassbox—your local coding agent owns all LLM calls.

---

## License

[MIT](./LICENSE)
