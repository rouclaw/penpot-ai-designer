import type { AgentConfigErrors, AgentRuntimeConfig } from './types';

export function validateAgentConfig(config: AgentRuntimeConfig): {
  ok: boolean;
  errors: AgentConfigErrors;
  normalized: AgentRuntimeConfig;
} {
  const normalized: AgentRuntimeConfig = {
    preset: config.preset,
    baseURL: config.baseURL.trim(),
    apiKey: config.apiKey.trim(),
    model: config.model.trim(),
  };

  const errors: AgentConfigErrors = {};

  const isOllama = normalized.model.startsWith('ollama/');
  if (!normalized.model) errors.model = 'Model 不能为空';

  if (!isOllama && !normalized.apiKey) errors.apiKey = 'API Key 不能为空';

  if (normalized.preset === 'custom' && !isOllama && !normalized.baseURL) {
    errors.baseURL = 'Base URL（必填）';
  }

  if (normalized.baseURL) {
    try {
      void new URL(normalized.baseURL);
    } catch {
      errors.baseURL = 'Base URL 格式不正确';
    }
  }

  return { ok: Object.keys(errors).length === 0, errors, normalized };
}
