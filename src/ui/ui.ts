import { askAI } from '../services/ai';
import type { AskAIOptions, ChatMessage as AIChatMessage } from '../services/ai';
import {
  applyDesignConfigToJson,
  getDesignConfig,
  initDesignConfigStore,
  updateDesignConfig,
} from '../stores/design-config';
import type { BorderRadius, Density, DesignConfig, DesignStyle, StyledDesignNode } from '../stores/design-config';
import { buildDefaultAgentConfig } from '../agents-config/defaults';
import { validateAgentConfig } from '../agents-config/validate';
import type { BuiltinProviderPreset } from '../agents-config/types';
import { isProgressMessage, mountStatusBar } from './StatusBar';

type Role = 'user' | 'ai' | 'system';

type PluginConfig = {
  preset: BuiltinProviderPreset;
  baseURL: string;
  apiKey: string;
  model: string;
};

type AttachmentKind = 'text' | 'json' | 'image' | 'svg';

type AttachmentPayload = {
  id: string;
  name: string;
  mime: string;
  size: number;
  kind: AttachmentKind;
  data: string;
};

type RequestMessage = {
  uuid: string;
  action: string;
  payload: unknown;
};

type ResponseMessage =
  | { uuid: string; success: true; data: unknown }
  | { uuid: string; success: false; error: { message: string; code?: string } };

type ChatMessage = {
  id: string;
  role: Role;
  content: string;
  ts: number;
  isError?: boolean;
};

declare const marked:
  | undefined
  | {
      parse: (markdown: string) => string;
    };

declare const DOMPurify:
  | undefined
  | {
      sanitize: (dirty: string, config?: Record<string, unknown>) => string;
    };

declare const Prism:
  | undefined
  | {
      highlightAllUnder: (root: Element) => void;
    };

const STORAGE_KEY = 'pad.config.v2';
const PENDING_TIMEOUT_MS = 10_000;
const MAX_MESSAGES = 100;
const TRIM_MESSAGES = 20;
const PANEL_ANIMATION_MS = 300;

type PresetConfig = {
  label: string;
  type: 'anthropic' | 'openai-compat';
  baseURL?: string;
  placeholder: string;
  modelPlaceholder: string;
  regions?: { cn: { baseURL: string }; global: { baseURL: string } };
};

const PROVIDER_PRESETS: Record<BuiltinProviderPreset, PresetConfig> = {
  anthropic: {
    label: 'Anthropic',
    type: 'anthropic',
    placeholder: 'sk-ant-...',
    modelPlaceholder: 'claude-sonnet-4-6-20250916',
  },
  openai: {
    label: 'OpenAI',
    type: 'openai-compat',
    baseURL: 'https://api.openai.com/v1',
    placeholder: 'sk-...',
    modelPlaceholder: 'gpt-5.4',
  },
  openrouter: {
    label: 'OpenRouter',
    type: 'openai-compat',
    baseURL: 'https://openrouter.ai/api/v1',
    placeholder: 'sk-or-...',
    modelPlaceholder: 'anthropic/claude-sonnet-4.6',
  },
  deepseek: {
    label: 'DeepSeek',
    type: 'openai-compat',
    baseURL: 'https://api.deepseek.com/v1',
    placeholder: 'sk-...',
    modelPlaceholder: 'deepseek-chat',
  },
  gemini: {
    label: 'Google Gemini',
    type: 'openai-compat',
    baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai',
    placeholder: 'AIza...',
    modelPlaceholder: 'gemini-3-flash-preview',
  },
  minimax: {
    label: 'MiniMax',
    type: 'openai-compat',
    baseURL: 'https://api.minimaxi.com/v1',
    placeholder: 'eyJ...',
    modelPlaceholder: 'MiniMax-M2.7',
    regions: {
      cn: { baseURL: 'https://api.minimaxi.com/v1' },
      global: { baseURL: 'https://api.minimax.io/v1' },
    },
  },
  zhipu: {
    label: '智谱 (Zhipu)',
    type: 'openai-compat',
    baseURL: 'https://open.bigmodel.cn/api/paas/v4',
    placeholder: 'xxx.yyy',
    modelPlaceholder: 'glm-5',
    regions: {
      cn: { baseURL: 'https://open.bigmodel.cn/api/paas/v4' },
      global: { baseURL: 'https://open.z.ai/api/paas/v4' },
    },
  },
  kimi: {
    label: 'Kimi (Moonshot)',
    type: 'openai-compat',
    baseURL: 'https://api.moonshot.cn/v1',
    placeholder: 'sk-...',
    modelPlaceholder: 'kimi-k2.5',
    regions: {
      cn: { baseURL: 'https://api.moonshot.cn/v1' },
      global: { baseURL: 'https://api.moonshot.ai/v1' },
    },
  },
  bailian: {
    label: 'Bailian (DashScope)',
    type: 'openai-compat',
    baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    placeholder: 'sk-...',
    modelPlaceholder: 'qwen-plus',
    regions: {
      cn: { baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1' },
      global: { baseURL: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1' },
    },
  },
  doubao: {
    label: 'DouBao Seed',
    type: 'openai-compat',
    baseURL: 'https://ark.cn-beijing.volces.com/api/v3',
    placeholder: 'ARK API Key',
    modelPlaceholder: 'doubao-seed-2.0-pro',
  },
  xiaomi: {
    label: 'Xiaomi MiMo',
    type: 'openai-compat',
    baseURL: 'https://api.xiaomimimo.com/v1',
    placeholder: 'API Key',
    modelPlaceholder: 'mimo-v2-pro',
  },
  modelscope: {
    label: 'ModelScope',
    type: 'openai-compat',
    baseURL: 'https://api-inference.modelscope.cn/v1',
    placeholder: 'API Key',
    modelPlaceholder: 'qwen-plus',
  },
  stepfun: {
    label: 'StepFun',
    type: 'openai-compat',
    baseURL: 'https://api.stepfun.com/v1',
    placeholder: 'API Key',
    modelPlaceholder: 'step-3.5-flash',
    regions: {
      cn: { baseURL: 'https://api.stepfun.com/v1' },
      global: { baseURL: 'https://api.stepfun.ai/v1' },
    },
  },
  nvidia: {
    label: 'NVIDIA NIM',
    type: 'openai-compat',
    baseURL: 'https://integrate.api.nvidia.com/v1',
    placeholder: 'nvapi-...',
    modelPlaceholder: 'nvidia/llama-3.1-nemotron-70b-instruct',
  },
  custom: {
    label: 'Custom',
    type: 'openai-compat',
    placeholder: 'sk-...',
    modelPlaceholder: 'model-name',
  },
};

const REGION_URLS: Record<string, BuiltinProviderPreset> = Object.entries(PROVIDER_PRESETS).reduce(
  (acc, [key, cfg]) => {
    if (cfg.regions) {
      acc[cfg.regions.cn.baseURL] = key as BuiltinProviderPreset;
      acc[cfg.regions.global.baseURL] = key as BuiltinProviderPreset;
    }
    return acc;
  },
  {} as Record<string, BuiltinProviderPreset>,
);

const BUILTIN_MODEL_LISTS: Partial<Record<BuiltinProviderPreset, Array<{ id: string; name: string }>>> = {
  anthropic: [
    { id: 'claude-opus-4-6-20250916', name: 'Claude Opus 4.6' },
    { id: 'claude-sonnet-4-6-20250916', name: 'Claude Sonnet 4.6' },
    { id: 'claude-sonnet-4-5-20250929', name: 'Claude Sonnet 4.5' },
    { id: 'claude-haiku-4-5-20251001', name: 'Claude Haiku 4.5' },
    { id: 'claude-opus-4-20250514', name: 'Claude Opus 4' },
    { id: 'claude-sonnet-4-20250514', name: 'Claude Sonnet 4' },
  ],
  gemini: [
    { id: 'gemini-3.1-pro-preview', name: 'Gemini 3.1 Pro' },
    { id: 'gemini-3-flash-preview', name: 'Gemini 3 Flash' },
    { id: 'gemini-3.1-flash-lite-preview', name: 'Gemini 3.1 Flash-Lite' },
    { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro' },
    { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash' },
  ],
  minimax: [
    { id: 'MiniMax-M2.7', name: 'MiniMax M2.7' },
    { id: 'MiniMax-M2.7-highspeed', name: 'MiniMax M2.7 Highspeed' },
    { id: 'MiniMax-M2.5', name: 'MiniMax M2.5' },
    { id: 'MiniMax-M2.5-highspeed', name: 'MiniMax M2.5 Highspeed' },
    { id: 'MiniMax-M2.1', name: 'MiniMax M2.1' },
    { id: 'MiniMax-M1', name: 'MiniMax M1' },
  ],
  doubao: [
    { id: 'doubao-seed-2.0-pro', name: 'Doubao Seed 2.0 Pro' },
    { id: 'doubao-seed-2.0-lite', name: 'Doubao Seed 2.0 Lite' },
    { id: 'doubao-seed-2.0-code', name: 'Doubao Seed 2.0 Code' },
    { id: 'doubao-seed-code', name: 'Doubao Seed Code' },
  ],
};

function inferPresetFromBaseURL(baseURL: string): BuiltinProviderPreset {
  const url = baseURL.trim().replace(/\/+$/, '');
  if (url === 'https://api.openai.com/v1') return 'openai';
  if (url === 'https://openrouter.ai/api/v1') return 'openrouter';
  if (url === 'https://api.deepseek.com/v1') return 'deepseek';
  if (REGION_URLS[url]) return REGION_URLS[url];
  return 'custom';
}

function getPresetBaseURL(preset: BuiltinProviderPreset): string {
  const cfg = PROVIDER_PRESETS[preset];
  return cfg.regions?.cn.baseURL ?? cfg.baseURL ?? '';
}

const pending = new Map<
  string,
  { resolve: (value: unknown) => void; reject: (reason?: unknown) => void; timeoutId: number }
>();

let relativeTimeTimer: number | null = null;
let collapseTimer: number | null = null;

export function sendToPenpot<TResponse, TPayload = unknown>(
  action: string,
  payload: TPayload,
): Promise<TResponse> {
  const uuid = safeUUID();
  const frozenPayload = deepFreeze(payload);
  const message: RequestMessage = {
    uuid,
    action,
    payload: jsonRoundTrip(frozenPayload),
  };

  return new Promise<TResponse>((resolve, reject) => {
    const timeoutId = window.setTimeout(() => {
      pending.delete(uuid);
      reject(new Error(`通信超时（${PENDING_TIMEOUT_MS / 1000}s）`));
    }, PENDING_TIMEOUT_MS);

    pending.set(uuid, {
      resolve: (value) => resolve(value as TResponse),
      reject,
      timeoutId,
    });

    window.parent.postMessage(message, '*');
  });
}

export function renderMarkdown(markdown: string): string {
  try {
    const html = marked?.parse(markdown) ?? escapeHtml(markdown);
    const sanitized =
      DOMPurify?.sanitize(html, {
        ALLOWED_TAGS: [
          'a',
          'b',
          'blockquote',
          'br',
          'code',
          'del',
          'div',
          'em',
          'h1',
          'h2',
          'h3',
          'h4',
          'h5',
          'h6',
          'hr',
          'i',
          'img',
          'li',
          'ol',
          'p',
          'pre',
          'span',
          'strong',
          'table',
          'tbody',
          'td',
          'th',
          'thead',
          'tr',
          'ul',
        ],
        ALLOWED_ATTR: ['href', 'target', 'rel', 'src', 'alt', 'title', 'class'],
      }) ?? escapeHtml(markdown);

    return sanitized;
  } catch {
    return escapeHtml(markdown);
  }
}

window.addEventListener('message', (event: MessageEvent) => {
  const data = event.data as unknown;
  if (!isObject(data)) return;

  if (isProgressMessage(data)) {
    (globalThis as unknown as { __padStatusBar?: { handle: (m: unknown) => void } }).__padStatusBar?.handle(data);
    return;
  }

  if (data.type === 'element-updated' && isObject(data.payload) && typeof data.payload.name === 'string') {
    const toast = document.getElementById('toast');
    if (toast) showToast(toast, `已更新：${data.payload.name}`);
    return;
  }

  const uuid = typeof data.uuid === 'string' ? data.uuid : null;
  if (!uuid) return;

  const pendingEntry = pending.get(uuid);
  if (!pendingEntry) return;

  window.clearTimeout(pendingEntry.timeoutId);
  pending.delete(uuid);

  const parsed = data as ResponseMessage;
  if (parsed.success === true) {
    pendingEntry.resolve(parsed.data);
    return;
  }

  if (parsed.success === false && isObject(parsed.error) && typeof parsed.error.message === 'string') {
    const err = new Error(parsed.error.message);
    pendingEntry.reject(err);
    return;
  }

  pendingEntry.reject(new Error('响应格式错误'));
});

if (document.getElementById('pad-root')) {
  bootstrap();
}

function bootstrap() {
  const root = mustGet<HTMLDivElement>('pad-root');
  const statusBar = mountStatusBar(root);
  (globalThis as unknown as { __padStatusBar?: unknown }).__padStatusBar = statusBar;

  const btnToggleConfig = mustGet<HTMLButtonElement>('btn-toggle-config');
  const configPanel = mustGet<HTMLDivElement>('config-panel');
  const configSavedIndicator = mustGet<HTMLDivElement>('config-saved-indicator');
  const selectProvider = mustGet<HTMLSelectElement>('select-provider');
  const inputBaseUrl = mustGet<HTMLInputElement>('input-base-url');
  const inputApiKey = mustGet<HTMLInputElement>('input-api-key');
  const btnToggleApiKey = mustGet<HTMLButtonElement>('btn-toggle-api-key');
  const inputModel = mustGet<HTMLInputElement>('input-model');
  const btnModelDropdown = mustGet<HTMLButtonElement>('btn-model-dropdown');
  const btnModelDropdownLoading = mustGet<HTMLSpanElement>('btn-model-dropdown-loading');
  const btnModelDropdownIcon = mustGet<HTMLSpanElement>('btn-model-dropdown-icon');
  const modelsDropdown = mustGet<HTMLDivElement>('models-dropdown');
  const inputModelFilter = mustGet<HTMLInputElement>('input-model-filter');
  const modelsDropdownList = mustGet<HTMLDivElement>('models-dropdown-list');
  const labelBaseUrl = mustGet<HTMLDivElement>('label-base-url');
  const selectStyle = mustGet<HTMLSelectElement>('select-style');
  const selectDensity = mustGet<HTMLSelectElement>('select-density');
  const selectRadius = mustGet<HTMLSelectElement>('select-radius');
  const btnSaveConfig = mustGet<HTMLButtonElement>('btn-save-config');
  const btnSend = mustGet<HTMLButtonElement>('btn-send');
  const btnSendText = mustGet<HTMLSpanElement>('btn-send-text');
  const btnSendLoading = mustGet<HTMLSpanElement>('btn-send-loading');
  const inputPrompt = mustGet<HTMLTextAreaElement>('input-prompt');
  const inputFiles = mustGet<HTMLInputElement>('input-files');
  const btnUpdateSelected = mustGet<HTMLButtonElement>('btn-update-selected');
  const btnUndo = mustGet<HTMLButtonElement>('btn-undo');
  const chatScroll = mustGet<HTMLDivElement>('chat-scroll');
  const chatList = mustGet<HTMLDivElement>('chat-list');
  const attachmentsRoot = mustGet<HTMLDivElement>('attachments');
  const toast = mustGet<HTMLDivElement>('toast');
  const errBaseUrl = mustGet<HTMLDivElement>('err-base-url');
  const errApiKey = mustGet<HTMLDivElement>('err-api-key');
  const errModel = mustGet<HTMLDivElement>('err-model');
  const errSend = mustGet<HTMLDivElement>('err-send');

  inputFiles.accept = '.txt,.md,.json,.png,.jpg,.jpeg,.svg';

  const defaults = buildDefaultAgentConfig();

  const state: {
    config: PluginConfig;
    messages: ChatMessage[];
    attachments: {
      id: string;
      file: File;
      previewUrl?: string;
      kind: AttachmentKind;
    }[];
    sending: boolean;
    lastDesign: StyledDesignNode | null;
    lastDesignText: string | null;
    previewMessageId: string | null;
    aiStreamMessageId: string | null;
    isConfigOpen: boolean;
    selectionCount: number;
  } = {
    config: {
      preset: defaults.preset,
      baseURL: defaults.baseURL,
      apiKey: defaults.apiKey,
      model: defaults.model,
    },
    messages: [],
    attachments: [],
    sending: false,
    lastDesign: null,
    lastDesignText: null,
    previewMessageId: null,
    aiStreamMessageId: null,
    isConfigOpen: false,
    selectionCount: 0,
  };

  const theme = new URLSearchParams(window.location.search).get('theme') ?? 'light';
  document.documentElement.dataset['theme'] = theme;

  const designConfig = initDesignConfigStore();
  selectStyle.value = designConfig.style;
  selectDensity.value = designConfig.density;
  selectRadius.value = String(designConfig.borderRadius);

  loadConfig(state).then(() => {
    selectProvider.value = state.config.preset;
    inputBaseUrl.value = state.config.baseURL;
    inputApiKey.value = state.config.apiKey;
    inputModel.value = state.config.model;
    applyPresetToForm(state.config.preset, { keepCustomBaseURL: true });
    updateSendEnabled();
  });

  btnToggleConfig.addEventListener('click', () => {
    if (state.isConfigOpen) {
      closeConfigPanel();
    } else {
      openConfigPanel();
    }
  });

  function openConfigPanel() {
    if (collapseTimer != null) window.clearTimeout(collapseTimer);
    configPanel.style.display = 'block';
    state.isConfigOpen = true;
    btnToggleConfig.textContent = '收起 AI 配置';
    requestAnimationFrame(() => {
      const h = configPanel.scrollHeight;
      configPanel.style.maxHeight = `${h}px`;
      configPanel.style.overflow = 'visible';
      configPanel.classList.remove('pad-opacity-0');
      configPanel.classList.add('pad-opacity-100');
    });
  }

  function closeConfigPanel() {
    if (collapseTimer != null) window.clearTimeout(collapseTimer);
    state.isConfigOpen = false;
    btnToggleConfig.textContent = '展开 AI 配置';
    configPanel.style.maxHeight = '0px';
    configPanel.style.overflow = 'hidden';
    configPanel.classList.remove('pad-opacity-100');
    configPanel.classList.add('pad-opacity-0');
    collapseTimer = window.setTimeout(() => {
      if (!state.isConfigOpen) configPanel.style.display = 'none';
    }, PANEL_ANIMATION_MS);
  }

  let lastSavedTimer: number | null = null;
  let showApiKey = false;
  let modelError: string | null = null;
  let modelList: Array<{ id: string; name: string }> = [];

  function syncConfigPanelHeight() {
    if (!state.isConfigOpen) return;
    const h = configPanel.scrollHeight;
    configPanel.style.maxHeight = `${h}px`;
  }

  function setInputInvalid(el: HTMLInputElement | HTMLSelectElement, invalid: boolean) {
    if (!invalid) {
      el.classList.remove('pad-border-red-500');
      el.classList.add('pad-border-slate-300');
      return;
    }
    el.classList.add('pad-border-red-500');
    el.classList.remove('pad-border-slate-300');
  }

  function canSaveConfig() {
    const apiKeyOk = inputApiKey.value.trim().length > 0;
    const modelOk = inputModel.value.trim().length > 0;
    const baseUrlOk = selectProvider.value !== 'custom' || inputBaseUrl.value.trim().length > 0;
    return apiKeyOk && modelOk && baseUrlOk;
  }

  function applyPresetToForm(preset: BuiltinProviderPreset, options?: { keepCustomBaseURL?: boolean }) {
    const cfg = PROVIDER_PRESETS[preset];
    inputApiKey.placeholder = cfg.placeholder;
    inputModel.placeholder = cfg.modelPlaceholder;

    const locked = preset !== 'custom';
    inputBaseUrl.readOnly = locked;
    if (locked) {
      inputBaseUrl.classList.add('pad-opacity-60');
    } else {
      inputBaseUrl.classList.remove('pad-opacity-60');
    }

    labelBaseUrl.textContent = locked ? 'Base URL' : 'Base URL（必填）';

    if (locked) {
      const nextBaseURL = getPresetBaseURL(preset);
      inputBaseUrl.value = nextBaseURL;
      state.config.baseURL = nextBaseURL;
    } else if (preset === 'custom') {
      if (!options?.keepCustomBaseURL) {
        inputBaseUrl.value = '';
        state.config.baseURL = '';
      } else {
        inputBaseUrl.value = state.config.baseURL;
      }
    }

    state.config.preset = preset;
    state.config.model = inputModel.value.trim() || state.config.model;

    modelList = BUILTIN_MODEL_LISTS[preset] ?? [];
    modelError = null;
    closeModelsDropdown();
    setFieldError(errModel, null);
    setFieldError(errBaseUrl, null);
    setFieldError(errApiKey, null);
    syncConfigPanelHeight();
  }

  function validateAndRenderConfigFields() {
    const validation = validateAgentConfig({
      preset: selectProvider.value as BuiltinProviderPreset,
      baseURL: inputBaseUrl.value,
      apiKey: inputApiKey.value,
      model: inputModel.value,
    });

    setFieldError(errBaseUrl, validation.errors.baseURL ?? null);
    setFieldError(errApiKey, validation.errors.apiKey ?? null);
    setFieldError(errModel, validation.errors.model ?? null);

    setInputInvalid(inputBaseUrl, !!validation.errors.baseURL);
    setInputInvalid(inputApiKey, !!validation.errors.apiKey);
    setInputInvalid(inputModel, !!validation.errors.model);

    return validation;
  }

  function markSaved() {
    if (lastSavedTimer != null) window.clearTimeout(lastSavedTimer);
    configSavedIndicator.classList.remove('pad-hidden');
    lastSavedTimer = window.setTimeout(() => {
      configSavedIndicator.classList.add('pad-hidden');
    }, 1500);
  }

  function closeModelsDropdown() {
    modelsDropdown.classList.add('pad-hidden');
    inputModelFilter.value = '';
  }

  function openModelsDropdown() {
    modelsDropdown.classList.remove('pad-hidden');
    inputModelFilter.focus();
    syncConfigPanelHeight();
  }

  function renderModelsDropdownList(items: Array<{ id: string; name: string }>) {
    const html = items
      .map((m) => {
        const title = escapeHtml(m.name !== m.id ? m.name : m.id);
        const sub = m.name !== m.id ? `<div class="pad-text-[10px] pad-text-slate-500 pad-font-mono pad-truncate">${escapeHtml(m.id)}</div>` : '';
        return `<button type="button" data-model-id="${escapeHtml(m.id)}" class="pad-w-full pad-text-left pad-px-3 pad-py-1.5 pad-text-[12px] pad-text-slate-900 hover:pad-bg-slate-100 pad-transition-colors pad-flex pad-flex-col"><div class="pad-font-medium pad-truncate">${title}</div>${sub}</button>`;
      })
      .join('');

    modelsDropdownList.innerHTML =
      html ||
      `<div class="pad-px-3 pad-py-4 pad-text-center pad-text-[11px] pad-text-slate-500">未找到模型</div>`;
    syncConfigPanelHeight();
  }

  async function fetchProviderModelsList(): Promise<{ models: Array<{ id: string; name: string }>; error?: string }> {
    const preset = selectProvider.value as BuiltinProviderPreset;
    const builtin = BUILTIN_MODEL_LISTS[preset];
    if (builtin) return { models: builtin };

    const baseURL = inputBaseUrl.value.trim();
    if (!baseURL) return { models: [], error: '搜索模型需要提供 Base URL' };

    const apiKey = inputApiKey.value.trim();
    const url = `${baseURL.replace(/\/+$/, '')}/models`;

    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: apiKey ? { authorization: `Bearer ${apiKey}` } : {},
      });
      if (!res.ok) return { models: [], error: `Server error ${res.status}` };
      const data = (await res.json()) as unknown;
      if (!isObject(data)) return { models: [], error: '响应格式错误' };
      const listRaw = (data as { data?: unknown; models?: unknown }).data ?? (data as { models?: unknown }).models;
      if (!Array.isArray(listRaw)) return { models: [], error: '响应缺少 models' };
      const models = listRaw
        .map((it) => {
          if (!isObject(it) || typeof it.id !== 'string') return null;
          return { id: it.id, name: typeof it.name === 'string' ? it.name : it.id };
        })
        .filter((v): v is { id: string; name: string } => !!v);
      return { models };
    } catch {
      return { models: [], error: 'Request failed' };
    }
  }

  function setModelLoading(loading: boolean) {
    btnModelDropdown.disabled = loading;
    if (loading) {
      btnModelDropdownLoading.classList.remove('pad-hidden');
      btnModelDropdownIcon.textContent = '';
    } else {
      btnModelDropdownLoading.classList.add('pad-hidden');
      btnModelDropdownIcon.textContent = '搜索';
    }
  }

  selectProvider.addEventListener('change', () => {
    const preset = selectProvider.value as BuiltinProviderPreset;
    applyPresetToForm(preset);
    validateAndRenderConfigFields();
    updateSendEnabled();
  });

  btnToggleApiKey.addEventListener('click', () => {
    showApiKey = !showApiKey;
    inputApiKey.type = showApiKey ? 'text' : 'password';
    btnToggleApiKey.textContent = showApiKey ? '隐藏' : '显示';
  });

  inputBaseUrl.addEventListener('blur', () => {
    if (selectProvider.value !== 'custom') return;
    const result = validateAndRenderConfigFields();
    if (result.ok) {
      state.config.baseURL = result.normalized.baseURL;
    }
    updateSendEnabled();
  });

  inputApiKey.addEventListener('input', () => {
    validateAndRenderConfigFields();
    state.config.apiKey = inputApiKey.value;
    updateSendEnabled();
  });

  inputModel.addEventListener('input', () => {
    validateAndRenderConfigFields();
    const model = inputModel.value.trim();
    if (model) state.config.model = model;
    updateSendEnabled();
  });

  btnModelDropdown.addEventListener('click', async () => {
    modelError = null;
    setFieldError(errModel, null);

    if (!modelsDropdown.classList.contains('pad-hidden')) {
      closeModelsDropdown();
      return;
    }

    setModelLoading(true);
    const result = await fetchProviderModelsList();
    setModelLoading(false);

    modelList = result.models;
    renderModelsDropdownList(modelList);
    if (result.error) {
      modelError = result.error;
      setFieldError(errModel, modelError);
    }
    openModelsDropdown();
  });

  inputModelFilter.addEventListener('input', () => {
    const q = inputModelFilter.value.trim().toLowerCase();
    if (!q) {
      renderModelsDropdownList(modelList);
      return;
    }
    const filtered = modelList.filter((m) => m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q));
    renderModelsDropdownList(filtered);
  });

  modelsDropdownList.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    const btn = target.closest('button[data-model-id]') as HTMLButtonElement | null;
    if (!btn) return;
    const modelId = btn.dataset['modelId'];
    if (!modelId) return;
    inputModel.value = modelId;
    state.config.model = modelId;
    closeModelsDropdown();
    validateAndRenderConfigFields();
    updateSendEnabled();
  });

  document.addEventListener('mousedown', (e) => {
    if (modelsDropdown.classList.contains('pad-hidden')) return;
    const target = e.target as Node;
    if (modelsDropdown.contains(target) || btnModelDropdown.contains(target) || inputModel.contains(target)) return;
    closeModelsDropdown();
  });

  selectStyle.addEventListener('change', () => {
    const style = selectStyle.value as DesignStyle;
    const next = updateDesignConfig({ style });
    showToast(toast, `已切换风格：${next.style}`);
    if (state.lastDesignText) void regenerateByStyle(next);
  });

  selectDensity.addEventListener('change', () => {
    const density = selectDensity.value as Density;
    const next = updateDesignConfig({ density });
    showToast(toast, `密度：${next.density}`);
    if (state.lastDesignText) void regenerateByStyle(next);
  });

  selectRadius.addEventListener('change', () => {
    const radius = Number(selectRadius.value) as BorderRadius;
    const next = updateDesignConfig({ borderRadius: radius });
    showToast(toast, `圆角：${next.borderRadius}`);
    if (state.lastDesignText) void regenerateByStyle(next);
  });

  btnSaveConfig.addEventListener('click', async () => {
    clearFieldError(errSend);
    const validation = validateAndRenderConfigFields();

    if (!validation.ok) {
      showToast(toast, '配置无效，请检查输入');
      return;
    }

    state.config = {
      preset: validation.normalized.preset,
      baseURL: validation.normalized.baseURL,
      apiKey: validation.normalized.apiKey,
      model: validation.normalized.model,
    };

    await saveConfig(state.config);
    showToast(toast, '配置已保存');
    markSaved();
    dispatchConfigSaved(state.config);
  });

  inputFiles.addEventListener('change', async () => {
    clearFieldError(errSend);
    const files = Array.from(inputFiles.files ?? []);
    inputFiles.value = '';
    for (const file of files) {
      const validated = await validateFile(file);
      if (!validated.ok) {
        addSystemMessage(state, chatList, chatScroll, `附件被拒绝：${validated.error}`, true);
        continue;
      }
      const item = {
        id: safeUUID(),
        file,
        previewUrl: validated.previewUrl,
        kind: validated.kind,
      };
      state.attachments.push(item);
    }
    renderAttachments(state, attachmentsRoot, updateSendEnabled);
    updateSendEnabled();
  });

  inputPrompt.addEventListener('input', updateSendEnabled);

  inputPrompt.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      void doSend();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      state.attachments.forEach((a) => {
        if (a.previewUrl) URL.revokeObjectURL(a.previewUrl);
      });
      state.attachments = [];
      inputPrompt.value = '';
      renderAttachments(state, attachmentsRoot, updateSendEnabled);
      updateSendEnabled();
      return;
    }
  });

  btnSend.addEventListener('click', () => {
    void doSend();
  });

  btnUpdateSelected.addEventListener('click', () => {
    void doUpdateSelected();
  });

  btnUndo.addEventListener('click', () => {
    void sendToPenpot('undo', {});
  });

  addSystemMessage(state, chatList, chatScroll, '已就绪。请输入需求或上传附件。', false);

  relativeTimeTimer = window.setInterval(() => {
    updateRelativeTimes(chatList);
  }, 30_000);

  window.addEventListener('beforeunload', () => {
    if (relativeTimeTimer != null) window.clearInterval(relativeTimeTimer);
    if (collapseTimer != null) window.clearTimeout(collapseTimer);
  });

  const selectionTimer = window.setInterval(() => {
    void refreshSelection();
  }, 600);

  window.addEventListener('beforeunload', () => {
    window.clearInterval(selectionTimer);
  });

  function updateSendEnabled() {
    const hasText = inputPrompt.value.trim().length > 0;
    const hasFiles = state.attachments.length > 0;
    btnSend.disabled = state.sending || (!hasText && !hasFiles);
    inputPrompt.disabled = state.sending;
    inputFiles.disabled = state.sending;
    btnSaveConfig.disabled = state.sending || !canSaveConfig();
    inputBaseUrl.disabled = state.sending;
    inputApiKey.disabled = state.sending;
    inputModel.disabled = state.sending;
    selectProvider.disabled = state.sending;
    btnToggleApiKey.disabled = state.sending;
    btnModelDropdown.disabled = state.sending;
    selectStyle.disabled = state.sending;
    selectDensity.disabled = state.sending;
    selectRadius.disabled = state.sending;
    btnToggleConfig.disabled = state.sending;
    btnUpdateSelected.disabled = state.sending || state.selectionCount !== 1;
  }

  async function refreshSelection() {
    try {
      const res = await sendToPenpot<{ count: number }, Record<string, never>>('get-selection', {});
      const count = res && typeof res === 'object' && 'count' in res ? Number((res as { count: unknown }).count) : 0;
      state.selectionCount = Number.isFinite(count) ? count : 0;
      updateSendEnabled();
    } catch {
      return;
    }
  }

  async function doUpdateSelected() {
    if (state.sending) return;
    if (state.selectionCount !== 1) {
      showToast(toast, '请单选需要修改的元素');
      return;
    }
    const prompt = inputPrompt.value.trim();
    if (!prompt) {
      showToast(toast, '请输入修改指令');
      return;
    }
    addMessage(state, chatList, chatScroll, { role: 'user', content: `修改选中：${prompt}` });
    state.sending = true;
    btnSendText.textContent = '发送中';
    btnSendLoading.classList.remove('pad-hidden');
    updateSendEnabled();
    try {
      const validation = validateAgentConfig({
        preset: selectProvider.value as BuiltinProviderPreset,
        baseURL: inputBaseUrl.value,
        apiKey: inputApiKey.value,
        model: inputModel.value,
      });
      setFieldError(errBaseUrl, validation.errors.baseURL ?? null);
      setFieldError(errApiKey, validation.errors.apiKey ?? null);
      setFieldError(errModel, validation.errors.model ?? null);
      if (!validation.ok) {
        setFieldError(errSend, '请先完成并保存有效配置');
        return;
      }
      state.config = {
        preset: validation.normalized.preset,
        baseURL: validation.normalized.baseURL,
        apiKey: validation.normalized.apiKey,
        model: validation.normalized.model,
      };
      await saveConfig(state.config);

      await sendToPenpot('update-selected', {
        instruction: prompt,
        config: {
          preset: state.config.preset,
          baseURL: state.config.baseURL,
          apiKey: state.config.apiKey,
          model: state.config.model,
          pluginOrigin: location.origin,
        },
      });
      showToast(toast, '已发送修改请求');
    } catch (e) {
      const msg = e instanceof Error ? e.message : '修改失败，请重试';
      showToast(toast, msg || '修改失败，请重试');
      console.error(e);
    } finally {
      state.sending = false;
      btnSendText.textContent = '发送';
      btnSendLoading.classList.add('pad-hidden');
      updateSendEnabled();
    }
  }

  async function regenerateByStyle(next: DesignConfig) {
    if (state.sending) return;
    if (!state.lastDesignText) return;

    const userContent = [
      `已切换风格参数，请基于当前设计重新生成并返回 JSON。`,
      `保持 board/children 结构不变，仅覆盖视觉属性（fill、borderRadius、colorToken）。`,
      `designConfig:`,
      JSON.stringify(next, null, 2),
      `当前 JSON:`,
      state.lastDesignText,
    ].join('\n');

    addMessage(state, chatList, chatScroll, { role: 'user', content: `切换风格：${next.style}` });
    await runAskAI(userContent, []);
  }

  async function runAskAI(userContent: string, attachmentsForPenpot: AttachmentPayload[]) {
    const validation = validateAgentConfig({
      preset: selectProvider.value as BuiltinProviderPreset,
      baseURL: inputBaseUrl.value,
      apiKey: inputApiKey.value,
      model: inputModel.value,
    });

    setFieldError(errBaseUrl, validation.errors.baseURL ?? null);
    setFieldError(errApiKey, validation.errors.apiKey ?? null);
    setFieldError(errModel, validation.errors.model ?? null);
    if (!validation.ok) {
      setFieldError(errSend, '请先完成并保存有效配置');
      return;
    }

    state.config = {
      preset: validation.normalized.preset,
      baseURL: validation.normalized.baseURL,
      apiKey: validation.normalized.apiKey,
      model: validation.normalized.model,
    };
    await saveConfig(state.config);

    state.sending = true;
    btnSendText.textContent = '发送中';
    btnSendLoading.classList.remove('pad-hidden');
    updateSendEnabled();

    state.aiStreamMessageId = null;
    state.previewMessageId = null;

    const streamMessageId = addMessage(state, chatList, chatScroll, { role: 'ai', content: '（生成中…）' }).id;
    state.aiStreamMessageId = streamMessageId;

    const previewId = addMessage(state, chatList, chatScroll, { role: 'system', content: '预览：等待 JSON…' }).id;
    state.previewMessageId = previewId;

    let scheduled = false;
    let nextStreamText = '';

    const messages: AIChatMessage[] = [{ role: 'user', content: userContent }];
    const onStream: AskAIOptions['streamCallback'] = (delta, full) => {
      if (delta.length === 0) return;
      nextStreamText = full;
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        updateMessage(chatList, streamMessageId, nextStreamText || '（空）');
      });
    };

    const onValidJson: AskAIOptions['onValidJson'] = (obj) => {
      const cfg = getDesignConfig();
      const styled = applyDesignConfigToJson(obj, cfg);
      if (!styled) return;
      state.lastDesign = styled;
      state.lastDesignText = JSON.stringify(styled, null, 2);
      updateMessage(chatList, previewId, `预览（已解析）：\n\n\`\`\`json\n${state.lastDesignText}\n\`\`\``);
    };

    const onInvalidJson: AskAIOptions['onInvalidJson'] = (rawText, error) => {
      addSystemMessage(state, chatList, chatScroll, `AI 输出格式不符合规范：${error.message}`, true);
      updateMessage(chatList, previewId, `预览失败。\n\n原文：\n\n\`\`\`\n${rawText}\n\`\`\``);
    };

    try {
      await askAI({
        preset: state.config.preset,
        model: state.config.model,
        messages,
        temperature: 0.2,
        max_tokens: 1024,
        streamCallback: onStream,
        onValidJson,
        onInvalidJson,
        timeoutMs: 10_000,
        baseURL: state.config.baseURL,
        apiKey: state.config.apiKey,
      });

      if (state.lastDesign) {
        await sendToPenpot('ai-design', {
          prompt: userContent,
          attachments: attachmentsForPenpot,
          config: {
            preset: state.config.preset,
            baseURL: state.config.baseURL,
            apiKey: state.config.apiKey,
            model: state.config.model,
            theme: '现有主题',
          },
          design: state.lastDesign,
        });
      }
    } catch (err) {
      const e = err instanceof Error ? err : new Error('未知错误');
      const responseText = (e as unknown as { responseText?: string }).responseText;
      const detail = responseText ? `\n\n响应原文：\n${responseText}` : '';
      addSystemMessage(state, chatList, chatScroll, `AI 调用失败：${e.message}${detail}`, true);
    } finally {
      state.sending = false;
      btnSendText.textContent = '发送';
      btnSendLoading.classList.add('pad-hidden');
      updateSendEnabled();
    }
  }

  async function doSend() {
    if (state.sending) return;

    clearFieldError(errSend);
    const prompt = inputPrompt.value.trim();
    const hasFiles = state.attachments.length > 0;
    if (!prompt && !hasFiles) return;

    const attachments = await toAttachmentPayloads(state.attachments);
    state.attachments.forEach((a) => {
      if (a.previewUrl) URL.revokeObjectURL(a.previewUrl);
    });
    state.attachments = [];
    renderAttachments(state, attachmentsRoot, updateSendEnabled);
    inputPrompt.value = '';
    updateSendEnabled();

    addMessage(state, chatList, chatScroll, { role: 'user', content: prompt || '（仅附件）' });

    const attachmentHint = attachments.length
      ? [
          '附件（已做 MIME 二次校验）：',
          ...attachments.map((a) => {
            const head = a.kind === 'text' || a.kind === 'json' ? a.data.slice(0, 2000) : '';
            const excerpt = head ? `\n内容节选：\n${head}` : '';
            return `- ${a.name} (${a.mime}, ${a.size}B, ${a.kind})${excerpt}`;
          }),
        ].join('\n')
      : '附件：无';

    const cfg = getDesignConfig();
    const userContent = [
      '请根据以下需求生成 Penpot 设计 JSON：',
      prompt ? `需求：${prompt}` : '需求：（空）',
      attachmentHint,
      '当前 designConfig：',
      JSON.stringify(cfg, null, 2),
    ].join('\n\n');

    try {
      if (shouldUpdateSelected(prompt) && state.selectionCount === 1) {
        inputPrompt.value = prompt;
        await doUpdateSelected();
      } else {
        await runAskAI(userContent, attachments);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '未知错误';
      addSystemMessage(state, chatList, chatScroll, `执行失败：${msg}`, true);
    }
  }
}

function shouldUpdateSelected(text: string) {
  const t = text.trim();
  if (!t) return false;
  const keywords = ['把这个', '修改选中', '变圆', '圆角', '把按钮', '把这个按钮'];
  return keywords.some((k) => t.includes(k));
}

function addMessage(
  state: { messages: ChatMessage[] },
  chatList: HTMLElement,
  chatScroll: HTMLElement,
  msg: Pick<ChatMessage, 'role' | 'content'> & { isError?: boolean },
) {
  const message: ChatMessage = {
    id: safeUUID(),
    role: msg.role,
    content: msg.content,
    ts: Date.now(),
    isError: msg.isError,
  };
  state.messages.push(message);

  if (state.messages.length > MAX_MESSAGES) {
    state.messages.splice(0, TRIM_MESSAGES);
    for (let i = 0; i < TRIM_MESSAGES; i++) {
      if (chatList.firstChild) chatList.removeChild(chatList.firstChild);
    }
  }

  chatList.appendChild(renderMessage(message));
  scrollToBottom(chatScroll);
  return message;
}

function addSystemMessage(
  state: { messages: ChatMessage[] },
  chatList: HTMLElement,
  chatScroll: HTMLElement,
  content: string,
  isError: boolean,
) {
  addMessage(state, chatList, chatScroll, { role: 'system', content, isError });
}

function renderMessage(msg: ChatMessage) {
  const isUser = msg.role === 'user';
  const isAI = msg.role === 'ai';

  const row = document.createElement('div');
  row.className = `pad-flex pad-gap-2 ${isUser ? 'pad-justify-end' : 'pad-justify-start'}`;
  row.dataset['messageId'] = msg.id;

  const avatar = document.createElement('div');
  avatar.className = [
    'pad-h-8',
    'pad-w-8',
    'pad-flex',
    'pad-items-center',
    'pad-justify-center',
    'pad-rounded-full',
    isUser ? 'pad-bg-blue-700' : isAI ? 'pad-bg-slate-600' : msg.isError ? 'pad-bg-red-700' : 'pad-bg-slate-800',
    'pad-text-white',
    'pad-text-xs',
    'pad-font-bold',
    'pad-select-none',
  ].join(' ');
  avatar.textContent = isUser ? '我' : isAI ? 'AI' : '系统';

  const bubbleWrap = document.createElement('div');
  bubbleWrap.className = `pad-max-w-[85%] ${isUser ? 'pad-items-end' : 'pad-items-start'} pad-flex pad-flex-col`;

  const bubble = document.createElement('div');
  bubble.className = [
    'pad-rounded-lg',
    'pad-px-3',
    'pad-py-2',
    'pad-text-sm',
    'pad-leading-6',
    isUser
      ? 'pad-bg-blue-700 pad-text-white'
      : msg.isError
        ? 'pad-bg-red-50 pad-text-red-900 pad-border pad-border-red-200'
        : 'pad-bg-slate-100 pad-text-slate-900',
  ].join(' ');

  const content = document.createElement('div');
  content.className = 'pad-prose pad-max-w-none pad-break-words';
  content.dataset['messageContentId'] = msg.id;
  content.innerHTML = renderMarkdown(msg.content);
  bubble.appendChild(content);

  const meta = document.createElement('div');
  meta.className = `pad-mt-1 pad-text-[11px] ${isUser ? 'pad-text-blue-100' : 'pad-text-slate-500'}`;
  meta.dataset['ts'] = String(msg.ts);
  meta.textContent = formatRelativeTime(msg.ts);

  bubbleWrap.appendChild(bubble);
  bubbleWrap.appendChild(meta);

  if (isUser) {
    row.appendChild(bubbleWrap);
    row.appendChild(avatar);
  } else {
    row.appendChild(avatar);
    row.appendChild(bubbleWrap);
  }

  queueMicrotask(() => {
    if (Prism) Prism.highlightAllUnder(content);
  });

  return row;
}

function updateMessage(chatRoot: HTMLElement, messageId: string, markdown: string) {
  const content = chatRoot.querySelector<HTMLElement>(`[data-message-content-id="${messageId}"]`);
  if (!content) return;
  content.innerHTML = renderMarkdown(markdown);
  queueMicrotask(() => {
    if (Prism) Prism.highlightAllUnder(content);
  });
}

function updateRelativeTimes(root: Element) {
  const items = root.querySelectorAll<HTMLElement>('[data-ts]');
  items.forEach((el) => {
    const raw = el.dataset['ts'];
    const ts = raw ? Number(raw) : NaN;
    if (Number.isFinite(ts)) el.textContent = formatRelativeTime(ts);
  });
}

function scrollToBottom(el: HTMLElement) {
  el.scrollTop = el.scrollHeight;
}

function formatRelativeTime(ts: number) {
  const diffMs = Date.now() - ts;
  const diffSec = Math.max(0, Math.floor(diffMs / 1000));
  if (diffSec < 10) return '刚刚';
  if (diffSec < 60) return `${diffSec} 秒前`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `${diffH} 小时前`;
  const diffD = Math.floor(diffH / 24);
  return `${diffD} 天前`;
}

function mustGet<T extends HTMLElement>(id: string) {
  const el = document.getElementById(id);
  if (!el) throw new Error(`缺少元素：${id}`);
  return el as T;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function safeUUID() {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') return cryptoObj.randomUUID();
  if (!cryptoObj || typeof cryptoObj.getRandomValues !== 'function') {
    throw new Error('当前环境不支持安全随机数');
  }
  const bytes = new Uint8Array(16);
  cryptoObj.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  return [...bytes]
    .map((b, i) => {
      const s = b.toString(16).padStart(2, '0');
      if (i === 4 || i === 6 || i === 8 || i === 10) return `-${s}`;
      return s;
    })
    .join('');
}

function deepFreeze<T>(value: T): T {
  if (!isObject(value) && !Array.isArray(value)) return value;
  if (Object.isFrozen(value)) return value;
  Object.freeze(value);
  if (Array.isArray(value)) {
    value.forEach((v) => deepFreeze(v));
    return value;
  }
  Object.values(value).forEach((v) => deepFreeze(v));
  return value;
}

function jsonRoundTrip<T>(value: T): T {
  const json = JSON.stringify(value);
  return JSON.parse(json) as T;
}

function escapeHtml(text: string) {
  const el = document.createElement('div');
  el.textContent = text;
  return el.innerHTML;
}

function setFieldError(el: HTMLElement, msg: string | null) {
  if (!msg) {
    el.textContent = '';
    el.classList.add('pad-hidden');
    return;
  }
  el.textContent = msg;
  el.classList.remove('pad-hidden');
}

function clearFieldError(el: HTMLElement) {
  setFieldError(el, null);
}

async function validateFile(
  file: File,
): Promise<
  | { ok: true; kind: AttachmentKind; previewUrl?: string }
  | { ok: false; error: string }
> {
  const maxSize = 2 * 1024 * 1024;
  if (file.size > maxSize) return { ok: false, error: `单文件不能超过 2 MB：${file.name}` };

  const nameLower = file.name.toLowerCase();
  const allowedExt = ['.txt', '.md', '.json', '.png', '.jpg', '.jpeg', '.svg'];
  const ext = allowedExt.find((e) => nameLower.endsWith(e));
  if (!ext) return { ok: false, error: `不支持的文件类型：${file.name}` };

  const sniffed = await sniffMime(file);
  const kind = mimeToKind(sniffed);
  if (!kind) return { ok: false, error: `MIME 校验失败：${file.name}` };

  if (kind === 'image' || kind === 'svg') {
    const previewUrl = URL.createObjectURL(file);
    return { ok: true, kind, previewUrl };
  }

  return { ok: true, kind };
}

function mimeToKind(mime: string): AttachmentKind | null {
  if (mime === 'image/png' || mime === 'image/jpeg') return 'image';
  if (mime === 'image/svg+xml') return 'svg';
  if (mime === 'application/json') return 'json';
  if (mime === 'text/plain' || mime === 'text/markdown') return 'text';
  return null;
}

async function sniffMime(file: File): Promise<string> {
  const head = new Uint8Array(await file.slice(0, 512).arrayBuffer());

  if (head.length >= 8) {
    const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    if (png.every((b, i) => head[i] === b)) return 'image/png';
  }

  if (head.length >= 3) {
    if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
  }

  const text = new TextDecoder('utf-8', { fatal: false }).decode(head).trimStart();
  if (text.startsWith('<svg') || text.includes('<svg')) return 'image/svg+xml';
  if (text.startsWith('{') || text.startsWith('[')) return 'application/json';
  if (file.name.toLowerCase().endsWith('.md')) return 'text/markdown';
  return 'text/plain';
}

function renderAttachments(
  state: {
    attachments: { id: string; file: File; previewUrl?: string; kind: AttachmentKind }[];
  },
  root: HTMLElement,
  onChanged: () => void,
) {
  root.innerHTML = '';
  if (state.attachments.length === 0) return;

  const list = document.createElement('div');
  list.className = 'pad-space-y-2';

  state.attachments.forEach((a) => {
    const row = document.createElement('div');
    row.className =
      'pad-flex pad-items-center pad-justify-between pad-gap-2 pad-rounded-md pad-border pad-border-slate-200 pad-bg-slate-50 pad-px-2 pad-py-2';

    const left = document.createElement('div');
    left.className = 'pad-flex pad-items-center pad-gap-2 pad-min-w-0';

    if (a.previewUrl && (a.kind === 'image' || a.kind === 'svg')) {
      const img = document.createElement('img');
      img.src = a.previewUrl;
      img.alt = a.file.name;
      img.className = 'pad-h-8 pad-w-8 pad-rounded pad-border pad-border-slate-200 pad-bg-white pad-object-cover';
      left.appendChild(img);
    } else {
      const badge = document.createElement('div');
      badge.className =
        'pad-h-8 pad-w-8 pad-rounded pad-border pad-border-slate-200 pad-bg-white pad-flex pad-items-center pad-justify-center pad-text-[10px] pad-font-bold pad-text-slate-600';
      badge.textContent = a.kind.toUpperCase();
      left.appendChild(badge);
    }

    const meta = document.createElement('div');
    meta.className = 'pad-min-w-0';
    const name = document.createElement('div');
    name.className = 'pad-truncate pad-text-xs pad-font-semibold pad-text-slate-900';
    name.textContent = a.file.name;
    const size = document.createElement('div');
    size.className = 'pad-text-[11px] pad-text-slate-500';
    size.textContent = formatBytes(a.file.size);
    meta.appendChild(name);
    meta.appendChild(size);
    left.appendChild(meta);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className =
      'pad-inline-flex pad-h-8 pad-w-8 pad-items-center pad-justify-center pad-rounded-md pad-border pad-border-slate-300 pad-bg-white pad-text-slate-700 pad-outline-none pad-ring-offset-2 focus:pad-ring-2 focus:pad-ring-slate-400';
    btn.setAttribute('aria-label', `删除附件 ${a.file.name}`);
    btn.textContent = '×';
    btn.addEventListener('click', () => {
      if (a.previewUrl) URL.revokeObjectURL(a.previewUrl);
      state.attachments = state.attachments.filter((x) => x.id !== a.id);
      renderAttachments(state, root, onChanged);
      onChanged();
    });

    row.appendChild(left);
    row.appendChild(btn);
    list.appendChild(row);
  });

  root.appendChild(list);
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}

async function toAttachmentPayloads(
  items: { id: string; file: File; kind: AttachmentKind }[],
): Promise<AttachmentPayload[]> {
  const out: AttachmentPayload[] = [];
  for (const it of items) {
    const file = it.file;
    const mime = await sniffMime(file);
    const kind = mimeToKind(mime) ?? it.kind;
    if (kind === 'image' || kind === 'svg') {
      const data = await fileToDataUrl(file);
      out.push({ id: it.id, name: file.name, mime, size: file.size, kind, data });
    } else {
      const data = await file.text();
      out.push({ id: it.id, name: file.name, mime, size: file.size, kind, data });
    }
  }
  return out;
}

function fileToDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取文件失败'));
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.readAsDataURL(file);
  });
}

function showToast(el: HTMLElement, msg: string) {
  el.textContent = msg;
  el.classList.remove('pad-hidden');
  window.setTimeout(() => {
    el.classList.add('pad-hidden');
    el.textContent = '';
  }, 2500);
}

async function saveConfig(config: PluginConfig) {
  const encrypted = await encryptText(config.apiKey);
  const payload = {
    preset: config.preset,
    baseURL: config.baseURL,
    model: config.model,
    apiKey: encrypted,
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
}

async function loadConfig(state: { config: PluginConfig }) {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!isObject(parsed)) return;
    const presetRaw = typeof parsed.preset === 'string' ? parsed.preset : null;
    const baseURL = typeof parsed.baseURL === 'string' ? parsed.baseURL : null;
    const model = typeof parsed.model === 'string' ? parsed.model : null;
    const apiKeyCipher = typeof parsed.apiKey === 'string' ? parsed.apiKey : null;

    const next: PluginConfig = { ...state.config };
    if (presetRaw && presetRaw in PROVIDER_PRESETS) {
      next.preset = presetRaw as BuiltinProviderPreset;
    } else if (baseURL) {
      next.preset = inferPresetFromBaseURL(baseURL);
    }
    if (baseURL) next.baseURL = baseURL;
    if (model) next.model = model;
    if (apiKeyCipher) {
      const apiKey = await decryptText(apiKeyCipher).catch(() => '');
      if (apiKey) next.apiKey = apiKey;
    }
    state.config = next;
  } catch {
    return;
  }
}

function base64FromBytes(bytes: Uint8Array) {
  let str = '';
  bytes.forEach((b) => (str += String.fromCharCode(b)));
  return btoa(str);
}

function bytesFromBase64(base64: string) {
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function encryptText(plain: string) {
  const cryptoObj = mustCrypto();
  const salt = new Uint8Array(16);
  cryptoObj.getRandomValues(salt);
  const iv = new Uint8Array(12);
  cryptoObj.getRandomValues(iv);
  const key = await deriveKey(salt);
  const ct = await cryptoObj.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(plain));
  const payload = {
    v: 1,
    s: base64FromBytes(salt),
    i: base64FromBytes(iv),
    c: base64FromBytes(new Uint8Array(ct)),
  };
  return JSON.stringify(payload);
}

async function decryptText(cipherJson: string) {
  const cryptoObj = mustCrypto();
  const parsed = JSON.parse(cipherJson) as unknown;
  if (!isObject(parsed)) throw new Error('密文格式错误');
  const s = typeof parsed.s === 'string' ? parsed.s : null;
  const i = typeof parsed.i === 'string' ? parsed.i : null;
  const c = typeof parsed.c === 'string' ? parsed.c : null;
  if (!s || !i || !c) throw new Error('密文缺少字段');
  const salt = bytesFromBase64(s);
  const iv = bytesFromBase64(i);
  const ct = bytesFromBase64(c);
  const key = await deriveKey(salt);
  const pt = await cryptoObj.subtle.decrypt({ name: 'AES-GCM', iv }, key, toArrayBuffer(ct));
  return new TextDecoder().decode(pt);
}

async function deriveKey(salt: Uint8Array) {
  const cryptoObj = mustCrypto();
  const passphrase = `${location.origin}|${navigator.userAgent}`;
  const baseKey = await cryptoObj.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return cryptoObj.subtle.deriveKey(
    { name: 'PBKDF2', salt: toArrayBuffer(salt), iterations: 100_000, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

function mustCrypto() {
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj || typeof cryptoObj.getRandomValues !== 'function' || !cryptoObj.subtle) {
    throw new Error('当前环境不支持 Web Crypto');
  }
  return cryptoObj;
}

function toArrayBuffer(view: Uint8Array): ArrayBuffer {
  if (view.buffer instanceof ArrayBuffer) {
    return view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength);
  }
  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  return copy.buffer;
}

export function dispatchConfigSaved(config: PluginConfig) {
  window.dispatchEvent(new CustomEvent('pad-config-saved', { detail: { config } }));
}

export const __test__ = {
  PROVIDER_PRESETS,
  BUILTIN_MODEL_LISTS,
  inferPresetFromBaseURL,
  getPresetBaseURL,
  saveConfig,
  loadConfig,
};
