import type { BuiltinProviderPreset } from '../agents-config/types';

export type ChatMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string;
};

export type AskAIOptions = {
  model: string;
  messages: ChatMessage[];
  preset?: BuiltinProviderPreset;
  temperature?: number;
  max_tokens?: number;
  streamCallback?: (delta: string, fullText: string) => void;
  onValidJson?: (jsonObject: unknown) => void;
  onInvalidJson?: (rawText: string, error: Error) => void;
  timeoutMs?: number;
  baseURL?: string;
  apiKey?: string;
};

export const SYSTEM_PROMPT =
  "You are a Penpot design expert. Always answer with a single JSON code block and nothing else.\n" +
  'The JSON must strictly follow this schema:\n' +
  "{ type: 'board'|'rect'|'text'|'image', name: string, fill?: string, flex?: boolean, children?: array }\n" +
  'Do not include markdown fences or explanatory text.';

export async function askAI(options: AskAIOptions): Promise<string> {
  const timeoutMs = options.timeoutMs ?? 10_000;
  if (timeoutMs < 10_000) {
    throw makeAIError('timeoutMs 不能小于 10000', undefined, undefined, undefined);
  }

  const backend =
    options.model.startsWith('ollama/')
      ? 'ollama'
      : options.preset === 'anthropic'
        ? 'anthropic'
        : 'openai';
  const messages = withSystemPrompt(options.messages);

  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), timeoutMs);
  try {
    if (backend === 'ollama') {
      return await askOllama({ ...options, messages }, controller.signal);
    }
    if (backend === 'anthropic') {
      return await askAnthropic({ ...options, messages }, controller.signal);
    }
    return await askOpenAI({ ...options, messages }, controller.signal);
  } catch (err) {
    if (err instanceof Error) throw err;
    throw makeAIError('未知错误', undefined, undefined, undefined);
  } finally {
    clearTimeout(t);
  }
}

function withSystemPrompt(messages: ChatMessage[]): ChatMessage[] {
  return [{ role: 'system', content: SYSTEM_PROMPT }, ...messages];
}

async function askOpenAI(options: AskAIOptions & { messages: ChatMessage[] }, signal: AbortSignal) {
  const baseURL = (options.baseURL ?? 'https://api.openai.com/v1').replace(/\/$/, '');
  const url = `${baseURL}/chat/completions`;

  const apiKey = options.apiKey ?? '';
  if (!apiKey) throw makeAIError('缺少 API Key', url, undefined, undefined);

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: options.model,
      messages: options.messages,
      temperature: options.temperature ?? 0.2,
      max_tokens: options.max_tokens ?? 1024,
      stream: true,
    }),
    signal,
  }).catch((e: unknown) => {
    const cause = e instanceof Error ? e : undefined;
    const message = signal.aborted ? '请求超时' : '网络异常';
    const err = makeAIError(message, url, undefined, cause, undefined);
    options.onInvalidJson?.('', err);
    throw err;
  });

  if (!res.ok) {
    const text = await safeReadText(res);
    const err = makeAIError(`HTTP ${res.status}`, url, res.status, undefined, text);
    options.onInvalidJson?.(text, err);
    throw err;
  }

  const body = res.body;
  if (!body) {
    const err = makeAIError('空响应 body', url, res.status, undefined, undefined);
    options.onInvalidJson?.('', err);
    throw err;
  }

  const reader = body.getReader();
  return await streamAndParse({
    reader,
    decodeLine: (line) => parseOpenAILine(line),
    onDelta: options.streamCallback,
    onValidJson: options.onValidJson,
    onInvalidJson: options.onInvalidJson,
  });
}

async function askAnthropic(options: AskAIOptions & { messages: ChatMessage[] }, signal: AbortSignal) {
  const baseURL = (options.baseURL ?? 'https://api.anthropic.com/v1').replace(/\/$/, '');
  const url = `${baseURL}/messages`;
  const apiKey = options.apiKey ?? '';
  if (!apiKey) throw makeAIError('缺少 API Key', url, undefined, undefined);

  const { system, messages } = splitAnthropicSystem(options.messages);

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: options.model,
      messages,
      system,
      temperature: options.temperature ?? 0.2,
      max_tokens: options.max_tokens ?? 1024,
      stream: true,
    }),
    signal,
  }).catch((e: unknown) => {
    const cause = e instanceof Error ? e : undefined;
    const message = signal.aborted ? '请求超时' : '网络异常';
    const err = makeAIError(message, url, undefined, cause, undefined);
    options.onInvalidJson?.('', err);
    throw err;
  });

  if (!res.ok) {
    const text = await safeReadText(res);
    const err = makeAIError(`HTTP ${res.status}`, url, res.status, undefined, text);
    options.onInvalidJson?.(text, err);
    throw err;
  }

  const body = res.body;
  if (!body) {
    const err = makeAIError('空响应 body', url, res.status, undefined, undefined);
    options.onInvalidJson?.('', err);
    throw err;
  }

  const reader = body.getReader();
  return await streamAndParse({
    reader,
    decodeLine: (line) => parseAnthropicLine(line),
    onDelta: options.streamCallback,
    onValidJson: options.onValidJson,
    onInvalidJson: options.onInvalidJson,
  });
}

async function askOllama(options: AskAIOptions & { messages: ChatMessage[] }, signal: AbortSignal) {
  const url = 'http://localhost:11434/api/chat';
  const model = options.model.startsWith('ollama/') ? options.model.slice('ollama/'.length) : options.model;
  if (!model) throw makeAIError('缺少 Ollama 模型名', url, undefined, undefined);

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model,
      messages: options.messages,
      stream: true,
    }),
    signal,
  }).catch((e: unknown) => {
    const cause = e instanceof Error ? e : undefined;
    const message = signal.aborted ? '请求超时' : '网络异常';
    const err = makeAIError(message, url, undefined, cause, undefined);
    options.onInvalidJson?.('', err);
    throw err;
  });

  if (!res.ok) {
    const text = await safeReadText(res);
    const err = makeAIError(`HTTP ${res.status}`, url, res.status, undefined, text);
    options.onInvalidJson?.(text, err);
    throw err;
  }

  const body = res.body;
  if (!body) {
    const err = makeAIError('空响应 body', url, res.status, undefined, undefined);
    options.onInvalidJson?.('', err);
    throw err;
  }

  const reader = body.getReader();
  return await streamAndParse({
    reader,
    decodeLine: (line) => parseOllamaLine(line),
    onDelta: options.streamCallback,
    onValidJson: options.onValidJson,
    onInvalidJson: options.onInvalidJson,
  });
}

type DeltaDecoderResult =
  | { kind: 'delta'; delta: string }
  | { kind: 'done' }
  | { kind: 'skip' };

async function streamAndParse(options: {
  reader: ReadableStreamDefaultReader<Uint8Array>;
  decodeLine: (line: string) => DeltaDecoderResult;
  onDelta?: (delta: string, fullText: string) => void;
  onValidJson?: (jsonObject: unknown) => void;
  onInvalidJson?: (rawText: string, error: Error) => void;
}) {
  const decoder = new TextDecoder();
  let buf = '';
  let fullText = '';

  const jsonDetector = createJsonFenceDetector();
  let lastJsonError: Error | null = null;
  let gotValid = false;

  while (true) {
    const { done, value } = await options.reader.read();
    if (done) break;

    buf += decoder.decode(value, { stream: true });
    const lines = splitLines(buf);
    buf = lines.remainder;

    for (const line of lines.lines) {
      let decoded: DeltaDecoderResult;
      try {
        decoded = options.decodeLine(line);
      } catch (e: unknown) {
        const err = e instanceof Error ? e : new Error('流解析失败');
        options.onInvalidJson?.(fullText, err);
        throw err;
      }
      if (decoded.kind === 'skip') continue;
      if (decoded.kind === 'done') {
        buf = '';
        break;
      }

      fullText += decoded.delta;
      options.onDelta?.(decoded.delta, fullText);

      const extracted = jsonDetector(fullText);
      if (extracted && !gotValid) {
        try {
          const obj = JSON.parse(extracted) as unknown;
          gotValid = true;
          options.onValidJson?.(obj);
        } catch (e: unknown) {
          lastJsonError = e instanceof Error ? e : new Error('JSON.parse 失败');
        }
      }
    }
  }

  if (!gotValid) {
    const err = lastJsonError ?? new Error('AI 输出格式不符合规范');
    options.onInvalidJson?.(fullText, err);
  }

  return fullText;
}

function splitLines(input: string): { lines: string[]; remainder: string } {
  const lines: string[] = [];
  let start = 0;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    if (ch === 10) {
      const line = input.slice(start, i);
      lines.push(line.endsWith('\r') ? line.slice(0, -1) : line);
      start = i + 1;
    }
  }
  return { lines, remainder: input.slice(start) };
}

function parseOpenAILine(lineRaw: string): DeltaDecoderResult {
  const line = lineRaw.trim();
  if (!line) return { kind: 'skip' };
  if (!line.startsWith('data:')) return { kind: 'skip' };
  const payload = line.slice(5).trim();
  if (payload === '[DONE]') return { kind: 'done' };

  let parsed: unknown;
  try {
    parsed = JSON.parse(payload) as unknown;
  } catch (e: unknown) {
    throw makeAIError('OpenAI JSON 解析失败', undefined, undefined, e instanceof Error ? e : undefined, payload);
  }

  const delta = extractOpenAIDelta(parsed);
  if (!delta) return { kind: 'skip' };
  return { kind: 'delta', delta };
}

function parseAnthropicLine(lineRaw: string): DeltaDecoderResult {
  const line = lineRaw.trim();
  if (!line) return { kind: 'skip' };
  if (line.startsWith('event:')) return { kind: 'skip' };
  if (!line.startsWith('data:')) return { kind: 'skip' };
  const payload = line.slice(5).trim();
  if (!payload) return { kind: 'skip' };

  let parsed: unknown;
  try {
    parsed = JSON.parse(payload) as unknown;
  } catch (e: unknown) {
    throw makeAIError('Anthropic JSON 解析失败', undefined, undefined, e instanceof Error ? e : undefined, payload);
  }

  const delta = extractAnthropicDelta(parsed);
  if (delta.kind === 'done') return { kind: 'done' };
  if (delta.kind === 'skip') return { kind: 'skip' };
  return { kind: 'delta', delta: delta.delta };
}

function extractAnthropicDelta(
  parsed: unknown,
): { kind: 'delta'; delta: string } | { kind: 'done' } | { kind: 'skip' } {
  if (!isObject(parsed)) return { kind: 'skip' };
  const type = parsed.type;
  if (type === 'message_stop') return { kind: 'done' };
  if (type !== 'content_block_delta') return { kind: 'skip' };
  const delta = parsed.delta;
  if (!isObject(delta) || delta.type !== 'text_delta') return { kind: 'skip' };
  const text = delta.text;
  if (typeof text !== 'string' || text.length === 0) return { kind: 'skip' };
  return { kind: 'delta', delta: text };
}

function extractOpenAIDelta(parsed: unknown): string | null {
  if (!isObject(parsed)) return null;
  const choices = parsed.choices;
  if (!Array.isArray(choices) || choices.length === 0) return null;
  const first = choices[0];
  if (!isObject(first)) return null;
  const delta = first.delta;
  if (!isObject(delta)) return null;
  const content = delta.content;
  return typeof content === 'string' ? content : null;
}

function splitAnthropicSystem(messages: ChatMessage[]): { system: string; messages: Array<{ role: 'user' | 'assistant'; content: string }> } {
  let system = '';
  const out: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  for (const m of messages) {
    if (m.role === 'system') {
      system = system ? `${system}\n\n${m.content}` : m.content;
      continue;
    }
    out.push({ role: m.role, content: m.content });
  }
  return { system, messages: out };
}

function parseOllamaLine(lineRaw: string): DeltaDecoderResult {
  const line = lineRaw.trim();
  if (!line) return { kind: 'skip' };

  let parsed: unknown;
  try {
    parsed = JSON.parse(line) as unknown;
  } catch (e: unknown) {
    throw makeAIError('Ollama JSON 解析失败', undefined, undefined, e instanceof Error ? e : undefined, line);
  }

  if (!isObject(parsed)) return { kind: 'skip' };
  const done = parsed.done;
  if (done === true) return { kind: 'done' };
  const message = parsed.message;
  if (!isObject(message)) return { kind: 'skip' };
  const content = message.content;
  if (typeof content !== 'string') return { kind: 'skip' };
  return { kind: 'delta', delta: content };
}

function createJsonFenceDetector() {
  const open = '```json';
  const close = '```';
  let openIndex: number | null = null;
  return (text: string): string | null => {
    if (openIndex == null) {
      const idx = text.indexOf(open);
      if (idx === -1) return null;
      openIndex = idx + open.length;
    }
    const closeIdx = text.indexOf(close, openIndex);
    if (closeIdx === -1) return null;
    const raw = text.slice(openIndex, closeIdx);
    return raw.replace(/^\s*\r?\n/, '').trim();
  };
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

async function safeReadText(res: Response) {
  try {
    return await res.text();
  } catch {
    return '';
  }
}

function makeAIError(
  message: string,
  url: string | undefined,
  status: number | undefined,
  cause: Error | undefined,
  responseText?: string,
) {
  const err = new Error(message);
  (err as unknown as { url?: string }).url = url;
  (err as unknown as { status?: number }).status = status;
  (err as unknown as { responseText?: string }).responseText = responseText;
  (err as unknown as { cause?: Error }).cause = cause;
  return err;
}
