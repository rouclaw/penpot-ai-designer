export type BuiltinProviderPreset =
  | 'anthropic'
  | 'openai'
  | 'openrouter'
  | 'deepseek'
  | 'gemini'
  | 'minimax'
  | 'zhipu'
  | 'kimi'
  | 'bailian'
  | 'doubao'
  | 'xiaomi'
  | 'modelscope'
  | 'stepfun'
  | 'nvidia'
  | 'custom';

export type AgentRuntimeConfig = {
  preset: BuiltinProviderPreset;
  baseURL: string;
  apiKey: string;
  model: string;
};

export type AgentConfigErrors = Partial<Record<keyof AgentRuntimeConfig, string>>;
