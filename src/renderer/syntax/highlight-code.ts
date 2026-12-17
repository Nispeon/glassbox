import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import c from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';
import csharp from 'highlight.js/lib/languages/csharp';
import css from 'highlight.js/lib/languages/css';
import diff from 'highlight.js/lib/languages/diff';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import go from 'highlight.js/lib/languages/go';
import ini from 'highlight.js/lib/languages/ini';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import kotlin from 'highlight.js/lib/languages/kotlin';
import markdown from 'highlight.js/lib/languages/markdown';
import php from 'highlight.js/lib/languages/php';
import python from 'highlight.js/lib/languages/python';
import ruby from 'highlight.js/lib/languages/ruby';
import rust from 'highlight.js/lib/languages/rust';
import scss from 'highlight.js/lib/languages/scss';
import sql from 'highlight.js/lib/languages/sql';
import swift from 'highlight.js/lib/languages/swift';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';

export type SyntaxTokenCategory =
  | 'keyword'
  | 'function'
  | 'class'
  | 'string'
  | 'number'
  | 'comment'
  | 'property'
  | 'tag'
  | 'operator';

export interface SyntaxToken {
  text: string;
  category: SyntaxTokenCategory | null;
}

const LANGUAGES = [
  ['typescript', typescript],
  ['javascript', javascript],
  ['python', python],
  ['go', go],
  ['rust', rust],
  ['java', java],
  ['c', c],
  ['cpp', cpp],
  ['csharp', csharp],
  ['php', php],
  ['ruby', ruby],
  ['swift', swift],
  ['kotlin', kotlin],
  ['css', css],
  ['scss', scss],
  ['xml', xml],
  ['json', json],
  ['yaml', yaml],
  ['sql', sql],
  ['bash', bash],
  ['markdown', markdown],
  ['dockerfile', dockerfile],
  ['ini', ini],
  ['diff', diff],
] as const;

for (const [name, definition] of LANGUAGES) {
  hljs.registerLanguage(name, definition);
}

const EXTENSION_TO_LANGUAGE: Record<string, string> = {
  '.ts': 'typescript',
  '.tsx': 'typescript',
  '.mts': 'typescript',
  '.cts': 'typescript',
  '.js': 'javascript',
  '.jsx': 'javascript',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
  '.py': 'python',
  '.go': 'go',
  '.rs': 'rust',
  '.java': 'java',
  '.c': 'c',
  '.h': 'c',
  '.cpp': 'cpp',
  '.cc': 'cpp',
  '.hpp': 'cpp',
  '.cs': 'csharp',
  '.php': 'php',
  '.rb': 'ruby',
  '.swift': 'swift',
  '.kt': 'kotlin',
  '.css': 'css',
  '.scss': 'scss',
  '.html': 'xml',
  '.htm': 'xml',
  '.xml': 'xml',
  '.svg': 'xml',
  '.json': 'json',
  '.jsonc': 'json',
  '.yml': 'yaml',
  '.yaml': 'yaml',
  '.sql': 'sql',
  '.sh': 'bash',
  '.bash': 'bash',
  '.zsh': 'bash',
  '.md': 'markdown',
  '.mdx': 'markdown',
  '.dockerfile': 'dockerfile',
  '.toml': 'ini',
  '.ini': 'ini',
  '.diff': 'diff',
  '.patch': 'diff',
};

const HLJS_SCOPE_TO_CATEGORY: Record<string, SyntaxTokenCategory> = {
  // keyword
  'hljs-keyword': 'keyword',
  'hljs-meta': 'keyword',
  'hljs-doctag': 'keyword',
  'hljs-template-tag': 'keyword',
  // function
  'hljs-function': 'function',
  'hljs-built_in': 'function',
  // class
  'hljs-type': 'class',
  'hljs-class': 'class',
  'hljs-title': 'class',
  // string
  'hljs-string': 'string',
  'hljs-regexp': 'string',
  'hljs-symbol': 'string',
  'hljs-char': 'string',
  // number
  'hljs-number': 'number',
  'hljs-literal': 'number',
  // comment
  'hljs-comment': 'comment',
  // property
  'hljs-attr': 'property',
  'hljs-attribute': 'property',
  'hljs-property': 'property',
  'hljs-params': 'property',
  'hljs-variable': 'property',
  // tag
  'hljs-name': 'tag',
  'hljs-tag': 'tag',
  'hljs-selector-tag': 'tag',
  'hljs-selector-class': 'tag',
  'hljs-selector-id': 'tag',
  // operator
  'hljs-operator': 'operator',
  'hljs-punctuation': 'operator',
  'hljs-subst': 'operator',
};

const HTML_ENTITIES: Record<string, string> = {
  '&lt;': '<',
  '&gt;': '>',
  '&amp;': '&',
  '&quot;': '"',
  '&#x27;': "'",
  '&#39;': "'",
};

/**
 * Maps a file path or basename to a registered highlight.js language identifier.
 */
export function detectLanguageFromFile(filePath: string): string | null {
  const normalized = filePath.replace(/\\/g, '/').trim();
  if (!normalized) return null;

  const baseName = normalized.split('/').pop()?.toLowerCase() ?? '';
  if (!baseName) return null;

  if (baseName === 'dockerfile' || baseName.endsWith('.dockerfile')) {
    return 'dockerfile';
  }

  const dotIdx = baseName.lastIndexOf('.');
  if (dotIdx <= 0) return null;

  const ext = baseName.slice(dotIdx);
  return EXTENSION_TO_LANGUAGE[ext] ?? null;
}

function mapHljsClassesToCategory(classAttr: string): SyntaxTokenCategory | null {
  const classes = classAttr.trim().split(/\s+/).filter(Boolean);
  if (classes.length === 0) return null;

  if (classes.includes('hljs-title')) {
    if (classes.includes('function_')) return 'function';
    if (classes.includes('class_')) return 'class';
    return 'class';
  }

  for (const cls of classes) {
    const mapped = HLJS_SCOPE_TO_CATEGORY[cls];
    if (mapped) return mapped;
  }

  return null;
}

function extractClassAttr(tagContent: string): string {
  const doubleMatch = /\bclass="([^"]*)"/.exec(tagContent);
  if (doubleMatch) return doubleMatch[1] ?? '';
  const singleMatch = /\bclass='([^']*)'/.exec(tagContent);
  if (singleMatch) return singleMatch[1] ?? '';
  return '';
}

function pushToken(lineTokens: SyntaxToken[], text: string, category: SyntaxTokenCategory | null) {
  if (!text) return;
  const prev = lineTokens[lineTokens.length - 1];
  if (prev && prev.category === category) {
    prev.text += text;
  } else {
    lineTokens.push({ text, category });
  }
}

/**
 * Parses highlight.js HTML output (containing only `<span class="...">`, `</span>`,
 * and standard HTML entities) into per-line token arrays while carrying open scope
 * categories across newline boundaries.
 */
function parseHljsHtmlByLine(html: string, expectedLines: number): SyntaxToken[][] {
  const lines: SyntaxToken[][] = [[]];
  const categoryStack: (SyntaxTokenCategory | null)[] = [];
  let textBuffer = '';

  const flushText = () => {
    if (!textBuffer) return;
    const currentCategory = categoryStack[categoryStack.length - 1] ?? null;
    const targetLine = lines[lines.length - 1]!;
    pushToken(targetLine, textBuffer, currentCategory);
    textBuffer = '';
  };

  let i = 0;
  while (i < html.length) {
    const ch = html[i]!;

    if (ch === '\n') {
      flushText();
      lines.push([]);
      i += 1;
      continue;
    }

    if (ch === '<') {
      if (html.startsWith('</span>', i)) {
        flushText();
        categoryStack.pop();
        i += '</span>'.length;
        continue;
      }

      if (html.startsWith('<span', i)) {
        const closeIdx = html.indexOf('>', i + 5);
        if (closeIdx !== -1) {
          flushText();
          const tagInner = html.slice(i + 5, closeIdx);
          const mapped = mapHljsClassesToCategory(extractClassAttr(tagInner));
          const inherited = categoryStack[categoryStack.length - 1] ?? null;
          categoryStack.push(mapped ?? inherited);
          i = closeIdx + 1;
          continue;
        }
      }
    }

    if (ch === '&') {
      const semiIdx = html.indexOf(';', i + 1);
      if (semiIdx !== -1 && semiIdx - i <= 6) {
        const entity = html.slice(i, semiIdx + 1);
        const decoded = HTML_ENTITIES[entity];
        if (decoded !== undefined) {
          textBuffer += decoded;
          i = semiIdx + 1;
          continue;
        }
      }
    }

    textBuffer += ch;
    i += 1;
  }

  flushText();

  while (lines.length < expectedLines) {
    lines.push([]);
  }
  return lines.slice(0, expectedLines);
}

/**
 * Tokenizes a single line of code synchronously using highlight.js without DOM APIs.
 */
export function tokenizeCodeLine(line: string, language: string | null): SyntaxToken[] {
  if (!line) return [];
  if (!language || !hljs.getLanguage(language)) {
    return [{ text: line, category: null }];
  }

  try {
    const result = hljs.highlight(line, { language, ignoreIllegals: true });
    return parseHljsHtmlByLine(result.value, 1)[0] ?? [{ text: line, category: null }];
  } catch {
    return [{ text: line, category: null }];
  }
}

/**
 * Tokenizes a contiguous list of lines as a single block so multi-line constructs
 * (block comments, template literals) carry scope across line breaks.
 */
export function tokenizeCodeLines(lines: string[], language: string | null): SyntaxToken[][] {
  if (lines.length === 0) return [];
  if (!language || !hljs.getLanguage(language)) {
    return lines.map((line) => (line ? [{ text: line, category: null }] : []));
  }

  try {
    const block = lines.join('\n');
    const result = hljs.highlight(block, { language, ignoreIllegals: true });
    return parseHljsHtmlByLine(result.value, lines.length);
  } catch {
    return lines.map((line) => (line ? [{ text: line, category: null }] : []));
  }
}
