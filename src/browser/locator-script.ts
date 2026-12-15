import type { ElementLocator } from '../core/types.js';

const SHARED_DOM_HELPERS = `
function normalize(str) {
  return String(str == null ? '' : str).replace(/\\s+/g, ' ').trim();
}

function matchesText(actual, expected, exact) {
  var a = normalize(actual);
  var e = normalize(expected);
  if (exact) {
    return a === e;
  }
  return a.toLowerCase().includes(e.toLowerCase());
}

function isVisible(el) {
  if (!el || !el.isConnected) return false;
  var cur = el;
  while (cur && cur.nodeType === 1) {
    var style = window.getComputedStyle(cur);
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      style.visibility === 'collapse' ||
      style.opacity === '0'
    ) {
      return false;
    }
    cur = cur.parentElement;
  }
  var rect = el.getBoundingClientRect();
  if (rect.width > 0 && rect.height > 0) return true;
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '')) {
    return !el.hasAttribute('hidden');
  }
  return false;
}

function getLabelText(labelEl) {
  var clone = labelEl.cloneNode(true);
  var nested = clone.querySelectorAll('input, select, textarea');
  for (var i = 0; i < nested.length; i++) {
    nested[i].remove();
  }
  return normalize(clone.textContent);
}

function getAssociatedLabelText(el) {
  var parts = [];
  if (el.id) {
    var labels = document.querySelectorAll('label');
    for (var i = 0; i < labels.length; i++) {
      if (labels[i].htmlFor === el.id) {
        var txt = getLabelText(labels[i]);
        if (txt) parts.push(txt);
      }
    }
  }
  var wrapping = el.closest('label');
  if (wrapping) {
    var wtxt = getLabelText(wrapping);
    if (wtxt && parts.indexOf(wtxt) === -1) parts.push(wtxt);
  }
  return parts.join(' ');
}

function getLabelledByText(el) {
  var attr = el.getAttribute('aria-labelledby');
  if (!attr) return '';
  var ids = attr.trim().split(/\\s+/);
  var parts = [];
  for (var i = 0; i < ids.length; i++) {
    var target = document.getElementById(ids[i]);
    if (target) {
      var t = normalize(target.textContent);
      if (t) parts.push(t);
    }
  }
  return parts.join(' ');
}

function getRole(el) {
  var explicit = el.getAttribute('role');
  if (explicit) {
    var first = explicit.trim().split(/\\s+/)[0];
    if (first) return first.toLowerCase();
  }
  var tag = el.tagName.toLowerCase();
  if (tag === 'button' || tag === 'summary') return 'button';
  if ((tag === 'a' || tag === 'area') && el.hasAttribute('href')) return 'link';
  if (tag === 'input') {
    var type = (el.getAttribute('type') || 'text').toLowerCase();
    if (type === 'button' || type === 'submit' || type === 'reset' || type === 'image') return 'button';
    if (type === 'checkbox') return 'checkbox';
    if (type === 'radio') return 'radio';
    if (type === 'range') return 'slider';
    if (type === 'number') return 'spinbutton';
    if (type === 'search') return 'searchbox';
    if (type === 'hidden') return '';
    return 'textbox';
  }
  if (tag === 'textarea') return 'textbox';
  if (tag === 'select') return el.multiple || el.size > 1 ? 'listbox' : 'combobox';
  if (tag === 'option') return 'option';
  if (/^h[1-6]$/.test(tag)) return 'heading';
  if (tag === 'img') return 'img';
  if (tag === 'ul' || tag === 'ol') return 'list';
  if (tag === 'li') return 'listitem';
  if (tag === 'nav') return 'navigation';
  if (tag === 'main') return 'main';
  if (tag === 'form') return 'form';
  if (tag === 'table') return 'table';
  if (tag === 'tr') return 'row';
  if (tag === 'td') return 'cell';
  if (tag === 'th') return 'columnheader';
  if (tag === 'dialog') return 'dialog';
  if (tag === 'progress') return 'progressbar';
  var ce = el.getAttribute('contenteditable');
  if (ce === '' || ce === 'true') return 'textbox';
  return '';
}

function getAccessibleName(el) {
  var labelledBy = getLabelledByText(el);
  if (labelledBy) return labelledBy;
  var ariaLabel = el.getAttribute('aria-label');
  if (ariaLabel && normalize(ariaLabel)) return normalize(ariaLabel);
  var assoc = getAssociatedLabelText(el);
  if (assoc) return assoc;
  var tag = el.tagName.toLowerCase();
  if (tag === 'img' || tag === 'area' || (tag === 'input' && (el.type || '').toLowerCase() === 'image')) {
    var alt = el.getAttribute('alt');
    if (alt) return normalize(alt);
  }
  if (tag === 'input') {
    var t = (el.type || '').toLowerCase();
    if ((t === 'button' || t === 'submit' || t === 'reset') && el.value) {
      return normalize(el.value);
    }
    var ph = el.getAttribute('placeholder');
    if (ph) return normalize(ph);
  }
  if (tag === 'textarea') {
    var tph = el.getAttribute('placeholder');
    if (tph) return normalize(tph);
  }
  var title = el.getAttribute('title');
  var content = normalize(el.innerText || el.textContent);
  return content || normalize(title);
}

function findMatches(locator) {
  var results = [];
  var seen = new Set();
  function pushUnique(el) {
    if (el && el.nodeType === 1 && !seen.has(el)) {
      seen.add(el);
      results.push(el);
    }
  }

  if (locator.by === 'css') {
    var els = document.querySelectorAll(locator.selector);
    for (var i = 0; i < els.length; i++) pushUnique(els[i]);
    return results;
  }

  if (locator.by === 'testId') {
    var allTestId = document.querySelectorAll('[data-testid]');
    for (var i = 0; i < allTestId.length; i++) {
      if (allTestId[i].getAttribute('data-testid') === locator.testId) {
        pushUnique(allTestId[i]);
      }
    }
    return results;
  }

  if (locator.by === 'placeholder') {
    var allPh = document.querySelectorAll('[placeholder]');
    for (var i = 0; i < allPh.length; i++) {
      if (matchesText(allPh[i].getAttribute('placeholder'), locator.placeholder, locator.exact)) {
        pushUnique(allPh[i]);
      }
    }
    return results;
  }

  if (locator.by === 'label') {
    var labels = document.querySelectorAll('label');
    for (var i = 0; i < labels.length; i++) {
      var lbl = labels[i];
      if (matchesText(getLabelText(lbl), locator.label, locator.exact)) {
        if (lbl.htmlFor) {
          pushUnique(document.getElementById(lbl.htmlFor));
        } else {
          var ctrl = lbl.querySelector('input:not([type="hidden"]), textarea, select, [role="textbox"], [role="combobox"], [role="checkbox"], [role="radio"]');
          pushUnique(ctrl);
        }
      }
    }
    var ariaEls = document.querySelectorAll('[aria-label]');
    for (var j = 0; j < ariaEls.length; j++) {
      if (matchesText(ariaEls[j].getAttribute('aria-label'), locator.label, locator.exact)) {
        pushUnique(ariaEls[j]);
      }
    }
    var labelledByEls = document.querySelectorAll('[aria-labelledby]');
    for (var k = 0; k < labelledByEls.length; k++) {
      if (matchesText(getLabelledByText(labelledByEls[k]), locator.label, locator.exact)) {
        pushUnique(labelledByEls[k]);
      }
    }
    return results;
  }

  if (locator.by === 'role') {
    var targetRole = locator.role.toLowerCase();
    var all = document.querySelectorAll('*');
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (getRole(el) !== targetRole) continue;
      if (locator.name !== undefined) {
        if (!matchesText(getAccessibleName(el), locator.name, locator.exact)) continue;
      }
      pushUnique(el);
    }
    return results;
  }

  if (locator.by === 'text') {
    var skip = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEMPLATE: 1, HEAD: 1, HTML: 1, BODY: 1 };
    var candidates = [];
    var all = document.querySelectorAll('*');
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (skip[el.tagName]) continue;
      if (el.getAttribute('data-glassbox-spotlight') === 'true') continue;
      var txt = '';
      if (el.tagName === 'INPUT') {
        var t = (el.type || '').toLowerCase();
        if (t === 'button' || t === 'submit' || t === 'reset') {
          txt = el.value || '';
        }
      } else {
        txt = el.innerText || el.textContent || '';
      }
      if (txt && matchesText(txt, locator.text, locator.exact)) {
        candidates.push(el);
      }
    }
    var candidateSet = new Set(candidates);
    var leafCandidates = candidates.filter(function (el) {
      for (var c = 0; c < candidates.length; c++) {
        if (candidates[c] !== el && el.contains(candidates[c])) {
          return false;
        }
      }
      return candidateSet.has(el);
    });
    for (var m = 0; m < leafCandidates.length; m++) pushUnique(leafCandidates[m]);
    for (var n = 0; n < candidates.length; n++) pushUnique(candidates[n]);
    return results;
  }

  return results;
}
`;

export function formatLocatorDescription(locator: ElementLocator): string {
  switch (locator.by) {
    case 'role':
      return locator.name !== undefined
        ? `role="${locator.role}" name="${locator.name}"`
        : `role="${locator.role}"`;
    case 'text':
      return `text="${locator.text}"`;
    case 'label':
      return `label="${locator.label}"`;
    case 'placeholder':
      return `placeholder="${locator.placeholder}"`;
    case 'testId':
      return `testId="${locator.testId}"`;
    case 'css':
      return `css="${locator.selector}"`;
  }
}

export function buildFindElementExpression(
  locator: ElementLocator,
  opts?: { visibleOnly?: boolean; scrollIntoView?: boolean },
): string {
  const visibleOnly = opts?.visibleOnly ?? true;
  const scrollIntoView = opts?.scrollIntoView ?? true;
  return `(() => {
    ${SHARED_DOM_HELPERS}
    const locator = ${JSON.stringify(locator)};
    let matches;
    try {
      matches = findMatches(locator);
    } catch (err) {
      return null;
    }
    const visible = matches.filter(isVisible);
    const chosen = ${visibleOnly ? 'visible[0] || null' : 'visible[0] || matches[0] || null'};
    if (chosen && ${scrollIntoView ? 'true' : 'false'} && typeof chosen.scrollIntoView === 'function') {
      try {
        chosen.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      } catch {
        chosen.scrollIntoView();
      }
    }
    return chosen;
  })()`;
}

export function buildDiagnoseLocatorExpression(locator: ElementLocator): string {
  const desc = formatLocatorDescription(locator);
  return `(() => {
    ${SHARED_DOM_HELPERS}
    const locator = ${JSON.stringify(locator)};
    const desc = ${JSON.stringify(desc)};
    let matches = [];
    let selectorError = '';
    try {
      matches = findMatches(locator);
    } catch (err) {
      selectorError = err && err.message ? err.message : String(err);
    }
    if (selectorError) {
      return 'Invalid locator (' + desc + '): ' + selectorError;
    }
    const visibleCount = matches.filter(isVisible).length;
    const interactive = [];
    const nodes = document.querySelectorAll('button, a[href], input, select, textarea, [role="button"]');
    for (let i = 0; i < nodes.length && interactive.length < 8; i++) {
      const el = nodes[i];
      if (!isVisible(el)) continue;
      const role = getRole(el) || el.tagName.toLowerCase();
      const name = getAccessibleName(el) || el.getAttribute('data-testid') || el.id || '';
      interactive.push(role + (name ? '("' + name.slice(0, 40) + '")' : ''));
    }
    const hiddenHint = matches.length > 0 && visibleCount === 0
      ? ' (' + matches.length + ' matching element(s) exist in DOM but are hidden)'
      : '';
    return 'Element not found for locator [' + desc + ']' + hiddenHint +
      ' on ' + window.location.href +
      (interactive.length ? '. Visible interactive elements: ' + interactive.join(', ') : '. No visible interactive elements found.');
  })()`;
}
