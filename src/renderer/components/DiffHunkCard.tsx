import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { buildSideBySideRows } from '../../core/git-diff.js';
import type { DiffFileStatus, DiffLine, ParsedDiffHunk, SideBySideRow } from '../../core/types.js';
import { useI18n } from '../i18n/context.js';
import { PlusIcon } from './Icons.js';
import {
  detectLanguageFromFile,
  tokenizeCodeLines,
  type SyntaxToken,
} from '../syntax/highlight-code.js';

export type DiffLineSide = 'old' | 'new';

export interface DiffAskTarget {
  file: string;
  startLine?: number;
  endLine?: number;
  side?: DiffLineSide;
  isLineSelection?: boolean;
}

export interface DiffHunkCardProps {
  file: string;
  oldFile?: string;
  status: DiffFileStatus;
  startLine?: number;
  endLine?: number;
  note?: string;
  hunks: ParsedDiffHunk[];
  source?: 'git-diff' | 'inline' | 'missing';
  mode: 'split' | 'unified';
  dataTour?: string;
  selectionActive?: boolean;
  onSelectionStart?: () => void;
  onAskAboutHunk?: (info: DiffAskTarget) => void;
}

interface InternalSelection {
  hunkIdx: number;
  side: DiffLineSide;
  anchorRow: number;
  focusRow: number;
}

interface ResolvedLineRange {
  startLine: number;
  endLine: number;
  side: DiffLineSide;
  minRow: number;
  maxRow: number;
  barAfterRow: number;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

function resolveSplitSelection(
  rows: SideBySideRow[],
  selection: InternalSelection,
): ResolvedLineRange | null {
  const minRow = Math.min(selection.anchorRow, selection.focusRow);
  const maxRow = Math.max(selection.anchorRow, selection.focusRow);
  const lineNums: number[] = [];
  let lastRowWithLine = minRow;

  for (let r = minRow; r <= maxRow; r++) {
    const row = rows[r];
    if (!row) continue;
    const cell = selection.side === 'old' ? row.left : row.right;
    if (cell.type !== 'empty' && cell.lineNumber !== undefined) {
      lineNums.push(cell.lineNumber);
      lastRowWithLine = r;
    }
  }

  if (lineNums.length === 0) return null;
  return {
    startLine: lineNums[0]!,
    endLine: lineNums[lineNums.length - 1]!,
    side: selection.side,
    minRow,
    maxRow,
    barAfterRow: lastRowWithLine,
  };
}

function resolveUnifiedSelection(
  lines: DiffLine[],
  selection: InternalSelection,
): ResolvedLineRange | null {
  const minRow = Math.min(selection.anchorRow, selection.focusRow);
  const maxRow = Math.max(selection.anchorRow, selection.focusRow);
  const slice = lines.slice(minRow, maxRow + 1);
  if (slice.length === 0) return null;

  const oldNums = slice
    .map((line) => line.oldLine)
    .filter((num): num is number => num !== undefined);
  const newNums = slice
    .map((line) => line.newLine)
    .filter((num): num is number => num !== undefined);

  const useOld =
    (selection.side === 'old' && oldNums.length === slice.length) || newNums.length === 0;
  const nums = useOld ? oldNums : newNums;
  if (nums.length === 0) return null;

  return {
    startLine: nums[0]!,
    endLine: nums[nums.length - 1]!,
    side: useOld ? 'old' : 'new',
    minRow,
    maxRow,
    barAfterRow: maxRow,
  };
}

function formatLineRangeLabel(startLine: number, endLine: number): string {
  return startLine === endLine ? `L${startLine}` : `L${startLine}–L${endLine}`;
}

interface HunkTokenizedLines {
  rows: SideBySideRow[];
  splitLeftTokens: (SyntaxToken[] | null)[];
  splitRightTokens: (SyntaxToken[] | null)[];
  unifiedLineTokens: SyntaxToken[][];
}

function tokenizeHunk(hunk: ParsedDiffHunk, language: string | null): HunkTokenizedLines {
  const rows = buildSideBySideRows(hunk.lines);

  const oldContents: string[] = [];
  const newContents: string[] = [];
  for (const line of hunk.lines) {
    if (line.type !== 'add') oldContents.push(line.content);
    if (line.type !== 'del') newContents.push(line.content);
  }

  const oldStream = tokenizeCodeLines(oldContents, language);
  const newStream = tokenizeCodeLines(newContents, language);

  let oldCursor = 0;
  let newCursor = 0;
  const unifiedLineTokens: SyntaxToken[][] = hunk.lines.map((line) => {
    if (line.type === 'del') {
      return oldStream[oldCursor++] ?? [];
    }
    if (line.type === 'add') {
      return newStream[newCursor++] ?? [];
    }
    oldCursor += 1;
    return newStream[newCursor++] ?? [];
  });

  let splitOldCursor = 0;
  let splitNewCursor = 0;
  const splitLeftTokens: (SyntaxToken[] | null)[] = [];
  const splitRightTokens: (SyntaxToken[] | null)[] = [];
  for (const row of rows) {
    splitLeftTokens.push(row.left.type !== 'empty' ? (oldStream[splitOldCursor++] ?? []) : null);
    splitRightTokens.push(row.right.type !== 'empty' ? (newStream[splitNewCursor++] ?? []) : null);
  }

  return {
    rows,
    splitLeftTokens,
    splitRightTokens,
    unifiedLineTokens,
  };
}

function renderSyntaxTokens(tokens: SyntaxToken[] | null | undefined, fallbackText: string) {
  if (!tokens || tokens.length === 0) {
    return fallbackText;
  }
  return tokens.map((token, idx) =>
    token.category ? (
      <span key={idx} className={`gb-syn-${token.category}`}>
        {token.text}
      </span>
    ) : (
      <Fragment key={idx}>{token.text}</Fragment>
    ),
  );
}

export function DiffHunkCard({
  file,
  oldFile,
  status,
  startLine,
  endLine,
  note,
  hunks,
  source,
  mode,
  dataTour,
  selectionActive = true,
  onSelectionStart,
  onAskAboutHunk,
}: DiffHunkCardProps) {
  const { t } = useI18n();
  const [selection, setSelection] = useState<InternalSelection | null>(null);
  const dragRef = useRef<{
    hunkIdx: number;
    side: DiffLineSide;
    anchorRow: number;
    toggleOffOnUp: boolean;
  } | null>(null);
  const handledMouseDownRef = useRef(false);

  const selectable = Boolean(onAskAboutHunk);
  const displayFile = oldFile ? `${oldFile} → ${file}` : file;
  const language = useMemo(() => detectLanguageFromFile(file), [file]);
  const tokenizedHunks = useMemo(
    () => hunks.map((hunk) => tokenizeHunk(hunk, language)),
    [hunks, language],
  );
  const hunksKey = hunks.map((h) => `${h.header}:${h.lines.length}`).join('|');
  const lineRange =
    startLine !== undefined || endLine !== undefined
      ? `L${startLine ?? 1}–${endLine ?? t.diffCard.endKeyword}`
      : null;

  useEffect(() => {
    setSelection(null);
    dragRef.current = null;
  }, [file, mode, hunksKey]);

  useEffect(() => {
    if (!selectionActive) {
      setSelection(null);
      dragRef.current = null;
    }
  }, [selectionActive]);

  useEffect(() => {
    const handleMouseUp = () => {
      const drag = dragRef.current;
      if (!drag) return;
      if (drag.toggleOffOnUp) {
        setSelection(null);
      }
      dragRef.current = null;
    };

    window.addEventListener('mouseup', handleMouseUp);
    return () => window.removeEventListener('mouseup', handleMouseUp);
  }, []);

  useEffect(() => {
    if (!selection) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isEditableElement(event.target)) {
        setSelection(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selection]);

  const applyLineSelection = (
    hunkIdx: number,
    side: DiffLineSide,
    rowIdx: number,
    shiftKey: boolean,
    allowDrag: boolean,
  ) => {
    if (!selectable) return;
    onSelectionStart?.();

    const canExtend =
      shiftKey &&
      selection !== null &&
      selection.hunkIdx === hunkIdx &&
      (mode === 'unified' || selection.side === side);

    if (canExtend && selection) {
      setSelection({ ...selection, focusRow: rowIdx });
      return;
    }

    const isSameSingleLine =
      !shiftKey &&
      selection !== null &&
      selection.hunkIdx === hunkIdx &&
      (mode === 'unified' || selection.side === side) &&
      selection.anchorRow === rowIdx &&
      selection.focusRow === rowIdx;

    if (isSameSingleLine) {
      if (allowDrag) {
        dragRef.current = {
          hunkIdx,
          side,
          anchorRow: rowIdx,
          toggleOffOnUp: true,
        };
      } else {
        setSelection(null);
      }
      return;
    }

    setSelection({ hunkIdx, side, anchorRow: rowIdx, focusRow: rowIdx });
    if (allowDrag) {
      dragRef.current = {
        hunkIdx,
        side,
        anchorRow: rowIdx,
        toggleOffOnUp: false,
      };
    }
  };

  const handleGutterMouseDown = (
    hunkIdx: number,
    side: DiffLineSide,
    rowIdx: number,
    event: React.MouseEvent,
  ) => {
    if (!selectable || event.button !== 0) return;
    event.preventDefault();
    handledMouseDownRef.current = true;
    applyLineSelection(hunkIdx, side, rowIdx, event.shiftKey, true);
  };

  const handleGutterClick = (
    hunkIdx: number,
    side: DiffLineSide,
    rowIdx: number,
    event: React.MouseEvent,
  ) => {
    if (!selectable) return;
    if (handledMouseDownRef.current) {
      handledMouseDownRef.current = false;
      return;
    }
    applyLineSelection(hunkIdx, side, rowIdx, event.shiftKey, false);
  };

  const handleDragEnter = (hunkIdx: number, side: DiffLineSide, rowIdx: number) => {
    const drag = dragRef.current;
    if (!drag || drag.hunkIdx !== hunkIdx) return;
    if (mode === 'split' && drag.side !== side) return;
    if (rowIdx !== drag.anchorRow) {
      drag.toggleOffOnUp = false;
    }
    setSelection({
      hunkIdx,
      side: drag.side,
      anchorRow: drag.anchorRow,
      focusRow: rowIdx,
    });
  };

  const handleCodeMouseDown = (event: React.MouseEvent) => {
    if (selectable && event.shiftKey) {
      event.preventDefault();
    }
  };

  const handleCodeClick = (
    hunkIdx: number,
    side: DiffLineSide,
    rowIdx: number,
    event: React.MouseEvent,
  ) => {
    if (!selectable) return;
    const textSelection = window.getSelection()?.toString() ?? '';
    if (textSelection.length > 0) return;
    applyLineSelection(hunkIdx, side, rowIdx, event.shiftKey, false);
  };

  const renderSelectionBar = (resolved: ResolvedLineRange) => {
    if (!onAskAboutHunk) return null;
    const rangeLabel = formatLineRangeLabel(resolved.startLine, resolved.endLine);

    return (
      <div
        className="gb-diff-selection-bar"
        role="region"
        aria-label={t.diffCard.selectedLinesRegionAriaLabel}
      >
        <div className="gb-diff-selection-info">
          <span className="gb-diff-selection-badge">
            {file}:{rangeLabel}
          </span>
          {resolved.side === 'old' ? (
            <span className="gb-diff-side-pill">{t.diffCard.oldSidePill}</span>
          ) : null}
          <span className="gb-diff-selection-hint">
            {t.diffCard.selectionHint}
          </span>
        </div>

        <div className="gb-diff-selection-actions">
          <button
            type="button"
            className="gb-btn gb-btn--sm gb-btn--primary"
            onClick={() =>
              onAskAboutHunk({
                file,
                startLine: resolved.startLine,
                endLine: resolved.endLine,
                side: resolved.side,
                isLineSelection: true,
              })
            }
          >
            {t.diffCard.askAboutRangeButton(rangeLabel)}
          </button>
          <button
            type="button"
            className="gb-btn gb-btn--sm"
            aria-label={t.diffCard.clearSelectionAriaLabel}
            onClick={() => setSelection(null)}
          >
            {t.diffCard.clearButton}
          </button>
        </div>
      </div>
    );
  };

  return (
    <article className="gb-diff-card" data-tour={dataTour}>
      <header className="gb-diff-card-header">
        <div className="gb-diff-file-group">
          <span className="gb-diff-file-path" title={displayFile}>
            {displayFile}
          </span>
          {lineRange ? <span className="gb-diff-line-range">{lineRange}</span> : null}
          <span className={`gb-diff-status gb-diff-status--${status}`}>
            {t.diffCard.statuses[status]}
          </span>
          {source === 'inline' ? (
            <span className="gb-diff-source">{t.diffCard.inlineSource}</span>
          ) : null}
        </div>

        {onAskAboutHunk ? (
          <button
            type="button"
            className="gb-btn gb-btn--sm"
            onClick={() =>
              onAskAboutHunk({
                file,
                ...(startLine !== undefined ? { startLine } : {}),
                ...(endLine !== undefined ? { endLine } : {}),
              })
            }
          >
            {t.diffCard.askAboutHunkButton}
          </button>
        ) : null}
      </header>

      {note ? <div className="gb-diff-note">{note}</div> : null}

      {hunks.length === 0 ? (
        <div className="gb-diff-empty">
          {status === 'binary'
            ? t.diffCard.binaryFileEmpty
            : source === 'missing'
              ? t.diffCard.missingHunksEmpty
              : t.diffCard.noTextHunksEmpty}
        </div>
      ) : (
        hunks.map((hunk, hunkIdx) => {
          const tokenized = tokenizedHunks[hunkIdx]!;
          const rows = mode === 'split' ? tokenized.rows : null;
          const activeSelection = selection?.hunkIdx === hunkIdx ? selection : null;
          const resolvedSplit =
            mode === 'split' && rows && activeSelection
              ? resolveSplitSelection(rows, activeSelection)
              : null;
          const resolvedUnified =
            mode === 'unified' && activeSelection
              ? resolveUnifiedSelection(hunk.lines, activeSelection)
              : null;

          return (
            <div key={`${hunk.header}-${hunkIdx}`} className="gb-diff-hunk">
              <div className="gb-diff-hunk-header">{hunk.header}</div>

              {mode === 'split' && rows ? (
                <table
                  className="gb-diff-split-table"
                  aria-label={t.diffCard.tableAriaLabel(file, hunkIdx + 1)}
                >
                  <tbody>
                    {rows.map((row, rowIdx) => {
                      const leftSelectable =
                        selectable && row.left.type !== 'empty' && row.left.lineNumber !== undefined;
                      const rightSelectable =
                        selectable &&
                        row.right.type !== 'empty' &&
                        row.right.lineNumber !== undefined;

                      const leftSelected =
                        leftSelectable &&
                        resolvedSplit !== null &&
                        resolvedSplit.side === 'old' &&
                        rowIdx >= resolvedSplit.minRow &&
                        rowIdx <= resolvedSplit.maxRow;
                      const rightSelected =
                        rightSelectable &&
                        resolvedSplit !== null &&
                        resolvedSplit.side === 'new' &&
                        rowIdx >= resolvedSplit.minRow &&
                        rowIdx <= resolvedSplit.maxRow;

                      return (
                        <Fragment key={rowIdx}>
                          <tr className="gb-diff-row">
                            <td
                              className={`gb-diff-ln gb-diff-ln--${row.left.type}${
                                leftSelectable ? ' gb-diff-ln--selectable' : ''
                              }${leftSelected ? ' gb-diff-ln--selected' : ''}`}
                              data-selected={leftSelected ? 'true' : undefined}
                              onMouseEnter={() => handleDragEnter(hunkIdx, 'old', rowIdx)}
                            >
                              {leftSelectable && row.left.lineNumber !== undefined ? (
                                <button
                                  type="button"
                                  className="gb-diff-ln-btn"
                                  aria-label={t.diffCard.selectOldLineAriaLabel(row.left.lineNumber)}
                                  aria-pressed={leftSelected}
                                  title={t.diffCard.selectLineTitle}
                                  onMouseDown={(e) => handleGutterMouseDown(hunkIdx, 'old', rowIdx, e)}
                                  onClick={(e) => handleGutterClick(hunkIdx, 'old', rowIdx, e)}
                                  onMouseEnter={() => handleDragEnter(hunkIdx, 'old', rowIdx)}
                                >
                                  <span className="gb-diff-ln-plus" aria-hidden="true">
                                    <PlusIcon size={10} strokeWidth={2.2} />
                                  </span>
                                  <span>{row.left.lineNumber}</span>
                                </button>
                              ) : (
                                (row.left.lineNumber ?? '')
                              )}
                            </td>
                            <td
                              className={`gb-diff-code gb-diff-cell--${row.left.type}${
                                leftSelectable ? ' gb-diff-code--selectable' : ''
                              }${leftSelected ? ' gb-diff-cell--selected' : ''}`}
                              data-selected={leftSelected ? 'true' : undefined}
                              onMouseDown={leftSelectable ? handleCodeMouseDown : undefined}
                              onClick={
                                leftSelectable
                                  ? (e) => handleCodeClick(hunkIdx, 'old', rowIdx, e)
                                  : undefined
                              }
                              onMouseEnter={() => handleDragEnter(hunkIdx, 'old', rowIdx)}
                            >
                              <span className="gb-diff-code-text">
                                {renderSyntaxTokens(
                                  tokenized.splitLeftTokens[rowIdx],
                                  row.left.content,
                                )}
                              </span>
                            </td>
                            <td
                              className={`gb-diff-ln gb-diff-ln--${row.right.type}${
                                rightSelectable ? ' gb-diff-ln--selectable' : ''
                              }${rightSelected ? ' gb-diff-ln--selected' : ''}`}
                              data-selected={rightSelected ? 'true' : undefined}
                              onMouseEnter={() => handleDragEnter(hunkIdx, 'new', rowIdx)}
                            >
                              {rightSelectable && row.right.lineNumber !== undefined ? (
                                <button
                                  type="button"
                                  className="gb-diff-ln-btn"
                                  aria-label={t.diffCard.selectNewLineAriaLabel(row.right.lineNumber)}
                                  aria-pressed={rightSelected}
                                  title={t.diffCard.selectLineTitle}
                                  onMouseDown={(e) => handleGutterMouseDown(hunkIdx, 'new', rowIdx, e)}
                                  onClick={(e) => handleGutterClick(hunkIdx, 'new', rowIdx, e)}
                                  onMouseEnter={() => handleDragEnter(hunkIdx, 'new', rowIdx)}
                                >
                                  <span className="gb-diff-ln-plus" aria-hidden="true">
                                    <PlusIcon size={10} strokeWidth={2.2} />
                                  </span>
                                  <span>{row.right.lineNumber}</span>
                                </button>
                              ) : (
                                (row.right.lineNumber ?? '')
                              )}
                            </td>
                            <td
                              className={`gb-diff-code gb-diff-cell--${row.right.type}${
                                rightSelectable ? ' gb-diff-code--selectable' : ''
                              }${rightSelected ? ' gb-diff-cell--selected' : ''}`}
                              data-selected={rightSelected ? 'true' : undefined}
                              onMouseDown={rightSelectable ? handleCodeMouseDown : undefined}
                              onClick={
                                rightSelectable
                                  ? (e) => handleCodeClick(hunkIdx, 'new', rowIdx, e)
                                  : undefined
                              }
                              onMouseEnter={() => handleDragEnter(hunkIdx, 'new', rowIdx)}
                            >
                              <span className="gb-diff-code-text">
                                {renderSyntaxTokens(
                                  tokenized.splitRightTokens[rowIdx],
                                  row.right.content,
                                )}
                              </span>
                            </td>
                          </tr>
                          {resolvedSplit && resolvedSplit.barAfterRow === rowIdx ? (
                            <tr className="gb-diff-selection-bar-row">
                              <td colSpan={4}>{renderSelectionBar(resolvedSplit)}</td>
                            </tr>
                          ) : null}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              ) : (
                <div className="gb-diff-unified" data-testid="unified-diff-view">
                  {hunk.lines.map((line, lineIdx) => {
                    const marker = line.type === 'add' ? '+' : line.type === 'del' ? '-' : ' ';
                    const defaultSide: DiffLineSide = line.type === 'del' ? 'old' : 'new';
                    const isSelected =
                      resolvedUnified !== null &&
                      lineIdx >= resolvedUnified.minRow &&
                      lineIdx <= resolvedUnified.maxRow;

                    return (
                      <Fragment key={lineIdx}>
                        <div
                          className={`gb-diff-unified-row gb-diff-cell--${line.type}${
                            selectable ? ' gb-diff-unified-row--selectable' : ''
                          }${isSelected ? ' gb-diff-cell--selected' : ''}`}
                          data-selected={isSelected ? 'true' : undefined}
                          onMouseEnter={() => handleDragEnter(hunkIdx, defaultSide, lineIdx)}
                        >
                          <span
                            className={`gb-diff-ln${
                              selectable && line.oldLine !== undefined ? ' gb-diff-ln--selectable' : ''
                            }${isSelected ? ' gb-diff-ln--selected' : ''}`}
                          >
                            {selectable && line.oldLine !== undefined ? (
                              <button
                                type="button"
                                className="gb-diff-ln-btn"
                                aria-label={t.diffCard.selectOldLineAriaLabel(line.oldLine)}
                                aria-pressed={isSelected}
                                title={t.diffCard.selectLineTitle}
                                onMouseDown={(e) =>
                                  handleGutterMouseDown(hunkIdx, 'old', lineIdx, e)
                                }
                                onClick={(e) => handleGutterClick(hunkIdx, 'old', lineIdx, e)}
                                onMouseEnter={() => handleDragEnter(hunkIdx, 'old', lineIdx)}
                              >
                                <span className="gb-diff-ln-plus" aria-hidden="true">
                                  <PlusIcon size={10} strokeWidth={2.2} />
                                </span>
                                <span>{line.oldLine}</span>
                              </button>
                            ) : (
                              (line.oldLine ?? '')
                            )}
                          </span>
                          <span
                            className={`gb-diff-ln${
                              selectable && line.newLine !== undefined ? ' gb-diff-ln--selectable' : ''
                            }${isSelected ? ' gb-diff-ln--selected' : ''}`}
                          >
                            {selectable && line.newLine !== undefined ? (
                              <button
                                type="button"
                                className="gb-diff-ln-btn"
                                aria-label={t.diffCard.selectNewLineAriaLabel(line.newLine)}
                                aria-pressed={isSelected}
                                title={t.diffCard.selectLineTitle}
                                onMouseDown={(e) =>
                                  handleGutterMouseDown(hunkIdx, 'new', lineIdx, e)
                                }
                                onClick={(e) => handleGutterClick(hunkIdx, 'new', lineIdx, e)}
                                onMouseEnter={() => handleDragEnter(hunkIdx, 'new', lineIdx)}
                              >
                                <span className="gb-diff-ln-plus" aria-hidden="true">
                                  <PlusIcon size={10} strokeWidth={2.2} />
                                </span>
                                <span>{line.newLine}</span>
                              </button>
                            ) : (
                              (line.newLine ?? '')
                            )}
                          </span>
                          <span className="gb-diff-marker">{marker}</span>
                          <span
                            className={`gb-diff-code-text${
                              selectable ? ' gb-diff-code--selectable' : ''
                            }`}
                            onMouseDown={selectable ? handleCodeMouseDown : undefined}
                            onClick={
                              selectable
                                ? (e) => handleCodeClick(hunkIdx, defaultSide, lineIdx, e)
                                : undefined
                            }
                          >
                            {renderSyntaxTokens(
                              tokenized.unifiedLineTokens[lineIdx],
                              line.content,
                            )}
                          </span>
                        </div>
                        {resolvedUnified && resolvedUnified.barAfterRow === lineIdx ? (
                          <div className="gb-diff-selection-bar-wrap">
                            {renderSelectionBar(resolvedUnified)}
                          </div>
                        ) : null}
                      </Fragment>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })
      )}
    </article>
  );
}
