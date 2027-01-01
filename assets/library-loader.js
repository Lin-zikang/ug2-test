(() => {
  'use strict';

  // Same-origin, pinned npm releases. No unverified third-party executable fallback.
  const LOCAL = {
    marked: { url: 'vendor/marked.min.js?v=20270101-r1', integrity: 'sha384-gT8UDpagjnknqugpqHHGraLr6dvDauKhmSzmVXehFLhdrc5VCjooYfU6Tvi9E1R9' },
    purify: { url: 'vendor/purify.min.js?v=20270101-r1', integrity: 'sha384-yHtod8D4v/CSCd0FWEpU98w8EQ1K35trvRgcKcVv7bvcUR+2ucCDcgCTM/VNKUoU' },
    katex: { url: 'vendor/katex.min.js?v=20270101-r1', integrity: 'sha384-VVL6UGC6kQ++b9yjM/rz1o3O3gW50Ikpf0jLI0326AjIL9ZJfO6m1jiuXDMkB5he' },
    katexCss: { url: 'vendor/katex.min.css?v=20270101-r1', integrity: 'sha384-Se7Zxd1Bn8rBN7OauHpSpPwjW3Whv2867nTAvv3RoPfTC/u3d6bPh4dMe9HpXi7g' },
  };
  let lastProgress = 0;
  function reportProgress(percent, label) {
    lastProgress = Math.max(lastProgress, percent);
    const detail = { percent: lastProgress, label };
    window.UG2LibraryStatus = detail;
    window.dispatchEvent(new CustomEvent('ug2:library-progress', { detail }));
  }

  function load(asset, kind, test = () => true) {
    return new Promise((resolve, reject) => {
      const node = document.createElement(kind === 'style' ? 'link' : 'script');
      if (kind === 'style') {
        node.rel = 'stylesheet';
        node.href = asset.url;
      } else {
        node.src = asset.url;
        node.charset = 'UTF-8';
        node.async = true;
      }
      node.integrity = asset.integrity;
      node.crossOrigin = 'anonymous';
      const fail = message => {
        clearTimeout(timer);
        node.onload = node.onerror = null;
        node.remove();
        reject(new Error(message + asset.url));
      };
      const timer = setTimeout(() => fail('资源加载超时：'), 8000);
      node.onload = () => {
        clearTimeout(timer);
        if (test()) resolve(true);
        else fail('库未正确初始化：');
      };
      node.onerror = () => fail('资源加载或完整性校验失败：');
      document.head.appendChild(node);
    });
  }

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(error => {
      console.warn('Service Worker 注册失败，页面仍可在线使用。', error);
    });
  }

  reportProgress(8, '正在准备 Markdown 与 LaTeX…');
  const optional = promise => promise.catch(error => { console.warn(error); return false; });
  window.UG2LibrariesReady = Promise.all([
    load(LOCAL.marked, 'script', () => Boolean(window.marked?.Marked))
      .then(value => { reportProgress(35, 'Markdown 已就绪'); return value; }),
    load(LOCAL.purify, 'script', () => window.DOMPurify?.version === '3.5.3' && window.DOMPurify.isSupported)
      .then(value => { reportProgress(60, 'HTML 安全清洗已就绪'); return value; }),
    optional(load(LOCAL.katex, 'script', () => window.katex?.version === '0.19.8')),
    optional(load(LOCAL.katexCss, 'style'))
  ]).then(([marked, purify, katex, katexCss]) => {
    reportProgress(100, '渲染资源加载完成');
    return { marked, purify, katex, katexCss };
  });
})();
