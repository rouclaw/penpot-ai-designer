import { buildDefaultAgentConfig } from '../src/agents-config/defaults';
import { validateAgentConfig } from '../src/agents-config/validate';

describe('agents-config', () => {
  test('默认值与预期一致', () => {
    expect(buildDefaultAgentConfig()).toEqual({
      preset: 'openai',
      baseURL: 'https://api.openai.com/v1',
      apiKey: '',
      model: 'gpt-4',
    });
  });

  test('基础校验：OpenAI 模型要求 apiKey；baseURL 需要是合法 URL', () => {
    const res = validateAgentConfig({
      preset: 'openai',
      baseURL: 'not-a-url',
      apiKey: '',
      model: 'gpt-4',
    });
    expect(res.ok).toBe(false);
    expect(res.errors.baseURL).toBe('Base URL 格式不正确');
    expect(res.errors.apiKey).toBe('API Key 不能为空');
  });

  test('Ollama 模型允许 apiKey 为空，并会 trim', () => {
    const res = validateAgentConfig({
      preset: 'custom',
      baseURL: ' https://api.openai.com/v1 ',
      apiKey: '   ',
      model: '  ollama/llama3  ',
    });
    expect(res.ok).toBe(true);
    expect(res.normalized).toEqual({
      preset: 'custom',
      baseURL: 'https://api.openai.com/v1',
      apiKey: '',
      model: 'ollama/llama3',
    });
  });
});
