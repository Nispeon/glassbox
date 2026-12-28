import type {
  CodeWalkthroughCoverage,
  CodeWalkthroughPlan,
  DiffFileStatus,
  DiffLine,
  ParsedDiffFile,
  ParsedDiffHunk,
  ResolvedCodeHunk,
  ResolvedCodeStop,
  SideBySideCell,
  SideBySideRow,
} from './types.js';

export interface ResolvedCodeWalkthroughDiff {
  stops: ResolvedCodeStop[];
  uncoveredFiles: ParsedDiffFile[];
  fileHunks?: Record<string, ParsedDiffHunk[]>;
  coverage: CodeWalkthroughCoverage;
}

const HUNK_HEADER_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/;
const DIFF_GIT_RE = /^diff --git (?:"a\/(.+?)"|a\/(\S+)) (?:"b\/(.+?)"|b\/(\S+))$/;

function normalizeDiffPath(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function stripDiffPrefix(raw: string, prefix: 'a/' | 'b/'): string {
  const normalized = normalizeDiffPath(raw);
  return normalized.startsWith(prefix) ? normalized.slice(prefix.length) : normalized;
}

function normalizeRefPath(file: string): string {
  let clean = file.trim();
  if (clean.startsWith('./')) clean = clean.slice(2);
  if (clean.startsWith('a/') || clean.startsWith('b/')) clean = clean.slice(2);
  return clean;
}

function parseHunkHeader(line: string): Omit<ParsedDiffHunk, 'lines'> | null {
  const match = HUNK_HEADER_RE.exec(line);
  if (!match) return null;
  const oldStart = Number.parseInt(match[1]!, 10);
  const oldLines = match[2] !== undefined ? Number.parseInt(match[2], 10) : 1;
  const newStart = Number.parseInt(match[3]!, 10);
  const newLines = match[4] !== undefined ? Number.parseInt(match[4], 10) : 1;
  return {
    header: line,
    oldStart,
    oldLines,
    newStart,
    newLines,
  };
}

/**
 * Parses unified `git diff` text into structured per-file hunks and line records.
 */
export function parseUnifiedDiff(rawDiff: string): ParsedDiffFile[] {
  const normalized = rawDiff.replace(/\r\n/g, '\n');
  if (!normalized.trim()) return [];

  const lines = normalized.split('\n');
  const files: ParsedDiffFile[] = [];

  let currentFile: ParsedDiffFile | null = null;
  let currentHunk: ParsedDiffHunk | null = null;
  let oldCursor = 0;
  let newCursor = 0;

  const finalizeHunk = () => {
    if (currentFile && currentHunk) {
      currentFile.hunks.push(currentHunk);
      currentHunk = null;
    }
  };

  const finalizeFile = () => {
    finalizeHunk();
    if (currentFile) {
      files.push(currentFile);
      currentFile = null;
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;

    if (line.startsWith('diff --git ')) {
      finalizeFile();
      const match = DIFF_GIT_RE.exec(line);
      const aPath = match ? (match[1] ?? match[2] ?? '') : '';
      const bPath = match ? (match[3] ?? match[4] ?? '') : '';
      currentFile = {
        file: bPath !== 'dev/null' && bPath ? bPath : aPath,
        ...(aPath &&
        bPath &&
        aPath !== bPath &&
        aPath !== 'dev/null' &&
        bPath !== 'dev/null'
          ? { oldFile: aPath }
          : {}),
        status: 'modified',
        hunks: [],
      };
      continue;
    }

    if (!currentFile && line.startsWith('--- ')) {
      currentFile = {
        file: '',
        status: 'modified',
        hunks: [],
      };
    }

    if (!currentFile) continue;

    if (currentHunk) {
      if (line.startsWith('@@ ')) {
        finalizeHunk();
      } else if (line.startsWith(' ')) {
        currentHunk.lines.push({
          type: 'context',
          content: line.slice(1),
          oldLine: oldCursor++,
          newLine: newCursor++,
        });
        continue;
      } else if (line.startsWith('-')) {
        currentHunk.lines.push({
          type: 'del',
          content: line.slice(1),
          oldLine: oldCursor++,
        });
        continue;
      } else if (line.startsWith('+')) {
        currentHunk.lines.push({
          type: 'add',
          content: line.slice(1),
          newLine: newCursor++,
        });
        continue;
      } else if (line.startsWith('\\')) {
        // "\ No newline at end of file"
        continue;
      } else if (line === '' && i === lines.length - 1) {
        continue;
      } else if (line === '') {
        // Empty trailing line between hunks or files
        finalizeHunk();
        continue;
      } else {
        finalizeHunk();
      }
    }

    if (line.startsWith('new file mode ')) {
      currentFile.status = 'added';
      delete currentFile.oldFile;
      continue;
    }
    if (line.startsWith('deleted file mode ')) {
      currentFile.status = 'deleted';
      delete currentFile.oldFile;
      continue;
    }
    if (line.startsWith('rename from ')) {
      currentFile.status = 'renamed';
      currentFile.oldFile = normalizeDiffPath(line.slice('rename from '.length));
      continue;
    }
    if (line.startsWith('rename to ')) {
      currentFile.status = 'renamed';
      currentFile.file = normalizeDiffPath(line.slice('rename to '.length));
      continue;
    }
    if (line.startsWith('Binary files ') || line === 'GIT binary patch') {
      currentFile.status = 'binary';
      continue;
    }
    if (line.startsWith('--- ')) {
      const target = line.slice(4).trim();
      if (target === '/dev/null') {
        currentFile.status = 'added';
        delete currentFile.oldFile;
      } else {
        const oldPath = stripDiffPrefix(target, 'a/');
        if (currentFile.status === 'deleted' || !currentFile.file) {
          currentFile.file = oldPath;
        }
        if (currentFile.status === 'renamed' && !currentFile.oldFile) {
          currentFile.oldFile = oldPath;
        }
      }
      continue;
    }
    if (line.startsWith('+++ ')) {
      const target = line.slice(4).trim();
      if (target === '/dev/null') {
        currentFile.status = 'deleted';
        delete currentFile.oldFile;
      } else {
        currentFile.file = stripDiffPrefix(target, 'b/');
      }
      continue;
    }
    if (line.startsWith('@@ ')) {
      const parsedHeader = parseHunkHeader(line);
      if (parsedHeader) {
        currentHunk = { ...parsedHeader, lines: [] };
        oldCursor = parsedHeader.oldStart;
        newCursor = parsedHeader.newStart;
      }
    }
  }

  finalizeFile();
  return files;
}

/**
 * Pairs unified diff lines into aligned side-by-side left/right table rows.
 */
export function buildSideBySideRows(lines: DiffLine[]): SideBySideRow[] {
  const rows: SideBySideRow[] = [];
  let dels: DiffLine[] = [];
  let adds: DiffLine[] = [];

  const flushChanges = () => {
    const count = Math.max(dels.length, adds.length);
    for (let i = 0; i < count; i++) {
      const delLine = dels[i];
      const addLine = adds[i];
      const left: SideBySideCell = delLine
        ? {
            type: 'del',
            content: delLine.content,
            ...(delLine.oldLine !== undefined ? { lineNumber: delLine.oldLine } : {}),
          }
        : { type: 'empty', content: '' };
      const right: SideBySideCell = addLine
        ? {
            type: 'add',
            content: addLine.content,
            ...(addLine.newLine !== undefined ? { lineNumber: addLine.newLine } : {}),
          }
        : { type: 'empty', content: '' };
      rows.push({ left, right });
    }
    dels = [];
    adds = [];
  };

  for (const line of lines) {
    if (line.type === 'context') {
      flushChanges();
      rows.push({
        left: {
          type: 'context',
          content: line.content,
          ...(line.oldLine !== undefined ? { lineNumber: line.oldLine } : {}),
        },
        right: {
          type: 'context',
          content: line.content,
          ...(line.newLine !== undefined ? { lineNumber: line.newLine } : {}),
        },
      });
    } else if (line.type === 'del') {
      if (adds.length > 0) {
        flushChanges();
      }
      dels.push(line);
    } else {
      adds.push(line);
    }
  }

  flushChanges();
  return rows;
}

function parseInlineDiffHunks(inlineDiff: string, file: string): ParsedDiffHunk[] {
  const normalized = inlineDiff.replace(/\r\n/g, '\n');
  if (!normalized.trim()) return [];

  if (normalized.includes('diff --git ') || (/^--- /m.test(normalized) && /^\+\+\+ /m.test(normalized))) {
    const parsed = parseUnifiedDiff(normalized);
    return parsed.flatMap((entry) => entry.hunks);
  }

  const lines = normalized.split('\n');
  if (lines.some((line) => line.startsWith('@@ '))) {
    const synthetic = `--- a/${file}\n+++ b/${file}\n${normalized}`;
    const parsed = parseUnifiedDiff(synthetic);
    return parsed.flatMap((entry) => entry.hunks);
  }

  const diffLines: DiffLine[] = [];
  let oldCursor = 1;
  let newCursor = 1;
  for (const line of lines) {
    if (line.startsWith('-')) {
      diffLines.push({ type: 'del', content: line.slice(1), oldLine: oldCursor++ });
    } else if (line.startsWith('+')) {
      diffLines.push({ type: 'add', content: line.slice(1), newLine: newCursor++ });
    } else if (line.startsWith(' ')) {
      diffLines.push({
        type: 'context',
        content: line.slice(1),
        oldLine: oldCursor++,
        newLine: newCursor++,
      });
    } else if (line.length > 0) {
      diffLines.push({
        type: 'context',
        content: line,
        oldLine: oldCursor++,
        newLine: newCursor++,
      });
    }
  }

  if (diffLines.length === 0) return [];

  const oldLines = diffLines.filter((l) => l.type !== 'add').length;
  const newLines = diffLines.filter((l) => l.type !== 'del').length;
  return [
    {
      header: `@@ -1,${oldLines} +1,${newLines} @@`,
      oldStart: oldLines > 0 ? 1 : 0,
      oldLines,
      newStart: newLines > 0 ? 1 : 0,
      newLines,
      lines: diffLines,
    },
  ];
}

function getLineNumberForRange(line: DiffLine, status: DiffFileStatus): number | undefined {
  if (status === 'deleted') {
    return line.oldLine ?? line.newLine;
  }
  return line.newLine ?? line.oldLine;
}

function sliceHunkToRange(
  hunk: ParsedDiffHunk,
  status: DiffFileStatus,
  startLine: number,
  endLine: number,
): { sliced: ParsedDiffHunk; matchedIndices: number[] } | null {
  const matchedIndices: number[] = [];
  const matchedLines: DiffLine[] = [];

  for (let i = 0; i < hunk.lines.length; i++) {
    const line = hunk.lines[i]!;
    const lineNum = getLineNumberForRange(line, status);
    if (lineNum !== undefined && lineNum >= startLine && lineNum <= endLine) {
      matchedIndices.push(i);
      matchedLines.push(line);
    }
  }

  if (matchedLines.length === 0) return null;

  const firstOld = matchedLines.find((l) => l.oldLine !== undefined)?.oldLine ?? hunk.oldStart;
  const firstNew = matchedLines.find((l) => l.newLine !== undefined)?.newLine ?? hunk.newStart;
  const oldLines = matchedLines.filter((l) => l.type !== 'add').length;
  const newLines = matchedLines.filter((l) => l.type !== 'del').length;
  const suffixIdx = hunk.header.indexOf(' @@');
  const suffix = suffixIdx !== -1 ? hunk.header.slice(suffixIdx + 3) : '';

  return {
    matchedIndices,
    sliced: {
      header: `@@ -${firstOld},${oldLines} +${firstNew},${newLines} @@${suffix}`,
      oldStart: firstOld,
      oldLines,
      newStart: firstNew,
      newLines,
      lines: matchedLines,
    },
  };
}

function findMatchingParsedFile(
  parsedFiles: ParsedDiffFile[],
  refFile: string,
): ParsedDiffFile | undefined {
  const exact = parsedFiles.find((f) => f.file === refFile || f.oldFile === refFile);
  if (exact) return exact;

  const normalizedRef = normalizeRefPath(refFile);
  return parsedFiles.find(
    (f) =>
      normalizeRefPath(f.file) === normalizedRef ||
      (f.oldFile !== undefined && normalizeRefPath(f.oldFile) === normalizedRef),
  );
}

/**
 * Matches each stop's hunk references against a parsed unified diff (or falls back
 * to `inlineDiff` when `rawDiff` is absent) and computes file/hunk coverage.
 */
export function resolveCodeWalkthroughDiff(
  plan: CodeWalkthroughPlan,
  rawDiff?: string,
): ResolvedCodeWalkthroughDiff {
  const parsedFiles = rawDiff && rawDiff.trim().length > 0 ? parseUnifiedDiff(rawDiff) : [];
  const hasGitDiff = parsedFiles.length > 0;

  const coveredWholeFiles = new Set<string>();
  const touchedFiles = new Set<string>();
  // Map<parsedFile.file, Map<hunkIndex, Set<lineIndex>>>
  const coveredLineIndices = new Map<string, Map<number, Set<number>>>();

  const markLineCovered = (file: string, hunkIdx: number, lineIdx: number) => {
    let byHunk = coveredLineIndices.get(file);
    if (!byHunk) {
      byHunk = new Map();
      coveredLineIndices.set(file, byHunk);
    }
    let linesSet = byHunk.get(hunkIdx);
    if (!linesSet) {
      linesSet = new Set();
      byHunk.set(hunkIdx, linesSet);
    }
    linesSet.add(lineIdx);
  };

  const inlineRefFiles = new Set<string>();
  const inlineCoveredFiles = new Set<string>();

  const stops: ResolvedCodeStop[] = plan.stops.map((stop) => {
    const resolvedHunks: ResolvedCodeHunk[] = stop.hunks.map((ref) => {
      inlineRefFiles.add(ref.file);

      if (hasGitDiff) {
        const matchedFile = findMatchingParsedFile(parsedFiles, ref.file);
        if (matchedFile) {
          touchedFiles.add(matchedFile.file);

          if (ref.startLine === undefined && ref.endLine === undefined) {
            coveredWholeFiles.add(matchedFile.file);
            return {
              file: matchedFile.file,
              ...(matchedFile.oldFile !== undefined ? { oldFile: matchedFile.oldFile } : {}),
              status: matchedFile.status,
              ...(ref.note !== undefined ? { note: ref.note } : {}),
              hunks: structuredClone(matchedFile.hunks),
              source: 'git-diff',
            };
          }

          const startLine = ref.startLine ?? 1;
          const endLine = ref.endLine ?? Number.MAX_SAFE_INTEGER;
          const matchedHunks: ParsedDiffHunk[] = [];

          for (let hIdx = 0; hIdx < matchedFile.hunks.length; hIdx++) {
            const hunk = matchedFile.hunks[hIdx]!;
            const slicedResult = sliceHunkToRange(hunk, matchedFile.status, startLine, endLine);
            if (slicedResult) {
              matchedHunks.push(slicedResult.sliced);
              for (const lineIdx of slicedResult.matchedIndices) {
                markLineCovered(matchedFile.file, hIdx, lineIdx);
              }
            }
          }

          return {
            file: matchedFile.file,
            ...(matchedFile.oldFile !== undefined ? { oldFile: matchedFile.oldFile } : {}),
            status: matchedFile.status,
            ...(ref.startLine !== undefined ? { startLine: ref.startLine } : {}),
            ...(ref.endLine !== undefined ? { endLine: ref.endLine } : {}),
            ...(ref.note !== undefined ? { note: ref.note } : {}),
            hunks: matchedHunks,
            source: 'git-diff',
          };
        }
      }

      if (ref.inlineDiff !== undefined && ref.inlineDiff.trim().length > 0) {
        inlineCoveredFiles.add(ref.file);
        return {
          file: ref.file,
          status: 'modified',
          ...(ref.startLine !== undefined ? { startLine: ref.startLine } : {}),
          ...(ref.endLine !== undefined ? { endLine: ref.endLine } : {}),
          ...(ref.note !== undefined ? { note: ref.note } : {}),
          hunks: parseInlineDiffHunks(ref.inlineDiff, ref.file),
          source: 'inline',
        };
      }

      return {
        file: ref.file,
        status: 'modified',
        ...(ref.startLine !== undefined ? { startLine: ref.startLine } : {}),
        ...(ref.endLine !== undefined ? { endLine: ref.endLine } : {}),
        ...(ref.note !== undefined ? { note: ref.note } : {}),
        hunks: [],
        source: 'missing',
      };
    });

    return {
      id: stop.id,
      title: stop.title,
      tag: stop.tag ?? 'normal',
      summary: stop.summary,
      ...(stop.observations !== undefined ? { observations: stop.observations } : {}),
      ...(stop.linkedStepId !== undefined ? { linkedStepId: stop.linkedStepId } : {}),
      ...(stop.activePath !== undefined ? { activePath: structuredClone(stop.activePath) } : {}),
      hunks: resolvedHunks,
    };
  });

  if (!hasGitDiff) {
    return {
      stops,
      uncoveredFiles: [],
      coverage: {
        coveredFiles: inlineCoveredFiles.size,
        totalFiles: inlineRefFiles.size,
      },
    };
  }

  const uncoveredFiles: ParsedDiffFile[] = [];
  for (const parsedFile of parsedFiles) {
    if (coveredWholeFiles.has(parsedFile.file)) {
      continue;
    }

    if (parsedFile.hunks.length === 0) {
      if (!touchedFiles.has(parsedFile.file)) {
        uncoveredFiles.push(structuredClone(parsedFile));
      }
      continue;
    }

    const byHunk = coveredLineIndices.get(parsedFile.file);
    const uncoveredHunks: ParsedDiffHunk[] = [];

    for (let hIdx = 0; hIdx < parsedFile.hunks.length; hIdx++) {
      const hunk = parsedFile.hunks[hIdx]!;
      const coveredSet = byHunk?.get(hIdx);
      if (!coveredSet || coveredSet.size === 0) {
        uncoveredHunks.push(structuredClone(hunk));
        continue;
      }

      // A hunk is considered covered if every changed (+/-) line inside it fell within a stop range.
      const hasUncoveredChanges = hunk.lines.some(
        (line, lIdx) => line.type !== 'context' && !coveredSet.has(lIdx),
      );
      if (hasUncoveredChanges) {
        uncoveredHunks.push(structuredClone(hunk));
      }
    }

    if (uncoveredHunks.length > 0) {
      uncoveredFiles.push({
        file: parsedFile.file,
        ...(parsedFile.oldFile !== undefined ? { oldFile: parsedFile.oldFile } : {}),
        status: parsedFile.status,
        hunks: uncoveredHunks,
      });
    }
  }

  const fileHunks: Record<string, ParsedDiffHunk[]> = {};
  for (const parsedFile of parsedFiles) {
    fileHunks[parsedFile.file] = structuredClone(parsedFile.hunks);
  }

  return {
    stops,
    uncoveredFiles,
    fileHunks,
    coverage: {
      coveredFiles: touchedFiles.size,
      totalFiles: parsedFiles.length,
    },
  };
}
