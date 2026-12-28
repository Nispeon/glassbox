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

    const hugeTop = {
      kind: 'top' as const,
      hunkIndex: 0,
      startLine: 1,
      endLine: 720,
      hiddenCount: 720,
    };
    expect(computeExpandRequestRange(hugeTop, 'all')).toEqual({
      startLine: 720 - MAX_EXPAND_ALL_LINES + 1,
      endLine: 720,
    });
    expect(computeExpandRequestRange(hugeTop, 'up', 9999)).toEqual({
      startLine: 720 - MAX_EXPAND_ALL_LINES + 1,
      endLine: 720,
    });
    expect(computeExpandRequestRange(hugeBetween, 'down', 9999)).toEqual({
      startLine: 100,
      endLine: 100 + MAX_EXPAND_ALL_LINES - 1,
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

  it('preserves other hunks add/del lines, trailing deletions, and shifted oldLine numbers when expanding a partial-file card', () => {
    // Full file diff has 2 hunks:
    // Hunk 0 (lines 5..9 new): 2 dels, 3 adds (net +1 shift after line 9), including trailing del after line 9
    // Hunk 1 (lines 20..22 new): 1 add (net +2 shift after line 22)
    const fileHunks: ParsedDiffHunk[] = [
      {
        header: '@@ -5,4 +5,5 @@',
        oldStart: 5,
        oldLines: 4,
        newStart: 5,
        newLines: 5,
        lines: [
          { type: 'context', content: 'line 5', oldLine: 5, newLine: 5 },
          { type: 'del', content: 'old 6', oldLine: 6 },
          { type: 'add', content: 'new 6', newLine: 6 },
          { type: 'add', content: 'new 7', newLine: 7 },
          { type: 'add', content: 'new 8', newLine: 8 },
          { type: 'context', content: 'line 9', oldLine: 7, newLine: 9 },
          { type: 'del', content: 'trailing old 8', oldLine: 8 },
        ],
      },
      {
        header: '@@ -19,2 +20,3 @@',
        oldStart: 19,
        oldLines: 2,
        newStart: 20,
        newLines: 3,
        lines: [
          { type: 'context', content: 'line 20', oldLine: 19, newLine: 20 },
          { type: 'add', content: 'added 21', newLine: 21 },
          { type: 'context', content: 'line 22', oldLine: 20, newLine: 22 },
        ],
      },
    ];

    // Stop card only shows Hunk 1 (lines 20..22). Expanding UP across Hunk 0 (1..19):
    const stopCardOnlyHunk1: ParsedDiffHunk[] = [structuredClone(fileHunks[1]!)];
    const newFileLines = Array.from({ length: 22 }, (_, i) => `line ${i + 1}`);
    newFileLines[5] = 'new 6';
    newFileLines[6] = 'new 7';
    newFileLines[7] = 'new 8';
    newFileLines[20] = 'added 21';

    // Multi-step upward expansion: first cross lines 9..19 (partially entering Hunk 0), then 1..8
    const step1 = mergeExpandedContextLines(stopCardOnlyHunk1, {
      gapKind: 'top',
      hunkIndex: 0,
      direction: 'up',
      startLine: 9,
      lines: newFileLines.slice(8, 19),
      fileStatus: 'modified',
      fileHunks,
    });
    expect(step1).toHaveLength(1);
    expect(step1[0]!.lines).toContainEqual({
      type: 'del',
      content: 'trailing old 8',
      oldLine: 8,
    });
    expect(step1[0]!.lines.find((l) => l.newLine === 10)).toEqual({
      type: 'context',
      content: 'line 10',
      oldLine: 9,
      newLine: 10,
    });

    const step2 = mergeExpandedContextLines(step1, {
      gapKind: 'top',
      hunkIndex: 0,
      direction: 'up',
      startLine: 1,
      lines: newFileLines.slice(0, 8),
      fileStatus: 'modified',
      fileHunks,
    });
    expect(step2[0]!.lines.filter((l) => l.type === 'del' && l.oldLine === 8)).toHaveLength(1);
    expect(step2[0]!.lines.find((l) => l.newLine === 4)).toEqual({
      type: 'context',
      content: 'line 4',
      oldLine: 4,
      newLine: 4,
    });
    expect(step2[0]!.lines).toContainEqual({ type: 'del', content: 'old 6', oldLine: 6 });
    expect(step2[0]!.lines).toContainEqual({ type: 'add', content: 'new 6', newLine: 6 });
    expect(step2[0]!.lines).toContainEqual({ type: 'add', content: 'new 7', newLine: 7 });
    expect(step2[0]!.lines).toContainEqual({ type: 'add', content: 'new 8', newLine: 8 });

    // Expanding DOWN from Hunk 0 (lines 5..9) across Hunk 1 (lines 20..22):
    const stopCardOnlyHunk0: ParsedDiffHunk[] = [structuredClone(fileHunks[0]!)];
    const downAcross = mergeExpandedContextLines(stopCardOnlyHunk0, {
      gapKind: 'bottom',
      hunkIndex: 0,
      direction: 'down',
      startLine: 10,
      lines: newFileLines.slice(9, 22),
      fileStatus: 'modified',
      fileHunks,
    });
    expect(downAcross[0]!.lines.find((l) => l.newLine === 21)).toEqual({
      type: 'add',
      content: 'added 21',
      newLine: 21,
    });
    expect(downAcross[0]!.lines.find((l) => l.newLine === 22)).toEqual({
      type: 'context',
      content: 'line 22',
      oldLine: 20,
      newLine: 22,
    });
  });

  it('crosses pure-deletion and added-file hunks accurately without duplicating deletions', () => {
    const fileHunksWithPureDels: ParsedDiffHunk[] = [
      {
        header: '@@ -1,2 +0,0 @@',
        oldStart: 1,
        oldLines: 2,
        newStart: 0,
        newLines: 0,
        lines: [
          { type: 'del', content: 'top del 1', oldLine: 1 },
          { type: 'del', content: 'top del 2', oldLine: 2 },
        ],
      },
      {
        header: '@@ -6,1 +3,0 @@',
        oldStart: 6,
        oldLines: 1,
        newStart: 3,
        newLines: 0,
        lines: [{ type: 'del', content: 'mid del 6', oldLine: 6 }],
      },
      {
        header: '@@ -10,2 +7,2 @@',
        oldStart: 10,
        oldLines: 2,
        newStart: 7,
        newLines: 2,
        lines: [
          { type: 'context', content: 'line 7', oldLine: 10, newLine: 7 },
          { type: 'add', content: 'added 8', newLine: 8 },
        ],
      },
    ];

    const expanded = mergeExpandedContextLines([structuredClone(fileHunksWithPureDels[2]!)], {
      gapKind: 'top',
      hunkIndex: 0,
      direction: 'up',
      startLine: 1,
      lines: ['line 1', 'line 2', 'line 3', 'line 4', 'line 5', 'line 6'],
      fileStatus: 'modified',
      fileHunks: fileHunksWithPureDels,
    });

    expect(expanded[0]!.lines.slice(0, 6)).toEqual([
      { type: 'del', content: 'top del 1', oldLine: 1 },
      { type: 'del', content: 'top del 2', oldLine: 2 },
      { type: 'context', content: 'line 1', oldLine: 3, newLine: 1 },
      { type: 'context', content: 'line 2', oldLine: 4, newLine: 2 },
      { type: 'context', content: 'line 3', oldLine: 5, newLine: 3 },
      { type: 'del', content: 'mid del 6', oldLine: 6 },
    ]);
    // After mid del 6 (old 6 at newStart=3): afterOffset = (6+1)-(3+1) = +3 -> newLine 4 gets oldLine 7
    expect(expanded[0]!.lines[6]).toEqual({
      type: 'context',
      content: 'line 4',
      oldLine: 7,
      newLine: 4,
    });

    // Added file crossing emits 'add' lines from fileHunks
    const addedFileHunks: ParsedDiffHunk[] = [
      {
        header: '@@ -0,0 +1,5 @@',
        oldStart: 0,
        oldLines: 0,
        newStart: 1,
        newLines: 5,
        lines: [
          { type: 'add', content: 'a1', newLine: 1 },
          { type: 'add', content: 'a2', newLine: 2 },
          { type: 'add', content: 'a3', newLine: 3 },
          { type: 'add', content: 'a4', newLine: 4 },
          { type: 'add', content: 'a5', newLine: 5 },
        ],
      },
    ];
    const partialAdded: ParsedDiffHunk[] = [
      {
        header: '@@ -0,0 +4,2 @@',
        oldStart: 0,
        oldLines: 0,
        newStart: 4,
        newLines: 2,
        lines: [
          { type: 'add', content: 'a4', newLine: 4 },
          { type: 'add', content: 'a5', newLine: 5 },
        ],
      },
    ];
    const expandedAdded = mergeExpandedContextLines(partialAdded, {
      gapKind: 'top',
      hunkIndex: 0,
      direction: 'up',
      startLine: 1,
      lines: ['a1', 'a2', 'a3'],
      fileStatus: 'added',
      fileHunks: addedFileHunks,
    });
    expect(expandedAdded[0]!.lines.slice(0, 3)).toEqual([
      { type: 'add', content: 'a1', newLine: 1 },
      { type: 'add', content: 'a2', newLine: 2 },
      { type: 'add', content: 'a3', newLine: 3 },
    ]);
  });

  it('keeps remaining gap intact when a shrunken file returns a non-contiguous slice during upward between expansion', () => {
    const hunks = makeTwoHunkModified(); // hunk 0: 10..14, hunk 1: 40..43

    // Upward between expansion asks for 20..39, but file shrank to 35 lines -> returns 20..35
    const result = mergeExpandedContextLines(hunks, {
      gapKind: 'between',
      hunkIndex: 0,
      direction: 'up',
      startLine: 20,
      lines: Array.from({ length: 16 }, (_, i) => `line ${20 + i}`),
      fileStatus: 'modified',
    });

    expect(result).toHaveLength(3);
    expect(computeContextGaps(result, { fileStatus: 'modified', totalLines: 43 })).toEqual([
      { kind: 'top', hunkIndex: 0, startLine: 1, endLine: 9, hiddenCount: 9 },
      { kind: 'between', hunkIndex: 0, startLine: 15, endLine: 19, hiddenCount: 5 },
      { kind: 'between', hunkIndex: 1, startLine: 36, endLine: 39, hiddenCount: 4 },
    ]);
  });
});
