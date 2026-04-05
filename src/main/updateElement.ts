type JsonValue = null | boolean | number | string | JsonValue[] | { [k: string]: JsonValue };

export type ElementSnapshot = {
  id: string;
  type: string;
  name: string;
  attributes: Record<string, JsonValue>;
};

export type UpdateRequest = {
  instruction: string;
  element: ElementSnapshot;
};

export type UpdateResponse = {
  patch: Record<string, JsonValue>;
};

export async function requestUpdatePatch(options: {
  pluginOrigin: string;
  instruction: string;
  element: ElementSnapshot;
  timeoutMs: number;
}): Promise<Record<string, JsonValue>> {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), options.timeoutMs);
  try {
    const url = `${options.pluginOrigin.replace(/\/$/, '')}/api/update-element`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ instruction: options.instruction, element: options.element }),
      signal: controller.signal,
    }).catch((e: unknown) => {
      const msg = controller.signal.aborted ? '网络超时' : '网络异常';
      const err = new Error(msg);
      (err as unknown as { cause?: unknown }).cause = e;
      throw err;
    });

    if (!res.ok) {
      const text = await safeReadText(res);
      const err = new Error(`HTTP ${res.status}`);
      (err as unknown as { responseText?: string }).responseText = text;
      throw err;
    }

    const data = (await res.json().catch(async () => {
      const text = await safeReadText(res);
      const err = new Error('JSON 解析失败');
      (err as unknown as { responseText?: string }).responseText = text;
      throw err;
    })) as unknown;

    if (!isObject(data) || !isObject(data.patch)) {
      throw new Error('返回格式错误');
    }

    return data.patch as Record<string, JsonValue>;
  } finally {
    clearTimeout(t);
  }
}

export function buildElementSnapshot(el: unknown): ElementSnapshot | null {
  if (!isObject(el)) return null;
  const id = typeof el.id === 'string' ? el.id : null;
  const type = typeof el.type === 'string' ? el.type : null;
  const name = typeof el.name === 'string' ? el.name : null;
  if (!id || !type || !name) return null;

  const attributes: Record<string, JsonValue> = {};
  const width = el.width;
  const height = el.height;
  const x = el.x;
  const y = el.y;
  if (isJsonValue(width)) attributes.width = width;
  if (isJsonValue(height)) attributes.height = height;
  if (isJsonValue(x)) attributes.x = x;
  if (isJsonValue(y)) attributes.y = y;

  const borderRadius = el.borderRadius;
  const cornerRadius = el.cornerRadius;
  const radius = typeof borderRadius === 'number' ? borderRadius : typeof cornerRadius === 'number' ? cornerRadius : undefined;
  if (radius != null && isJsonValue(radius)) attributes.cornerRadius = radius;

  const fills = el.fills;
  if (Array.isArray(fills) && fills.length > 0) {
    const first = fills[0];
    if (isObject(first) && typeof first.fillColor === 'string') {
      attributes.fillColor = first.fillColor;
    }
  } else {
    const fillColor = el.fillColor;
    if (isJsonValue(fillColor)) attributes.fillColor = fillColor;
  }
  return { id, type, name, attributes };
}

export async function applyPatch(options: {
  penpot: unknown;
  element: unknown;
  patch: Record<string, JsonValue>;
}): Promise<Record<string, JsonValue>> {
  const p = options.penpot as Record<string, unknown>;
  const id = isObject(options.element) && typeof options.element.id === 'string' ? options.element.id : null;
  if (!id) throw new Error('元素缺少 id');

  const patch = normalizePatch(options.patch, options.element);
  const updateElement = p.updateElement;
  if (typeof updateElement === 'function') {
    await Promise.resolve(updateElement(id, patch as Record<string, unknown>));
    return patch;
  }

  const queryElement = p.queryElement;
  const target = typeof queryElement === 'function' ? await Promise.resolve(queryElement(id)) : options.element;
  if (!isObject(target)) throw new Error('无法获取元素引用');

  for (const [k, v] of Object.entries(patch)) {
    (target as Record<string, unknown>)[k] = v;
  }

  if ('fillColor' in patch && typeof patch.fillColor === 'string' && Array.isArray((target as Record<string, unknown>).fills)) {
    (target as Record<string, unknown>).fills = [{ fillColor: patch.fillColor }];
  }

  return patch;
}

async function safeReadText(res: Response) {
  try {
    return await res.text();
  } catch {
    return '';
  }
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

function normalizePatch(patch: Record<string, JsonValue>, element: unknown): Record<string, JsonValue> {
  const out: Record<string, JsonValue> = { ...patch };
  if ('cornerRadius' in out && !('borderRadius' in out) && isObject(element) && 'borderRadius' in element) {
    out.borderRadius = out.cornerRadius;
  }
  if ('fillColor' in out && isObject(element) && Array.isArray((element as Record<string, unknown>).fills)) {
    const c = out.fillColor;
    if (typeof c === 'string') {
      out.fills = [{ fillColor: c }];
    }
  }
  return out;
}
