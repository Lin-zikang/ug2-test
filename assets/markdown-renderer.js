(() => {
  'use strict';

  // Marked runs code-block/code-span tokenizers before reaching math inside them.
  // Never scan or replace text in the generated HTML.
  function closing(source, opener, closer, singleLine, allowBlank) {
    for (let i = opener.length; i < source.length; i++) {
      if (source[i] === '\n' && (singleLine || (!allowBlank && /^\n[ \t]*\n/.test(source.slice(i))))) return -1;
      if (!source.startsWith(closer, i)) continue;
      let slashes = 0;
      for (let j = i - 1; j >= 0 && source[j] === '\\'; j--) slashes++;
      if (slashes % 2 === 0) return i;
    }
    return -1;
  }

  function mathToken(source, block = false) {
    const start = block ? source.match(/^ {0,3}(\$\$|\\\[)/) : source.match(/^(\$\$|\\\[|\\\(|\$)/);
    if (!start) return;
    const opener = start[1];
    const offset = start[0].length - opener.length;
    const body = source.slice(offset);
    const closer = ({ '$': '$', '$$': '$$', '\\[': '\\]', '\\(': '\\)' })[opener];
    const end = closing(body, opener, closer, opener === '$', block);
    if (end < 0) return;
    const expression = body.slice(opener.length, end);
    if (!expression.trim()) return;
    if (opener === '$' && (/^\s|\s$/.test(expression) || /[0-9$]/.test(body[end + 1] || ''))) return;
    const length = offset + end + closer.length;
    let raw = source.slice(0, length);
    if (block) {
      const tail = source.slice(length).match(/^[ \t]*(?:\n|$)/);
      if (!tail) return;
      raw += tail[0];
    }
    return { type: block ? 'ug2MathBlock' : 'ug2MathInline', raw, expression: expression.trim(), display: block };
  }

  function renderMath(target, item, styled) {
    if (window.katex?.render) {
      try {
        window.katex.render(item.expression, target, {
          displayMode: item.display, throwOnError: false, strict: 'ignore',
          output: styled ? 'htmlAndMathml' : 'mathml', trust: false,
          maxExpand: 1000, maxSize: 50
        });
        return;
      } catch (_) { /* Show the original expression without sending it anywhere. */ }
    }
    target.classList.add('ug2-math-fallback');
    target.textContent = item.expression;
  }

  // Editor-only cache retains at most the previous preview's 160 distinct
  // small formulas. Detached trusted templates are never shared with live DOM.
  let previewMath = new Map();
  function render(source, { styled = true, cache = false } = {}) {
    if (!window.marked?.Marked || !window.DOMPurify?.isSupported) {
      const fragment = document.createDocumentFragment();
      const notice = document.createElement('p');
      notice.textContent = 'Markdown 渲染库不可用，以下为原文：';
      const pre = document.createElement('pre');
      pre.textContent = source;
      fragment.append(notice, pre);
      return fragment;
    }

    // Random per-render attribute value prevents user HTML from impersonating a
    // math token. No attacker-controlled string is ever treated as KaTeX HTML.
    const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
    const items = [];
    const nextCache = new Map();
    const placeholder = (token) => {
      const index = items.push(token) - 1;
      const tag = token.display ? 'div' : 'span';
      return `<${tag} data-ug2-math="${nonce}-${index}"></${tag}>${token.display ? '\n' : ''}`;
    };
    const parser = new window.marked.Marked({
      gfm: true, breaks: false, async: false,
      extensions: [{
        name: 'ug2MathBlock', level: 'block',
        start: src => {
          // Marked's start hook only shortens a paragraph when a complete block
          // formula starts on its own line.
          const re = /^ {0,3}(?:\$\$|\\\[)/gm;
          for (const match of src.matchAll(re)) {
            if (mathToken(src.slice(match.index), true)) return match.index;
          }
        },
        tokenizer: src => mathToken(src, true),
        renderer: placeholder
      }, {
        name: 'ug2MathInline', level: 'inline',
        start: src => src.search(/\$|\\[[(]/),
        tokenizer: src => mathToken(src),
        renderer: placeholder
      }]
    });
    // Clean untrusted Markdown HTML first. Math is then built exclusively by
    // KaTeX's DOM API in newly created elements with trust explicitly disabled.
    const fragment = window.DOMPurify.sanitize(parser.parse(String(source)), {
      USE_PROFILES: { html: true },
      RETURN_DOM_FRAGMENT: true,
      ADD_ATTR: ['target', 'rel'],
      FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select'],
      FORBID_ATTR: ['style']
    });
    for (const node of fragment.querySelectorAll('[data-ug2-math]')) {
      const id = node.getAttribute('data-ug2-math');
      node.removeAttribute('data-ug2-math');
      if (!id.startsWith(nonce + '-')) continue;
      const index = Number(id.slice(nonce.length + 1));
      const item = items[index];
      if (!item || !Number.isInteger(index)) continue;
      const target = document.createElement(item.display ? 'div' : 'span');
      target.className = item.display ? 'ug2-math-block' : 'ug2-math-inline';
      const cacheKey = cache && item.expression.length <= 2048
        ? JSON.stringify([window.katex?.version, styled, item.display, item.expression]) : null;
      const hit = cacheKey && (nextCache.get(cacheKey) || previewMath.get(cacheKey));
      if (hit) {
        node.replaceWith(hit.cloneNode(true));
        if (nextCache.size < 160) nextCache.set(cacheKey, hit);
      } else {
        renderMath(target, item, styled);
        if (cacheKey && nextCache.size < 160) nextCache.set(cacheKey, target.cloneNode(true));
        node.replaceWith(target);
      }
    }
    if (cache) previewMath = nextCache;
    for (const link of fragment.querySelectorAll('a[target="_blank"]')) {
      link.rel = 'noopener noreferrer';
    }
    return fragment;
  }

  window.UG2Markdown = { render };
})();
