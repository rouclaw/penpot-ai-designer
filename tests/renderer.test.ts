import type { AINode, ThemeColor } from '../main';

type MockShape = {
  name: string;
  fills?: { fillColor?: string; fillColorRefId?: string }[];
  x?: number;
  y?: number;
  children: MockShape[];
  appendChild: (child: MockShape) => void;
} & Record<string, unknown>;

function makeFrame(): MockShape {
  const shape: MockShape = {
    name: '',
    children: [],
    appendChild(child) {
      this.children.push(child);
    },
  };
  return shape;
}

function makeText(text: string): MockShape {
  const shape = makeFrame();
  shape.textContent = text;
  return shape;
}

function makeRect(): MockShape {
  return makeFrame();
}

describe('PenpotRenderer', () => {
  const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  const consoleWarn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  const consoleLog = jest.spyOn(console, 'log').mockImplementation(() => undefined);

  beforeEach(() => {
    consoleError.mockClear();
    consoleWarn.mockClear();
    consoleLog.mockClear();

    const shared: ThemeColor[] = [
      { id: 'c1', name: 'Primary Blue', value: '#1677FF' },
      { id: 'c2', name: 'Background', value: '#ffffff' },
    ];

    (globalThis as unknown as { penpot: unknown }).penpot = {
      theme: 'light',
      viewport: { center: { x: 0, y: 0 } },
      history: { undoBlockBegin: () => '1', undoBlockFinish: () => undefined },
      ui: {
        open: () => undefined,
        onMessage: () => undefined,
        sendMessage: () => undefined,
      },
      createText: (t: string) => makeText(t),
      createFrame: () => makeFrame(),
      createRectangle: () => makeRect(),
      library: {
        getSharedColors: () => shared,
      },
      closePlugin: () => undefined,
    };
  });

  test('类型映射：text -> createText，frame -> createFrame', async () => {
    const { PenpotRenderer } = await import('../main');
    const renderer = new PenpotRenderer();
    const node: AINode = {
      type: 'frame',
      name: 'Root',
      children: [{ type: 'text', name: '标题', text: '你好' }],
    };

    const root = (await renderer.render(node)) as unknown as MockShape;
    expect(root.children).toHaveLength(1);
    expect(root.children[0].name).toBe('标题');
    expect(root.children[0].textContent).toBe('你好');
  });

  test('未知类型：抛错并 console.error', async () => {
    const { PenpotRenderer } = await import('../main');
    const renderer = new PenpotRenderer();
    const node: AINode = { type: 'unknown', name: 'X' };
    await expect(renderer.render(node)).rejects.toThrow('未知节点类型');
    expect(consoleError).toHaveBeenCalled();
  });

  test('Flex 转换：direction/gap/padding 映射与降级', async () => {
    const { PenpotRenderer } = await import('../main');
    const renderer = new PenpotRenderer();
    const node: AINode = {
      type: 'frame',
      name: 'Flex',
      flex: { gap: 12, direction: 'row-reverse', padding: [1, 2, 3, 4] },
    };
    const root = (await renderer.render(node)) as unknown as MockShape;

    expect(root['layout-gap']).toBe(12);
    expect(root['layout-direction']).toBe('row-reverse');
    expect(root['layout-padding-top']).toBe(1);
    expect(root['layout-padding-right']).toBe(2);
    expect(root['layout-padding-bottom']).toBe(3);
    expect(root['layout-padding-left']).toBe(4);

    const nodeBad: AINode = {
      type: 'frame',
      name: 'Bad',
      flex: { gap: Number.NaN, direction: 'invalid' as unknown as 'row', padding: 'x' as unknown as number },
    };
    const bad = (await renderer.render(nodeBad)) as unknown as MockShape;
    expect(bad['layout-gap']).toBe(0);
    expect(bad['layout-direction']).toBe('none');
    expect(bad['layout-padding-top']).toBe(0);
    expect(consoleWarn).toHaveBeenCalled();
  });

  test('主题集成：现有主题模糊匹配 fill，并设置 fillColorRefId', async () => {
    const { PenpotRenderer } = await import('../main');
    const renderer = new PenpotRenderer({ theme: '现有主题' });
    const node: AINode = { type: 'frame', name: 'Root', fill: ' primaryblue ' };
    const root = (await renderer.render(node)) as unknown as MockShape;
    expect(root.fills?.[0]?.fillColorRefId).toBe('c1');
    expect(consoleLog).toHaveBeenCalled();
  });

  test('主题匹配失败：回退到十六进制；非法色值回退 #000000', async () => {
    const { PenpotRenderer } = await import('../main');
    const renderer = new PenpotRenderer({ theme: '现有主题' });
    const nodeHex: AINode = { type: 'frame', name: 'Root', fill: '#AABBCC' };
    const a = (await renderer.render(nodeHex)) as unknown as MockShape;
    expect(a.fills?.[0]?.fillColor).toBe('#aabbcc');

    const nodeBad: AINode = { type: 'frame', name: 'Bad', fill: 'not-a-color' };
    const b = (await renderer.render(nodeBad)) as unknown as MockShape;
    expect(b.fills?.[0]?.fillColor).toBe('#000000');
    expect(consoleWarn).toHaveBeenCalled();
  });

  test('主题加载失败：getSharedColors 抛错时降级并 warn', async () => {
    const penpotObj = (globalThis as unknown as { penpot: { library: { getSharedColors: () => unknown } } }).penpot;
    penpotObj.library.getSharedColors = () => {
      throw new Error('boom');
    };
    const { PenpotRenderer } = await import('../main');
    const renderer = new PenpotRenderer({ theme: '现有主题' });
    const node: AINode = { type: 'frame', name: 'Root', fill: '#ffffff' };
    const root = (await renderer.render(node)) as unknown as MockShape;
    expect(root.fills?.[0]?.fillColor).toBe('#ffffff');
    expect(consoleWarn).toHaveBeenCalled();
  });

  test('flex=true 与 padding object/number 分支覆盖', async () => {
    const { PenpotRenderer } = await import('../main');
    const renderer = new PenpotRenderer();
    const node1: AINode = { type: 'frame', name: 'A', flex: true };
    const a = (await renderer.render(node1)) as unknown as MockShape;
    expect(a['layout-gap']).toBe(0);
    expect(a['layout-direction']).toBe('row');

    const node2: AINode = {
      type: 'frame',
      name: 'B',
      flex: { gap: 1, direction: 'column', padding: { top: 1, right: 2, bottom: 3, left: 4 } },
    };
    const b = (await renderer.render(node2)) as unknown as MockShape;
    expect(b['layout-padding-left']).toBe(4);

    const node3: AINode = { type: 'frame', name: 'C', flex: { gap: 1, direction: 'row', padding: 6 } };
    const c = (await renderer.render(node3)) as unknown as MockShape;
    expect(c['layout-padding-top']).toBe(6);
  });

  test('递归 DFS：Header/Sidebar/Content 优先顺序；深度 10；空数组', async () => {
    const { PenpotRenderer } = await import('../main');
    const renderer = new PenpotRenderer();

    const node: AINode = {
      type: 'frame',
      name: 'Page',
      children: [
        { type: 'frame', name: 'Content', children: [] },
        { type: 'frame', name: 'Header', children: [{ type: 'text', name: 'T', text: 'H' }] },
        { type: 'frame', name: 'Sidebar', children: [] },
      ],
    };

    const root = (await renderer.render(node)) as unknown as MockShape;
    expect(root.children.map((c) => c.name)).toEqual(['Header', 'Sidebar', 'Content']);
    expect(root.children[0].children[0].name).toBe('T');
    expect(root.children[0].children[0].textContent).toBe('H');

    let deep: AINode = { type: 'frame', name: 'L0' };
    for (let i = 1; i <= 10; i++) {
      deep = { type: 'frame', name: `L${i}`, children: [deep] };
    }
    const deepRoot = (await renderer.render(deep)) as unknown as MockShape;
    expect(deepRoot.children.length).toBe(1);
  });

  test('循环引用：WeakSet 检测并抛错', async () => {
    const { PenpotRenderer } = await import('../main');
    const renderer = new PenpotRenderer();
    const node = { type: 'frame', name: 'Loop', children: [] as AINode[] };
    node.children.push(node as unknown as AINode);
    await expect(renderer.render(node as unknown as AINode)).rejects.toThrow('检测到循环引用');
    expect(consoleError).toHaveBeenCalled();
  });
});
