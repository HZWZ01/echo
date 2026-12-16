// The API-key sources Echo can use. Shared so the settings drawer and the main
// process agree on ids, labels and default endpoints.
//
// - 'responses': OpenAI's own Responses API (POST /v1/responses).
// - 'anthropic': Claude through the official Anthropic SDK.
// - 'compat':    an OpenAI-compatible Chat Completions endpoint
//                (POST <base>/chat/completions, GET <base>/models).

export type KeyProviderId =
  | 'openai-key'
  | 'anthropic-key'
  | 'gemini-key'
  | 'qwen-key'
  | 'minimax-key'
  | 'deepseek-key'
  | 'kimi-key'
  | 'glm-key'
  | 'openrouter-key'
  | 'custom-key';

export interface KeyProviderInfo {
  id: KeyProviderId;
  label: string;
  kind: 'responses' | 'anthropic' | 'compat';
  /** Placeholder shown in the key field. */
  keyHint: string;
  /** Default endpoint for 'compat' providers; the person can override it. */
  baseURL?: string;
  /** Other official endpoints for the same service (for example a mainland China region). */
  altBaseURLs?: { label: string; url: string }[];
  /** Used when the person leaves the model on "default". Omitted where names change too often to hard-code. */
  defaultModel?: string;
}

export const KEY_PROVIDERS: KeyProviderInfo[] = [
  { id: 'openai-key', label: 'OpenAI', kind: 'responses', keyHint: 'sk-…', defaultModel: 'gpt-5-mini' },
  { id: 'anthropic-key', label: 'Anthropic Claude', kind: 'anthropic', keyHint: 'sk-ant-…', defaultModel: 'claude-opus-5-5' },
  {
    id: 'gemini-key', label: 'Google Gemini', kind: 'compat', keyHint: 'AIza…',
    baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai',
  },
  {
    id: 'qwen-key', label: '通义千问 Qwen（阿里云百炼）', kind: 'compat', keyHint: 'sk-…',
    baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    altBaseURLs: [{ label: '国际站（新加坡）', url: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1' }],
    defaultModel: 'qwen-plus',
  },
  {
    id: 'minimax-key', label: 'MiniMax', kind: 'compat', keyHint: 'eyJ… / sk-…',
    baseURL: 'https://api.minimaxi.com/v1',
    altBaseURLs: [{ label: '国际站', url: 'https://api.minimax.io/v1' }],
    defaultModel: 'MiniMax-M4',
  },
  {
    id: 'deepseek-key', label: 'DeepSeek', kind: 'compat', keyHint: 'sk-…',
    baseURL: 'https://api.deepseek.com/v1', defaultModel: 'deepseek-chat',
  },
  {
    id: 'kimi-key', label: 'Kimi（月之暗面）', kind: 'compat', keyHint: 'sk-…',
    baseURL: 'https://api.moonshot.cn/v1',
    altBaseURLs: [{ label: '国际站', url: 'https://api.moonshot.ai/v1' }],
  },
  {
    id: 'glm-key', label: '智谱 GLM', kind: 'compat', keyHint: '…',
    baseURL: 'https://open.bigmodel.cn/api/paas/v4',
    altBaseURLs: [{ label: '国际站 Z.ai', url: 'https://api.z.ai/api/paas/v4' }],
  },
  { id: 'openrouter-key', label: 'OpenRouter', kind: 'compat', keyHint: 'sk-or-…', baseURL: 'https://openrouter.ai/api/v1' },
  { id: 'custom-key', label: '其他 OpenAI 兼容接口', kind: 'compat', keyHint: '可留空（本地服务）' },
];

export const keyProvider = (id: string) => KEY_PROVIDERS.find(p => p.id === id);

export function isLoopback(host: string) {
  return host === 'localhost' || host === '[::1]' || /^127(?:\.\d{1,3}){3}$/.test(host);
}

/** Only canonical URLs may be used for both key binding and requests. */
export function normalizeBaseURL(url: string): string {
  const raw = url.trim();
  if (!/^https?:\/\//i.test(raw) || /[?#\\\s]/.test(raw)) return '';
  try {
    const parsed = new URL(raw);
    if (parsed.username || parsed.password) return '';
    if (parsed.protocol !== 'https:' && !isLoopback(parsed.hostname)) return '';
    const path = parsed.pathname.replace(/\/+$/, '').replace(/\/chat\/completions$/, '').replace(/\/+$/, '');
    return parsed.origin + path;
  } catch {
    return '';
  }
}
