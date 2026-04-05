export type AgentRuntimeConfig = {
  baseURL: string;
  apiKey: string;
  model: string;
};

export type AgentConfigErrors = Partial<Record<keyof AgentRuntimeConfig, string>>;

