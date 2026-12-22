# Harness-Agnostic MCP & Live Agent Chat

Glassbox contains **no LLM API keys and no harness-specific code**. Whichever coding agent built your PR—**Claude Code**, **OpenCode**, **Antigravity**, **Codex**, or any MCP client—connects over the Model Context Protocol (MCP) and stays plugged directly into Glassbox's chat panel.

## How Agents Learn Glassbox

Glassbox teaches agents in two complementary layers:

1. **Built into the MCP server (`dist/mcp/cli.mjs`):** On connect, the MCP handshake automatically delivers server-level `instructions`, strict Zod schemas for every tool, and a built-in `pr-walkthrough` prompt. Even an agent with no skill installed knows how to create walkthroughs and run the chat loop.
2. **Companion Skill ([`skills/walkthrough/SKILL.md`](../skills/walkthrough/SKILL.md)):** Adds practical workflow guidance—turning a `git diff` into 3–8 visual beats, skipping unrelated login flows via `browser_*` pre-authentication, batching multi-field forms into 1 step with `action: { type: "batch", actions: [...] }`, choosing semantic locators, linking real `codePointers`, and authoring crisp layered diagrams and code stops.

## The Live Interactive Loop

1. **Create:** The agent calls `walkthrough_create` (live browser steps) and/or `code_walkthrough_create` (full-window side-by-side code stops). If Glassbox isn't running yet, the stdio MCP bridge auto-launches the desktop app and authenticates over `127.0.0.1` using an ephemeral per-run bearer token (`0600`).
2. **Listen:** The agent calls `walkthrough_await_user`, which streams MCP `notifications/progress` heartbeats and returns cleanly before client timeout limits (with automatic idle pause if you step away).
3. **Converse & Act:** When you type a question in Glassbox's **Agent Chat** (or click **Send error to agent** on a failed step, or **Ask agent about this hunk** in Code Walkthrough), the plugged-in agent receives your message *plus* the active step/code-stop context, captured network/WebSocket/console logs, and DOM summary:
   - Answers codebase questions directly via `walkthrough_reply`.
   - Tests edge cases live in the embedded browser via `browser_navigate`, `browser_click`, `browser_fill`, `browser_select`, `browser_press`, `browser_highlight`, and `browser_snapshot`.
   - Patches steps, code stops, or diagrams mid-session via `walkthrough_edit_plan`, `code_walkthrough_edit`, and `diagram_update`.
4. **Finish:** Clicking **End walkthrough** cleanly exits the agent loop.
