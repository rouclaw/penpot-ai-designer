import { PenpotRenderer } from './renderer/penpot-renderer';
import type { AINode } from './renderer/penpot-renderer';
import { applyPatch, buildElementSnapshot, requestUpdatePatch } from './main/updateElement';

type JsonValue = null | boolean | number | string | JsonValue[] | { [k: string]: JsonValue };

type AiDesignPayload = {
  prompt: string;
  attachments: {
    id: string;
    name: string;
    mime: string;
    size: number;
    kind: 'text' | 'json' | 'image' | 'svg';
    data: string;
  }[];
  config: {
    baseURL: string;
    apiKey: string;
    model: string;
    theme?: string;
  };
  design?: AINode;
};

type UpdateSelectedPayload = {
  instruction: string;
  config: {
    pluginOrigin: string;
  };
};

type IncomingMessage = {
  uuid: string;
  action: string;
  payload: JsonValue;
};

type OutgoingMessage =
  | { uuid: string; success: true; data: JsonValue }
  | { uuid: string; success: false; error: { message: string; code?: string } };

type PenpotViewport = { center: { x: number; y: number } };

type PenpotHistory = {
  undoBlockBegin: () => string;
  undoBlockFinish: (blockId: string) => void;
  undo?: () => void;
};

type PenpotUI = {
  open: (title: string, url: string, options?: { width?: number; height?: number }) => void;
  onMessage: (handler: (message: unknown) => void) => void;
  sendMessage: (message: unknown) => void;
};

type PenpotRectangle = {
  x: number;
  y: number;
  resize: (width: number, height: number) => void;
  fills: { fillColor: string }[];
};

type PenpotText = {
  x: number;
  y: number;
  fontSize: string;
  fontFamily: string;
  fontId: string;
  fontVariantId: string;
  fills: { fillColor: string }[];
};

type PenpotAPI = {
  theme: string;
  ui: PenpotUI;
  viewport: PenpotViewport & {
    centerOn?: (id: string) => void | Promise<void>;
  };
  history: PenpotHistory;
  createRectangle: () => PenpotRectangle;
  createText: (text: string) => PenpotText;
  selection?: unknown[];
  updateElement?: (id: string, patch: Record<string, unknown>) => void | Promise<void>;
  queryElement?: (id: string) => unknown;
  closePlugin: () => void;
};

declare const penpot: PenpotAPI;

let started = false;

export function init() {
  if (started) return;
  started = true;

  penpot.ui.open('Penpot AI Designer', `dist/ui.html?theme=${encodeURIComponent(penpot.theme)}`, {
    width: 400,
    height: 640,
  });

  penpot.ui.onMessage((raw: unknown) => {
    const parsed = parseIncoming(raw);
    if (!parsed) return;
    const frozenPayload = deepFreeze(parsed.payload);
    void dispatch(parsed.uuid, parsed.action, frozenPayload);
  });
}

export function destroy() {
  if (!started) return;
  started = false;
  try {
    penpot.closePlugin();
  } catch {
    return;
  }
}

const penpotRef = (globalThis as unknown as { penpot?: PenpotAPI }).penpot;
if (penpotRef) {
  init();
}

async function dispatch(uuid: string, action: string, payload: JsonValue) {
  try {
    const result = await withTimeout(handleAction(action, payload), 10_000);
    send({ uuid, success: true, data: result });
  } catch (err) {
    const message = err instanceof Error ? err.message : '未知错误';
    send({ uuid, success: false, error: { message } });
  }
}

function send(message: OutgoingMessage) {
  penpot.ui.sendMessage(message);
}

function parseIncoming(raw: unknown): IncomingMessage | null {
  if (!isObject(raw)) return null;
  const uuid = typeof raw.uuid === 'string' ? raw.uuid : null;
  const action = typeof raw.action === 'string' ? raw.action : null;
  const payload = raw.payload as JsonValue | undefined;
  if (!uuid || !action) return null;
  if (!isJsonValue(payload)) return null;
  return { uuid, action, payload };
}

async function handleAction(action: string, payload: JsonValue): Promise<JsonValue> {
  if (action === 'ai-design') {
    const parsed = parseAiDesignPayload(payload);
    if (!parsed) throw new Error('参数不合法：ai-design');
    return await handleAiDesign(parsed);
  }
  if (action === 'get-selection') {
    const selection = Array.isArray(penpot.selection) ? penpot.selection : [];
    return { count: selection.length } as unknown as JsonValue;
  }
  if (action === 'undo') {
    penpot.history.undo?.();
    return { ok: true } as unknown as JsonValue;
  }
  if (action === 'update-selected') {
    const parsed = parseUpdateSelectedPayload(payload);
    if (!parsed) throw new Error('参数不合法：update-selected');
    return await handleUpdateSelected(parsed);
  }
  throw new Error(`不支持的 action：${action}`);
}

async function handleAiDesign(payload: AiDesignPayload): Promise<JsonValue> {
  const prompt = payload.prompt.trim();
  const viewport = penpot.viewport;
  const centerX = viewport.center.x;
  const centerY = viewport.center.y;

  const blockId = penpot.history.undoBlockBegin();
  try {
    const created: string[] = [];

    try {
      if (payload.design) {
        const renderer = new PenpotRenderer({
          theme: payload.config.theme ?? '',
          onProgress: (name) => sendUIEvent({ type: 'progress', payload: `正在创建： ${name} ` }),
        });
        const root = await renderer.render(payload.design);
        if (typeof root.x === 'number') root.x = centerX;
        if (typeof root.y === 'number') root.y = centerY;
        const newBoardId = getShapeId(root);
        if (newBoardId) await centerOnDebounced(newBoardId);
        sendUIEvent({ type: 'progress-done' });
        created.push(`渲染树：${payload.design.type} / ${payload.design.name}`);
      } else {
        const plan = parsePromptToPlan(prompt);

        if (plan.rectangle) {
          sendUIEvent({ type: 'progress', payload: `正在创建： 矩形 ` });
          const rect = penpot.createRectangle();
          rect.resize(plan.rectangle.width, plan.rectangle.height);
          rect.x = centerX - plan.rectangle.width / 2;
          rect.y = centerY - plan.rectangle.height / 2;
          rect.fills = [{ fillColor: plan.rectangle.fill }];
          created.push(`矩形 ${plan.rectangle.width}×${plan.rectangle.height}，填充 ${plan.rectangle.fill}`);
        }

        if (plan.text) {
          sendUIEvent({ type: 'progress', payload: `正在创建： 文本 ` });
          const txt = penpot.createText(plan.text.value);
          txt.x = centerX - 80;
          txt.y = centerY - 12;
          txt.fontSize = '16';
          txt.fontFamily = 'Work Sans';
          txt.fontId = 'gfont-work-sans';
          txt.fontVariantId = 'regular';
          txt.fills = [{ fillColor: '#111827' }];
          created.push(`文本：“${plan.text.value}”`);
        }

        if (created.length === 0) {
          sendUIEvent({ type: 'progress', payload: `正在创建： 默认矩形 ` });
          const rect = penpot.createRectangle();
          rect.resize(200, 120);
          rect.x = centerX - 100;
          rect.y = centerY - 60;
          rect.fills = [{ fillColor: '#2563eb' }];
          created.push('默认矩形 200×120，填充 #2563eb');
        }

        sendUIEvent({ type: 'progress-done' });
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : '创建失败';
      sendUIEvent({ type: 'progress-error', payload: msg });
      throw e;
    }

    const attachmentInfo = payload.attachments.map((a) => `${a.name} (${a.mime}, ${a.size}B)`);
    const summary = [
      `已执行 ai-design。`,
      `提示词：${prompt || '（空）'}`,
      `创建：${created.join('；')}`,
      attachmentInfo.length ? `附件：${attachmentInfo.join('、')}` : `附件：无`,
    ].join('\n');

    return { success: true, data: { summary } } as unknown as JsonValue;
  } finally {
    penpot.history.undoBlockFinish(blockId);
  }
}

async function handleUpdateSelected(payload: UpdateSelectedPayload): Promise<JsonValue> {
  const selection = Array.isArray(penpot.selection) ? penpot.selection : [];
  if (selection.length !== 1) {
    throw new Error('请单选需要修改的元素');
  }
  const element = selection[0];
  const snapshot = buildElementSnapshot(element);
  if (!snapshot) throw new Error('无法读取选中元素信息');

  try {
    sendUIEvent({ type: 'progress', payload: `正在修改： ${snapshot.name} ` });
    const patch = await requestUpdatePatch({
      pluginOrigin: payload.config.pluginOrigin,
      instruction: payload.instruction,
      element: snapshot,
      timeoutMs: 8000,
    });
    const applied = await applyPatch({ penpot, element, patch });
    sendUIEvent({ type: 'progress-done' });
    sendUIEvent({ type: 'element-updated', payload: { id: snapshot.id, name: snapshot.name, newAttributes: applied } });
    return { success: true } as unknown as JsonValue;
  } catch (e: unknown) {
    console.error(e);
    const msg = e instanceof Error ? e.message : '修改失败，请重试';
    sendUIEvent({ type: 'progress-error', payload: msg });
    throw new Error('修改失败，请重试');
  }
}

function sendUIEvent(message: unknown) {
  const p = (globalThis as unknown as { parent?: { postMessage?: (m: unknown, origin: string) => void } }).parent;
  if (p && typeof p.postMessage === 'function') {
    p.postMessage(message, '*');
    return;
  }
  penpot.ui.sendMessage(message);
}

function getShapeId(shape: unknown) {
  if (!shape || typeof shape !== 'object') return null;
  const id = (shape as Record<string, unknown>).id;
  return typeof id === 'string' ? id : null;
}

let centerOnTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
let centerOnLast: { id: string; resolve: () => void } | null = null;

function centerOnDebounced(id: string): Promise<void> {
  if (centerOnLast) centerOnLast.resolve();
  if (centerOnTimer != null) globalThis.clearTimeout(centerOnTimer);
  return new Promise<void>((resolve) => {
    centerOnLast = { id, resolve };
    centerOnTimer = globalThis.setTimeout(async () => {
      const current = centerOnLast;
      centerOnLast = null;
      centerOnTimer = null;
      if (!current) return;
      const fn = penpot.viewport.centerOn;
      if (typeof fn === 'function') await Promise.resolve(fn(current.id));
      current.resolve();
    }, 500);
  });
}

function parseUpdateSelectedPayload(payload: JsonValue): UpdateSelectedPayload | null {
  if (!isObject(payload)) return null;
  const instruction = typeof payload.instruction === 'string' ? payload.instruction : null;
  const config = isObject(payload.config) ? payload.config : null;
  const pluginOrigin = config && typeof config.pluginOrigin === 'string' ? config.pluginOrigin : null;
  if (!instruction || !pluginOrigin) return null;
  return { instruction, config: { pluginOrigin } };
}

function parsePromptToPlan(prompt: string) {
  const rectangle = parseRectangle(prompt);
  const text = parseText(prompt);
  return { rectangle, text };
}

function parseRectangle(prompt: string) {
  if (!prompt.includes('矩形') && !prompt.toLowerCase().includes('rectangle')) return null;
  const size = prompt.match(/(\d{2,4})\s*[×xX]\s*(\d{2,4})/) ?? prompt.match(/宽\s*(\d{2,4}).*高\s*(\d{2,4})/);
  const width = size ? clampInt(Number(size[1]), 10, 4000, 200) : 200;
  const height = size ? clampInt(Number(size[2]), 10, 4000, 120) : 120;

  const hex = prompt.match(/#([0-9a-fA-F]{6})/);
  const fill = hex ? `#${hex[1]}` : guessColor(prompt) ?? '#2563eb';

  return { width, height, fill };
}

function parseText(prompt: string) {
  const m = prompt.match(/“([^”]{1,200})”/) ?? prompt.match(/"([^"]{1,200})"/);
  if (m) return { value: m[1] };
  if (prompt.includes('文本') || prompt.includes('文字')) {
    const after = prompt.split(/文本|文字/).slice(1).join(' ').trim();
    if (after) return { value: after.slice(0, 120) };
  }
  return null;
}

function guessColor(prompt: string) {
  if (prompt.includes('红')) return '#dc2626';
  if (prompt.includes('绿')) return '#16a34a';
  if (prompt.includes('黄')) return '#ca8a04';
  if (prompt.includes('黑')) return '#111827';
  if (prompt.includes('白')) return '#ffffff';
  if (prompt.includes('灰')) return '#6b7280';
  if (prompt.includes('紫')) return '#7c3aed';
  if (prompt.includes('蓝')) return '#2563eb';
  return null;
}

function clampInt(value: number, min: number, max: number, fallback: number) {
  if (!Number.isFinite(value)) return fallback;
  const n = Math.floor(value);
  return Math.max(min, Math.min(max, n));
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function isJsonValue(v: unknown): v is JsonValue {
  if (v === null) return true;
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return true;
  if (Array.isArray(v)) return v.every(isJsonValue);
  if (typeof v === 'object') return Object.values(v as Record<string, unknown>).every(isJsonValue);
  return false;
}

function parseAiDesignPayload(payload: JsonValue): AiDesignPayload | null {
  if (!isObject(payload)) return null;
  const prompt = typeof payload.prompt === 'string' ? payload.prompt : '';
  const config = isObject(payload.config) ? payload.config : null;
  const baseURL = config && typeof config.baseURL === 'string' ? config.baseURL : null;
  const apiKey = config && typeof config.apiKey === 'string' ? config.apiKey : null;
  const model = config && typeof config.model === 'string' ? config.model : null;
  const theme = config && typeof config.theme === 'string' ? config.theme : undefined;
  if (!baseURL || apiKey == null || !model) return null;

  const attachmentsRaw = Array.isArray(payload.attachments) ? payload.attachments : [];
  const attachments = attachmentsRaw.map((a) => parseAttachment(a)).filter((a): a is AiDesignPayload['attachments'][number] => a !== null);

  const design = parseAINode((payload as unknown as { design?: unknown }).design);

  return {
    prompt,
    attachments,
    config: { baseURL, apiKey, model, theme },
    design: design ?? undefined,
  };
}

function parseAttachment(v: unknown): AiDesignPayload['attachments'][number] | null {
  if (!isObject(v)) return null;
  const id = typeof v.id === 'string' ? v.id : null;
  const name = typeof v.name === 'string' ? v.name : null;
  const mime = typeof v.mime === 'string' ? v.mime : null;
  const size = typeof v.size === 'number' ? v.size : null;
  const kind = typeof v.kind === 'string' ? v.kind : null;
  const data = typeof v.data === 'string' ? v.data : null;
  if (!id || !name || !mime || size == null || !kind || !data) return null;
  if (!['text', 'json', 'image', 'svg'].includes(kind)) return null;
  return { id, name, mime, size, kind: kind as AiDesignPayload['attachments'][number]['kind'], data };
}

function deepFreeze<T>(value: T): T {
  if (!isObject(value) && !Array.isArray(value)) return value;
  if (Object.isFrozen(value)) return value;
  Object.freeze(value);
  if (Array.isArray(value)) {
    value.forEach((v) => deepFreeze(v));
    return value;
  }
  Object.values(value).forEach((v) => deepFreeze(v));
  return value;
}

function withTimeout<T>(promise: Promise<T>, ms: number) {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`主进程处理超时（${ms / 1000}s）`)), ms);
    promise
      .then((v) => resolve(v))
      .catch(reject)
      .finally(() => clearTimeout(t));
  });
}

function parseAINode(input: unknown): AINode | null {
  if (!isObject(input)) return null;
  const type = typeof input.type === 'string' ? input.type : null;
  const name = typeof input.name === 'string' ? input.name : null;
  if (!type || !name) return null;
  const node: AINode = {
    type,
    name,
    text: typeof input.text === 'string' ? input.text : undefined,
    fill: typeof input.fill === 'string' ? input.fill : undefined,
    color: typeof input.color === 'string' ? input.color : undefined,
    flex: input.flex as AINode['flex'],
    children: Array.isArray(input.children) ? input.children.map((c) => parseAINode(c)).filter((c): c is AINode => c !== null) : undefined,
  };
  return node;
}
