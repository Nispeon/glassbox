import { describe, expect, it } from 'vitest';
import {
  exportCodeWalkthroughToHtml,
  exportCodeWalkthroughToMarkdown,
} from '../../src/core/code-walkthrough-export.js';
import type { CodeWalkthroughState } from '../../src/core/types.js';

function makeState(): CodeWalkthroughState {
  return {
    plan: {
      title: 'Auth Hardening <script>alert("xss")</script>',
      summary: 'Checks token & audits <b>logout</b>.',
      stops: [
        {
          id: 'stop-1',
          title: 'Reject missing tokens',
          tag: 'key-change',
          summary: 'Throws when token is empty.',
          observations: 'Verify 401 handler catches this cleanly & logs "unauthorized".',
          hunks: [{ file: 'src/auth.ts', startLine: 10, endLine: 14, note: 'Guard clause' }],
        },
      ],
    },
    stops: [
      {
        id: 'stop-1',
        title: 'Reject missing tokens',
        tag: 'key-change',
        summary: 'Throws when token is empty.',
        observations: 'Verify 401 handler catches this cleanly & logs "unauthorized".',
        hunks: [
          {
            file: 'src/auth.ts',
            status: 'modified',
            startLine: 10,
            endLine: 14,
            note: 'Guard clause',
            source: 'git-diff',
            hunks: [
              {
                header: '@@ -10,3 +10,3 @@',
                oldStart: 10,
                oldLines: 3,
                newStart: 10,
                newLines: 3,
                lines: [
                  { type: 'context', content: 'if (!token) {', oldLine: 10, newLine: 10 },
                  { type: 'del', content: '  return null;', oldLine: 11 },
                  {
                    type: 'add',
                    content: '  throw new Error("<script>evil()</script>");',
                    newLine: 11,
                  },
                  { type: 'context', content: '}', oldLine: 12, newLine: 12 },
                ],
              },
            ],
          },
        ],
      },
    ],
    selectedStopIndex: 0,
    reviewedStopIds: ['stop-1'],
    uncoveredFiles: [
      {
        file: 'src/utils.ts',
        status: 'modified',
        hunks: [
          {
            header: '@@ -1,1 +1,2 @@',
            oldStart: 1,
            oldLines: 1,
            newStart: 1,
            newLines: 2,
            lines: [
              { type: 'context', content: 'export const x = 1;', oldLine: 1, newLine: 1 },
              { type: 'add', content: 'export const y = 2;', newLine: 2 },
            ],
          },
        ],
      },
    ],
    coverage: { coveredFiles: 1, totalFiles: 2 },
  };
}

describe('code walkthrough export serializers', () => {
  it('exports structured Markdown with stops, tags, observations, diff blocks, coverage, and uncovered files', () => {
    const md = exportCodeWalkthroughToMarkdown(makeState());

    expect(md).toContain('# Auth Hardening <script>alert("xss")</script>');
    expect(md).toContain('1/2 files covered');
    expect(md).toContain('1/1 stops reviewed');
    expect(md).toContain('## 1. Reject missing tokens');
    expect(md).toContain('Key change');
    expect(md).toContain('Guard clause');
    expect(md).toContain('Verify 401 handler catches this cleanly');
    expect(md).toContain('```diff');
    expect(md).toContain('-  return null;');
    expect(md).toContain('+  throw new Error("<script>evil()</script>");');
    expect(md).toContain('src/utils.ts');
  });

  it('exports self-contained dark HTML with strict XSS escaping', () => {
    const html = exportCodeWalkthroughToHtml(makeState());

    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('<style>');
    expect(html).toContain('Reject missing tokens');
    expect(html).toContain('Key change');
    expect(html).toContain('src/auth.ts');
    expect(html).toContain('src/utils.ts');

    // XSS payloads must be escaped, never emitted as executable HTML
    expect(html).not.toContain('<script>alert("xss")</script>');
    expect(html).not.toContain('<script>evil()</script>');
    expect(html).not.toContain('<b>logout</b>');
    expect(html).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
    expect(html).toContain('&lt;script&gt;evil()&lt;/script&gt;');
    expect(html).toContain('&lt;b&gt;logout&lt;/b&gt;');
  });
});
