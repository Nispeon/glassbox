import { describe, expect, it } from 'vitest';
import {
  buildSideBySideRows,
  parseUnifiedDiff,
  resolveCodeWalkthroughDiff,
} from '../../src/core/git-diff.js';
import type { CodeWalkthroughPlan, DiffLine } from '../../src/core/types.js';

const SAMPLE_MULTI_FILE_DIFF = [
  'diff --git a/src/auth.ts b/src/auth.ts',
  'index 1111111..2222222 100644',
  '--- a/src/auth.ts',
  '+++ b/src/auth.ts',
  '@@ -10,6 +10,7 @@ export function verifyToken(token: string) {',
  '   if (!token) {',
  '-    return null;',
  '+    throw new Error("Missing token");',
  '+  }',
  '+  if (token === "guest") {',
  '     return null;',
  '   }',
  '   return decode(token);',
  '@@ -40,3 +41,4 @@ export function logout() {',
  '   clearCookie();',
  '+  auditLog("logout");',
  ' }',
  'diff --git a/src/new-feature.ts b/src/new-feature.ts',
  'new file mode 100644',
  'index 0000000..3333333',
  '--- /dev/null',
  '+++ b/src/new-feature.ts',
  '@@ -0,0 +1,2 @@',
  '+export const FEATURE_ENABLED = true;',
  '+export const VERSION = 2;',
  '\\ No newline at end of file',
  'diff --git a/src/legacy.ts b/src/legacy.ts',
  'deleted file mode 100644',
  'index 4444444..0000000',
  '--- a/src/legacy.ts',
  '+++ /dev/null',
  '@@ -1 +0,0 @@',
  '-export const OLD = true;',
  'diff --git a/src/old-name.ts b/src/new-name.ts',
  'similarity index 88%',
  'rename from src/old-name.ts',
  'rename to src/new-name.ts',
  'index 5555555..6666666 100644',
  '--- a/src/old-name.ts',
  '+++ b/src/new-name.ts',
  '@@ -1,3 +1,3 @@',
  ' export function greet() {',
  '-  return "hi";',
  '+  return "hello";',
  ' }',
  'diff --git a/assets/logo.png b/assets/logo.png',
  'index 7777777..8888888 100644',
  'Binary files a/assets/logo.png and b/assets/logo.png differ',
].join('\n');

describe('parseUnifiedDiff', () => {
  it('parses modified, added, deleted, renamed, and binary files with accurate line numbers', () => {
    const files = parseUnifiedDiff(SAMPLE_MULTI_FILE_DIFF);
    expect(files).toHaveLength(5);

    const auth = files[0]!;
    expect(auth.file).toBe('src/auth.ts');
    expect(auth.status).toBe('modified');
    expect(auth.hunks).toHaveLength(2);
    expect(auth.hunks[0]).toMatchObject({
      oldStart: 10,
      oldLines: 6,
      newStart: 10,
      newLines: 7,
    });
    expect(auth.hunks[0]!.lines).toEqual([
      { type: 'context', content: '  if (!token) {', oldLine: 10, newLine: 10 },
      { type: 'del', content: '    return null;', oldLine: 11 },
      { type: 'add', content: '    throw new Error("Missing token");', newLine: 11 },
      { type: 'add', content: '  }', newLine: 12 },
      { type: 'add', content: '  if (token === "guest") {', newLine: 13 },
      { type: 'context', content: '    return null;', oldLine: 12, newLine: 14 },
      { type: 'context', content: '  }', oldLine: 13, newLine: 15 },
      { type: 'context', content: '  return decode(token);', oldLine: 14, newLine: 16 },
    ]);

    const added = files[1]!;
    expect(added.file).toBe('src/new-feature.ts');
    expect(added.status).toBe('added');
    expect(added.hunks[0]!.lines).toEqual([
      { type: 'add', content: 'export const FEATURE_ENABLED = true;', newLine: 1 },
      { type: 'add', content: 'export const VERSION = 2;', newLine: 2 },
    ]);

    const deleted = files[2]!;
    expect(deleted.file).toBe('src/legacy.ts');
    expect(deleted.status).toBe('deleted');
    expect(deleted.hunks[0]!.oldLines).toBe(1);
    expect(deleted.hunks[0]!.newLines).toBe(0);
    expect(deleted.hunks[0]!.lines).toEqual([
      { type: 'del', content: 'export const OLD = true;', oldLine: 1 },
    ]);

    const renamed = files[3]!;
    expect(renamed.file).toBe('src/new-name.ts');
    expect(renamed.oldFile).toBe('src/old-name.ts');
    expect(renamed.status).toBe('renamed');
    expect(renamed.hunks).toHaveLength(1);

    const binary = files[4]!;
    expect(binary.file).toBe('assets/logo.png');
    expect(binary.status).toBe('binary');
    expect(binary.hunks).toEqual([]);
  });

  it('handles pure renames with no content hunks', () => {
    const pureRename = [
      'diff --git a/old/path.ts b/new/path.ts',
      'similarity index 100%',
      'rename from old/path.ts',
      'rename to new/path.ts',
    ].join('\n');

    const files = parseUnifiedDiff(pureRename);
    expect(files).toEqual([
      {
        file: 'new/path.ts',
        oldFile: 'old/path.ts',
        status: 'renamed',
        hunks: [],
      },
    ]);
  });
});

describe('buildSideBySideRows', () => {
  it('aligns context lines and pairs consecutive deletions and additions cleanly', () => {
    const lines: DiffLine[] = [
      { type: 'context', content: 'const a = 1;', oldLine: 1, newLine: 1 },
      { type: 'del', content: 'const b = 2;', oldLine: 2 },
      { type: 'add', content: 'const b = 20;', newLine: 2 },
      { type: 'add', content: 'const c = 30;', newLine: 3 },
      { type: 'context', content: 'return a + b;', oldLine: 3, newLine: 4 },
      { type: 'del', content: 'const unused1 = 1;', oldLine: 4 },
      { type: 'del', content: 'const unused2 = 2;', oldLine: 5 },
      { type: 'add', content: 'const kept = 3;', newLine: 5 },
    ];

    const rows = buildSideBySideRows(lines);
    expect(rows).toEqual([
      {
        left: { type: 'context', lineNumber: 1, content: 'const a = 1;' },
        right: { type: 'context', lineNumber: 1, content: 'const a = 1;' },
      },
      {
        left: { type: 'del', lineNumber: 2, content: 'const b = 2;' },
        right: { type: 'add', lineNumber: 2, content: 'const b = 20;' },
      },
      {
        left: { type: 'empty', content: '' },
        right: { type: 'add', lineNumber: 3, content: 'const c = 30;' },
      },
      {
        left: { type: 'context', lineNumber: 3, content: 'return a + b;' },
        right: { type: 'context', lineNumber: 4, content: 'return a + b;' },
      },
      {
        left: { type: 'del', lineNumber: 4, content: 'const unused1 = 1;' },
        right: { type: 'add', lineNumber: 5, content: 'const kept = 3;' },
      },
      {
        left: { type: 'del', lineNumber: 5, content: 'const unused2 = 2;' },
        right: { type: 'empty', content: '' },
      },
    ]);
  });
});

describe('resolveCodeWalkthroughDiff', () => {
  it('resolves partial line ranges, computes coverage, and reports uncovered files/hunks', () => {
    const plan: CodeWalkthroughPlan = {
      title: 'Auth hardening',
      stops: [
        {
          id: 'stop-1',
          title: 'Reject missing or guest tokens',
          tag: 'key-change',
          summary: 'Throw explicit error on missing token.',
          hunks: [
            {
              file: 'src/auth.ts',
              startLine: 10,
              endLine: 16,
              note: 'Guest tokens still return null.',
            },
          ],
        },
        {
          id: 'stop-2',
          title: 'Enable feature flag',
          summary: 'Adds feature flag constants.',
          hunks: [{ file: 'src/new-feature.ts' }],
        },
      ],
    };

    const resolved = resolveCodeWalkthroughDiff(plan, SAMPLE_MULTI_FILE_DIFF);

    expect(resolved.stops[0]!.tag).toBe('key-change');
    expect(resolved.stops[0]!.hunks[0]!).toMatchObject({
      file: 'src/auth.ts',
      status: 'modified',
      source: 'git-diff',
      note: 'Guest tokens still return null.',
    });
    // Only the first hunk (lines 10-16) should match, not line 41's hunk
    expect(resolved.stops[0]!.hunks[0]!.hunks).toHaveLength(1);
    expect(resolved.stops[0]!.hunks[0]!.hunks[0]!.newStart).toBe(10);

    // Stop 2 omits tag -> defaults to 'normal'
    expect(resolved.stops[1]!.tag).toBe('normal');
    expect(resolved.stops[1]!.hunks[0]!.status).toBe('added');

    // Coverage: only src/new-feature.ts is fully covered (1 of 5 files);
    // src/auth.ts still has an uncovered hunk at line 41
    expect(resolved.coverage).toEqual({ coveredFiles: 1, totalFiles: 5 });

    // Uncovered files: src/auth.ts (second hunk only!), src/legacy.ts, src/new-name.ts, assets/logo.png
    const uncoveredNames = resolved.uncoveredFiles.map((f) => f.file);
    expect(uncoveredNames).toEqual([
      'src/auth.ts',
      'src/legacy.ts',
      'src/new-name.ts',
      'assets/logo.png',
    ]);
    expect(resolved.uncoveredFiles[0]!.hunks).toHaveLength(1);
    expect(resolved.uncoveredFiles[0]!.hunks[0]!.newStart).toBe(41);
  });

  it('slices a single large hunk when startLine/endLine targets a sub-range', () => {
    const largeHunkDiff = [
      'diff --git a/src/big.ts b/src/big.ts',
      '--- a/src/big.ts',
      '+++ b/src/big.ts',
      '@@ -1,6 +1,8 @@',
      ' line 1',
      '+added 2',
      ' line 3',
      ' line 4',
      ' line 5',
      '+added 6',
      ' line 7',
      ' line 8',
    ].join('\n');

    const plan: CodeWalkthroughPlan = {
      title: 'Sub-range match',
      stops: [
        {
          id: 's1',
          title: 'First edit',
          summary: 'Only lines 1-3',
          hunks: [{ file: 'src/big.ts', startLine: 1, endLine: 3 }],
        },
        {
          id: 's2',
          title: 'Second edit',
          summary: 'Only lines 5-8',
          hunks: [{ file: 'src/big.ts', startLine: 5, endLine: 8 }],
        },
      ],
    };

    const resolved = resolveCodeWalkthroughDiff(plan, largeHunkDiff);
    expect(resolved.stops[0]!.hunks[0]!.hunks[0]!.lines.map((l) => l.content)).toEqual([
      'line 1',
      'added 2',
      'line 3',
    ]);
    expect(resolved.stops[1]!.hunks[0]!.hunks[0]!.lines.map((l) => l.content)).toEqual([
      'line 5',
      'added 6',
      'line 7',
      'line 8',
    ]);
    // Both edits in the single hunk were covered -> no uncovered changes
    expect(resolved.uncoveredFiles).toEqual([]);
    expect(resolved.coverage).toEqual({ coveredFiles: 1, totalFiles: 1 });
  });

  it('falls back to inlineDiff when rawDiff is not provided', () => {
    const plan: CodeWalkthroughPlan = {
      title: 'Inline fallback',
      stops: [
        {
          id: 's1',
          title: 'Inline hunk',
          tag: 'context',
          summary: 'Shows inline diff when git diff is absent.',
          hunks: [
            {
              file: 'src/widget.ts',
              inlineDiff: [
                '@@ -5,2 +5,3 @@',
                ' const x = 1;',
                '-const y = 2;',
                '+const y = 3;',
                '+const z = 4;',
              ].join('\n'),
            },
            {
              file: 'src/unprovided.ts',
            },
          ],
        },
      ],
    };

    const resolved = resolveCodeWalkthroughDiff(plan);
    expect(resolved.stops[0]!.hunks[0]!.source).toBe('inline');
    expect(resolved.stops[0]!.hunks[0]!.hunks).toHaveLength(1);
    expect(resolved.stops[0]!.hunks[0]!.hunks[0]!.lines).toHaveLength(4);
    expect(resolved.stops[0]!.hunks[1]!.source).toBe('missing');
    expect(resolved.uncoveredFiles).toEqual([]);
    expect(resolved.coverage).toEqual({ coveredFiles: 1, totalFiles: 2 });
  });

  it('counts only fully covered files toward coveredFiles when a file has uncovered hunks remaining', () => {
    const twoFileDiff = [
      'diff --git a/src/a.ts b/src/a.ts',
      '--- a/src/a.ts',
      '+++ b/src/a.ts',
      '@@ -1,2 +1,3 @@',
      ' export const a1 = 1;',
      '+export const a2 = 2;',
      ' export const a3 = 3;',
      '@@ -20,2 +21,3 @@',
      ' export function helper() {',
      '+  return true;',
      ' }',
      'diff --git a/src/b.ts b/src/b.ts',
      '--- a/src/b.ts',
      '+++ b/src/b.ts',
      '@@ -1,1 +1,2 @@',
      ' export const b1 = 1;',
      '+export const b2 = 2;',
    ].join('\n');

    const partialPlan: CodeWalkthroughPlan = {
      title: 'Partial hunk coverage',
      stops: [
        {
          id: 's1',
          title: 'Cover first hunk of a.ts and all of b.ts',
          summary: 'Leaves second hunk of a.ts uncovered.',
          hunks: [
            { file: 'src/a.ts', startLine: 1, endLine: 3 },
            { file: 'src/b.ts' },
          ],
        },
      ],
    };

    const partialResolved = resolveCodeWalkthroughDiff(partialPlan, twoFileDiff);
    expect(partialResolved.uncoveredFiles).toHaveLength(1);
    expect(partialResolved.uncoveredFiles[0]!.file).toBe('src/a.ts');
    expect(partialResolved.uncoveredFiles[0]!.hunks).toHaveLength(1);
    expect(partialResolved.uncoveredFiles[0]!.hunks[0]!.newStart).toBe(21);
    expect(partialResolved.coverage).toEqual({ coveredFiles: 1, totalFiles: 2 });

    const fullPlan: CodeWalkthroughPlan = {
      ...partialPlan,
      stops: [
        ...partialPlan.stops,
        {
          id: 's2',
          title: 'Cover second hunk of a.ts',
          summary: 'Covers remaining helper hunk.',
          hunks: [{ file: 'src/a.ts', startLine: 20, endLine: 24 }],
        },
      ],
    };

    const fullResolved = resolveCodeWalkthroughDiff(fullPlan, twoFileDiff);
    expect(fullResolved.uncoveredFiles).toEqual([]);
    expect(fullResolved.coverage).toEqual({ coveredFiles: 2, totalFiles: 2 });
  });
});
