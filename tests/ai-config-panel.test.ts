import { webcrypto } from 'crypto';
import { TextDecoder, TextEncoder } from 'util';
import { __test__, dispatchConfigSaved } from '../src/ui/ui';
import { buildDefaultAgentConfig } from '../src/agents-config/defaults';

describe('ai-config-panel helpers', () => {
  beforeAll(() => {
    Object.defineProperty(globalThis, 'crypto', { value: webcrypto });
    Object.defineProperty(globalThis, 'TextEncoder', { value: TextEncoder });
    Object.defineProperty(globalThis, 'TextDecoder', { value: TextDecoder });
  });

  beforeEach(() => {
    localStorage.clear();
  });

  test('inferPresetFromBaseURL: 常见 baseURL 能反推预设', () => {
    expect(__test__.inferPresetFromBaseURL('https://api.openai.com/v1')).toBe('openai');
    expect(__test__.inferPresetFromBaseURL('https://openrouter.ai/api/v1')).toBe('openrouter');
    expect(__test__.inferPresetFromBaseURL('https://api.deepseek.com/v1/')).toBe('deepseek');
    expect(__test__.inferPresetFromBaseURL('https://api.minimax.io/v1')).toBe('minimax');
    expect(__test__.inferPresetFromBaseURL('https://example.com/v1')).toBe('custom');
  });

  test('getPresetBaseURL: 带 regions 的 provider 默认取 cn 模板', () => {
    expect(__test__.getPresetBaseURL('minimax')).toBe('https://api.minimaxi.com/v1');
    expect(__test__.getPresetBaseURL('openai')).toBe('https://api.openai.com/v1');
  });

  test('saveConfig: 写入 localStorage，apiKey 不以明文存储', async () => {
    const config = {
      preset: 'openai' as const,
      baseURL: 'https://api.openai.com/v1',
      apiKey: 'sk-test-plain',
      model: 'gpt-4',
    };

    await __test__.saveConfig(config);
    const raw = localStorage.getItem('pad.config.v2');
    expect(raw).toBeTruthy();
    const parsed = JSON.parse(String(raw)) as { preset: string; baseURL: string; model: string; apiKey: string };
    expect(parsed.preset).toBe('openai');
    expect(parsed.baseURL).toBe('https://api.openai.com/v1');
    expect(parsed.model).toBe('gpt-4');
    expect(parsed.apiKey).toContain('"c"');
    expect(parsed.apiKey).not.toContain('sk-test-plain');
  });

  test('loadConfig: 兼容旧配置（无 preset）并按 baseURL 推断', async () => {
    const oldPayload = {
      baseURL: 'https://openrouter.ai/api/v1',
      model: 'anthropic/claude-sonnet-4.6',
      apiKey: '',
    };
    localStorage.setItem('pad.config.v2', JSON.stringify(oldPayload));

    const state = { config: { ...buildDefaultAgentConfig() } };
    await __test__.loadConfig(state);
    expect(state.config.preset).toBe('openrouter');
    expect(state.config.baseURL).toBe('https://openrouter.ai/api/v1');
    expect(state.config.model).toBe('anthropic/claude-sonnet-4.6');
  });

  test('dispatchConfigSaved: 触发 pad-config-saved 事件并携带配置', () => {
    const config = {
      preset: 'openai' as const,
      baseURL: 'https://api.openai.com/v1',
      apiKey: 'sk-x',
      model: 'gpt-4',
    };

    const handler = jest.fn();
    window.addEventListener('pad-config-saved', handler as EventListener);
    dispatchConfigSaved(config);

    expect(handler).toHaveBeenCalledTimes(1);
    const evt = handler.mock.calls[0][0] as CustomEvent;
    expect(evt.detail.config.preset).toBe('openai');
    expect(evt.detail.config.baseURL).toBe('https://api.openai.com/v1');
  });
});
