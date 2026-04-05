/**
 * PenpotRenderer（Penpot API >= 2.0）
 *
 * 使用示例：
 *
 * ```ts
 * const renderer = new PenpotRenderer({ theme: '现有主题' });
 * await renderer.render(aiJson);
 * ```
 */

export type FlexProps = {
  gap?: number;
  direction?: 'row' | 'column' | 'row-reverse' | 'column-reverse';
  padding?:
    | number
    | [number, number, number, number]
    | { top?: number; right?: number; bottom?: number; left?: number };
};

export type ThemeColor = {
  id: string;
  name: string;
  value?: string;
};

export type AINode = {
  type: string;
  name: string;
  text?: string;
  fill?: string;
  color?: string;
  flex?: boolean | FlexProps;
  children?: AINode[];
};

type ShapeFill = { fillColor?: string; fillColorRefId?: string };

export type Shape = {
  name: string;
  fills?: ShapeFill[];
  x?: number;
  y?: number;
  appendChild?: (child: Shape) => void;
};

type PenpotAPI = {
  createText: (text: string) => Shape;
  createFrame: () => Shape;
  createRectangle: () => Shape;
  library: {
    getSharedColors: () => Promise<ThemeColor[]> | ThemeColor[];
  };
};

declare const penpot: PenpotAPI;

export class PenpotRenderer {
  private readonly theme: string;
  private readonly onProgress?: (elementName: string) => void;
  private sharedColors: ThemeColor[] | null = null;
  private visited: WeakSet<object> = new WeakSet();

  constructor(options?: { theme?: string; onProgress?: (elementName: string) => void }) {
    this.theme = options?.theme ?? '';
    this.onProgress = options?.onProgress;
  }

  async render(aiJson: AINode): Promise<Shape> {
    this.visited = new WeakSet<object>();
    if (this.theme === '现有主题') {
      try {
        const colors = await Promise.resolve(penpot.library.getSharedColors());
        this.sharedColors = Array.isArray(colors) ? colors : [];
      } catch (e: unknown) {
        this.sharedColors = [];
        console.warn('主题色加载失败，将回退到十六进制色值', e);
      }
    }
    return await this.recurseRender(aiJson, null);
  }

  private async recurseRender(node: AINode, parent: Shape | null): Promise<Shape> {
    if (!isObject(node)) {
      throw this.errorHandler('节点不是对象', node);
    }

    const objRef = node as unknown as object;
    if (this.visited.has(objRef)) {
      throw this.errorHandler('检测到循环引用', node);
    }
    this.visited.add(objRef);

    this.onProgress?.(node.name);
    const shape = await this.mapType(node);
    shape.name = node.name;

    this.convertFlex(node, shape);
    await this.applyTheme(node, shape);

    if (parent?.appendChild) {
      parent.appendChild(shape);
    }

    const children = Array.isArray(node.children) ? node.children : [];
    const ordered = this.orderComplex(children);
    for (const child of ordered) {
      await this.recurseRender(child, shape);
    }

    return shape;
  }

  private orderComplex(children: AINode[]) {
    const normalized = (v: string) => v.toLowerCase().replace(/\s+/g, '');
    const pick = (name: string) => children.filter((c) => normalized(c.name) === normalized(name));
    const rest = children.filter((c) => {
      const n = normalized(c.name);
      return n !== 'header' && n !== 'sidebar' && n !== 'content';
    });
    const header = pick('Header');
    const sidebar = pick('Sidebar');
    const content = pick('Content');
    return [...header, ...sidebar, ...content, ...rest];
  }

  private async mapType(node: AINode): Promise<Shape> {
    if (node.type === 'text') {
      try {
        return penpot.createText(node.text ?? node.name);
      } catch (e: unknown) {
        throw this.errorHandler('创建文本失败', e);
      }
    }
    if (node.type === 'frame' || node.type === 'board') {
      try {
        return penpot.createFrame();
      } catch (e: unknown) {
        throw this.errorHandler('创建框架失败', e);
      }
    }
    if (node.type === 'rect' || node.type === 'image') {
      try {
        return penpot.createRectangle();
      } catch (e: unknown) {
        throw this.errorHandler('创建矩形失败', e);
      }
    }
    console.error('未知节点类型', node.type, node);
    throw new Error(`未知节点类型：${node.type}`);
  }

  private convertFlex(node: AINode, shape: Shape) {
    const raw = node.flex;
    if (!raw) return;

    const props: FlexProps =
      raw === true ? { gap: 0, direction: 'row', padding: 0 } : isObject(raw) ? (raw as FlexProps) : { gap: 0, direction: 'row', padding: 0 };

    const gap = typeof props.gap === 'number' && Number.isFinite(props.gap) ? props.gap : 0;
    if (!(typeof props.gap === 'number' && Number.isFinite(props.gap))) {
      console.warn('flex.gap 转换失败，使用默认值 0', props.gap);
    }
    this.setLayout(shape, 'layout-gap', gap);

    const dir = props.direction;
    const mappedDir =
      dir === 'row' || dir === 'column' || dir === 'row-reverse' || dir === 'column-reverse' ? dir : 'none';
    if (mappedDir === 'none') console.warn('flex.direction 转换失败，使用默认值 none', dir);
    this.setLayout(shape, 'layout-direction', mappedDir);

    const padding = this.parsePadding(props.padding);
    this.setLayout(shape, 'layout-padding-top', padding.top);
    this.setLayout(shape, 'layout-padding-right', padding.right);
    this.setLayout(shape, 'layout-padding-bottom', padding.bottom);
    this.setLayout(shape, 'layout-padding-left', padding.left);
  }

  private parsePadding(padding: FlexProps['padding']): { top: number; right: number; bottom: number; left: number } {
    const fallback = { top: 0, right: 0, bottom: 0, left: 0 };
    if (typeof padding === 'number' && Number.isFinite(padding)) {
      return { top: padding, right: padding, bottom: padding, left: padding };
    }
    if (Array.isArray(padding) && padding.length === 4 && padding.every((n) => typeof n === 'number' && Number.isFinite(n))) {
      return { top: padding[0], right: padding[1], bottom: padding[2], left: padding[3] };
    }
    if (isObject(padding)) {
      const top = typeof padding.top === 'number' && Number.isFinite(padding.top) ? padding.top : 0;
      const right = typeof padding.right === 'number' && Number.isFinite(padding.right) ? padding.right : 0;
      const bottom = typeof padding.bottom === 'number' && Number.isFinite(padding.bottom) ? padding.bottom : 0;
      const left = typeof padding.left === 'number' && Number.isFinite(padding.left) ? padding.left : 0;
      return { top, right, bottom, left };
    }
    if (padding != null) console.warn('flex.padding 转换失败，使用默认值 0', padding);
    return fallback;
  }

  private async applyTheme(node: AINode, shape: Shape) {
    const valueRaw = node.color ?? node.fill;
    if (!valueRaw) return;

    const fills = shape.fills ?? [];
    const fill0: ShapeFill = fills[0] ?? {};

    if (this.theme === '现有主题') {
      const match = this.findThemeColor(valueRaw);
      if (match) {
        fill0.fillColorRefId = match.id;
        delete fill0.fillColor;
        shape.fills = [fill0];
        console.log('主题色匹配成功', { node: node.name, input: valueRaw, id: match.id, name: match.name });
        return;
      }
      console.log('主题色匹配失败，回退到十六进制', { node: node.name, input: valueRaw });
    }

    const hex = normalizeHex(valueRaw);
    if (hex) {
      fill0.fillColor = hex;
      delete fill0.fillColorRefId;
      shape.fills = [fill0];
      return;
    }

    console.warn('非法色值，回退为 #000000', { node: node.name, input: valueRaw });
    fill0.fillColor = '#000000';
    delete fill0.fillColorRefId;
    shape.fills = [fill0];
  }

  private findThemeColor(value: string): ThemeColor | null {
    const colors = this.sharedColors ?? [];
    const key = normalizeKey(value);
    const found = colors.find((c) => normalizeKey(c.name) === key);
    return found ?? null;
  }

  private setLayout(shape: Shape, key: string, value: unknown) {
    (shape as unknown as Record<string, unknown>)[key] = value;
  }

  private errorHandler(message: string, detail: unknown): Error {
    console.error(message, detail);
    return new Error(message);
  }
}

function normalizeKey(input: string) {
  return input.toLowerCase().replace(/\s+/g, '');
}

function normalizeHex(input: string) {
  const raw = input.trim();
  const m = raw.match(/^#([0-9a-fA-F]{6})$/);
  if (!m) return null;
  return `#${m[1].toLowerCase()}`;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}
