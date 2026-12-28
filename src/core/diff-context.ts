import type {
  CodeFileLinesResult,
  DiffContextGap,
  DiffExpandDirection,
  DiffFileStatus,
  DiffLine,
  ParsedDiffHunk,
} from './types.js';

export const DEFAULT_EXPAND_CHUNK_LINES = 20;
export const MAX_EXPAND_ALL_LINES = 500;

export interface HunkBounds {
  oldStart: number;
  oldEnd: number;
  newStart: number;
  newEnd: number;
}

export interface ComputeContextGapsOptions {
  fileStatus: DiffFileStatus;
  totalLines?: number;
  reachedEof?: boolean;
}

export interface MergeExpandedContextParams {
  gapKind: DiffContextGap['kind'];
  hunkIndex: number;
  direction: DiffExpandDirection;
  startLine: number;
  lines: string[];
  fileStatus: DiffFileStatus;
  fileHunks?: ParsedDiffHunk[];
}

/**
 * Computes exact 1-indexed start and end line bounds for both sides of a diff hunk,
 * inspecting line records first and falling back to hunk header counts if empty.
 */
export function computeHunkBounds(hunk: ParsedDiffHunk): HunkBounds {
  let oldStart: number | undefined;
  let oldEnd: number | undefined;
  let newStart: number | undefined;
  let newEnd: number | undefined;

  for (const line of hunk.lines) {
    if (line.oldLine !== undefined) {
      if (oldStart === undefined || line.oldLine < oldStart) {
        oldStart = line.oldLine;
      }
      if (oldEnd === undefined || line.oldLine > oldEnd) {
        oldEnd = line.oldLine;
      }
    }
    if (line.newLine !== undefined) {
      if (newStart === undefined || line.newLine < newStart) {
        newStart = line.newLine;
      }
      if (newEnd === undefined || line.newLine > newEnd) {
        newEnd = line.newLine;
      }
    }
  }

  const resolvedOldStart =
    oldStart ?? (hunk.oldLines > 0 ? hunk.oldStart : hunk.oldStart + 1);
  const resolvedOldEnd =
    oldEnd ?? (hunk.oldLines > 0 ? hunk.oldStart + hunk.oldLines - 1 : hunk.oldStart);
  const resolvedNewStart =
    newStart ?? (hunk.newLines > 0 ? hunk.newStart : hunk.newStart + 1);
  const resolvedNewEnd =
    newEnd ?? (hunk.newLines > 0 ? hunk.newStart + hunk.newLines - 1 : hunk.newStart);

  return {
    oldStart: resolvedOldStart,
    oldEnd: resolvedOldEnd,
    newStart: resolvedNewStart,
    newEnd: resolvedNewEnd,
  };
}

function getActiveBounds(
  hunk: ParsedDiffHunk,
  fileStatus: DiffFileStatus,
): { start: number; end: number } {
  const bounds = computeHunkBounds(hunk);
  return fileStatus === 'deleted'
    ? { start: bounds.oldStart, end: bounds.oldEnd }
    : { start: bounds.newStart, end: bounds.newEnd };
}

/**
 * Computes expandable context gaps above, between, and below a file's diff hunks.
 */
export function computeContextGaps(
  hunks: ParsedDiffHunk[],
  options: ComputeContextGapsOptions,
): DiffContextGap[] {
  if (hunks.length === 0) {
    return [];
  }

  const gaps: DiffContextGap[] = [];
  const first = getActiveBounds(hunks[0]!, options.fileStatus);
  if (first.start > 1) {
    const hiddenCount = first.start - 1;
    gaps.push({
      kind: 'top',
      hunkIndex: 0,
      startLine: 1,
      endLine: first.start - 1,
      hiddenCount,
    });
  }

  for (let i = 0; i < hunks.length - 1; i++) {
    const prev = getActiveBounds(hunks[i]!, options.fileStatus);
    const next = getActiveBounds(hunks[i + 1]!, options.fileStatus);
    const hiddenCount = next.start - prev.end - 1;
    if (hiddenCount > 0) {
      gaps.push({
        kind: 'between',
        hunkIndex: i,
        startLine: prev.end + 1,
        endLine: next.start - 1,
        hiddenCount,
      });
    }
  }

  const last = getActiveBounds(hunks[hunks.length - 1]!, options.fileStatus);
  if (!options.reachedEof && (options.totalLines === undefined || last.end < options.totalLines)) {
    const endLine = options.totalLines !== undefined ? options.totalLines : null;
    const hiddenCount = options.totalLines !== undefined ? options.totalLines - last.end : null;
    gaps.push({
      kind: 'bottom',
      hunkIndex: hunks.length - 1,
      startLine: last.end + 1,
      endLine,
      hiddenCount,
    });
  }

  return gaps;
}

/**
 * Computes the inclusive 1-indexed line range to fetch for expanding a gap.
 */
export function computeExpandRequestRange(
  gap: DiffContextGap,
  direction: DiffExpandDirection,
  chunkSize = DEFAULT_EXPAND_CHUNK_LINES,
): { startLine: number; endLine: number } {
  const normalizedChunk = Number.isFinite(chunkSize)
    ? Math.floor(chunkSize)
    : DEFAULT_EXPAND_CHUNK_LINES;
  const safeChunk = Math.max(1, Math.min(MAX_EXPAND_ALL_LINES, normalizedChunk));

  if (direction === 'up') {
    if (gap.endLine === null) {
      return {
        startLine: gap.startLine,
        endLine: gap.startLine + safeChunk - 1,
      };
    }
    return {
      startLine: Math.max(gap.startLine, gap.endLine - safeChunk + 1),
      endLine: gap.endLine,
    };
  }

  if (direction === 'down') {
    const rawEnd = gap.startLine + safeChunk - 1;
    return {
      startLine: gap.startLine,
      endLine: gap.endLine !== null ? Math.min(gap.endLine, rawEnd) : rawEnd,
    };
  }

  if (gap.kind === 'top' && gap.endLine !== null) {
    return {
      startLine: Math.max(gap.startLine, gap.endLine - MAX_EXPAND_ALL_LINES + 1),
      endLine: gap.endLine,
    };
  }

  const maxEnd = gap.startLine + MAX_EXPAND_ALL_LINES - 1;
  return {
    startLine: gap.startLine,
    endLine: gap.endLine !== null ? Math.min(gap.endLine, maxEnd) : maxEnd,
  };
}

function getHunkHeaderSuffix(header: string): string {
  const idx = header.indexOf(' @@');
  return idx !== -1 ? header.slice(idx + 3) : '';
}

function recomputeHunkMeta(
  hunk: ParsedDiffHunk,
  headerSource: string,
  fileStatus: DiffFileStatus,
): void {
  const oldLines =
    fileStatus === 'added'
      ? 0
      : hunk.lines.filter((l) => l.type !== 'add' && (l.type === 'del' || l.oldLine !== undefined))
          .length;
  const newLines =
    fileStatus === 'deleted'
      ? 0
      : hunk.lines.filter((l) => l.type !== 'del' && (l.type === 'add' || l.newLine !== undefined))
          .length;
  const firstOld = hunk.lines.find((l) => l.oldLine !== undefined)?.oldLine;
  const firstNew = hunk.lines.find((l) => l.newLine !== undefined)?.newLine;

  hunk.oldStart = fileStatus === 'added' ? 0 : (firstOld ?? hunk.oldStart);
  hunk.oldLines = oldLines;
  hunk.newStart = fileStatus === 'deleted' ? 0 : (firstNew ?? hunk.newStart);
  hunk.newLines = newLines;
  const suffix = getHunkHeaderSuffix(headerSource);
  hunk.header = `@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@${suffix}`;
}

function buildContextLine(
  content: string,
  activeLine: number,
  offset: number,
  fileStatus: DiffFileStatus,
): DiffLine {
  if (fileStatus === 'deleted') {
    return {
      type: 'context',
      content,
      oldLine: Math.max(1, activeLine),
    };
  }
  if (fileStatus === 'added') {
    return {
      type: 'context',
      content,
      newLine: Math.max(1, activeLine),
    };
  }
  const computedOldLine = activeLine + offset;
  return {
    type: 'context',
    content,
    ...(computedOldLine >= 1 ? { oldLine: computedOldLine } : {}),
    newLine: Math.max(1, activeLine),
  };
}

interface IndexedFileHunk {
  activeStart: number;
  activeEnd: number;
  beforeOffset: number;
  afterOffset: number;
}

function buildFileHunkIndex(
  fileHunks: ParsedDiffHunk[],
  fileStatus: DiffFileStatus,
): {
  indexedHunks: IndexedFileHunk[];
  activeLineByNum: Map<number, DiffLine>;
  beforeDelsByLine: Map<number, DiffLine[]>;
  afterDelsByLine: Map<number, DiffLine[]>;
} {
  const useOld = fileStatus === 'deleted';
  const indexedHunks: IndexedFileHunk[] = [];
  const activeLineByNum = new Map<number, DiffLine>();
  const beforeDelsByLine = new Map<number, DiffLine[]>();
  const afterDelsByLine = new Map<number, DiffLine[]>();

  const pushDel = (map: Map<number, DiffLine[]>, key: number, line: DiffLine) => {
    let list = map.get(key);
    if (!list) {
      list = [];
      map.set(key, list);
    }
    list.push(structuredClone(line));
  };

  for (const hunk of fileHunks) {
    const bounds = computeHunkBounds(hunk);
    const activeStart = useOld ? bounds.oldStart : bounds.newStart;
    const activeEnd = useOld ? bounds.oldEnd : bounds.newEnd;

    const beforeOffset =
      hunk.oldLines === 0
        ? hunk.oldStart - (hunk.newStart - 1)
        : hunk.newLines === 0
          ? hunk.oldStart - 1 - hunk.newStart
          : hunk.oldStart - hunk.newStart;
    const afterOffset =
      hunk.oldLines === 0
        ? hunk.oldStart + 1 - (hunk.newStart + hunk.newLines)
        : hunk.newLines === 0
          ? hunk.oldStart + hunk.oldLines - (hunk.newStart + 1)
          : hunk.oldStart + hunk.oldLines - (hunk.newStart + hunk.newLines);

    indexedHunks.push({ activeStart, activeEnd, beforeOffset, afterOffset });

    if (useOld) {
      for (const line of hunk.lines) {
        if (line.oldLine !== undefined && !activeLineByNum.has(line.oldLine)) {
          activeLineByNum.set(line.oldLine, structuredClone(line));
        }
      }
      continue;
    }

    let lastNewLine: number | undefined;
    for (const line of hunk.lines) {
      if (line.newLine !== undefined) {
        lastNewLine = line.newLine;
      }
    }

    if (lastNewLine === undefined) {
      for (const line of hunk.lines) {
        if (line.type === 'del') {
          if (hunk.newStart === 0) {
            pushDel(beforeDelsByLine, 1, line);
          } else {
            pushDel(afterDelsByLine, hunk.newStart, line);
          }
        }
      }
      continue;
    }

    const nextNewLineAt = new Array<number | undefined>(hunk.lines.length);
    let nextNew: number | undefined;
    for (let i = hunk.lines.length - 1; i >= 0; i--) {
      const line = hunk.lines[i]!;
      if (line.newLine !== undefined) {
        nextNew = line.newLine;
      }
      nextNewLineAt[i] = nextNew;
    }

    for (let i = 0; i < hunk.lines.length; i++) {
      const line = hunk.lines[i]!;
      if (line.type === 'del') {
        const anchor = nextNewLineAt[i];
        if (anchor !== undefined) {
          pushDel(beforeDelsByLine, anchor, line);
        } else {
          pushDel(afterDelsByLine, lastNewLine, line);
        }
      } else if (line.newLine !== undefined && !activeLineByNum.has(line.newLine)) {
        activeLineByNum.set(line.newLine, structuredClone(line));
      }
    }
  }

  indexedHunks.sort((a, b) => a.activeStart - b.activeStart || a.activeEnd - b.activeEnd);

  return {
    indexedHunks,
    activeLineByNum,
    beforeDelsByLine,
    afterDelsByLine,
  };
}

function activeLineNumber(line: DiffLine, useOld: boolean): number | undefined {
  return useOld ? line.oldLine : line.newLine;
}

/**
 * Merges fetched context lines into the appropriate hunk, updates hunk headers and
 * line counts, and merges adjacent hunks whenever their gap reaches 0 lines.
 */
export function mergeExpandedContextLines(
  hunks: ParsedDiffHunk[],
  params: MergeExpandedContextParams,
): ParsedDiffHunk[] {
  const cloned = structuredClone(hunks);
  if (cloned.length === 0 || params.lines.length === 0) {
    return cloned;
  }

  const useOld = params.fileStatus === 'deleted';
  const prepend =
    params.gapKind === 'top' || (params.gapKind === 'between' && params.direction === 'up');
  const targetIndex =
    params.gapKind === 'top'
      ? 0
      : params.gapKind === 'bottom'
        ? cloned.length - 1
        : params.direction === 'up'
          ? params.hunkIndex + 1
          : params.hunkIndex;

  const target = cloned[targetIndex];
  if (!target) {
    return cloned;
  }

  const bounds = computeHunkBounds(target);
  const fallbackOffset = prepend
    ? bounds.oldStart - bounds.newStart
    : bounds.oldEnd - bounds.newEnd;
  const targetActive = getActiveBounds(target, params.fileStatus);

  const fetchedStart = params.startLine;
  const fetchedEnd = params.startLine + params.lines.length - 1;
  const isContiguous =
    target.lines.length === 0 ||
    (prepend
      ? fetchedEnd >= targetActive.start - 1
      : fetchedStart <= targetActive.end + 1);

  const minAllowed =
    target.lines.length === 0
      ? 1
      : prepend
        ? targetIndex > 0
          ? getActiveBounds(cloned[targetIndex - 1]!, params.fileStatus).end + 1
          : 1
        : targetActive.end + 1;
  const maxAllowed =
    target.lines.length === 0
      ? Number.POSITIVE_INFINITY
      : prepend
        ? targetActive.start - 1
        : targetIndex < cloned.length - 1
          ? getActiveBounds(cloned[targetIndex + 1]!, params.fileStatus).start - 1
          : Number.POSITIVE_INFINITY;

  const clippedEntries: Array<{ ln: number; content: string }> = [];
  for (let i = 0; i < params.lines.length; i++) {
    const ln = params.startLine + i;
    if (ln >= minAllowed && ln <= maxAllowed) {
      clippedEntries.push({ ln, content: params.lines[i]! });
    }
  }

  if (clippedEntries.length === 0) {
    return cloned;
  }

  let nonOverlapping: DiffLine[];

  if (params.fileHunks && params.fileHunks.length > 0) {
    const { indexedHunks, activeLineByNum, beforeDelsByLine, afterDelsByLine } =
      buildFileHunkIndex(params.fileHunks, params.fileStatus);

    const existingDelOldLines = new Set<number>();
    for (const hunk of cloned) {
      for (const line of hunk.lines) {
        if (line.type === 'del' && line.oldLine !== undefined) {
          existingDelOldLines.add(line.oldLine);
        }
      }
    }

    const getContextOffsetAtLine = (ln: number): number => {
      let lastBefore: IndexedFileHunk | undefined;
      for (const ih of indexedHunks) {
        if (ih.activeEnd < ln) {
          lastBefore = ih;
        }
      }
      if (lastBefore) {
        return lastBefore.afterOffset;
      }
      const firstAfter = indexedHunks.find((ih) => ih.activeStart > ln);
      if (firstAfter) {
        return firstAfter.beforeOffset;
      }
      return fallbackOffset;
    };

    const builtLines: DiffLine[] = [];
    const emitDels = (dels: DiffLine[] | undefined) => {
      if (!dels) return;
      for (const delLine of dels) {
        if (delLine.oldLine !== undefined) {
          if (existingDelOldLines.has(delLine.oldLine)) {
            continue;
          }
          existingDelOldLines.add(delLine.oldLine);
        }
        builtLines.push(structuredClone(delLine));
      }
    };

    if (!useOld && isContiguous && !prepend && target.lines.length > 0) {
      emitDels(afterDelsByLine.get(targetActive.end));
    }

    for (const entry of clippedEntries) {
      if (!useOld) {
        emitDels(beforeDelsByLine.get(entry.ln));
      }
      const matchedLine = activeLineByNum.get(entry.ln);
      if (matchedLine) {
        builtLines.push(structuredClone(matchedLine));
      } else {
        builtLines.push(
          buildContextLine(
            entry.content,
            entry.ln,
            getContextOffsetAtLine(entry.ln),
            params.fileStatus,
          ),
        );
      }
      if (!useOld) {
        emitDels(afterDelsByLine.get(entry.ln));
      }
    }

    if (!useOld && isContiguous && prepend && target.lines.length > 0) {
      emitDels(beforeDelsByLine.get(targetActive.start));
    }

    nonOverlapping = builtLines;
  } else {
    nonOverlapping = clippedEntries.map((entry) =>
      buildContextLine(entry.content, entry.ln, fallbackOffset, params.fileStatus),
    );
  }

  if (nonOverlapping.length === 0) {
    return cloned;
  }

  if (isContiguous) {
    target.lines = prepend
      ? [...nonOverlapping, ...target.lines]
      : [...target.lines, ...nonOverlapping];
    recomputeHunkMeta(target, target.header, params.fileStatus);
  } else {
    const newHunk: ParsedDiffHunk = {
      header: '',
      oldStart: 0,
      oldLines: 0,
      newStart: 0,
      newLines: 0,
      lines: nonOverlapping,
    };
    recomputeHunkMeta(newHunk, '', params.fileStatus);
    const insertAt = prepend ? targetIndex : targetIndex + 1;
    cloned.splice(insertAt, 0, newHunk);
  }

  const merged: ParsedDiffHunk[] = [];
  for (const hunk of cloned) {
    const prev = merged[merged.length - 1];
    if (prev) {
      const prevActive = getActiveBounds(prev, params.fileStatus);
      const nextActive = getActiveBounds(hunk, params.fileStatus);
      if (nextActive.start - prevActive.end - 1 <= 0) {
        const prevDelOldLines = new Set<number>();
        for (const line of prev.lines) {
          if (line.type === 'del' && line.oldLine !== undefined) {
            prevDelOldLines.add(line.oldLine);
          }
        }
        const trailingLines = hunk.lines.filter((line) => {
          const ln = activeLineNumber(line, useOld);
          if (ln === undefined) {
            return line.oldLine === undefined || !prevDelOldLines.has(line.oldLine);
          }
          return ln > prevActive.end;
        });
        prev.lines = [...prev.lines, ...trailingLines];
        recomputeHunkMeta(prev, prev.header, params.fileStatus);
        continue;
      }
    }
    merged.push(hunk);
  }

  return merged;
}

/**
 * Validates line bounds and slices 1-indexed lines from raw file text.
 */
export function sliceTextLines(
  rawText: string,
  startLine: number,
  endLine: number,
): CodeFileLinesResult {
  if (!Number.isInteger(startLine) || startLine < 1) {
    throw new Error(`Invalid startLine (${startLine}): must be a positive integer.`);
  }
  if (!Number.isInteger(endLine) || endLine < startLine) {
    throw new Error(`Invalid endLine (${endLine}): must be >= startLine (${startLine}).`);
  }
  if (endLine - startLine + 1 > MAX_EXPAND_ALL_LINES) {
    throw new Error(
      `Requested line range (${startLine}-${endLine}) exceeds maximum of ${MAX_EXPAND_ALL_LINES} lines.`,
    );
  }

  const normalized = rawText.replace(/\r\n/g, '\n');
  const allLines = normalized === '' ? [] : normalized.split('\n');
  if (allLines.length > 0 && allLines[allLines.length - 1] === '') {
    allLines.pop();
  }

  const totalLines = allLines.length;
  const clampedStart = Math.min(startLine, totalLines + 1);
  const clampedEnd = Math.min(endLine, totalLines);
  const lines = clampedEnd >= clampedStart ? allLines.slice(clampedStart - 1, clampedEnd) : [];

  return {
    lines,
    startLine: clampedStart,
    endLine: clampedEnd,
    totalLines,
  };
}
