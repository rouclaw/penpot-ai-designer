import DOMPurifyFactory from 'dompurify';
import type { WindowLike } from 'dompurify';
import { renderMarkdown } from '../ui';

describe('Markdown 渲染与 XSS 过滤', () => {
  test('危险属性与脚本被移除', () => {
    const purifier = DOMPurifyFactory(window as unknown as WindowLike);

    const g = globalThis as unknown as {
      DOMPurify?: { sanitize: (dirty: string, config?: Record<string, unknown>) => string };
      marked?: { parse: (markdown: string) => string };
    };
    g.DOMPurify = purifier;
    g.marked = { parse: (m: string) => m };

    const md =
      '<img src=x onerror=alert(1) />\n\n<script>alert(1)</script>\n\n<a href="javascript:alert(1)">点我</a>';
    const html = renderMarkdown(md);

    expect(html).not.toMatch(/onerror/i);
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/javascript:/i);
  });
});
