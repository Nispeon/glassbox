---
name: walkthrough
description: Create an interactive visual PR walkthrough in Glassbox so the user can step through UI changes, inspect animated backend flow diagrams and network traffic, and chat live without reading long markdown walls.
---

# Glassbox PR Walkthrough

Use this skill whenever the user asks to **walk through a PR**, **demo changes visually**, or **review a feature step by step** in Glassbox.

## Goal

Give a product-minded, visual developer a crisp, step-by-step live browser tour of what changed—both visually in the UI and under the hood in the backend—without dumping walls of text.

## Workflow

1. **Understand the change & running app**
   - Inspect the current branch diff (`git diff main...HEAD` or staged/unstaged changes) to identify:
     - Every user-visible flow changed or added.
     - The backend endpoints, services, database tables, or external calls hit at each step.
     - The exact file + line ranges (`fileRef` / `codePointers`) worth linking.
   - Determine the local app URL (e.g., `http://localhost:3000`). If the app isn't running yet, ask or start the dev server first.

2. **Pre-authenticate if needed, then design a tight, visual step plan (3–8 steps)**
   - **Skip unrelated login & setup steps:** If authentication or onboarding is **not** part of the PR diff under review, do **not** put login steps in `walkthrough_create`. Instead, use `browser_navigate` + `browser_fill` + `browser_click` **before** calling `walkthrough_create` (or rely on Glassbox's persistent Chromium session cookies), and start Step 1 directly on the feature page.
   - **Fill forms in a single `batch` step:** When form entry **is** part of the feature (or when an auth flow itself is under review), use `action: { type: "batch", actions: [...] }` to fill all inputs and submit in **1 single step** (fast intermediate fills, full spotlight/telegraph on the final action, single network capture & snapshot). Only split individual fields into separate steps if a field triggers distinct backend/validation behavior worth spotlighting.
   - Keep each step's `headline` to **1–2 punchy sentences** (what happens on screen + what happens in the backend).
   - Put deeper reasoning in `explanation` (it stays collapsed by default until the user unfurls it).
   - Prefer resilient semantic locators (`role` + `name`, `label`, `placeholder`, `testId`, `text`) over brittle CSS paths.
   - **Direct the user's eye with `highlights`:** Attach `highlights: [{ locator, label }]` to steps (especially after `goto` or `click`) to spotlight one or multiple UI elements the reviewer should inspect (e.g., a newly rendered badge, updated total, or changed table section)—Glassbox scrolls the primary target into view, draws numbered pulsing spotlights when multiple targets are given, and captures them in the step snapshot. Use `action: { type: "highlight", locator, label }` when a step only needs to focus attention without clicking.
   - Author a **PR-wide animated flow diagram** (`diagram`) using the 5 layers (`browser`, `api`, `service`, `db`, `external`), with concise `note` and `fileRef` on key nodes, and set each step's `activePath` (`activeNodes`, `activeEdges`) so the active backend path animates at every step.
   - Attach a step-specific `diagram` when a single step introduces a complex sub-flow.

3. **Author a Code Walkthrough (`code_walkthrough_create`)**
   - Use `code_walkthrough_create` either **paired** with a live walkthrough (`sessionId` or called right after `walkthrough_create`) or **standalone** (for backend, CLI, or library PRs without a running web app).
   - **Logical narrative order:** Order stops by how the feature works (entry point → validation → persistence → edge cases), never an alphabetical file dump.
   - **Tags & observations:** Mark core behavioral shifts with `tag: "key-change"`, supporting background with `tag: "context"` (or `"normal"`), and capture subtle invariants, edge cases, or non-obvious trade-offs in `observations`.
   - **Truthful local git diff:** Pass `repoPath` plus `baseRef` / `headRef` (e.g., `baseRef: "main"`, `headRef: "HEAD"`) so Glassbox reads the real local `git diff` directly, slices requested `startLine`–`endLine` ranges, and tracks diff coverage & uncovered mechanical changes automatically. Use `inlineDiff` only when no local git repository is available.
   - **Cross-link to live UI & diagram:** Set `linkedStepId` to connect a code stop to its live browser step, and `activePath` to highlight matching nodes/edges in the flow diagram.

4. **Push the walkthrough to Glassbox**
   - Call `walkthrough_create` and/or `code_walkthrough_create`. Glassbox will auto-launch if not open yet.

5. **Stay connected in the interactive chat loop**
   - Immediately call `walkthrough_await_user` to listen for questions, off-script requests, or step-failure reports.
   - When `walkthrough_await_user` returns:
     - **`status: "message"`**: Read the user's message and the attached `context` (active step, `activeCodeStop`, URL, captured network/WebSocket/console logs, errors).
       - If they ask a question, inspect the codebase if needed and answer concisely via `walkthrough_reply` (`Agent Chat` renders Markdown—fenced code blocks, inline code, lists, headings, blockquotes, bold, and links—so format technical answers cleanly).
       - If they ask to test an edge case off-script or want to see where something lives on screen, use `browser_click` / `browser_fill` / `browser_navigate` / `browser_highlight` (supports single `locator` or multiple `targets`) / `browser_clear_highlight` / `browser_snapshot`, then explain what happened via `walkthrough_reply`.
       - If a step failed or they want a new/updated step, code stop, or diagram, patch the live walkthrough via `walkthrough_edit_plan`, `walkthrough_clear_error` (once a step failure is resolved), `code_walkthrough_edit`, or `diagram_update`, then reply via `walkthrough_reply`.
       - Then call `walkthrough_await_user` again to keep listening.
     - **`status: "still_waiting"`**: The user is still inspecting—quietly call `walkthrough_await_user` again.
     - **`status: "idle_paused"`** or **`status: "ended"`**: Exit the loop cleanly and let the user know the walkthrough is paused/ended (and they can ask you to reconnect anytime).

## Writing Great Walkthroughs

- **Skip unrelated login & setup steps:** Never burn Steps 1–4 logging into an app when auth didn't change in the PR. Pre-authenticate with `browser_navigate` / `browser_fill` / `browser_click` before `walkthrough_create` (Glassbox's persistent Chromium profile preserves cookies across runs) and begin Step 1 on the actual feature.
- **Batch multi-field forms into 1 step:** When a form submission is part of the demo, group inputs + submit into a single `batch` action (up to 20 atomic sub-actions) so Glassbox fills intermediate fields instantaneously, spotlights the final submit action, and captures all resulting API calls in one snapshot:
  ```json
  "action": {
    "type": "batch",
    "actions": [
      { "type": "fill", "locator": { "by": "label", "label": "Email" }, "value": "ada@example.com" },
      { "type": "fill", "locator": { "by": "label", "label": "Coupon" }, "value": "SAVE20" },
      { "type": "click", "locator": { "by": "role", "role": "button", "name": "Create Order" } }
    ]
  }
  ```
- **Show, don't essay:** Headlines should take 3 seconds to read. Let the live browser, spotlight, animated diagram, and captured network payloads carry the weight.
- **One meaningful beat per step:** Don't split filling 5 form fields into 5 boring steps unless a specific field triggers distinct backend or validation behavior worth spotlighting.
- **Link real code:** Populate `codePointers` with actual `file`, `lines`, and short `summary` from the PR diff so the user can verify backend logic in one click.
