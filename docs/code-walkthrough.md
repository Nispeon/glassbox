# Code Walkthrough (Full-Window Side-by-Side Diffs)

Reading a large Pull Request in alphabetical file order forces you to mentally reconstruct the story across scattered files. Glassbox's **Code Walkthrough** view turns a PR diff into an ordered, multi-file narrative inside a full-window **side-by-side** diff viewer.

![Full-window side-by-side Code Walkthrough view with narrative stops, tags, and observations](./assets/screenshot-code-walkthrough.png)

## Key Capabilities

### 1. Logical Narrative Order Across Multiple Files
- Related hunks from different files (for example, `src/api/promo.ts` and `src/services/pricing.ts`) are grouped into a single logical **Stop** rather than sorted alphabetically.
- Works both **standalone** (for backend-only, CLI, or library PRs with no browser UI) and **combined** with a Live Browser Walkthrough in the same Glassbox session via the top-bar `Live Walkthrough | Code Walkthrough` switcher.

### 2. Full-Window Side-by-Side Diff First
- Opens in a **Side-by-side (split)** 4-column diff table by default with aligned old/new line numbers and paired removals/additions, plus a one-click **Unified** toggle.
- The left **Walkthrough Stops** rail is collapsible (`[` or the `«` toggle button) so wide diffs can use 100% of the window width.

### 3. Attention Tags, Observations & Diff Accountability
- **Tags:** Stops carry `Key change` (primary behavioral/risk driver) or `Context` (supporting plumbing) badges so you know where to focus.
- **Observations:** Highlighted callouts capture product decisions, new dependencies, tradeoffs, or known limitations—explaining without lecturing or emitting noisy lint verdicts.
- **Truthful local diffs & coverage:** Glassbox reads real hunks directly from `git diff` in `repoPath` (with inline hunk fallback), tracks reviewed progress (`Mark as read`), and surfaces any unreferenced files in an **Other / Mechanical Changes** bucket alongside a **Diff coverage** counter.

### 4. On-Demand Diagram & Agent Chat Drawer
In Code Walkthrough mode, the right-hand **Diagram & Chat** drawer stays collapsed by default so diffs stay wide, and slides open on demand (`]` or the top-bar **Diagram & Chat** button)—or automatically when you click **Highlight in Diagram** or **Ask agent about this hunk**:

![Code Walkthrough with the on-demand Diagram and Agent Chat drawer open](./assets/screenshot-code-drawer.png)

- Click any line number (or **Shift+click** / **drag** across line numbers, GitHub-style) to highlight a line or range and click **Ask agent about L…**, or click **Ask agent about this hunk** to open the drawer and prefill Agent Chat with the exact file and line reference—focused with the cursor ready at the end.
- Clicking **Jump to Live Step** switches straight to the linked step in **Live Walkthrough** mode.

### 5. Keyboard Shortcuts & Offline Export
- `j` / `→` — Next stop
- `k` / `←` — Previous stop
- `r` — Toggle current stop as reviewed
- `[` — Collapse/expand Stops rail
- `]` — Open/close Diagram & Chat drawer
- **Export Markdown / Export HTML** — Save a clean `.md` summary or a self-contained offline `.html` walkthrough.
