import { describe, expect, it } from 'vitest';
import {
  computeContextGaps,
  computeExpandRequestRange,
  computeHunkBounds,
  DEFAULT_EXPAND_CHUNK_LINES,
  MAX_EXPAND_ALL_LINES,
  mergeExpandedContextLines,
  sliceTextLines,
} from '../../src/core/diff-context.js';
import type { ParsedDiffHunk } from '../../src/core/types.js';

function makeTwoHunkModified(): ParsedDiffHunk[] {
  return [
    {
      header: '@@ -10,4 +10,5 @@ function alpha() {',
      oldStart: 10,
      oldLines: 4,
      newStart: 10,
      newLines: 5,
      lines: [
        { type: 'context', content: 'const a = 1;', oldLine: 10, newLine: 10 },
        { type: 'del', content: 'const b = 2;', oldLine: 11 },
        { type: 'add', content: 'const b = 20;', newLine: 11 },
        { type: 'add', content: 'const extra = 25;', newLine: 12 },
        { type: 'context', content: 'const c = 3;', oldLine: 12, newLine: 13 },
        { type: 'context', content: 'return a + b + c;', oldLine: 13, newLine: 14 },
      ],
    },
    {
      header: '@@ -39,3 +40,4 @@ function beta() {',
      oldStart: 39,
      oldLines: 3,
      newStart: 40,
      newLines: 4,
      lines: [
        { type: 'context', content: 'const x = 10;', oldLine: 39, newLine: 40 },
        { type: 'add', content: 'const y = 20;', newLine: 41 },
        { type: 'context', content: 'const z = 30;', oldLine: 40, newLine: 42 },
        { type: 'context', content: 'return x + z;', oldLine: 41, newLine: 43 },
      ],
    },
  ];
}

describe('diff-context pure helpers', () => {
  it('computes hunk bounds from lines and falls back to header counts when empty', () => {
    const hunks = makeTwoHunkModified();
    expect(computeHunkBounds(hunks[0]!)).toEqual({
      oldStart: 10,
      oldEnd: 13,
      newStart: 10,
      newEnd: 14,
    });

    const emptyHunk: ParsedDiffHunk = {
      header: '@@ -5,3 +8,4 @@',
      oldStart: 5,
      oldLines: 3,
      newStart: 8,
      newLines: 4,
      lines: [],
    };
    expect(computeHunkBounds(emptyHunk)).toEqual({
      oldStart: 5,
      oldEnd: 7,
      newStart: 8,
      newEnd: 11,
    });
  });

  it('computes top, between, and bottom gaps and respects totalLines, reachedEof, and deleted file coordinates', () => {
    const hunks = makeTwoHunkModified();

    expect(computeContextGaps(hunks, { fileStatus: 'modified' })).toEqual([
      { kind: 'top', hunkIndex: 0, startLine: 1, endLine: 9, hiddenCount: 9 },
      { kind: 'between', hunkIndex: 0, startLine: 15, endLine: 39, hiddenCount: 25 },
      { kind: 'bottom', hunkIndex: 1, startLine: 44, endLine: null, hiddenCount: null },
    ]);

    expect(
      computeContextGaps(hunks, { fileStatus: 'modified', totalLines: 60 }),
    ).toEqual([
      { kind: 'top', hunkIndex: 0, startLine: 1, endLine: 9, hiddenCount: 9 },
      { kind: 'between', hunkIndex: 0, startLine: 15, endLine: 39, hiddenCount: 25 },
      { kind: 'bottom', hunkIndex: 1, startLine: 44, endLine: 60, hiddenCount: 17 },
    ]);

    expect(
      computeContextGaps(hunks, { fileStatus: 'modified', totalLines: 43 }),
    ).toEqual([
      { kind: 'top', hunkIndex: 0, startLine: 1, endLine: 9, hiddenCount: 9 },
      { kind: 'between', hunkIndex: 0, startLine: 15, endLine: 39, hiddenCount: 25 },
    ]);

    expect(
      computeContextGaps(hunks, { fileStatus: 'modified', reachedEof: true }),
    ).toHaveLength(2);

    const deletedHunk: ParsedDiffHunk[] = [
      {
        header: '@@ -12,2 +0,0 @@',
        oldStart: 12,
        oldLines: 2,
        newStart: 0,
        newLines: 0,
        lines: [
          { type: 'del', content: 'old 12', oldLine: 12 },
          { type: 'del', content: 'old 13', oldLine: 13 },
        ],
      },
    ];
    expect(computeContextGaps(deletedHunk, { fileStatus: 'deleted', totalLines: 20 })).toEqual([
      { kind: 'top', hunkIndex: 0, startLine: 1, endLine: 11, hiddenCount: 11 },
      { kind: 'bottom', hunkIndex: 0, startLine: 14, endLine: 20, hiddenCount: 7 },
    ]);
  });

  it('computes expand request ranges for up, down, and all directions safely', () => {
    const topLarge = {
      kind: 'top' as const,
      hunkIndex: 0,
      startLine: 1,
      endLine: 45,
      hiddenCount: 45,
    };
    expect(computeExpandRequestRange(topLarge, 'up')).toEqual({
      startLine: 45 - DEFAULT_EXPAND_CHUNK_LINES + 1,
      endLine: 45,
    });
    expect(computeExpandRequestRange(topLarge, 'all')).toEqual({
      startLine: 1,
      endLine: 45,
    });

    const hugeBetween = {
      kind: 'between' as const,
      hunkIndex: 0,
      startLine: 100,
      endLine: 900,
      hiddenCount: 801,
    };
    expect(computeExpandRequestRange(hugeBetween, 'down')).toEqual({
      startLine: 100,
      endLine: 119,
    });
    expect(computeExpandRequestRange(hugeBetween, 'up')).toEqual({
      startLine: 881,
      endLine: 900,
    });
    expect(computeExpandRequestRange(hugeBetween, 'all')).toEqual({
      startLine: 100,
      endLine: 100 + MAX_EXPAND_ALL_LINES - 1,
    });

    const unknownBottom = {
      kind: 'bottom' as const,
      hunkIndex: 0,
      startLine: 50,
      endLine: null,
      hiddenCount: null,
    };
    expect(computeExpandRequestRange(unknownBottom, 'down')).toEqual({
      startLine: 50,
      endLine: 69,
    });
  });

  it('merges top, between, and bottom context lines and automatically merges adjacent hunks when gap reaches 0', () => {
    const hunks = makeTwoHunkModified();

    // Expand top lines 6..9 (non-zero offset test too: hunk 0 has offset 0 at top)
    const afterTop = mergeExpandedContextLines(hunks, {
      gapKind: 'top',
      hunkIndex: 0,
      direction: 'up',
      startLine: 6,
      lines: ['line 6', 'line 7', 'line 8', 'line 9'],
      fileStatus: 'modified',
    });
    expect(afterTop[0]!.newStart).toBe(6);
    expect(afterTop[0]!.oldStart).toBe(6);
    expect(afterTop[0]!.lines[0]).toEqual({
      type: 'context',
      content: 'line 6',
      oldLine: 6,
      newLine: 6,
    });

    // Expand between down 20 lines (15..34) -> still leaves 5 lines (35..39)
    const afterBetweenDown = mergeExpandedContextLines(afterTop, {
      gapKind: 'between',
      hunkIndex: 0,
      direction: 'down',
      startLine: 15,
      lines: Array.from({ length: 20 }, (_, i) => `line ${15 + i}`),
      fileStatus: 'modified',
    });
    expect(afterBetweenDown).toHaveLength(2);
    // Hunk 0 had oldEnd=13, newEnd=14 (offset -1), so newLine 15 gets oldLine 14!
    const line15 = afterBetweenDown[0]!.lines.find((l) => l.newLine === 15);
    expect(line15).toEqual({ type: 'context', content: 'line 15', oldLine: 14, newLine: 15 });

    // Expand remaining 5 lines (35..39) up into hunk 1 -> gap hits 0 and hunks merge!
    const afterMerge = mergeExpandedContextLines(afterBetweenDown, {
      gapKind: 'between',
      hunkIndex: 0,
      direction: 'up',
      startLine: 35,
      lines: ['line 35', 'line 36', 'line 37', 'line 38', 'line 39'],
      fileStatus: 'modified',
    });
    expect(afterMerge).toHaveLength(1);
    expect(afterMerge[0]!.newStart).toBe(6);
    expect(afterMerge[0]!.lines[afterMerge[0]!.lines.length - 1]!.newLine).toBe(43);
    expect(afterMerge[0]!.header).toMatch(/^@@ -6,\d+ \+6,\d+ @@/);

    // Expand bottom lines 44..45
    const afterBottom = mergeExpandedContextLines(afterMerge, {
      gapKind: 'bottom',
      hunkIndex: 0,
      direction: 'down',
      startLine: 44,
      lines: ['line 44', 'line 45'],
      fileStatus: 'modified',
    });
    const lastLine = afterBottom[0]!.lines[afterBottom[0]!.lines.length - 1]!;
    // At end of merged hunk, oldEnd=41, newEnd=43 -> offset -2 -> newLine 44 has oldLine 42
    expect(lastLine).toEqual({
      type: 'context',
      content: 'line 45',
      oldLine: 43,
      newLine: 45,
    });
  });

  it('omits oldLine when negative offset computes < 1 on top expansion and handles added/deleted files', () => {
    const offsetHunk: ParsedDiffHunk[] = [
      {
        header: '@@ -2,2 +5,2 @@',
        oldStart: 2,
        oldLines: 2,
        newStart: 5,
        newLines: 2,
        lines: [
          { type: 'context', content: 'line 5', oldLine: 2, newLine: 5 },
          { type: 'context', content: 'line 6', oldLine: 3, newLine: 6 },
        ],
      },
    ];

    const expanded = mergeExpandedContextLines(offsetHunk, {
      gapKind: 'top',
      hunkIndex: 0,
      direction: 'up',
      startLine: 1,
      lines: ['l1', 'l2', 'l3', 'l4'],
      fileStatus: 'modified',
    });
    expect(expanded[0]!.lines.slice(0, 4)).toEqual([
      { type: 'context', content: 'l1', newLine: 1 },
      { type: 'context', content: 'l2', newLine: 2 },
      { type: 'context', content: 'l3', newLine: 3 },
      { type: 'context', content: 'l4', oldLine: 1, newLine: 4 },
    ]);
    expect(expanded[0]!.lines.filter((l) => l.oldLine === 1)).toHaveLength(1);
    expect(expanded[0]!.header).toBe('@@ -1,3 +1,6 @@');

    const addedHunk: ParsedDiffHunk[] = [
      {
        header: '@@ -0,0 +5,2 @@',
        oldStart: 0,
        oldLines: 0,
        newStart: 5,
        newLines: 2,
        lines: [
          { type: 'add', content: 'five', newLine: 5 },
          { type: 'add', content: 'six', newLine: 6 },
        ],
      },
    ];
    const addedExpanded = mergeExpandedContextLines(addedHunk, {
      gapKind: 'top',
      hunkIndex: 0,
      direction: 'up',
      startLine: 3,
      lines: ['three', 'four'],
      fileStatus: 'added',
    });
    expect(addedExpanded[0]!.lines[0]).toEqual({
      type: 'context',
      content: 'three',
      newLine: 3,
    });
    expect(addedExpanded[0]!.oldStart).toBe(0);
    expect(addedExpanded[0]!.oldLines).toBe(0);

    const deletedHunk: ParsedDiffHunk[] = [
      {
        header: '@@ -5,2 +0,0 @@',
        oldStart: 5,
        oldLines: 2,
        newStart: 0,
        newLines: 0,
        lines: [
          { type: 'del', content: 'five', oldLine: 5 },
          { type: 'del', content: 'six', oldLine: 6 },
        ],
      },
    ];
    const deletedExpanded = mergeExpandedContextLines(deletedHunk, {
      gapKind: 'top',
      hunkIndex: 0,
      direction: 'up',
      startLine: 3,
      lines: ['three', 'four'],
      fileStatus: 'deleted',
    });
    expect(deletedExpanded[0]!.lines[0]).toEqual({
      type: 'context',
      content: 'three',
      oldLine: 3,
    });
    expect(deletedExpanded[0]!.newStart).toBe(0);
    expect(deletedExpanded[0]!.newLines).toBe(0);
  });

  it('handles zero-context pure deletion hunks (@@ -10,2 +9,0 @@) accurately', () => {
    const pureDeletion: ParsedDiffHunk[] = [
      {
        header: '@@ -10,2 +9,0 @@',
        oldStart: 10,
        oldLines: 2,
        newStart: 9,
        newLines: 0,
        lines: [
          { type: 'del', content: 'deleted 10', oldLine: 10 },
          { type: 'del', content: 'deleted 11', oldLine: 11 },
        ],
      },
    ];

    expect(computeHunkBounds(pureDeletion[0]!)).toEqual({
      oldStart: 10,
      oldEnd: 11,
      newStart: 10,
      newEnd: 9,
    });

    expect(computeContextGaps(pureDeletion, { fileStatus: 'modified', totalLines: 15 })).toEqual([
      { kind: 'top', hunkIndex: 0, startLine: 1, endLine: 9, hiddenCount: 9 },
      { kind: 'bottom', hunkIndex: 0, startLine: 10, endLine: 15, hiddenCount: 6 },
    ]);
    expect(computeContextGaps(pureDeletion, { fileStatus: 'modified', totalLines: 9 })).toEqual([
      { kind: 'top', hunkIndex: 0, startLine: 1, endLine: 9, hiddenCount: 9 },
    ]);

    const expandedTop = mergeExpandedContextLines(pureDeletion, {
      gapKind: 'top',
      hunkIndex: 0,
      direction: 'up',
      startLine: 8,
      lines: ['line 8', 'line 9'],
      fileStatus: 'modified',
    });
    expect(expandedTop[0]!.lines.slice(0, 2)).toEqual([
      { type: 'context', content: 'line 8', oldLine: 8, newLine: 8 },
      { type: 'context', content: 'line 9', oldLine: 9, newLine: 9 },
    ]);
    expect(expandedTop[0]!.header).toBe('@@ -8,4 +8,2 @@');

    const expandedBottom = mergeExpandedContextLines(pureDeletion, {
      gapKind: 'bottom',
      hunkIndex: 0,
      direction: 'down',
      startLine: 10,
      lines: ['line 10', 'line 11'],
      fileStatus: 'modified',
    });
    expect(expandedBottom[0]!.lines.slice(2)).toEqual([
      { type: 'context', content: 'line 10', oldLine: 12, newLine: 10 },
      { type: 'context', content: 'line 11', oldLine: 13, newLine: 11 },
    ]);
    expect(expandedBottom[0]!.header).toBe('@@ -10,4 +10,2 @@');
  });

  it('handles zero-context pure insertion hunks (@@ -9,0 +10,2 @@) accurately', () => {
    const pureInsertion: ParsedDiffHunk[] = [
      {
        header: '@@ -9,0 +10,2 @@',
        oldStart: 9,
        oldLines: 0,
        newStart: 10,
        newLines: 2,
        lines: [
          { type: 'add', content: 'inserted 10', newLine: 10 },
          { type: 'add', content: 'inserted 11', newLine: 11 },
        ],
      },
    ];

    expect(computeHunkBounds(pureInsertion[0]!)).toEqual({
      oldStart: 10,
      oldEnd: 9,
      newStart: 10,
      newEnd: 11,
    });

    expect(computeContextGaps(pureInsertion, { fileStatus: 'modified', totalLines: 15 })).toEqual([
      { kind: 'top', hunkIndex: 0, startLine: 1, endLine: 9, hiddenCount: 9 },
      { kind: 'bottom', hunkIndex: 0, startLine: 12, endLine: 15, hiddenCount: 4 },
    ]);

    const expandedTop = mergeExpandedContextLines(pureInsertion, {
      gapKind: 'top',
      hunkIndex: 0,
      direction: 'up',
      startLine: 8,
      lines: ['line 8', 'line 9'],
      fileStatus: 'modified',
    });
    expect(expandedTop[0]!.lines.slice(0, 2)).toEqual([
      { type: 'context', content: 'line 8', oldLine: 8, newLine: 8 },
      { type: 'context', content: 'line 9', oldLine: 9, newLine: 9 },
    ]);
    expect(expandedTop[0]!.header).toBe('@@ -8,2 +8,4 @@');

    const expandedBottom = mergeExpandedContextLines(pureInsertion, {
      gapKind: 'bottom',
      hunkIndex: 0,
      direction: 'down',
      startLine: 12,
      lines: ['line 12', 'line 13'],
      fileStatus: 'modified',
    });
    expect(expandedBottom[0]!.lines.slice(2)).toEqual([
      { type: 'context', content: 'line 12', oldLine: 10, newLine: 12 },
      { type: 'context', content: 'line 13', oldLine: 11, newLine: 13 },
    ]);
    expect(expandedBottom[0]!.header).toBe('@@ -10,2 +10,4 @@');
  });

  it('slices text lines accurately with CRLF normalization, trailing newline removal, and validation', () => {
    const res = sliceTextLines('a\r\nb\r\nc\r\n', 2, 10);
    expect(res).toEqual({
      lines: ['b', 'c'],
      startLine: 2,
      endLine: 3,
      totalLines: 3,
    });

    const pastEof = sliceTextLines('one\ntwo\n', 5, 10);
    expect(pastEof).toEqual({
      lines: [],
      startLine: 3,
      endLine: 2,
      totalLines: 2,
    });

    expect(() => sliceTextLines('a\nb', 0, 2)).toThrow(/startLine/i);
    expect(() => sliceTextLines('a\nb', 3, 2)).toThrow(/endLine/i);
    expect(() => sliceTextLines('a\nb', 1, MAX_EXPAND_ALL_LINES + 1)).toThrow(/exceeds maximum/i);
  });
});
