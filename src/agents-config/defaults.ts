import type { AgentRuntimeConfig } from './types';

export function buildDefaultAgentConfig(): AgentRuntimeConfig {
  return {
    preset: 'openai',
    baseURL: 'https://api.openai.com/v1',
    apiKey: '',
    model: 'gpt-4',
  };
}
