type PenpotUI = {
  open: (title: string, url: string, options?: { width?: number; height?: number }) => void;
  onMessage: (handler: (message: unknown) => void) => void;
  sendMessage: (message: unknown) => void;
};

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

async function waitFor<T>(fn: () => T | null | undefined, tries = 50) {
  for (let i = 0; i < tries; i++) {
    const v = fn();
    if (v != null) return v;
    await new Promise((r) => setTimeout(r, 0));
  }
  throw new Error('waitFor timeout');
}

describe('update-selected 集成', () => {
  beforeEach(() => {
    jest.resetModules();
    (globalThis as unknown as { penpot?: unknown }).penpot = undefined;
    (globalThis as unknown as { fetch?: unknown }).fetch = undefined;
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('把按钮变圆 -> cornerRadius=height/2，尺寸/位置不变', async () => {
    const uiEvents: unknown[] = [];
    const responses: unknown[] = [];

    let handlePenpotMessage: ((message: unknown) => void) | null = null;

    const element = {
      id: 'e1',
      type: 'rect',
      name: '按钮',
      x: 10,
      y: 20,
      width: 120,
      height: 40,
      cornerRadius: 0,
      fillColor: '#111827',
    };

    const penpotMock = {
      theme: 'light',
      viewport: {
        center: { x: 0, y: 0 },
        centerOn: jest.fn(() => undefined),
      },
      history: {
        undoBlockBegin: () => 'b1',
        undoBlockFinish: () => undefined,
        undo: jest.fn(() => undefined),
      },
      selection: [element],
      updateElement: jest.fn((id: string, patch: Record<string, unknown>) => {
        if (id !== element.id) throw new Error('id mismatch');
        Object.assign(element, patch);
      }),
      ui: {
        open: () => undefined,
        onMessage: (handler: (message: unknown) => void) => {
          handlePenpotMessage = handler;
        },
        sendMessage: (message: unknown) => {
          responses.push(message);
        },
      } satisfies PenpotUI,
      createRectangle: () => {
        throw new Error('not used');
      },
      createText: () => {
        throw new Error('not used');
      },
      closePlugin: () => undefined,
    };

    (globalThis as unknown as { penpot?: unknown }).penpot = penpotMock;

    const postSpy = jest.spyOn(window.parent, 'postMessage').mockImplementation((msg) => {
      uiEvents.push(msg);
    });

    (globalThis as unknown as { fetch?: unknown }).fetch = jest.fn(async () => {
      return {
        ok: true,
        status: 200,
        json: async () => ({ patch: { cornerRadius: element.height / 2 } }),
        text: async () => '',
      } as unknown;
    });

    await import('../main');
    expect(typeof handlePenpotMessage).toBe('function');

    handlePenpotMessage!({
      uuid: 'u1',
      action: 'update-selected',
      payload: {
        instruction: '把按钮变圆',
        config: { pluginOrigin: 'http://localhost:4400' },
      },
    });

    await waitFor(() =>
      responses.find((m) => isObject(m) && (m as Record<string, unknown>).uuid === 'u1'),
    );

    expect(element.cornerRadius).toBe(20);
    expect(element.width).toBe(120);
    expect(element.height).toBe(40);
    expect(element.x).toBe(10);
    expect(element.y).toBe(20);

    const types = uiEvents.filter(isObject).map((m) => String((m as Record<string, unknown>).type ?? ''));
    expect(types).toContain('progress');
    expect(types).toContain('progress-done');
    expect(types).toContain('element-updated');

    const resp = responses.find(
      (m) => isObject(m) && (m as Record<string, unknown>).uuid === 'u1',
    ) as Record<string, unknown> | undefined;
    expect(resp).toBeTruthy();
    expect(resp?.success).toBe(true);

    postSpy.mockRestore();
  });

  test('后端异常 -> 返回“修改失败，请重试”并发送 progress-error', async () => {
    const uiEvents: unknown[] = [];
    const responses: unknown[] = [];

    let handlePenpotMessage: ((message: unknown) => void) | null = null;

    const element = {
      id: 'e1',
      type: 'rect',
      name: '按钮',
      x: 10,
      y: 20,
      width: 120,
      height: 40,
      cornerRadius: 0,
      fillColor: '#111827',
    };

    const penpotMock = {
      theme: 'light',
      viewport: { center: { x: 0, y: 0 } },
      history: {
        undoBlockBegin: () => 'b1',
        undoBlockFinish: () => undefined,
        undo: jest.fn(() => undefined),
      },
      selection: [element],
      updateElement: jest.fn(() => undefined),
      ui: {
        open: () => undefined,
        onMessage: (handler: (message: unknown) => void) => {
          handlePenpotMessage = handler;
        },
        sendMessage: (message: unknown) => {
          responses.push(message);
        },
      } satisfies PenpotUI,
      createRectangle: () => {
        throw new Error('not used');
      },
      createText: () => {
        throw new Error('not used');
      },
      closePlugin: () => undefined,
    };

    (globalThis as unknown as { penpot?: unknown }).penpot = penpotMock;

    const postSpy = jest.spyOn(window.parent, 'postMessage').mockImplementation((msg) => {
      uiEvents.push(msg);
    });

    (globalThis as unknown as { fetch?: unknown }).fetch = jest.fn(async () => {
      return {
        ok: false,
        status: 500,
        json: async () => ({}),
        text: async () => 'boom',
      } as unknown;
    });

    await import('../main');
    expect(typeof handlePenpotMessage).toBe('function');

    handlePenpotMessage!({
      uuid: 'u1',
      action: 'update-selected',
      payload: {
        instruction: '把按钮变圆',
        config: { pluginOrigin: 'http://localhost:4400' },
      },
    });

    await waitFor(() =>
      responses.find((m) => isObject(m) && (m as Record<string, unknown>).uuid === 'u1'),
    );

    const types = await waitFor(() => {
      const t = uiEvents.filter(isObject).map((m) => String((m as Record<string, unknown>).type ?? ''));
      return t.includes('progress-error') ? t : null;
    });
    expect(types).toContain('progress-error');

    const resp = responses.find(
      (m) => isObject(m) && (m as Record<string, unknown>).uuid === 'u1',
    ) as Record<string, unknown> | undefined;
    expect(resp).toBeTruthy();
    expect(resp?.success).toBe(false);
    expect(isObject(resp?.error) ? String((resp?.error as Record<string, unknown>).message) : '').toContain(
      '修改失败，请重试',
    );

    postSpy.mockRestore();
  });
});
