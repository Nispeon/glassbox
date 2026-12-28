# Remote PR Launcher (GitHub `gh` + Isolated Worktrees)

Reviewing a teammate's Pull Request usually means stashing your current work, switching branches, starting a dev server, and manually prompting an AI agent. Glassbox's **Remote PR Launcher** lets you browse open GitHub PRs and launch a complete walkthrough in an isolated git worktree without touching your active checkout.

## Key Capabilities

### 1. Configured Projects (`~/.config/glassbox/projects.json`)
Click **Open PR** in the top bar (or in the empty state) to open the **Remote PR Launcher** modal. Switch to the **Projects** tab to add, edit, or remove projects:

- **Repository (`owner/name`)**: GitHub repository slug validated in `owner/name` format.
- **Local path**: Path to your local clone of the repository.
- **Dev command (optional)**: Command used to start the app in the PR worktree (for example `npm run dev`).
- **App URL (optional)**: Local URL opened/pre-filled in Glassbox (for example `http://localhost:3000`).
- **Agent CLI**: Choose `claude`, `opencode`, `agy`, `codex`, or `custom` (supports a `{prompt}` placeholder, or appends the walkthrough prompt as an argument without shell interpolation).

Project definitions are persisted locally in `~/.config/glassbox/projects.json` (with `0700` directory and `0600` file permissions, configurable via `GLASSBOX_CONFIG_DIR`).

### 2. Optional `.glassbox.json` Repository Defaults
Repositories can include an optional `.glassbox.json` file at `<localPath>/.glassbox.json` to supply default launcher settings:

```json
{
  "repo": "acme/webapp",
  "devCommand": "npm run dev",
  "appUrl": "http://localhost:3000",
  "agentCli": "claude"
}
```

When adding a new project in the **Projects** tab, Glassbox reads `<localPath>/.glassbox.json` only to pre-fill empty form fields so you can explicitly review and save them into `projects.json` (repository files are never silently merged or executed).

### 3. GitHub `gh` CLI Provider & Search
In the **Pull Requests** tab, Glassbox queries open PRs via the local GitHub CLI (`gh pr list`) using argument-array execution (`execFile`, no shell interpolation):

- Filter open PRs instantaneously by `#number`, title, author, head branch, or base branch.
- Draft PRs are clearly badged (`Draft`), and if `gh` is missing or not authenticated, Glassbox surfaces an inline alert prompting you to run `gh auth login`.

### 4. Isolated Git Worktrees & Auto-Start
Clicking **Launch Walkthrough** on any PR:

1. Stops any previously running PR launcher processes so dev server ports do not conflict.
2. Fetches the PR head (`pull/<number>/head`, falling back to `refs/heads/<headRefName>`) in your local repo **without modifying your checked-out branch**.
3. Creates a detached git worktree under `worktreeBaseDir` (defaulting to `~/.cache/glassbox/worktrees/<owner-repo>-pr-<number>` with `0700` permissions).
4. Starts `devCommand` (if configured) and your selected agent CLI inside the worktree with a structured prompt to build a Glassbox walkthrough and stay connected in `walkthrough_await_user`.
5. Pre-fills the Glassbox URL bar with `appUrl` so the live browser is ready as soon as the walkthrough starts.

### 5. Auto-Stop & 1-Click Worktree Cleanup
While a PR worktree is active, Glassbox shows a **Worktree Status Strip** directly under the top bar displaying the PR number, repository, worktree path, and dev server status (`Dev server running` / `Dev server stopped`):

- **Auto-stop**: Ending the walkthrough (**End walkthrough**) or closing Glassbox automatically terminates the spawned dev server process group and agent process.
- **1-click cleanup**: Click **Clean up worktree** in the status strip to stop any running processes and remove the temporary worktree (`git worktree remove --force` + `git worktree prune`).
