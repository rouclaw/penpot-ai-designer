export type DesignStyle = 'minimal' | 'ant' | 'enterprise-dark';
export type Density = 'compact' | 'default' | 'comfortable';
export type BorderRadius = 0 | 2 | 4;

export type DesignConfig = {
  style: DesignStyle;
  colorToken: { primary: string; background: string; text: string };
  borderRadius: BorderRadius;
  density: Density;
};

export type StyledDesignNode = {
  type: 'board' | 'rect' | 'text' | 'image';
  name: string;
  fill?: string;
  flex?: boolean;
  children?: StyledDesignNode[];
  borderRadius?: BorderRadius;
  colorToken?: { primary: string; background: string; text: string };
};

const PRESETS: Record<DesignStyle, Omit<DesignConfig, 'style'>> = {
  minimal: {
    colorToken: { primary: '#2563eb', background: '#ffffff', text: '#111827' },
    borderRadius: 4,
    density: 'default',
  },
  ant: {
    colorToken: { primary: '#1677ff', background: '#ffffff', text: '#141414' },
    borderRadius: 2,
    density: 'compact',
  },
  'enterprise-dark': {
    colorToken: { primary: '#22c55e', background: '#0b1220', text: '#e5e7eb' },
    borderRadius: 4,
    density: 'comfortable',
  },
};

const STORAGE_KEY = 'pad.designConfig.v1';

export function initDesignConfigStore(): DesignConfig {
  const stored = readStoredConfig();
  const config = stored ?? makeConfig('minimal');
  setDesignConfig(config);
  return config;
}

export function getDesignConfig(): DesignConfig {
  const cfg = (globalThis as unknown as { designConfig?: DesignConfig }).designConfig;
  if (!cfg) return initDesignConfigStore();
  return cfg;
}

export function setDesignConfig(config: DesignConfig) {
  (globalThis as unknown as { designConfig?: DesignConfig }).designConfig = config;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
}

export function updateDesignConfig(
  partial: Partial<Pick<DesignConfig, 'style' | 'density' | 'borderRadius'>>,
): DesignConfig {
  const current = getDesignConfig();
  const nextStyle = partial.style ?? current.style;
  const preset = PRESETS[nextStyle];
  const next: DesignConfig = {
    style: nextStyle,
    colorToken: preset.colorToken,
    borderRadius: partial.borderRadius ?? preset.borderRadius,
    density: partial.density ?? preset.density,
  };
  setDesignConfig(next);
  return next;
}

export function applyDesignConfigToJson(node: unknown, config: DesignConfig): StyledDesignNode | null {
  const parsed = parseNode(node);
  if (!parsed) return null;
  return applyRec(parsed, config, true);
}

function applyRec(node: StyledDesignNode, config: DesignConfig, isRoot: boolean): StyledDesignNode {
  const fill = pickFill(node, config);
  const children = node.children?.map((c) => applyRec(c, config, false));
  return {
    ...node,
    fill,
    borderRadius: node.type === 'rect' ? config.borderRadius : node.borderRadius,
    colorToken: isRoot ? config.colorToken : node.colorToken,
    children,
  };
}

function pickFill(node: StyledDesignNode, config: DesignConfig): string | undefined {
  if (node.type === 'board') return config.colorToken.background;
  if (node.type === 'text') return config.colorToken.text;
  if (node.type === 'rect') return node.fill ?? config.colorToken.primary;
  return node.fill;
}

function parseNode(input: unknown): StyledDesignNode | null {
  if (!isObject(input)) return null;
  const type = input.type;
  const name = input.name;
  if ((type !== 'board' && type !== 'rect' && type !== 'text' && type !== 'image') || typeof name !== 'string') {
    return null;
  }
  const fill = typeof input.fill === 'string' ? input.fill : undefined;
  const flex = typeof input.flex === 'boolean' ? input.flex : undefined;
  const childrenRaw = Array.isArray(input.children) ? input.children : undefined;
  const children = childrenRaw
    ? childrenRaw.map((c) => parseNode(c)).filter((c): c is StyledDesignNode => c !== null)
    : undefined;
  return { type, name, fill, flex, children };
}

function readStoredConfig(): DesignConfig | null {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!isObject(parsed)) return null;
    const style = parsed.style;
    if (style !== 'minimal' && style !== 'ant' && style !== 'enterprise-dark') return null;
    const density = parsed.density;
    if (density !== 'compact' && density !== 'default' && density !== 'comfortable') return null;
    const br = parsed.borderRadius;
    if (br !== 0 && br !== 2 && br !== 4) return null;
    const preset = PRESETS[style];
    return {
      style,
      density,
      borderRadius: br,
      colorToken: preset.colorToken,
    };
  } catch {
    return null;
  }
}

function makeConfig(style: DesignStyle): DesignConfig {
  const p = PRESETS[style];
  return { style, colorToken: p.colorToken, borderRadius: p.borderRadius, density: p.density };
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}
