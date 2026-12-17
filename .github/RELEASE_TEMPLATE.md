<!--
Glassbox Release Template (copy & fill when publishing vX.Y.Z on GitHub Releases)

Release Workflow:
1. All feature, fix, and docs PRs land on `release-candidate` first (never push directly to `main`).
2. Bump `package.json` version (and `package-lock.json`), move `[Unreleased]` entries in `CHANGELOG.md`
   under `## [X.Y.Z] - YYYY-MM-DD`, and update comparison links via a PR targeting `release-candidate`.
3. Open a clean Release PR from `release-candidate` -> `main` and merge once CI passes.
   (Merging to `main` automatically deploys the GitHub Pages web demo via `.github/workflows/pages.yml`.)
4. Pre-1.0 SemVer (`0.y.z`):
   - Minor (`0.X.0`): new features or breaking changes
   - Patch (`0.x.Y`): bug fixes and documentation updates
5. Tag and publish the GitHub Release from `main`:
   gh release create vX.Y.Z --target main --title "Glassbox vX.Y.Z — <Short Title>" --notes-file release-notes.md
-->

**Glassbox `vX.Y.Z`** — *<One-line summary of this release.>*

Try Glassbox right in your browser with the zero-install **[Interactive Browser Demo](https://nispeon.github.io/glassbox/)**.

### Highlights

#### Live Browser Walkthrough
- ...

#### Code Walkthrough
- ...

#### Diagrams, Network & MCP
- ...

### Bug Fixes & Polish

- ...

### Getting Started / Upgrading

```bash
git clone https://github.com/Nispeon/glassbox.git
cd glassbox
git checkout vX.Y.Z
npm install
npm run build
npm start
```

Already cloned? Pull `main` and rebuild:

```bash
git fetch --tags origin
git checkout vX.Y.Z
npm ci
npm run build
```

> **Note:** Requires Node.js 20 or 22 LTS. See the [README](https://github.com/Nispeon/glassbox#readme) for MCP server registration with Claude Code, OpenCode, Antigravity, and Codex.

### Full Changelog

**Full Changelog**: https://github.com/Nispeon/glassbox/compare/vPREV...vX.Y.Z
