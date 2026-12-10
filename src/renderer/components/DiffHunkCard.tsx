import { buildSideBySideRows } from '../../core/git-diff.js';
import type { DiffFileStatus, ParsedDiffHunk } from '../../core/types.js';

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
  onAskAboutHunk?: (info: { file: string; startLine?: number; endLine?: number }) => void;
}

const STATUS_LABELS: Record<DiffFileStatus, string> = {
  modified: 'Modified',
  added: 'Added',
  deleted: 'Deleted',
  renamed: 'Renamed',
  binary: 'Binary',
};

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
  onAskAboutHunk,
}: DiffHunkCardProps) {
  const displayFile = oldFile ? `${oldFile} → ${file}` : file;
  const lineRange =
    startLine !== undefined || endLine !== undefined
      ? `L${startLine ?? 1}–${endLine ?? 'end'}`
      : null;

  return (
    <article className="gb-diff-card">
      <header className="gb-diff-card-header">
        <div className="gb-diff-file-group">
          <span className="gb-diff-file-path" title={displayFile}>
            {displayFile}
          </span>
          {lineRange ? <span className="gb-diff-line-range">{lineRange}</span> : null}
          <span className={`gb-diff-status gb-diff-status--${status}`}>
            {STATUS_LABELS[status]}
          </span>
          {source === 'inline' ? <span className="gb-diff-source">Inline</span> : null}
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
            Ask agent about this hunk
          </button>
        ) : null}
      </header>

      {note ? <div className="gb-diff-note">{note}</div> : null}

      {hunks.length === 0 ? (
        <div className="gb-diff-empty">
          {status === 'binary'
            ? 'Binary file changed (no text diff available).'
            : source === 'missing'
              ? 'No matching diff hunks found for this reference.'
              : 'No text hunks changed.'}
        </div>
      ) : (
        hunks.map((hunk, hunkIdx) => {
          const rows = mode === 'split' ? buildSideBySideRows(hunk.lines) : null;
          return (
            <div key={`${hunk.header}-${hunkIdx}`} className="gb-diff-hunk">
              <div className="gb-diff-hunk-header">{hunk.header}</div>

              {mode === 'split' && rows ? (
                <table
                  className="gb-diff-split-table"
                  aria-label={`${file} diff hunk ${hunkIdx + 1}`}
                >
                  <tbody>
                    {rows.map((row, rowIdx) => (
                      <tr key={rowIdx} className="gb-diff-row">
                        <td className={`gb-diff-ln gb-diff-ln--${row.left.type}`}>
                          {row.left.lineNumber ?? ''}
                        </td>
                        <td className={`gb-diff-code gb-diff-cell--${row.left.type}`}>
                          <span className="gb-diff-code-text">{row.left.content}</span>
                        </td>
                        <td className={`gb-diff-ln gb-diff-ln--${row.right.type}`}>
                          {row.right.lineNumber ?? ''}
                        </td>
                        <td className={`gb-diff-code gb-diff-cell--${row.right.type}`}>
                          <span className="gb-diff-code-text">{row.right.content}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="gb-diff-unified" data-testid="unified-diff-view">
                  {hunk.lines.map((line, lineIdx) => {
                    const marker = line.type === 'add' ? '+' : line.type === 'del' ? '-' : ' ';
                    return (
                      <div
                        key={lineIdx}
                        className={`gb-diff-unified-row gb-diff-cell--${line.type}`}
                      >
                        <span className="gb-diff-ln">{line.oldLine ?? ''}</span>
                        <span className="gb-diff-ln">{line.newLine ?? ''}</span>
                        <span className="gb-diff-marker">{marker}</span>
                        <span className="gb-diff-code-text">{line.content}</span>
                      </div>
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
