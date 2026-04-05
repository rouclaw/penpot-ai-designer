import { askAI } from '../src/services/ai';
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

describe('services/ai 错误分支', () => {
  afterEach(() => {
    jest.useRealTimers();
    (globalThis as unknown as { fetch?: unknown }).fetch = undefined;
  });

  test('OpenAI 缺少 apiKey：抛错', async () => {
    await expect(
      askAI({
        model: 'gpt-4',
        messages: [{ role: 'user', content: 'hi' }],
        baseURL: 'https://api.openai.com/v1',
        apiKey: '',
        timeoutMs: 10_000,
      }),
    ).rejects.toThrow('缺少 API Key');
  });

  test('Ollama 行为：JSON 解析失败会触发 onInvalidJson 并抛错', async () => {
    const s = ['{bad json}\n'];
    const onInvalidJson = jest.fn();
    (globalThis as unknown as { fetch: unknown }).fetch = jest.fn(async () => {
      return {
        ok: true,
        status: 200,
        body: bodyFromChunks(s),
        async text() {
          return '';
        },
      } as unknown as Response;
    });

    await expect(
      askAI({
        model: 'ollama/llama3',
        messages: [{ role: 'user', content: 'hi' }],
        onInvalidJson,
        timeoutMs: 10_000,
      }),
    ).rejects.toThrow('Ollama JSON 解析失败');
    expect(onInvalidJson).toHaveBeenCalledTimes(1);
  });

  test('Ollama：ok 但 body 为空会触发 onInvalidJson 并抛错', async () => {
    const onInvalidJson = jest.fn();
    (globalThis as unknown as { fetch: unknown }).fetch = jest.fn(async () => {
      return {
        ok: true,
        status: 200,
        body: null,
        async text() {
          return '';
        },
      } as unknown as Response;
    });

    await expect(
      askAI({
        model: 'ollama/llama3',
        messages: [{ role: 'user', content: 'hi' }],
        onInvalidJson,
        timeoutMs: 10_000,
      }),
    ).rejects.toThrow('空响应 body');
    expect(onInvalidJson).toHaveBeenCalledTimes(1);
  });

  test('流结束仍无合法 JSON：但 fence 内 JSON.parse 失败会触发 onInvalidJson', async () => {
    const s = [
      `data: ${JSON.stringify({ choices: [{ delta: { content: '```json\n' } }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [{ delta: { content: '{bad}' } }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [{ delta: { content: '\n```' } }] })}\n\n`,
      `data: [DONE]\n\n`,
    ];

    const onInvalidJson = jest.fn();
    (globalThis as unknown as { fetch: unknown }).fetch = jest.fn(async () => {
      return {
        ok: true,
        status: 200,
        body: bodyFromChunks(s),
        async text() {
          return '';
        },
      } as unknown as Response;
    });

    await askAI({
      model: 'gpt-4',
      messages: [{ role: 'user', content: 'hi' }],
      baseURL: 'https://api.openai.com/v1',
      apiKey: 'x'.repeat(32),
      onInvalidJson,
      timeoutMs: 10_000,
    });

    expect(onInvalidJson).toHaveBeenCalledTimes(1);
  });

  test('safeReadText：res.text 抛错时 responseText 为空字符串', async () => {
    const onInvalidJson = jest.fn();
    (globalThis as unknown as { fetch: unknown }).fetch = jest.fn(async () => {
      return {
        ok: false,
        status: 500,
        body: null,
        async text() {
          throw new Error('nope');
        },
      } as unknown as Response;
    });

    await expect(
      askAI({
        model: 'gpt-4',
        messages: [{ role: 'user', content: 'hi' }],
        baseURL: 'https://api.openai.com/v1',
        apiKey: 'x'.repeat(32),
        onInvalidJson,
        timeoutMs: 10_000,
      }),
    ).rejects.toMatchObject({ message: 'HTTP 500', responseText: '' });
    expect(onInvalidJson).toHaveBeenCalledTimes(1);
  });

  test('超时：触发 onInvalidJson，并抛出请求超时', async () => {
    jest.useFakeTimers();
    const onInvalidJson = jest.fn();

    (globalThis as unknown as { fetch: unknown }).fetch = jest.fn((_url: string, init?: RequestInit) => {
      const signal = init?.signal;
      return new Promise<Response>((_resolve, reject) => {
        if (signal) {
          if (signal.aborted) {
            reject(new Error('aborted'));
            return;
          }
          signal.addEventListener('abort', () => reject(new Error('aborted')));
        }
      });
    });

    const p = askAI({
      model: 'gpt-4',
      messages: [{ role: 'user', content: 'hi' }],
      baseURL: 'https://api.openai.com/v1',
      apiKey: 'x'.repeat(32),
      onInvalidJson,
      timeoutMs: 10_000,
    });

    await Promise.resolve();
    jest.advanceTimersByTime(10_000);
    await expect(p).rejects.toThrow('请求超时');
    expect(onInvalidJson).toHaveBeenCalledTimes(1);
  });
});
