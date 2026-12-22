# Live Browser Walkthrough

Glassbox embeds a real Chromium browser (`WebContentsView` + Chrome DevTools Protocol) alongside a step-by-step walkthrough controller so you can watch and verify a PR's UI behavior without reading walls of markdown.

![Live Browser Walkthrough with spotlight, animated flow diagram, and agent chat](./assets/screenshot-walkthrough.png)

## Key Capabilities

### 1. Checkpointed Step Playback & Transport Bar
- Coding agents push a structured 3–8 step plan (`goto`, `click`, `fill`, `select`, `press`, `wait`, `assert`, `highlight`, or `batch` to fill multi-field forms and submit in a single cohesive step) using resilient Playwright-style semantic locators (`role`, `label`, `placeholder`, `testId`, `text`, `css`).
- Glassbox runs one step at a time and **pauses after every step** so you stay in control.
- The horizontal step pill bar automatically scrolls to keep the active step centered as you advance.

### 2. Pre-Action Spotlight Telegraph & Click Ripple
- Before clicking, filling, or selecting, Glassbox locks a glowing ocean-blue spotlight ring and step badge onto the target element for ~450ms (configurable via `GLASSBOX_TELEGRAPH_MS`) and emits an expanding click ripple right where the click lands.
- The spotlight continuously tracks layout shifts and scrolls, and automatically removes itself if the element hides or is detached from the DOM—so it never floats over empty space.
- A glanceable **Action Pill** under the step headline (e.g. `CLICK button "Place Order"`) always records what that step interacted with, even after modals close or routes change.

### 3. Instant Snapshot Review & Replay
Because live web apps mutate backend state on `POST`/`PUT` requests, clicking any earlier step in the transport bar enters **Snapshot Review** mode instead of corrupting backend state:

![Snapshot Review mode showing captured screenshot and Return to Live banner](./assets/screenshot-snapshot-review.png)

- Every executed step captures a screenshot, filtered HTTP/GraphQL/WebSocket log, console output, and DOM summary.
- Click any completed step pill to compare its exact state, then click **Return to Live** (or **Replay from Step 1** for a fresh pass).

### 4. Persistent Sessions & Custom Local Domains
- Uses a persistent Chromium profile so logins persist across PR reviews (agents can also pre-authenticate via `browser_*` tools before `walkthrough_create` and start Step 1 directly on the feature under review, skipping unrelated login steps), with a one-click **Reset session** button to clear cookies and storage.
- Automatically trusts local self-signed HTTPS certificates on `localhost`, `127.*`, `::1`, `*.localhost`, `*.test`, `*.local`, and `*.invalid` (plus optional custom hosts via `GLASSBOX_TRUSTED_HOSTS`).
