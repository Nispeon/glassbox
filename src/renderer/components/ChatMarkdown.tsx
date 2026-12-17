import { Fragment, type ReactNode } from 'react';
import { useI18n } from '../i18n/context.js';
import { useCopyFeedback } from './clipboard.js';

export interface ChatMarkdownProps {
  text: string;
  onLinkClick?: (url: string, label: string) => void;
}

type MarkdownBlock =
  | { type: 'codeblock'; lang: string; code: string }
  | { type: 'heading'; level: 1 | 2 | 3; text: string }
  | { type: 'blockquote'; blocks: MarkdownBlock[] }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'paragraph'; lines: string[] };

const FENCE_OPEN_RE = /^\s{0,3}```([a-zA-Z0-9_+-]*)\s*$/;
const FENCE_CLOSE_RE = /^\s{0,3}```\s*$/;
const HEADING_RE = /^\s{0,3}(#{1,3})\s+(.+?)\s*$/;
const BLOCKQUOTE_RE = /^\s{0,3}>\s?(.*)$/;
const UL_ITEM_RE = /^\s{0,3}[-*]\s+(.*)$/;
const OL_ITEM_RE = /^\s{0,3}\d+\.\s+(.*)$/;
const ESCAPABLE_PUNCTUATION = new Set(['\\', '`', '*', '_', '[', ']']);
const MAX_BLOCKQUOTE_DEPTH = 4;

/**
 * Validates that a link URL uses an explicit `http:` or `https:` scheme.
 */
export function isSafeHttpUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function isWordChar(ch: string | undefined): boolean {
  return ch !== undefined && /\w/.test(ch);
}

function isWhitespace(ch: string | undefined): boolean {
  return ch !== undefined && /\s/.test(ch);
}

function findClosingDelimiter(
  text: string,
  startIdx: number,
  delimiter: '**' | '*' | '_',
): number {
  const len = delimiter.length;
  for (let i = startIdx; i <= text.length - len; i += 1) {
    if (text[i] === '\\' && i + 1 < text.length) {
      i += 1;
      continue;
    }
    if (text.startsWith(delimiter, i)) {
      const prev = text[i - 1];
      if (isWhitespace(prev)) continue;
      if (delimiter === '*' && (text[i + 1] === '*' || text[i - 1] === '*')) continue;
      if (delimiter === '_' && isWordChar(text[i + 1])) continue;
      return i;
    }
  }
  return -1;
}

function findLinkEnd(text: string, openBracketIdx: number): {
  label: string;
  url: string;
  endIdx: number;
} | null {
  let closeBracketIdx = -1;
  for (let i = openBracketIdx + 1; i < text.length; i += 1) {
    if (text[i] === '\\' && i + 1 < text.length) {
      i += 1;
      continue;
    }
    if (text[i] === '\n' || text[i] === '[') return null;
    if (text[i] === ']') {
      closeBracketIdx = i;
      break;
    }
  }

  if (closeBracketIdx <= openBracketIdx + 1) return null;
  if (text[closeBracketIdx + 1] !== '(') return null;

  let depth = 1;
  let closeParenIdx = -1;
  for (let i = closeBracketIdx + 2; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '\n' || isWhitespace(ch)) return null;
    if (ch === '(') {
      depth += 1;
    } else if (ch === ')') {
      depth -= 1;
      if (depth === 0) {
        closeParenIdx = i;
        break;
      }
    }
  }

  if (closeParenIdx === -1) return null;
  const label = text.slice(openBracketIdx + 1, closeBracketIdx);
  const url = text.slice(closeBracketIdx + 2, closeParenIdx);
  if (!url) return null;

  return { label, url, endIdx: closeParenIdx + 1 };
}

function renderInline(
  text: string,
  allowLinks: boolean,
  keyPrefix: string,
  onLinkClick?: (url: string, label: string) => void,
): ReactNode[] {
  const nodes: ReactNode[] = [];
  let textBuffer = '';
  let tokenIndex = 0;

  const flushText = () => {
    if (textBuffer.length > 0) {
      nodes.push(textBuffer);
      textBuffer = '';
    }
  };

  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;

    // Backslash escape for markdown punctuation
    if (ch === '\\' && i + 1 < text.length && ESCAPABLE_PUNCTUATION.has(text[i + 1]!)) {
      textBuffer += text[i + 1]!;
      i += 2;
      continue;
    }

    // Inline code: `code`
    if (ch === '`') {
      const closeTick = text.indexOf('`', i + 1);
      if (closeTick > i + 1) {
        flushText();
        const code = text.slice(i + 1, closeTick);
        nodes.push(
          <code key={`${keyPrefix}-code-${tokenIndex++}`} className="gb-md-inline-code">
            {code}
          </code>,
        );
        i = closeTick + 1;
        continue;
      }
    }

    // Link: [label](url) with strict http/https allowlist
    if (allowLinks && ch === '[') {
      const linkMatch = findLinkEnd(text, i);
      if (linkMatch) {
        flushText();
        if (isSafeHttpUrl(linkMatch.url)) {
          const safeUrl = linkMatch.url.trim();
          nodes.push(
            <a
              key={`${keyPrefix}-link-${tokenIndex++}`}
              className="gb-md-link"
              href={safeUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(event) => {
                if (!onLinkClick) return;
                event.preventDefault();
                onLinkClick(safeUrl, linkMatch.label);
              }}
            >
              {renderInline(linkMatch.label, false, `${keyPrefix}-l${tokenIndex}`)}
            </a>,
          );
        } else {
          // Neutralize unsafe schemes (javascript:, data:, etc.) as plain text.
          textBuffer += text.slice(i, linkMatch.endIdx);
        }
        i = linkMatch.endIdx;
        continue;
      }
    }

    // Bold: **text**
    if (ch === '*' && text.startsWith('**', i) && !isWhitespace(text[i + 2]) && text[i + 2] !== '*') {
      const closeBold = findClosingDelimiter(text, i + 2, '**');
      if (closeBold > i + 2) {
        flushText();
        const inner = text.slice(i + 2, closeBold);
        nodes.push(
          <strong key={`${keyPrefix}-b-${tokenIndex++}`}>
            {renderInline(inner, allowLinks, `${keyPrefix}-b${tokenIndex}`, onLinkClick)}
          </strong>,
        );
        i = closeBold + 2;
        continue;
      }
    }

    // Italic: *text*
    if (ch === '*' && text[i + 1] !== '*' && !isWhitespace(text[i + 1])) {
      const closeItalic = findClosingDelimiter(text, i + 1, '*');
      if (closeItalic > i + 1) {
        flushText();
        const inner = text.slice(i + 1, closeItalic);
        nodes.push(
          <em key={`${keyPrefix}-em-${tokenIndex++}`}>
            {renderInline(inner, allowLinks, `${keyPrefix}-em${tokenIndex}`, onLinkClick)}
          </em>,
        );
        i = closeItalic + 1;
        continue;
      }
    }

    // Italic: _text_ (word-bounded so snake_case_identifiers stay untouched)
    if (
      ch === '_' &&
      !isWordChar(text[i - 1]) &&
      !isWhitespace(text[i + 1]) &&
      text[i + 1] !== '_'
    ) {
      const closeItalic = findClosingDelimiter(text, i + 1, '_');
      if (closeItalic > i + 1) {
        flushText();
        const inner = text.slice(i + 1, closeItalic);
        nodes.push(
          <em key={`${keyPrefix}-em-${tokenIndex++}`}>
            {renderInline(inner, allowLinks, `${keyPrefix}-em${tokenIndex}`, onLinkClick)}
          </em>,
        );
        i = closeItalic + 1;
        continue;
      }
    }

    textBuffer += ch;
    i += 1;
  }

  flushText();
  return nodes;
}

function isBlockStarter(line: string): boolean {
  return (
    FENCE_OPEN_RE.test(line) ||
    HEADING_RE.test(line) ||
    BLOCKQUOTE_RE.test(line) ||
    UL_ITEM_RE.test(line) ||
    OL_ITEM_RE.test(line)
  );
}

function parseBlocks(lines: string[], depth = 0): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  let idx = 0;

  while (idx < lines.length) {
    const line = lines[idx] ?? '';
    if (line.trim().length === 0) {
      idx += 1;
      continue;
    }

    const fenceMatch = line.match(FENCE_OPEN_RE);
    if (fenceMatch) {
      const lang = fenceMatch[1] ?? '';
      const codeLines: string[] = [];
      idx += 1;
      while (idx < lines.length) {
        const innerLine = lines[idx] ?? '';
        if (FENCE_CLOSE_RE.test(innerLine)) {
          idx += 1;
          break;
        }
        codeLines.push(innerLine);
        idx += 1;
      }
      blocks.push({ type: 'codeblock', lang, code: codeLines.join('\n') });
      continue;
    }

    const headingMatch = line.match(HEADING_RE);
    if (headingMatch) {
      const hashes = headingMatch[1] ?? '#';
      const level = Math.min(hashes.length, 3) as 1 | 2 | 3;
      blocks.push({ type: 'heading', level, text: headingMatch[2] ?? '' });
      idx += 1;
      continue;
    }

    if (BLOCKQUOTE_RE.test(line) && depth < MAX_BLOCKQUOTE_DEPTH) {
      const quoteLines: string[] = [];
      while (idx < lines.length) {
        const quoteMatch = (lines[idx] ?? '').match(BLOCKQUOTE_RE);
        if (!quoteMatch) break;
        quoteLines.push(quoteMatch[1] ?? '');
        idx += 1;
      }
      blocks.push({ type: 'blockquote', blocks: parseBlocks(quoteLines, depth + 1) });
      continue;
    }

    if (UL_ITEM_RE.test(line)) {
      const items: string[] = [];
      while (idx < lines.length) {
        const itemMatch = (lines[idx] ?? '').match(UL_ITEM_RE);
        if (!itemMatch) break;
        items.push(itemMatch[1] ?? '');
        idx += 1;
      }
      blocks.push({ type: 'list', ordered: false, items });
      continue;
    }

    if (OL_ITEM_RE.test(line)) {
      const items: string[] = [];
      while (idx < lines.length) {
        const itemMatch = (lines[idx] ?? '').match(OL_ITEM_RE);
        if (!itemMatch) break;
        items.push(itemMatch[1] ?? '');
        idx += 1;
      }
      blocks.push({ type: 'list', ordered: true, items });
      continue;
    }

    const paraLines: string[] = [];
    while (idx < lines.length) {
      const current = lines[idx] ?? '';
      if (current.trim().length === 0) break;
      if (paraLines.length > 0 && isBlockStarter(current)) break;
      paraLines.push(current);
      idx += 1;
    }
    if (paraLines.length > 0) {
      blocks.push({ type: 'paragraph', lines: paraLines });
    }
  }

  return blocks;
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const { t } = useI18n();
  const { copied, copy } = useCopyFeedback();

  return (
    <div className="gb-md-codeblock">
      <div className="gb-md-codeblock-header">
        <span className="gb-md-codeblock-lang">{lang}</span>
        <button
          type="button"
          className={`gb-md-codeblock-copy${copied ? ' gb-md-codeblock-copy--copied' : ''}`}
          aria-label={t.chat.copyCodeAriaLabel}
          onClick={() => void copy(code)}
        >
          {copied ? t.chat.copiedButton : t.chat.copyButton}
        </button>
      </div>
      <pre className="gb-md-pre">
        <code className={lang ? `language-${lang}` : undefined}>{code}</code>
      </pre>
    </div>
  );
}

function renderBlocks(
  blocks: MarkdownBlock[],
  keyPrefix: string,
  onLinkClick?: (url: string, label: string) => void,
): ReactNode[] {
  return blocks.map((block, index) => {
    const key = `${keyPrefix}-${index}`;
    switch (block.type) {
      case 'codeblock':
        return <CodeBlock key={key} lang={block.lang} code={block.code} />;

      case 'heading':
        return (
          <div key={key} className={`gb-md-heading gb-md-h${block.level}`}>
            {renderInline(block.text, true, key, onLinkClick)}
          </div>
        );

      case 'blockquote':
        return (
          <blockquote key={key} className="gb-md-quote">
            {renderBlocks(block.blocks, `${key}-q`, onLinkClick)}
          </blockquote>
        );

      case 'list': {
        const ListTag = block.ordered ? 'ol' : 'ul';
        return (
          <ListTag
            key={key}
            className={`gb-md-list ${block.ordered ? 'gb-md-ol' : 'gb-md-ul'}`}
          >
            {block.items.map((item, itemIdx) => (
              <li key={`${key}-li-${itemIdx}`} className="gb-md-li">
                {renderInline(item, true, `${key}-li-${itemIdx}`, onLinkClick)}
              </li>
            ))}
          </ListTag>
        );
      }

      case 'paragraph':
        return (
          <p key={key} className="gb-md-p">
            {block.lines.map((line, lineIdx) => (
              <Fragment key={`${key}-l-${lineIdx}`}>
                {lineIdx > 0 ? <br /> : null}
                {renderInline(line, true, `${key}-l-${lineIdx}`, onLinkClick)}
              </Fragment>
            ))}
          </p>
        );
    }
  });
}

/**
 * Pure-React, zero-dependency, strict XSS-safe Markdown renderer for chat messages.
 */
export function ChatMarkdown({ text, onLinkClick }: ChatMarkdownProps) {
  const normalized = text.replace(/\r\n?/g, '\n');
  const blocks = parseBlocks(normalized.split('\n'));

  return <div className="gb-md">{renderBlocks(blocks, 'md', onLinkClick)}</div>;
}
