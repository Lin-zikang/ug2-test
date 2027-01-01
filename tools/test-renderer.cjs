// Optional development regression suite. No dependencies are needed at runtime.
// npm install --no-save --no-package-lock jsdom@26
// node --test tools/test-renderer.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { JSDOM } = require('jsdom');

const root = path.resolve(__dirname, '..');
const read = filename => fs.readFileSync(path.join(root, filename), 'utf8').replace(/^\uFEFF/, '');
const dom = new JSDOM('<!doctype html>', { url: 'https://localhost/', runScripts: 'outside-only' });
const w = dom.window;
for (const file of ['vendor/marked.min.js', 'vendor/purify.min.js', 'vendor/katex.min.js', 'assets/markdown-renderer.js']) {
  w.eval(read(file));
}
function render(source, options) {
  const div = w.document.createElement('div');
  div.append(w.UG2Markdown.render(source, options));
  return div;
}
const annotations = div => [...div.querySelectorAll('annotation[encoding="application/x-tex"]')].map(n => n.textContent);

test('inline, multiline and block math preserve MathML and correct structure', () => {
  const div = render('中文 $x$，\\(a +\nb\\)\n$$\n\\sqrt{x}\n$$\n后文\n\\[y^2\\]\n结束');
  assert.deepEqual(annotations(div), ['x', 'a +\nb', '\\sqrt{x}', 'y^2']);
  assert.equal(div.querySelectorAll('semantics').length, 4);
  assert.equal(div.querySelectorAll('.ug2-math-block').length, 2);
  assert.equal(div.querySelectorAll('p .ug2-math-block, br').length, 0);
  assert.ok(div.querySelector('svg')); // KaTeX's radical needs its generated SVG.
});

test('fenced, indented, inline code and currency are not misparsed', () => {
  const div = render('    $x$\n\n`$y$`\n\n~~~\n$z$\n~~~\n\n价格 $5-$10 元；公式 $a$。');
  assert.deepEqual(annotations(div), ['a']);
  assert.deepEqual([...div.querySelectorAll('code')].map(n => n.textContent), ['$x$\n', '$y$', '$z$\n']);
  assert.match(div.textContent, /价格 \$5-\$10 元/);
});

test('literal placeholders, escapes and standard Markdown survive', () => {
  const div = render('UG2MATHTOKEN0END <span data-ug2-math="0">保留</span> \\$x$ **加粗** $y$');
  assert.deepEqual(annotations(div), ['y']);
  assert.match(div.textContent, /UG2MATHTOKEN0END 保留 \$x\$/);
  assert.equal(div.querySelector('strong').textContent, '加粗');
  assert.equal(div.querySelectorAll('[data-ug2-math]').length, 0);
});

test('untrusted HTML, script URLs and KaTeX trust commands stay inert', () => {
  const div = render('<img src=x onerror="window.bad=1"><script>window.bad=2</script><span style="position:fixed">普通</span>[bad](javascript:alert(1)) $\\href{javascript:alert(1)}{x}$');
  // Inline style is intentionally allowed again to match the original site; scripts and handlers remain removed.
  assert.equal(div.querySelectorAll('script,[onerror],a[href^="javascript:"]').length, 0);
  assert.equal(w.bad, undefined);
});

test('CSS failure yields MathML; KaTeX failure falls back to the formula image API', () => {
  const mathml = render('$x$', { styled: false });
  assert.ok(mathml.querySelector('math'));
  assert.equal(mathml.querySelector('.katex-html'), null);
  const katex = w.katex;
  try {
    w.katex = undefined;
    const div = render('中文 $x$');
    assert.match(div.textContent, /中文/);
    const img = div.querySelector('img');
    assert.ok(img);
    assert.match(img.getAttribute('src'), /^https:\/\/www\.zhihu\.com\/equation\?tex=/);
    assert.equal(img.getAttribute('alt'), 'x');
  } finally { w.katex = katex; }
});

test('preview cache returns independent DOM and refreshes changed formulas', () => {
  const first = render('$x$ $y$', { cache: true });
  first.querySelector('annotation').textContent = 'changed DOM';
  const second = render('$x$ $z$', { cache: true });
  assert.deepEqual(annotations(second), ['x', 'z']);
});

test('published Chinese text files decrypt and the reference article has 123 intact formulas', async () => {
  const key = read('assets/community.js').match(/const SUBMISSION_KEY = '([^']+)'/)[1];
  const secret = await crypto.webcrypto.subtle.importKey('raw', Buffer.from(key), 'PBKDF2', false, ['deriveKey']);
  const files = fs.readdirSync(path.join(root, 'content/published')).filter(f => f.endsWith('.txt'));
  for (const file of files) {
    const envelope = JSON.parse(read('content/published/' + file));
    const enc = envelope.encryption;
    const derived = await crypto.webcrypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: Buffer.from(enc.salt, 'base64'), iterations: enc.iterations, hash: 'SHA-256' },
      secret, { name: 'AES-GCM', length: 256 }, false, ['decrypt']
    );
    const plain = await crypto.webcrypto.subtle.decrypt(
      { name: 'AES-GCM', iv: Buffer.from(enc.iv, 'base64') }, derived, Buffer.from(enc.data, 'base64')
    );
    const item = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(plain));
    assert.ok(item.title && item.creator && item.markdown);
    if (file.includes('蚂蚁圆柱问题')) {
      const div = render(item.markdown);
      assert.equal(div.querySelectorAll('math').length, 123);
      assert.equal(annotations(div).length, 123);
      assert.equal(div.querySelectorAll('semantics').length, 123);
      assert.equal(div.querySelectorAll('.ug2-math-block').length, 55);
      assert.equal(div.querySelectorAll('p .ug2-math-block, br').length, 0);
    }
  }
  console.log('Validated published files:', files.length);
});
