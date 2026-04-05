import { askAI } from '../ai';
import { applyDesignConfigToJson, updateDesignConfig } from '../design-config';
import { TextDecoder as NodeTextDecoder } from 'node:util';

const g = globalThis as unknown as { TextDecoder?: typeof NodeTextDecoder };
g.TextDecoder = NodeTextDecoder;

function bodyFromChunks(chunks: string[]) {
  let i = 0;
  return {
    getReader() {
      return {
        async read() {
          if (i >= chunks.length) return { done: true, value: undefined as unknown as Uint8Array };
          const value = new Uint8Array(Buffer.from(chunks[i], 'utf8'));
          i += 1;
          return { done: false, value };
        },
      } as unknown as ReadableStreamDefaultReader<Uint8Array>;
    },
  } as unknown as ReadableStream<Uint8Array>;
}

function makeMockResponse(options: { status: number; body?: ReadableStream<Uint8Array> | null; text?: string }) {
  const status = options.status;
  const ok = status >= 200 && status < 300;
  return {
    ok,
    status,
    body: options.body ?? null,
    async text() {
      return options.text ?? '';
    },
  } as unknown as Response;
}

describe('askAI（OpenAI / Ollama）', () => {
  afterEach(() => {
    jest.useRealTimers();
    (globalThis as unknown as { fetch?: unknown }).fetch = undefined;
  });

  test('OpenAI：流式解析并触发 onValidJson', async () => {
    const json = { type: 'rect', name: '按钮', fill: '#1677ff' };
    const s = [
      `data: ${JSON.stringify({ choices: [{ delta: { content: '```json\n' } }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify(json) } }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [{ delta: { content: '\n```' } }] })}\n\n`,
      `data: [DONE]\n\n`,
    ];

    const valid: unknown[] = [];
    const onInvalidJson = jest.fn();
    (globalThis as unknown as { fetch: unknown }).fetch = jest.fn(async () => {
      return makeMockResponse({ status: 200, body: bodyFromChunks(s) });
    });

    const raw = await askAI({
      model: 'gpt-4',
      messages: [{ role: 'user', content: 'hi' }],
      baseURL: 'https://api.openai.com/v1',
      apiKey: 'x'.repeat(32),
      onValidJson: (obj) => valid.push(obj),
      onInvalidJson,
      timeoutMs: 10_000,
    });

    expect(raw).toContain('```json');
    expect(valid).toHaveLength(1);
    expect(valid[0]).toEqual(json);
    expect(onInvalidJson).not.toHaveBeenCalled();
  });

  test('Ollama：流式解析并触发 onValidJson', async () => {
    const json = { type: 'text', name: '标题', fill: '#111827' };
    const s = [
      `${JSON.stringify({ message: { content: '```json\n' }, done: false })}\n`,
      `${JSON.stringify({ message: { content: JSON.stringify(json) }, done: false })}\n`,
      `${JSON.stringify({ message: { content: '\n```' }, done: false })}\n`,
      `${JSON.stringify({ done: true })}\n`,
    ];

    const valid: unknown[] = [];
    const onInvalidJson = jest.fn();
    (globalThis as unknown as { fetch: unknown }).fetch = jest.fn(async () => {
      return makeMockResponse({ status: 200, body: bodyFromChunks(s) });
    });

    const raw = await askAI({
      model: 'ollama/llama3',
      messages: [{ role: 'user', content: 'hi' }],
      onValidJson: (obj) => valid.push(obj),
      onInvalidJson,
      timeoutMs: 10_000,
    });

    expect(raw).toContain('```json');
    expect(valid).toHaveLength(1);
    expect(valid[0]).toEqual(json);
    expect(onInvalidJson).not.toHaveBeenCalled();
  });

  test('非 200：抛出 Error 并带 responseText', async () => {
    (globalThis as unknown as { fetch: unknown }).fetch = jest.fn(async () => {
      return makeMockResponse({ status: 500, text: 'server error' });
    });

    const onInvalidJson = jest.fn();
    await expect(
      askAI({
        model: 'gpt-4',
        messages: [{ role: 'user', content: 'hi' }],
        baseURL: 'https://api.openai.com/v1',
        apiKey: 'x'.repeat(32),
        onInvalidJson,
        timeoutMs: 10_000,
      }),
    ).rejects.toMatchObject({ message: 'HTTP 500', responseText: 'server error' });
    expect(onInvalidJson).toHaveBeenCalledTimes(1);
  });

  test('流结束仍未拿到合法 JSON：触发 onInvalidJson', async () => {
    const s = [
      `data: ${JSON.stringify({ choices: [{ delta: { content: 'hello' } }] })}\n\n`,
      `data: [DONE]\n\n`,
    ];

    const invalid: unknown[] = [];
    (globalThis as unknown as { fetch: unknown }).fetch = jest.fn(async () => {
      return makeMockResponse({ status: 200, body: bodyFromChunks(s) });
    });

    await askAI({
      model: 'gpt-4',
      messages: [{ role: 'user', content: 'hi' }],
      baseURL: 'https://api.openai.com/v1',
      apiKey: 'x'.repeat(32),
      onInvalidJson: (rawText, error) => invalid.push({ rawText, error: error.message }),
      timeoutMs: 10_000,
    });

    expect(invalid).toHaveLength(1);
    expect((invalid[0] as { rawText: string }).rawText).toContain('hello');
  });

  test('OpenAI：SSE 行 JSON 解析失败会抛错并带 responseText', async () => {
    const s = [`data: {"choices":[\n\n`, `data: [DONE]\n\n`];
    (globalThis as unknown as { fetch: unknown }).fetch = jest.fn(async () => {
      return makeMockResponse({ status: 200, body: bodyFromChunks(s) });
    });

    const onInvalidJson = jest.fn();
    await expect(
      askAI({
        model: 'gpt-4',
        messages: [{ role: 'user', content: 'hi' }],
        baseURL: 'https://api.openai.com/v1',
        apiKey: 'x'.repeat(32),
        onInvalidJson,
        timeoutMs: 10_000,
      }),
    ).rejects.toMatchObject({ responseText: expect.any(String) });
    expect(onInvalidJson).toHaveBeenCalledTimes(1);
  });

  test('空 body：触发 onInvalidJson 并抛错', async () => {
    (globalThis as unknown as { fetch: unknown }).fetch = jest.fn(async () => {
      return makeMockResponse({ status: 200, body: null });
    });
    const onInvalidJson = jest.fn();
    await expect(
      askAI({
        model: 'gpt-4',
        messages: [{ role: 'user', content: 'hi' }],
        baseURL: 'https://api.openai.com/v1',
        apiKey: 'x'.repeat(32),
        onInvalidJson,
        timeoutMs: 10_000,
      }),
    ).rejects.toMatchObject({ message: '空响应 body' });
    expect(onInvalidJson).toHaveBeenCalledTimes(1);
  });
});

describe('风格切换：applyDesignConfigToJson', () => {
  test('fill / borderRadius / colorToken 与 designConfig 一致', () => {
    const cfg = updateDesignConfig({ style: 'ant', borderRadius: 2, density: 'compact' });
    const node = {
      type: 'board',
      name: '画板',
      children: [{ type: 'rect', name: '按钮' }],
    };
    const styled = applyDesignConfigToJson(node, cfg);
    expect(styled).not.toBeNull();
    const root = styled as NonNullable<typeof styled>;
    expect(root.fill).toBe(cfg.colorToken.background);
    expect(root.colorToken).toEqual(cfg.colorToken);
    expect(root.children?.[0]?.fill).toBe(cfg.colorToken.primary);
    expect(root.children?.[0]?.borderRadius).toBe(cfg.borderRadius);
  });
});
