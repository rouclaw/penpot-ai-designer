import {
  applyDesignConfigToJson,
  getDesignConfig,
  initDesignConfigStore,
  setDesignConfig,
  updateDesignConfig,
} from '../src/stores/design-config';

describe('design-config store', () => {
  beforeEach(() => {
    localStorage.clear();
    (globalThis as unknown as { designConfig?: unknown }).designConfig = undefined;
  });

  test('init 默认 minimal，并写入 window.designConfig', () => {
    const cfg = initDesignConfigStore();
    expect(cfg.style).toBe('minimal');
    expect(getDesignConfig().style).toBe('minimal');
  });

  test('update 会按预置覆盖 colorToken，并持久化', () => {
    const cfg = updateDesignConfig({ style: 'enterprise-dark' });
    expect(cfg.style).toBe('enterprise-dark');
    expect(cfg.colorToken.background).toBe('#0b1220');
    const fromStorage = JSON.parse(localStorage.getItem('pad.designConfig.v1') ?? '{}') as Record<string, unknown>;
    expect(fromStorage.style).toBe('enterprise-dark');
  });

  test('set/get 一致', () => {
    setDesignConfig({
      style: 'ant',
      density: 'compact',
      borderRadius: 2,
      colorToken: { primary: '#1677ff', background: '#fff', text: '#141414' },
    });
    expect(getDesignConfig().style).toBe('ant');
  });

  test('applyDesignConfigToJson：解析失败返回 null；解析成功会覆盖 fill', () => {
    expect(applyDesignConfigToJson({ bad: true }, getDesignConfig())).toBeNull();
    const cfg = updateDesignConfig({ style: 'ant', borderRadius: 2, density: 'compact' });
    const node = { type: 'board', name: 'A', children: [{ type: 'rect', name: 'B' }, { type: 'text', name: 'T' }] };
    const styled = applyDesignConfigToJson(node, cfg);
    expect(styled?.fill).toBe(cfg.colorToken.background);
    expect(styled?.children?.[0]?.fill).toBe(cfg.colorToken.primary);
    expect(styled?.children?.[0]?.borderRadius).toBe(cfg.borderRadius);
    expect(styled?.children?.[1]?.fill).toBe(cfg.colorToken.text);
  });

  test('readStoredConfig 分支：无效 JSON / 无效字段会回退到默认', () => {
    localStorage.setItem('pad.designConfig.v1', '{bad json');
    expect(initDesignConfigStore().style).toBe('minimal');

    localStorage.setItem(
      'pad.designConfig.v1',
      JSON.stringify({ style: 'bad', density: 'default', borderRadius: 4 }),
    );
    expect(initDesignConfigStore().style).toBe('minimal');

    localStorage.setItem(
      'pad.designConfig.v1',
      JSON.stringify({ style: 'ant', density: 'bad', borderRadius: 2 }),
    );
    expect(initDesignConfigStore().style).toBe('minimal');

    localStorage.setItem(
      'pad.designConfig.v1',
      JSON.stringify({ style: 'ant', density: 'compact', borderRadius: 3 }),
    );
    expect(initDesignConfigStore().style).toBe('minimal');
  });

  test('pickFill：image 类型保留自身 fill', () => {
    const cfg = getDesignConfig();
    const node = { type: 'image', name: 'I', fill: '#123456' };
    const styled = applyDesignConfigToJson(node, cfg);
    expect(styled?.fill).toBe('#123456');
  });
});
