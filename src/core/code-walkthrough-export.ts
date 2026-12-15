import { buildSideBySideRows } from './git-diff.js';
import type {
  CodeWalkthroughState,
  CodeWalkthroughTag,
  DiffLine,
  ParsedDiffHunk,
} from './types.js';

const TAG_LABELS: Record<CodeWalkthroughTag, string | null> = {
  'key-change': 'Key change',
  context: 'Context',
  normal: null,
};

function formatDiffLine(line: DiffLine): string {
  switch (line.type) {
    case 'add':
      return `+${line.content}`;
    case 'del':
      return `-${line.content}`;
    case 'context':
      return ` ${line.content}`;
  }
}

function formatHunksMarkdown(hunks: ParsedDiffHunk[]): string[] {
  const out: string[] = [];
  for (const hunk of hunks) {
    out.push('```diff');
    out.push(hunk.header);
    for (const line of hunk.lines) {
      out.push(formatDiffLine(line));
    }
    out.push('```');
  }
  return out;
}

/**
 * Serializes a CodeWalkthroughState into a readable Markdown document.
 */
export function exportCodeWalkthroughToMarkdown(state: CodeWalkthroughState): string {
  const lines: string[] = [];
  const reviewedSet = new Set(state.reviewedStopIds);

  lines.push(`# ${state.plan.title}`);
  lines.push('');
  if (state.plan.summary) {
    lines.push(state.plan.summary);
    lines.push('');
  }

  lines.push(
    `- **Diff Coverage:** ${state.coverage.coveredFiles}/${state.coverage.totalFiles} files covered`,
  );
  lines.push(
    `- **Review Progress:** ${state.reviewedStopIds.length}/${state.stops.length} stops reviewed`,
  );
  lines.push('');

  state.stops.forEach((stop, index) => {
    const tagLabel = TAG_LABELS[stop.tag];
    const tagSuffix = tagLabel ? ` [${tagLabel}]` : '';
    const reviewedMark = reviewedSet.has(stop.id) ? ' ✓' : '';
    lines.push(`## ${index + 1}. ${stop.title}${tagSuffix}${reviewedMark}`);
    lines.push('');
    lines.push(stop.summary);
    lines.push('');

    if (stop.observations) {
      lines.push(`> **Observations:** ${stop.observations}`);
      lines.push('');
    }

    for (const hunkRef of stop.hunks) {
      const renameLabel = hunkRef.oldFile ? `${hunkRef.oldFile} -> ${hunkRef.file}` : hunkRef.file;
      const rangeLabel =
        hunkRef.startLine !== undefined || hunkRef.endLine !== undefined
          ? ` (lines ${hunkRef.startLine ?? 1}-${hunkRef.endLine ?? 'end'})`
          : '';
      lines.push(`### \`${renameLabel}\`${rangeLabel} [${hunkRef.status}]`);
      if (hunkRef.note) {
        lines.push('');
        lines.push(`_${hunkRef.note}_`);
      }
      lines.push('');
      if (hunkRef.hunks.length > 0) {
        lines.push(...formatHunksMarkdown(hunkRef.hunks));
      } else if (hunkRef.status === 'binary') {
        lines.push('_Binary file changed._');
      } else {
        lines.push('_No diff hunks available._');
      }
      lines.push('');
    }
  });

  if (state.uncoveredFiles.length > 0) {
    lines.push('## Other / Mechanical Changes');
    lines.push('');
    for (const file of state.uncoveredFiles) {
      const renameLabel = file.oldFile ? `${file.oldFile} -> ${file.file}` : file.file;
      lines.push(`### \`${renameLabel}\` [${file.status}]`);
      lines.push('');
      if (file.hunks.length > 0) {
        lines.push(...formatHunksMarkdown(file.hunks));
      } else if (file.status === 'binary') {
        lines.push('_Binary file changed._');
      }
      lines.push('');
    }
  }

  return lines.join('\n').trimEnd() + '\n';
}

function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function renderHunksHtml(hunks: ParsedDiffHunk[]): string {
  if (hunks.length === 0) {
    return '<div class="empty-hunk">No text diff hunks available.</div>';
  }

  return hunks
    .map((hunk) => {
      const rows = buildSideBySideRows(hunk.lines);
      const rowsHtml = rows
        .map((row) => {
          const leftNum = row.left.lineNumber !== undefined ? String(row.left.lineNumber) : '';
          const rightNum = row.right.lineNumber !== undefined ? String(row.right.lineNumber) : '';
          return [
            '<tr>',
            `<td class="ln ln-${row.left.type}">${escapeHtml(leftNum)}</td>`,
            `<td class="code code-${row.left.type}"><pre>${escapeHtml(row.left.content)}</pre></td>`,
            `<td class="ln ln-${row.right.type}">${escapeHtml(rightNum)}</td>`,
            `<td class="code code-${row.right.type}"><pre>${escapeHtml(row.right.content)}</pre></td>`,
            '</tr>',
          ].join('');
        })
        .join('');

      return [
        `<div class="hunk-header">${escapeHtml(hunk.header)}</div>`,
        `<table class="diff-table"><tbody>${rowsHtml}</tbody></table>`,
      ].join('');
    })
    .join('');
}

/**
 * Serializes a CodeWalkthroughState into a self-contained dark-themed HTML document
 * with strict HTML escaping on all dynamic fields and diff contents.
 */
export function exportCodeWalkthroughToHtml(state: CodeWalkthroughState): string {
  const reviewedSet = new Set(state.reviewedStopIds);

  const stopsHtml = state.stops
    .map((stop, index) => {
      const tagLabel = TAG_LABELS[stop.tag];
      const tagBadge = tagLabel
        ? `<span class="badge badge-${escapeHtml(stop.tag)}">${escapeHtml(tagLabel)}</span>`
        : '';
      const reviewedBadge = reviewedSet.has(stop.id)
        ? '<span class="badge badge-reviewed">Reviewed</span>'
        : '';
      const observationsHtml = stop.observations
        ? `<div class="observations"><strong>Observations:</strong> ${escapeHtml(stop.observations)}</div>`
        : '';

      const hunksHtml = stop.hunks
        .map((hunkRef) => {
          const fileTitle = hunkRef.oldFile
            ? `${hunkRef.oldFile} -> ${hunkRef.file}`
            : hunkRef.file;
          const rangeText =
            hunkRef.startLine !== undefined || hunkRef.endLine !== undefined
              ? `:${hunkRef.startLine ?? 1}-${hunkRef.endLine ?? 'end'}`
              : '';
          const noteHtml = hunkRef.note
            ? `<div class="hunk-note">${escapeHtml(hunkRef.note)}</div>`
            : '';
          return [
            '<div class="hunk-card">',
            `<div class="hunk-file"><span>${escapeHtml(fileTitle + rangeText)}</span><span class="status">${escapeHtml(hunkRef.status)}</span></div>`,
            noteHtml,
            renderHunksHtml(hunkRef.hunks),
            '</div>',
          ].join('');
        })
        .join('');

      return [
        '<section class="stop">',
        `<div class="stop-header"><h2>${index + 1}. ${escapeHtml(stop.title)}</h2><div class="badges">${tagBadge}${reviewedBadge}</div></div>`,
        `<p class="stop-summary">${escapeHtml(stop.summary)}</p>`,
        observationsHtml,
        hunksHtml,
        '</section>',
      ].join('');
    })
    .join('');

  const uncoveredHtml =
    state.uncoveredFiles.length > 0
      ? [
          '<section class="stop uncovered">',
          '<div class="stop-header"><h2>Other / Mechanical Changes</h2></div>',
          state.uncoveredFiles
            .map((file) => {
              const fileTitle = file.oldFile ? `${file.oldFile} -> ${file.file}` : file.file;
              return [
                '<div class="hunk-card">',
                `<div class="hunk-file"><span>${escapeHtml(fileTitle)}</span><span class="status">${escapeHtml(file.status)}</span></div>`,
                renderHunksHtml(file.hunks),
                '</div>',
              ].join('');
            })
            .join(''),
          '</section>',
        ].join('')
      : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(state.plan.title)} — Glassbox Code Walkthrough</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 32px; background: #0d1117; color: #e6edf3; font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; line-height: 1.5; }
  .container { max-width: 1320px; margin: 0 auto; }
  header { border-bottom: 1px solid #2a3444; padding-bottom: 18px; margin-bottom: 24px; }
  h1 { margin: 0 0 8px; font-size: 24px; }
  .meta { display: flex; gap: 16px; color: #9fb0c4; font-size: 13px; flex-wrap: wrap; }
  .stop { margin-bottom: 32px; padding: 20px; border: 1px solid #2a3444; border-radius: 10px; background: #131922; }
  .stop-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  .stop-header h2 { margin: 0; font-size: 18px; }
  .badges { display: flex; gap: 8px; }
  .badge { padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 600; border: 1px solid #39465b; }
  .badge-key-change { background: rgba(59,130,246,0.18); color: #93c5fd; border-color: rgba(59,130,246,0.4); }
  .badge-context { background: rgba(168,85,247,0.18); color: #d8b4fe; border-color: rgba(168,85,247,0.4); }
  .badge-reviewed { background: rgba(34,197,94,0.18); color: #86efac; border-color: rgba(34,197,94,0.4); }
  .stop-summary { color: #cbd5e1; margin: 10px 0; }
  .observations { padding: 10px 12px; border-left: 3px solid #f59e0b; background: rgba(245,158,11,0.1); border-radius: 6px; margin-bottom: 14px; font-size: 13px; color: #fde68a; }
  .hunk-card { border: 1px solid #2a3444; border-radius: 8px; overflow: hidden; margin-top: 12px; background: #0a0e14; }
  .hunk-file { display: flex; justify-content: space-between; padding: 8px 12px; background: #1a222d; border-bottom: 1px solid #2a3444; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; font-weight: 600; color: #93c5fd; }
  .status { color: #9fb0c4; text-transform: uppercase; font-size: 11px; }
  .hunk-note { padding: 8px 12px; background: rgba(59,130,246,0.08); border-bottom: 1px solid #2a3444; font-size: 12.5px; color: #cbd5e1; }
  .hunk-header { padding: 4px 12px; background: #111822; color: #6e7f96; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; border-bottom: 1px solid #1e293b; }
  .diff-table { width: 100%; border-collapse: collapse; table-layout: fixed; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
  .diff-table td { padding: 1px 8px; vertical-align: top; }
  .diff-table pre { margin: 0; white-space: pre-wrap; word-break: break-word; font-family: inherit; }
  .ln { width: 46px; text-align: right; color: #6e7f96; user-select: none; border-right: 1px solid #1e293b; }
  .code { width: calc(50% - 46px); }
  .code-del, .ln-del { background: rgba(239,68,68,0.14); color: #fecaca; }
  .code-add, .ln-add { background: rgba(34,197,94,0.14); color: #bbf7d0; }
  .code-empty, .ln-empty { background: #090d12; }
  .empty-hunk { padding: 10px 12px; color: #6e7f96; font-size: 12px; }
</style>
</head>
<body>
<div class="container">
<header>
  <h1>${escapeHtml(state.plan.title)}</h1>
  ${state.plan.summary ? `<p class="stop-summary">${escapeHtml(state.plan.summary)}</p>` : ''}
  <div class="meta">
    <span>Diff Coverage: ${state.coverage.coveredFiles}/${state.coverage.totalFiles} files covered</span>
    <span>Review Progress: ${state.reviewedStopIds.length}/${state.stops.length} stops reviewed</span>
  </div>
</header>
${stopsHtml}
${uncoveredHtml}
</div>
</body>
</html>
`;
}
